import {useEffect,useState} from 'react'
import type {Analysis} from './call-analysis'
import type {performanceHistory} from './performance-history'
import {api} from './transport'

const hostStages={validateMs:'解析校验',mediaMs:'读取媒体',queueMs:'等待右栏',ackMs:'右栏接收到回执（含处理）'}
export type TraceRow={at:string;tool?:string;action?:string;operation?:string;durationMs?:number;traceId?:string;success?:boolean}&Partial<Record<keyof typeof hostStages,number>>
type Props={sessionId?:string;events:TraceRow[];metrics:TraceRow[];names:Record<string,string>}
type Result={analysis?:Analysis;history:Awaited<ReturnType<typeof performanceHistory>>}
const ms=(n?:number|null)=>n==null?'—':n<1000?`${+n.toFixed(2)} ms`:`${+(n/1000).toFixed(2)} 秒`
const label=(name:string)=>name.replace(/^ppt\./,'')
const sample=(s:Analysis['execution'],n:number)=>ms(s.totalMs)+(s.count&&s.count!==n?`（${s.count}/${n}）`:'')
function CallList({rows,title}:{rows:Analysis['failures'];title:string}){
  if(!rows.length)return null
  return <details><summary>{title}</summary>{rows.map((row,i)=><div key={i} className="coach-setting-row">
    <span>第 {row.turn} 轮{row.step!=null&&` · 步骤 ${row.step}`} · {label(row.name)}{row.retry&&' · 重试'}</span>
    <small>{row.error&&`${row.error} · `}{row.chars} 字符 · 生成 {ms(row.generationMs)} · 调度 {ms(row.dispatchMs)} · 执行 {ms(row.executionMs)} · 整步至返回 {ms(row.stepMs)}</small>
  </div>)}</details>
}
function SessionCalls({data}:{data:Analysis}){
  const tools=data.tools.slice().sort((a,b)=>(b.generation.totalMs??0)+(b.execution.totalMs??0)-(a.generation.totalMs??0)-(a.execution.totalMs??0))
  const reasons:Record<string,string>={REF_MISSING:'未绑定',REF_REVOKED:'关联已解除',REF_SUPERSEDED:'引用已替换',REF_EXPIRED:'引用过期',SCOPE_CHANGED:'权限变化',REVISION_CONFLICT:'版本冲突',BATCH_VALIDATION_FAILED:'批改校验失败',INVALID_FIELDS:'字段错误',UNKNOWN:'其他失败'}
  return <>
    <strong>当前会话 · {data.ppt} 次 PPT 调用</strong>
    <p>参数生成 {sample(data.generation,data.ppt)} · 工具执行 {sample(data.execution,data.ppt)}</p>
    {tools.map(t=><details key={t.name}>
      <summary>{label(t.name)} × {t.calls}　生成 {sample(t.generation,t.calls)} · 执行 {sample(t.execution,t.calls)}</summary>
      <div>参数 {t.chars} 字符 · 重复载荷 {t.repeated} 次 · 重试 {t.retries} 次 · 失败 {t.errors} 次</div>
      <div>执行中位 {ms(t.execution.medianMs)} · P95 {ms(t.execution.p95Ms)} · 最长 {ms(t.execution.maxMs)}</div>
      <div>生成中位 {ms(t.generation.medianMs)} · 最长 {ms(t.generation.maxMs)} · 累计调度 {ms(t.dispatch.totalMs)}</div>
    </details>)}
    <small>生成按参数流计时，调度从模型消息结束算到工具启动。并发耗时可能重叠，缺失记录显示为 —。</small>
    {data.previewReplays>0&&<p>{data.previewReplays} 次批改重复输出了先前预览的修改参数。</p>}
    {data.repeatedPreviews.length>0&&<details><summary>重复预览 · {data.repeatedPreviews.length} 个页码</summary>
      {data.repeatedPreviews.map(([n,count])=>`第 ${n} 页 × ${count}`).join('、')}<div>按请求中的明确页码统计，跨版本合计。</div></details>}
    <CallList title="生成最慢的调用" rows={data.slowGeneration}/>
    <CallList title="执行最慢的调用" rows={data.slowExecution}/>
    {data.failures.length>0&&<p>{Object.entries(data.errorCounts).map(([reason,n])=>`${reasons[reason]??reason} × ${n}`).join('、')}</p>}
    <CallList title="近期失败" rows={data.failures}/>
  </>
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
  return <div className="coach-log-content" style={{lineHeight:1.9,overflowWrap:'anywhere'}}>
    {failed?<p role="alert">无法读取会话统计，请刷新重试。</p>:!result?<p role="status">正在统计…</p>:result.analysis?.ppt?<SessionCalls data={result.analysis}/>:
      <p>{result.analysis?'当前会话暂无 PPT 调用。':'当前会话记录不可用。'}</p>}
    <details><summary>本次运行 · 调用分段</summary>
      {!traces.length&&<p>暂无分段记录。</p>}
      {traces.map(row=>{
        const parts=metrics.filter(m=>m.traceId===row.traceId&&m.operation).reverse()
        const match=result?.analysis?.matched[row.traceId!]
        return <details key={row.traceId}><summary>{new Date(row.at).toLocaleTimeString('zh-CN',{hour12:false})} · {row.tool} · {ms(row.durationMs)} · {row.traceId?.slice(0,8)}{row.action==='tool failed'&&' · 失败'}</summary>
          {match&&<div>按时间匹配当前会话第 {match.turn} 轮 · 参数生成 {ms(match.generationMs)} · 调度 {ms(match.dispatchMs)} · 工具执行 {ms(match.executionMs)} · 整步至返回 {ms(match.stepMs)}</div>}
          {(Object.keys(hostStages) as (keyof typeof hostStages)[]).map(k=>row[k]!=null&&<div key={k}>{hostStages[k]}　{ms(row[k])}</div>)}
          {parts.map((p,i)=><div key={i}>{names[p.operation!]??p.operation}　{ms(p.durationMs)}{p.success===false&&' · 失败'}</div>)}
          <small>分段可能重叠，异步上报的记录需刷新查看。</small>
        </details>
      })}
    </details>
    {result&&<details><summary>本机版本对比</summary>
      {result.history.length?<><small>同项目、同页数和同模式下最近两个构建的成功耗时中位数，新构建记录在前。</small>
        {result.history.map((row,i)=><div className="coach-setting-row" key={i}><span>{names[row.operation]} · {row.pages} 页 · {row.mode}</span>
          <small>{row.versions.map(v=>`${v.build}　${ms(v.medianMs)}（${v.count} 次）`).join(' / ')}</small></div>)}</>:<p>暂无同项目、同页数的跨版本样本。</p>}
    </details>}
  </div>
}
