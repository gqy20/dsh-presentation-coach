import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {Preview} from './src/studio/Preview'
import {ChartFields} from './src/studio/ChartFields'
import {createDeck} from './src/studio/batch'
import {layout} from './src/studio/layout'
const initial=createDeck({design:{visual:{system:'nature'}},pages:[{
  title:'温差在哪个时刻最大？',variant:'chart',chart:{type:'auto',unit:'°C'},
  body:'|时刻|广场|林荫|\\n|上午|29|28|\\n|午后|46|38|\\n|傍晚|35|32|'
}]})
const manual={current:null}
const playback={token:1,manual,animations:initial.pages[0].animations,onVisible(text){document.querySelector('output').textContent=text}}
function Demo(){
  const [d,set]=useState(initial)
  const page=d.pages[0]
  return <>
    <Preview deck={d} index={0} play={d===initial?playback:undefined}/>
    <button onClick={()=>manual.current?.()}>下一步</button>
    <ChartFields key={JSON.stringify(page.chart)} page={page} system items={layout(d,0).items}
      fail={e=>{throw Error(e)}} update={v=>set({...d,pages:[{...page,...v}]})}/>
  </>
}
createRoot(document.querySelector('#root')).render(<Demo/>)
`},jsx:'automatic',format:'iife',bundle:true,write:false})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage()
  p.setDefaultTimeout(5000)
  await p.route('http://localhost/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}))
  await p.goto('http://localhost/')
  const errors=[]
  p.on('pageerror',error=>{console.error(error.message);errors.push(error.message)})
  await p.setContent('<div data-presentation-coach><div class="draft-studio"><div class="draft-side" style="width:320px" id="root"></div></div></div><output/>')
  for(const file of ['src/workspace/client.css','src/studio/studio.css'])await p.addStyleTag({content:readFileSync(file,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const visible=p.locator('output')
  await p.waitForFunction(()=>document.querySelector('output').textContent.includes('温差'))
  assert.doesNotMatch(await visible.textContent(),/午后|广场|8°C/)
  await p.getByText('下一步').click()
  await p.waitForFunction(()=>document.querySelector('output').textContent.includes('广场'))
  assert.doesNotMatch(await visible.textContent(),/差值|8°C/)
  await p.getByText('下一步').click()
  await p.waitForFunction(()=>document.querySelector('output').textContent.includes('8°C'))
  await p.getByLabel('图表意图').selectOption('paired')
  await p.locator('svg text').filter({hasText:'Δ 8'}).waitFor()
  await p.getByLabel('图表高亮').selectOption('1')
  await p.locator('svg text[data-focus="1"]').filter({hasText:'上午'}).waitFor()
  await p.getByLabel('图表参考线').fill('33')
  await p.getByLabel('图表参考线').press('Tab')
  await p.locator('svg text').filter({hasText:'参考 33°C'}).waitFor()
  assert.ok(await p.locator('.draft-pivot').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  assert.deepEqual(errors,[])
  console.log('图表编辑、窄栏、试讲两步显示与可见文字隔离通过')
}finally{await browser.close()}
