// Reads the host JSONL logs for debugging.
// Usage: pnpm run logs:show -- --home <DSH_HOME> [--level debug] [--category speech]
//        [--since ISO] [--last 200] [--full] [--json]
//        pnpm run logs:tail -- --home <DSH_HOME> [--level debug] [--follow]
import { readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }
const FILE_PATTERN = /^host-(\d{4}-\d{2}-\d{2})(?:\.([1-3]))?\.jsonl$/

export function logDir(home) {
  return join(home, 'talk-lab', 'logs')
}

/**
 * Chronological order: date ascending, then generation descending because a
 * higher suffix is an older rotated generation of the same day.
 */
export async function listLogFiles(home) {
  let names
  try {
    names = await readdir(logDir(home))
  } catch {
    return []
  }
  return names
    .map(name => {
      const match = FILE_PATTERN.exec(name)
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

export function matches(entry, { level = 'debug', category, since } = {}) {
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
    home: value('--home') ?? process.env.DSH_HOME ?? process.cwd(),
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
    selected.push(options.json ? line : formatEntry(entry, options.full))
  }
  return selected
}

/** Read newest-first and stop once enough matching lines are collected. */
async function readTail(home, options) {
  const files = (await listLogFiles(home)).reverse()
  const selected = []
  for (const name of files) {
    let text = ''
    try {
      text = await readFile(join(logDir(home), name), 'utf8')
    } catch {
      continue
    }
    selected.unshift(...select(text, options))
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

async function main() {
  const options = optionsFrom(process.argv.slice(2))
  const files = await listLogFiles(options.home)
  if (!files.length && !options.follow) {
    console.log(`暂无日志：${logDir(options.home)}。确认已设置 DSH_HOME，并用 COACH_LOG_LEVEL=debug 重试。`)
    return
  }
  if (options.follow) return follow(options.home, options)
  for (const line of await readTail(options.home, options)) console.log(line)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
