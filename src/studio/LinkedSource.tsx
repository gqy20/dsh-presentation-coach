import {useEffect,useRef,useState} from 'react'
import {chooseSourceFiles,lastSourceEdit,mapSourcePages,readStableSource,type Source,type SourceFile} from './source'
import type {Deck} from './model'
import {Icon} from './Tools'

type Props={remember:(source:Source)=>void;source:Source;draft:Deck;blocked:boolean;apply:(deck:Deck,replace:boolean,followId?:string)=>void;detach:()=>void}
export function LinkedSource({remember,source,draft,blocked,apply,detach}:Props){
  const synced=useRef(source)
  const [pending,setPending]=useState<Source>()
  const [choices,setChoices]=useState<ReadonlyMap<string,string>>(new Map())
  const [error,setError]=useState('')
  const [time,setTime]=useState('')
  const [checking,check]=useState(false)
  const latest=useRef({draft,blocked,apply})
  latest.current={draft,blocked,apply}
  const retry=useRef<(files?:SourceFile[])=>Promise<void>>(async()=>{})
  function accept(next:Source,manual:boolean){
    latest.current.apply(next.deck,manual,lastSourceEdit(synced.current.deck,next.deck))
    synced.current=next
    remember(next)
    setPending(undefined)
    setChoices(new Map())
    setTime(new Date().toLocaleTimeString())
  }
  useEffect(()=>{
    let closed=false
    let reading:Promise<void>|undefined
    let seen=source
    async function readUpdate(files:SourceFile[]){
      if(closed||latest.current.blocked)return
      try{
        const base=synced.current
        const next=await readStableSource(files,base)
        if(base!==synced.current)return
        if(closed || latest.current.blocked)return
        if(!next){setPending(undefined);seen=base;return}
        setError('')
        if(next.raw===base.raw){
          if(next.files!==base.files)remember(next)
          synced.current=next
          if(seen.raw!==base.raw){setPending(undefined);setChoices(new Map())}
          seen=next
          return
        }
        if(seen.raw===next.raw)return
        seen=next
        setChoices(new Map())
        if(next.files!==base.files)synced.current={...base,files:next.files}
        if(!next.needsReview&&latest.current.draft===synced.current.deck)accept(next,false)
        else setPending(next)
      }catch(e){
        if(!closed){setPending(undefined);setChoices(new Map());seen=synced.current;setError(e instanceof Error?e.message:'读取失败')}
      }
    }
    function poll(files=synced.current.files){
      return reading??=readUpdate(files).finally(()=>{reading=undefined})
    }
    const interval=source.raw.length>256*1024?1200:350
    const timer=setInterval(()=>{if(!document.hidden)void poll()},interval)
    retry.current=async files=>{
      check(true)
      try{
        if(files)await reading
        await poll(files)
      }finally{if(!closed)check(false)}
    }
    const onFocus=()=>void poll()
    window.addEventListener('focus',onFocus)
    return ()=>{closed=true;clearInterval(timer);window.removeEventListener('focus',onFocus)}
  },[source])
  async function reselect(){
    try{await retry.current(await chooseSourceFiles())}
    catch(err){if(!(err instanceof DOMException&&err.name==='AbortError'))setError(err instanceof Error?err.message:'读取失败')}
  }
  return <div className="draft-source" aria-label="Markdown 来源" data-attention={!!(pending||error)}>
    <span role="status" title={[synced.current.files.map(file=>file.name).join(' + '),time].filter(Boolean).join(' · ')}><Icon name={pending||error?'warning':'link'} size={14}/>{error?'同步暂停 · '+error:pending?.unmatched?'请核对未匹配的片号':pending?.needsReview?'请确认文件中的删页':pending?'本地和文件都有修改':'Markdown 只读关联'}</span>
    {pending?<button disabled={blocked} onClick={()=>accept(mapSourcePages(pending,choices),true)} title="本地稿会存为版本">采用文件</button>:
      <button disabled={blocked||checking} onClick={()=>void retry.current()}>检查更新</button>}
    {error&&<button disabled={blocked||checking} onClick={()=>void reselect()}>重新选择源文件</button>}
    <button onClick={detach}>{pending?'保留本地并断开':'断开'}</button>
    {pending?.unmatched&&<fieldset disabled={blocked}>
      <legend>匹配试讲片号</legend>
      {pending.deck.pages.filter(page=>pending.unmatched!.incoming.includes(page.id)).map(page=><label key={page.id}>
        {page.title||'（无标题）'} <select value={choices.get(page.id)??''} onChange={event=>{
          const next=new Map(choices)
          if(event.target.value)next.set(page.id,event.target.value)
          else next.delete(page.id)
          setChoices(next)
        }}>
          <option value="">作为新页</option>
          {synced.current.deck.pages.filter(prior=>pending.unmatched!.prior.includes(prior.id)).map(prior=><option
            key={prior.id} value={prior.id} disabled={choices.get(page.id)!==prior.id&&[...choices.values()].includes(prior.id)}>
            {prior.title||'（无标题）'}
          </option>)}
        </select>
      </label>)}
    </fieldset>}
  </div>
}
