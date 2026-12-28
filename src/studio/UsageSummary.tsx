import type {UsageResponse} from '../workspace/usage'

export function UsageSummary({data}:{data?:UsageResponse}){
  if(!data?.available)return <p role="status">会话用量 · {data?.reason??'用量服务暂不可用'}</p>
  const rows=[['输入（含缓存）',data.input],['缓存读取',data.cacheRead],['输出',data.output],['当前上下文',data.total],['全部工具调用',data.toolCalls]] as const
  return <section className="coach-session-usage" aria-label="当前会话用量">
    <div><strong>会话用量</strong> <small>含其他工具 · token{data.model&&` · ${data.model}`}</small></div>
    <dl>{rows.map(([name,n])=>n!=null&&<div key={name}><dt>{name}</dt><dd>{n.toLocaleString('zh-CN')}{name==='全部工具调用'&&' 次'}</dd></div>)}
      {data.cost!=null&&<div><dt>费用</dt><dd>{data.currency} {data.cost.toFixed(4)}</dd></div>}
    </dl>
    {data.reported!==data.requests&&<small>仅 {data.reported} / {data.requests} 次请求提供了用量</small>}
  </section>
}
