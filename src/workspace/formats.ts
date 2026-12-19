import { footerOf, normalizePage, sameAssets, type Deck, type Project } from '../studio/model'
import type { Report } from './storage'

// Independent format versions for the three local record kinds. Reading never
// rewrites storage: a failed upgrade leaves the original record untouched, and
// a newer format is refused instead of being guessed at.
export const projectFormat = 2
export const reportFormat = 1

export type Envelope<T> = { format: number; data: T }

const upgradeDeck = (d: Deck): Deck => ({ ...d, pages: d.pages.map(normalizePage) })

function isProject(value: unknown): value is Project {
  const p = value as Project
  return !!p && typeof p.id === 'string' && Number.isInteger(p.revision) &&
    !!p.draft && Array.isArray(p.draft.pages) && Array.isArray(p.versions)
}

export function packProject(p: Project): Envelope<Project> {
  return { format: projectFormat, data: p }
}

// Accept the versioned envelope and the legacy bare project.
export function unpackProject(raw: unknown): Project {
  if (raw === undefined) throw Error('找不到项目，请重新打开制作面板')
  const envelope = raw as Envelope<Project>
  let p: unknown = raw
  if (typeof envelope.format === 'number') {
    if (envelope.format > projectFormat) throw Error('项目来自更新的插件版本，请升级后再打开')
    p = envelope.data
  }
  if (!isProject(p)) throw Error('项目记录损坏，无法读取。原有记录未被改动。')
  return { ...p, draft: upgradeDeck(p.draft), versions: p.versions.map(v => ({ ...v, deck: upgradeDeck(v.deck) })) }
}

// Reports stay bare objects; an absent format field means the legacy layout.
export function checkReport(r: Report): Report {
  if ((r.format ?? 0) > reportFormat) throw Error('记录来自更新的插件版本，请升级后再打开')
  if (typeof r.id !== 'string' || !Array.isArray(r.lines) || !Array.isArray(r.visits))
    throw Error('试讲记录损坏，无法读取。原有记录未被改动。')
  return r
}

export const pendingKey = (id: string) => 'studio:pending:' + id

export type Pending = { format: number; at: number; base: number; draft: Deck }

// The journal is written when an edit happens, not when the window closes.
// A crash between the edit and the debounced commit leaves it recoverable.
export function packPending(base: number, draft: Deck): Pending {
  return { format: projectFormat, at: Date.now(), base, draft }
}

export function unpackPending(raw: unknown): Pending | undefined {
  const p = raw as Pending
  if (!p || (p.format !== 1 && p.format !== projectFormat) || !Number.isInteger(p.base) ||
    !p.draft || !Array.isArray(p.draft.pages) || !p.draft.pages.length) return undefined
  return { ...p, draft: upgradeDeck(p.draft) }
}

function samePage(a:Deck['pages'][number],b:Deck['pages'][number]){
  if(a===b)return true
  const {picture:x,...left}=a,{picture:y,...right}=b
  return x?.data===y?.data&&x?.ratio===y?.ratio&&JSON.stringify(left)===JSON.stringify(right)
}
export function sameDeck(a: Deck, b: Deck): boolean {
  return a.name === b.name && a.theme === b.theme && a.defaultFont === b.defaultFont && JSON.stringify(a.design) === JSON.stringify(b.design) && a.defaultGap === b.defaultGap && footerOf(a) === footerOf(b) && sameAssets(a,b) && a.pages.length === b.pages.length &&
    a.pages.every((p, i) => samePage(p,b.pages[i]))
}
