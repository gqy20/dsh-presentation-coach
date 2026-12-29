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
  assert.deepEqual(calls,['Georgia','Times New Roman',process.platform==='darwin'?'PingFang SC':'Microsoft YaHei','Arial'])
  assert.equal(report.fonts[0].alternative,'Times New Roman')
  assert.deepEqual(report.fonts[0].pages,[1,2])
  assert.equal(report.risks,1)
  assert.equal(localFont('Arial'),'unknown')
})

test('缺失字体按字形类别推荐本机可用候选，候选只检测一次且不改原稿',()=>{
  const names=['宋体','SimSun','Microsoft YaHei','微软雅黑','Songti SC','PingFang SC','未确认']
  const items=names.map(font=>({kind:'text',font,value:'中文 A'}))
  const calls=[]
  const {fonts,risks}=preflight({pages:[{}]},[{...sheet,items}],'both',name=>{
    calls.push(name)
    return ['Songti SC','PingFang SC'].includes(name)?'available':name==='未确认'?'unknown':'missing'
  })
  assert.deepEqual(fonts.map(f=>f.alternative),['Songti SC','Songti SC','PingFang SC','PingFang SC',undefined,undefined,undefined])
  assert.equal(new Set(calls).size,calls.length)
  assert.equal(risks,5)
  assert.deepEqual(items.map(i=>i.font),names)
  const missing=preflight({pages:[{}]},[{...sheet,items}],'pptx',()=> 'missing')
  assert.ok(missing.fonts.every(f=>!f.alternative))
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

test('授权页预检使用原页码，跳过未授权间隔的退出转场推断',()=>{
  const deck={pages:[{animations:[{effect:'fadeOut'}]},{},{effect:'fade'}]}
  const report=preflight(deck,[sheet,{...sheet,errors:['溢出']}],'pptx',localFont,[1,3])
  assert.equal(report.issues[0].page,3)
  assert.deepEqual(report.cuts,[])
  assert.ok(report.issues.every(issue=>issue.page!==2))
})

test('检查重复正文和默认标题占位符，仅在本次检查范围内比较',()=>{
  const p={title:'点击添加标题',body:'相同内容'}
  const report=preflight({pages:[p,p,p]},[sheet,sheet],'both',localFont,[1,3])
  assert.equal(report.issues.filter(i=>i.level==='warning').length,2)
  assert.match(report.issues.at(-1).fix,/第 1 页/)
  assert.equal(report.issues.at(-1).page,3)
})
