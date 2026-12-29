import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {CloudPanel} from './src/workspace/CloudPanel'
const root=createRoot(document.querySelector('.coach-storage'))
window.openSettings=project=>root.render(<CloudPanel root="/mock" project={project} projectName="项目演练" scope="audio" disabled={false}/>)
window.openSettings()`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'mock',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'mock'}))
  b.onResolve({filter:/^\.\.?\/(storage|archive|studio\/(managed|templates))$/},a=>a.importer.endsWith('CloudPanel.tsx')?{path:'cloud',namespace:'mock'}:undefined)
  b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:`
    export const IconSettingsOutlineRegular=()=>null,read=()=>null,save=()=>{},readPersonal=()=>[],parsePersonal=()=>[],storePersonal=()=>{},discoverProjects=()=>({}),syncRecords=()=>({})`}))
}}],jsx:'automatic',bundle:true,write:false,format:'iife'})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage(),errors=[],calls=[]
  p.setDefaultTimeout(3500)
  p.on('pageerror',e=>errors.push(e.message))
  const project='11111111-1111-4111-8111-111111111111',other='project/22222222-2222-4222-8222-222222222222'
  const state={connected:false,conflicts:[],size:123,upload:90,download:80,account:'test@example.org',folder:'PresentationCoach'}
  let reject=false
  await p.route('**/*',route=>{
    const request=route.request()
    if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div class="coach-settings-modal"><div class="coach-storage"></div></div></div>'})
    if(!request.url().endsWith('/workspace/cloud')){errors.push(request.url());return route.abort()}
    const {password,...data}=request.postDataJSON()
    calls.push(data)
    const {action,range,personal,auto,selective,compare,accept}=data
    if(action==='test')return route.fulfill({json:{tested:true}})
    if(action==='disconnect')state.connected=false
    if(action==='options'&&reject)return route.fulfill({status:500,json:{error:'无法保存同步设置'}})
    if(action==='options'||action==='connect')Object.assign(state,{connected:true,range,personal,auto,selective})
    if(compare&&!accept)return route.fulfill({json:{comparison:{token:'test',local:{name:'A',pages:[]},remote:{name:'B',pages:[]}}}})
    if(action==='sync'){
      if(reject){state.failure={stage:'file-write',code:'NETWORK',traceId:'sample-id'};return route.fulfill({status:500,json:{error:'网络不可用'}})}
      state.failure=undefined;state.conflicts=[];state.last=Date.now()
    }
    return route.fulfill({json:{...state,summary:{uploaded:data.project?2:99,downloaded:0,reused:1,durationMs:200}}})
  })
  await p.goto('http://localhost/')
  for(const file of ['client','preferences','cloud-ui','credentials'])await p.addStyleTag({content:readFileSync(`src/workspace/${file}.css`,'utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const button=name=>p.getByRole('button',{name,exact:true}),panel=p.locator('.coach-cloud')
  await p.getByLabel('坚果云邮箱').fill('test@example.org')
  await p.getByLabel('应用密码',{exact:true}).fill('mock')
  await button('测试连接').click()
  await p.getByText(/验证成功/).waitFor()
  await button('连接').click()
  await button('断开').waitFor()
  assert.equal(calls.find(c=>c.action==='connect').range,'project')
  assert.equal(calls.some(c=>c.action==='sync'),false)
  assert.equal(await button('立即同步').count(),0)
  assert.doesNotMatch(await panel.innerText(),/上传 99/)
  state.conflicts=['project/'+project,other,'preferences'];state.selective=true;state.available=[other]
  await p.evaluate(id=>window.openSettings(id),project)
  await button('对比项目 项目演练').click()
  assert.doesNotMatch(await panel.innerText(),/22222222|模板与规则|上传 99/)
  await button('另存本机副本并采用云端').click()
  await p.getByText(/已保留本机副本/).waitFor()
  reject=true
  await button('立即同步').click()
  await p.getByText(/上传文件失败/).waitFor()
  reject=false
  await button('重试').click()
  await button('立即同步').waitFor()
  await p.getByText(/上传 2/).waitFor()
  assert.ok(calls.filter(c=>c.action==='sync').every(c=>c.project===project&&!c.preferences))
  reject=true
  await button('全部项目及偏好').click()
  await p.getByText('无法保存同步设置').waitFor()
  await button('立即同步').waitFor()
  assert.equal(await button('当前项目').getAttribute('aria-pressed'),'true')
  reject=false
  await p.getByRole('switch',{name:'自动同步'}).press('Space')
  await button('全部项目').click()
  await button('下载云端项目 22222222').click()
  await button('全部项目及偏好').click()
  await p.getByText('目录内项目，另含个人模板和追问规则、复盘记录、录音').waitFor()
  assert.ok(calls.some(c=>c.pull===other&&!c.project&&!c.preferences))
  assert.ok(calls.some(c=>c.action==='options'&&c.range==='personal'&&c.personal&&c.auto))
  assert.equal(await panel.locator('details,summary').count(),0)
  for(const width of [600,320,280]){
    await p.setViewportSize({width,height:800})
    assert.equal(await panel.evaluate(el=>el.scrollWidth-el.clientWidth),0)
    if(process.env.COACH_SCREENSHOTS)await panel.screenshot({path:`.build-tmp/cloud-ui-${width}.png`})
  }
  await button('更换坚果云应用密码').click()
  await p.getByLabel('新应用密码',{exact:true}).fill('mock-replacement')
  await button('测试并保存').click()
  await p.getByText('应用密码已更新').waitFor()
  assert.equal(calls.at(-1).action,'replace-password')
  await button('断开').click()
  assert.ok(!calls.some(c=>c.action==='disconnect'))
  await button('确认断开').click()
  await p.getByText(/已断开，保留/).waitFor()
  assert.deepEqual(errors,[])
  console.log('坚果云范围、未打开项目、冲突核对、失败重试、按需下载、键盘与窄栏通过')
}finally{await browser.close()}
