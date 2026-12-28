import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import {createRoot} from 'react-dom/client'
  import {ms,CallPanel} from './src/workspace/CallPanel'
  const root=createRoot(document.querySelector('main'))
  window.ms=ms
  window.show=(id)=>root.render(<CallPanel key={id} sessionId={id} events={[]} metrics={[]} names={{}}/>)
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
  const analysis={ppt:151,generation:{count:151,totalMs:606910},execution:{count:151,totalMs:95054},
    tools:[tool('ppt.preview',139,155810,72310),tool('ppt.batch',12,451100,22744)],repeatedPreviews:[],slowGeneration:[],slowExecution:[],failures:[]}
  const usage={available:true,input:197442914,output:375659,cacheRead:194379177,toolCalls:1642}
  await p.evaluate(data=>{window.result=data;window.show('test')},{usage,analysis,history:[]})
  const row=p.locator('.coach-call-tool summary').first()
  assert.match(await row.innerText(),/批量修改 × 12\s*7 分 54 秒/)
  assert.equal(await p.getByRole('region',{name:'当前会话用量'}).count(),1)
  await row.press('Enter')
  await p.locator('.coach-call-tool[open]').waitFor()
  for(const width of [280,360,580]){
    await p.setViewportSize({width,height:650})
    assert.ok(await p.evaluate(()=>document.querySelector('.coach-calls').scrollWidth<=document.querySelector('.coach-calls').clientWidth))
    if(process.env.COACH_USAGE_SCREENSHOT)await p.screenshot({path:`.build-tmp/usage-${width}.png`,fullPage:true})
  }
  await p.evaluate(()=>window.show('error'))
  await p.getByRole('alert').filter({hasText:'统计请求失败'}).waitFor()
  console.log('会话用量、耗时排名、键盘展开、窄栏和请求失败通过')
}finally{await browser.close()}
