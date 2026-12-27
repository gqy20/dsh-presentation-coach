import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({stdin:{contents:['design','model','templates','batch','design-help'].map(name=>
  `export * from './src/studio/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {designOf,createDeck,parseMarkdown,markdown,personalTemplate,usePreset,templateById,visualRules,designTopics,studioHelp,applyBatch}=
  await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))

test('设计帮助与模板建议同源，用户项目独立于内置案例',()=>{
  const index=JSON.parse(studioHelp('-h'))
  for(const kind of ['cover','comparison','sequence','chart','points']){
    const topics=designTopics(kind)
    assert.ok(topics.length<=4&&topics.every(k=>index.topics.includes(k)))
    assert.equal(studioHelp(topics.join(',')),topics.map(studioHelp).join('\n'))
  }
  assert.ok(index.groups.design.includes('style.cinematic'))
  assert.ok(!index.groups.design.includes('examples'))
  const payload=JSON.parse(studioHelp('design.system').match(/示例 (\{.*\})。/)[1])
  assert.equal(designOf(payload.design).visual.composition.grid,12)
})

test('整稿授权写入项目规范，切换模板和 Markdown 往返保留，个人模板只继承通用偏好',()=>{
  const deck=createDeck({template:'course',pages:[{title:'开场',body:'正文'}]})
  const reusable={preferences:'留白',style:'cinematic',palette:{accent:'a899ee'},typography:{display:'Songti SC'}}
  const visual={...reusable,audience:'本稿受众',roles:{cover:'左侧暗部'},references:{cover:'cover'}}
  const input={design:{visual}}
  assert.throws(()=>applyBatch(deck,input,{scope:'page',numbers:[1]}),/整份项目/)
  const next=applyBatch(deck,input,{scope:'all',numbers:[1]}).deck
  const restored=parseMarkdown(markdown(usePreset(next,templateById('general'))))
  assert.deepEqual(restored.design.visual,visual)
  const rules=visualRules(restored.design,'paper-header')
  assert.equal(rules.applicable.rule,visual.roles.cover)
  assert.equal(rules.applicable.reference,'cover')
  assert.equal(rules.designPreferences,templateById('general').rules)
  assert.deepEqual(personalTemplate(restored,'演示').design.visual,reusable)
  assert.equal(deck.design.visual,undefined)
})

test('设计规范拒绝任意路径、非法颜色、越界值和未知字段',()=>{
  for(const visual of [null,[],{palette:{text:'#FFF'}},{roles:{unknown:'x'}},{references:{cover:'../abc'}},
    {composition:{grid:0}},{composition:{margin:1.5}},{preferences:'x'.repeat(361)},{typography:{body:'a;display:none'}},
    {palette:JSON.parse('{"__proto__":"123456"}')},{scope:'all'}])assert.throws(()=>designOf({visual}),/design.visual/)
})
