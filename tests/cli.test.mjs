import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import JSZip from 'jszip'
import {build} from 'esbuild'

async function fixture(context){
  const root=await mkdtemp(join(tmpdir(),'coach-cli-'))
  context.after(()=>rm(root,{recursive:true,force:true}))
  return root
}
function run(root,status,...args){
  const result=spawnSync(process.execPath,[resolve('scripts/ppt-coach.mjs'),...args,'--json'],{cwd:root,encoding:'utf8'})
  assert.equal(result.status,status,result.stderr+result.stdout)
  return JSON.parse(result.stdout)
}

test('编译入口独立于工作区、React 与 Worker',async()=>{
  const {metafile}=await build({entryPoints:['src/studio/compiler.ts'],metafile:true,bundle:true,platform:'browser',write:false})
  assert.deepEqual(Object.keys(metafile.inputs).filter(path=>/workspace\/|react\/|\.tsx$|studio\/worker\.ts/.test(path)),[])
})

test('CLI 只读检查、导出多页与共享 SVG，不覆盖已有文件',async context=>{
  const root=await fixture(context)
  await mkdir(join(root,'lesson'))
  await mkdir(join(root,'assets'))
  await writeFile(join(root,'lesson','slides.md'),'# 报告\n## 观察\n- 指标\n## 结果\n![趋势](../assets/chart.svg)\n对照组')
  await writeFile(join(root,'assets','chart.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="10"/></svg>')
  assert.match(run(root,1,'check','lesson').errors[0],/路径/)
  const args=['lesson','--root','.']
  assert.equal(run(root,0,'check',...args).pages,2)
  assert.deepEqual((await readdir(root)).sort(),['assets','lesson'])
  const {output}=run(root,0,'build',...args)
  const zip=await JSZip.loadAsync(await readFile(output))
  assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length,2)
  assert.ok(zip.file(/^ppt\/media\/.*\.png$/).length)
  assert.ok(zip.file(/^ppt\/media\/.*\.svg$/).length)
  assert.match(run(root,1,'build',...args).errors[0],/EEXIST/)
})

test('CLI 缺图、非法 SVG 与空正文阻止生成',async context=>{
  const root=await fixture(context)
  await mkdir(join(root,'assets'))
  await writeFile(join(root,'slides.md'),'## 结果\n![图](assets/chart.svg)\n说明')
  assert.match(run(root,1,'build','.').errors[0],/chart\.svg/)
  await writeFile(join(root,'assets','chart.svg'),'<svg><script/></svg>')
  assert.match(run(root,1,'build','.').errors[0],/脚本/)
  await writeFile(join(root,'slides.md'),'## 结果\n')
  assert.match(run(root,1,'build','.').errors[0],/第 1 页/)
  assert.ok(!(await readdir(root)).includes('dist'))
})
