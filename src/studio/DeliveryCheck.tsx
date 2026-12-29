import {useEffect,useRef,useState} from 'react'
import {PdfReview,type PdfReviewSource} from './PdfReview'
import {verifyPowerPoint} from './powerpoint-check'
import {hostCapabilities} from '../workspace/host-capabilities'
import type {Deck} from './model'
import {createPlanner,type Sheet} from './layout'
import {prepareFormulas} from './math-client'
import type {useStudioExport} from './useStudioExport'

export function DeliveryCheck({draft,output,close,jump}:{draft:Deck;output:ReturnType<typeof useStudioExport>['output'];close:()=>void;jump:(page:number,element?:string)=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const running=useRef<AbortController|null>(null)
  const [progress,setProgress]=useState('')
  const [error,setError]=useState('')
  const [source,setSource]=useState<PdfReviewSource>()
  const [media,setMedia]=useState('')
  const [compare,setCompare]=useState(false)
  const [original]=useState(draft)
  const [mac,setMac]=useState(false)
  const picker=useRef<HTMLInputElement>(null)
  useEffect(()=>{void hostCapabilities().then(({platform})=>setMac(platform==='darwin'))},[])
  const showing=!!source&&compare&&original===draft
  useEffect(()=>{
    const el=dialog.current
    if(!el)return
    el.showModal()
    return ()=>{running.current?.abort();el.close()}
  },[showing])
  async function localPdf(file:File){
    if(running.current)return
    const controller=running.current=new AbortController()
    setProgress('正在准备原稿…');setError('')
    try{
      if(file.size>256*1024*1024||await file.slice(0,5).text()!=='%PDF-')throw Error('请选择 256 MB 以内的 PDF 文件')
      await prepareFormulas(draft)
      if(controller.signal.aborted)return
      const {sheets}=createPlanner()(draft)
      setSource({draft,sheets,file,engine:'Keynote'});setCompare(true)
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:String(e))}
    finally{running.current=null;if(!controller.signal.aborted)setProgress('')}
  }
  async function check(format:'pptx'|'pdf',engine:'Keynote'|'PowerPoint'='PowerPoint'){
    if(running.current)return
    const controller=new AbortController()
    running.current=controller
    const {signal}=controller
    setError('');setProgress('正在生成文件…')
    const receipt:{file?:File;sheets?:Sheet[]}={}
    try{
      await output(format,false,undefined,(file,sheets)=>{receipt.file=file;receipt.sheets=sheets})
      if(signal.aborted)return
      const {file,sheets}=receipt
      if(!file||!sheets)throw Error('未取得导出文件，无法对照')
      if(format==='pdf'){
        setSource({draft,sheets,file});setCompare(true)
      }else{
        setProgress(`已发起导出，正在等待本机 ${engine} 生成静态页面…`)
        const result=await verifyPowerPoint(file,signal,engine)
        if(signal.aborted)return
        const {videos,audios,issues}=result.media
        const charts=engine==='Keynote'?sheets.flatMap((s,i)=>!draft.pages[i].hidden&&s.items.some(n=>n.kind==='chart')?[i+1]:[]):[]
        setMedia([`检测到 ${videos} 个视频、${audios} 个音频。播放效果需另行核对。`,...issues,
          ...(charts.length?[`Keynote 可能漏掉原生图表，请重点核对原稿第 ${charts.join('、')} 页。`]:[])].join(' '))
        setSource({draft,sheets,file:new File([result.pdf],engine+'.pdf',{type:'application/pdf'}),engine})
      }
    }catch(e){
      if(!signal.aborted)setError((receipt.file?'已发起导出，排版核对未完成。':'')+(e instanceof Error?e.message:String(e)))
    }finally{running.current=null;if(!signal.aborted)setProgress('')}
  }
  if(source&&showing)return <PdfReview {...source} close={close} jump={jump}/>
  return <dialog className="draft-batch" aria-label="导出并核对排版" ref={dialog} onCancel={e=>{e.preventDefault();e.stopPropagation();close()}}>
    <header><strong>导出并核对排版</strong><button aria-label="关闭" onClick={close}>×</button></header>
    {original!==draft?<p role="alert">演讲版已变化，请关闭后重新核对。</p>:progress?<p role="status">{progress}</p>:source?<>
      <p>{media}</p><button onClick={()=>setCompare(true)}>查看 {source.engine} 排版</button>
    </>:<>
      <p>仅核对静态画面。所选应用会打开本机临时副本，系统可能提示授权。</p>
      <div className="batch-row" style={{flexWrap:'wrap'}}><button onClick={()=>void check('pdf')}>导出并核对 PDF</button>
        {mac&&<button onClick={()=>void check('pptx','Keynote')}>导出并用 Keynote 核对</button>}
        <button onClick={()=>void check('pptx')}>导出并用 PowerPoint 核对</button></div>
      {mac&&<details><summary>已有 Keynote 导出的 PDF？</summary>
        <p>用 Keynote 打开导出的 PPTX，再导出 PDF。每页放一张幻灯片，不含讲稿、跳过的幻灯片或逐步构建。选择该 PDF 后即可在本机逐页对照。</p>
        <input ref={picker} type="file" hidden accept="application/pdf,.pdf" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void localPdf(file)}}/>
        <button onClick={()=>picker.current?.click()}>选择 Keynote PDF</button></details>}
      {error&&<p role="alert">{error}</p>}
    </>}
  </dialog>
}
