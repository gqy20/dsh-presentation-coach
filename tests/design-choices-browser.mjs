import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {StrictMode,useState} from 'react'
import {DesignChoices} from './src/studio/DesignChoices'
const choices=['提炼结论','突出数字','对照变化'].map((label,i)=>{
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=432
  const c=canvas.getContext('2d')
  c.fillStyle=['#f8f6ef','#103632','#eef3f2'][i];c.fillRect(0,0,768,432)
  c.fillStyle=i===1?'#fcfbf1':'#153733';c.font='bold 36px sans-serif'
  c.fillText('新流程节省了三分之一的时间',44,72)
  c.font='24px sans-serif';c.fillText('平均用时 · 分钟',44,136)
  if(i===2){
    c.fillRect(44,182,588,54);c.fillStyle='#277663';c.fillRect(44,272,392,54)
    c.fillText('30',650,218);c.fillText('20',454,308)
  }else{
    c.font='bold 104px sans-serif';c.fillStyle=i===1?'#fc996c':'#1f6358'
    c.fillText(i===1?'−33%':'30 → 20',44,312)
  }
  return {label,png:canvas.toDataURL().split(',')[1]}
})
window.events=[]
function App(){
  const [count,open]=useState(0)
  const finish=value=>{window.events.push(value);open(0)}
  return <><button onClick={()=>open(3)}>三选一</button><button onClick={()=>open(2)}>二选一</button>
    {count>0&&<DesignChoices choices={count===2?[choices[0],{...choices[1],label:'LongTitle'.repeat(15)}]:choices}
      number={2} onPick={finish} onClose={()=>finish('close')}/>}</>
}
createRoot(document.querySelector('.draft-studio')).render(<StrictMode><App/></StrictMode>)
`,loader:'tsx',resolveDir:process.cwd()},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:1240,height:740}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4000)
  await p.setContent('<!doctype html><style>body{margin:0;font-family:sans-serif}</style><div data-presentation-coach><div class="draft-studio"></div></div>')
  for(const file of ['studio','design-choices'])await p.addStyleTag({content:readFileSync(`src/studio/${file}.css`,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const dialog=p.getByRole('dialog',{name:'第 2 页 · 方案对比'})
  const button=name=>p.getByRole('button',{name,exact:true})
  const events=()=>p.evaluate(()=>window.events)
  const check=async name=>{
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth))
    if(process.env.COACH_SCREENSHOTS)await dialog.screenshot({path:'.build-tmp/choices-'+name+'.png'})
  }
  await button('三选一').click();await dialog.waitFor()
  await p.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())))
  assert.equal(await dialog.locator('img:visible').count(),3)
  assert.ok(await button('查看方案 A').evaluate(el=>el===document.activeElement))
  await p.keyboard.press('ArrowLeft');await button('预览方案 C').waitFor()
  await button('查看方案 B').click();await check('wide')
  await button('放大查看').click();assert.equal(await dialog.locator('img:visible').count(),1)
  await button('并排对比').click();assert.deepEqual(await events(),[])
  await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'})
  assert.ok(await button('三选一').evaluate(el=>el===document.activeElement))
  await p.setViewportSize({width:320,height:540})
  await button('三选一').click();await dialog.waitFor()
  await p.keyboard.press('ArrowRight');await check('narrow')
  assert.equal(await dialog.locator('img:visible').count(),1)
  assert.match(await dialog.locator('img:visible').getAttribute('alt'),/突出数字/)
  await button('预览方案 B').click();await dialog.waitFor({state:'hidden'})
  await button('二选一').click();await button('查看方案 B').click();await check('long')
  await button('关闭').click();await dialog.waitFor({state:'hidden'})
  assert.deepEqual(await events(),['close',1,'close']);assert.deepEqual(errors,[])
  console.log('选稿并排对比、单页放大、窄屏长标签、键盘切换、关闭与焦点恢复通过')
}finally{await browser.close()}
