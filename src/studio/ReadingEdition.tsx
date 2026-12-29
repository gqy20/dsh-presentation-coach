import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import type {Deck} from './model'
import {Preview} from './Preview'
import {ReadingFrames} from './ReadingFrames'
import {emptyEdit,readingEdition,readingStamps,sourceImages,type ReadingEdit,type Stamps} from './reading-edition'
import {loadReading,saveReading,type ReadingRecord} from './reading-storage'

type Props={projectId:string;deck:Deck;active:number;close:()=>void;output:(deck:Deck,format:'pdf'|'pptx')=>Promise<void>}
const message=(error:unknown)=>error instanceof Error?error.message:'阅读版操作未完成，请重试'

function Excerpt({notes,add,cancel}:{notes:string;add:(text:string)=>void;cancel:()=>void}){
  const [selection,select]=useState('')
  return <div className="read-fields">
    <label>选中允许公开的讲稿片段<textarea readOnly rows={6} value={notes} onSelect={e=>{
      const node=e.currentTarget
      select(node.value.slice(node.selectionStart,node.selectionEnd).trim())
    }}/></label>
    <div className="batch-row">
      <button onClick={cancel}>取消摘录</button>
      <button disabled={!selection} onClick={()=>add(selection)}>确认加入{selection?` ${selection.length} 字`:''}</button>
    </div>
  </div>
}

export function ReadingEdition(props:Props){return <Editor key={props.projectId} {...props}/>}
function Editor({projectId,deck,active,close,output}:Props){
  const modal=useRef<HTMLDialogElement>(null)
  const [record,setRecord]=useState<ReadingRecord>(),[bound,bind]=useState<{deck:Deck;stamps:Stamps}>()
  const [id,go]=useState(deck.pages[active-1]?.id),[original,compare]=useState(false)
  const [dirty,touch]=useState(false),[busy,lock]=useState(false),[excerpt,showNotes]=useState(false)
  const [confirm,ask]=useState<'clear'|'discard'>(),[error,fail]=useState(''),[status,notify]=useState('')
  const [format,choose]=useState<'pdf'|'pptx'>('pdf')
  useLayoutEffect(()=>{
    const node=modal.current!
    node.showModal()
    return ()=>node.close()
  },[])
  useEffect(()=>{
    let live=true
    loadReading(projectId).then(data=>{if(live)setRecord(data)},e=>{if(live)fail(message(e))})
    return ()=>{live=false}
  },[projectId])
  useEffect(()=>{
    let live=true
    showNotes(false);notify('')
    readingStamps(deck).then(stamps=>{if(live)bind({deck,stamps})},e=>{if(live)fail(message(e))})
    return ()=>{live=false}
  },[deck])
  const stamps=bound?.deck===deck?bound.stamps:undefined
  const view=useMemo(()=>record&&stamps?readingEdition(deck,record.edits,stamps):undefined,[deck,record,stamps])
  const rows=view?.rows??[],row=rows.find(r=>r.source.id===id)??rows[0],source=row?.source
  const stamp=source&&stamps?.get(source.id),edit=stamp&&(record?.edits.get(source.id)??emptyEdit(source,stamp))
  const at=rows.indexOf(row),issues=rows.filter(r=>r.issue)
  const images=source&&!source.clip?sourceImages(deck,source):new Map()
  const media=source?.clip&&deck.assets?.[source.clip]?.data
  const oldFrames=!!edit?.frames.length&&(!stamp?.media||stamp.media!==edit.media)
  const inactive=record&&stamps?[...record.edits.keys()].filter(key=>!stamps.has(key)).length:0
  const additions=record?.visible?rows.filter(r=>!record.visible!.includes(r.source.id)):[]
  function move(next:string){go(next);showNotes(false);compare(false);notify('')}
  function change(patch:Partial<ReadingEdit>){
    if(!record||!edit||busy)return
    const edits=new Map(record.edits)
    edits.set(source.id,{...edit,...patch})
    setRecord({...record,edits});touch(true);compare(false);notify('');fail('')
  }
  function leave(){if(!busy){if(dirty)ask('discard');else close()}}
  async function run(action:'clear'|'save'|'output'){
    if(!record||busy)return
    lock(true);fail('');notify('');ask(undefined)
    try{
      if(action==='output'){
        if(view?.ready){await output(view.edition,format);notify(`已请求下载阅读版 ${format.toUpperCase()}`)}
      }else{
        const clear=action==='clear',visible=clear?undefined:rows.map(r=>r.source.id)
        const version=await saveReading(projectId,record.version,clear?undefined:record.edits,visible)
        setRecord({version,visible,edits:clear?new Map():record.edits});touch(false);showNotes(false);compare(false)
        notify(clear?'本机阅读版已清空':'阅读版已保存到本机')
      }
    }catch(e){fail(message(e))}finally{lock(false)}
  }
  const showSource=original||!!row?.issue&&!row.stale
  return <dialog ref={modal} className="draft-batch reading-edition" aria-label="阅读版" onKeyDown={e=>e.stopPropagation()}
    onDrop={e=>{e.preventDefault();e.stopPropagation()}} onCancel={e=>{e.preventDefault();if(confirm)ask(undefined);else if(excerpt)showNotes(false);else leave()}}>
    <header><strong>阅读版</strong>{view&&<small>{view.edition.pages.length} 页{dirty?' · 未保存':''}</small>}
      <button disabled={busy||!!confirm} onClick={leave}>关闭</button>
    </header>
    {!view&&!error&&<p role="status">正在核对原稿与本机阅读版…</p>}
    {view?.error&&<p role="alert">{view.error}</p>}
    {view&&row&&edit&&stamp&&<div className="read-work" inert={busy||!!confirm}>
      <div className="read-main">
        <div className="batch-row read-nav">
          <button disabled={at===0} onClick={()=>move(rows[at-1].source.id)}>上一页</button>
          <select aria-label="原页" value={source.id} onChange={e=>move(e.target.value)}>
            {rows.map(r=><option key={r.source.id} value={r.source.id}>{r.number}. {r.source.title||'无标题'}{r.issue?' · 待处理':''}</option>)}
          </select>
          <button disabled={at===rows.length-1} onClick={()=>move(rows[at+1].source.id)}>下一页</button>
        </div>
        <div className="read-paper">
          <Preview deck={showSource?deck:view.edition} index={showSource?row.number-1:row.index}/>
        </div>
        <div className="batch-row">
          <small>{showSource?`演讲版第 ${row.number} 页`:`阅读版第 ${row.index+1} 页`}</small>
          {edit.mode!=='original'&&(!row.issue||row.stale)&&<button aria-pressed={original} onClick={()=>compare(!original)}>{original?'看阅读版':'对照原页'}</button>}
          {!!additions.length&&<button onClick={()=>move((additions.find(r=>r.number>row.number)??additions[0]).source.id)}>新增 {additions.length} 页</button>}
          {!!issues.length&&<button className="read-issue" onClick={()=>move((issues.find(r=>r.number>row.number)??issues[0]).source.id)}>待处理 {issues.length} 页</button>}
        </div>
      </div>
      <div className="read-fields read-controls" key={source.id}>
        {row.issue&&<p className="read-issue" role="status">{row.issue}</p>}
        {row.stale&&!oldFrames&&<button onClick={()=>change({...stamp,mode:source.clip?'replace':edit.mode})}>已核对原稿，保留阅读版修改</button>}
        {oldFrames&&<button onClick={()=>change({frames:[],media:stamp.media})}>清除旧帧</button>}
        {!source.clip?<label>版式<select value={edit.mode} onChange={e=>{showNotes(false);change({mode:e.target.value as ReadingEdit['mode']})}}>
          <option value="original">沿用原页</option><option value="append">原页后加说明</option><option value="replace">改用图文页</option>
        </select></label>:<small>媒体页在阅读版中转为静态图文。</small>}
        {edit.mode==='original'&&!source.clip?<p>保留原页的图文和排版。需要补充背景时，可在原页后加一页说明。</p>:<>
          <label>阅读标题<input maxLength={160} placeholder={source.title||'填写标题'} value={edit.title} onChange={e=>change({title:e.target.value})}/></label>
          <label>阅读说明<textarea rows={5} maxLength={2000} value={edit.text} placeholder="写下读者需要知道的背景、证据或结论" onChange={e=>change({text:e.target.value})}/></label>
          {excerpt?<Excerpt notes={source.notes} cancel={()=>showNotes(false)} add={text=>{
            const next=[edit.text,text].filter(Boolean).join('\n')
            if(next.length>2000){fail('摘录后超过 2000 字，请缩短选区');return}
            change({text:next});showNotes(false)
          }}/>:<div className="batch-row">
            {!!source.notes.trim()&&<button onClick={()=>showNotes(true)}>从讲稿摘录</button>}
            {!!source.clip&&!!source.body.trim()&&!edit.text&&<button onClick={()=>change({text:source.body})}>使用原页说明</button>}
          </div>}
          {!source.clip&&(!!images.size||!!edit.image)&&<div className="batch-row read-images" role="group" aria-label="原图">
            <button aria-pressed={!edit.image} onClick={()=>change({image:undefined})}>无配图</button>
            {[...images].map(([key,pic],i)=><button aria-label={`原图 ${i+1}`} key={key} aria-pressed={edit.image===key} onClick={()=>change({image:key})}><img src={pic.data} alt=""/></button>)}
          </div>}
          {!oldFrames&&media?.startsWith('data:video/')&&<ReadingFrames key={source.id} src={media} value={edit.frames} disabled={busy} onChange={frames=>change({frames,media:stamp.media})}/>}
        </>}
      </div>
    </div>}
    {error&&<p role="alert">{error}</p>}
    {status&&<small role="status">{status}</small>}
    {confirm?<div className="batch-row" role="alert">
      <p>{confirm==='clear'?'清空本项目在本机的全部阅读版修改、摘录和视频帧？演讲版不受影响。':'放弃未保存的阅读版修改？'}</p>
      <button autoFocus onClick={()=>ask(undefined)}>取消</button>
      {confirm==='clear'?<button onClick={()=>void run('clear')}>确认清空</button>:<button onClick={close}>放弃并关闭</button>}
    </div>:record&&<>
      <small>修改只保存在本机。导出跳过隐藏页，移除讲稿、动画和音视频，保留已加入的摘录与画面。{inactive>0&&`另保留 ${inactive} 页已删除或隐藏的修改，不导出。`}</small>
      <fieldset className="batch-row read-actions" disabled={busy}>
        {!!(record.version||dirty)&&<button onClick={()=>ask('clear')}>清空本机记录</button>}
        <button disabled={!view||!dirty&&!additions.length} onClick={()=>void run('save')}>保存阅读版</button>
        <select aria-label="阅读版格式" value={format} onChange={e=>choose(e.target.value as 'pdf'|'pptx')}><option value="pdf">PDF</option><option value="pptx">PPTX</option></select>
        <button className="read-output" disabled={!view?.ready} onClick={()=>void run('output')}>导出阅读版</button>
      </fieldset>
    </>}
  </dialog>
}
