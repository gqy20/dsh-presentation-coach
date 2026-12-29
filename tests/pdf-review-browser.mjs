import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {readFileSync,mkdirSync} from 'node:fs'

const app=await build({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'
import {PdfReview} from './src/studio/PdfReview'
import {renderImagePdf} from './src/studio/pdf-export'
import {PDFDocument} from 'pdf-lib'
import {regions,width,height,displaced} from './src/studio/pdf-diff'
const root=createRoot(document.querySelector('.draft-studio'))
const text=(id,x,y,value,size,color='FCFBF1',bold=false)=>({kind:'text',id,x,y,w:1050,h:size*1.4,size,font:'PingFang SC',value,color,bold})
const sheet=title=>({items:[{kind:'rect',id:'bg',x:0,y:0,w:1280,h:720,color:'0C2022'},
  text('title',70,55,title,52,'FCFBF1',true),text('note',70,156,'三次测试从同一个存档开始，只改变消息传给谁。',28,'B9CFCA'),
  ...['不报信','只通知领队','只通知药师'].flatMap((s,i)=>[
    {kind:'rect',id:'bar'+i,x:70,y:295+i*94,w:[440,840,640][i],h:55,color:i===1?'FF946B':'93E8CE'},
    text('route'+i,90,302+i*94,s,27,'0C2022',true)]),text('summary',70,625,'比较到货时间，再回查每一次交付。',32)]})
const sheets=[sheet('消息从哪里来？'),sheet('备用记录'),sheet('谁先知道桥断了？')]
const draft={pages:[{},{hidden:true},{}]}
window.verifyTolerance=()=>{
  const a=new Uint8ClampedArray(width*height*4),b=a.slice()
  for(let y=40;y<140;y++)for(let x=40;x<260;x++){
    const i=(y*width+x)*4;a.fill(255,i,i+3);b.fill(238,i+4,i+7)
  }
  const label=text('label',20,20,'Example',20)
  return [regions(a,b,[]).length,regions(a,new Uint8ClampedArray(a.length),[]).length,
    displaced([label],[{value:'Example',x:21,y:41}]).length,displaced([label],[{value:'Example',x:21,y:141}]).length]
}
window.check=async kind=>{
  const output=structuredClone([sheets[0],sheets[2]])
  if(kind==='shift')output[1].items[1].x+=230
  if(kind==='all')output.splice(1,0,sheets[1])
  if(kind==='count')output.pop()
  let bytes
  if(kind==='vector'){
    const doc=await PDFDocument.create()
    doc.addPage([960,540]).drawText('Example',{x:120,y:36,size:20})
    doc.addPage([450,540])
    bytes=await doc.save()
  }else if(kind==='invalid')bytes='not a PDF'
  else bytes=await renderImagePdf(output)
  const file=new File([bytes],'test.pdf',{type:'application/pdf'})
  const source=kind==='vector'?[{items:[text('ex',160,100,'Example',27,'000000')]},{items:[]},{items:[]}]:sheets
  window.currentFile=file
  root.render(<PdfReview key={kind} file={file} engine={kind==='all'?'PowerPoint':'PDF'} draft={draft} sheets={source}
    close={()=>root.render(null)} jump={(n,id)=>window.jump=[n,id]}/>)
}
`},bundle:true,jsx:'automatic',write:false,define:{coachBuild:'"test"'}})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:1160,height:780}}),errors=[]
  p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    if(route.request().isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<!doctype html><div data-presentation-coach><div class="draft-studio"></div></div>'})
    const name=route.request().url().split('/').at(-1)
    if(!['worker.mjs','pdf.js','pdf-export.js'].includes(name))return route.abort()
    return route.fulfill({contentType:'text/javascript',body:readFileSync('workspace-assets/'+name)})
  })
  await p.goto('http://localhost/')
  for(const name of ['studio','pdf-review'])await p.addStyleTag({path:`src/studio/${name}.css`})
  await p.addScriptTag({content:app.outputFiles[0].text})
  const dialog=p.getByRole('dialog'),button=name=>p.getByRole('button',{name,exact:true})
  const check=async kind=>{
    await p.evaluate(kind=>window.check(kind),kind)
    await dialog.locator('img,[role=alert]').first().waitFor()
  }
  assert.deepEqual(await p.evaluate(()=>window.verifyTolerance()),[0,1,0,1])
  await check('same')
  assert.match(await dialog.innerText(),/已对照 2 页，跳过 1 张隐藏页，未发现明显差异/)
  assert.match(await dialog.innerText(),/2 页未提取到文字/)
  await button('下一页').click();await p.getByAltText('原稿第 3 页').waitFor()
  await p.getByAltText('PDF 第 2 页').waitFor()
  await check('shift')
  assert.match(await dialog.innerText(),/1 页有差异/)
  assert.ok(await dialog.getByRole('checkbox').isChecked())
  await p.getByAltText('原稿第 3 页').waitFor()
  for(const width of [1160,360]){
    await p.setViewportSize({width,height:780})
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    if(process.env.COACH_SCREENSHOTS){mkdirSync('.build-tmp',{recursive:true});await dialog.screenshot({path:`.build-tmp/pdf-review-${width}.png`})}
  }
  await button('差异标记').click();await dialog.locator('svg rect').first().waitFor()
  await button('交替查看').click();await button('切换到原稿').click();await p.getByAltText('原稿第 3 页').waitFor()
  await dialog.locator('.pdf-target').first().click()
  assert.deepEqual(await p.evaluate(()=>window.jump),[3,'title'])
  await dialog.getByRole('checkbox').uncheck();await button('上一页').click();await p.getByAltText('原稿第 1 页').waitFor()
  await check('count');assert.match(await dialog.innerText(),/预计 2 页，实际 1 页/)
  await check('all');assert.match(await dialog.innerText(),/按全稿顺序核对（含 1 张隐藏页）/)
  await check('vector');assert.match(await dialog.innerText(),/Example」文字位置变化/)
  await button('下一页').click();await dialog.getByText(/画幅异常/).waitFor()
  await check('invalid');assert.match(await dialog.innerText(),/检查未完成/)
  await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'})
  await p.evaluate(()=>window.check('same'));await button('关闭').click();await dialog.waitFor({state:'hidden'})
  await check('same');assert.match(await dialog.innerText(),/未发现明显差异/)
  await button('关闭').click();await dialog.waitFor({state:'hidden'})
  assert.deepEqual(errors,[])
  console.log('PDF 实际渲染、隐藏页映射、页数与画幅、像素容差、文字位置、差异定位与窄屏操作通过')
}finally{await browser.close()}
