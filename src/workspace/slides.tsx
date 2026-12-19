import {runPreviewAnimations,type PreviewPlayback} from '../studio/preview-animations'
import { memo, useLayoutEffect, useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

export async function openPdf(file: File): Promise<PDFDocumentProxy> {
  const url = '/dsh-presentation-coach/workspace/pdf.js'
  const engine: typeof import('./pdf-engine') = await import(url)
  return engine.openPdf(file)
}

function PdfPage({ pdf, page }: { pdf: PDFDocumentProxy; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let disposed = false
    let task: ReturnType<Awaited<ReturnType<typeof pdf.getPage>>['render']> | undefined
    void pdf.getPage(page).then(p => {
      if (disposed || !canvas.current) return
      const size = p.getViewport({scale: 1})
      // Preserve detail on HiDPI displays while bounding the canvas for tall pages.
      const target = Math.min(2560, Math.max(1400, canvas.current.clientWidth * window.devicePixelRatio))
      const viewport = p.getViewport({ scale: Math.min(target / size.width, 3200 / size.height) })
      canvas.current.width = viewport.width; canvas.current.height = viewport.height
      task = p.render({ canvas: canvas.current, viewport })
      return task.promise
    }).catch(e => { if (!disposed) console.error('课件渲染失败', e) })
    return () => { disposed = true; task?.cancel() }
  }, [pdf,page])
  return <canvas ref={canvas} aria-label={'幻灯片 ' + page}/>
}

import { parseBackup, type Deck } from '../studio/model'
import { layout } from '../studio/layout'
import { Preview } from '../studio/Preview'
import { parseDeck, type DeckModel } from '../pptx/deck'
import { SlideCanvas } from '../shared/components/SlideCanvas'

type OfficeDeck = { model: DeckModel; numPages: number; destroy: () => void }
type DraftSlides={draft:Deck;numPages:number;destroy:()=>void}
export type SlideDocument = OfficeDeck | PDFDocumentProxy | DraftSlides
export function draftSlides(draft:Deck):DraftSlides {
  return {draft,numPages:draft.pages.length,destroy:()=>{}}
}

export async function openSavedDeck(file: File): Promise<SlideDocument> {
  if(file.name.endsWith('.studio.json'))return draftSlides(parseBackup(await file.text()))
  if (/\.pdf$/i.test(file.name)) return openPdf(file)
  const model = await parseDeck(await file.arrayBuffer(), {fileName: file.name})
  return {model, numPages: model.slides.length, destroy: () => model.dispose()}
}

function OfficePage({model, page,play}: {model: DeckModel; page: number;play?:PreviewPlayback}) {
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const node = container.current!
    const resize = () => setWidth(node.clientWidth)
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    resize()
    return () => observer.disconnect()
  }, [model])
  const ready=width>0
  useLayoutEffect(()=>{
    if(!ready||!container.current||!play?.animations.length)return
    const run=runPreviewAnimations(container.current,play.animations,!!play.manual,play.onVisible,play.resume)
    if(play.manual)play.manual.current=run.next
    return ()=>{if(play.manual)play.manual.current=null;run.cancel()}
  },[ready,model,page,play?.token])
  const missing=model.slides[page-1].shapes.some(s=>s.kind==='text'&&s.unavailable)
  const maxWidth = 'calc(var(--coach-slide-limit, 63vh) * ' + model.slideWidthEmu / model.slideHeightEmu + ')'
  return <div className="coach-office-page" ref={container} style={{maxWidth}}>
    <small className="slide-warning" role="status">{model.slides[page-1].partialMotion?'部分动画不支持，已简化显示':missing?'本页有图表或图示无法还原。请导入原稿导出的 PDF 核对。':'内置预览 · 排版和图表样式可能与原稿不同'}</small>
    {width > 0 && <SlideCanvas deck={model} slide={model.slides[page-1]} width={width}/>}
  </div>
}

export const Slide=memo(function Slide({pdf, page,play}: {pdf: SlideDocument; page: number;play?:PreviewPlayback}) {
  if('draft' in pdf){
    const sheet=layout(pdf.draft,page-1)
    return <div className="coach-draft-slide">
      <Preview playable play={play} deck={pdf.draft} index={page-1} sheet={sheet}/>
      {sheet.errors.length>0&&<small className="slide-warning" title={sheet.errors.join('\n')}>{sheet.errors[0]}</small>}
    </div>
  }
  return 'model' in pdf ? <OfficePage play={play} model={pdf.model} page={page}/> : <PdfPage pdf={pdf} page={page}/>
})
