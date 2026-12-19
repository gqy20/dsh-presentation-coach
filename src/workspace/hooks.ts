import type { Line, Report } from './storage'

export function onCaption<T extends { final: boolean }>(caption: T, enqueueAnalysis: (value: T) => void) {
  if (caption.final) enqueueAnalysis(caption)
}
export function onQuestion(question: string, startResearch: (question: string) => void) {
  if (question) startResearch(question)
}

export function liveContext(r:Report,line:Line,pages:string[]) {
  const previous=r.lines.slice(0,r.lines.indexOf(line)).filter(l=>l.begin<=line.begin)
  const seen = [...new Set(r.visits.filter(v=>v.at<=line.end).map(v=>v.page).reverse())].slice(0,30).reverse()
  const questions = previous.filter(l=>l.question)
  return {
    page:line.page, latest:line.text, spoken:previous.slice(-32).map(l=>l.text),
    seenPages:seen.map(page=>{
      const history=r.reveals?.[page]
      const text=history?history.filter(step=>step.at<=line.end).at(-1)?.text??'':pages[page-1]
      return {page,text}
    }),
    previousQuestions:questions.slice(-15).map(l=>l.question),
    open:questions.filter(l=>!l.resolved).map(l=>({id:l.id,question:l.question,last:l.replies?.at(-1)?.quote})),
  }
}

export function linkReplies(r:Report,line:Line,updates:unknown) {
  const changed:Line[]=[]
  if(!Array.isArray(updates)) return changed
  for(const u of updates){
    const q=r.lines.find(l=>l.id===u?.id)
    if(!q?.question || q.resolved || q.begin>line.begin || r.lines.indexOf(q)>=r.lines.indexOf(line) ||
       typeof u.quote!=='string' || u.quote.trim().length<2 || !line.text.includes(u.quote) ||
       !['partial','answered'].includes(u.status) || q.replies?.some(reply=>reply.lineId===line.id)) continue
    ;(q.replies??=[]).push({lineId:line.id,quote:u.quote,status:u.status,page:line.page,begin:line.begin})
    changed.push(q)
  }
  return changed
}

export function questionStatus(line:Line){
  if(line.resolved) return '已确认解决'
  const last=line.replies?.at(-1)
  return !last ? '待补答' : last.status==='answered' ? '已补答 · 待确认' : '部分补答'
}
