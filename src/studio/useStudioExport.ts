import {useRef,useState,type RefObject} from 'react'
import {useSessionWork} from '../workspace/progress'
import {sameDeck} from '../workspace/formats'
import {download,ExportCache,type OutputFormat} from './actions'
import {openDirectory,outputFiles} from './directory'
import {checkpoint} from './model'
import {startMetric} from './performance'
import type {Session} from './Conversation'
import type {Grant} from './Scope'
import type {draftPlanner} from './layout'
import {message,type DraftState} from './useProjectDraft'

export function useStudioExport(state:DraftState,session:Session|undefined,planner:ReturnType<typeof draftPlanner>,idx:number,grant:Grant,scopeNow:RefObject<Grant>){
  const {p,current,set,queue,live,pendingSave,flush,directory,setConfirmation}=state
  const draft=p.draft
  const [cache]=useState(()=>new ExportCache())
  const [exporting,showExport]=useState('')
  const exportingRef=useRef(false)
  const [exportError,setExportError]=useState('')
  useSessionWork(session,'export',exporting||(exportError?'导出未完成':''),exporting?'running':'attention')
  async function output(format:OutputFormat,agent=false){
    if(exportingRef.current)throw Error('正在导出')
    exportingRef.current=true
    const label=format==='both'?'PPT + PDF':format.toUpperCase()
    showExport('生成 '+label);setExportError('')
    const finish=startMetric('export.'+format,p.id,draft)
    const stats:Record<string,string|number|boolean>={revision:queue.base}
    try{
      if(!draft.name.trim())throw Error('请填写项目名')
      const start=performance.now()
      const full=planner(draft,idx,true)
      stats.layoutMs=performance.now()-start
      if(full.errors.length)throw Error(full.errors[0])
      const files=await cache.build(draft,full.results.map(row=>row.sheet!),format,stats)
      if(!live.current||current.current.draft!==draft||agent&&scopeNow.current!==grant)throw Error('项目或权限已变化，请重新导出')
      const next=checkpoint(current.current,'导出 '+label)
      if(next!==current.current||pendingSave){
        current.current=next;set(next);await flush(next)
      }
      if(!live.current||current.current.draft!==draft||agent&&scopeNow.current!==grant)throw Error('项目或权限已变化，请重新导出')
      if(directory.current){
        const base=directory.current
        if(base.deck!==draft&&!sameDeck(base.deck,draft)||await openDirectory(base.root,base)!==base)throw Error('源稿尚未同步，请先处理目录冲突')
        await outputFiles(base,files)
        finish(true,stats)
        setConfirmation({text:label+' 已写入 dist/'})
        return label+' 已写入源稿目录的 dist/'
      }
      for(const file of files)download(draft,file,'.'+file.name.split('.').pop())
      const status=stats.imageOnly?'已触发下载，PDF 为图片版，文字不可复制':'已触发 '+label+' 下载'
      if(stats.imageOnly)setConfirmation({text:status})
      finish(true,stats)
      return status
    }catch(error){
      finish(false,stats);setExportError(message(error));throw error
    }finally{exportingRef.current=false;showExport('')}
  }
  return {cache,exporting,exportError,setExportError,output}
}
