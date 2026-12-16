import {launchDesktop,waitForMain,assertWelcomeHidden} from './desktop-harness.mjs'
import {resolve,join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,writeFile,readdir} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import JSZip from 'jszip'

// Use a clean profile, loopback model and synthetic content. Never modify the daily profile.
const pnpm=process.env.npm_execpath
if(!pnpm)throw Error('请用 pnpm run check:desktop 启动')
await mkdir('.build-tmp',{recursive:true})
const dir=await mkdtemp(resolve('.build-tmp/desktop-'))
const home=join(dir,'home')
const profile=join(home,'profiles/desktop')
await mkdir(profile,{recursive:true})
// pnpm 12 exposes a native executable. Older releases expose a Node script.
const runPnpm=(...args)=>/\.[cm]?js$/i.test(pnpm)
  ?execFileSync(process.execPath,[pnpm,...args],{stdio:'inherit'})
  :execFileSync(pnpm,args,{stdio:'inherit'})
runPnpm('pack','--pack-destination',dir)
const file=(await readdir(dir)).find(name=>name.endsWith('.tgz'))
assert.ok(file)
await writeFile(join(profile,'package.json'),JSON.stringify({
  name:'dsh-profile-desktop',private:true,dsh:{profile:{bundles:[
    '@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','@deepseek-ai/dsh-desktop-host','@gqy20/dsh-presentation-coach'
  ]}}
}))
await writeFile(join(profile,'cordis.yml'),'[]\n')
await writeFile(join(profile,'pnpm-workspace.yaml'),'packages: ["."]\nnodeLinker: hoisted\nautoInstallPeers: false\n')
runPnpm('--dir',profile,'add',join(dir,file),'--offline','--ignore-scripts')
execFileSync(process.execPath,['scripts/check-install.mjs',profile],{stdio:'inherit'})

let sequence=0
let turns=[]
const stub=createServer(async (request,response)=>{
  let raw=''
  for await(const chunk of request)raw+=chunk
  if(!raw){response.end('{"data":[]}');return}
  let payload
  try{payload=JSON.parse(raw)}catch{response.writeHead(400);response.end();return}
  const messages=payload.messages??[]
  const text=JSON.stringify(messages)
  const ref=[...text.matchAll(/ref=([a-f0-9-]{36})/g)].at(-1)?.[1]
  const hasTool=payload.tools?.some(tool=>tool.name==='ppt_studio')
  const args=hasTool&&turns.shift()
  if(args&&!['create','open'].includes(args.action))args.ref=ref
  const call=!!args
  const id=++sequence
  response.writeHead(200,{'content-type':'text/event-stream'})
  const event=value=>response.write('event: '+value.type+'\ndata: '+JSON.stringify(value)+'\n\n')
  event({type:'message_start',message:{id:'m'+id,role:'assistant',type:'message',model:payload.model,content:[],
    usage:{input_tokens:30,output_tokens:1},stop_reason:null}})
  if(call){
    event({type:'content_block_start',index:0,content_block:{type:'tool_use',id:'tool'+id,name:'ppt_studio',input:{}}})
    event({type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:JSON.stringify(args)}})
  }else{
    event({type:'content_block_start',index:0,content_block:{type:'text',text:''}})
    event({type:'content_block_delta',index:0,delta:{type:'text_delta',text:'改稿请求已处理'}})
  }
  event({type:'content_block_stop',index:0})
  event({type:'message_delta',delta:{stop_reason:call?'tool_use':'end_turn',stop_sequence:null},usage:{output_tokens:8}})
  event({type:'message_stop'})
  response.end()
})
stub.listen(0,'127.0.0.1')
await once(stub,'listening')

let app
try{
  await writeFile(join(profile,'cordis.patch.yml'),JSON.stringify([
    {id:'llm-deepseek',config:{baseURL:'http://127.0.0.1:'+stub.address().port+'/anthropic',apiKeyEnv:'COACH_TEST_STUB_KEY'}},
    {id:'agent-default-model',config:{provider:'deepseek-official',model:'deepseek-flash'}},
    {id:'ui-settings-account',name:'@deepseek-ai/dsh-client-ui-settings-account',
      config:{version:1,step:'done',usage:'detailed',purpose:null,process:'standard',completion:'api-key'}}
  ]))
  app=await launchDesktop({home,userData:join(dir,'ui'),cwd:dir,env:{COACH_TEST_STUB_KEY:'1'}})
  await assertWelcomeHidden(app)
  console.log('DSH',await app.evaluate(({app})=>app.getVersion()))
  const page=await waitForMain(app)
  page.on('pageerror',error=>console.log('page error',error.message))
  page.setDefaultTimeout(17000)
  const composer=page.locator('[data-composer-input][contenteditable="true"]:visible').first()
  // A new desktop profile briefly renders an inert composer before its default workspace loads.
  if(!await composer.waitFor({timeout:4000}).then(()=>true,()=>false)){
    await page.locator('[data-composer-input][data-phase="inert"]:visible').first().click()
    await page.getByText('默认工作区',{exact:true}).last().click()
    await composer.waitFor()
  }
  const ui=page.locator('[data-native-studio]:visible').last()
  const hint=page.getByRole('button',{name:/解除关联 · PPT/})
  const online=async()=>{await hint.waitFor();await composer.waitFor()}
  async function send(command,steps){
    const model=page.getByText('请选择模型',{exact:true}).first()
    if(await model.isVisible()){
      await model.click()
      await page.getByText('DeepSeek-V4.1-Flash',{exact:true}).first().click({timeout:3500}).catch(()=>page.keyboard.press('Escape'))
    }
    turns=steps.map(([action,data])=>({action,payload:action==='export'?data:JSON.stringify(data)}))
    await composer.fill('验收指令-'+command)
    await composer.press('Enter')
  }
  assert.equal(await ui.count(),0)
  if(process.env.COACH_CHECK_START){
    await send('打开制作页',[['open']])
    const start=ui.locator('.draft-welcome')
    await start.getByRole('button',{name:'新建项目'}).waitFor()
    assert.ok(await start.locator('.draft-new').evaluate(node=>getComputedStyle(node).color!==getComputedStyle(node).backgroundColor))
    await start.getByRole('button',{name:'导入',exact:true}).click()
    await start.getByRole('button',{name:'Markdown / JSON'}).waitFor()
    await start.getByRole('button',{name:'导入课程目录'}).waitFor()
    await page.keyboard.press('Escape')
    await start.locator('.draft-pop').waitFor({state:'hidden'})
    await start.screenshot({path:resolve('.build-tmp/start-empty.png')})
    await composer.waitFor()
  }
  const pages=Array.from({length:20},(_,index)=>({title:'示例'+(index+1),body:'测试正文',notes:'讲稿'}))
  pages[11].body='能量 $E=mc^2$\n$$\\ce{A <=> B}\\label{eq:test}$$'
  const figure={role:'figure',ref:'assets/test.png',caption:'实验图'}
  pages[1].course={kind:'figure-top',images:[figure]}
  const assets={[figure.ref]:{ratio:1,data:await page.evaluate(()=>{const image=document.createElement('canvas');image.width=image.height=64;image.getContext('2d').fillRect(0,0,64,64);return image.toDataURL()})}}
  await send('直接新建二十页',[['create',{name:'批量测试',assets,pages}]])
  await online()
  assert.equal(await ui.getByLabel('选择幻灯片',{exact:true}).locator('option').count(),20)
  const scope=ui.getByLabel('关联范围',{exact:true})
  console.log('initial',await scope.inputValue())
  assert.equal(await scope.inputValue(),'all')
  const toolbar=ui.locator('.draft-toolbar')
  await page.getByText('PPT · 整份项目 · 20 页',{exact:true}).click()
  assert.ok(await hint.isVisible(),'点击关联文字不应解绑')
  await hint.click()
  await hint.waitFor({state:'hidden'})
  const reconnect=toolbar.getByRole('button',{name:'关联对话',exact:true})
  assert.equal(await reconnect.innerText(),'关联对话')
  await reconnect.click()
  await online()
  assert.equal(await scope.inputValue(),'all')
  const preview=ui.locator('.draft-paper svg.draft-canvas:visible').first()
  await ui.locator('.draft-state[aria-label="已保存"]').waitFor()
  assert.equal(await toolbar.locator('.draft-state svg').count(),0)
  assert.equal(await scope.evaluate(node=>getComputedStyle(node).appearance),'none')
  const position=await preview.boundingBox()
  async function captureToolbar(state){
    if(!process.env.COACH_TOOLBAR_PREVIEW||!position)return
    const bounds=await toolbar.boundingBox()
    await page.screenshot({path:resolve('.build-tmp/toolbar-'+state+'.png'),clip:{...bounds,height:position.y-bounds.y}})
  }
  await captureToolbar('enabled')
  const preferences=toolbar.getByRole('button',{name:'设置',exact:true})
  const settings=page.getByRole('dialog',{name:'演讲搭子设置'})
  const category=name=>settings.getByRole('button',{name,exact:true}).click()
  await preferences.click()
  await settings.getByLabel('全稿页脚').waitFor({timeout:6000})
  assert.equal(await settings.getByLabel('科研西文字体').inputValue(),'Times New Roman')
  assert.equal(await settings.getByLabel('西文字号比例').inputValue(),'100')
  assert.equal(await settings.getByLabel('科研代码字体').inputValue(),'Consolas')
  if(process.env.COACH_TOOLBAR_PREVIEW)await settings.screenshot({path:resolve('.build-tmp/coach-settings.png')})
  await category('试讲规则')
  await category('现场分析')
  await settings.locator('.coach-rule-list').waitFor()
  await category('事件钩子')
  await category('查看源码')
  await settings.locator('dialog[open] pre').waitFor()
  await category('关闭详情')
  await category('日志与诊断')
  await category('反馈记录')
  await settings.getByText('近期暂无反馈').waitFor({timeout:5000})
  if(process.env.COACH_TOOLBAR_PREVIEW)await settings.screenshot({path:resolve('.build-tmp/log-empty.png')})
  await category('运行日志')
  await category('刷新')
  await settings.locator('time').first().waitFor({timeout:5000})
  const copied=await settings.evaluate(async panel=>{
    let text
    const original=Object.getOwnPropertyDescriptor(navigator,'clipboard')
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{text=value}}})
    try{
      panel.querySelector('.coach-log-meta button:not(:disabled)').click()
      return JSON.parse(text)
    }finally{
      if(original)Object.defineProperty(navigator,'clipboard',original)
      else delete navigator.clipboard
    }
  })
  assert.ok(copied.pluginVersion&&copied.events.length&&copied.events.length<=40)
  assert.ok(copied.events.every(event=>!('message' in event||'error' in event||'session' in event||'ref' in event)))
  if(process.env.COACH_TOOLBAR_PREVIEW)await settings.screenshot({path:resolve('.build-tmp/log-host.png')})
  await category('关于')
  if(process.platform==='win32')await settings.getByText(/Windows (x64|arm64|ia32) · Node v/).waitFor({timeout:5000})
  await category('智能体')
  for(const name of ['自动应用','允许反馈']){
    const toggle=settings.getByRole('switch',{name,exact:true})
    const background=()=>toggle.evaluate(node=>getComputedStyle(node).backgroundColor)
    const active=await background()
    assert.ok(await toggle.isChecked())
    await toggle.click()
    assert.ok(!await toggle.isChecked())
    assert.notEqual(await background(),active)
    if(name==='允许反馈'&&process.env.COACH_TOOLBAR_PREVIEW)await settings.screenshot({path:resolve('.build-tmp/toolbar-mixed.png')})
    assert.deepEqual(await preview.boundingBox(),position)
    await toggle.press('Space')
    assert.ok(await toggle.isChecked())
  }
  await page.keyboard.press('Escape')
  await settings.waitFor({state:'hidden',timeout:5000})
  assert.equal(await preferences.getAttribute('aria-expanded'),'false')
  await toolbar.getByRole('button',{name:'导出',exact:true}).click()
  const formats=toolbar.getByRole('group',{name:'导出格式'})
  assert.equal(await formats.locator('button:visible').count(),6)
  if(process.env.COACH_TOOLBAR_PREVIEW)await formats.screenshot({path:resolve('.build-tmp/coach-export.png')})
  await page.keyboard.press('Escape')
  assert.equal(await toolbar.getByRole('switch').count(),0)
  if(process.env.COACH_TOOLBAR_PREVIEW)await ui.screenshot({path:resolve('.build-tmp/studio-summary.png')})
  await ui.getByLabel('编辑与版本',{exact:true}).click()
  await ui.getByLabel('内容版式').waitFor()
  const properties=ui.locator('.draft-fields')
  assert.ok(await properties.evaluate(node=>node.scrollWidth<=node.clientWidth&&
    (node.clientWidth<510||new Set(Array.from(node.children,item=>item.offsetTop)).size===1)),'编辑属性应按可用宽度同行排列')
  if(process.env.COACH_TOOLBAR_PREVIEW)await ui.screenshot({path:resolve('.build-tmp/studio-edit.png')})
  const divider=ui.getByRole('separator',{name:'调整预览与编辑区高度'})
  const initialBar=await divider.boundingBox()
  const center=initialBar.x+initialBar.width/2
  await page.mouse.move(center,initialBar.y+6)
  await page.mouse.down()
  await page.mouse.move(center,initialBar.y-48,{steps:5})
  await page.mouse.up()
  const resized=(await divider.boundingBox()).y
  assert.ok(resized<initialBar.y-40,'拖动分隔条应缩小预览')
  await divider.press('ArrowDown')
  assert.ok((await divider.boundingBox()).y>resized+10)
  await ui.getByLabel('收起编辑',{exact:true}).click()
  await ui.getByLabel('编辑与版本',{exact:true}).click()
  assert.ok(Math.abs((await divider.boundingBox()).y-resized-16)<2,'重新打开编辑区保留高度')
  await divider.dblclick()
  assert.ok(Math.abs((await divider.boundingBox()).y-initialBar.y)<2)
  await ui.locator('.draft-tabs').getByText('版本',{exact:true}).click()
  await ui.getByRole('button',{name:'存为版本'}).click()
  await ui.locator('.draft-version').first().waitFor()
  assert.doesNotMatch(await ui.locator('.draft-version').first().innerText(),/渲染器|主题 v/)
  if(process.env.COACH_TOOLBAR_PREVIEW)await ui.screenshot({path:resolve('.build-tmp/studio-versions.png')})
  await ui.locator('.draft-tabs').getByText('编辑',{exact:true}).click()
  await ui.getByLabel('收起编辑',{exact:true}).click()
  await online()
  const updates=Array.from({length:8},(_,index)=>({number:index+5,title:'批改'+(index+5)}))
  await send('修改第五至十二页',[['outline'],['read',{pages:[5,12],fields:['title']}],['batch',{updates,theme:'indigo',footer:'none'}]])
  await ui.locator('.draft-paper svg.draft-canvas:visible').filter({hasText:'批改12'}).first().waitFor()
  assert.equal(await ui.getByLabel('选择幻灯片',{exact:true}).evaluate(el=>el.selectedIndex),11)
  await online()
  const formulas=ui.locator('.draft-paper svg.draft-canvas:visible').filter({hasText:'批改12'}).first().locator('image')
  assert.equal(await formulas.count(),2)
  await formulas.evaluateAll(nodes=>Promise.all(nodes.map(node=>{
    const image=new Image();image.src=node.href.baseVal
    return image.decode()
  })))
  assert.equal(await ui.getByLabel('主题',{exact:true}).inputValue(),'indigo')
  const paper=ui.locator('.draft-paper svg.draft-canvas:visible').first()
  const originalBounds=await paper.boundingBox()
  assert.ok(originalBounds)
  await ui.getByRole('button',{name:'重新排版',exact:true}).click()
  const toast=ui.locator('.coach-feedback[role=status]')
  await toast.waitFor()
  if(process.env.COACH_TOOLBAR_PREVIEW)await toast.screenshot({path:resolve('.build-tmp/studio-toast.png')})
  assert.deepEqual(await paper.boundingBox(),originalBounds,'重排反馈不得推动预览')
  assert.ok((await toast.boundingBox()).y>originalBounds.y,'重排反馈应在底部')
  await toast.waitFor({state:'hidden'})
  assert.deepEqual(await paper.boundingBox(),originalBounds,'反馈消失不得推动预览')
  const overlay=ui.locator('.draft-select:visible').first()
  const heading=await paper.locator('text').filter({hasText:'批改12'}).first().boundingBox()
  const pagebar=ui.locator('.draft-pagebar')
  const controls=ui.getByRole('group',{name:'选区工具'})
  const barBounds=await pagebar.boundingBox()
  const notes=ui.locator('.draft-main .draft-notes')
  const notesBounds=await notes.boundingBox()
  await page.mouse.click(heading.x+5,heading.y+5)
  await ui.getByLabel('元素字号').waitFor()
  assert.ok(await pagebar.isHidden())
  assert.deepEqual(await controls.boundingBox(),barBounds)
  assert.deepEqual(await paper.boundingBox(),originalBounds)
  assert.deepEqual(await notes.boundingBox(),notesBounds)
  if(process.env.COACH_TOOLBAR_PREVIEW)await ui.locator('.draft-stage:visible').first().screenshot({path:resolve('.build-tmp/selection-docked.png')})
  await controls.getByText('选词').click()
  await controls.getByLabel('选取引用文字').waitFor()
  assert.deepEqual(await notes.boundingBox(),notesBounds)
  await page.keyboard.press('Escape')
  await pagebar.waitFor()
  await page.mouse.click(heading.x+5,heading.y+5)
  for(const [key,number] of [['ArrowRight',13],['ArrowRight',14],['ArrowDown',15],['ArrowUp',14],['ArrowLeft',13],['ArrowLeft',12]]){
    await page.keyboard.press(key)
    assert.equal(await ui.getByLabel('选择幻灯片',{exact:true}).evaluate(el=>el.selectedIndex),number-1,key)
  }
  await page.mouse.click(heading.x+5,heading.y+5)
  await ui.getByRole('button',{name:'引用文字',exact:true}).click({modifiers:['Shift']})
  const quoted=page.getByRole('button',{name:'第12页 · 文字',exact:true})
  await quoted.waitFor({timeout:4000}).catch(async error=>{
    console.log('引用状态',await page.locator('button').evaluateAll(nodes=>nodes.map(node=>[node.innerText,node.ariaLabel]).filter(row=>/文字|引用|PPT ·/.test(row.join('')))),await ui.locator('.coach-feedback').allTextContents())
    throw error
  })
  assert.deepEqual(await paper.boundingBox(),originalBounds)
  const focused=locator=>locator.evaluate(element=>element===document.activeElement)
  assert.ok(await focused(overlay),'Shift 点击留在画布')
  await page.getByRole('button',{name:'新标签页',exact:true}).click()
  await page.getByText('工作区文件',{exact:true}).last().click()
  await ui.waitFor({state:'hidden'})
  await page.waitForTimeout(600)
  assert.ok(await hint.isVisible()&&await quoted.isVisible(),'切换到工作区文件应保留关联和待发引用')
  await quoted.click()
  await ui.waitFor({timeout:4000})
  assert.equal(await page.locator('[data-native-studio]').count(),1,'返回引用不重复打开制作页')
  await ui.getByRole('button',{name:'取消选区'}).waitFor()
  await page.waitForFunction(()=>document.activeElement?.matches('.draft-select'),null,{timeout:2000})
  await ui.getByRole('button',{name:'取消选区'}).click()
  await page.getByRole('button',{name:'移除引用 1'}).click()
  await quoted.waitFor({state:'hidden'})
  const formulaBox=await formulas.last().boundingBox()
  await composer.fill('修改颜色')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.mouse.click(heading.x+5,heading.y+5)
  for(const [key,state] of [['Shift','visible'],['Control','hidden'],['Control','visible']]){
    await page.keyboard.down(key)
    await page.mouse.click(formulaBox.x+formulaBox.width/2,formulaBox.y+formulaBox.height/2)
    await page.keyboard.up(key)
    await controls.getByText('引用 2 项').waitFor({state,timeout:4000})
  }
  await page.keyboard.down('Enter')
  const combined=page.getByRole('button',{name:'第12页 · 2 项',exact:true})
  await combined.waitFor({timeout:4000})
  assert.ok(await focused(composer),'多选引用聚焦输入框')
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await page.keyboard.insertText('标题')
  assert.equal(await composer.innerText(),'修改标题颜色')
  await composer.fill('')
  await page.getByRole('button',{name:'移除引用 1'}).click()
  await combined.waitFor({state:'hidden'})
  await page.mouse.click(heading.x+5,heading.y+5)
  await controls.getByText('选词').click()
  const excerptBox=await controls.getByLabel('选取引用文字').boundingBox()
  await page.mouse.move(excerptBox.x+3,excerptBox.y+excerptBox.height/2)
  await page.mouse.down()
  await page.mouse.move(excerptBox.x+26,excerptBox.y+excerptBox.height/2,{steps:5})
  await page.mouse.up()
  await controls.getByText('引用选文').waitFor({timeout:4000})
  await page.keyboard.press('Enter')
  const excerptQuote=page.getByRole('button',{name:'第12页 · 选文',exact:true})
  await excerptQuote.waitFor({timeout:4000})
  assert.ok(await focused(composer),'选词后聚焦输入框')
  await page.getByRole('button',{name:'移除引用 1'}).click()
  await excerptQuote.waitFor({state:'hidden'})
  const area=await overlay.boundingBox()
  await page.mouse.move(area.x+area.width*.63,area.y+area.height*.6)
  await page.mouse.down()
  await page.mouse.move(area.x+area.width*.88,area.y+area.height*.83,{steps:5})
  await page.mouse.up()
  await page.keyboard.press('Shift+Enter')
  await page.getByRole('button',{name:'移除引用 1'}).waitFor()
  assert.ok(await focused(overlay),'Shift 回车留在画布')
  await page.getByRole('button',{name:'新标签页',exact:true}).click()
  await ui.waitFor({state:'hidden'})
  await send('插入矢量图',[['context'],['batch',{updates:[{number:12,elements:[{id:'new',x:806,y:432,w:320,h:165,svg:'<svg viewBox="0 0 320 165"><rect width="310" height="150" fill="#336699"/><text x="30" y="55">测试矢量图</text></svg>'}]}]}]])
  await page.getByRole('button',{name:'移除引用 1'}).waitFor({state:'hidden'})
  await page.locator('[data-native-studio] .draft-paper image').nth(2).waitFor({state:'attached'})
  assert.equal(await ui.count(),0,'后台改稿不抢占当前标签')
  await page.getByRole('button',{name:'PPT 制作',exact:true}).first().click()
  await paper.locator('image').nth(2).waitFor()
  await online()
  await page.mouse.click(area.x+area.width*.75,area.y+area.height*.68)
  await ui.getByLabel('SVG 节点').selectOption('2')
  await ui.getByLabel('节点文字').fill('节点已修改')
  await ui.getByLabel('节点文字').press('Enter')
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.draft-paper image')).some(node=>new TextDecoder().decode(Uint8Array.from(atob(node.href.baseVal.split(',')[1]),char=>char.charCodeAt(0))).includes('节点已修改')))
  await online()
  console.log('batch + selection + SVG OK')
  await send('局部放大',[['read',[2]],['batch',{updates:[{number:2,variant:'figure-focus',images:[{...figure,caption:'细节',zoom:250}]}],theme:'academic'}]])
  const canvas=ui.locator('.draft-paper svg.draft-canvas:visible').filter({hasText:'细节'}).first()
  await canvas.waitFor()
  assert.equal(await canvas.locator('image').count(),2)
  const detail=await canvas.locator('image').last().evaluate(node=>node.parentElement.getBoundingClientRect().toJSON())
  await page.mouse.click(detail.x+detail.width/2,detail.y+detail.height/2)
  await controls.getByText('替换',{exact:true}).waitFor({timeout:4000})
  await controls.getByText('裁剪',{exact:true}).click()
  assert.equal(await controls.getByLabel('裁剪放大比例').inputValue(),'250')
  await controls.getByText('取消',{exact:true}).click()
  await controls.getByLabel('取消选区').click()
  await online()
  assert.equal(await ui.getByLabel('主题',{exact:true}).inputValue(),'academic')
  await page.evaluate(()=>{
    const orig=HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click=function(){
      if(this.download.endsWith('.pptx')){window.testDownload=this.href;return}
      orig.call(this)
    }
  })
  await send('导出为PPT',[['export','pptx']])
  await page.waitForFunction(()=>window.testDownload,null,{timeout:30000})
  const bytes=await page.evaluate(async()=>Array.from(new Uint8Array(await (await fetch(window.testDownload)).arrayBuffer())))
  const zip=await JSZip.loadAsync(Uint8Array.from(bytes))
  assert.equal(zip.file(/^ppt\/media\/math\d+\.svg$/).length,3)
  assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length,20)
  for(let n=1;n<=20;n++){
    const xml=await zip.file('ppt/slides/slide'+n+'.xml').async('string')
    if(n===2)assert.match(xml,/<a:srcRect l="30000"/)
    const title=(n>=5&&n<=12?'批改':'示例')+n
    // Mixed CJK and Western titles can span multiple runs within a paragraph.
    const paragraphs=Array.from(xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g),p=>
      Array.from(p[1].matchAll(/<a:t>([^<]*)<\/a:t>/g),r=>r[1]).join(''))
    assert.ok(paragraphs.some(text=>text.endsWith(title)),'第 '+n+' 页标题不匹配')
  }
  await page.evaluate(async()=>{
    const root=await navigator.storage.getDirectory()
    window.nativePicker=typeof window.showDirectoryPicker
    window.testRoot=await root.getDirectoryHandle('coach-'+crypto.randomUUID(),{create:true})
    window.showDirectoryPicker=async()=>window.testRoot
  })
  await ui.getByRole('button',{name:'文件',exact:true}).click()
  await ui.getByText('另存为源稿目录',{exact:false}).first().click()
  const syncBar=ui.getByLabel('源稿目录')
  await syncBar.waitFor()
  assert.ok((await syncBar.boundingBox()).y>originalBounds.y)
  assert.deepEqual(await paper.boundingBox(),originalBounds,'关联目录不得推动预览')
  await online()
  await send('更新来源',[['read',[2]],['batch',{updates:[{number:2,source:'Test, 2026, Fig. 2'}],footer:'source'}]])
  await page.waitForFunction(async()=> (await (await (await window.testRoot.getFileHandle('slides.md')).getFile()).text()).includes('Test, 2026, Fig. 2'))
  await ui.locator('.draft-paper svg.draft-canvas').filter({hasText:'Test, 2026, Fig. 2'}).first().waitFor()
  await ui.getByLabel('源稿目录').getByRole('status').filter({hasText:'双向同步'}).waitFor()
  await online()
  await page.evaluate(async()=>{
    const file=await window.testRoot.getFileHandle('slides.md')
    const text=await (await file.getFile()).text()
    const stream=await file.createWritable()
    await stream.write(text.replace('示例3','目录联动'))
    await stream.close()
  })
  await ui.locator('.draft-paper svg.draft-canvas').filter({hasText:'目录联动'}).first().waitFor().catch(async error=>{
    console.log('目录同步检查',await ui.getByLabel('源稿目录').innerText(),await ui.getByLabel('选择幻灯片',{exact:true}).evaluate(el=>el.selectedIndex))
    throw error
  })
  const projectName=ui.getByLabel('项目名',{exact:true})
  await projectName.evaluate(async input=>{
    const file=await window.testRoot.getFileHandle('slides.md')
    const text=await (await file.getFile()).text()
    const stream=await file.createWritable()
    await stream.write(text.replace('目录联动','外部保留'))
    await stream.close()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'本地改名')
    input.dispatchEvent(new Event('input',{bubbles:true}))
  })
  const adopt=syncBar.getByRole('button',{name:'采用目录',exact:true})
  await adopt.waitFor()
  assert.ok(!(await syncBar.innerText()).includes('coach-'))
  if(process.env.COACH_TOOLBAR_PREVIEW)await syncBar.screenshot({path:resolve('.build-tmp/sync-preview.png')})
  assert.deepEqual(await paper.boundingBox(),originalBounds,'目录冲突不得推动预览')
  assert.equal(await projectName.inputValue(),'本地改名')
  assert.ok(await page.evaluate(async()=> (await (await (await window.testRoot.getFileHandle('slides.md')).getFile()).text()).includes('外部保留')))
  await adopt.click()
  await ui.locator('.draft-paper svg.draft-canvas').filter({hasText:'外部保留'}).first().waitFor()
  await online()
  await send('导出目录稿',[['outline'],['export','pptx']])
  await page.waitForFunction(async()=>{
    const folder=await window.testRoot.getDirectoryHandle('dist').catch(()=>null)
    if(folder)for await(const file of folder.values())if(file.name.endsWith('.pptx')&&(await file.getFile()).size>1000)return true
    return false
  })
  await online()
  await preferences.click()
  await category('存储管理')
  await settings.getByText('清理缓存与未引用素材',{exact:true}).click()
  await settings.getByText(/已清空导出缓存/).first().waitFor()
  await category('试讲材料')
  await settings.getByLabel('参考文献',{exact:true}).setInputFiles({name:'资料.txt',mimeType:'text/plain',buffer:Buffer.from('本地参考材料')})
  await page.keyboard.press('Escape')
  const startRehearsal=toolbar.getByRole('button',{name:'进入试讲'})
  assert.equal((await startRehearsal.innerText()).trim(),'')
  await startRehearsal.click()
  const rehearsal=ui.getByLabel('试讲预览'),pageNumber=ui.getByLabel('页码',{exact:true})
  const mode=ui.getByRole('button',{name:'演讲模式'})
  await mode.click()
  assert.ok(await focused(rehearsal))
  assert.ok(await ui.locator('.workspace aside').isHidden())
  await page.keyboard.press('Escape')
  assert.ok(await ui.locator('.workspace aside').isVisible())
  await rehearsal.click()
  if(process.env.COACH_TOOLBAR_PREVIEW)await ui.screenshot({path:resolve('.build-tmp/rehearsal-preview.png')})
  for(const [key,number] of [['Home',1],['ArrowDown',2],['ArrowRight',3],['ArrowUp',2],['ArrowLeft',1]]){
    await page.keyboard.press(key)
    assert.equal(await pageNumber.inputValue(),String(number),key)
  }
  await pageNumber.fill('4')
  await page.keyboard.press('Escape')
  assert.equal(await pageNumber.inputValue(),'1')
  await pageNumber.fill('3')
  await page.keyboard.press('Enter')
  assert.ok(await focused(rehearsal))
  await page.keyboard.press('PageDown')
  assert.equal(await pageNumber.inputValue(),'4')
  await composer.click()
  await page.keyboard.press('ArrowRight')
  assert.equal(await pageNumber.inputValue(),'4')
  await ui.getByRole('button',{name:'设置',exact:true}).click()
  await settings.getByText('资料.txt',{exact:true}).waitFor({timeout:5000})
  await category('演示文稿')
  assert.ok(await settings.getByLabel('全稿页脚').isDisabled())
  await page.keyboard.press('Escape')
  await settings.waitFor({state:'hidden'})
  assert.ok(await focused(ui.getByRole('button',{name:'设置',exact:true})),'关闭设置恢复焦点')
  await page.evaluate(()=>{
    const original=window.fetch,media=navigator.mediaDevices.getUserMedia
    const silence=new AudioContext()
    navigator.mediaDevices.getUserMedia=async()=>{
      await silence.resume()
      const destination=silence.createMediaStreamDestination()
      const signal=silence.createConstantSource()
      signal.offset.value=0
      signal.connect(destination)
      signal.start()
      return destination.stream
    }
    window.recordedBytes=0
    let finished=false,count=0
    window.fetch=async(url,options)=>{
      const route=String(url).split('/dsh-presentation-coach/workspace/')[1]?.split('?')[0]
      if(route==='speech-status')return Response.json({source:'stub'})
      if(route==='start')return Response.json({id:'isolated'})
      if(route==='finish')finished=true
      if(route==='audio')window.recordedBytes+=options.body.byteLength
      if(route==='audio'||route==='finish')return Response.json({})
      if(route==='events'){
        const events=window.testSpeech??[]
        window.testSpeech=[]
        return Response.json({stage:finished?'finished':'ready',events,cursor:count})
      }
      if(route==='question')return Response.json({question:'测试追问'+(++count),model:'stub'})
      if(route==='research')return Response.json({answer:'证据不足',checks:[],activity:[],selection:{provider:'stub',model:'stub'}})
      return original(url,options)
    }
    window.restoreSpeech=()=>{window.fetch=original;navigator.mediaDevices.getUserMedia=media;return silence.close()}
  })
  await ui.getByRole('button',{name:'开始录音'}).click()
  await ui.getByText('录音中',{exact:true}).waitFor()
  assert.ok(await focused(rehearsal))
  const speak=(text,begin)=>page.evaluate(({text,begin})=>{window.testSpeech=[{text,begin,end:begin+100,final:true}]},{text,begin})
  await speak('第一句原话',0)
  const currentQuestion=ui.locator('.workspace article>strong')
  await currentQuestion.waitFor()
  const quotePanel=ui.locator('#coach-quote')
  await quotePanel.focus()
  await speak('第二句原话',100)
  await ui.getByRole('button',{name:'下一条追问'}).waitFor()
  assert.equal(await currentQuestion.textContent(),'测试追问1')
  assert.ok(await focused(quotePanel))
  const previewBox=await rehearsal.boundingBox()
  await ui.getByRole('tab',{name:'过程',exact:true}).click()
  const tracePanel=ui.locator('#coach-trace')
  assert.equal(await tracePanel.locator('.trace-head').count(),2)
  await tracePanel.getByRole('button',{name:'查看当时规则'}).click()
  await tracePanel.getByRole('dialog',{name:'本次传入的规则'}).waitFor()
  await tracePanel.getByRole('button',{name:'关闭详情'}).click()
  assert.doesNotMatch(await tracePanel.innerText(),/片号 |当前定义|字幕定稿/)
  await tracePanel.focus()
  await tracePanel.press('End')
  assert.deepEqual(await rehearsal.boundingBox(),previewBox,'阅读过程记录不挤动课件')
  await ui.getByRole('tab',{name:'原话',exact:true}).click()
  await page.waitForFunction(()=>window.recordedBytes>=32000,null,{timeout:8000})
  await ui.getByRole('button',{name:'停止录音'}).click()
  const cite=ui.getByRole('button',{name:/引用改稿/}).first()
  await cite.waitFor()
  await page.evaluate(()=>window.restoreSpeech())
  await ui.getByRole('button',{name:'固定',exact:true}).click()
  await rehearsal.focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await pageNumber.inputValue(),'5')
  await ui.getByRole('button',{name:/回听 00:00/}).first().click()
  await ui.getByText('回听字幕',{exact:true}).waitFor()
  assert.equal(await pageNumber.inputValue(),'4','回听固定页的发言应定位原页')
  await rehearsal.focus()
  await page.keyboard.press('ArrowRight')
  await ui.getByLabel('原音回听').evaluate(audio=>audio.dispatchEvent(new Event('timeupdate')))
  assert.equal(await pageNumber.inputValue(),'5','手动翻页后停止跟随')
  await cite.click()
  await page.getByRole('button',{name:/第4页 · 试讲追问/}).waitFor()
  assert.ok(await focused(composer),'试讲引用聚焦输入框')
  await page.getByRole('button',{name:'移除引用 1'}).click()
  console.log('试讲 OK · 演讲模式、设置焦点、模拟录音与追问、回听字幕、引用改稿')
  assert.equal(await scope.inputValue(),'all')
  await scope.selectOption('page')
  assert.equal(await scope.inputValue(),'page')
  await online()
  await hint.click()
  await reconnect.click()
  await online()
  assert.equal(await scope.inputValue(),'page','重新关联不能扩大授权')
  await toolbar.getByRole('button',{name:'文件',exact:true}).click()
  if(process.env.COACH_TOOLBAR_PREVIEW)await ui.locator('.draft-file .draft-pop').screenshot({path:resolve('.build-tmp/menu-preview.png')})
  await ui.getByRole('button',{name:'新建项目',exact:true}).click()
  await ui.locator('.draft-picker select option:nth-child(2)').first().waitFor({state:'attached',timeout:5000})
  assert.equal(await scope.inputValue(),'all')
  await toolbar.getByRole('button',{name:'导出',exact:true}).click()
  await formats.getByText('批量导出 PPT',{exact:true}).click({timeout:5000})
  const multi=ui.getByRole('dialog',{name:'批量导出 PPT'})
  await multi.getByText('关闭',{exact:true}).click()
  await page.keyboard.press('Escape')
  console.log('dist 导出、缓存清理、试讲材料与多项目菜单 OK')
  await online()
  await page.getByRole('tab',{name:/PPT 制作/}).getByRole('button',{name:'关闭',exact:true}).click({timeout:3000})
  await page.locator('[data-native-studio]').waitFor({state:'detached',timeout:3000})
  await hint.waitFor({state:'hidden',timeout:3000})
  if(process.env.COACH_CHECK_START){
    await page.evaluate(()=>{
      for(const key of Object.keys(sessionStorage))if(key.startsWith('ppt-project:'))sessionStorage.removeItem(key)
    })
    await send('重新打开制作页',[['open']])
    const recent=ui.locator('.draft-recent')
    await recent.waitFor()
    assert.ok(await recent.locator('button').count()>=2)
    assert.ok(await recent.evaluate(node=>node.scrollWidth<=node.clientWidth))
    await ui.locator('.draft-welcome .draft-picker').screenshot({path:resolve('.build-tmp/start-recent.png')})
    await recent.getByText('批量测试',{exact:true}).first().click()
    await online()
    assert.equal(await ui.getByLabel('选择幻灯片',{exact:true}).locator('option').count(),20)
    console.log('启动页 OK · 空状态、导入菜单、最近项目及单击打开')
  }
  console.log('源稿目录 OK · 写回、外部定位、冲突保留及采用，原生选择器：',await page.evaluate(()=>window.nativePicker))
  await assertWelcomeHidden(app)
  console.log('DSH OK · 创建 20 页，批改 5–12 页，定位与 PPTX 内容已核对')
}finally{
  try{
    if(app){
      for(const window of app.windows())window.on('dialog',dialog=>dialog.accept().catch(()=>{}))
      const timeout=setTimeout(()=>void app.evaluate(({app})=>app.exit(0)).catch(()=>{}),8000)
      try{await app.close()}finally{clearTimeout(timeout)}
    }
  }finally{stub.close();stub.closeAllConnections()}
}
