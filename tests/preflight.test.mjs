import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const bundle=await build({entryPoints:['src/studio/preflight.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {preflight,localFont}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const sheet={warnings:[],errors:[],items:[],findings:[]}

test('按实际文字、单元格与图表字体汇总页码，每种字体只检测一次',()=>{
  const calls=[]
  const run={text:'A',font:'Georgia'}
  const first={...sheet,items:[{kind:'text',font:'unused',value:'A',runs:[run]},{kind:'chart'}]}
  const second={...sheet,items:[{kind:'table',font:'Arial',cells:[[{lines:['A','B'],runs:[[run]]}]]}]}
  const report=preflight({pages:[{},{}]},[first,second],'pptx',name=>{
    calls.push(name)
    return name==='Georgia'?'missing':'available'
  })
  assert.deepEqual(calls,['Georgia','Microsoft YaHei','Arial'])
  assert.deepEqual(report.fonts[0].pages,[1,2])
  assert.equal(report.risks,1)
  assert.equal(localFont('Arial'),'unknown')
})

test('保留第 20 条以后的问题，合并重复提醒，按格式提示动态内容',()=>{
  const pages=Array.from({length:25},()=>({animations:[{}]}))
  const sheets=pages.map(()=>({...sheet,warnings:['裁切','裁切']}))
  sheets[24].errors=['越界']
  const pdf=preflight({pages},sheets,'pdf')
  assert.deepEqual(pdf.issues[0],{page:25,level:'error',fix:'越界'})
  assert.equal(pdf.risks,51)
  const ppt=preflight({pages},sheets,'pptx')
  assert.equal(ppt.risks,26)
  assert.ok(ppt.issues.every(row=>!row.fix.includes('PDF')))
})
