import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import JSZip from 'jszip'
import {renderPptx} from '../workspace-assets/studio.js'

const {outputFiles}=await build({stdin:{resolveDir:process.cwd(),contents:['batch','agent','model','layout','brief'].map(k=>"export * from './src/studio/"+k+"'").join('\n')},platform:'node',format:'esm',bundle:true,write:false})
const {createDeck,briefCreation,prepareCreation,layout,checkDeck,creationReceipt,SlideBridge,markdown,parseMarkdown}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const draft={name:'两地温度',system:'editorial',seconds:120,source:'模拟数据',brief:[
  {kind:'cover',title:'城市绿化与热岛效应',body:'开阔广场与步道的地表温度',notes:'我们比较两地在同一日的温度。'},
  {kind:'gap',title:'差距何时最大？',body:'时刻|广场|步道\n08|29|28\n10|34|31\n12|41|35\n14|46|38\n16|42|36\n18|35|32',unit:'°C',notes:'在六次读数中，差距最大的是十四时。'},
  {kind:'change',from:2,title:'傍晚相差多少？',notes:'十八时两地相差三度。'},
  {kind:'paired',title:'地表温差能代表气温差吗？',body:'指标|广场|步道\n地表|46|38\n空气|34|33',unit:'°C',notes:'同一时刻气温只相差一度。'},
  {kind:'closing',title:'还需要测量什么？',body:'判断：这组数据不能证明因果关系。\n后续：在不同天气下重复测量。',notes:'还应测量辐射与风速。'}]}
const create=d=>createDeck(briefCreation(d))
const chart=(d,i)=>layout(d,i).items.find(n=>n.kind==='chart')

test('新建简报一次提交，自动选图、计算差值、分配时长并提供终态检查',async()=>{
  const d=create(draft)
  checkDeck(d)
  assert.equal(d.pages.reduce((s,p)=>s+p.seconds,0),120)
  for(const i of [0,1,2,3,4]){
    assert.deepEqual(layout(d,i).warnings,[])
    assert.deepEqual(layout(d,i).findings,[])
  }
  assert.deepEqual(layout(d,0).items.filter(n=>n.role==='title').map(n=>n.value),[draft.brief[0].title])
  const copy=structuredClone(draft)
  copy.brief[0].body='开阔广场与林荫步道的地表温差，能代表气温差吗？'
  assert.ok(layout(create(copy),0).items.filter(n=>n.role==='secondary').every(n=>n.value.length>3))
  assert.deepEqual([1,2,3].map(i=>chart(d,i).chartType),['difference','column','dumbbell'])
  assert.deepEqual(chart(d,2).series[0].values,[1,3,6,8,6,3])
  assert.deepEqual(d.pages[2].chart.interval,[4,6])
  assert.equal(chart(parseMarkdown(markdown(d)),1).chartType,'difference')
  const receipt=JSON.parse(creationReceipt(d,'saved'))
  assert.equal(receipt.next,'done')
  assert.equal(receipt.review.riskCount,0)
  assert.match(receipt.review.charts[1].summary,/8°C.*3°C.*-5°C/)
  const zip=await JSZip.loadAsync(await renderPptx(d))
  assert.equal(zip.file(/\.xlsx$/).length,3)
  assert.ok((await zip.file('ppt/slides/slide1.xml').async('string')).includes('custGeom'))
})

test('检出超时、证据越界和无效引用，不截断讲稿或伪造统计',()=>{
  const change=(k,patch)=>({...draft,brief:draft.brief.map((p,i)=>k===i?{...p,...patch}:p)})
  assert.throws(()=>create({...draft,seconds:10}),/预计.*目标/)
  assert.throws(()=>create(change(4,{notes:'树冠显著降低地表温度。'})),/因果/)
  assert.throws(()=>create(change(2,{from:4})),/gap/)
  assert.throws(()=>create(change(1,{body:'时间|一|二\nA|3|1\nB|2|未知'})),/数值/)
  assert.throws(()=>create({...draft,ref:'unknown'}),/不接受/)
  const copy=create(change(1,{body:'季度|甲|乙\n一|2|4\n二|3|3\n三|0|5'}))
  assert.deepEqual(chart(copy,2).series[0].values,[2,0,5])
  assert.equal(copy.pages[2].chart.interval,undefined)
})

test('兼容旧模型的左右栏标记和偏好字段，保留明确指定的基础图表',()=>{
  const source={name:'对比',design:{visual:{system:'editorial',purpose:'talk',density:'balanced',weight:'balanced'}},pages:[
    {layout:'compare',title:'材料',body:'左：范围\n· 甲\n右：时间\n· 乙'},
    {title:'差值',variant:'chart',body:draft.brief[1].body,chart:{type:'line',intent:'gap'}},
    {title:'两项差距',variant:'chart',body:'地点|指标一|指标二\n甲|40|20\n乙|34|19',chart:{type:'column',intent:'compare',highlight:'peak'}},
    {layout:'compare',title:'结论',body:'左：观察——样本差异\n右：后续——重复测量'}]}
  const d=createDeck(prepareCreation(source))
  checkDeck(d)
  assert.doesNotMatch(d.pages[0].body,/左：|右：/)
  assert.equal(d.pages[3].course.kind,'closing')
  assert.equal(chart(d,1).chartType,'difference')
  assert.deepEqual(chart(d,2).labels,['指标一','指标二'])
  assert.equal(chart(d,2).chartType,'dumbbell')
  assert.equal(chart(createDeck(prepareCreation(source,true)),1).chartType,'line')
  assert.equal(source.pages[1].chart.type,'line')
})

test('未关联的新建请求带简报接口，保存无需先读项目，普通问答不注入',async()=>{
  const bridge=new SlideBridge(),hooks={},agent={id:'demo'}
  bridge.install({on:(name,fn)=>hooks[name]=fn,tools:{register(){},guard(){}}})
  const send=async text=>{
    const message={id:crypto.randomUUID(),source:{kind:'user'},content:[{type:'text',text}]}
    hooks['agent/inbox/inserted']({agent,message})
    return hooks['agent/pre-step']({agent,messages:[message]},async()=>({kind:'enter',messages:[message]}))
  }
  assert.equal((await send('帮我理解数据')).messages.length,1)
  const {messages}=await send('新建一份 PPT 数据简报')
  assert.equal(messages.length,2)
  assert.match(messages[1].content[0].text,/brief/)
  const run=()=>bridge.tool.execute({action:'create',payload:JSON.stringify(draft)},{agent,signal:AbortSignal.timeout(5000)})
  const response=run(),work=bridge.commands.take(agent.id)
  assert.equal(work.kind,'create')
  assert.equal(work.deck.pages.length,5)
  bridge.commands.reply(agent.id,work.id,'',creationReceipt(work.deck,'saved'))
  assert.equal(JSON.parse(await response).review.charts.length,3)
  await assert.rejects(run(),/重复/)
})
