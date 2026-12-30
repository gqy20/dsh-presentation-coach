import {CoachError,validation,type Detail} from '../issues'
import type {Creation} from './batch'
import {intents,type ChartOptions} from './chart-options'
import {blocks,chartSource} from './course-blocks'
import {noteSeconds,maxPages,type Deck} from './model'
import {systems,type SystemId} from './systems'
import {storyStats} from './chart-story'
import {layout} from './layout'
import {chartDrawing} from './chart-drawing'

type BriefPage={kind:'cover'|'closing'|'finding'|'change'|keyof typeof intents;title:string;body?:string;notes:string;unit?:string;from?:number}
type Brief={name:string;brief:BriefPage[];source?:string;system?:SystemId;seconds?:number}
const clean=(value:number)=>Number(value.toPrecision(14))
const fail=(message:string):never=>{throw new CoachError('INVALID_BRIEF',message,{help:'brief'})}
function keys(value:unknown,names:string[],where:string){
  if(!value||typeof value!=='object'||Array.isArray(value))fail(where+' 应为对象')
  const extra=Object.keys(value as object).filter(k=>!names.includes(k))
  if(extra.length)fail(where+' 不接受 '+extra.slice(0,3).join('、')+'，可用 '+names.join('、'))
}

// Allocate pauses only after reserving the full speech estimate on every page.
function timing(brief:BriefPage[],seconds?:number){
  const need=brief.map(p=>Math.max(1,noteSeconds(p)))
  if(seconds===undefined)return need.map(n=>Math.max(10,n))
  if(!Number.isInteger(seconds)||seconds<brief.length||seconds>3600)fail('总秒数须为页数至 3600 的整数')
  const total=need.reduce((sum,n)=>sum+n,0)
  if(total>seconds){
    const targets=need.map(n=>Math.max(1,Math.floor(n*seconds/total)))
    throw new CoachError('SPEECH_BUDGET','预计 '+total+' 秒，目标 '+seconds+' 秒。请按页压缩讲稿，建议每页字数上限 '+targets.map(n=>Math.floor(n*2.8)).join('、')+'，不要增加总秒数。',{help:'brief'})
  }
  const extra=seconds-total
  return need.map((n,i)=>n+Math.floor(extra/need.length)+Number(i<extra%need.length))
}

function unsupportedClaim(text:string){
  return text.split(/[。！？；\n]/).some(s=>!/(?:尚无|不足|不能|不可|无法|未能|未证实|不代表|不等于|不说明|并非|难以|不宜|未必|不构成)/.test(s)&&
    /(?:显著(?:地)?(?:降低|减少|增加|升高|改善|提升|降温|提高)|(?:具有|达到|存在)统计(?:学)?显著|(?:证实|证明|导致|造成|归因于|必然)|差异显著)/.test(s))
}
export function briefCreation(input:Brief):Creation{
  keys(input,['name','system','source','seconds','brief'],'简报')
  const {brief,system='editorial',source='',seconds,name}=input
  if(typeof system!=='string'||!Object.hasOwn(systems,system))fail('未知视觉系统，可用 '+Object.keys(systems).join('、'))
  if(typeof source!=='string'||source.length>140||/[\r\n]/.test(source))fail('来源须为 140 字内的单行文本')
  if(!Array.isArray(brief)||!brief.length||brief.length>maxPages)fail('brief 须有 1–'+maxPages+' 页')
  const issues:Detail[]=[]
  const simulated=/模拟|示例数据|假设数据|synthetic|simulated/i.test(source)
  brief.forEach((p,i)=>{
    keys(p,['kind','title','body','notes','unit','from'],'第 '+(i+1)+' 页')
    if(typeof p.kind!=='string'||!['cover','closing','finding','change'].includes(p.kind)&&!Object.hasOwn(intents,p.kind))fail('第 '+(i+1)+' 页 kind 无效，请查 help brief')
    if(typeof p.title!=='string'||!p.title.trim()||typeof p.notes!=='string'||!p.notes.trim()||p.body!==undefined&&typeof p.body!=='string')
      fail('第 '+(i+1)+' 页需要 title、notes 和文本 body')
    if(p.from!==undefined&&p.kind!=='change')fail('仅 change 接受 from')
    if(simulated&&unsupportedClaim([p.title,p.body,p.notes].join('\n')))
      issues.push({page:i+1,code:'EVIDENCE_LIMIT',message:'模拟材料中存在因果或显著性断言，请改成样本内观察并说明证据边界'})
  })
  validation(issues)
  const budgets=timing(brief,seconds)
  const pages=brief.map((p,i):NonNullable<Creation['pages']>[number]=>{
    const base={title:p.title,source,notes:p.notes,seconds:budgets[i]}
    const body=p.body?.trim()??''
    if(p.kind==='cover'||p.kind==='closing')return {...base,variant:p.kind,body}
    if(p.kind==='finding')return {...base,layout:'points',body}
    if(p.kind==='change'){
      const from=p.from??i,previous=brief[from-1]
      if(!Number.isInteger(from)||from<1||from>i||previous?.kind!=='gap'||body)
        fail('第 '+(i+1)+' 页 change 只需 from 指向前面的 gap 页，勿重复填写 body')
      const {table}=blocks(chartSource(previous.body??''))
      const rows=table.slice(1)
      if(rows.length<2||rows.length>20||table.some(r=>r.length!==3)||rows.some(r=>r.slice(1).some(v=>!/^[-+]?\d+(?:\.\d+)?$/.test(v))))fail('gap 需要类别与两列数值，2–20 行')
      const values=rows.map(r=>clean(Math.abs(Number(r[1])-Number(r[2]))))
      const peak=values.indexOf(Math.max(...values))
      const data=[[table[0][0],'绝对差值'],...rows.map((r,k)=>[r[0],String(values[k])])]
      const chart:ChartOptions={type:'column',unit:previous.unit,highlight:'peak',grid:false,
        ...(peak<values.length-1&&{interval:[peak+1,values.length]})}
      return {...base,variant:'chart',chart,body:data.map(row=>'|'+row.map(v=>v.replaceAll('|','\\|')).join('|')+'|').join('\n')}
    }
    return {...base,variant:'chart',body,chart:{type:'auto',intent:p.kind,unit:p.unit}}
  })
  return {name,pages,footer:'source',design:{visual:{system,style:'research-brief'},numbering:false}}
}

// Only normalize new AI drafts. Do not reinterpret an existing deck, editor choice or explicit chart request.
export function prepareCreation(input:Creation,explicitChart=false):Creation{
  if(!Array.isArray(input?.pages))return input
  const visual=input.design?.visual
  const design=visual&&typeof visual==='object'&&!Array.isArray(visual)?{...input.design,visual:{...visual}}:undefined
  if(design){
    for(const key of ['purpose','weight','density'])Reflect.deleteProperty(design.visual,key)
  }
  const pages=input.pages.map((p,i)=>{
    if(!p||typeof p!=='object')return p
    if(p.layout==='compare'&&typeof p.body==='string'){
      const parts=p.body.trim().split(/\n\s*(?=右(?:栏|侧)?[：:])/)
      if(parts.length===2&&/^左(?:栏|侧)?[：:]/.test(parts[0])){
        const body=parts.map(s=>s.replace(/^[左右](?:栏|侧)?[：:]\s*/,'').trim().replace(/\n+\s*[·•*-]?\s*/g,'；').replace(/^([^；]{1,14})[；]|^(.{1,14})——/,(_,a,b)=>(a??b)+'：')).join('\n')
        if(i===input.pages!.length-1&&visual?.system&&!p.canvas&&!p.images)return {...p,layout:'course' as const,variant:'closing' as const,body}
        return {...p,body}
      }
    }
    const c=p.chart
    if(!explicitChart&&c&&typeof p.body==='string'&&!c.sort&&!Object.hasOwn(p,'animations')){
      const {table}=blocks(chartSource(p.body))
      if(table[0]?.length===3&&table.length>2&&table.every(r=>r.length===3)){
        if(c.type==='line'&&(c.intent==='gap'||c.highlight==='gap'))return {...p,chart:{...c,type:'difference' as const,highlight:'gap' as const}}
        if(c.type==='column'&&table.length===3&&/差距|差值|温差|相差|差异/.test(p.title??'')&&
           /地点|样区|组别|对象|地区|场地/.test(table[0][0])&&c.intent==='compare'&&!c.interval){
          const body=table[0].map((_,j)=>'|'+table.map((r,k)=>j===0&&k===0?'指标':r[j].replaceAll('|','\\|')).join('|')+'|').join('\n')
          return {...p,body,chart:{...c,type:'dumbbell' as const,intent:'paired' as const,highlight:'gap' as const,colors:undefined}}
        }
      }
    }
    return p
  })
  return {...input,pages,...(design&&{design})}
}

export function creationReview(deck:Deck){
  const charts:{page:number;type:string;summary?:string}[]=[],risks:string[]=[]
  let speaking=0
  for(const [i,p] of deck.pages.entries()){
    if(p.hidden)continue
    speaking+=noteSeconds(p)
    const sheet=layout(deck,i)
    const chart=sheet.items.find(n=>n.kind==='chart')
    if(chart)charts.push({page:i+1,type:chart.chartType??'bar',...(chart.story&&{summary:chartDrawing(chart).summary})})
    for(const warning of sheet.warnings)risks.push((i+1)+' · '+warning)
    for(const f of sheet.findings)if(f.level!=='suggestion')risks.push((i+1)+' · '+f.code)
    if(chart?.story&&storyStats(chart).mode==='peak'&&chart.series.length>1&&/差距|差值|温差|差异/.test(p.title))
      risks.push((i+1)+' · 核对是否应强调差值而非单个峰值')
    if(/模拟|示例数据/.test(p.source+' '+p.body+' '+p.notes)&&unsupportedClaim([p.title,p.body,p.notes].join('\n')))
      risks.push((i+1)+' · 核对模拟数据的因果表述')
  }
  return {speakingSeconds:speaking,charts:charts.slice(0,12),risks:risks.slice(0,8),riskCount:risks.length}
}
