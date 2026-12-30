import type {UsageResponse} from '../workspace/usage'

export function UsageSummary({data}:{data?:UsageResponse}){
  if(!data?.available)return <p role="status">{data?.reason??'会话用量暂不可用'}</p>
  const context=data.contextKind==='estimate'?'预计上下文':data.contextKind==='last'?'上次请求上下文':'当前上下文'
  const source=data.source&&{native:'DSH 统计',events:'会话事件',timeline:'dsh-context'}[data.source]
  const rows=[['输入（含缓存）',data.input],['缓存读取',data.cacheRead],['输出',data.output],[context,data.total],['工具调用',data.toolCalls,' 次']] as const
  return <section className="coach-session-usage" aria-label="当前会话用量">
    <div><strong>会话用量</strong> <small>含其他工具 · token{source&&` · ${source}`}{data.model&&` · ${data.model}`}</small></div>
    <dl>{rows.map(([name,n,unit])=>n!=null&&<div key={name}><dt>{name}</dt><dd>{n.toLocaleString('zh-CN')}{unit}</dd></div>)}
      {data.cost!=null&&<div><dt>费用</dt><dd>{data.currency} {data.cost.toFixed(4)}</dd></div>}
    </dl>
    {data.reported!==data.requests&&<small>仅 {data.reported} / {data.requests} 次请求提供了用量</small>}
  </section>
}
