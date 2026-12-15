import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import JSZip from 'jszip'
import {parseSource,prepareMath,createPlanner} from '../workspace-assets/studio.js'
import {renderFormula} from '../workspace-assets/math.js'

const draft=body=>parseSource('# 项目\n## 示例\n'+body)
test('代码和金额不调用引擎，同一公式只算一次',async()=>{
  assert.equal(renderFormula('E=mc^2',false).svg.match(/<svg /g).length,1)
  const plain=draft('金额 $20\n\x60$x$\x60\n\x60\x60\x60\n$x$\n\x60\x60\x60')
  assert.equal((await prepareMath(plain,renderFormula)).formulas,0)
  const deck=draft('$x_1$ 和 $x_1$')
  const plan=createPlanner()
  assert.match(plan(deck).errors.join(),/尚未渲染/)
  assert.deepEqual(await prepareMath(deck,renderFormula),{formulas:2,hits:1,misses:1,failed:0})
  assert.deepEqual(plan(deck).errors,[])
  assert.equal((await prepareMath(draft('$x_1$'),renderFormula)).hits,1)
})

test('跨页重排更新引用，多行对齐与化学式可绘制',async()=>{
  const deck=draft('见 \\eqref{eq:b}\n## A\n$$a\\label{eq:a}$$\n## B\n$$\n\\begin{aligned}a&=b\\\\c&=d\\end{aligned}\\label{eq:b}\n$$\n$$\\ce{A <=> B}\\tag{R}$$')
  assert.doesNotMatch(renderFormula('\\ce{A <=> B}',true).svg,/data-latex|<=>/)
  const plan=createPlanner()
  for(const number of [2,1]){
    const next={...deck,pages:number===2?deck.pages:[deck.pages[0],deck.pages[2],deck.pages[1]]}
    await prepareMath(next,renderFormula)
    const {sheets,errors}=plan(next)
    assert.deepEqual(errors,[])
    assert.ok(sheets[0].items.some(item=>item.value?.includes('('+number+')')))
    assert.ok(sheets[number].items.some(item=>item.value==='(R)'))
  }
})

test('无效公式、重复标签、缺少引用和超宽公式拦截导出',async()=>{
  for(const [body,reason] of [['$$x',/结尾/],['$x',/结尾/],['$\\badcmd$',/公式 1/],['\\ref{eq:missing}',/找不到/],['$$x\\label{a}$$\n$$y\\label{a}$$',/重复/],['$$'+'x'.repeat(80)+'$$',/过宽/]]){
    const deck=draft(body)
    await prepareMath(deck,renderFormula)
    assert.match(createPlanner()(deck).errors.join(),reason)
  }
})

test('CLI 生成带矢量公式和透明 PNG 兼容图的 PPTX',async context=>{
  const dir=await mkdtemp(join(tmpdir(),'coach-formula-'))
  context.after(()=>rm(dir,{recursive:true,force:true}))
  const input=join(dir,'slides.md'),output=join(dir,'demo.pptx')
  await writeFile(input,'# 项目\n## 示例\n行内 $x$ 与 $x$\n$$\\frac{1}{2}$$')
  const result=JSON.parse(execFileSync(process.execPath,['scripts/ppt-coach.mjs','build',input,'-o',output,'--json'],{encoding:'utf8'}))
  assert.equal(result.math.hits,1)
  const zip=await JSZip.loadAsync(await readFile(output))
  assert.equal(zip.file(/^ppt\/media\/math\d+\.svg$/).length,2)
  const xml=await zip.file('ppt/slides/slide1.xml').async('string')
  assert.equal(xml.match(/<asvg:svgBlip/g).length,3)
  const rels=await zip.file('ppt/slides/_rels/slide1.xml.rels').async('string')
  for(const [,file] of rels.matchAll(/Target="\.\.\/media\/([^"]+)"/g))assert.ok(zip.file('ppt/media/'+file),file)
  const png=await zip.file('ppt/media/image-1-1.png').async('nodebuffer')
  assert.equal(png.toString('ascii',1,4),'PNG')
  assert.equal(png[25],6)
})
