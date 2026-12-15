import {useRef,useState} from 'react'
import {Feedback} from '../workspace/progress'
import {prepareFormulas} from './math-client'
import {ExportCache,download} from './actions'
import {getProject} from './library'
import {createPlanner} from './layout'
import {startMetric} from './performance'
import type {Project} from './model'

export function MultiExport({list,current}:{list:{id:string;name:string}[];current?:Project}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [selected,pick]=useState<string[]>([])
  const [working,busy]=useState(false)
  const [error,fail]=useState('')
  if(list.length<2)return null
  async function run(){
    if(working||!selected.length)return
    const finish=startMetric('export.multi')
    busy(true);fail('')
    try{
      const files:File[]=[]
      let cursor=0
      async function lane(){
        while(cursor<selected.length){
          const index=cursor++,id=selected[index]
          const project=current?.id===id?current:await getProject(id)
          const {draft}=project
          await prepareFormulas(draft)
          const sheet=createPlanner()(draft)
          if(sheet.errors.length)throw Error(draft.name+' · '+sheet.errors[0])
          const done=startMetric('export.pptx',id,draft)
          const fields={}
          try{
            const [file]=await new ExportCache().build(draft,sheet.sheets,'pptx',fields)
            files[index]=file;done(true,fields)
          }catch(e){done(false,fields);throw e}
        }
      }
      const results=await Promise.allSettled([lane(),lane()])
      for(const result of results)if(result.status==='rejected')throw result.reason
      const path='/dsh-presentation-coach/workspace/studio.js'
      const engine:typeof import('./export')=await import(path)
      const archive=await engine.archive(files)
      download({name:'演示文稿',theme:'jade',pages:[]},archive,'.zip')
      finish(true,{projects:selected.length,bytes:archive.size})
      dialog.current?.close()
    }catch(e){finish(false,{projects:selected.length});fail(e instanceof Error?e.message:'导出失败')}
    finally{busy(false)}
  }
  return <>
    <button onClick={e=>{e.stopPropagation();dialog.current?.showModal()}}>批量导出 PPT</button>
    <dialog className="draft-multi" ref={dialog} aria-label="批量导出 PPT" onClick={e=>e.stopPropagation()} onChange={e=>e.stopPropagation()}>
      <strong>批量导出 PPT · 已选 {selected.length} / {list.length}</strong>
      <div className="draft-multi-list">{list.map(item=><label key={item.id}><input type="checkbox" disabled={working} checked={selected.includes(item.id)}
        onChange={e=>pick(e.target.checked?[...selected,item.id]:selected.filter(id=>id!==item.id))}/>{item.name}</label>)}</div>
      <div className="coach-feedback-anchor"><Feedback error={error} progress="" dismiss={()=>fail('')}/></div>
      <div className="draft-row"><button onClick={()=>dialog.current?.close()}>关闭</button>
        <button disabled={working||!selected.length} onClick={()=>void run()}>{working?'生成中…':'下载 ZIP'}</button></div>
    </dialog>
  </>
}
