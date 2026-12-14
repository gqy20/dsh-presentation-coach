import {useEffect,useRef,useState} from 'react'
import {readSource,type Source} from './source'
import type {Deck} from './model'

type Props={source:Source;draft:Deck;blocked:boolean;apply:(deck:Deck,replace:boolean)=>void;detach:()=>void}
export function LinkedSource({source,draft,blocked,apply,detach}:Props){
  const synced=useRef(source)
  const [pending,setPending]=useState<Source>()
  const [error,setError]=useState('')
  const [time,setTime]=useState('')
  const [checking,check]=useState(false)
  const latest=useRef({draft,blocked,apply})
  latest.current={draft,blocked,apply}
  const retry=useRef<()=>void>(()=>{})
  function accept(next:Source,manual:boolean){
    latest.current.apply(next.deck,manual)
    synced.current=next
    setPending(undefined)
    setTime(new Date().toLocaleTimeString())
  }
  useEffect(()=>{
    let closed=false,reading=false
    let seen=source
    async function poll(){
      if(closed||reading||latest.current.blocked)return
      reading=true
      try{
        const base=synced.current
        const next=await readSource(source.files,base)
        if(base!==synced.current)return
        if(closed || latest.current.blocked)return
        setError('')
        if(seen.raw===next.raw)return
        seen=next
        if(next.raw===synced.current.raw){setPending(undefined);return}
        if(!next.needsReview&&latest.current.draft===synced.current.deck)accept(next,false)
        else setPending(next)
      }catch(e){
        if(!closed){setPending(undefined);seen=synced.current;setError(e instanceof Error?e.message:'读取失败')}
      }finally{reading=false}
    }
    const interval=source.raw.length>256*1024?1200:350
    const timer=setInterval(()=>{if(!document.hidden)void poll()},interval)
    retry.current=()=>{check(true);void poll().finally(()=>{if(!closed)check(false)})}
    window.addEventListener('focus',poll)
    return ()=>{closed=true;clearInterval(timer);window.removeEventListener('focus',poll)}
  },[source])
  return <div className="draft-source" role="status">
    <span>{error?'同步暂停 · '+error:pending?.needsReview?'有页面被删除或无法匹配，未匹配页不继承试讲记录':pending?'本地和文件均有更改':source.files.map(f=>f.name).join(' + ')+(time?' · '+time:' · 只读关联')}</span>
    {pending?<button disabled={blocked} onClick={()=>accept(pending,true)} title="本地稿会存为版本">采用文件并保留旧稿</button>:
      <button disabled={blocked||checking} onClick={()=>retry.current()}>检查更新</button>}
    <button onClick={detach}>{pending?'保留本地并断开':'断开'}</button>
  </div>
}
