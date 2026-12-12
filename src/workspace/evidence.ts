export type Source = { id: string; text: string; page?: number }
export type Evidence = { id: string; quote: string; start?: number; end?: number; page?: number; context?: string }
export type Relation = 'supports' | 'partial' | 'contradicts' | 'unrelated' | 'uncertain'
export type Check = { index: number; text: string; evidence: Evidence[]; status: Relation | 'unmatched'; reason: string }
export type Claim = Pick<Check, 'index'|'text'|'evidence'>

const relations = new Set(['supports','partial','contradicts','unrelated','uncertain'])
const citation = /[【\[［(（]\s*[PR]\s*\d+|\b[PR]\d+\b/i
const compact = (s: string) => s.normalize('NFKC').replace(/\s+/gu,'').toLowerCase()

// Map the normalized match back to the original UTF-16 span. Preserve the actual source, never the model's spelling.
function locate(source: Source, proposed: string): Evidence | undefined {
  const needle = compact(proposed)
  if (Array.from(needle).length < 5 || proposed.length > 800) return
  let haystack = '', offset = 0
  const starts: number[] = [], ends: number[] = []
  for (const char of source.text) {
    const part = compact(char)
    for (let i=0; i<part.length; i++) { starts.push(offset); ends.push(offset+char.length) }
    haystack += part
    offset += char.length
  }
  const at = haystack.indexOf(needle)
  if (at < 0) return
  const start = starts[at], end = ends[at+needle.length-1]
  const quote = source.text.slice(start,end)
  if (compact(quote) !== needle) return
  return { id:source.id, quote, start, end, page:source.page,
    context:source.text.slice(Math.max(0,start-240),end+240) }
}

export function validateSources(input: unknown): Source[] {
  if (!Array.isArray(input) || input.length > 30000) throw Error('材料列表无效')
  const seen = new Set<string>()
  return input.map(s => {
    if (!s || typeof s.id !== 'string' || !/^[PR][1-9]\d*$/.test(s.id) || seen.has(s.id) ||
        typeof s.text !== 'string' || (s.page !== undefined && (!Number.isSafeInteger(s.page) || s.page < 1))) throw Error('来源标识重复或格式无效')
    seen.add(s.id)
    return {id:s.id, text:s.text, page:s.page}
  })
}

export function inspect(sources: Source[], proposed: unknown): Check[] {
  const table = new Map(validateSources(sources).map(s => [s.id,s]))
  if (!Array.isArray(proposed) || proposed.length > 3) return []
  return proposed.map((c,index) => {
    const text = typeof c?.text === 'string' ? c.text.trim() : ''
    const fail = (reason: string): Check => ({index,text:'',evidence:[],status:'unmatched',reason})
    if (!text || text.length > 300 || citation.test(text) || !Array.isArray(c.evidence) ||
        c.evidence.length < 1 || c.evidence.length > 4) return fail('结论格式无效、含手写编号或缺少引文')
    if (/[；;\r\n]|[。！？!?]\s*\S/.test(text)) return fail('一条包含多个判断，请拆开后分别引用')
    const evidence: Evidence[] = []
    for (const e of c.evidence) {
      const s = table.get(e?.id)
      const match = s && typeof e.quote === 'string' && locate(s,e.quote)
      if (!match) return fail('未定位原文' + (/^[PR]\d+$/.test(String(e?.id)) ? ' · '+e.id : ''))
      evidence.push(match)
    }
    return { index,text,evidence,status:'uncertain',reason:'未完成独立核查' }
  })
}

// A second call receives only the claim and located excerpts with context. Fail closed per claim.
export async function evaluate(sources: Source[], proposal: {claims?:unknown}, review:(claims:Claim[])=>Promise<unknown>) {
  const checks = inspect(sources,proposal?.claims)
  const located = checks.filter(c=>c.status !== 'unmatched')
  // Each reviewer sees one claim. A sibling claim's source must not fill this one's gaps.
  await Promise.all(located.map(async c => {
    try {
      const {index,text,evidence}=c
      const decisions=await review([{index,text,evidence}])
      if (!Array.isArray(decisions) || decisions.length!==1) return
      const [d]=decisions
      if (d?.index!==index || !relations.has(d.relation) || typeof d.reason!=='string' || !d.reason.trim()) return
      c.status=d.relation
      c.reason=d.reason.trim().slice(0,300)
    } catch {
      c.reason='核查服务不可用，请人工复核'
    }
  }))
  const accepted = checks.filter(c=>c.status==='supports')
  const answer = accepted.map(c=>c.text+[...new Set(c.evidence.map(e=>'【'+e.id+'】'))].join('')).join('\n')
  return { answer:answer||'没有通过逐条核查的结论。', evidence:accepted.flatMap(c=>c.evidence), accepted, checks }
}
