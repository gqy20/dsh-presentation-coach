import {renderPptx} from '../workspace-assets/studio.js'
import {build} from 'esbuild'
import sharp from 'sharp'
import JSZip from 'jszip'
import assert from 'node:assert/strict'
const bundle=await build({entryPoints:['src/studio/model.ts'],bundle:true,write:false,format:'esm',platform:'node'})
const {parseMarkdown}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const text=Array.from({length:100},(_,i)=>'## 研究结果 '+(i+1)+'\n<!-- layout: figure-pair -->\n![甲](assets/'+(2*i)+'.png)\n![乙](assets/'+(2*i+1)+'.png)\n- 实验结果\n> 讲稿').join('\n')
const deck=parseMarkdown('# 研究报告\n<!-- theme academic -->\n'+text)
deck.assets={}
let seed=1
for(let i=0;i<200;i++){
  const pixels=Buffer.alloc(128*128*3)
  for(let k=0;k<pixels.length;k++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    pixels[k]=seed>>>24
  }
  const png=await sharp(pixels,{raw:{width:128,height:128,channels:3}}).png().toBuffer()
  deck.assets['assets/'+i+'.png']={ratio:1,data:'data:image/png;base64,'+png.toString('base64')}
}
for(let i=0;i<3;i++){
  const start=performance.now()
  const bytes=await renderPptx(deck)
  const elapsed=performance.now()-start
  const zip=await JSZip.loadAsync(bytes,{checkCRC32:true})
  assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length,100)
  assert.equal(zip.file(/^ppt\/media\/.*\.png$/).length,200)
  console.log('100 页、200 张独立 PNG，导出耗时',Math.round(elapsed),'ms，文件字节',bytes.byteLength)
}
