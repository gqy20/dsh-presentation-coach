import {useEffect,useRef,useState} from 'react'
import {getCover,getProject,projects} from '../studio/library'
import {Preview} from '../studio/Preview'
import type {Deck} from '../studio/model'
import {Examples,Presentation,copyProject} from './Examples'
import {Icon} from '../studio/Tools'
import {compactDate} from './display'

type Entry=Awaited<ReturnType<typeof projects>>[number]
type Open=(id:string,rename?:boolean)=>void
const storageKey='coach:pinned-projects'
function pinnedIds(){
  try{
    const value=JSON.parse(localStorage.getItem(storageKey)??'[]')
    return new Set<string>(Array.isArray(value)?value:[])
  }catch{return new Set<string>()}
}

function ProjectCard({item,pinned,pin,open,disabled,action}:{
  item:Entry;pinned:boolean;pin:()=>void;open:Open;disabled:boolean;action:(copy:boolean)=>void
}){
  const root=useRef<HTMLElement>(null)
  const [cover,setCover]=useState<Deck|null>()
  useEffect(()=>{
    let active=true
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return
      observer.disconnect()
      void getCover(item.id).then(deck=>{if(active)setCover(deck)},()=>{if(active)setCover(null)})
    },{rootMargin:'160px'})
    observer.observe(root.current!)
    return ()=>{active=false;observer.disconnect()}
  },[item.id,item.date])
  const name=item.name||'未命名项目'
  return <article ref={root}>
    <button className="example-cover" aria-label={'打开项目 · '+name} disabled={disabled} onClick={()=>open(item.id)}>
      <div className="project-thumb">{cover?<Preview deck={cover} index={0}/>:cover===null?'封面不可用':'PPT'}</div>
    </button>
    <button className="project-name" disabled={disabled} onClick={()=>open(item.id)}>
      <strong title={name}>{name}</strong>
      <small>{cover&&cover.pages.length+' 页 · '}<time title={'最近保存 · '+new Date(item.date).toLocaleString('zh-CN',{hour12:false})}>{compactDate(item.date)}</time></small>
    </button>
    <div className="example-actions" aria-label="项目操作">
      <button className="project-action" aria-label="放映" title="放映" disabled={disabled} onClick={()=>action(false)}><Icon name="play"/></button>
      <button className="project-action" aria-label="复制" title="复制" disabled={disabled} onClick={()=>action(true)}><Icon name="copy"/></button>
      <button className="project-action" aria-label="重命名" title="重命名" disabled={disabled} onClick={()=>open(item.id,true)}><Icon name="edit"/></button>
      <button className="project-action" aria-label={pinned?'取消置顶':'置顶'} title={pinned?'取消置顶':'置顶'} aria-pressed={pinned} onClick={pin}><Icon name="pin"/></button>
    </div>
  </article>
}

export function ProjectBrowser({list,edit,loading}:{list:Entry[];edit:Open;loading:boolean}){
  const [tab,setTab]=useState('最近项目')
  const [query,search]=useState('')
  const [pins,setPins]=useState(pinnedIds)
  const [show,present]=useState<Deck>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const disabled=busy||loading
  const ordered=[...list].sort((a,b)=>Number(pins.has(b.id))-Number(pins.has(a.id))||b.date-a.date)
  const term=query.trim().toLocaleLowerCase()
  const visible=tab==='最近项目'?ordered.slice(0,6):ordered.filter(item=>(item.name||'未命名项目').toLocaleLowerCase().includes(term))
  function pin(id:string){
    const next=new Set(pins)
    if(!next.delete(id))next.add(id)
    try{localStorage.setItem(storageKey,JSON.stringify([...next]));setPins(next)}
    catch{setError('无法保存置顶设置')}
  }
  async function action(id:string,copy:boolean){
    setBusy(true);setError('')
    try{
      const {draft}=await getProject(id)
      if(copy)edit(await copyProject(draft))
      else present(draft)
    }catch(e){setError(e instanceof Error?e.message:'无法读取项目')}
    finally{setBusy(false)}
  }
  return <section className="project-browser" aria-label="项目浏览">
    <div className="project-tabs" role="group" aria-label="浏览范围">
      {['最近项目','全部项目','演示案例'].map(name=><button key={name} aria-pressed={name===tab}
        disabled={disabled} onClick={()=>{setTab(name);setError('')}}>{name}</button>)}
    </div>
    {error&&<p role="alert">{error}</p>}
    {tab==='全部项目'&&list.length>0&&<input type="search" className="coach-project-query" aria-label="搜索项目" placeholder="搜索项目" value={query} onChange={event=>search(event.currentTarget.value)}/>}
    {tab==='全部项目'&&list.length>0&&!visible.length&&<p role="status">没有匹配的项目</p>}
    {tab==='演示案例'?<Examples edit={edit} loading={disabled}/>:list.length?
      <div className="home-projects draft-recent" role="group" aria-label="本机项目">
        {visible.map(item=><ProjectCard key={item.id} item={item} pinned={pins.has(item.id)}
          pin={()=>pin(item.id)} open={edit} disabled={disabled} action={copy=>void action(item.id,copy)}/>)}
      </div>:<p>还没有项目，可新建、导入或从演示案例创建副本。</p>}
    {show&&<Presentation deck={show} close={()=>present(undefined)}/>}
  </section>
}
