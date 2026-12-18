import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,writeFile,readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import JSZip from 'jszip'
import {chromium} from 'playwright-core'
import {parseBackup,createPlanner,renderPptx,withFallbacks,transitions} from '../workspace-assets/studio.js'

// PpEntryEffect codes PowerPoint 365 reports for the ECMA-376 transitions we emit.
const officeEffects={fade:3849,dissolve:1537,cut:257,'push-u':3855,'push-d':3852,'push-l':3853,'push-r':3854,
  'wipe-u':2818,'wipe-d':2820,'wipe-l':2817,'wipe-r':2819,'cover-l':1281,'cover-r':1283,'cover-u':1282,'cover-d':1284,
  'split-in':3586,'split-out':3585,'zoom-in':3074,'zoom-out':3073,circle:3845,diamond:3846,plus:3851,wedge:3856,wheel:3860,
  'blinds-h':769,'blinds-v':770,'checker-h':1025,'checker-v':1026,newsflash:3850,random:513}
assert.deepEqual(Object.keys(officeEffects).sort(),Object.keys(transitions).sort(),'officeEffects 须与模型转场表同步')
const expectPage=page=>({effect:page.effect??null,code:officeEffects[page.effect]??0,animations:page.effect==='appear'?1:0})
const expectations={}

// Private examples stay outside the repository. Never overwrite the source or exports.
const root=resolve(process.argv.slice(2).find(v=>!v.startsWith('--'))??'../coach-examples')
const office=process.argv.includes('--office')
if(office&&process.platform!=='win32')throw Error('需要 Windows 与 PowerPoint')
await mkdir('.build-tmp',{recursive:true})
const output=await mkdtemp(resolve('.build-tmp','layout-'))
console.log('Layout reports',output)
const client=await build({stdin:{contents:"export * from './src/studio/layout';export * from './src/studio/quality';export * from './src/studio/pdf-export';export * from './src/studio/Preview';export {createElement} from 'react';export {renderToStaticMarkup} from 'react-dom/server.browser'",resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},format:'iife',globalName:'audit'})

const bundle=await build({entryPoints:['src/studio/templates.ts'],bundle:true,write:false,platform:'node',format:'esm'})
const {personalTemplate,usePreset,changeBrand}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const browser=await chromium.launch({channel:'chrome'})
try{
const page=await browser.newPage()
await page.route('**/*',route=>route.abort())
await page.addScriptTag({content:client.outputFiles[0].text})
const raster=src=>page.evaluate(async source=>{
  const img=new Image()
  img.src=source
  await img.decode()
  const canvas=document.createElement('canvas')
  canvas.width=img.naturalWidth
  canvas.height=img.naturalHeight
  canvas.getContext('2d').drawImage(img,0,0)
  return canvas.toDataURL()
},src)
const examples=[['paper',9,2],['lesson7',29,5]]
if(existsSync(resolve(root,'proposal-defense.studio.json')))examples.push(['proposal-defense',44,1])
for(const [name,count,tables] of examples){
  let deck=parseBackup(await readFile(resolve(root,name+'.studio.json'),'utf8'))
  assert.equal(deck.pages.length,count)
  if(name==='proposal-defense'){
    assert.equal(deck.pages.filter(p=>p.notes.trim()).length,37)
    assert.equal(deck.pages.filter(p=>p.course?.kind==='defense-section').length,5)
    assert.ok(!deck.pages.some(p=>p.course?.kind==='poster'))
    const local=personalTemplate(deck,'答辩')
    assert.equal(Object.keys(local.brandAssets).length,2)
    assert.equal(local.design.defense.presenter,undefined)
  }else assert.ok(deck.pages.every(p=>p.notes.trim()))
  if(name==='lesson7'){
    const t=personalTemplate(deck,'本机课程')
    const {logo,background,organization}=t.design.brand
    assert.ok(organization&&logo&&background)
    assert.equal(Object.keys(t.brandAssets).length,2)
    assert.equal(t.variant,'flow')
    const initial=createPlanner()(deck).sheets
    deck=parseBackup(JSON.stringify(usePreset(deck,t)))
    const restored=createPlanner()(deck).sheets
    const visual=s=>s.items.map(({id,origin,...appearance})=>appearance)
    for(const [i,s] of restored.entries())assert.deepEqual(visual(s),visual(initial[i]),'第 '+(i+1)+' 页图文或坐标发生变化')
    const other=deck.pages[0].course.images.find(i=>i.role==='figure').ref
    const changed=changeBrand(deck,{logo:other,organization:'示例学院'})
    const updated=createPlanner()(changed).sheets
    assert.ok(!changed.assets[logo]&&!changed.assets[background])
    assert.equal(updated.filter(s=>s.items.some(i=>i.data===changed.assets[other].data)).length,28)
    assert.ok(!JSON.stringify(updated[0]).includes(organization))
    console.log('lesson7 brand roundtrip OK, replaced logo on 28 pages')
  }
  const {sheets,errors}=createPlanner()(deck)
  assert.deepEqual(errors,[])
  const report=await page.evaluate(deck=>{
    const {sheets,errors}=audit.createPlanner()(deck)
    const summary=audit.styleReport(sheets.map((_,i)=>i+1),i=>sheets[i])
    const pages=sheets.map((s,i)=>({page:i+1,findings:s.findings,images:audit.imageReport(s.items),warnings:s.warnings}))
    const lines=sheets.map(s=>s.items.filter(i=>i.kind==='text').map(i=>i.value))
    return {summary,pages,errors,lines}
  },deck)
  if(office){
    const targets={paper:[4,5,7,8,9],lesson7:[8,13,17],'proposal-defense':[17,18,23,25,43]}[name]
    const pdf=await page.evaluate(async({deck,targets})=>{
      const sheets=targets.map(n=>audit.layout(deck,n-1))
      const pdf=new Uint8Array(await audit.renderImagePdf(sheets))
      let data=''
      for(let i=0;i<pdf.length;i+=8192)data+=String.fromCharCode(...pdf.subarray(i,i+8192))
      document.body.style.margin='0'
      document.body.innerHTML=targets.map((n,i)=>audit.renderToStaticMarkup(audit.createElement(audit.Preview,{deck,index:n-1,sheet:sheets[i]}))).join('')
      await document.fonts.ready
      return btoa(data)
    },{deck,targets})
    await writeFile(resolve(output,name+'-sample.pdf'),Buffer.from(pdf,'base64'))
    for(const [i,n] of targets.entries())await page.locator('svg.draft-canvas').nth(i).screenshot({path:resolve(output,name+'-preview-'+n+'.png')})
  }
  const {lines,...diagnostics}=report
  const differences=sheets.flatMap((s,i)=>JSON.stringify(lines[i])===JSON.stringify(s.items.filter(t=>t.kind==='text').map(t=>t.value))?[]:[i+1])
  console.log(name,'browser vs Node text differences',differences)
  await writeFile(resolve(output,name+'.json'),JSON.stringify({...diagnostics,differences},null,2))
  assert.deepEqual(report.errors,[])
  const bytes=await renderPptx(deck,await withFallbacks(sheets,raster))
  if(office){
    await writeFile(resolve(output,name+'.pptx'),new Uint8Array(bytes))
    expectations[name]=deck.pages.map(expectPage)
  }
  const zip=await JSZip.loadAsync(bytes)
  const slides=await Promise.all(Array.from({length:count},(_,i)=>zip.file('ppt/slides/slide'+(i+1)+'.xml').async('string')))
  assert.equal(slides.join('').match(/<a:tbl>/g)?.length,tables)
  for(const [index,slide] of slides.entries()){
    assert.equal(slide.match(/<p:pic>/g)?.length??0,sheets[index].items.filter(t=>t.kind==='image').length)
  }
  if(name==='proposal-defense'){
    const cover=sheets[0].items
    const label=cover.find(t=>t.value===deck.design.defense.type)
    assert.equal(label.align,'right')
    assert.equal(label.x+label.w,1280-52)
    assert.equal(label.size*.75,18)
    assert.equal(cover.find(t=>t.value===deck.pages[0].title).size*.75,40)
    for(const i of [6,8]){
      const sizes=sheets[i].items.filter(t=>t.kind==='text').map(t=>t.size*.75)
      for(const pt of [18,20,22])assert.ok(sizes.includes(pt))
    }
    assert.ok(slides.every(s=>s.includes('<a:t>')))
    assert.equal(slides[41].match(/<a:tr /g)?.length,9)
    assert.ok(sheets.every(s=>s.items.some(i=>i.asset===deck.design.brand.logo)))
  }
  if(name==='paper'){
    assert.match(slides[0],/Boechera stricta/)
    assert.match(slides[0],/汇报人/)
    for(const i of [3,4])assert.equal(slides[i].match(/prst="ellipse"/g)?.length,3)
    for(const i of [6,7]){
      const table=sheets[i].items.find(t=>t.kind==='table')
      assert.ok(table.cells.every(row=>row.every((cell,j)=>cell.align===table.cells[0][j].align)))
    }
    assert.ok(!slides[8].includes('仅凭'))
    assert.match(slides[8],/近期基因流受限/)
  }
  console.log(name,count,'slides,',tables,'editable tables,',sheets.flatMap(s=>s.warnings).length,'warnings')
}
}finally{await browser.close()}

if(office){
  // One slide per transition plus a click animation: PowerPoint must recognize each of them.
  const probe={name:'转场与动画探针',theme:'jade',footer:'page',pages:[...Object.keys(transitions),'appear'].map((effect,index)=>({
    id:'probe-'+index,layout:'points',title:effect,body:'第一点\n第二点\n**结论**',notes:'',source:'',seconds:60,effect}))}
  await writeFile(resolve(output,'transitions.pptx'),new Uint8Array(await renderPptx(probe)))
  expectations.transitions=probe.pages.map(expectPage)
  await writeFile(resolve(output,'expectations.json'),JSON.stringify(expectations))
  const {execFileSync}=await import('node:child_process')
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',resolve('scripts/check-powerpoint.ps1'),output],{stdio:'inherit',windowsHide:true})
}
