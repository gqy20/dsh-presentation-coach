// Headless LibreOffice smoke test: converts the transition probe PPTX to PDF.
// Proves a strict OOXML parser can open the file without repair dialogs.
// Requires LibreOffice installed; skips gracefully when absent.
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,writeFile,readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {renderPptx} from '../workspace-assets/studio.js'
import {transitionProbe} from './transitions-probe.mjs'

const candidates=[
  process.env.LIBREOFFICE_PATH,
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  '/usr/bin/soffice','/usr/bin/libreoffice','/usr/local/bin/soffice',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
].filter(Boolean)
const soffice=candidates.find(p=>existsSync(p))
if(!soffice){console.log('LibreOffice not found, skipping smoke test');process.exit(0)}

await mkdir('.build-tmp',{recursive:true})
const output=await mkdtemp(resolve('.build-tmp','libreoffice-'))
const probe=transitionProbe()
const pptxPath=resolve(output,'probe.pptx')
await writeFile(pptxPath,new Uint8Array(await renderPptx(probe.deck)))
console.log('Converting with',soffice)
execFileSync(soffice,['--headless','--convert-to','pdf','--outdir',output,pptxPath],{stdio:'inherit',timeout:60000})
const pdfPath=resolve(output,'probe.pdf')
if(!existsSync(pdfPath))throw Error('LibreOffice 未生成 PDF，文件可能损坏')
const pdf=await readFile(pdfPath)
if(!pdf.subarray(0,5).toString().startsWith('%PDF-'))throw Error('输出不是有效 PDF')
const pages=(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)??[]).length
console.log(`LibreOffice smoke OK: ${pages} pages, ${pdf.length} bytes`)
if(pages<probe.deck.pages.length)throw Error(`PDF 页数 ${pages} 少于预期 ${probe.deck.pages.length}`)
