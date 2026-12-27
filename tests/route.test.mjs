import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import JSZip from 'jszip'
import {DOMParser} from '@xmldom/xmldom'

const bundle=await build({stdin:{contents:`
  export * from './src/studio/route'
  export {renderPptx} from './src/studio/export'
  import {Drawing} from './src/studio/Preview'
  import {renderToStaticMarkup} from 'react-dom/server'
  import {createElement} from 'react'
  export const preview=items=>renderToStaticMarkup(createElement('svg',null,createElement(Drawing,{items})))
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',packages:'external',write:false})
const api={exports:{}}
Function('module','require',bundle.outputFiles[0].text)(api,createRequire(import.meta.url))
const {routeRect,routePath,routePaint,validateRoute,renderPptx,preview}=api.exports
const items=[
  routeRect('feedback',[[450,300],[450,500],[80,500],[80,300]],'FF946B',{curve:'round',head:'both',width:4,dash:true}),
  routeRect('curve',[[100,200],[100,80],[250,80],[250,200]],'93E8CE',{curve:'cubic',head:'end'}),
  routeRect('life',[[1280,15],[1280,690]],'BCBCBC',{width:1.5,dash:true}),
  routeRect('reverse',[[300,300],[110,110]],'666666',{head:'start'})
]

test('路径验证、绝对坐标变换、直角圆滑与端点边界',()=>{
  for(const {route} of items)validateRoute(route)
  for(const extra of [{curve:'cubic',points:[[1,1],[2,2]]},{points:[[1,0],[1,0]]},{points:[[1,0],[NaN,3]]},{width:0},{width:Infinity},{head:'middle'},{url:'x'}])
    assert.throws(()=>validateRoute({...items[1].route,...extra}),/连线/)
  const path=routePath(items[0])
  assert.deepEqual(path[1],{x:450,y:486})
  assert.equal(path.filter(p=>p.controls).length,2)
  assert.equal(items[2].w,1);assert.equal(items[2].x,1279)
  assert.deepEqual(routePath(items[2])[0],{x:1280,y:15})
  assert.deepEqual(routePath({...items[1],x:120,w:300})[1],{x:420,y:200,controls:[120,80,420,80]})
})

test('SVG 保留虚线、箭头、路径与独立图层',()=>{
  const svg=preview(items)
  assert.match(svg,/data-coach-id="feedback".*stroke-dasharray="16 12"/)
  assert.match(svg,/C100 80 250 80/)
  assert.deepEqual(items.map(n=>routePaint(n).tips.split('Z').length-1),[2,1,0,1])
  assert.doesNotMatch(svg,/NaN|Infinity/)
})

test('导出为四个原生开放路径，保留矢量控制点、线宽和箭头方向',async()=>{
  const deck={name:'连线',pages:[{id:'example',title:'路径',notes:''}]}
  const zip=await JSZip.loadAsync(await renderPptx(deck,[{items,errors:[]}]))
  const xml=await zip.file('ppt/slides/slide1.xml').async('string')
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  const all=(el,name)=>Array.from(el.getElementsByTagName(name)),first=(el,name)=>all(el,name)[0]
  const shapes=all(doc,'p:sp')
  assert.equal(shapes.length,4);assert.equal(all(doc,'p:pic').length,0)
  assert.deepEqual(shapes.map(el=>first(el,'a:path').getAttribute('fill')),Array(4).fill('none'))
  assert.deepEqual(shapes.map(el=>all(el,'a:cubicBezTo').length),[2,1,0,0])
  assert.deepEqual(shapes.map(el=>first(el,'a:prstDash').getAttribute('val')),['dash','solid','dash','solid'])
  assert.deepEqual(shapes.map(el=>first(el,'a:headEnd').getAttribute('type')),['triangle','none','none','triangle'])
  assert.deepEqual(shapes.map(el=>first(el,'a:tailEnd').getAttribute('type')),['triangle','triangle','none','none'])
  assert.equal(first(shapes[0],'a:ln').getAttribute('w'),String(4*9525))
  assert.equal(first(shapes[0],'a:pt').getAttribute('x'),String(370*9525))
  assert.equal(first(shapes[1],'a:pt').getAttribute('y'),String(120*9525))
  assert.equal(first(shapes[2],'a:path').getAttribute('w'),'9525')
})
