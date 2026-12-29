import {useEffect,useRef,useState} from 'react'
import type {PDFDocumentProxy} from 'pdfjs-dist'
import {openPdf} from '../workspace/slides'
import {width,height,regions,displaced,pageOrder,type Difference} from './pdf-diff'
import type {Deck} from './model'
import type {Sheet} from './layout'

export type PdfReviewSource={draft:Deck;sheets:Sheet[];file:File;engine?:string;includeHidden?:boolean}
type Props=PdfReviewSource & {close:()=>void;jump:(page:number,element?:string)=>void}
type Row={number:number;output:number;issues:Difference[];text:boolean;error?:string}
type View={rows:Row[];pdf:PDFDocumentProxy}
const errorText=(e:unknown)=>e instanceof Error?e.message:'无法解析文件'
const path='/dsh-presentation-coach/workspace/pdf-export.js'
async function render(pdf:PDFDocumentProxy,output:number,sheet:Sheet,signal:AbortSignal,check:boolean){
  const renderer:typeof import('./pdf-export')=await import(path)
  const page=await pdf.getPage(output)
  const before=document.createElement('canvas'),after=document.createElement('canvas'),scratch=document.createElement('canvas')
  before.width=after.width=width;before.height=after.height=height
  scratch.width=2560;scratch.height=1440
  try{
    signal.throwIfAborted()
    const base=before.getContext('2d')!,actual=after.getContext('2d')!
    // Paint both sides at the export scale before the same downsampling pass.
    // Direct small-canvas text rasterization would introduce font hinting drift.
    const ctx=scratch.getContext('2d')!
    ctx.scale(2,2)
    await renderer.paintPage(ctx,sheet)
    base.drawImage(scratch,0,0,width,height)
    ctx.reset()
    signal.throwIfAborted()
    const size=page.getViewport({scale:1})
    const viewport=page.getViewport({scale:Math.min(scratch.width/size.width,scratch.height/size.height)})
    const task=page.render({canvas:scratch,viewport})
    const cancel=()=>task.cancel()
    signal.addEventListener('abort',cancel,{once:true})
    try{await task.promise}finally{signal.removeEventListener('abort',cancel)}
    signal.throwIfAborted()
    actual.drawImage(scratch,0,0,width,height)
    if(!check)return {images:[before.toDataURL(),after.toDataURL()]} as const
    const issues:Difference[]=[]
    if(Math.abs(size.width/size.height-16/9)>.005)issues.push({x:0,y:0,w:1280,h:720,label:`画幅异常，实际 ${Math.round(size.width)} × ${Math.round(size.height)} pt`})
    const {items}=await page.getTextContent()
    const runs=items.flatMap(r=>{
      if(!('str' in r)||!r.str.trim())return []
      const [x,y]=viewport.convertToViewportPoint(r.transform[4],r.transform[5])
      return [{x:x/2,y:y/2,value:r.str}]
    })
    issues.push(...displaced(sheet.items,runs))
    const diff=regions(base.getImageData(0,0,width,height).data,actual.getImageData(0,0,width,height).data,sheet.items)
    issues.push(...diff.filter(d=>!d.element||!issues.some(i=>i.element===d.element)))
    return {issues,text:!!runs.length}
  }finally{
    page.cleanup();before.width=after.width=scratch.width=0
  }
}

export function PdfReview({file,draft,sheets,includeHidden=false,engine='PDF',close,jump}:Props){
  const dialog=useRef<HTMLDialogElement>(null)
  const [view,show]=useState<View>(),[progress,update]=useState('正在打开 PDF…'),[failure,fail]=useState('')
  useEffect(()=>{
    const el=dialog.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller
    let pdf:PDFDocumentProxy|undefined
    show(undefined);fail('');update('正在打开 PDF…')
    void (async()=>{
      if(sheets.length!==draft.pages.length)throw Error('原稿页面与排版结果不一致，请重新导出。')
      pdf=await openPdf(file)
      if(signal.aborted){await pdf.destroy();return}
      const order=pageOrder(draft.pages,pdf.numPages,includeHidden||engine==='PowerPoint'&&pdf.numPages===draft.pages.length)
      const rows:Row[]=[]
      // Keep measurements only. Regenerate the selected pair on demand so a
      // hundred-page deck never retains two hundred full-size page bitmaps.
      for(const [i,number] of order.entries()){
        signal.throwIfAborted()
        const output=i+1
        update(`正在对照 ${output} / ${order.length} · 原稿第 ${number} 页`)
        try{
          const result=await render(pdf,output,sheets[number-1],signal,true)
          if(result.issues)rows.push({number,output,issues:result.issues,text:result.text})
        }catch(e){rows.push({number,output,issues:[],text:false,error:errorText(e)})}
      }
      if(!signal.aborted)show({rows,pdf})
    })().catch(e=>{if(!signal.aborted)fail(errorText(e))})
    return ()=>{controller.abort();void pdf?.destroy().catch(()=>{})}
  },[draft,sheets,file,includeHidden,engine])
  return <dialog className="draft-batch pdf-review" aria-label="导出画面对照" ref={dialog}
    onCancel={e=>{e.preventDefault();close()}} onKeyDown={e=>e.stopPropagation()}>
    <header><strong>{engine} 静态画面对照</strong><button type="button" onClick={close}>关闭</button></header>
    {failure?<p role="alert">检查未完成 · {failure}</p>:view?<Results {...view} sheets={sheets} hidden={draft.pages.filter(p=>p.hidden).length} engine={engine} jump={jump}/>:<p role="status">{progress}</p>}
  </dialog>
}

const flagged=(r:Row)=>!!r.error||!!r.issues.length
function Results({pdf,rows,sheets,hidden,engine,jump}:View & Pick<Props,'sheets'|'jump'> & {engine:string;hidden:number}){
  const marked=rows.filter(flagged)
  const [only,filter]=useState(!!marked.length),[index,select]=useState(0)
  const [mode,setMode]=useState('并排'),[original,toggle]=useState(false)
  const list=only?marked:rows,row=list[index]
  const skipped=sheets.length-rows.length,failed=rows.filter(r=>r.error).length
  const missingText=rows.filter(r=>!r.error&&!r.text).length
  return <>
    <div className="batch-row">
      <span role="status">已对照 {rows.length-failed} 页{skipped>0?`，跳过 ${skipped} 张隐藏页`:hidden>0&&`，按全稿顺序核对（含 ${hidden} 张隐藏页）`}{failed>0&&`，${failed} 页检查失败`}{marked.length>failed?`，${marked.length-failed} 页有差异`:!failed?'，未发现明显差异':''}</span>
      {!!marked.length&&marked.length<rows.length&&<label><input type="checkbox" checked={only} onChange={()=>{
        const next=(only?rows:marked).indexOf(row);filter(!only);select(Math.max(0,next))
      }}/>只看待复核页</label>}
    </div>
    <div className="batch-row">
      <button disabled={!index} onClick={()=>select(index-1)}>上一页</button>
      <select aria-label="对照页面" value={index} onChange={e=>select(Number(e.target.value))}>{list.map((r,i)=><option value={i} key={r.number}>第 {r.number} 页{flagged(r)?' · 待复核':''}</option>)}</select>
      <button disabled={index===list.length-1} onClick={()=>select(index+1)}>下一页</button>
      <div className="batch-row pdf-switch" role="group" aria-label="对照模式">
        {['并排','差异标记','交替查看'].map(m=><button key={m} aria-pressed={mode===m} onClick={()=>{setMode(m);toggle(false)}}>{m}</button>)}
      </div>
    </div>
    {row.error?<p role="alert">第 {row.number} 页检查失败 · {row.error}</p>:<Pair key={row.number} row={row} sheet={sheets[row.number-1]} pdf={pdf} engine={engine} mode={mode} original={original} toggle={()=>toggle(!original)}/>}
    <div className="batch-row">
      <button onClick={()=>jump(row.number)}>返回第 {row.number} 页</button>
      {!!row.issues.length&&<span>复核 {row.issues.length} 处</span>}
      {row.issues.slice(0,8).map((d,i)=>d.element?<button className="pdf-target" key={i} onClick={()=>jump(row.number,d.element)}>{d.label}</button>:<span key={i}>{d.label}</span>)}
      {row.issues.length>8&&<small>仅列出前 8 处</small>}
    </div>
    <small>按原稿顺序对照静态画面，未验证动画及媒体播放。{missingText>0&&`${missingText} 页未提取到文字，仅比较图像。`}</small>
  </>
}

function Pair({pdf,row,sheet,mode,engine,original,toggle}:{pdf:PDFDocumentProxy;row:Row;sheet:Sheet;mode:string;engine:string;original:boolean;toggle:()=>void}){
  const [images,set]=useState<readonly string[]>(),[error,fail]=useState('')
  useEffect(()=>{
    const controller=new AbortController(),{signal}=controller
    void render(pdf,row.output,sheet,signal,false).then(r=>{if(!signal.aborted)set(r.images)}).catch(e=>{if(!signal.aborted)fail(errorText(e))})
    return ()=>controller.abort()
  },[pdf,row,sheet])
  if(error)return <p role="alert">无法显示画面 · {error}</p>
  if(!images)return <p role="status">正在加载画面…</p>
  const split=mode==='并排',flip=mode==='交替查看'
  return <div className="pdf-images" data-split={split}>
    {(split?[0,1]:[flip&&original?0:1]).map(i=>{
      const label=i?`${engine} 第 ${row.output} 页`:`原稿第 ${row.number} 页`
      return <figure key={split?i:0}>
        <figcaption>{label}{flip&&<button onClick={toggle}>切换到{original?'导出画面':'原稿'}</button>}</figcaption>
        <div><img src={images[i]} alt={label}/>
          {mode==='差异标记'&&<svg viewBox="0 0 1280 720" aria-label="差异区域">{row.issues.map(({x,y,w,h,label},i)=><rect key={i} x={x} y={y} width={w} height={h}><title>{label}</title></rect>)}</svg>}
        </div>
      </figure>
    })}
  </div>
}
