import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {ReadingFrames,frameTime} from './src/studio/ReadingFrames'
function App(){
  const [src,change]=useState(window.clip),[value,select]=useState([]),[disabled,lock]=useState(false)
  window.changeClip=next=>{change(next);select([])}
  window.lock=lock;window.selected=value;window.stamp=frameTime
  return <ReadingFrames src={src} value={value} disabled={disabled} onChange={select}/>
}
createRoot(document.querySelector('main')).render(<App/>)
`,loader:'tsx',resolveDir:process.cwd()},jsx:'automatic',bundle:true,write:false,format:'iife'})

const browser=await chromium.launch({channel:'chrome'}).catch(()=>chromium.launch({channel:'msedge'}))
try{
  const page=await browser.newPage({viewport:{width:360,height:780}})
  page.setDefaultTimeout(8000)
  const errors=[],requests=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',r=>{requests.push(r.request().url());return r.abort()})
  await page.setContent('<div data-presentation-coach><div class="draft-studio"><main class="draft-batch" style="width:100%;margin:0"></main></div></div>')
  await page.addStyleTag({content:readFileSync('src/studio/studio.css','utf8')})
  await page.evaluate(async()=>{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
    canvas.width=320;canvas.height=180
    const stream=canvas.captureStream(24),parts=[]
    const recorder=new MediaRecorder(stream,{mimeType:'video/mp4;codecs=avc1.42001E'})
    recorder.ondataavailable=e=>parts.push(e.data)
    const stopped=new Promise(resolve=>recorder.onstop=resolve)
    recorder.start()
    for(const color of ['#bd3a3a','#36815a','#155cad']){
      for(let i=0;i<10;i++){
        ctx.fillStyle=color;ctx.fillRect(0,0,320,180);ctx.fillStyle='#fff'
        for(let x=0;x<320;x+=32)ctx.fillRect(x,30,12,120)
        await new Promise(resolve=>setTimeout(resolve,50))
      }
    }
    recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop())
    const reader=new FileReader()
    window.clip=await new Promise(resolve=>{reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob(parts,{type:'video/mp4'}))})
  })
  await page.addScriptTag({content:bundle.outputFiles[0].text})
  const current=page.getByRole('button',{name:'选取当前画面'}),suggest=page.getByRole('button',{name:'提取候选'})
  await suggest.click()
  await page.getByText('候选画面',{exact:false}).waitFor()
  const candidates=page.getByRole('button',{name:/^选取\d/}),chosen=page.getByRole('button',{name:/^移除\d/})
  assert.ok(await candidates.count()>=2)
  assert.equal(await page.evaluate(()=>window.stamp(59.999)),'01:00.00')
  await candidates.last().click();await current.click();await current.click()
  await page.getByText('已选取这个时刻。').waitFor()
  assert.equal(await chosen.count(),2)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  assert.equal(await page.evaluate(()=>[...document.images].every(image=>{
    const button=image.parentElement,rect=image.getBoundingClientRect(),bounds=button.getBoundingClientRect()
    return button.scrollWidth<=button.clientWidth+1&&rect.left>=bounds.left&&rect.right<=bounds.right&&bounds.bottom>rect.bottom+12
  })),true)
  if(process.env.COACH_SCREENSHOTS)await page.screenshot({path:'.build-tmp/reading-frames.png'})
  await candidates.first().click()
  assert.equal(await current.isDisabled(),true)
  assert.equal(await page.evaluate(()=>window.selected.every((f,i,all)=>f.data.startsWith('data:image/jpeg;base64,')&&f.ratio===16/9&&(!i||all[i-1].seconds<f.seconds))),true)
  await page.evaluate(()=>window.lock(true));await page.waitForFunction(()=>document.querySelector('button[aria-label^="移除"]').disabled)
  await page.evaluate(()=>window.lock(false));await chosen.last().click()
  assert.equal(await chosen.count(),2)
  await suggest.click();await page.evaluate(()=>window.changeClip('https://example.invalid/unsafe.mp4'))
  await page.getByText(/缺少本地录像/).waitFor()
  assert.equal(await page.locator('video,img').count(),0)
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[])
  console.log('阅读版录像：本地 MP4 解码、候选取帧、手动选择与去重、时序、窄屏、禁用和切换素材通过')
}finally{await browser.close()}
