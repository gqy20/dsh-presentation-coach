import { useEffect, useRef, useState } from 'react'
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
      const viewport = p.getViewport({ scale: Math.min(2, 1400 / p.getViewport({scale: 1}).width) })
      canvas.current.width = viewport.width; canvas.current.height = viewport.height
      task = p.render({ canvas: canvas.current, viewport })
      return task.promise
    }).catch(e => { if (!disposed) console.error('课件渲染失败', e) })
    return () => { disposed = true; task?.cancel() }
  }, [pdf,page])
  return <canvas ref={canvas} aria-label={'幻灯片 ' + page}/>
}

import { parseDeck, type DeckModel } from '../pptx/deck'
import { SlideCanvas } from '../client/components/SlideCanvas'

type OfficeDeck = { model: DeckModel; numPages: number; destroy: () => void }
export type SlideDocument = OfficeDeck | PDFDocumentProxy

export async function openSavedDeck(file: File): Promise<SlideDocument> {
  if (/\.pdf$/i.test(file.name)) return openPdf(file)
  const model = await parseDeck(await file.arrayBuffer(), {fileName: file.name})
  return {model, numPages: model.slides.length, destroy: () => model.dispose()}
}

function OfficePage({model, page}: {model: DeckModel; page: number}) {
  const container = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const node = container.current!
    const resize = () => setWidth(Math.min(node.clientWidth, window.innerHeight * 0.63 * model.slideWidthEmu / model.slideHeightEmu))
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    window.addEventListener('resize', resize)
    resize()
    return () => { observer.disconnect(); window.removeEventListener('resize', resize) }
  }, [model])
  return <div className="coach-office-page" ref={container}>{width > 0 && <SlideCanvas deck={model} slide={model.slides[page-1]} width={width}/>}</div>
}

export function Slide({pdf, page}: {pdf: SlideDocument; page: number}) {
  return 'model' in pdf ? <OfficePage model={pdf.model} page={page}/> : <PdfPage pdf={pdf} page={page}/>
}
