import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const bundle=await build({entryPoints:['src/studio/preflight.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {preflight,localFont,impressCopy}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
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
  const pages=Array.from({length:25},()=>({animations:[{effect:'fade'}]}))
  const sheets=pages.map(()=>({...sheet,warnings:['裁切','裁切']}))
  sheets[24].errors=['越界']
  const pdf=preflight({pages},sheets,'pdf')
  assert.deepEqual(pdf.issues[0],{page:25,level:'error',fix:'越界'})
  assert.equal(pdf.risks,51)
  const ppt=preflight({pages},sheets,'pptx')
  assert.equal(ppt.risks,26)
  assert.ok(ppt.issues.every(row=>!row.fix.includes('PDF')))
})

test('Impress 仅替换退出动画后的可见页动态转场，保留原稿与对象动画',()=>{
  const exit={animations:[{target:'rect-red',effect:'fadeOut'}]}
  const deck={pages:[exit,{hidden:true,effect:'fade'},{...exit,effect:'push-l'},{effect:'fade'}, {effect:'wipe-r'},exit,{effect:'cut'},exit,{effect:'appear'}]}
  const sheets=deck.pages.map(()=>sheet)
  const {cuts}=preflight(deck,sheets,'pptx')
  assert.deepEqual(cuts,[3,4])
  assert.deepEqual(preflight(deck,sheets,'pdf').cuts,[])
  const copy=impressCopy(deck,cuts)
  assert.equal(deck.pages[2].effect,'push-l')
  assert.equal(copy.pages[2].animations,exit.animations)
  assert.deepEqual(copy.pages.map(p=>p.effect),[undefined,'fade','cut','cut','wipe-r',undefined,'cut',undefined,'appear'])
  assert.deepEqual(preflight(copy,sheets,'pptx').cuts,[])
})
