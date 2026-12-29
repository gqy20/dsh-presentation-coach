import type {Deck,Page} from './model'
import type {Line,Report} from '../workspace/storage'

type TrialPage={
  number:number;plannedSeconds?:number;currentSeconds:number;changed?:boolean
  visits:number;dwellSeconds?:number;openEnd?:boolean;speechSeconds?:number
  openQuestions:number;pendingChecks:number
}
type Issue={page:number;code:string;message:string}
const time=(ms:number)=>Number.isFinite(ms)&&ms>=0&&ms<=Number.MAX_SAFE_INTEGER
const seconds=(ms:number)=>Math.round(ms/100)/10
function changed(a:Page,b:Page){
  if(a===b)return false
  return a.picture?.data!==b.picture?.data||a.picture?.ratio!==b.picture?.ratio||
    JSON.stringify({...a,picture:undefined})!==JSON.stringify({...b,picture:undefined})
}

// A transcript belongs to the slide where the sentence began. Do not assign
// its tail to another slide or count overlapping recognition intervals twice.
function speech(lines:Line[],windows:{at:number;end:number}[]){
  let elapsed=0,last=0,i=0
  for(const line of lines.filter(l=>time(l.begin)&&time(l.end)&&l.end>l.begin&&typeof l.text==='string'&&l.text.trim()).sort((a,b)=>a.begin-b.begin)){
    while(i<windows.length&&windows[i].end<=line.begin)i++
    const window=windows[i]
    if(windows.length&&(!window||line.begin+1<window.at))continue
    const start=Math.max(line.begin,last,window?.at??0),end=Math.min(line.end,window?.end??Infinity)
    if(end>start){elapsed+=end-start;last=end}
  }
  return elapsed
}

export function rehearsalAudit(deck:Deck,project:string,report:Report|undefined,numbers:number[],original?:Deck){
  const pages:TrialPage[]=[],issues:Issue[]=[]
  const unavailable=(note:string)=>({available:false,note,pages,issues})
  const binding=report?.studio
  if(!report||!binding||!project||binding.project!==project||!Array.isArray(binding.pages))return unavailable('当前没有与此项目关联的试讲记录。')
  const visits=report.visits
  const valid=visits.every((v,i)=>time(v?.at)&&(!i||v.at>=visits[i-1].at)&&Number.isInteger(v.page)&&v.page>=1&&v.page<=binding.pages.length)
  const notes=['本次试讲的发言时长按转写片段去重估算，停留包含静默。']
  if(!valid)notes.push('翻页记录异常，未统计停留和回看。')
  if(report.interrupted)notes.push('试讲中断，记录可能不完整。')
  if(report.portable)notes.push('复盘副本不含原始核验材料。')
  for(const number of new Set(numbers)){
    if(!Number.isInteger(number))continue
    const page=deck.pages[number-1]
    if(!page?.id)continue
    const index=binding.pages.indexOf(page.id)
    if(index<0||index!==binding.pages.lastIndexOf(page.id))continue
    const lines=report.lines.filter(l=>l?.page===index+1)
    const windows:{at:number;end:number}[]=[]
    if(valid)for(const [i,v] of visits.entries()){
      if(v.page!==index+1||visits[i-1]?.page===v.page)continue
      let j=i+1
      while(visits[j]?.page===v.page)j++
      windows.push({at:v.at,end:visits[j]?.at??Infinity})
    }
    if(!lines.length&&!windows.length)continue
    const prior=original?.pages.find(p=>p.id===page.id)
    const closed=windows.filter(w=>Number.isFinite(w.end))
    const dwell=closed.reduce((sum,w)=>sum+w.end-w.at,0),spoken=speech(lines,windows)
    const openQuestions=lines.filter(l=>typeof l.question==='string'&&l.question.trim()&&!l.resolved).length
    const pendingChecks=lines.reduce((sum,l)=>sum+(Array.isArray(l.checks)?l.checks.filter(c=>c?.status!=='supports'||!c.evidence?.length).length:0),0)
    const row:TrialPage={number,currentSeconds:page.seconds,visits:windows.length,openQuestions,pendingChecks}
    if(prior){row.changed=changed(page,prior);row.plannedSeconds=prior.seconds}
    if(closed.length)row.dwellSeconds=seconds(dwell)
    if(closed.length<windows.length)row.openEnd=true
    if(spoken)row.speechSeconds=seconds(spoken)
    pages.push(row)
    const add=(code:string,message:string)=>issues.push({page:number,code,message})
    if(pendingChecks)add('CHECK_EVIDENCE',`${pendingChecks} 条核查未获充分支持。对照原始引文，补足来源或收窄结论。`)
    if(lines.some(l=>Array.isArray(l.checks)&&!l.checks.length))add('NO_EVIDENCE','有研读未返回可核查的论断。先核对材料，再决定是否将解释补入讲稿。')
    if(openQuestions)add('OPEN_QUESTIONS',`${openQuestions} 个追问待确认。先看后续补答，再决定是否补充解释。`)
    const plan=row.plannedSeconds
    if(plan&&plan>0){
      const limit=1000*(plan+Math.max(10,plan*.25))
      if(spoken>=limit)add('LONG_SPEECH',`发言比原计划多约 ${seconds(spoken-plan*1000)} 秒。回听时留意重复解释，多个独立观点可考虑拆页。`)
      else if(dwell>=limit)add('LONG_STAY',`已计停留比原计划多约 ${seconds(dwell-plan*1000)} 秒。先核对停顿、演示和问答，再决定是否调整时长。`)
    }
    if(windows.length>1)add('REVISITED',`试讲中回到本页 ${windows.length-1} 次。核对前后页是否需要补充指向本页的提示，保留有意回看。`)
  }
  if(!pages.length)return unavailable('所选页面没有可对应的试讲记录。')
  if(pages.some(p=>p.openEnd))notes.push('末次停留缺少结束时间，未计入停留时长。')
  if(pages.some(p=>p.plannedSeconds===undefined))notes.push('部分页面缺少试讲版本，无法核对当时计划和内容变化。')
  if(pages.some(p=>p.changed))notes.push('部分页面已修改，建议需对照当前稿复核。')
  return {available:true,note:notes.join(''),pages,issues}
}
