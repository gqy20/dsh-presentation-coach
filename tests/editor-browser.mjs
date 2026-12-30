import JSZip from 'jszip'
import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {blank,project} from './src/studio/model'
import {getProject,storeProject} from './src/studio/library'
import {recoveries} from './src/studio/journal'
import {createPlanner} from './src/studio/layout'
window.createPlanner=createPlanner
window.writeFixture=storeProject
window.openSaved=()=>getProject(localStorage.id)
window.orphans=async()=>recoveries(await window.openSaved())
async function start(){
const initial=localStorage.id?await window.openSaved():project({name:'浏览器测试',theme:'jade',pages:[blank('实验一'),blank('实验二')]})
localStorage.id=initial.id
const root=createRoot(document.querySelector('.draft-studio'))
const editorProps={p:initial,initial:1,list:[],feedbackProps:{},blocked:{current:false},settings:s=>{window.draft=s.draft;return null},
  run:async fn=>{try{await fn()}catch(e){window.testError=e.message}},onSaved:v=>window.saved=v.draft.name}
root.render(<Editor {...editorProps}/>)
window.openCloud=()=>{
  const sample=project({name:'项目演练',theme:'jade',pages:[{...blank('研究进展'),body:'完成首轮访谈',notes:'介绍本次访谈的范围和主要发现。'},{...blank('下一步'),body:'整理访谈记录'}]})
  root.render(<Editor key="mock-cloud" {...editorProps} p={sample} folder={{root:{kind:'managed',id:sample.id,name:'/mock/p'},deck:sample.draft,stamp:'s'}} session={{sessionId:'mock-cloud',open(){},publish(){return ()=>{}},watch(){return ()=>{}}}}/>)
}
window.openNative=async()=>root.render(<Editor key="native" {...editorProps} p={await window.openSaved()} session={{sessionId:'browser-test',open(){},publish(){return ()=>{}},watch(){return ()=>{}}}}/>)
}
void start()
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'editor-entry',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
}}],define:{coachBuild:'"test"'},jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage({viewport:{width:1000,height:800}})
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>console.log('page error',e.message))
  await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="draft-studio"></div></div>'}):r.abort())
  await p.goto('http://localhost/')
  for(const file of ['studio','sections','export-ui','fields','gallery-tools','search'])await p.addStyleTag({content:readFileSync(`src/studio/${file}.css`,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const sideTabs=p.locator('.draft-tabs')
  assert.equal(await sideTabs.getByRole('button',{name:'用量'}).count(),0)
  const duration=p.getByLabel('计划时长',{exact:true})
  await duration.fill('1:10');await duration.press('Enter')
  assert.equal(await p.evaluate(()=>window.draft.pages[0].seconds),70)
  await duration.fill('1:90');await duration.press('Enter');assert.equal(await duration.getAttribute('aria-invalid'),'true')
  await duration.press('Escape');assert.equal(await duration.inputValue(),'1:10')
  await sideTabs.getByRole('button',{name:'版本',exact:true}).click()
  await p.getByRole('button',{name:'存为版本'}).click()
  assert.ok(await p.locator('.draft-revision').first().isDisabled())
  await sideTabs.getByRole('button',{name:'编辑',exact:true}).click()
  const jump=p.getByLabel('跳到页码')
  await jump.fill('2');await jump.press('Enter');assert.equal(await jump.inputValue(),'2')
  await jump.fill('1');await jump.press('Enter');assert.equal(await jump.inputValue(),'1')
  assert.equal(await p.locator('.draft-grid').evaluate(el=>el.children.length),3,'编辑器应保持页面、画布、侧栏三栏')
  assert.equal(await p.locator('.draft-nav').isVisible(),true,'编辑器应始终显示左侧大纲')
  assert.equal(await p.locator('.draft-outline-toolbar-toggle').count(),0,'编辑器不应再显示独立折叠入口')
  assert.ok(await p.locator('.draft-notes textarea').evaluate(el=>parseFloat(getComputedStyle(el).minHeight)>=190),'讲稿默认高度应足够输入')
  assert.ok(await p.locator('.draft-notes').evaluate(el=>parseFloat(getComputedStyle(el).paddingTop)>=10),'讲稿标题应与边界保持内距')
  assert.equal(await p.locator('.draft-notes').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px','讲稿卡片不应叠加装饰边框')
  if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:'.build-tmp/editor-overview.png'})
  await sideTabs.getByRole('button',{name:/试讲反馈/}).click()
  await p.getByRole('status').filter({hasText:'尚未试讲'}).waitFor()
  if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:'.build-tmp/editor-feedback-empty.png'})
  await sideTabs.getByRole('button',{name:'编辑',exact:true}).click()
  const paper=p.locator('.draft-paper')
  async function key(name){await paper.focus();await p.keyboard.press(name)}
  async function titles(){return p.evaluate(()=>window.draft.pages.map(p=>p.title))}
  await key('Control+d')
  assert.deepEqual(await titles(),['实验一','实验一','实验二'])
  await key('Control+z')
  assert.equal((await titles()).length,2)
  await key('Control+Shift+z')
  assert.equal((await titles()).length,3)
  await key('Control+z')
  const outline=p.locator('.draft-pages button[data-index]')
  await outline.nth(1).dragTo(outline.first(),{targetPosition:{x:10,y:4}})
  assert.deepEqual(await titles(),['实验二','实验一'])
  await key('Control+z')
  assert.deepEqual(await titles(),['实验一','实验二'])
  const tools=p.locator('.draft-nav').getByRole('group',{name:'全稿工具'})
  for(const name of ['全稿对照','页面管理','统一排版','查找替换']){
    const button=tools.getByRole('button',{name,exact:true})
    assert.equal(await button.locator('svg').count(),1)
    assert.equal(await button.getAttribute('data-tip'),({'全稿对照':'全稿对照 · 浏览缩略图和讲述主线','统一排版':'统一排版 · 检查版式差异并预览修改'})[name]??name)
    assert.equal(await p.locator('.draft-pagebar').getByRole('button',{name}).count(),0)
  }
  await tools.getByRole('button',{name:'查找替换'}).click()
  const dialog=p.locator('.draft-batch')
  assert.equal(await dialog.evaluate(el=>getComputedStyle(el).borderRadius),'16px','编辑工具弹窗圆角应统一')
  await dialog.getByLabel('查找文字').fill('实验')
  await dialog.getByLabel('替换文字').fill('结果')
  await dialog.getByText('全部替换',{exact:false}).click()
  assert.deepEqual(await titles(),['结果一','结果二'])
  await key('Control+z')
  assert.deepEqual(await titles(),['实验一','实验二'])
  await key('Control+f')
  await dialog.getByLabel('查找文字').fill('实验')
  await dialog.getByLabel('替换文字').fill('样例')
  await dialog.getByText('替换此处').click()
  assert.deepEqual(await titles(),['样例一','实验二'])
  await dialog.getByText('替换此处').click()
  assert.deepEqual(await titles(),['样例一','样例二'])
  await key('Control+z')
  await key('Control+z')
  assert.deepEqual(await titles(),['实验一','实验二'])
  await tools.getByRole('button',{name:'页面管理'}).click()
  await dialog.getByText('全选',{exact:true}).click()
  await dialog.getByText('复制',{exact:true}).click()
  assert.equal((await titles()).length,4)
  await key('Control+z')
  assert.equal((await titles()).length,2)
  const transfer=async (mode,target=paper)=>target.evaluate((node,mode)=>{
    const data=new DataTransfer()
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=4
    const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]),c=>c.charCodeAt(0))
    for(const name of mode==='paste'?['截图.png']:['甲.png','乙.png'])
      data.items.add(new File([bytes],name,{type:'image/png'}))
    const opts={bubbles:true,cancelable:true}
    node.dispatchEvent(mode==='paste'?new ClipboardEvent(mode,{...opts,clipboardData:data}):new DragEvent(mode,{...opts,dataTransfer:data}))
  },mode)
  await p.getByLabel('选择幻灯片',{exact:true}).selectOption({index:0})
  await transfer('paste',p.locator('.draft-name'))
  assert.ok(await p.evaluate(()=>window.draft.pages.every(s=>!s.picture)))
  await transfer('paste')
  await p.waitForFunction(()=>window.draft.pages[0].picture||window.testError)
  assert.equal(await p.evaluate(()=>window.testError),undefined)
  assert.ok(await p.evaluate(()=>!window.draft.pages[1].picture))
  await transfer('drop')
  await p.waitForFunction(()=>window.draft.pages.length===4||window.testError)
  assert.deepEqual(await titles(),['实验一','甲','乙','实验二'])
  await key('Control+z')
  assert.equal((await titles()).length,2)
  await key('Control+z')
  assert.ok(await p.evaluate(()=>window.draft.pages.every(s=>!s.picture)))
  const name=p.locator('.draft-name')
  await name.fill('正常保存')
  await p.waitForFunction(()=>window.saved==='正常保存')
  await p.evaluate(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(value,key){
      if(String(key).startsWith('studio:project:'))throw new DOMException('模拟空间不足','QuotaExceededError')
      return put.call(this,value,key)
    }
  })
  await name.fill('中断前修改')
  await p.locator('.draft-state[aria-label="未保存"]').waitFor({state:'attached'})
  assert.equal(await p.evaluate(async()=>(await window.openSaved()).draft.name),'正常保存')
  assert.equal(await p.evaluate(async()=>(await window.orphans())[0].pending.draft.name),'中断前修改')
  p.on('dialog',d=>void d.accept())
  await p.reload()
  for(const file of ['studio','sections','export-ui','fields','gallery-tools','search'])await p.addStyleTag({content:readFileSync(`src/studio/${file}.css`,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  await p.getByText('恢复并保存',{exact:true}).waitFor()
  assert.equal(await name.inputValue(),'正常保存')
  await p.getByText('恢复并保存',{exact:true}).click()
  await p.waitForFunction(()=>window.saved==='中断前修改')
  await p.waitForFunction(async()=>!(await window.orphans()).length)
  assert.equal(await p.evaluate(async()=>(await window.openSaved()).draft.name),'中断前修改')
  await p.evaluate(async()=>{
    const project=await window.openSaved()
    const pages=Array.from({length:100},(_,i)=>({...project.draft.pages[0],id:'long-'+i,title:'研究结果 '+i,body:'实验材料与观测结果'}))
    await window.writeFixture({...project,draft:{...project.draft,pages}})
  })
  await p.reload()
  for(const file of ['studio','sections','export-ui','fields','gallery-tools','search'])await p.addStyleTag({content:readFileSync(`src/studio/${file}.css`,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  await p.waitForSelector('.draft-pages button[data-index="99"]',{state:'attached'})
  await p.getByRole('button',{name:'导出',exact:true}).click()
  await p.getByRole('button',{name:'导出前检查'}).click()
  const review=p.getByRole('dialog',{name:'导出前检查'})
  await review.getByText('导出前检查 · 100 页').waitFor({timeout:8000})
  await review.getByRole('button',{name:/^字体 /}).click()
  await review.locator('.draft-export-links button').last().click()
  assert.equal(await review.count(),0)
  const maxMounted=await p.evaluate(async()=>{
    const menu=document.querySelector('select[aria-label="选择幻灯片"]')
    let max=0
    for(let i=0;i<100;i++){
      menu.selectedIndex=i
      menu.dispatchEvent(new Event('change',{bubbles:true}))
      await new Promise(requestAnimationFrame)
      max=Math.max(max,document.querySelectorAll('.draft-pages .draft-canvas').length)
    }
    return max
  })
  assert.ok(maxMounted>0&&maxMounted<35,'缩略图数量异常 '+maxMounted)
  await p.evaluate(()=>window.openNative())
  await p.locator('.draft-native').waitFor()
  await p.locator('.draft-native .draft-pages button[data-index="99"]').scrollIntoViewIfNeeded()
  await p.locator('.draft-native .draft-pages button[data-index="99"] .draft-canvas').waitFor({state:'visible'})
  await p.evaluate(()=>window.openNative())
  await p.route('**/workspace/studio.js',r=>r.fulfill({path:'workspace-assets/studio.js',contentType:'text/javascript'}))
  await p.evaluate(async()=>{
    const project=await window.openSaved()
    const pages=project.draft.pages.slice(0,2)
    const draft={...project.draft,pages}
    const target=window.createPlanner()(draft).sheets[0].items.find(item=>item.kind==='text').id
    pages[0].animations=[{target,effect:'fadeOut',trigger:'click'}]
    pages[1].effect='push-l'
    await window.writeFixture({...project,draft})
  })
  await p.reload()
  for(const file of ['studio','sections','export-ui','fields','gallery-tools','search'])await p.addStyleTag({content:readFileSync(`src/studio/${file}.css`,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  await p.getByRole('button',{name:'导出',exact:true}).click()
  await p.getByRole('button',{name:'导出前检查'}).click()
  const downloading=p.waitForEvent('download',{timeout:15000})
  await review.getByRole('button',{name:'下载 LibreOffice 兼容副本'}).click()
  const file=await downloading
  assert.match(file.suggestedFilename(),/-LibreOffice\.pptx$/)
  const zip=await JSZip.loadAsync(readFileSync(await file.path()))
  assert.match(await zip.file('ppt/slides/slide1.xml').async('string'),/presetClass="exit"/)
  assert.match(await zip.file('ppt/slides/slide2.xml').async('string'),/<p:cut\s*\/>/)
  assert.equal(await p.evaluate(()=>window.draft.pages[1].effect),'push-l')
  await p.evaluate(()=>window.openNative())
  await p.locator('.draft-native').waitFor()
  assert.equal(await p.locator('.draft-native .draft-nav').isVisible(),true,'侧栏模式应始终显示左侧大纲')
  assert.equal(await p.locator('.draft-native').evaluate(el=>getComputedStyle(el).overflow),'hidden','编辑器根布局不应出现整页滚动')
  assert.equal(await p.locator('.draft-native .draft-grid').evaluate(el=>getComputedStyle(el).overflow),'hidden','编辑器网格不应出现整页滚动')
  await p.setViewportSize({width:1400,height:800})
  await p.evaluate(()=>window.openNative())
  await p.locator('.draft-native.expanded').waitFor()
  assert.equal(await p.locator('.draft-native .draft-side').isVisible(),true,'宽侧栏应自动展开右侧编辑信息')
  const paperBox=await p.locator('.draft-native.expanded .draft-paper').boundingBox()
  assert.ok((paperBox?.width??0)>400&&(paperBox?.height??0)>200,'宽屏原生布局的中间预览尺寸异常')
  assert.ok((await p.locator('.draft-native.expanded .draft-paper svg').boundingBox())?.width>0,'宽屏原生布局的中间预览不可为空')
  assert.equal(await p.locator('.draft-native').evaluate(el=>el.scrollHeight<=el.clientHeight+1),true,'全屏编辑器不应出现整页纵向滚动')
  await p.setViewportSize({width:1000,height:800})
  await p.locator('.draft-native:not(.expanded)').waitFor()
  assert.equal(await p.locator('.draft-native .draft-side').isVisible(),false,'收起全屏后右侧编辑区应自动收缩')
  await p.setViewportSize({width:1400,height:800})
  await p.locator('.draft-native.expanded').waitFor()
  await p.getByRole('button',{name:'关闭编辑面板',exact:true}).click()
  assert.equal(await p.locator('.draft-native .draft-outline-toolbar-toggle').count(),0,'侧栏模式不应显示折叠入口')
  await p.locator('.draft-panels').getByRole('button',{name:'编辑',exact:true}).click()
  await p.locator('.draft-native.expanded').waitFor()
  assert.equal(await p.locator('.draft-native .draft-main').isVisible(),true,'侧栏展开编辑后应保留主画布')
  assert.notEqual(await p.locator('.draft-native .draft-grid').evaluate(el=>getComputedStyle(el).gridTemplateRows),'none','侧栏展开网格行高应生效')
  assert.notEqual(await p.locator('.draft-native .draft-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns),'none','侧栏展开网格列宽应生效')
  assert.equal(await p.locator('.draft-native .draft-pages').evaluate(el=>getComputedStyle(el).flexDirection),'column','侧栏大纲应始终纵向排列')
  const divider=p.getByRole('separator',{name:'调整大纲宽度'})
  const width=()=>p.locator('.draft-nav').evaluate(el=>el.offsetWidth)
  const originalWidth=await width()
  await divider.press('ArrowLeft');assert.equal(await width(),originalWidth-10)
  await divider.press('Home');assert.equal(await width(),originalWidth)
  await p.setViewportSize({width:750,height:800})
  assert.equal(await p.locator('.draft-nav').getByText('大纲',{exact:true}).count(),0)
  assert.equal(await tools.locator('button').count(),6)
  assert.equal((await tools.boundingBox()).height,32)
  const notesBar=p.getByRole('separator',{name:'调整讲稿高度'})
  // Wait for the preview ResizeObserver and its layout pass after a viewport or split change.
  const notesHeight=async()=>p.locator('.draft-main textarea').evaluate(async el=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    return el.getBoundingClientRect().height
  })
  const originalHeight=await notesHeight()
  await notesBar.press('ArrowUp');assert.ok(await notesHeight()>originalHeight)
  await notesBar.press('Home');assert.equal(await notesHeight(),originalHeight)
  await p.locator('.draft-paper').focus()
  assert.ok((await p.locator('.draft-toolbar').boundingBox()).height<58)
  if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:'.build-tmp/editor-panel.png'})
  await p.setViewportSize({width:576,height:800})
  await p.locator('.draft-native:not(.expanded)').waitFor()
  assert.equal(await p.getByRole('button',{name:'加页',exact:true}).count(),1)
  const notes=p.locator('.draft-main .draft-notes textarea')
  const initialHeight=(await notes.boundingBox()).height
  await p.setViewportSize({width:576,height:1000})
  assert.ok((await notes.boundingBox()).height>=initialHeight+199,'窗口增高应将剩余空间交给讲稿')
  await notes.fill('讲稿段落\n'.repeat(120))
  assert.ok(await notes.evaluate(el=>el.scrollHeight>el.clientHeight&&el.closest('.draft-main').scrollHeight<=el.closest('.draft-main').clientHeight+1),'长讲稿应在框内滚动')
  await p.setViewportSize({width:576,height:800})
  await p.locator('.draft-panels').getByRole('button',{name:'编辑',exact:true}).click()
  await p.getByRole('separator',{name:'调整预览与编辑区高度'}).waitFor({timeout:5000})
  assert.ok((await p.locator('.draft-native .draft-main').boundingBox()).width>320)
  await p.locator('.draft-panels').getByText('讲稿').click()
  const panels=p.locator('.draft-panels')
  for(const [width,height] of [[585,780],[585,450],[360,700],[320,530]]){
    await p.setViewportSize({width,height})
    for(const label of ['编辑','反馈','版本','讲稿']){
      await panels.getByText(label,{exact:true}).click()
      await panels.locator('[aria-pressed=true]').filter({hasText:label}).waitFor()
      assert.equal(await panels.locator('button:visible').count(),4)
      assert.ok(await p.locator('.draft-paper').evaluate(el=>{
        const box=el.getBoundingClientRect(),main=el.closest('.draft-main').getBoundingClientRect()
        return box.width>0&&box.height>0&&box.bottom<=main.bottom+1
      }),`${width} ${label} 预览应完整可见`)
      for(const selector of ['.draft-toolbar','.draft-tools','.draft-panels']){
        assert.ok(await p.locator(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),`${width} ${label} ${selector}`)
      }
      if(process.env.COACH_SCREENSHOTS&&label==='编辑')await p.screenshot({path:`.build-tmp/panels-${width}-${height}.png`})
    }
    assert.equal(await notes.inputValue(),'讲稿段落\n'.repeat(120))
  }
  await p.setViewportSize({width:360,height:700})
  assert.equal((await tools.boundingBox()).height,64)
  if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:'.build-tmp/editor-narrow.png'})
  for(const selector of ['.draft-pagebar','.draft-deck-tools']){
    assert.ok(await p.locator(selector).evaluate(el=>el.scrollWidth<=el.clientWidth+1),selector+' 在窄栏不应横向溢出')
  }
  await p.route('**/workspace/cloud',r=>r.fulfill({json:{connected:true,auto:false,range:'project',conflicts:[],last:Date.now()}}))
  await p.route('**/workspace/project-disk',r=>r.fulfill({json:{unchanged:true}}))
  await p.evaluate(()=>window.openCloud())
  await p.getByRole('button',{name:'同步当前项目到坚果云'}).waitFor()
  for(const width of [320,360,750]){
    await p.setViewportSize({width,height:700})
    assert.ok(await p.locator('.draft-source').evaluate(el=>el.scrollWidth<=el.clientWidth))
    assert.ok((await p.locator('.draft-source').boundingBox()).height<40,'正常状态底栏保持一行')
    if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:`.build-tmp/editor-cloud-${width}.png`})
  }
  console.log('100 页连续切页，最多同时挂载缩略图',maxMounted)
  console.log('模拟配额不足、重新加载、确认恢复与草稿清理通过')
  console.log('编辑器快捷键、批量操作、查找替换、截图粘贴、拖入多图和撤销通过')
  console.log('主界面与侧栏模式均保留左侧页面大纲通过')
}finally{await browser.close()}
