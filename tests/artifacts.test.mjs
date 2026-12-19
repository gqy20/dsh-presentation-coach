import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,utimes,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {artifacts} from '../scripts/artifacts.mjs'
import {spawnSync} from 'node:child_process'

test('自动清理仅选中过期成功目录，保留最近两次、失败、手工和保护目录',async t=>{
  const base=await mkdtemp(join(tmpdir(),'artifacts-'))
  t.after(()=>rm(base,{recursive:true,force:true}))
  for(const id of ['000001','000002','000003','000004','000005','manual-notes']){
    const path=join(base,'.build-tmp','desktop-'+id)
    await mkdir(path,{recursive:true})
    if(id!=='000004')await writeFile(join(path,'.passed'),'')
    if(id==='000005')await writeFile(join(path,'.keep'),'')
    await utimes(path,1,Number(id)||1)
  }
  assert.deepEqual((await artifacts(base,'desktop',86400000,true)).map(r=>r.name),['desktop-000001'])
  await assert.rejects(artifacts(base,'../',0))
})

test('从工作区执行会话统计时，缺少参数必须报错',()=>{
  const result=spawnSync(process.execPath,['scripts/session-usage.mjs'],{encoding:'utf8'})
  assert.equal(result.status,1)
  assert.match(result.stderr,/无法分析/)
})
