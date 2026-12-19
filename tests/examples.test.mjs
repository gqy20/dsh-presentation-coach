import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {parseBackup,renderPptx} from '../workspace-assets/studio.js'
import JSZip from 'jszip'

const result=await build({entryPoints:['src/workspace/demos.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {demos}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))

test('首页两套示例能从原稿独立恢复，导出保留分步图表和组合动画',async()=>{
  const decks=demos()
  assert.deepEqual(decks.map(d=>d.pages.length),[10,8])
  for(const [i,source] of decks.entries()){
    const deck=parseBackup(JSON.stringify(source))
    const zip=await JSZip.loadAsync(await renderPptx(deck))
    const xml=await zip.file('ppt/slides/slide2.xml').async('string')
    if(i===0){
      assert.match(xml,/bldStep="series"/)
      assert.match(await zip.file('ppt/slides/slide4.xml').async('string'),/bldStep="category"/)
    }else{
      for(const phase of ['entr','emph','exit'])assert.ok(xml.includes('presetClass="'+phase+'"'))
    }
  }
})
