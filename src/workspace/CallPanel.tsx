import {useEffect,useRef,useState} from 'react'
import type {Analysis} from './call-analysis'
import type {performanceHistory} from './performance-history'
import {api} from './transport'
import {UsageSummary} from '../studio/UsageSummary'
import type {UsageResponse} from './usage'

const hostStages={validateMs:'解析校验',mediaMs:'读取媒体',queueMs:'等待右栏',ackMs:'右栏处理及回执'}
export type TraceRow={at:string;tool?:string;action?:string;operation?:string;durationMs?:number;traceId?:string;success?:boolean}&Partial<Record<keyof typeof hostStages,number>>
type Props={sessionId?:string;events:TraceRow[];metrics:TraceRow[];names:Record<string,string>}
type Result={analysis?:Analysis;usage?:UsageResponse;history:Awaited<ReturnType<typeof performanceHistory>>}
export function ms(n?:number|null){
  if(n==null||!Number.isFinite(n)||n<0)return '—'
  if(n<1000)return `${+n.toFixed(2)} ms`
  if(n<59995)return `${+(n/1000).toFixed(2)} 秒`
  const sec=Math.round(n/1000)
  return `${Math.floor(sec/60)} 分 ${sec%60} 秒`
}
const actions:Record<string,string>={batch:'批量修改',preview:'页面预览',audit:'全稿检查',open:'打开右栏',openProject:'打开项目',projects:'项目列表',examples:'演示案例',duplicate:'复制项目',capabilities:'工具能力',elements:'页面元素',styles:'样式检查',rules:'设计规则',templates:'设计模板',create:'新建演示',help:'工具帮助',status:'关联状态',read:'读取页面',context:'当前选区',outline:'读取大纲',edit:'编辑页面',propose:'修改建议',export:'导出演示',other:'其他操作'}
const label=(name:string)=>name==='ppt.cloud'?'坚果云':actions[name.replace(/^ppt\./,'')]??name
type Tool=Analysis['tools'][number]
const elapsed=(t:Tool)=>(t.generation.totalMs??0)+(t.execution.totalMs??0)
const sample=(s:Analysis['execution'],n:number)=>ms(s.totalMs)+(s.count&&s.count!==n?`（${s.count}/${n}）`:'')
function CallList({rows}:{rows:Analysis['failures']}){
  if(!rows.length)return null
  return <>{rows.map((row,i)=><div key={i} className="coach-call-record">
    <span>第 {row.turn} 轮{row.step!=null&&` · 步骤 ${row.step}`} · {label(row.name)}{row.retry&&' · 重试'}</span>
    <small>{row.error&&`${row.error} · `}{row.chars} 字符 · 生成 {ms(row.generationMs)} · 调度 {ms(row.dispatchMs)} · 执行 {ms(row.executionMs)} · 整步至返回 {ms(row.stepMs)}</small>
  </div>)}</>
}
function SessionCalls({data,view,choose}:{data:Analysis;view:string;choose:(name:string)=>void}){
  const tools=data.tools.slice().sort((a,b)=>elapsed(b)-elapsed(a))
  const max=tools.length&&elapsed(tools[0])||1
  const reasons:Record<string,string>={REF_MISSING:'未绑定',REF_REVOKED:'关联已解除',REF_SUPERSEDED:'引用已替换',REF_EXPIRED:'引用过期',SCOPE_CHANGED:'权限变化',REVISION_CONFLICT:'版本冲突',BATCH_VALIDATION_FAILED:'批改校验失败',INVALID_FIELDS:'字段错误',UNKNOWN:'其他失败'}
  if(view==='failures')return <>
    <p>本会话 · {Object.entries(data.errorCounts).map(([reason,n])=>`${reasons[reason]??reason} × ${n}`).join('、')}</p>
    <CallList rows={data.failures}/>
  </>
  if(view==='generation'||view==='execution')return <CallList rows={view==='generation'?data.slowGeneration:data.slowExecution}/>
  if(view==='repeats')return <>
    {data.previewReplays>0&&<p>{data.previewReplays} 次批量修改重复提交了预览参数。</p>}
    {data.repeatedPreviews.length>0&&<><p>{data.repeatedPreviews.map(([n,count])=>`第 ${n} 页 × ${count}`).join('、')}</p>
      <small>仅统计指定页码的请求，跨版本合计。</small></>}
  </>
  const t=tools.find(tool=>tool.name===view)
  if(t)return <section className="coach-call-detail" aria-label={label(t.name)+'明细'}>
    <strong>{t.name} · {t.calls} 次</strong>
    <table aria-label="调用耗时"><thead><tr><th>耗时</th><th>累计</th><th>中位</th><th>最长</th></tr></thead>
      <tbody>{([['生成',t.generation],['执行',t.execution]] as const).map(([name,s])=><tr key={name}><th>{name}</th><td>{sample(s,t.calls)}</td><td>{ms(s.medianMs)}</td><td>{ms(s.maxMs)}</td></tr>)}</tbody>
    </table>
    <div className="coach-call-stage"><span title="95% 的调用在此时间内完成">执行 P95</span><span>{ms(t.execution.p95Ms)}</span></div>
    <div className="coach-call-stage"><span>累计调度</span><span>{ms(t.dispatch.totalMs)}</span></div>
    <small>参数 {t.chars} 字符{t.repeated>0&&` · 重复参数 ${t.repeated} 次`}{t.retries>0&&` · 重试 ${t.retries} 次`}{t.errors>0&&` · 失败 ${t.errors} 次`}</small>
  </section>
  return <>
    <div className="coach-call-totals"><strong>PPT 调用 {data.ppt} 次</strong>
      <span>参数生成 <b>{sample(data.generation,data.ppt)}</b></span><span>工具执行 <b>{sample(data.execution,data.ppt)}</b></span></div>
    {tools.map(t=><button type="button" key={t.name} className="coach-call-tool" title={'查看'+label(t.name)+'明细'} onClick={()=>choose(t.name)}>
        <span>{label(t.name)} <small>× {t.calls}</small></span>
        <span className="coach-call-bar" role="img" aria-label={`生成 ${sample(t.generation,t.calls)}，执行 ${sample(t.execution,t.calls)}`}>
          <i style={{width:`${100*(t.generation.totalMs??0)/max}%`}}/><i style={{width:`${100*(t.execution.totalMs??0)/max}%`}}/>
        </span>
        <b>{!t.generation.count&&!t.execution.count?'—':`${t.generation.count<t.calls||t.execution.count<t.calls?'≥ ':''}${ms(elapsed(t))}`}</b>
    </button>)}
    <small>并发调用的耗时可能重叠。{tools.some(t=>t.generation.count<t.calls||t.execution.count<t.calls)&&'≥ 表示记录不全，— 表示缺少计时。'}</small>
  </>
}
function TraceList({traces,metrics,names,result}:{traces:TraceRow[];result?:Result}&Pick<Props,'metrics'|'names'>){
  const [id,select]=useState('')
  const row=traces.find(t=>t.traceId===id)??traces[0]
  if(!row)return <p>暂无分段记录。</p>
  const parts=metrics.filter(m=>m.traceId===row.traceId&&m.operation).reverse()
  const match=result?.analysis?.matched[row.traceId!]
  return <section className="coach-call-detail" aria-label="调用分段">
    <select aria-label="调用记录" value={row.traceId} onChange={e=>select(e.target.value)}>
      {traces.map(t=><option key={t.traceId} value={t.traceId}>{new Date(t.at).toLocaleTimeString('zh-CN',{hour12:false})} · {label(t.tool!)} · {ms(t.durationMs)} · {t.traceId?.slice(0,8)}{t.action==='tool failed'&&' · 失败'}</option>)}
    </select>
    {match&&<div>按时间匹配当前会话第 {match.turn} 轮 · 参数生成 {ms(match.generationMs)} · 调度 {ms(match.dispatchMs)} · 工具执行 {ms(match.executionMs)} · 整步至返回 {ms(match.stepMs)}</div>}
    {(Object.keys(hostStages) as (keyof typeof hostStages)[]).map(k=>row[k]!=null&&<div className="coach-call-stage" key={k}><span>{hostStages[k]}</span><span>{ms(row[k])}</span></div>)}
    {parts.map((p,i)=><div className="coach-call-stage" key={i}><span>{names[p.operation!]??p.operation}{p.success===false&&' · 失败'}</span><span>{ms(p.durationMs)}</span></div>)}
    <small>分段可能重叠。刷新可查看新记录。</small>
  </section>
}
export function CallPanel({sessionId,events,metrics,names}:Props){
  const [result,setResult]=useState<Result>()
  const [failed,fail]=useState(false)
  useEffect(()=>{
    let live=true
    void api('call-analysis',{sessionId}).then(data=>{if(live)setResult(data)}).catch(()=>{if(live)fail(true)})
    return ()=>{live=false}
  },[sessionId])
  const traces=events.filter(row=>row.traceId&&row.tool&&row.durationMs!=null&&['batch','preview','create','export','audit'].includes(row.tool))
  const [selected,choose]=useState('overview')
  const picker=useRef<HTMLSelectElement>(null)
  const data=sessionId?result?.analysis:undefined
  const views:Record<string,string>=data?.ppt?{overview:'耗时排行'}:{}
  if(data?.slowGeneration.length)views.generation='生成最慢'
  if(data?.slowExecution.length)views.execution='执行最慢'
  if(data?.previewReplays||data?.repeatedPreviews.length)views.repeats='重复预览'
  if(data?.failures.length)views.failures=`近期失败 · ${data.failures.length}`
  if(data?.ppt||traces.length)views.traces='本次运行 · 调用分段'
  if(data?.ppt||result?.history.length)views.history='本机版本对比'
  const view=Object.hasOwn(views,selected)||data?.tools.some(t=>t.name===selected)?selected:Object.keys(views)[0]
  function navigate(name:string){choose(name);picker.current?.focus()}
  return <div className="coach-log-content coach-calls">
    {failed?<p role="alert">统计请求失败，请刷新。</p>:!result?<p role="status">读取中…</p>:!sessionId?<p>请在 DSH 会话中查看用量</p>:<UsageSummary data={result.usage}/>}
    {data&&!data.ppt&&<p>本会话暂无 PPT 调用</p>}
    {view&&<div className="coach-call-nav">
      <select ref={picker} aria-label="调用分析视图" value={view} onChange={e=>choose(e.target.value)}>
        {Object.entries(views).map(([value,text])=><option key={value} value={value}>{text}</option>)}
        {!!data?.tools.length&&<optgroup label="工具明细">{data.tools.map(t=><option key={t.name} value={t.name}>{label(t.name)}</option>)}</optgroup>}
      </select>
      {view!=='overview'?views.overview&&<button type="button" onClick={()=>navigate('overview')}>返回排行</button>:!!data?.failures.length&&<button type="button" onClick={()=>navigate('failures')}>{views.failures}</button>}
    </div>}
    {view==='traces'?<TraceList traces={traces} metrics={metrics} names={names} result={result}/>:view==='history'&&result?<>
      {result.history.length?<><small>同项目、页数和模式下，最近两版成功调用的耗时中位数。新版在前。</small>
        {result.history.map((row,i)=><div className="coach-call-record" key={i}><span>{names[row.operation]??row.operation} · {row.pages} 页 · {row.mode}</span>
          <small>{row.versions.map(v=>`${v.build}　${ms(v.medianMs)}（${v.count} 次）`).join(' / ')}</small></div>)}</>:<p>暂无同项目、同页数的跨版本样本。</p>}
    </>:data?.ppt?<SessionCalls data={data} view={view} choose={navigate}/>:null}
  </div>
}
