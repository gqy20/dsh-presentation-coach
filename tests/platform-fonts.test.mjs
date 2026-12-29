import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import JSZip from 'jszip'

for(const [platform,local,other] of [['MacIntel','PingFang SC','Microsoft YaHei'],['Win32','Microsoft YaHei','PingFang SC']]){
  test(platform+' 默认中文字体贯穿排版与导出，显式字体随源稿保留',async()=>{
    const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:`
      export {renderPptx} from './src/studio/export'
      export {fontFamily,typography} from './src/studio/geometry'
      export {blank,markdown,parseMarkdown} from './src/studio/model'
      export {layout} from './src/studio/layout'
    `},define:{'navigator.platform':JSON.stringify(platform)},platform:'node',format:'esm',bundle:true,write:false})
    const {renderPptx,fontFamily,typography,blank,markdown,parseMarkdown,layout}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
    assert.equal(typography.font,local)
    assert.ok(fontFamily().startsWith(`"${local}"`))
    assert.ok(fontFamily(other).startsWith(`"${other}","${local}"`))
    const deck={name:'字体检查',theme:'academic',pages:[{...blank('标题','points'),body:'中文正文'}]}
    const body=d=>layout(d,0).items.find(t=>t.value==='中文正文')?.font
    assert.equal(body(deck),local)
    const zip=await JSZip.loadAsync(await renderPptx(deck))
    const theme=await zip.file('ppt/theme/theme1.xml').async('string')
    assert.deepEqual([...theme.matchAll(/script="Hans" typeface="([^"]+)"/g)].map(m=>m[1]),[local,local])
    const slide=await zip.file('ppt/slides/slide1.xml').async('string')
    assert.ok(slide.includes(`<a:ea typeface="${local}"`))
    assert.ok(!slide.includes(other))
    assert.equal(parseMarkdown(markdown(deck)).defaultFont,undefined)
    const pinned=parseMarkdown(markdown({...deck,defaultFont:other}))
    assert.equal(body(pinned),other)
    const fixed=await JSZip.loadAsync(await renderPptx(pinned))
    assert.ok((await fixed.file('ppt/slides/slide1.xml').async('string')).includes(`<a:ea typeface="${other}"`))
    pinned.pages[0].font=local
    assert.equal(body(parseMarkdown(markdown(pinned))),local)
  })
}
