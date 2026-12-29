import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

// Use the real bridge and client in a fresh browser. The attachment service is
// local to this test so we can compare the exact encoded image with the report.
const host=await build({entryPoints:['src/studio/agent.ts'],platform:'node',bundle:true,write:false,format:'esm'})
const {SlideBridge}=await import('data:text/javascript;base64,'+Buffer.from(host.outputFiles[0].contents).toString('base64'))
const bridge=new SlideBridge(),hooks={},agent={id:'preview-test',status:'running',model:{current:()=>({provider:'mock',model:'mock'})}}
bridge.install({agents:{get:id=>id===agent.id?agent:undefined},on:(name,fn)=>hooks[name]=fn,tools:{register(){},guard(){}}})
let png
bridge.vision={llm:{resolveModelInfo:async()=>({inputModalities:['image']})},attachments:{saveImages:async([image])=>{
  png=Buffer.from(image.data).toString('base64');return ['mock-png']
}}}
const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {blank,project} from './src/studio/model'
import {pixelEvidence} from './src/studio/preview-review'
window.pixelEvidence=pixelEvidence
const session={sessionId:'preview-test',watch:fn=>{fn(true);return ()=>{}},publish:()=>()=>{},open(){}}
const draft=project({name:'测试',theme:'jade',pages:[{...blank('原文'),body:'正文'}]})
createRoot(document.querySelector('.draft-studio')).render(<Editor p={draft} initial={1} list={[]} session={session}
  settings={props=>{window.draft=props.draft;return null}} feedbackProps={{}} blocked={{current:false}} run={fn=>fn()} onSaved={()=>{}}/>)
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'mock',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage(),errors=[]
  p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4500)
  await p.route('**/*',route=>{
    const req=route.request(),endpoint=req.url().split('/').at(-1)
    if(req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'})
    if(!['studio-focus','studio-result'].includes(endpoint))return route.abort()
    const data=req.postDataJSON()
    return route.fulfill({json:endpoint==='studio-focus'?bridge.focus(data):{ok:bridge.commands.reply(data.sessionId,data.id,data.error,data.status,data.issue)}})
  })
  await p.goto('http://localhost/')
  await p.addStyleTag({path:'src/studio/studio.css'})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  await p.locator('.draft-binding').click();await p.locator('.draft-link-action').click()
  await p.locator('.draft-binding[data-link-state=active]').waitFor()
  const message={id:crypto.randomUUID(),source:{kind:'user'},content:[{type:'text',text:'查看预览'}]}
  hooks['agent/inbox/inserted']({agent,message})
  const {messages}=await hooks['agent/pre-step']({agent,messages:[message]},async()=>({kind:'enter',messages:[message]}))
  const ref=messages[1].content[0].text.match(/ref=([a-f0-9-]+)/)[1]
  const preview=async params=>JSON.parse(await bridge.tool.execute({ref,action:'preview',payload:JSON.stringify(params)},{agent,signal:AbortSignal.timeout(6000)}))
  await assert.rejects(preview({number:1,review:'true'}),/review/)
  await assert.rejects(preview({pages:[1],review:true}),/review/)
  await assert.rejects(preview({number:2,review:true}))
  const base=await preview({number:1})
  assert.equal(base.review,undefined)
  const current=await preview({number:1,review:true,compact:true})
  assert.equal(current.cacheHits,1);assert.equal(current.candidateId,undefined)
  assert.equal(current.previewAttachment,'mock-png');assert.equal(current.boxes,undefined)
  const verify=async result=>{
    const actual=await p.evaluate(async png=>{
      const img=new Image();img.src='data:image/png;base64,'+png;await img.decode()
      const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0)
      return window.pixelEvidence(ctx.getImageData(0,0,img.width,img.height))
    },png)
    assert.deepEqual(result.review.pixels,actual)
  }
  await verify(current)
  const candidate=await preview({number:1,review:true,updates:[{number:1,body:'第一点\n第二点\n第三点'}]})
  assert.ok(candidate.candidateId);assert.notDeepEqual(candidate.review.pixels,current.review.pixels)
  await verify(candidate)
  assert.equal(await p.evaluate(()=>window.draft.pages[0].body),'正文')
  bridge.vision=undefined
  const plain=await preview({number:1,review:true})
  assert.deepEqual(plain.review,current.review);assert.equal(plain.previewAttachment,undefined)
  assert.equal((await preview({number:1})).review,undefined)
  assert.deepEqual(errors,[])
  console.log('单页和候选的证据与返回 PNG 一致，缓存、无图模型、只预览不保存及范围校验通过')
}finally{await browser.close()}
