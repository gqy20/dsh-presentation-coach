import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {Hint} from './src/studio/Conversation'
import {blank,project} from './src/studio/model'
const initial=project({name:'关联测试',theme:'jade',pages:[blank('一'),blank('二'),blank('三')]})
initial.id='project-a'
initial.draft.pages.forEach((p,i)=>p.id='slide-'+i)
const root=createRoot(document.querySelector('.draft-studio'))
const session={sessionId:'session-a',open(){},publish(){return ()=>{}},watch(f){f(true);return ()=>{}}}
createRoot(document.body.appendChild(document.createElement('div'))).render(<Hint sessionId={session.sessionId}/>)
window.draw=(busy=false,autoApply)=>root.render(<Editor p={initial} session={session} initial={1} list={[]} feedbackProps={{}} blocked={{current:false}} busy={busy} autoApply={autoApply}
  settings={()=>null} run={async fn=>fn()} onSaved={()=>{}}/>)
window.draw()
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'editor-entry',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const context=await browser.newContext({viewport:{width:900,height:780}})
  const page=await context.newPage()
  page.setDefaultTimeout(4000)
  const errors=[],commands=[]
  page.on('pageerror',error=>errors.push(error.message))
  let response='ok'
  await page.route('**/*',route=>{
    if(route.request().isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'})
    if(!route.request().url().endsWith('/studio-focus'))return route.abort()
    const command=route.request().postDataJSON();commands.push(command)
    const reason=response
    response='ok'
    return route.fulfill({json:reason==='ok'?{linked:true}:{linked:false,reason}})
  })
  const link=page.locator('.draft-binding')
  const scope=page.getByLabel('关联范围'),mode=page.getByLabel('AI 修改方式')
  const active=()=>page.locator('.draft-binding[data-link-state=active]').waitFor()
  async function load(p=page){
    await p.goto('http://localhost/')
    for(const file of ['studio','sections'])await p.addStyleTag({content:readFileSync(`src/studio/${file}.css`,'utf8')})
    await p.addScriptTag({content:bundle.outputFiles[0].text})
    await p.locator('.draft-binding').waitFor()
  }
  const last=()=>commands.filter(c=>c.target).at(-1)
  await load()
  await mode.selectOption('view')
  await scope.selectOption('selected')
  await page.getByLabel('授权页码').fill('2,3')
  await page.getByLabel('授权页码').press('Enter')
  assert.equal(commands.length,0)
  await link.click();await active()
  const token=last().token
  assert.equal(last().resume,false)
  assert.equal(last().target.readOnly,true)
  assert.deepEqual(last().target.snapshots.map(s=>s.number),[2,3])
  await page.getByText('PPT · 选定 2 页 · 仅查看',{exact:true}).waitFor()
  await mode.selectOption('confirm')
  await page.getByText('PPT · 选定 2 页 · 先确认',{exact:true}).waitFor()
  await page.evaluate(()=>window.draw(false,'auto'))
  await page.getByText('PPT · 选定 2 页',{exact:true}).waitFor()
  assert.ok(await page.locator('.draft-mode svg').isVisible())
  await mode.selectOption('view')
  await page.getByText('PPT · 选定 2 页 · 仅查看',{exact:true}).waitFor()
  await page.evaluate(()=>window.draw());await active()
  const duplicate=await page.context().newPage()
  const clone=await page.evaluate(()=>({...sessionStorage}))
  await duplicate.addInitScript(data=>Object.assign(sessionStorage,data),clone)
  const otherPosts=[]
  await duplicate.route('**/*',r=>{
    if(r.request().isNavigationRequest())return r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'})
    if(r.request().url().endsWith('/studio-focus'))otherPosts.push(r.request().postDataJSON())
    return r.abort()
  })
  await load(duplicate)
  await duplicate.locator('.draft-binding[data-link-state=other]').waitFor({timeout:3000})
  await duplicate.close()
  assert.deepEqual(otherPosts,[])
  assert.equal(await link.getAttribute('aria-pressed'),'true')
  await page.evaluate(()=>window.draw(true))
  await page.locator('.draft-binding[data-link-state=idle]').waitFor()
  await page.evaluate(()=>window.draw(false));await active()
  assert.ok(commands.some(c=>c.suspend&&c.token===token))
  assert.ok(!commands.some(c=>c.clear))
  await load();await active()
  assert.equal(last().resume,true)
  assert.equal(last().token,token)
  assert.equal(await mode.inputValue(),'view')
  assert.equal(await scope.inputValue(),'selected')
  assert.deepEqual(last().target.snapshots.map(s=>s.number),[2,3])
  await scope.selectOption('page')
  const navigated=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.target?.pageId==='slide-1')
  await page.locator('.draft-pages button[data-index]').nth(1).click()
  await navigated
  assert.equal(last().target.pageId,'slide-1')
  await load();await active()
  assert.equal(last().target.pageId,'slide-1')
  assert.equal(last().token,token)
  const clear=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.clear)
  await link.click();await clear
  const count=commands.filter(c=>c.target).length
  await load()
  assert.equal(await link.getAttribute('aria-pressed'),'false')
  assert.equal(commands.filter(c=>c.target).length,count)
  await link.click();await active();assert.notEqual(last().token,token)
  const current=last().token
  const resumed=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.target&&r.postDataJSON()?.resume)
  response='missing'
  await resumed;await active()
  assert.equal(last().token,current)
  response='other'
  await page.locator('.draft-binding[data-link-state=other]').waitFor()
  assert.equal(await link.getAttribute('aria-pressed'),'false')
  assert.deepEqual(errors,[])
  console.log('Link scope, read-only, suspend, reload, current page, revoke and other-tab protection passed.')
}finally{await browser.close()}
