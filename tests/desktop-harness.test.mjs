import test from 'node:test'
import assert from 'node:assert/strict'
import {skipWelcome,waitForMain} from '../scripts/desktop-harness.mjs'

test('已进入主窗口时无需等待欢迎窗口或中文模型选择器',async()=>{
  const main={
    url:()=> 'dsh-app://app/',
    locator:selector=>{
      assert.match(selector,/data-composer-input/)
      return {first:()=>({isVisible:async()=>true})}
    }
  }
  const app={windows:()=>[main]}
  assert.equal(await skipWelcome(app),false)
  assert.equal(await waitForMain(app),main)
})

test('新配置通过欢迎桥跳过，启动超时明确提示宿主版本',async()=>{
  let skipped=false
  const welcome={
    url:()=> 'file:///renderer/welcome.html',
    waitForFunction:async(_,arg,options)=>{
      assert.equal(arg,undefined)
      assert.equal(options.timeout,1200)
    },
    evaluate:async()=>{skipped=true}
  }
  const app={windows:()=>[welcome],evaluate:async()=> '0.3.0-rc.2'}
  assert.equal(await skipWelcome(app,1200),true)
  assert.ok(skipped)
  await assert.rejects(waitForMain(app,0),/0\.3\.0-rc\.2.*未就绪/)
})
