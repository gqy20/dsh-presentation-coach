import {useEffect,useRef,useState} from 'react'
import {PdfReview,type PdfReviewSource} from './PdfReview'
import {verifyPowerPoint} from './powerpoint-check'
import type {Deck} from './model'
import type {Sheet} from './layout'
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
  const showing=!!source&&compare&&original===draft
  useEffect(()=>{
    const el=dialog.current
    if(!el)return
    el.showModal()
    return ()=>{running.current?.abort();el.close()}
  },[showing])
  async function check(format:'pptx'|'pdf'){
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
        setProgress('已发起导出，正在等待本机 PowerPoint 生成静态页面…')
        const result=await verifyPowerPoint(file,signal)
        if(signal.aborted)return
        const {videos,audios,issues}=result.media
        setMedia([`检测到 ${videos} 个视频、${audios} 个音频。播放效果需另行核对。`,...issues].join(' '))
        setSource({draft,sheets,file:new File([result.pdf],'PowerPoint.pdf',{type:'application/pdf'}),engine:'PowerPoint'})
      }
    }catch(e){
      if(!signal.aborted)setError((receipt.file?'已发起导出，排版核对未完成。':'')+(e instanceof Error?e.message:String(e)))
    }finally{running.current=null;if(!signal.aborted)setProgress('')}
  }
  if(source&&showing)return <PdfReview {...source} close={close} jump={jump}/>
  return <dialog className="draft-batch" aria-label="导出并核对排版" ref={dialog} onCancel={e=>{e.preventDefault();e.stopPropagation();close()}}>
    <header><strong>导出并核对排版</strong><button aria-label="关闭" onClick={close}>×</button></header>
    {original!==draft?<p role="alert">演讲版已变化，请关闭后重新核对。</p>:progress?<p role="status">{progress}</p>:source?<>
      <p>{media}</p><button onClick={()=>setCompare(true)}>查看 PowerPoint 排版</button>
    </>:<>
      <p>PDF 可直接对照导出页面。核对 PPTX 会在本机启动 PowerPoint 打开临时副本，系统可能提示授权。仅检查静态画面。</p>
      <div className="batch-row"><button onClick={()=>void check('pdf')}>导出并核对 PDF</button><button onClick={()=>void check('pptx')}>导出并用 PowerPoint 核对</button></div>
      {error&&<p role="alert">{error}</p>}
    </>}
  </dialog>
}
