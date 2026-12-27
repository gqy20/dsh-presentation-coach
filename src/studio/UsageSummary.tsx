import {useEffect,useState} from 'react'
import {api} from '../workspace/transport'

export type UsageSnapshot=import('../workspace/usage').UsageResponse
const compact=(n?:number)=>n===undefined?'—':n<1000?String(n):n<1000000?(n/1000).toFixed(1)+'k':(n/1000000).toFixed(2)+'m'
const money=(n?:number,c?:string)=>n===undefined?'—':(c==='USD'?'$':c??'¥')+n.toFixed(4)
export function UsageSummary({sessionId}:{sessionId?:string}){
  const [data,setData]=useState<UsageSnapshot>()
  const [error,setError]=useState(false)
  useEffect(()=>{
    if(!sessionId){setData({available:false,reason:'关联会话后显示'});return}
    let live=true
    const load=()=>void api('usage',{sessionId}).then(value=>{if(live){setData(value);setError(false)}}).catch(()=>{if(live)setError(true)})
    load()
    const timer=setInterval(load,3000)
    return ()=>{live=false;clearInterval(timer)}
  },[sessionId])
  return <section className="coach-usage" aria-label="当前会话用量">
    <header><strong>当前会话用量</strong><small>{!error&&data?.available?'实时':'未连接'}</small></header>
    {error?<p>宿主用量服务暂不可用</p>:data?.available?<>
      <div className="coach-usage-grid">
        <div><b>{compact(data.input)}</b><small>输入 token</small></div>
        <div><b>{compact(data.output)}</b><small>输出 token</small></div>
        <div><b>{compact(data.cacheRead)}</b><small>缓存命中</small></div>
        <div><b>{compact(data.total)}</b><small>当前上下文</small></div>
        <div><b>{compact(data.toolCalls)}</b><small>工具调用</small></div>
        <div><b>{money(data.cost,data.currency)}</b><small>费用摘要</small></div>
      </div>
      <footer>{data.model??'当前模型'} · {data.updatedAt?new Date(data.updatedAt).toLocaleTimeString('zh-CN',{hour12:false}):'刚刚'}</footer>
    </>:<p>{sessionId?(data?.reason??'等待宿主提供用量'):'仅在 DSH 会话中显示实时用量。当前项目来自本机项目列表。'}</p>}
  </section>
}
