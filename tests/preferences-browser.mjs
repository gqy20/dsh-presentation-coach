import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {CoachSettings} from './src/workspace/settings'
import {useDesignPreferences} from './src/workspace/design-preferences-client'
import {normalizeDesignPreferences} from './src/workspace/design-preferences'
import {blank} from './src/studio/model'
function App(){
  window.personal=useDesignPreferences()
  window.normalizePrefs=normalizeDesignPreferences
  const [definition,onDefinition]=useState('deck')
  const [readOnly,onReadOnly]=useState(true)
  const [autoApply,onApply]=useState(true)
  const [feedback,onFeedback]=useState(false)
  const [draft,setDraft]=useState({name:'项目设置测试',pages:[blank('测试')],theme:'jade',design:{template:location.search.slice(1)}})
  window.state={readOnly,autoApply,feedback,draft}
  return <CoachSettings open sessionId="demo" definition={definition} onDefinition={onDefinition} project={{project:'12345678-1234-4234-8234-123456789abc',draft,edit:diff=>setDraft({...draft,...diff}),readOnly,onReadOnly}}
    agent={{autoApply,onApply,feedback,onFeedback}} rules=""/>
}
createRoot(document.querySelector('main')).render(<App/>)
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'ui',setup(b){
  b.onResolve({filter:/^\.\/CloudPanel$/},()=>({path:'panel',namespace:'cloud'}))
  b.onLoad({filter:/.*/,namespace:'cloud'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`
    export const stages={scan:'检查本机文件'}
    export function CloudPanel(props){window.cloudProps=props;return <div>坚果云 · {props.projectName}</div>}
  `}))
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({loader:'tsx',resolveDir:process.cwd(),contents:`
    export const Button=({icon,children,...props})=><button {...props}>{icon}{children}</button>,Modal=({className,children})=><div role="dialog" className={className}>{children}</div>
    export const IconPlayOutlineRegular=()=>null, IconFolderOpenOutlineRegular=()=>null, IconEditOutlineRegular=()=>null, IconChecklistOutlineRegular=()=>null, IconCodeOutlineRegular=()=>null, IconMicrophoneOutlineRegular=()=>null, IconSettingsOutlineRegular=()=>null, IconClockOutlineRegular=()=>null
  `}))
}}],define:{coachBuild:'"test"',coachHookSource:'"hooks"',coachEvidenceSource:'"evidence"',coachProjectText:'"project"'},jsx:'automatic',bundle:true,write:false})
const browser=await chromium.launch({channel:'chrome'})
try{
  const p=await browser.newPage({viewport:{width:760,height:470}})
  p.setDefaultTimeout(3500)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  const root='/demo/projects'
  await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{
    if(window.denyCopy)throw Error('denied')
    window.copied=text
  }}}))
  const mock={diagnostics:{level:'info',platform:'darwin',arch:'arm64',node:'22',metrics:[
    {operation:'save',success:true,durationMs:35,at:'2025-01-01T11:58:00Z'},
    {operation:'batch.update',success:true,durationMs:121000,at:'2025-01-01T11:57:40Z'}],events:[
    {category:'sync',stage:'scan',level:'info',traceId:'abc12345-1234-1234-1234-123456789abc',at:'2025-01-01T12:00:00Z'},
    {category:'route',level:'error',requestId:'def12345-1234-1234-1234-123456789abc',durationMs:1200,at:'2025-01-01T12:00:01Z'},
    {category:'sync',stage:'scan',level:'info',traceId:'abc12346-1234-1234-1234-123456789abc',success:true,durationMs:454,uploaded:1,downloaded:3,reused:8,at:'2025-01-01T11:59:04Z'},
    {category:'sync',stage:'scan',level:'warn',traceId:'abc12347-1234-1234-1234-123456789abc',success:false,durationMs:95433,code:'RATE_LIMIT',at:'2025-01-01T11:55:24Z'},
    {category:'feedback',level:'info',action:'recorded',durationMs:9,at:'2025-01-01T11:54:12Z'}]},
    'call-analysis':{usage:{available:true,input:231204,output:14205,cacheRead:12092,toolCalls:41},history:[],analysis:{ppt:0,slowGeneration:[],slowExecution:[],failures:[],tools:[],repeatedPreviews:[]}},
    'speech-status':{source:'none'},'project-disk':{path:root,output:root+'/'+'longpath'.repeat(12)},archive:{enabled:true,audio:false}}
  await p.route('**/*',r=>r.request().isNavigationRequest()?r.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"><main style="height:100vh"></main>'}):r.fulfill({json:mock[new URL(r.request().url()).pathname.split('/').at(-1)]??{}}))
  const open=async template=>{
    await p.goto('http://localhost/?'+template)
    for(const path of ['client','preferences','usage','compact-actions','credentials'])await p.addStyleTag({path:`src/workspace/${path}.css`})
    await p.addScriptTag({content:bundle.outputFiles[0].text})
    await p.getByLabel('切换模板').waitFor()
  }
  const category=name=>p.getByRole('group',{name:'文稿设置分类'}).getByRole('button',{name,exact:true})
  const font=p.getByLabel('科研西文字体')
  const narrow=async()=>assert.ok(await p.locator('.coach-settings-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth))
  const spacing=async id=>{
    const sizes=await p.locator('.coach-settings-scroll').evaluate(root=>{
      const metrics={}
      for(const sel of ['.coach-setting-row','select','.coach-rule-tabs button','.coach-ai-mode label','.draft-preference:not(.coach-output)','.coach-output','.coach-file-row','.coach-key-line','.storage-head','small','p','textarea']){
        const nodes=[...root.querySelectorAll(sel)].filter(n=>n.getClientRects().length)
        if(nodes.length)metrics[sel]=[...new Set(nodes.map(n=>`${n.offsetHeight}/${getComputedStyle(n).lineHeight}`))]
      }
      return metrics
    })
    if(process.env.COACH_METRICS)console.log(id,JSON.stringify(sizes))
    // The loaded output row includes a 28px copy action instead of a plain hint.
    if(id==='storage')assert.deepEqual(sizes['.coach-output'],['66/22px'],'storage output with copy action')
    for(const [selector,expected] of Object.entries({'.coach-setting-row':'40/22px','.coach-file-row':'40/22px',
      '.coach-rule-tabs button':'34/20px','.coach-ai-mode label':'58/22px','.draft-preference:not(.coach-output)':'58/22px',
      '.coach-key-line':'34/22px','.storage-head':'34/22px'})){
      if(sizes[selector])assert.deepEqual(sizes[selector],[expected],id+' '+selector)
    }
    for(const [selector,pattern] of [['select',/^32\//],['small',/\/18px$/],['textarea',/\/20px$/]]){
      for(const value of sizes[selector]??[])assert.match(value,pattern,id+' '+selector)
    }
  }
  const shot=async name=>{if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:'.build-tmp/prefs-'+name+'.png'})}
  const copy=async(name,value)=>{
    const button=p.getByRole('button',{name:'复制'+name,exact:true})
    await button.click()
    await button.locator('[role=status]').filter({hasText:'已复制'}).waitFor({state:'attached'})
    assert.equal(await p.evaluate(()=>window.copied),value)
  }
  for(const template of ['literature','progress','defense','course','general']){
    await open(template)
    assert.equal(await p.locator('details,summary').count(),0)
    assert.equal(await font.isVisible(),false)
    assert.ok(await p.getByLabel('项目设计规则').isVisible())
    await category('排版').click()
    await font.waitFor()
    await category('表格').click()
    await p.getByLabel('表格样式').waitFor()
    assert.equal(await font.isVisible(),false)
    await category('常规').click()
  }
  await shot('general')
  assert.equal(await category('封面').count(),0)
  const before=await p.evaluate(()=>window.state)
  await category('偏好').click()
  await spacing('personal')
  const notes=p.getByLabel('补充偏好')
  const savePrefs=p.getByRole('button',{name:'保存偏好'})
  await p.getByLabel('主要用途').selectOption('talk')
  await p.getByLabel('视觉强度').selectOption('light')
  await p.getByLabel('信息密度').selectOption('balanced')
  await notes.fill('  大图优先，少用分隔线  ')
  assert.equal(await p.evaluate(()=>window.personal),undefined)
  await savePrefs.click()
  await p.getByRole('button',{name:'已保存',exact:true}).waitFor()
  assert.equal(await savePrefs.count(),0)
  const expected={purpose:'talk',weight:'light',density:'balanced',notes:'大图优先，少用分隔线'}
  assert.deepEqual(await p.evaluate(()=>window.personal),expected)
  assert.deepEqual(await p.evaluate(()=>window.state),before)
  assert.ok(await p.evaluate(()=>[null,{},[],{weight:'loud'},{weight:'light',autoApply:true},{purpose:'__proto__'},{notes:'a'.repeat(361)},{notes:'x'+String.fromCharCode(0)}].every(v=>normalizePrefs(v)===undefined)))
  await shot('personal-760')
  await open('course')
  assert.equal(await font.isVisible(),false)
  await p.setViewportSize({width:320,height:600})
  await category('偏好').click()
  assert.equal(await notes.inputValue(),expected.notes)
  assert.deepEqual(await p.evaluate(()=>window.personal),expected)
  await narrow();await shot('personal-320')
  assert.ok(await savePrefs.evaluate(el=>el.getBoundingClientRect().bottom<=el.closest('[role=region]').getBoundingClientRect().bottom))
  await notes.fill('编辑后的偏好')
  await p.evaluate(()=>{window.orig=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('denied')}})
  await savePrefs.click()
  await p.getByText('未保存，请检查本机存储或输入内容').waitFor()
  assert.deepEqual(await p.evaluate(()=>window.personal),expected)
  await p.evaluate(()=>Storage.prototype.setItem=window.orig)
  await savePrefs.click()
  assert.equal(await p.evaluate(()=>personal.notes),'编辑后的偏好')
  const clearPrefs=p.getByRole('button',{name:'清空',exact:true})
  await clearPrefs.click()
  await p.getByRole('button',{name:'取消',exact:true}).click()
  assert.equal(await notes.inputValue(),'编辑后的偏好')
  await clearPrefs.click();await savePrefs.click()
  await p.getByRole('button',{name:'已清空',exact:true}).waitFor()
  assert.equal(await p.evaluate(()=>window.personal),undefined)
  await open('course');await category('偏好').click()
  assert.equal(await notes.inputValue(),'')
  assert.equal(await p.getByLabel('主要用途').inputValue(),'')
  await category('常规').click()
  await p.setViewportSize({width:340,height:600})
  await p.getByLabel('个人模板名称').fill('临时名称')
  await category('封面').click()
  await p.getByLabel('封面机构').waitFor()
  await shot('cover')
  await narrow()
  await category('常规').click()
  assert.equal(await p.getByLabel('个人模板名称').inputValue(),'临时名称')
  await narrow()
  const page=id=>p.getByLabel('设置页面').selectOption(id)
  await page('agent')
  await shot('agent')
  const radio=name=>p.getByRole('radio',{name})
  assert.ok(await radio('仅查看').isChecked())
  await radio('先确认').check()
  assert.deepEqual(await p.evaluate(()=>[state.readOnly,state.autoApply]),[false,false])
  await radio('直接保存').check()
  assert.deepEqual(await p.evaluate(()=>[state.readOnly,state.autoApply]),[false,true])
  await radio('仅查看').check()
  await p.getByRole('switch',{name:'允许反馈'}).check()
  assert.deepEqual(await p.evaluate(()=>[state.readOnly,state.autoApply,state.feedback]),[true,true,true])
  await narrow()
  await page('session')
  assert.equal(await p.locator('details,summary').count(),0)
  await p.getByRole('button',{name:'事件钩子'}).click()
  assert.equal(await p.getByRole('button',{name:'事件钩子'}).getAttribute('aria-pressed'),'true')
  const hooks=p.getByRole('table',{name:'事件钩子'})
  assert.equal(await hooks.getByRole('rowheader').count(),4)
  for(const width of [760,541,320]){
    await p.setViewportSize({width,height:600})
    await narrow()
    const rows=await hooks.locator('tr').evaluateAll(rows=>rows.map(row=>[row.cells[1].offsetLeft,row.offsetHeight]))
    assert.equal(new Set(rows.map(([left])=>left)).size,1)
    assert.ok(rows.slice(1).every(([,height])=>height===40))
    if(process.env.COACH_SCREENSHOTS)await p.getByRole('dialog').screenshot({path:`.build-tmp/hooks-${width}.png`})
  }
  const source=p.getByRole('button',{name:'查看源码'})
  await source.press('Enter')
  const detail=p.getByRole('dialog',{name:/事件钩子/})
  await detail.waitFor()
  await p.keyboard.press('Escape')
  await detail.waitFor({state:'hidden'})
  assert.ok(await source.evaluate(el=>el===document.activeElement))
  await shot('rules')
  await narrow()
  for(const width of [320,541,760]){
    await p.setViewportSize({width,height:680})
    for(const [id,label] of Object.entries({deck:'演示文稿',agent:'智能体',materials:'试讲材料',speech:'语音识别',session:'试讲规则',storage:'存储与同步',diagnostics:'日志与诊断',about:'关于'})){
      if(width===320)await page(id)
      else await p.getByRole('navigation',{name:'设置导航'}).getByText(label).click()
      await p.getByRole('region',{name:label}).waitFor()
      if(id==='session'||id==='deck'){
        const tabs=p.getByRole('group',{name:id==='deck'?'文稿设置分类':'规则分类'}).getByRole('button')
        for(const tab of await tabs.all()){
          await tab.click()
          await p.mouse.move(0,0)
          await narrow()
          const name=await tab.textContent()
          if(name==='深入研读')assert.equal(await p.locator('.coach-rule-group ul').count(),2)
          if(name==='排版')assert.ok(await p.locator('.coach-setting-row input[type=range]').evaluateAll(inputs=>inputs.every(input=>input.parentElement.offsetHeight===40)))
          if(name==='事件钩子'||name==='引文核对')assert.ok(await p.locator('.coach-rule-footer > button').evaluate(button=>Math.abs(button.getBoundingClientRect().right-button.parentElement.getBoundingClientRect().right)<1))
          if(process.env.COACH_SCREENSHOTS)await p.getByRole('dialog').screenshot({path:`.build-tmp/settings-${await tab.textContent()}-${width}.png`})
        }
        await tabs.first().click()
      }
      assert.equal(await p.getByRole('heading',{name:label,exact:true}).count(),0)
      assert.equal(await p.locator('.coach-settings-modal > button[aria-label="关闭"]').count(),0)
      const project=p.locator('.coach-settings-project')
      assert.equal(await project.count(),id==='deck'?1:0)
      if(id==='deck'){
        assert.equal(await project.locator('strong').innerText(),'项目设置测试')
        const box=await project.boundingBox()
        assert.equal(box.x+box.width,width)
      }
      if(id==='storage'){
        await p.getByText(mock['project-disk'].output).waitFor()
        await p.getByText(/不含录音/).first().waitFor()
      }
      if(id==='diagnostics')await p.getByText('本会话暂无 PPT 调用').waitFor()
      if(id==='about')await p.getByText(/macOS/).waitFor()
      if(width===760){
        await spacing(id)
        const region=await p.getByRole('region',{name:label}).boundingBox()
        const modal=await p.getByRole('dialog').boundingBox()
        assert.equal(region.y-modal.y,id==='deck'?50:0)
        const first={deck:'.coach-settings-project',agent:'.coach-ai-mode legend',materials:'.coach-file-row',
          speech:'.coach-key-line',session:'.coach-common-rules',storage:'.storage-head',diagnostics:'.coach-rule-tabs',about:'.coach-setting-row'}
        const row=await p.locator(first[id]).first().boundingBox()
        assert.ok(Math.abs(row.y+row.height/2-modal.y-25)<=1,id+' 首行居中')
      }
      if(process.env.COACH_SCREENSHOTS)await p.getByRole('dialog').screenshot({path:`.build-tmp/aligned-${id}-${width}.png`})
      if(id==='storage'){
        const path=p.getByLabel('本机项目目录')
        await copy('项目目录',root)
        await copy('导出目录',mock['project-disk'].output)
        assert.ok(await p.getByRole('switch',{name:/历史版本/}).isChecked())
        await path.fill('/demo/other')
        assert.equal(await p.getByRole('button',{name:'复制项目目录'}).count(),0)
        assert.deepEqual(await p.evaluate(()=>[cloudProps.project,cloudProps.projectName,cloudProps.disabled]),['12345678-1234-4234-8234-123456789abc','项目设置测试',true])
        assert.ok(await p.getByLabel('扫描目录').isDisabled())
        await p.getByRole('button',{name:'取消',exact:true}).click()
        assert.equal(await path.inputValue(),root)
        assert.ok(await p.getByLabel('扫描目录').isEnabled())
      }
      if(id==='diagnostics'){
        assert.equal(await p.getByRole('option',{name:'耗时排行'}).count(),0)
        const tabs=p.getByRole('group',{name:'诊断类型'}).locator('button')
        assert.equal(await tabs.evaluateAll(nodes=>new Set(nodes.map(n=>n.offsetTop)).size),1)
        for(const title of ['AI 调用','性能记录','反馈记录']){
          await p.getByRole('button',{name:title,exact:true}).click();await narrow();await shot('diagnostics-'+title+'-'+width)
        }
        await p.getByRole('button',{name:'运行日志'}).click()
        await copy('请求 ID def12345',mock.diagnostics.events[1].requestId)
        for(const selector of ['.coach-log-op','.coach-log-duration','.coach-log-content [data-status]','.coach-log-content .coach-copy-action']){
          const columns=await p.locator(selector).evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().x)))
          assert.ok(columns.length>1&&new Set(columns).size===1,`${selector} ${columns}`)
        }
        await shot('diagnostics-host-'+width)
        await narrow()
        await p.getByRole('button',{name:'云端同步'}).click()
        await p.getByText(/abc12345/).waitFor()
        await copy('同步 ID abc12345',mock.diagnostics.events[0].traceId)
        await p.getByLabel('同步 ID',{exact:true}).fill('xyz')
        await p.getByText('没有匹配的同步 ID').waitFor()
        await p.getByLabel('同步 ID',{exact:true}).fill('ABC')
        assert.equal(await p.locator('.coach-log-content li').count(),3)
        await p.getByRole('button',{name:'复制诊断'}).click()
        await p.getByRole('button',{name:'已复制'}).waitFor()
        assert.equal(JSON.parse(await p.evaluate(()=>window.copied)).events.length,3)
        await p.getByRole('button',{name:'刷新'}).click()
        await p.mouse.move(0,0)
      }
      if(id==='speech'){
        await p.getByText('获取密钥').waitFor()
        assert.equal(await p.locator('.coach-secret-field').evaluate(el=>getComputedStyle(el).display),'flex')
        assert.equal(await p.locator('.coach-key-line').evaluate(el=>getComputedStyle(el).display),'flex')
      }
      if(id==='about'){
        await p.evaluate(()=>window.denyCopy=true)
        await p.getByRole('button',{name:'复制构建版本'}).click()
        await p.getByText('复制失败',{exact:true}).waitFor()
        await narrow()
        await p.evaluate(()=>window.denyCopy=false)
        await copy('构建版本',await p.locator('.coach-copy-value small').first().textContent())
        await copy('插件版本',(await p.locator('.coach-copy-value strong').textContent()).slice(1))
        const prompt=p.locator('.coach-copy-value small').last()
        await copy('提示词版本',(await prompt.textContent()).split(' · ')[0]+' · '+await prompt.getAttribute('title'))
        await p.locator('.coach-copy-action[data-result="已复制"]').first().waitFor({state:'detached'})
        await p.mouse.move(0,0)
      }
      await shot(id+'-'+width)
      assert.equal(await p.locator('details,summary').count(),0)
      await narrow()
    }
  }
  assert.deepEqual(errors,[])
  console.log('八页设置宽窄布局、文稿分类、个人模板与设计偏好、AI 权限、目录更改取消、项目参数、日志筛选、路径和完整 ID 复制及失败提示通过')
}finally{await browser.close()}
