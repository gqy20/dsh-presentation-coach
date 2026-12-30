import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {Hint} from './src/studio/Conversation'
import {apply} from './src/workspace/launcher'
import {blank,project} from './src/studio/model'
const initial=project({name:'项目演练',theme:'jade',pages:Array.from({length:27},(_,i)=>({...blank('研究进展 '+(i+1)),body:'访谈记录'}))})
initial.id='project-a'
initial.draft.pages.forEach((p,i)=>p.id='slide-'+i)
const root=createRoot(document.querySelector('.draft-studio'))
const hint=createRoot(document.body.appendChild(document.createElement('div')))
window.detach=()=>{root.unmount();hint.unmount();chip.unmount()}
const session={sessionId:'session-a',open(){},publish(){return ()=>{}},watch(f){f(true);return ()=>{}}}
let title
window.openings=[]
apply({effect:fn=>fn(),sidebarRightTabs:{register(){}},sidebarRight:{openTabIn(...args){window.openings.push(args)}},
  slots:{inject:(name,activate)=>activate(),register:(entry,View)=>{
    if(entry.name==='sidebar.right.pane.tab.title')title=()=> <View {...entry.inject(session.sessionId)} useTabInfo={()=>({panel:{id:'pane-A'},tab:{title:'PPT 制作',signal:new AbortController().signal}})}/>
  }}})
const chip=createRoot(document.body.appendChild(document.createElement('div')))
window.mountTitle=()=>chip.render(title())
hint.render(<Hint sessionId={session.sessionId}/>)
window.draw=(busy=false,autoApply)=>root.render(<Editor p={initial} session={session} initial={1} list={[]} feedbackProps={{}} blocked={{current:false}} busy={busy} autoApply={autoApply}
  settings={()=>null} run={async fn=>fn()} onSaved={()=>{}}/>)
window.draw()
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'editor-entry',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onResolve({filter:/^\.\/client$/},({importer})=>importer.endsWith('/workspace/launcher.ts')?{path:'app',namespace:'stub'}:undefined)
  b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export const App=()=>null'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`
    export const Button=({icon,children,...props})=><button {...props}>{icon}{children}</button>
    export const IconSettingsOutlineRegular=()=> <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="12" cy="12" r="3"/><path d="M10 2h4l.7 2.6 2.2 1.2 2.6-.6 2 3.5-1.9 2v2.6l1.9 2-2 3.5-2.6-.6-2.2 1.2L14 22h-4l-.7-2.6-2.2-1.2-2.6.6-2-3.5 1.9-2v-2.6l-1.9-2 2-3.5 2.6.6 2.2-1.2Z"/></svg>`}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const context=await browser.newContext({viewport:{width:900,height:780}})
  const page=await context.newPage()
  page.setDefaultTimeout(4000)
  const errors=[],commands=[]
  page.on('pageerror',error=>errors.push(error.message))
  let response='ok',stallSuspend=false,stallPoll=false,stallTarget=false,offline=false
  await page.route('**/*',route=>{
    if(route.request().isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'})
    if(!route.request().url().endsWith('/studio-focus'))return route.abort()
    const command=route.request().postDataJSON();commands.push(command)
    // The host has already paused the old snapshot. Its HTTP response is lost.
    if(stallSuspend&&command.suspend){stallSuspend=false;return}
    if(stallPoll&&!command.target&&!command.suspend){stallPoll=false;return}
    if(stallTarget&&command.target){stallTarget=false;return}
    if(offline)return route.abort()
    const reason=response
    response='ok'
    return route.fulfill({json:reason==='ok'?{linked:true}:{linked:false,reason}})
  })
  const link=page.locator('.draft-binding')
  const action=page.locator('.draft-link-action')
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
  await page.evaluate(()=>window.mountTitle())
  await page.getByText('PPT 制作',{exact:true}).waitFor()
  assert.deepEqual(await page.evaluate(()=>window.openings),[])
  await link.click()
  await page.keyboard.press('Escape')
  await action.waitFor({state:'hidden'})
  await link.click()
  await mode.selectOption('view')
  await scope.selectOption('selected')
  await page.getByLabel('授权页码').fill('2,3')
  await page.getByLabel('授权页码').press('Enter')
  assert.equal(commands.length,0)
  await action.click();await active()
  const token=last().token
  assert.equal(last().resume,false)
  assert.equal(last().target.readOnly,true)
  assert.deepEqual(last().target.snapshots.map(s=>s.number),[2,3])
  await page.getByText('PPT · 选定 2 页 · 仅查看',{exact:true}).waitFor()
  assert.equal(await link.innerText(),'选定 2 页 · 仅查看')
  await link.click()
  await mode.selectOption('confirm')
  await page.getByText('PPT · 选定 2 页 · 先确认',{exact:true}).waitFor()
  assert.equal(await link.innerText(),'选定 2 页 · 先确认')
  await page.evaluate(()=>window.draw(false,'auto'))
  await page.getByText('PPT · 选定 2 页',{exact:true}).waitFor()
  assert.match(await link.getAttribute('aria-label'),/选定 2 页 · 直接保存/)
  assert.equal(await link.innerText(),'选定 2 页 · 自动')
  if(process.env.COACH_SCREENSHOTS)await page.locator('.draft-scope').screenshot({path:'.build-tmp/link-panel.png'})
  await mode.selectOption('view')
  await page.getByText('PPT · 选定 2 页 · 仅查看',{exact:true}).waitFor()
  await page.evaluate(()=>window.draw());await active()
  // Replace the whole plugin module with its docked body initially collapsed.
  // Only browser state and the live host survive a hot reload.
  const reinject=async()=>{
    await page.evaluate(()=>{window.detach();document.querySelector('.draft-studio').style.display='none'})
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.locator('.draft-binding[data-link-state=active]').waitFor({state:'attached'})
    assert.equal(last().resume,true);assert.equal(last().token,token)
    assert.equal(last().target.readOnly,true)
    assert.deepEqual(last().target.snapshots.map(s=>s.number),[2,3])
    assert.equal(await link.isVisible(),false)
    await page.evaluate(()=>document.querySelector('.draft-studio').style.display='')
  }
  // A poll still in flight must not let the previous bundle's queued
  // suspend arrive after the new bundle's restored target.
  stallPoll=true
  const stalePoll=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&!r.postDataJSON()?.target)
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await stalePoll
  const beforeReload=commands.length
  await reinject()
  assert.deepEqual(commands.slice(beforeReload).filter(c=>c.target||c.suspend).slice(0,2).map(c=>c.suspend?'pause':'resume'),['pause','resume'])
  await page.evaluate(()=>window.mountTitle())
  await page.waitForFunction(()=>window.openings.length>0)
  assert.deepEqual(await page.evaluate(()=>window.openings),[['session-a','dsh-presentation-coach',{paneId:'pane-A',openMode:'background-eager'}]])
  // The previous document's Web Lock can outlive its React cleanup briefly.
  await page.evaluate(token=>{
    void navigator.locks.request('ppt-link:'+token,()=>new Promise(done=>setTimeout(done,650)))
  },token)
  await reinject()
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
  assert.equal(await link.getAttribute('data-link-state'),'active')
  const reconnect=page.locator('.draft-binding[data-link-state=failed]')
  stallPoll=true
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  await reconnect.waitFor()
  await page.getByText('PPT · 正在重连',{exact:true}).waitFor()
  await active()
  assert.equal(last().resume,true);assert.equal(last().token,token)
  offline=true
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await reconnect.waitFor()
  const retry=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.target)
  await retry
  offline=false
  await page.evaluate(()=>window.dispatchEvent(new Event('online')))
  await active()
  assert.equal(last().target.readOnly,true)
  assert.deepEqual(last().target.snapshots.map(s=>s.number),[2,3])
  stallTarget=true
  await page.evaluate(()=>window.draw(true))
  await page.locator('.draft-binding[data-link-state=idle]').waitFor()
  await page.evaluate(()=>window.draw(false))
  await reconnect.waitFor({timeout:7000});await active()
  assert.equal(last().resume,true);assert.equal(last().token,token)
  await page.evaluate(()=>window.draw(true))
  await page.locator('.draft-binding[data-link-state=idle]').waitFor()
  await page.evaluate(()=>window.draw(false));await active()
  assert.ok(commands.some(c=>c.suspend&&c.token===token))
  stallSuspend=true
  const paused=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.suspend)
  await page.evaluate(()=>window.draw(true));await paused
  const restored=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.target)
  await page.evaluate(()=>window.draw(false))
  const resume=(await restored).postDataJSON()
  assert.equal(resume.token,token);assert.equal(resume.resume,true)
  assert.equal(resume.target.readOnly,true)
  assert.deepEqual(resume.target.snapshots.map(s=>s.number),[2,3])
  await active()
  assert.ok(!commands.some(c=>c.clear))
  await load();await active()
  assert.equal(last().resume,true)
  assert.equal(last().token,token)
  assert.equal(await mode.inputValue(),'view')
  assert.equal(await scope.inputValue(),'selected')
  assert.deepEqual(last().target.snapshots.map(s=>s.number),[2,3])
  await link.click();await scope.selectOption('page')
  await page.getByRole('button',{name:'完成',exact:true}).click()
  const navigated=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.target?.pageId==='slide-1')
  await page.locator('.draft-pages button[data-index]').nth(1).click()
  await navigated
  assert.equal(last().target.pageId,'slide-1')
  await load();await active()
  assert.equal(last().target.pageId,'slide-1')
  assert.equal(last().token,token)
  const clear=page.waitForEvent('requestfailed',r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.clear)
  await link.click();offline=true;await action.click();await clear
  const cleared=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.clear)
  offline=false
  assert.equal((await cleared).postDataJSON().token,token)
  const count=commands.filter(c=>c.target).length
  await load()
  assert.equal(await link.getAttribute('data-link-state'),'idle')
  assert.equal(commands.filter(c=>c.target).length,count)
  await link.click();await action.click();await active();assert.notEqual(last().token,token)
  await link.click();await scope.selectOption('all');await mode.selectOption('confirm')
  await page.getByRole('button',{name:'完成',exact:true}).click()
  await page.evaluate(()=>window.draw(false,'auto'));await active()
  await page.getByLabel('跳到页码').fill('1');await page.getByLabel('跳到页码').press('Enter')
  await page.mouse.move(0,300)
  // Navigation suspends the old binding until the host accepts the new page.
  await page.locator('.draft-number span').filter({hasText:/^1$/}).waitFor()
  await active()
  assert.match(await link.getAttribute('data-tip'),/整稿 · 直接保存/)
  assert.doesNotMatch(await page.locator('.draft-notes-head').innerText(),/讲稿/)
  if(process.env.COACH_SCREENSHOTS)await page.screenshot({path:'.build-tmp/editor98.png'})
  for(const width of [750,576,360,320]){
    await page.setViewportSize({width,height:780})
    const bar=page.locator('.draft-toolbar')
    assert.ok((await bar.boundingBox()).height<90,'窄栏顶部不超过两行')
    assert.equal(await bar.evaluate(el=>el.scrollWidth-el.clientWidth),0)
    assert.ok(await bar.locator('.draft-settings').evaluate(el=>!el.nextElementSibling))
    assert.equal(await bar.locator('.draft-export').evaluate(el=>getComputedStyle(el).borderWidth),'0px')
    const textLines=await bar.locator('.draft-number span,.draft-total').evaluateAll(nodes=>nodes.map(n=>{
      const range=document.createRange();range.selectNodeContents(n);const r=range.getBoundingClientRect()
      return [r.top,r.bottom,getComputedStyle(n).font]
    }))
    assert.deepEqual(textLines[0],textLines[1])
    assert.equal(await bar.locator('.draft-number span').innerText(),'1')
    assert.equal(await bar.locator('.draft-total').innerText(),'27')
    if(process.env.COACH_SCREENSHOTS)await bar.screenshot({path:`.build-tmp/toolbar-${width}.png`})
  }
  const current=last().token
  const resumed=page.waitForRequest(r=>r.url().endsWith('/studio-focus')&&r.postDataJSON()?.target&&r.postDataJSON()?.resume)
  response='missing'
  await page.evaluate(()=>document.dispatchEvent(new Event('resume')))
  await resumed;await active()
  assert.equal(last().token,current)
  response='other'
  await page.locator('.draft-binding[data-link-state=other]').waitFor()
  assert.equal(await link.getAttribute('data-link-state'),'other')
  assert.deepEqual(errors,[])
  console.log('Link scope, read-only, suspend, reload, current page, revoke and other-tab protection passed.')
}finally{await browser.close()}
