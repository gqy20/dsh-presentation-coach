// Reads the host JSONL logs for debugging.
// Usage: pnpm run logs:show -- --home <DSH_HOME> [--level debug] [--category speech]
//        [--since ISO] [--last 200] [--full] [--json]
//        pnpm run logs:tail -- --home <DSH_HOME> [--level debug] [--follow]
import { readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { homedir } from 'node:os'

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }
const FILE_PATTERN = /^host-(\d{4}-\d{2}-\d{2})(?:\.([1-3]))?\.jsonl$/

export function logDir(home, performance=false) {
  return join(home, 'talk-lab', performance?'performance':'logs')
}

/**
 * Chronological order: date ascending, then generation descending because a
 * higher suffix is an older rotated generation of the same day.
 */
export async function listLogFiles(home, performance=false) {
  let names
  try {
    names = await readdir(logDir(home,performance))
  } catch {
    return []
  }
  return names
    .map(name => {
      const match = FILE_PATTERN.exec(performance ? name.replace(/^perf-/, 'host-') : name)
      return match ? { name, date: match[1], generation: Number(match[2] ?? 0) } : undefined
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date) || b.generation - a.generation)
    .map(item => item.name)
}

export function parseLine(line) {
  try {
    const entry = JSON.parse(line)
    return entry && typeof entry === 'object' ? entry : null
  } catch {
    return null
  }
}

export function matches(entry, { level = 'debug', category, since, trace, request, session, code } = {}) {
  if (trace && entry.traceId!==trace || request && entry.requestId!==request || session && entry.session!==session || code && entry.code!==code) return false
  if (LEVELS[entry.level] < (LEVELS[level] ?? LEVELS.debug)) return false
  if (category && !String(entry.category ?? '').toLowerCase().includes(category.toLowerCase())) return false
  if (since && Date.parse(entry.at) < Date.parse(since)) return false
  return true
}

function show(value, full) {
  if (value === undefined) return ''
  if (typeof value === 'string') return full ? value : value.length > 240 ? value.slice(0, 237) + '...' : value
  const text = JSON.stringify(value)
  if (full) return text
  return text.length > 240 ? text.slice(0, 237) + '...' : text
}

export function formatEntry(entry, full = false) {
  const fields = Object.entries(entry).filter(([key]) => !['at', 'level', 'category', 'message'].includes(key))
  return [
    entry.at,
    String(entry.level ?? '').toUpperCase().padEnd(5),
    String(entry.category ?? '').padEnd(18),
    entry.message ?? '',
    ...fields.map(([key, value]) => `${key}=${show(value, full)}`),
  ].filter(Boolean).join('  ')
}

function optionsFrom(args) {
  const value = name => {
    const index = args.indexOf(name)
    return index >= 0 ? args[index + 1] : undefined
  }
  return {
    home: value('--home') ?? process.env.DSH_HOME ?? join(homedir(),'.dsh'),
    trace:value('--trace'), request:value('--request'), session:value('--session'), code:value('--code'), summary:args.includes('--summary'),
    level: value('--level') ?? 'debug',
    category: value('--category'),
    since: value('--since'),
    last: Number(value('--last') ?? 100),
    full: args.includes('--full'),
    json: args.includes('--json'),
    follow: args.includes('--follow'),
  }
}

function select(text, options) {
  const selected = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    const entry = parseLine(line)
    if (!entry || !matches(entry, options)) continue
    selected.push(entry)
  }
  return selected
}

/** Read newest-first and stop once enough matching lines are collected. */
async function readTail(home, options, performance=false) {
  const files = (await listLogFiles(home,performance)).reverse()
  const selected = []
  for (const name of files) {
    let text = ''
    try {
      text = await readFile(join(logDir(home,performance), name), 'utf8')
    } catch {
      continue
    }
    selected.unshift(...select(text, options).slice(-options.last))
    if (selected.length >= options.last) break
  }
  return selected.slice(-options.last)
}

async function follow(home, options) {
  let path = (await listLogFiles(home)).at(-1)
  let offset = 0
  let rest = ''
  if (path) {
    const text = await readFile(join(logDir(home), path), 'utf8')
    const lines = text.split('\n')
    rest = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      const entry = parseLine(line)
      if (!entry || !matches(entry, options)) continue
      console.log(options.json ? line : formatEntry(entry, options.full))
    }
    offset = text.length
  }
  const tick = setInterval(async () => {
    const latest = (await listLogFiles(home)).at(-1)
    if (latest && latest !== path) {
      path = latest
      offset = 0
      rest = ''
    }
    if (!path) return
    try {
      const text = await readFile(join(logDir(home), path), 'utf8')
      const fresh = rest + text.slice(offset)
      offset = text.length
      const lines = fresh.split('\n')
      rest = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.trim()) continue
        const entry = parseLine(line)
        if (!entry || !matches(entry, options)) continue
        console.log(options.json ? line : formatEntry(entry, options.full))
      }
    } catch {
      // The file may be rotating; retry next tick.
    }
  }, 1000)
  const stop = () => {
    clearInterval(tick)
    process.exit(0)
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

export function summarize(entries){
  const versions=new Map()
  for(const entry of entries){
    if(entry.category!=='studio'||!['tool failed','tool rejected','tool completed'].includes(entry.message))continue
    const version=entry.pluginVersion??'unknown'
    if(!versions.has(version))versions.set(version,{version,calls:0,errors:0,errorsByCode:{}})
    const row=versions.get(version)
    row.calls++
    if(entry.message==='tool completed')continue
    row.errors++
    const code=/^[A-Z][A-Z0-9_]{1,47}$/.test(entry.code)?entry.code:'UNKNOWN'
    row.errorsByCode[code]=(row.errorsByCode[code]??0)+1
  }
  return [...versions.values()]
}

async function main() {
  const options = optionsFrom(process.argv.slice(2))
  const files = await listLogFiles(options.home)
  if(!Number.isSafeInteger(options.last)||options.last<1)throw Error('--last 需要正整数')
  if(options.follow&&options.summary)throw Error('--summary 不支持实时模式')
  if (!files.length && !options.follow && !options.trace && !options.request) {
    console.log(`暂无日志：${logDir(options.home)}。确认已设置 DSH_HOME，并用 COACH_LOG_LEVEL=debug 重试。`)
    return
  }
  if (options.follow) return follow(options.home, options)
  const rows=await readTail(options.home,options)
  if(options.trace||options.request){
    rows.push(...await readTail(options.home,options,true))
    rows.sort((left,right)=>Date.parse(left.at)-Date.parse(right.at))
  }
  const tail=rows.slice(-options.last)
  if(options.summary)return console.log(JSON.stringify(summarize(tail),null,2))
  for(const entry of tail)console.log(options.json?JSON.stringify(entry):formatEntry(entry,options.full))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
