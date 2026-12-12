import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
// Run against an isolated DSH Web profile. All speech and model routes are stubbed.
const log=process.argv[2]
if(!log) throw Error('请提供本地 DSH Web 测试进程的日志路径')
const url=readFileSync(log,'utf8').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+/)[0]
const b=await chromium.launch({channel:'chrome',headless:true})
const page=await b.newPage({viewport:{width:1440,height:900}})
page.setDefaultTimeout(9000)
page.on('pageerror',e=>console.log('renderer',e.message.slice(0,150)))
try{
await page.setContent('<h1>Mixed ancestry</h1><h1 style="break-before:page">Model comparison</h1>')
const pdf=await page.pdf()
const wav=Buffer.alloc(44+32000*4)
wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40)
let stage=0,first,linked=false
await page.route('**/dsh-presentation-coach/workspace/**',async route=>{
 const req=route.request()
 if(req.method()!=='POST')return route.continue()
 const path=new URL(req.url()).pathname.split('/').pop()
 let res={}
 if(path==='speech-status')res={source:'plugin'}
 if(path==='start')res={id:'test'}
 if(path==='events'){
  let events=[]
  if(stage===1)events=[{text:'混合祖源提示杂交',begin:20,end:150,final:true}]
  if(stage===2)events=[{text:'补充模型比较',begin:2600,end:2900,final:true}]
  if(events.length)stage+=10
  res={events,stage:stage===3?'finished':'ready',cursor:events.length}
 }
 if(path==='question'){
  const input=req.postDataJSON()
  assert.deepEqual(input.seenPages.map(s=>s.page),first?[1,2]:[1])
  if(!first){first=input;res={question:'还有哪些替代解释？'}}
  else {linked=true;res={question:'',updates:[{id:input.open[0].id,quote:'模型比较',status:'answered'}]}}
 }
 if(path==='research'){
  const input=req.postDataJSON()
  const evidence=[{id:'R1',quote:'观察到混合祖源',start:0,end:7,context:'观察到混合祖源，尚需核对机制。'}]
  res={answer:'观察到混合祖源【R1】',selection:{provider:'DSH',model:'test'},reviewer:'test',activity:[],evidence,
    checks:[{index:0,status:'supports',text:'观察到混合祖源',reason:'原文记录观察结果',evidence},{index:1,status:'unmatched',text:'',reason:'未定位原文 · R50',evidence:[]}]}
 }
 await route.fulfill({json:res})
})
await page.goto(url)
const btn=name=>page.getByRole('button',{name,exact:true}).last()
const ui=page.locator('[data-presentation-coach]')
const open=async()=>{if(!await ui.isVisible())await btn('PPT 演讲搭子').click();await ui.waitFor()}
await btn('继续').click({timeout:3800}).catch(()=>{})
await page.waitForTimeout(550)
await page.keyboard.press('Escape')
await open()
await ui.getByLabel('选择课件',{exact:true}).setInputFiles({name:'test.pdf',mimeType:'application/pdf',buffer:pdf})
await ui.getByLabel('页码',{exact:true}).waitFor()
await ui.getByRole('button',{name:'设置',exact:true}).click()
await page.getByLabel('参考文献',{exact:true}).setInputFiles({name:'source.txt',mimeType:'text/plain',buffer:Buffer.from('观察到混合祖源，尚需核对机制。')})
await page.getByLabel('示例音频',{exact:true}).setInputFiles({name:'test.wav',mimeType:'audio/wav',buffer:wav})
await btn('播放样音').click()
await ui.getByRole('button',{name:'停止录音'}).waitFor()
await ui.locator('button[aria-label="停止录音"]:enabled').waitFor()
stage=1
await ui.getByText('还有哪些替代解释？',{exact:true}).first().waitFor()
await ui.getByRole('tab',{name:'研读'}).click()
await ui.locator('.analysis').waitFor()
await ui.getByRole('button',{name:'下一页'}).click()
stage=2
await ui.getByText('补充模型比较',{exact:true}).first().waitFor()
const picker=ui.getByLabel('本场追问',{exact:true})
await picker.selectOption({index:1})
assert.equal(await ui.getByLabel('页码',{exact:true}).inputValue(),'2')
await ui.getByText('已补答 · 待确认',{exact:true}).waitFor()
stage=3
await btn('确认解决').click()
await ui.getByRole('tab',{name:'研读'}).click()
await ui.locator('.analysis').waitFor()
await page.waitForTimeout(500)
assert.equal(await ui.locator('.analysis').innerText(),'观察到混合祖源【R1】')
assert.equal(await ui.locator('.review-queue').count(),1)
assert.ok(linked)
await page.reload()
await page.getByText('开始使用',{exact:true}).first().waitFor({timeout:3000}).catch(()=>{})
await page.keyboard.press('Escape')
await open()
await btn('记录').click()
await btn('打开到演讲').click()
await ui.getByText('已确认解决',{exact:true}).waitFor()
await ui.getByRole('tab',{name:'研读'}).click()
await ui.locator('.analysis').waitFor()
console.log('UI PASS')
}catch(e){console.log(e.message.slice(0,500));console.log((await page.locator('body').innerText()).slice(-680));process.exitCode=1}finally{await b.close()}
