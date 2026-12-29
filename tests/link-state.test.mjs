import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({entryPoints:['src/studio/link-state.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {restoreLink,storeLink,restoreAuto,storeAuto,rememberProject,rememberedProject,linkedProject}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
function storage(){
  const m=new Map()
  return {getItem:key=>m.get(key)??null,setItem:(key,value)=>m.set(key,value),removeItem:key=>m.delete(key),m}
}
const token='c81ef5be-b2bd-440c-9127-9f7dfbfa9f45'
const ids=['slide-a','slide-b','slide-c']
const grant={scope:'selected',ids:['slide-b'],readOnly:true}
const link={token,grant,pageId:'slide-b'}

test('重挂载优先恢复关联项目，缺失修改偏好不得提升为直接保存，存储拒绝时仍可打开编辑器',()=>{
  const s=storage()
  rememberProject('a','old',s)
  storeLink('a','project',link,s)
  assert.equal(rememberedProject('a',s),'project')
  assert.equal(rememberedProject('b',s),undefined)
  assert.equal(restoreAuto('a',s),undefined)
  storeLink('a','project',{grant},s)
  assert.equal(linkedProject('a',s),undefined)
  assert.equal(rememberedProject('a',s),'old')
  s.getItem=s.setItem=()=>{throw Error('denied')}
  rememberProject('a','project',s)
  assert.equal(rememberedProject('a',s),undefined)
  assert.equal(restoreAuto('a',s),undefined)
})

test('只恢复当前标签页、同一会话的活动项目与已授权页 ID，主动断开不恢复',()=>{
  const s=storage()
  const get=(session='a',project='project')=>restoreLink(session,project,ids,s)
  assert.equal(get().token,undefined)
  storeLink('a','project',link,s)
  assert.deepEqual(get(),link)
  assert.equal(get('b').token,undefined)
  assert.equal(get('a','other').token,undefined)
  assert.equal(restoreLink('a','project',ids,storage()).token,undefined)
  storeLink('a','other',{grant:{scope:'all'}},s)
  assert.equal(get().token,undefined)
  assert.deepEqual(get().grant,grant)
  storeLink('a','project',link,s)
  storeLink('a','project',{grant},s)
  assert.equal(get().token,undefined)
})
test('重新排序保留选页，缺页或异常记录不得扩大范围',()=>{
  const s=storage()
  storeLink('a','p',link,s)
  assert.deepEqual(restoreLink('a','p',[...ids].reverse(),s),link)
  assert.equal(restoreLink('a','p',['slide-c'],s).token,undefined)
  storeLink('a','p',{...link,grant:{scope:'page'}},s)
  assert.equal(restoreLink('a','p',['slide-c'],s).token,undefined)
  assert.equal(restoreLink('a','p',ids,s).pageId,'slide-b')
  s.setItem([...s.m.keys()].find(k=>k.startsWith('ppt-scope:')),'invalid')
  assert.equal(restoreLink('a','p',ids,s).token,undefined)
})
test('确认偏好仅用于本会话，配额不足时默认不恢复',()=>{
  const s=storage()
  storeAuto('a',token,s)
  storeAuto('b',undefined,s)
  assert.equal(restoreAuto('a',s),token)
  assert.equal(restoreAuto('b',s),undefined)
  storeLink('a','project',link,s)
  s.setItem=()=>{throw Error('quota')}
  assert.equal(storeLink('a','project',{grant},s),false)
  assert.equal(restoreLink('a','project',ids,s).token,undefined)
})
