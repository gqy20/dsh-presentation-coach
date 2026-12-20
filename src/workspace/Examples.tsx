import {useEffect,useRef,useState} from 'react'
import {Preview} from '../studio/Preview'
import {parseBackup,type Deck} from '../studio/model'
import {createProject} from '../studio/library'
import {manageProject} from '../studio/managed'
import {api} from './transport'
import {demos} from './demos'

type Card={id:string;count:number;cover:Deck;local?:boolean}
type Preference='pin'|'hide'
const key='coach:examples:v1'
function preferences():Record<string,Preference>{
  try{return JSON.parse(localStorage.getItem(key)??'{}')??{}}catch{return {}}
}

export async function copyProject(deck:Deck){
  const project=await createProject({...deck,name:deck.name+' · 副本'})
  try{await manageProject(project)}catch{
    window.dispatchEvent(new Event('coach-projects-discovered'))
    throw Error('副本已保存至本机，未能关联源稿目录，请从最近项目打开')
  }
  return project.id
}

function builtins(){
  return demos().map((cover,i)=>({id:i?'motion':'charts',cover,count:cover.pages.length}))
}
async function localExamples():Promise<Card[]>{
  const {text}=await api('project-disk',{action:'example'})
  return text?JSON.parse(text).map(({id,count,cover}:Card)=>({
    id:'local-'+id,count,cover:parseBackup(JSON.stringify(cover)),local:true
  })):[]
}
export async function visibleExamples(){
  const prefs=preferences()
  return [...await localExamples(),...builtins()].filter(card=>prefs[card.id]!=='hide')
}
export async function exampleDeck(card:Card){
  const raw=card.local?(await api('project-disk',{action:'example',id:card.id.slice(6)})).text:JSON.stringify(card.cover)
  return parseBackup(raw)
}

function LazyExampleCover({card}:{card:Card}){
  const root=useRef<HTMLDivElement>(null)
  const [ready,setReady]=useState(false)
  useEffect(()=>{
    const node=root.current
    if(!node)return
    if(typeof IntersectionObserver==='undefined'){setReady(true);return}
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(entry=>entry.isIntersecting))return
      setReady(true)
      observer.disconnect()
    },{rootMargin:'160px'})
    observer.observe(node)
    return ()=>observer.disconnect()
  },[])
  return <div ref={root} className="project-thumb">{ready?<Preview deck={card.cover} index={0}/>:<span aria-label="封面加载中">PPT</span>}</div>
}

export function Examples({edit,loading}:{edit:(id:string)=>void;loading:boolean}){
  const [cards,setCards]=useState<Card[]>([])
  const [prefs,setPrefs]=useState(preferences)
  const [manage,setManage]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [show,present]=useState<Deck>()
  useEffect(()=>{
    let alive=true
    const built=builtins()
    setCards(built)
    void localExamples().then(local=>{
      if(alive)setCards([...local,...built])
    }).catch(()=>{if(alive)setError('本机案例目录读取失败，仍可使用内置案例')})
    return ()=>{alive=false}
  },[])
  function mark(id:string,value:Preference){
    const next={...prefs}
    if(next[id]===value)delete next[id]
    else next[id]=value
    try{localStorage.setItem(key,JSON.stringify(next));setPrefs(next)}
    catch{setError('无法保存案例显示设置')}
  }
  async function open(card:Card,copy=false){
    setBusy(true);setError('')
    try{
      const deck=await exampleDeck(card)
      if(!copy){present(deck);return}
      edit(await copyProject(deck))
    }catch(e){setError(e instanceof Error?e.message:'无法读取案例')}
    finally{setBusy(false)}
  }
  const visible=cards.filter(c=>manage||prefs[c.id]!=='hide')
    .sort((a,b)=>Number(prefs[b.id]==='pin')-Number(prefs[a.id]==='pin'))
  return <section className="examples" aria-label="演示案例">
    <header><h2>演示案例</h2><button aria-pressed={manage} onClick={()=>setManage(!manage)}>{manage?'完成':'管理案例'}</button></header>
    {manage&&<p>隐藏仅影响本机首页。每次创建副本都会从原稿恢复，已有项目保持不变。</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="home-projects">{visible.map(card=><article key={card.id}>
      <button className="example-cover" disabled={busy||loading} onClick={()=>void open(card)}>
        <LazyExampleCover card={card}/>
        <strong title={card.cover.name}>{card.cover.name}</strong>
        <small>{prefs[card.id]==='pin'?'置顶 · ':prefs[card.id]==='hide'?'已隐藏 · ':''}{card.local?'本机':'内置'} · {card.count} 页 · 点击演示</small>
      </button>
      <div className="example-actions">
        <button disabled={busy||loading} onClick={()=>void open(card,true)}>{manage?'从原稿恢复副本':'创建副本'}</button>
        {manage&&<>
          <button onClick={()=>mark(card.id,'pin')}>{prefs[card.id]==='pin'?'取消置顶':'置顶'}</button>
          <button onClick={()=>mark(card.id,'hide')}>{prefs[card.id]==='hide'?'显示':'隐藏'}</button>
        </>}
      </div>
    </article>)}</div>
    {show&&<Presentation deck={show} close={()=>present(undefined)}/>}
  </section>
}

export function Presentation({deck,close}:{deck:Deck;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const advance=useRef<(()=>boolean)|null>(null)
  const pages=deck.pages.flatMap((page,i)=>page.hidden?[]:[i])
  const [pos,setPos]=useState(0)
  useEffect(()=>{dialog.current?.showModal()},[])
  const index=pages[pos]
  function next(){
    if(advance.current?.())return
    if(pos+1<pages.length)setPos(pos+1)
    else close()
  }
  return <dialog className="example-show" ref={dialog} onCancel={close} aria-label={deck.name} onKeyDown={e=>{
    e.stopPropagation()
    if(e.key==='ArrowRight'||e.key==='PageDown'||e.key===' '&&e.target===dialog.current){e.preventDefault();next()}
    if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();setPos(Math.max(0,pos-1))}
  }}>
    {index!==undefined?<div onClick={e=>{if(!(e.target as Element).closest('video,audio,a'))next()}}>
      <Preview key={index} playable deck={deck} index={index} play={{animations:deck.pages[index].animations??[],token:index,manual:advance}}/>
    </div>:<p>没有可放映的页面</p>}
    <footer>
      <button onClick={()=>setPos(pos-1)} disabled={!pos}>上一页</button>
      <span>{pages.length?pos+1:0} / {pages.length}</span>
      <button autoFocus onClick={next}>继续</button>
      <button onClick={close}>结束演示</button>
    </footer>
  </dialog>
}
