import assert from 'node:assert/strict'
import {access,readFile,writeFile} from 'node:fs/promises'
import {dirname} from 'node:path'
import test from 'node:test'
import {build} from 'esbuild'
import JSZip from 'jszip'
import PptxGenJS from 'pptxgenjs'

const result=await build({stdin:{resolveDir:process.cwd(),contents:`export * from './src/workspace/powerpoint-check';export * from './src/studio/powerpoint-check'`},
  bundle:true,format:'esm',platform:'node',write:false,banner:{js:`import {createRequire} from 'node:module';const require=createRequire(${JSON.stringify(import.meta.url)});`}})
const {inspectPptx,checkPowerPoint,verifyPowerPoint}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const p=new PptxGenJS()
for(const type of ['video','audio']){
  const s=p.addSlide(),extn=type==='video'?'mp4':'mp3'
  s.addMedia({type,extn,data:`data:${type}/${extn};base64,AABBCCDD`,x:1,y:1,w:2,h:2})
  s.addText('中文，中文', {x:1,y:4,w:4,h:1})
}
p.addSlide().addChart('bar',[{name:'测试',labels:['选项'],values:[1]}])
const bytes=Buffer.from(await p.write({outputType:'arraybuffer',compression:true}))
const pdf=Buffer.from('%PDF-1.7\n%%EOF')
const media={videos:1,audios:1,issues:[]}
test('实际导出媒体按引用计数，两个关系只记一次，缺失标页码',async()=>{
  assert.deepEqual(await inspectPptx(bytes),media)
  const zip=await JSZip.loadAsync(bytes)
  zip.remove('ppt/media/media-1-1.mp4')
  const broken=await inspectPptx(await zip.generateAsync({type:'nodebuffer'}))
  assert.equal(broken.videos,0);assert.equal(broken.audios,1);assert.match(broken.issues[0],/第 1 页/)
})
test('拒绝非 PPTX、宏、外部媒体和不支持的平台，均不调用转换器',async()=>{
  let calls=0
  const run=async()=>{calls++}
  await assert.rejects(checkPowerPoint(bytes,'linux',run),/macOS/)
  await assert.rejects(checkPowerPoint(Buffer.from('no'),'darwin',run),/PPTX/)
  const zip=await JSZip.loadAsync(bytes)
  zip.file('ppt/vbaProject.bin','test')
  await assert.rejects(checkPowerPoint(await zip.generateAsync({type:'nodebuffer'}),'darwin',run),/外部资源/)
  zip.remove('ppt/vbaProject.bin')
  const path='ppt/slides/_rels/slide1.xml.rels'
  zip.file(path,(await zip.file(path).async('string')).replace('Target="../media/', 'TargetMode="External" Target="https://example.org/'))
  await assert.rejects(checkPowerPoint(await zip.generateAsync({type:'nodebuffer'}),'win32',run),/外部资源/)
  assert.equal(calls,0)
})
test('转换器只访问随机副本，成功和异常均清理，超时及并发提示不泄露路径',async()=>{
  let folder
  for(const platform of ['darwin','win32']){
    const checked=await checkPowerPoint(bytes,platform,async(source,dest,os)=>{
      assert.equal(os,platform);assert.deepEqual(await readFile(source),bytes);folder=dirname(source)
      assert.equal(dirname(dest),folder)
      await assert.rejects(checkPowerPoint(bytes,platform,async()=>{}),/正在进行/)
      await writeFile(dest,pdf)
    })
    assert.deepEqual(checked,{media,platform,pdf});await assert.rejects(access(folder),{code:'ENOENT'})
  }
  await assert.rejects(checkPowerPoint(bytes,'darwin',async(source)=>{folder=dirname(source);throw {killed:true,message:source}}),/超时/)
  await assert.rejects(access(folder),{code:'ENOENT'})
  await assert.rejects(checkPowerPoint(bytes,'win32',async(source,dest)=>{folder=dirname(source);await writeFile(dest,'%PDF-')}),/完整 PDF/)
  await assert.rejects(access(folder),{code:'ENOENT'})
})
test('客户端明确发送本次导出字节，读取静态 PDF 与媒体摘要',async t=>{
  const blob=new Blob([bytes]);const signal=new AbortController().signal
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.match(url,/verify-powerpoint$/);assert.equal(init.body,blob);assert.equal(init.signal,signal)
    assert.equal(init.headers['x-coach-static-check'],'powerpoint')
    return new Response(pdf,{headers:{'content-type':'application/pdf','x-coach-platform':'darwin','x-coach-media':encodeURIComponent(JSON.stringify(media))}})
  })
  const checked=await verifyPowerPoint(blob,signal)
  assert.deepEqual(checked.media,media);assert.equal(checked.platform,'darwin');assert.deepEqual(Buffer.from(await checked.pdf.arrayBuffer()),pdf)
})
