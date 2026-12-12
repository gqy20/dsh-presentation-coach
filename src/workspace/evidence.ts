export type Source = { id: string; text: string }
export type Evidence = { id: string; quote: string }

export function matchEvidence(sources: Source[], proposed: unknown): Evidence[] {
  if (!Array.isArray(proposed)) return []
  const compact = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
  const table = new Map(sources.map(s => [s.id, compact(s.text)]))
  return proposed.filter((e): e is Evidence => {
    if (!e || typeof e.id !== 'string' || typeof e.quote !== 'string') return false
    const quote = compact(e.quote)
    return quote.length >= 5 && table.get(e.id)?.includes(quote) === true
  }).slice(0, 4)
}
