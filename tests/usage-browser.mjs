import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ms,CallPanel} from './src/workspace/CallPanel'
  const root=createRoot(document.querySelector('main'))
  window.ms=ms
  window.show=(id)=>root.render(<CallPanel key={id} sessionId={id} events={['first','second'].map((traceId,i)=>({traceId,tool:'batch',at:'2026-05-01T12:00:00Z',durationMs:30,validateMs:i+1}))} metrics={[{traceId:'second',operation:'save',durationMs:5}]} names={{save:'保存'}}/>)
  window.fetch=async (_,options)=>{
    if(JSON.parse(options.body).sessionId==='error')throw Error('offline')
    return new Response(JSON.stringify(window.result))
  }
`},bundle:true,write:false,jsx:'automatic',format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage()
  await p.setContent('<div class="coach-settings-modal"><main class="coach-def-body" style="font-family:system-ui"></main></div>')
  for(const path of ['src/workspace/client.css','src/workspace/usage.css'])await p.addStyleTag({path})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  assert.deepEqual(await p.evaluate(()=>[630640,103740,440,473844,undefined].map(window.ms)),['10 分 31 秒','1 分 44 秒','440 ms','7 分 54 秒','—'])
  const tool=(name,calls,gen,exec)=>({name,calls,generation:{count:calls,totalMs:gen},execution:{count:calls,totalMs:exec},dispatch:{},chars:20,repeated:0,retries:0,errors:0})
  const call={turn:8,name:'ppt.preview',step:3,chars:123}
  const analysis={ppt:151,generation:{count:151,totalMs:606910},execution:{count:151,totalMs:95054},matched:{},
    tools:[tool('ppt.preview',139,155810,72310),tool('ppt.batch',12,451100,22744)],repeatedPreviews:[[12,3]],slowGeneration:[call],slowExecution:[call],failures:[call],errorCounts:{REF_EXPIRED:1}}
  const usage={available:true,input:197442914,output:375659,cacheRead:194379177,toolCalls:1642}
  await p.evaluate(data=>{window.result=data;window.show('test')},{usage,analysis,history:[]})
  const row=p.locator('.coach-call-tool').first()
  assert.match(await row.innerText(),/批量修改 × 12\s*7 分 54 秒/)
  assert.equal(await p.getByRole('region',{name:'当前会话用量'}).count(),1)
  const picker=p.getByLabel('调用分析视图')
  const check=async()=>assert.ok(await p.evaluate(()=>document.querySelector('.coach-calls').scrollWidth<=document.querySelector('.coach-calls').clientWidth&&!document.querySelector('details,summary,[aria-expanded]')))
  for(const width of [280,360,580]){
    await p.setViewportSize({width,height:650})
    await check()
    const shot=async prefix=>{if(process.env.COACH_USAGE_SCREENSHOT||process.env.COACH_SCREENSHOTS)await p.locator('.coach-calls').screenshot({path:`.build-tmp/${prefix}-${width}.png`})}
    assert.equal(await p.locator('.coach-session-usage dt').evaluateAll(nodes=>new Set(nodes.map(el=>el.offsetLeft)).size),width<435?2:4)
    await shot('usage')
    await row.press('Enter')
    await p.getByRole('region',{name:'批量修改明细'}).waitFor()
    assert.equal(await picker.inputValue(),'ppt.batch');await check();await shot('usage-detail')
    for(const [view,text] of [['generation','第 8 轮'],['execution','123 字符'],['failures','引用过期'],['repeats','第 12 页'],['history','暂无同项目'],['traces','解析校验']]){
      await picker.selectOption(view);await p.getByText(text,{exact:false}).first().waitFor();await check()
    }
    await p.getByLabel('调用记录').selectOption('second');await p.getByText('保存',{exact:false}).waitFor();await check();await shot('usage-traces')
    assert.equal(await p.locator('.coach-call-stage span:last-child').evaluateAll(nodes=>new Set(nodes.map(el=>el.getBoundingClientRect().right)).size),1)
    await p.getByRole('button',{name:'返回排行'}).press('Enter')
    await row.waitFor()
  }
  await p.evaluate(()=>window.show('error'))
  await p.getByRole('alert').filter({hasText:'统计请求失败'}).waitFor()
  console.log('会话用量、耗时排名、独立详情、调用分段、窄栏与失败状态通过')
}finally{await browser.close()}
