import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Studio} from './src/studio/Studio'
import {Home} from './src/workspace/Home'
import {projects,createProject} from './src/studio/library'
import {blank} from './src/studio/model'
async function start(){
 if(!(await projects()).length)for(let i=0;i<21;i++)
   await createProject({name:'汇报 '+i+' · 智能体运行架构与长标题排版验证',theme:'jade',pages:[blank('研究进展','cover'),blank('下一页')]})
 createRoot(document.querySelector('main')).render(location.search==='?home'
   ?<Home history={[]} edit={id=>window.opened=id}/>
   :<Studio projectId="choose" initial={1} settings={()=>null}/>)
}
void start()
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'ui',setup(b){
 b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
 b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false})
const browser=await chromium.launch({channel:'chrome'})
try{
 const p=await browser.newPage()
 p.setDefaultTimeout(5000)
 p.on('pageerror',e=>console.log(e.message))
 await p.route('**/*',r=>r.request().isNavigationRequest()
   ?r.fulfill({contentType:'text/html',body:'<body style="margin:0"><main data-presentation-coach style="height:100vh"></main>'})
   :r.fulfill({json:{path:'demo'}}))
 const cards=p.locator('.draft-recent article')
 async function open(mode){
   await p.goto('http://localhost/?'+mode)
   await p.addStyleTag({path:'workspace-assets/client.css'})
   await p.addStyleTag({path:'src/workspace/preferences.css'})
   await p.addScriptTag({content:bundle.outputFiles[0].text})
   await cards.first().locator('small').filter({hasText:'2 页'}).waitFor()
 }
 const click=name=>p.getByRole('button',{name,exact:true}).first().click()
 for(const mode of ['studio','home']){
   await open(mode)
   assert.equal(await cards.count(),6)
   for(const [width,cols] of [[320,1],[600,2],[1200,3]]){
     await p.setViewportSize({width,height:620})
     if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:'.build-tmp/'+mode+width+'.png'})
     if(cols>1)assert.equal((await cards.first().boundingBox()).y,(await cards.nth(1).boundingBox()).y)
     if(mode==='studio')assert.ok(await p.locator('.draft-new').evaluate(el=>el.scrollWidth<=el.clientWidth))
     assert.deepEqual(await p.locator('.draft-recent').evaluate(el=>[
       getComputedStyle(el).gridTemplateColumns.split(' ').length,el.scrollWidth<=el.clientWidth
     ]),[cols,true],mode+width)
   }
   if(mode==='studio'){
     await cards.first().locator('.project-name').click()
     await p.getByRole('button',{name:'切换项目'}).waitFor()
     await p.getByRole('button',{name:'切换项目'}).click()
     assert.equal(await p.locator('select[aria-label="切换项目"]').count(),0,'项目切换不应使用原生下拉框')
     assert.equal(await p.getByText('点击项目名称即可切换',{exact:true}).count(),0,'项目列表不应显示重复操作说明')
     assert.equal(await p.locator('.draft-project-search > span').count(),0,'项目列表不应重复显示切换标题')
     await p.getByRole('textbox',{name:'搜索项目'}).fill('汇报 20')
     assert.equal(await p.locator('.draft-project-list [role="option"]').count(),1,'项目搜索应过滤列表')
     await p.locator('.draft-project-list [role="option"]').click()
     if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:'.build-tmp/project-editor-path.png'})
     await p.getByRole('button',{name:'切换项目'}).click()
     await p.getByRole('button',{name:'返回项目列表'}).click()
     await cards.first().waitFor()
     await click('导入')
     await p.getByRole('button',{name:'Markdown / JSON'}).waitFor()
     await p.keyboard.press('Escape')
     await p.locator('.draft-pop').waitFor({state:'hidden'})
   }
   await click('全部项目')
   assert.equal(await cards.count(),21)
   assert.ok(await cards.locator('small').filter({hasText:'2 页'}).count()<21)
   const search=p.getByRole('searchbox',{name:'搜索项目'})
   await search.fill('汇报 18')
   assert.equal(await cards.count(),1)
   assert.match(await cards.first().locator('time').getAttribute('title'),/^最近保存 · .*\d+:\d+:\d+/)
   await search.fill('不存在')
   await p.getByText('没有匹配的项目').waitFor()
   await search.fill('')
   await p.mouse.move(0,0)
   const play=cards.first().getByRole('button',{name:'放映'})
   assert.equal(await play.evaluate(el=>getComputedStyle(el).opacity),'0')
   await play.focus()
   assert.equal(await play.evaluate(el=>getComputedStyle(el).opacity),'1')
   await click('放映')
   await p.locator('dialog.example-show').waitFor()
   await p.keyboard.press('ArrowRight')
   await p.locator('.example-show footer').getByText('2 / 2').waitFor()
   await p.keyboard.press('Escape')
   await p.locator('dialog.example-show').waitFor({state:'hidden'})
   await click('演示案例')
   await p.locator('.examples article').first().waitFor()
   assert.equal(await cards.count(),0)
   await click('最近项目')
 }
 const name=await cards.nth(1).locator('strong').innerText()
 await cards.nth(1).hover()
 await cards.nth(1).getByRole('button',{name:'置顶',exact:true}).click()
 await open('studio')
 assert.equal(await cards.first().locator('strong').innerText(),name)
 assert.equal(await cards.first().getByRole('button',{name:'取消置顶'}).evaluate(el=>getComputedStyle(el).opacity),'1')
 await cards.first().hover()
 await cards.first().getByRole('button',{name:'重命名',exact:true}).click()
 const input=p.locator('input.draft-name')
 await input.waitFor()
 assert.ok(await input.evaluate(el=>el===document.activeElement&&el.selectionEnd===el.value.length&&el.selectionStart===0))
 await open('studio')
 await cards.first().hover()
 await cards.first().getByRole('button',{name:'复制',exact:true}).click()
 await input.waitFor()
 assert.equal(await input.inputValue(),name+' · 副本')
 console.log('项目首页与侧栏 OK')
}finally{await browser.close()}
