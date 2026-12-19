import {expire} from './artifacts.mjs'
import assert from 'node:assert/strict'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,writeFile,readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {resolve,delimiter} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createPlanner,parseSource,renderPptx} from '../workspace-assets/studio.js'
import {transitionProbe} from './transitions-probe.mjs'

const candidates=[
  process.env.LIBREOFFICE_PATH,
  existsSync('.libreoffice-path')&&(await readFile('.libreoffice-path','utf8')).trim(),
  ...(process.env.PATH??'').split(delimiter).filter(Boolean).flatMap(dir=>
    (process.platform==='win32'?['soffice.com','soffice.exe']:['soffice','libreoffice']).map(name=>resolve(dir,name))),
  'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
  '/usr/bin/soffice','/usr/bin/libreoffice','/usr/local/bin/soffice',
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
].filter(Boolean)
const soffice=candidates.find(p=>existsSync(p))
if(!soffice&&process.argv.includes('--require'))throw Error('未找到 LibreOffice，请设置 LIBREOFFICE_PATH')
if(!soffice){console.log('LibreOffice not found, skipping smoke test');process.exit(0)}

await mkdir('.build-tmp',{recursive:true})
const output=await mkdtemp(resolve('.build-tmp','libreoffice-'))
const probe=transitionProbe()
const expected=probe.deck.pages.map(page=>[page.title,'第一点','第二点','结论'])
for(const kind of ['table','chart']){
  const title=kind==='table'?'原生表格':'多系列图表'
  const sample=parseSource(`<!-- L2-P04 S0 reference | 1min | 来源: 测试 -->
## 1.1 ${title}
<!-- _class: ${kind} -->
|地区|去年|今年|
|---|---|---|
|华东|17|29|
|华南|23|38|`)
  const [page]=sample.pages
  assert.ok(createPlanner()(sample).sheets[0].items.some(item=>item.kind===kind),title)
  probe.deck.pages.push({...page,id:'probe-'+kind})
  expected.push([title,'华东','华南','去年','今年','17','29','23','38'])
}
const pptxPath=resolve(output,'probe.pptx')
await writeFile(pptxPath,new Uint8Array(await renderPptx(probe.deck)))
console.log('Converting with',soffice)
// Fresh Windows profiles can spend over a minute probing devices before opening the file.
execFileSync(soffice,[
  '-env:UserInstallation='+pathToFileURL(resolve(output,'profile')).href,
  '--headless','--norestore','--convert-to','pdf:impress_pdf_Export','--outdir',output,pptxPath
],{
  stdio:'inherit',timeout:300000,
  env:{...process.env,SAL_DISABLE_OPENCL:'1',SAL_DISABLE_DEFAULTPRINTER:'1',SAL_DISABLE_PRINTERLIST:'1'}
})
const pdfPath=resolve(output,'probe.pdf')
if(!existsSync(pdfPath))throw Error('LibreOffice 未生成 PDF，文件可能损坏')
const pdf=await readFile(pdfPath)
if(!pdf.subarray(0,5).toString().startsWith('%PDF-'))throw Error('输出不是有效 PDF')
const task=getDocument({data:new Uint8Array(pdf)})
try{
  const doc=await task.promise
  assert.equal(doc.numPages,expected.length,'LibreOffice 导出页数异常')
  for(const [i,words] of expected.entries()){
    const page=await doc.getPage(i+1)
    const {items}=await page.getTextContent()
    const text=items.map(item=>item.str).join('').replace(/\s/g,'')
    for(const word of words)assert.ok(text.includes(word),`第 ${i+1} 页缺少「${word}」，实际文字为 ${text}`)
  }
  console.log(`LibreOffice OK: ${doc.numPages} pages, ${pdf.length} bytes`)
}finally{await task.destroy()}
await expire('libreoffice',output)
