import {impressCopy,preflight} from './preflight'
import {useRef,useState,type RefObject} from 'react'
import {prepareFormulas} from './math-client'
import {sameDeck} from '../workspace/formats'
import {download,ExportCache,type OutputFormat} from './actions'
import {openDirectory,outputFiles} from './directory'
import {checkpoint} from './model'
import {startMetric} from './performance'
import {CoachError} from '../issues'
import type {Grant} from './Scope'
import {draftPlanner,type Sheet} from './layout'
import {message,type DraftState} from './useProjectDraft'

export function useStudioExport(state:DraftState,planner:ReturnType<typeof draftPlanner>,idx:number,grant:Grant,scopeNow:RefObject<Grant>){
  const {p,current,set,queue,live,pendingSave,flush,directory,setConfirmation}=state
  const draft=p.draft
  const [cache]=useState(()=>new ExportCache())
  const [exporting,showExport]=useState('')
  const exportingRef=useRef(false)
  const [exportError,setExportError]=useState('')
  const [inspection,review]=useState<{draft:typeof draft;sheets:Sheet[];initial:OutputFormat}>()
  async function inspect(initial:OutputFormat){
    if(exportingRef.current)return
    exportingRef.current=true
    showExport('检查全稿');setExportError('')
    try{
      await prepareFormulas(draft)
      if(!live.current||current.current.draft!==draft)return
      const full=planner(draft,idx,true)
      review({draft,sheets:full.results.map(row=>row.sheet!),initial})
    }catch(error){setExportError(message(error))}
    finally{exportingRef.current=false;showExport('')}
  }
  async function readingOutput(edition:typeof draft,format:'pdf'|'pptx'){
    if(exportingRef.current)throw Error('正在导出，请稍后重试')
    exportingRef.current=true
    showExport('生成阅读版')
    try{
      await prepareFormulas(edition)
      const full=draftPlanner()(edition,0,true)
      if(full.errors.length)throw Error(full.errors[0])
      const [file]=await new ExportCache().build(edition,full.results.map(row=>row.sheet!),format,{})
      if(!live.current||current.current.draft!==draft)throw Error('演讲版已变化，请重新核对阅读版')
      download(draft,file,'-阅读版.'+format)
    }finally{exportingRef.current=false;showExport('')}
  }
  async function output(request:OutputFormat|'impress',agent=false,traceId=crypto.randomUUID() as string,delivered?:(file:File,sheets:Sheet[])=>void){
    if(exportingRef.current)throw new CoachError('EXPORT_BUSY','正在导出',{next:'check_status'})
    exportingRef.current=true
    const impress=request==='impress'
    const format=impress?'pptx':request
    const label=impress?'LibreOffice 兼容副本':format==='both'?'PPT + PDF':format.toUpperCase()
    showExport('生成 '+label);setExportError('')
    const finish=startMetric('export.'+format,p.id,draft)
    const stats:Record<string,string|number|boolean>={revision:queue.base,traceId}
    try{
      if(!draft.name.trim())throw Error('项目名缺失 · 填写项目名')
      const start=performance.now()
      await prepareFormulas(draft)
      const full=planner(draft,idx,true)
      stats.layoutMs=performance.now()-start
      const sheets=full.results.map(row=>row.sheet!)
      const report=preflight(draft,sheets,format)
      if(full.errors.length&&!agent&&current.current.draft===draft)review({draft,sheets,initial:format})
      if(full.errors.length)throw new CoachError('EXPORT_LAYOUT_INVALID',full.errors[0],{next:'stop'})
      const files=impress
        ?await new ExportCache().build(impressCopy(draft,report.cuts),sheets,'pptx',stats)
        :await cache.build(draft,sheets,format,stats)
      if(!live.current||current.current.draft!==draft||agent&&scopeNow.current!==grant)throw new CoachError('REVISION_CONFLICT','项目或权限已变化，请重新导出',{next:'new_turn'})
      const next=checkpoint(current.current,'导出 '+label)
      if(next!==current.current||pendingSave){
        current.current=next;set(next);await flush(next)
      }
      if(!live.current||current.current.draft!==draft||agent&&scopeNow.current!==grant)throw new CoachError('REVISION_CONFLICT','项目或权限已变化，请重新导出',{next:'new_turn'})
      const risks=report.risks-(impress?report.cuts.length:0)
      const pdfNotice=(risks?'，有 '+risks+' 项风险，请查看「导出前检查」':'')+(stats.imageOnly?'，PDF 为图片版，文字不可搜索或复制':'')
      if(!impress&&directory.current&&directory.current.root.kind!=='file'){
        const base=directory.current
        if(base.deck!==draft&&!sameDeck(base.deck,draft)||await openDirectory(base.root,base)!==base)throw new CoachError('DIRECTORY_CONFLICT','源稿尚未同步，请先处理目录冲突',{next:'stop'})
        const paths=await outputFiles(base,files)
        finish(true,stats)
        setConfirmation({text:label+(paths[0]?.startsWith('dist/')?' 已写入 dist/':' 已导出到本机目录')+pdfNotice})
        delivered?.(files[0],sheets)
        return JSON.stringify({state:'written',base:'源稿目录',paths,imageOnly:!!stats.imageOnly})
      }
      for(const file of files)download(draft,file,(impress?'-LibreOffice.':'.')+file.name.split('.').pop())
      const status='已触发 '+label+' 下载'+pdfNotice
      setConfirmation({text:status})
      delivered?.(files[0],sheets)
      finish(true,stats)
      return JSON.stringify({state:'download_requested',suggestedNames:files.map(file=>impress?file.name.replace(/\.pptx$/,'-LibreOffice.pptx'):file.name),imageOnly:!!stats.imageOnly,
        message:'已触发下载，实际路径与完成状态未知，请查看下载记录，不扫描磁盘。'})
    }catch(error){
      finish(false,stats);setExportError(message(error));throw error
    }finally{exportingRef.current=false;showExport('')}
  }
  return {inspect,report:inspection?.draft===draft?inspection:undefined,closeReport:()=>review(undefined),cache,exporting,exportError,setExportError,output,readingOutput}
}
