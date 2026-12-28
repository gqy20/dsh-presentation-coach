import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {AnimationPanel} from './src/studio/AnimationPanel'
import {ChartFields} from './src/studio/ChartFields'
import {SlideCanvas} from './src/shared/components/SlideCanvas'
export * from './src/studio/preview-animations'
function Demo(){
  const [page,update]=useState({animations:[{target:'text-test',effect:'fly'}]})
  const image={kind:'image',src:'data:,',x:0,y:0,w:100,h:100,crop:{left:.5,top:0,width:.5,height:1},flipH:true,rotation:90}
  return <><AnimationPanel items={[]} page={page} update={update}/><ChartFields page={page} update={update}/>
    <SlideCanvas width={100} deck={{slideWidthEmu:100,slideHeightEmu:100}} slide={{shapes:[image],title:'图片'}}/></>
}
createRoot(document.getElementById('root')).render(<Demo/>)
`,loader:'tsx',resolveDir:process.cwd()},jsx:'automatic',bundle:true,write:false,format:'iife',globalName:'api'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage()
  await p.setContent('<div data-presentation-coach><div class="draft-studio"><div class="draft-side" id="root"></div></div></div>')
  for(const file of ['src/workspace/client.css','src/studio/studio.css'])await p.addStyleTag({content:readFileSync(file,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const panel=p.locator('.draft-animations')
  await panel.getByText('＋强调').waitFor({timeout:4000})
  assert.equal(await panel.locator('details,summary').count(),0)
  await panel.getByText('＋强调').click()
  await panel.getByRole('group',{name:'动画 2 参数'}).waitFor({timeout:4000})
  assert.equal(await panel.locator('.draft-motion-options').count(),1)
  await panel.getByLabel('重复次数').fill('3')
  await panel.getByLabel('重复次数').press('Enter')
  await panel.locator('.draft-timeline button').first().click()
  assert.equal(await panel.getByLabel('重复次数').inputValue(),'1')
  await panel.locator('.draft-timeline button').last().press('Enter')
  assert.equal(await panel.getByLabel('重复次数').inputValue(),'3')
  await panel.getByLabel('移除第 2 个动画').click()
  assert.equal(await panel.locator('.draft-timeline button').count(),1)
  await panel.locator('.draft-timeline button').press('ArrowRight')
  assert.equal(await panel.locator('.draft-motion-times input').nth(1).inputValue(),'0.1')
  await panel.locator('.draft-timeline button').press('ArrowLeft')
  assert.equal(await panel.locator('.draft-motion-times input').nth(1).inputValue(),'0')
  const handle=await panel.locator('.draft-track b').boundingBox()
  await p.mouse.move(handle.x+3,handle.y+4);await p.mouse.down()
  await p.mouse.move(handle.x+73,handle.y+4);await p.mouse.up()
  assert.ok(Number(await panel.getByLabel('第 1 个动画的时长（秒）').inputValue())>.5)
  for(const width of [320,360,420,480,600,800]){
    const metrics=await p.evaluate(width=>{
      const root=document.querySelector('#root')
      root.style.width=width+'px'
      const box=s=>document.querySelector(s).getBoundingClientRect()
      return {width,track:box('.draft-track').width,overflow:root.scrollWidth-root.clientWidth,
        remove:box('.draft-remove-motion').right-box('#root').right}
    },width)
    console.log(metrics)
    if(process.env.COACH_SCREENSHOTS)await panel.screenshot({path:`.build-tmp/animation-flat-${width}.png`})
    assert.ok(metrics.track>140&&metrics.overflow<=1&&metrics.remove<=0)
  }
  assert.deepEqual(await p.evaluate(()=>{
    const img=document.querySelector('.dshtl-slide-image')
    return [img.style.left,img.style.width,img.parentElement.style.transform]
  }),['-100%','200%','rotate(90deg) scale(-1, 1)'])
  assert.deepEqual(await p.evaluate(()=>{
    const host=document.createElement('div')
    host.innerHTML='<span data-coach-id="text-a">答案</span>'
    document.body.append(host)
    const states=[]
    for(const effect of ['appear','blink','pulse']){
      const run=api.runPreviewAnimations(host,[{target:'text-a',effect,duration:1,delay:.2}],true)
      const [animation]=host.firstChild.getAnimations()
      for(const ms of [100,700,1250]){
        animation.currentTime=ms
        const style=getComputedStyle(host.firstChild)
        states.push(effect==='pulse'?style.scale:Math.round(Number(style.opacity)*100))
      }
      run.cancel()
    }
    host.remove()
    return states
  }),[0,100,100,100,0,100,'none','1.15','none'])
  const result=await p.evaluate(async()=>{
    const host=document.createElement('div')
    document.body.append(host)
    host.innerHTML='<span data-office-text>标题</span><span data-office-text data-coach-id="text-a">答案</span>'
    const list=['fade','fadeOut'].map(effect=>({target:'text-a',effect,trigger:'click',duration:.05}))
    const history=[],states=[]
    let info,run
    function load(from){
      run?.cancel()
      run=api.runPreviewAnimations(host,list,true,text=>history.push(text),{from,report:s=>info=s})
    }
    async function capture(){
      await new Promise(requestAnimationFrame)
      states.push([info.current,info.total,info.next,getComputedStyle(host.lastChild).opacity,history.at(-1)])
    }
    load(0)
    await capture()
    run.next()
    await Promise.all(host.getAnimations({subtree:true}).filter(a=>a.playState==='running').map(a=>a.finished))
    await capture()
    run.next()
    await run.finished
    await capture()
    load(1)
    await capture()
    load(0)
    await capture()
    run.cancel()
    return states
  })
  const first=[0,2,'淡入','0','标题'],second=[1,2,'淡出','1','标题 答案']
  assert.deepEqual(result,[first,second,[2,2,'','0','标题'],second,first])
  console.log('动画回退、进度恢复、可见文字与图片变换通过')
}finally{await browser.close()}
