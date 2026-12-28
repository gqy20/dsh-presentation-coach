import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {SpeechSettings} from './src/workspace/speech-settings'
const root=createRoot(document.querySelector('.coach-settings-modal'))
let key=0
window.openKey=()=>root.render(<SpeechSettings key={++key} locked={false}/>)
window.openKey()`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'mock',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'mock'}))
  b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const IconSettingsOutlineRegular=()=>null'}))
}}],jsx:'automatic',bundle:true,write:false})
const browser=await chromium.launch({channel:'chrome',headless:true}).catch(()=>chromium.launch({channel:'msedge',headless:true}))
try{
  const p=await browser.newPage(),errors=[]
  p.setDefaultTimeout(3500);p.on('pageerror',e=>errors.push(e.message))
  let source='plugin',reads=0,verified=0,forgot=0
  await p.route('**/*',r=>{
    const req=r.request()
    if(req.isNavigationRequest())return r.fulfill({contentType:'text/html',body:'<main data-presentation-coach><div class="coach-settings-modal" style="font:14px sans-serif;padding:12px"></div></main>'})
    const op=req.url().split('/').at(-1)
    if(op==='saved-credential'){reads++;return r.fulfill({json:{value:'mock-only'}})}
    if(op==='speech-forget'){forgot++;source='none'}
    if(op==='speech-verify'){
      verified++
      if(req.postDataJSON().key==='invalid')return r.fulfill({status:400,json:{error:'测试失败'}})
      source='plugin'
    }
    return r.fulfill({json:{source}})
  })
  await p.goto('http://localhost/')
  await p.clock.install()
  await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>window.copied=v}}))
  for(const file of ['client','preferences','credentials'])await p.addStyleTag({path:`src/workspace/${file}.css`})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const button=name=>p.getByRole('button',{name,exact:true}),form=p.locator('.coach-speech'),input=p.getByLabel('千问 API Key',{exact:true})
  await button('测试连接').waitFor()
  for(const width of [600,320,280]){
    await p.setViewportSize({width,height:320})
    assert.ok(await form.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.querySelector('.coach-key-line').offsetHeight<40))
    if(process.env.COACH_SCREENSHOTS)await p.screenshot({path:`.build-tmp/credential-${width}.png`,clip:{x:0,y:0,width,height:118}})
  }
  assert.equal(reads,0);assert.equal(await form.locator('input').count(),0)
  await button('测试连接').click();await p.getByText('连接正常').waitFor();assert.equal(reads,0)
  await button('复制语音密钥').click();await button('已复制').waitFor()
  assert.equal(await p.evaluate(()=>window.copied),'mock-only');assert.equal(await form.locator('input').count(),0)
  await button('显示语音密钥').click();await button('隐藏语音密钥').waitFor()
  await p.clock.fastForward(30100);await button('显示语音密钥').waitFor()
  await button('显示语音密钥').click();await button('隐藏语音密钥').waitFor()
  await p.evaluate(()=>window.dispatchEvent(new Event('blur')));await button('显示语音密钥').waitFor()
  await button('更换语音密钥').click();await input.fill('invalid');await input.press('Enter')
  await p.getByText('测试失败').waitFor();await input.press('Escape');await button('测试连接').waitFor()
  await button('更换语音密钥').click();assert.equal(await input.inputValue(),'')
  await input.fill('mock-replacement');await button('测试并保存').click();await p.getByText('已保存',{exact:true}).waitFor()
  await button('移除语音密钥').click();await button('取消').click();assert.equal(forgot,0)
  await button('移除语音密钥').click();await button('确认移除').click();await input.waitFor()
  assert.ok(await button('测试并保存').isDisabled());assert.equal(forgot,1);assert.equal(verified,3)
  source='system';await p.evaluate(()=>window.openKey());await p.getByText('系统密钥').waitFor()
  assert.equal(await button('移除语音密钥').count(),0);assert.deepEqual(errors,[])
  console.log('两行密钥布局、按需读取、复制、失焦与定时隐藏、更换失败、取消和移除确认通过')
}finally{await browser.close()}
