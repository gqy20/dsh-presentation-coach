import {capabilities,legacyPptMessage} from './capabilities'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const powershell = join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
function script(name: string) {
  return ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', join(__dirname, name)]
}

export async function convertSlides(bytes: Buffer, format: string | null, pdfOnly=false) {
  if (!format || !['pptx','ppt','pptm','ppsx'].includes(format)) throw new Error('请选择 PPTX 或 PPT')
  if(!capabilities(process.platform).office)throw Error(format==='ppt'?legacyPptMessage:'当前系统使用内置课件预览和图片版 PDF')
  const directory = await mkdtemp(join(tmpdir(), 'dsh-coach-'))
  try {
    const source = join(directory, 'input.' + format)
    await writeFile(source, bytes)
    try {
      await run(powershell, [...script('import-powerpoint.ps1'), '-Source', source, '-Destination', directory,...(pdfOnly?['-PdfOnly']:[])],
        {windowsHide:true, timeout:120000})
    } catch { throw new Error('PowerPoint 未能打开课件。请确认已安装桌面版 PowerPoint，且课件可正常打开。') }
    const pdf = await readFile(join(directory, 'slides.pdf'))
    if(pdf.toString('ascii',0,5)!=='%PDF-')throw Error('PowerPoint 未能生成有效 PDF')
    const notes: string[] = pdfOnly?[]:JSON.parse(await readFile(join(directory, 'notes.json'), 'utf8'))
    return { pdf, notes }
  } finally { await rm(directory, {recursive:true, force:true, maxRetries:3, retryDelay:100}) }
}
