import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import JSZip from 'jszip'
import {DOMParser} from '@xmldom/xmldom'

const bundle=await build({stdin:{contents:`
  export {renderPptx} from './src/studio/export'
  import {Drawing} from './src/studio/Preview'
  import {renderToStaticMarkup} from 'react-dom/server'
  import {createElement} from 'react'
  export const preview=items=>renderToStaticMarkup(createElement('svg',null,createElement(Drawing,{items})))
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',packages:'external',write:false})
const api={exports:{}}
Function('module','require',bundle.outputFiles[0].text)(api,createRequire(import.meta.url))
const {renderPptx,preview}=api.exports
const items=[
  {kind:'image',id:'photo',x:0,y:0,w:640,h:360,crop:{x:.25,y:0,size:.5,sizeY:1},data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvNTAAAAABJRU5ErkJggg=='},
  {kind:'rect',id:'shade',x:0,y:0,w:640,h:360,color:'081D20',opacity:.8,gradient:{to:'224466',fromOpacity:.75,toOpacity:0}},
  {kind:'text',id:'title',value:'桥断了',x:20,y:80,w:250,h:100,color:'FFFFFF',size:60,font:'Songti SC',bold:true},
  {kind:'rect',id:'left',x:20,y:250,w:300,h:3,color:'EDAC50',arrow:'left'},
  {kind:'rect',id:'down',x:330,y:240,w:4,h:80,color:'008C6A',arrow:'right',vertical:true},
  {kind:'rect',id:'both',x:20,y:280,w:300,h:4,color:'123456',arrow:'both',opacity:.75},
]

test('预览保持遮罩、文字和箭头的图层顺序',()=>{
  const svg=preview(items)
  assert.match(svg,/<linearGradient[^>]+>.*stop-opacity="0.75".*stop-opacity="0"/)
  assert.match(svg,/data-coach-id="photo".*data-coach-id="shade".*fill-opacity="0.8".*桥断了.*data-coach-id="left"/)
  assert.match(svg,/<path data-coach-id="left"[^>]* 20 251.5 /)
  assert.match(svg,/<path data-coach-id="down"[^>]* 332 320 /)
})

test('PPTX 保留可编辑渐变、原生方向箭头、裁剪和字体',async()=>{
  const deck={name:'原生图形',pages:[{id:'example',title:'桥断了',notes:'保留',effect:'fade'}]}
  const zip=await JSZip.loadAsync(await renderPptx(deck,[{items,errors:[]}]))
  const xml=await zip.file('ppt/slides/slide1.xml').async('string')
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  const get=(el,name)=>el.getElementsByTagName(name).item(0)
  const shape=id=>Array.from(doc.getElementsByTagName('p:sp')).find(n=>get(n,'p:cNvPr').getAttribute('name')==='coach-'+id)
  assert.equal(doc.getElementsByTagName('p:pic').length,1)
  assert.equal(get(doc,'a:srcRect').getAttribute('l'),'25000')
  assert.equal(get(doc,'a:srcRect').getAttribute('r'),'25000')
  const gradient=get(shape('shade'),'a:gradFill')
  assert.deepEqual(Array.from(gradient.getElementsByTagName('a:alpha'),n=>n.getAttribute('val')),['60000','0'])
  assert.equal(get(shape('title'),'a:ea').getAttribute('typeface'),'Songti SC')
  assert.equal(get(shape('left'),'a:headEnd').getAttribute('type'),'triangle')
  assert.equal(get(shape('down'),'a:tailEnd').getAttribute('type'),'triangle')
  assert.equal(get(shape('down'),'a:ext').getAttribute('cx'),'0')
  for(const side of ['headEnd','tailEnd'])assert.equal(get(shape('both'),'a:'+side).getAttribute('type'),'triangle')
  assert.equal(get(get(shape('both'),'a:ln'),'a:alpha').getAttribute('val'),'75000')
  assert.ok(get(doc,'p:fade'))
})
