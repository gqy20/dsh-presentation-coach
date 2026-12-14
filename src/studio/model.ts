import type { Line, Report } from '../workspace/storage'

export const layouts = { cover:'封面', points:'要点', compare:'对照', figure:'图文' }
export const themes = { jade:'松石', indigo:'靛蓝' }
export type Layout = keyof typeof layouts
export type Picture = { data:string; ratio:number }
export type Page = {
  id:string; layout:Layout; title:string; body:string; notes:string; source:string; seconds:number
  picture?: Picture; imageRef?:string
  section?:string; chapter?:true; group?:string
}
export type Deck = { name:string; pages:Page[]; theme:keyof typeof themes }
export type Version = { id:string; date:number; reason:string; deck:Deck }
export type Project = { id:string; revision:number; draft:Deck; versions:Version[]; schema?:number }
export type Binding = { project:string; version:string; pages:string[] }
export const uid = () => crypto.randomUUID()
export const maxPages=100
export const blank = (title='', layout:Layout='points'): Page =>
  ({id:uid(), title, layout, body:'', notes:'', source:'', seconds:60})
export const project = (draft:Deck): Project => ({ id:uid(), revision:0, draft, versions:[] })
export const empty = ():Deck => ({name:'未命名汇报',theme:'jade',pages:[blank('','cover')]})
export const duration = (s:number) => Math.floor(s/60)+' 分 '+String(s%60).padStart(2,'0')+' 秒'
export const lines = (p:Page) => p.body.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
export const noteSeconds = (p:Page) =>
  Math.ceil((p.notes.match(/[\u3400-\u9fff]|[a-zA-Z]+|\d+(?:\.\d+)?/g)?.length??0)/3)


export const sectionPattern=/^\d{1,3}\.\d{1,3}$/
export function heading(title:string){
  const match=title.match(/^\s*(\d{1,3}\.\d{1,3})[\s　]+(.+)$/)
  return match?{section:match[1],title:match[2].trim()}:{title}
}
export function normalizePage(p:Page):Page {
  const h=heading(p.title)
  return {...p,...h,...(p.section?{section:p.section}:{})}
}
// Explicit chapter.section anchors may repeat. Automatic groups follow their first
// occurrence, independently of the physical slide index and stable rehearsal ID.
export function numbers(d:Deck) {
  let chapter=1, section=0
  const groups=new Map<string,string>()
  return d.pages.map((page,i)=>{
    const group=page.group||page.id
    const existing=groups.get(group)
    if(existing && !page.section)return existing
    if(page.chapter && i>0){chapter++;section=0}
    if(page.section && sectionPattern.test(page.section)){
      ;[chapter,section]=page.section.split('.').map(Number)
    }else section++
    const n=page.section ?? chapter+'.'+section
    groups.set(group,n)
    return n
  })
}
export function continuation(page:Page,copy=false):Page {
  const next=copy?{...page,id:uid()}:blank()
  delete next.chapter
  if(page.section)next.section=page.section
  else next.group=page.group||page.id
  return next
}

export function checkpoint(p:Project, reason:string): Project {
  const last=p.versions[0]?.deck
  if(last===p.draft || (last?.name===p.draft.name && last.theme===p.draft.theme &&
    last.pages.length===p.draft.pages.length && last.pages.every((page,i)=>{
      const other=p.draft.pages[i]
      if(page===other)return true
      const {picture:a,...left}=page, {picture:b,...right}=other
      return a?.ratio===b?.ratio && a?.data===b?.data && JSON.stringify(left)===JSON.stringify(right)
    })))return p
  const v = {id:uid(), date:Date.now(), reason, deck:p.draft}
  return {...p,versions:[v,...p.versions]}
}
export function bind(p:Project): Binding {
  const v=p.versions[0]
  if(!v) throw Error('请先保存试讲版本')
  return {project:p.id,version:v.id,pages:v.deck.pages.map(s=>s.id)}
}

export type PageDiff = { id:string; title:string; kind:'changed'|'local-only'|'saved-only' }
const pageText = (p:Page) => JSON.stringify({...p, picture:p.picture?.data})
// With a base draft, only pages both sides actually edited need a decision;
// untouched local pages adopt the other window's edits automatically.
export function diffDecks(local:Deck, saved:Deck, base?:Deck): PageDiff[] {
  const localById=new Map(local.pages.map(p=>[p.id,p]))
  const savedById=new Map(saved.pages.map(p=>[p.id,p]))
  const baseById=new Map(base?.pages.map(p=>[p.id,p])??[])
  const diffs:PageDiff[]=[]
  for(const page of saved.pages){
    const mine=localById.get(page.id)
    if(!mine)diffs.push({id:page.id,title:page.title,kind:'saved-only'})
    else if(pageText(mine)!==pageText(page)){
      const prior=baseById.get(page.id)
      if(!prior || pageText(mine)!==pageText(prior))
        diffs.push({id:page.id,title:mine.title||page.title,kind:'changed'})
    }
  }
  for(const page of local.pages)
    if(!savedById.has(page.id))diffs.push({id:page.id,title:page.title,kind:'local-only'})
  return diffs
}
// Merge onto the saved ordering. Local-only pages follow their local predecessor.
// Header fields (name, theme) come from the local draft: it is the later edit.
export function mergeDecks(local:Deck, saved:Deck, choices:Record<string,'local'|'saved'>, base?:Deck):Deck {
  const localById=new Map(local.pages.map(p=>[p.id,p]))
  const baseById=new Map(base?.pages.map(p=>[p.id,p])??[])
  const savedIds=new Set(saved.pages.map(p=>p.id))
  const pages:Page[]=[]
  const placed=new Set<string>()
  for(const page of saved.pages){
    const mine=localById.get(page.id)
    const prior=baseById.get(page.id)
    const untouched=!!(mine&&prior&&pageText(mine)===pageText(prior))
    const pick=choices[page.id]??(mine&&!untouched?'local':'saved')
    if(mine && pick==='local'){pages.push(mine);placed.add(page.id)}
    else if(pick==='saved'){pages.push(page);placed.add(page.id)}
  }
  for(const [i,page] of local.pages.entries()){
    if(savedIds.has(page.id)||placed.has(page.id)||(choices[page.id]??'local')==='saved')continue
    const anchor=local.pages.slice(0,i).reverse().find(p=>placed.has(p.id))
    const at=anchor?pages.findIndex(p=>p.id===anchor.id)+1:pages.length
    pages.splice(at,0,page)
    placed.add(page.id)
  }
  if(!pages.length||pages.length>maxPages)throw Error('合并结果须有 1 至 100 页')
  return {...local,pages}
}
export function feedback(report:Report|undefined, projectId:string, pageId:string):Line[] {
  const b=report?.studio
  if(!b || b.project!==projectId) return []
  return report!.lines.filter(l=>b.pages[l.page-1]===pageId)
}
export function suggestions(speech:Line[]) {
  return speech.flatMap(l=>l.checks?.flatMap(c=>
    c.status==='supports' && c.evidence.length && c.text.trim() ?
      [{text:c.text, origin:l.question, evidence:c.evidence.map(e=>e.id+' · '+e.quote).join('\n')}] : []
  )??[])
}
export function changePage(deck:Deck, p:Page, next:Page[]): Deck {
  const idx=deck.pages.findIndex(item=>item.id===p.id)
  if(idx<0) throw Error('原页已变动，请重新选择')
  const pages=[...deck.pages]
  pages.splice(idx,1,...next)
  if(!pages.length || pages.length>maxPages || new Set(pages.map(x=>x.id)).size!==pages.length)
    throw Error('项目须有 1 至 100 页，且片号不能重复')
  return {...deck,pages}
}
export function splitPage(p:Page) {
  const parts=lines(p)
  if(parts.length<2) throw Error('至少需要两行正文才能拆页')
  const pivot=Math.ceil(parts.length/2)
  const first=Math.max(1,Math.ceil(p.seconds/2))
  return [{...p,body:parts.slice(0,pivot).join('\n'),layout:'points' as const,seconds:first},
    {...continuation(p),title:p.title+'（续）',body:parts.slice(pivot).join('\n'),source:p.source,seconds:Math.max(1,p.seconds-first)}]
}
export function checkedPage(input:unknown, base:Page):Page {
  if(!input || typeof input!=='object') throw Error('缺少改稿内容')
  const t=input as Record<string,unknown>
  function field(k:string,n:number) {
    const v=t[k]
    if(typeof v!=='string'|| v.length>n || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))
      throw Error('页面字段缺失、过长或含无效字符：'+k)
    return v
  }
  const layout=field('layout',12)
  const title=field('title',160)
  if(!Object.hasOwn(layouts,layout) || /[\r\n]/.test(title)) throw Error('页型或标题格式不合法')
  return {...base,layout:layout as Layout,title,body:field('body',8000),notes:field('notes',16000)}
}

// Unambiguous commands stay on-device. Broader requests require an explicit model action.
export function localEdit(p:Page, input:string):Page[]|undefined {
  const s=input.trim()
  const edit=s.match(/^(?:把|将)?(?:本页|这一页的?)?(标题|讲稿|备注|正文|来源)(?:改成|改为|替换为|设为)[：:\s]*([\s\S]+)$/)
  if(edit){
    const field=({标题:'title',讲稿:'notes',备注:'notes',正文:'body',来源:'source'} as const)[edit[1] as '标题'|'讲稿'|'备注'|'正文'|'来源']
    const value=edit[2].trim().replace(/^[“「]([\s\S]+)[”」]$/,'$1')
    if(!value || (field==='source' && (/[\r\n]/.test(value)||value.length>500)))throw Error('请检查替换内容')
    const next={...p,[field]:value}
    return [checkedPage(next,next)]
  }
  if(/^(?:把|将)?(?:本页|这一页)?(?:按要点)?拆(?:分)?(?:成|为)?[两二2]页[。！]?$/.test(s)){
    if(p.layout==='figure')throw Error('图文页请先手动确认配图属于哪一页')
    return splitPage(p)
  }
  if(/^(?:把|将)?(?:本页|这一页)?(?:改为|改成|切换为)(?:左右|两栏|双栏)?对照(?:版式|页)?[。！]?$/.test(s)){
    if(lines(p).length!==2)throw Error('请先将对照内容分成两行')
    return [{...p,layout:'compare'}]
  }
  const timing=s.match(/^(?:把|将)?(?:本页|这一页的?)?(?:预计)?时长(?:改成|改为|设为)\s*(\d+)\s*(分钟|秒)$/)
  if(timing){
    const seconds=Number(timing[1])*(timing[2]==='分钟'?60:1)
    if(seconds<1||seconds>3600)throw Error('预计时长应在 1 至 3600 秒之间')
    return [{...p,seconds}]
  }
}

export function parseBackup(text:string):Deck {
  const data=JSON.parse(text)
  if(typeof data?.theme!=='string'||typeof data?.name!=='string' || !Array.isArray(data.pages) || !data.pages.length ||
      data.pages.length>maxPages || !Object.hasOwn(themes,data.theme)) throw Error('项目格式不正确')
  const ids=new Set<string>()
  const pages=data.pages.map((val:Page)=>{
    const page=checkedPage(val,blank())
    if(typeof val.id!=='string' || !/^[\w-]{1,80}$/.test(val.id)||ids.has(val.id)) throw Error('片号无效或重复')
    ids.add(val.id)
    if(!Number.isInteger(val.seconds)||val.seconds<1||val.seconds>3600||typeof val.source!=='string'||val.source.length>500)
      throw Error('请检查预计时长或来源')
    if(typeof val.imageRef==='string')page.imageRef=val.imageRef.slice(0,512)
    const pic=val.picture
    if(pic){
      if(typeof pic.data!=='string' || pic.data.length>6e6 || !/^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/]+=*$/.test(pic.data)
         || !Number.isFinite(pic.ratio) || pic.ratio<=0) throw Error('仅支持内嵌 PNG / JPEG')
      page.picture={data:pic.data,ratio:pic.ratio}
    }
    if(val.section!==undefined){
      if(typeof val.section!=='string'||!sectionPattern.test(val.section))throw Error('节号格式应为 2.3')
      page.section=val.section
    }
    if(val.chapter===true)page.chapter=true
    if(typeof val.group==='string'&&/^[\w-]{1,80}$/.test(val.group))page.group=val.group
    return normalizePage({...page,id:val.id,seconds:val.seconds,source:val.source})
  })
  return {name:data.name.slice(0,120),theme:data.theme,pages}
}

// Text interchange. Prefix each paragraph so headings in speaker notes remain literal.
export function markdown(d:Deck) {
  return '# '+d.name+'\n<!-- theme '+d.theme+' -->\n\n'+d.pages.map(p=>[
    '<!-- page '+p.id+' '+p.layout+' '+p.seconds+(p.chapter?' chapter':p.group?' group-'+p.group:'')+' -->','## '+(p.section?p.section+' ':'')+p.title,
    ...p.body.split('\n').map(t=>'- '+t),...p.notes.split('\n').map(t=>'> '+t),
    '来源：'+p.source
  ].join('\n')).join('\n\n---\n\n')
}
export function parseMarkdown(input:string, fallback='汇报'):Deck {
  const text=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const name=text.match(/^# (.+)$/m)?.[1]?.trim() || fallback
  const theme=text.includes('<!-- theme indigo -->')?'indigo':'jade'
  const pages:Page[]=[]
  let p:Page|undefined, meta:string[]|undefined
  let body:string[]=[],notes:string[]=[]
  const flush=()=>{
    if(p) pages.push({...p,body:body.join('\n'),notes:notes.join('\n')})
    p=undefined; body=[]; notes=[]
  }
  for(const row of text.split('\n')){
    const header=row.match(/^<!-- page ([\w-]+) (\w+) (\d+)(?: (chapter|group-[\w-]+))? -->$/)
    if(header){flush();meta=header;continue}
    if(/^## /.test(row)){
      flush()
      p=blank(row.slice(3))
      if(meta){p.id=meta[1];p.layout=meta[2] as Layout;p.seconds=Number(meta[3]);if(meta[4]==='chapter')p.chapter=true;else if(meta[4])p.group=meta[4].slice(6);meta=undefined}
    }else if(p){
      if(row.startsWith('> ')) notes.push(row.slice(2))
      else if(row.startsWith('来源：'))p.source=row.slice(3)
      else if(row.startsWith('- '))body.push(row.slice(2))
      else if(row.trim() && row!=='---' && !row.startsWith('<!--'))body.push(row)
    }
  }
  flush()
  if(!pages.length)throw Error('没有识别到页面。请用「## 标题」开始每一页。')
  return parseBackup(JSON.stringify({name,pages,theme}))
}

// Import the editable text of Harness Lab slides with their stable IDs, without running embedded HTML.
export function fromCourse(slides:string,script:string):Deck {
  const clean=(s:string)=>s.replace(/!\[.*?\]\(.*?\)/g,'').replace(/<br\s*\/?>/gi,'')
    .replace(/<[^>]*>/g,'').replace(/\*\*|^[-#]+\s+|\x60/g,'').trim()
  const notes=new Map<string,string>()
  for(const part of script.split(/^### (?=片\d+)/m)){
    const ref=part.split('\n')[0].match(/<!--\s*(L\d+-P[\w-]+)/)?.[1]
    if(ref)notes.set(ref,part.split('\n').slice(1).filter(s=>s.trim()&&!s.startsWith('>')).map(clean).join('\n').trim())
  }
  const pages:Page[]=[]
  for(const part of slides.split(/^---\s*$/m)){
    const m=part.match(/<!--\s*(L\d+-P[\w-]+)\s+S\d+\s+(\w+)\s*\|\s*([\d.]+)\s*min\s*\|\s*(?:来源[:：])?([\s\S]*?)-->/)
    if(!m)continue
    const rows=part.replace(/<!--[\s\S]*?-->/g,'').split(/\r?\n/)
    const h=rows.findIndex(r=>/^#{1,2} /.test(r))
    const title=h<0?m[1]:clean(rows[h])
    const body:string[]=[]
    let subhead=''
    for(const [i,row] of rows.entries()){
      if(i===h || row.startsWith('```') || /^\s*\|[\s|:-]+\|\s*$/.test(row))continue
      const value=clean(row).replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
        .replace(/^\|\s*|\s*\|$/g,'').replace(/\s*\|\s*/g,'  ·  ')
      if(!value)continue
      if(/^### /.test(row)){
        if(subhead)body.push(subhead)
        subhead=value
      }else{
        body.push(subhead?subhead+'：'+value:value)
        subhead=''
      }
    }
    if(subhead)body.push(subhead)
    const image=rows.find((r,i)=>i!==h&&/^!\[[^\]]*\]\(/.test(r))?.match(/^!\[([^\]]*)\]\(([^)]+)\)/)
    const kind=m[2]==='cover'||m[2]==='divider'?'cover':image && body.length<=2?'figure':'points'
    const imageRef=image?.[2]
    // Number front matter separately before the first source-defined section.
    const preface=pages.every(x=>x.section?.startsWith('0.')) && !heading(title).section
    const chapterTitle=m[2]==='divider'?title.match(/^([一二三四五六七八九十])、\s*(.+)$/):null
    const numbered=chapterTitle?{section:String('〇一二三四五六七八九十'.indexOf(chapterTitle[1]))+'.0',title:chapterTitle[2]}:heading(title)
    pages.push({...blank(title,kind),...(preface?{section:'0.'+(pages.length+1)}:{}),...numbered,id:m[1],body:body.join('\n'),imageRef,
      source:m[4].trim().slice(0,500),notes:notes.get(m[1])??'',seconds:Math.round(Number(m[3])*60)})
  }
  const expected=slides.match(/<!--\s*L\d+-P[\w-]+\s+S\d+/g)?.length
  if(expected && pages.length!==expected)throw Error('部分页面没有识别成功，请检查片号、版式与时间标记')
  if(!pages.length)throw Error('找不到带稳定片号的 slides.md 页面')
  return parseBackup(JSON.stringify({name:pages[0].title,theme:'jade',pages}))
}
