// Run after pnpm run build:client. --native uses PowerPoint, --keynote uses Keynote.
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import JSZip from 'jszip'
import {renderPptx} from '../workspace-assets/studio.js'

assert.equal(process.platform,'darwin')
await mkdir('.build-tmp',{recursive:true})
const dir=await mkdtemp('.build-tmp/Mac 兼容性-')
const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`export * from './src/workspace/powerpoint-check';export {fromCourse} from './src/studio/model'`},bundle:true,write:false,platform:'node',format:'cjs'})
await writeFile(join(dir,'check.cjs'),bundle.outputFiles[0].contents)
const {fromCourse,inspectPptx,checkPowerPoint,checkKeynote}=createRequire(import.meta.url)('../'+dir+'/check.cjs')
const deck=fromCourse('<!-- L2-P04 S0 reference | 1min | 来源: 测试 -->\n## 1.1 中文图表 Chart 42\n<!-- _class: chart -->\n|地区|人数|\n|---|---|\n|华东|40|\n|华南|60|','')
deck.pages[0].chart={type:'column'}
deck.pages[0].notes='PRIVATE-NOTES-42'
deck.assets={}
for(const [ext,src,codec] of [['mp4','testsrc2=size=320x180:rate=24','libx264'],['mp3','anullsrc=r=44100:cl=stereo','libmp3lame']]){
  const video=ext==='mp4',clip='sample.'+ext
  const bytes=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i',src,'-t','1','-c',codec,...(video?['-movflags','frag_keyframe+empty_moov']:[]),'-f',ext,'pipe:1'])
  deck.assets[clip]={data:`data:${video?'video/mp4':'audio/mpeg'};base64,${bytes.toString('base64')}`}
  deck.pages.push({id:ext,title:video?'视频 Video':'音频 Audio',body:'',source:'',layout:'points',notes:'',clip,seconds:10})
}
deck.pages.push({id:'hidden',title:'隐藏页 Hidden',body:'备用内容',source:'',layout:'points',notes:'',hidden:true,seconds:10})
const bytes=Buffer.from(await renderPptx(deck))
const zip=await JSZip.loadAsync(bytes)
for(const ext of ['mp4','mp3']){
  const part=zip.file(new RegExp(`^ppt/media/.*\\.${ext}$`))[0]
  assert.deepEqual(await part.async('nodebuffer'),Buffer.from(deck.assets['sample.'+ext].data.split(',')[1],'base64'))
}
assert.deepEqual(await inspectPptx(bytes),{videos:1,audios:1,issues:[]})
await writeFile(join(dir,'中文 样稿.pptx'),bytes)
console.log(dir,'PPTX verified',bytes.length)
const keynote=process.argv.includes('--keynote')
if(keynote||process.argv.includes('--native')){
  const {pdf}=await (keynote?checkKeynote:checkPowerPoint)(bytes)
  const path=join(dir,'转换 结果.pdf')
  await writeFile(path,pdf)
  execFileSync('swift',['-',path],{stdio:['pipe','inherit','inherit'],input:`import PDFKit
let d = PDFDocument(url:URL(fileURLWithPath:CommandLine.arguments[1]))!
precondition(${keynote?'d.pageCount == 3':'[3,4].contains(d.pageCount)'})
for i in 0..<d.pageCount {
 let p = d.page(at:i)!, box = p.bounds(for:.mediaBox)
 precondition(abs(box.width/box.height-16.0/9.0)<0.01)
 let text = p.string ?? ""
 precondition(!text.contains("PRIVATE-NOTES-42"))
 if i==0 { precondition(text.contains("中文") && text.contains("42")) }
 print(i+1,box,text.prefix(80))
}`})
}
