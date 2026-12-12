import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'

GlobalWorkerOptions.workerSrc = '/dsh-presentation-coach/workspace/worker.mjs'

export async function openPdf(file: File) {
  return getDocument({data: await file.arrayBuffer(), useSystemFonts: true}).promise
}
