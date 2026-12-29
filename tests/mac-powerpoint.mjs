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
const charts=['column','bar','stacked','line','pie','donut']
deck.pages=charts.map(type=>({...deck.pages[0],id:type,title:`中文图表 Chart 42 · ${type}`,chart:{type}}))
deck.pages[0].notes='PRIVATE-NOTES-42'
deck.pages[2].body='|地区|人数|备用|\n|---|---|---|\n|华东|40|20|\n|华南|60|10|'
deck.pages.push({id:'curves',layout:'course',title:'曲线与动画',source:'',seconds:10,notes:'',effect:'appear',
  course:{kind:'defense-roadmap',images:[]},body:JSON.stringify({curve:true,
    columns:[[{id:'a',label:'输入'}],[{id:'b',label:'验证一'},{id:'c',label:'验证二'}],[{id:'d',label:'汇总'}]],
    edges:[['a','b'],['a','c'],['b','d'],['c','d']]})})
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
const diagram=await zip.file('ppt/slides/slide7.xml').async('string')
assert.match(diagram,/<p:timing>/)
assert.equal(diagram.match(/<a:cubicBezTo>/g)?.length,4)
for(const ext of ['mp4','mp3']){
  const part=zip.file(new RegExp(`^ppt/media/.*\\.${ext}$`))[0]
  assert.deepEqual(await part.async('nodebuffer'),Buffer.from(deck.assets['sample.'+ext].data.split(',')[1],'base64'))
}
assert.deepEqual(await inspectPptx(bytes),{videos:1,audios:1,issues:[]})
await writeFile(join(dir,'中文 样稿.pptx'),bytes)
console.log(dir,'PPTX verified',bytes.length)
const keynote=process.argv.includes('--keynote')
if(keynote||process.argv.includes('--native')){
  const {pdf,media}=await (keynote?checkKeynote:checkPowerPoint)(bytes)
  assert.deepEqual(media.issues,[])
  const path=join(dir,'转换 结果.pdf')
  await writeFile(path,pdf)
  execFileSync('swift',['-',path],{stdio:['pipe','inherit','inherit'],input:`import PDFKit
let d = PDFDocument(url:URL(fileURLWithPath:CommandLine.arguments[1]))!
precondition(${keynote?'d.pageCount == 9':'[9,10].contains(d.pageCount)'})
for i in 0..<d.pageCount {
 let p = d.page(at:i)!, box = p.bounds(for:.mediaBox)
 precondition(abs(box.width/box.height-16.0/9.0)<0.01)
 let text = p.string ?? ""
 precondition(!text.contains("PRIVATE-NOTES-42"))
 if i==0 { precondition(text.contains("中文") && text.contains("42")) }
 if i<6 && !["华东","华南","40","60"].allSatisfy({text.contains($0)}) { print("Missing chart",i+1,text);exit(1) }
 if i==6 && !["输入","验证一","验证二","汇总"].allSatisfy({text.contains($0)}) { print("Missing diagram",text);exit(1) }
 print(i+1,box,text.prefix(100))
 let image = p.thumbnail(of:NSSize(width:640,height:360),for:.mediaBox)
 let png = NSBitmapImageRep(data:image.tiffRepresentation!)!.representation(using:.png,properties:[:])!
 try png.write(to:URL(fileURLWithPath:CommandLine.arguments[1]).deletingLastPathComponent().appendingPathComponent(String(i+1)+".png"))
}`})
}
