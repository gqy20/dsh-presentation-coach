import type { Line, Report } from '../workspace/storage'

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
