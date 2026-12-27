import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const src=['design','consistency-spec','canvas','batch','diagram-edit','model','consistency'].map(m=>`export * from './src/studio/${m}'`).join('\n')
const result=await build({stdin:{contents:src,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {consistencySpec,designOf,canvasOf,createDeck,applyBatch,reviseDiagram,parseBackup,standardize}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const diagram={kind:'steps',nodes:[{id:'a',label:'检查'},{id:'b',label:'调整'}],title:'标题',subtitle:'副标题',summary:'一句话结论'}
const canvas={mode:'free',diagram}
const get=(c,id)=>c.items.find(item=>item.id===id)

test('规范优先级与字段校验，错误指出字段名',()=>{
  const design=designOf({visual:{composition:{margin:88},typography:{body:'苹方',display:'宋体'}},consistency:{margin:76,summaryFont:'楷体'}})
  const s=consistencySpec(design)
  assert.equal(s.margin,76);assert.equal(s.summaryFont,'楷体');assert.equal(s.titleFont,'宋体')
  for(const [key,value] of Object.entries({unknown:'x',margin:-1,summaryAlign:'middle',ruleColor:'#FFF',summaryFont:'\n',summaryY:600,summaryHeight:18,subtitleY:84})){
    assert.throws(()=>designOf({consistency:{[key]:value}}),new RegExp('consistency\\.'+key))
  }
})
test('新图解采用项目排版，整稿保存重开与改字后不漂移',()=>{
  const c=canvasOf(canvas),rule=get(c,'rule'),summary=get(c,'summary')
  assert.deepEqual([rule.x,rule.y,rule.w,rule.h,rule.color],[64,626,1152,2,'4A5F5E'])
  assert.deepEqual([summary.x,summary.y,summary.w,summary.h,summary.size,summary.align],[64,651,1152,36,28,'center'])
  assert.equal(get(canvasOf({mode:'free',diagram:{...diagram,theme:'light'}}),'rule').color,'B8C3C1')
  const design={consistency:{margin:80,summaryAlign:'right',ruleY:612,summaryY:642,titleFont:'宋体',summaryFont:'楷体'}}
  const deck=createDeck({design,pages:[{title:'标题',canvas}]})
  const saved=parseBackup(JSON.stringify(deck))
  assert.deepEqual(saved.design.consistency,design.consistency)
  const p=saved.pages[0],changed=reviseDiagram(p,{...p.canvas.diagram,title:'新标题'})
  const revised=applyBatch(saved,{updates:[{number:1,canvas}]},{scope:'all',numbers:[1]}).deck
  for(const x of [p.canvas,changed.canvas,revised.pages[0].canvas]){
    assert.equal(get(x,'rule').x,80);assert.equal(get(x,'rule').y,612)
    assert.equal(get(x,'summary').align,'right');assert.equal(get(x,'summary').font,'楷体')
    assert.equal(get(x,'title').font,'宋体')
  }
})
test('旧版已展开的图解保持原位，改字、重开不触发格式升级',()=>{
  const old=canvasOf({...canvas,items:[]})
  const changed=reviseDiagram({canvas:old},{...old.diagram,title:'新标题'})
  for(const x of [old,canvasOf(JSON.parse(JSON.stringify(old))),changed.canvas]){
    assert.equal(x.diagram.consistency,undefined)
    assert.equal(get(x,'rule').x,66);assert.equal(get(x,'summary').align,'left')
    assert.equal(get(x,'summary').y,651.64)
  }
})
test('新图解与跨页标准一致，项目字体、版心与深浅配色可重读',()=>{
  for(const background of ['0C2022','888888','F7F6FE']){
    const design={visual:{composition:{margin:76},typography:{display:'思源宋体 SC',body:'Arial-Bold_1.0'},palette:{background}}}
    const pages=['steps','feedback','sequence','flow','architecture'].map(kind=>({title:'标题',canvas:{mode:'free',diagram:{...diagram,kind,
      ...(!['steps','feedback'].includes(kind)&&{edges:[{from:'a',to:'b',label:'继续'}]})}}}))
    const saved=parseBackup(JSON.stringify(createDeck({design,pages})))
    assert.equal(get(saved.pages[0].canvas,'summary').font,'Arial-Bold_1.0')
    assert.equal(get(saved.pages[0].canvas,'rule').x,76)
    assert.deepEqual(standardize(saved).issues,[])
  }
})
