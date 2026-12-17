import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({entryPoints:['src/workspace/directory-picker.ts'],bundle:true,format:'esm',write:false})
const {registerPicker,pickDirectory}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))

test('目录选择优先用桌面桥接，取消不触发第二次选择，卸载后可手填',async()=>{
  let dispose,calls=0
  registerPicker({effect:setup=>{dispose=setup()},uiWorkspace:{pickDirectory:async()=>{calls++;return 'D:/中文 路径'}}})
  try{
    globalThis.__DSH_DIRECTORY_PICKER__={pick:async()=>null}
    assert.equal(await pickDirectory(),null)
    assert.equal(calls,0)
  }finally{delete globalThis.__DSH_DIRECTORY_PICKER__}
  assert.equal(await pickDirectory(),'D:/中文 路径')
  dispose()
  await assert.rejects(pickDirectory(),/手动输入/)
})
