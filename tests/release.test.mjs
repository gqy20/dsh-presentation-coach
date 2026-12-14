import test from 'node:test'
import assert from 'node:assert/strict'
import {channel} from '../scripts/release-channel.mjs'
test('正式版与候选版使用独立发布通道',()=>{
  for(const [suffix,expected] of [['','latest'],['-preview.9','preview'],['-beta.1','beta'],['-rc.2','next']]){
    const v='0.3.0'+suffix
    assert.equal(channel(v,'v'+v),expected)
  }
  for(const v of ['1.2.3-test.1','1.2.3-preview','1.2.3-rc.01','1.2.3.4'])
    assert.throws(()=>channel(v,'v'+v))
  assert.throws(()=>channel('1.2.3','v1.2.4'))
})
