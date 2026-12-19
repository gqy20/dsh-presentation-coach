import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

async function load(name) {
  const { outputFiles } = await build({ entryPoints:['src/workspace/'+name+'.ts'], bundle:true, write:false, platform:'node', format:'esm' })
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
}
const { evaluate } = await load('evidence')
const sources = [{id:'R33',text:'这是模型选择标准。以下内容未作推断。'}, {id:'P21',text:'观察到混合祖源信号'}]
const valid = {text:'报告中观察到混合祖源信号',evidence:[{id:'P21',quote:'观察到混合祖源信号'}]}
const invalid = {text:'已排除所有替代解释',evidence:[{id:'R50',quote:'排除所有替代解释'}]}
const approved = async claims => claims.map(({index})=>({index,relation:'supports',reason:'原句明确报告了观察结果'}))

test('一条真引文不会放行未定位的 R50，也不接受模型自由拼接的正文', async () => {
  const data = await evaluate(sources,{claims:[valid,invalid],answer:invalid.text},approved)
  assert.equal(data.accepted.length,1)
  assert.ok(!data.answer.includes(invalid.text))
  assert.match(data.answer,/【P21】/)
  assert.equal(data.checks[1].status,'unmatched')
  assert.equal(data.evidence.length,1)
})
test('同一论断的每条引文都要命中，旧协议的整段回答不得放行',async()=>{
  for (const input of [{answer:'任意结论',evidence:valid.evidence},{claims:[{...valid,evidence:[...valid.evidence,...invalid.evidence]}]}]) {
    const result=await evaluate(sources,input,approved)
    assert.equal(result.accepted.length,0)
  }
})
test('只放行充分支持的论断，歧义、缺失和核查失败均保留待复核',async()=>{
  for(const decision of ['partial','unrelated','contradicts','uncertain','unknown']) {
    const data=await evaluate(sources,{claims:[valid]},async()=>[{index:0,relation:decision,reason:'需补证'}])
    assert.equal(data.accepted.length,0)
    assert.equal(data.evidence.length,0)
  }
  const d={index:0,relation:'supports',reason:'命中'}
  for(const resp of [[d,d],[],[{}],null]) {
    assert.equal((await evaluate(sources,{claims:[valid]},async()=>resp)).checks[0].status,'uncertain')
  }
  const data=await evaluate(sources,{claims:[valid]},async()=>{throw Error('offline')})
  assert.equal(data.accepted.length,0)
  assert.match(data.checks[0].reason,/人工/)
})
test('来源重复、引文过短和正文伪造编号不能绕过校验',async()=>{
  await assert.rejects(evaluate([...sources,sources[0]],{claims:[valid]},approved),/重复/)
  for(const claim of [{...valid,text:'引用【R50】'},{...valid,text:'引用[P99]'},{...valid,evidence:[{id:'R33',quote:'这是模型'}]},null]){
    assert.equal((await evaluate(sources,{claims:[claim]},approved)).accepted.length,0)
  }
})
test('返回原文实际字符、页码、偏移与上下文',async()=>{
  const src={id:'R33',page:4,text:'方法：Delta BIC < -10，后续为说明'}
  const data=await evaluate([src],{claims:[{text:'判别阈值',evidence:[{id:'R33',quote:'deltaBIC<-10'}]}]},approved)
  const [match]=data.evidence
  assert.equal(match.page,4)
  assert.equal(match.quote,'Delta BIC < -10')
  assert.equal(src.text.slice(match.start,match.end),match.quote)
})
const {linkReplies,liveContext,questionStatus,onCaption,onQuestion}=await load('hooks')
test('定稿和追问分别触发，后续页与后来字幕不泄漏给排队中的分析',()=>{
  let triggers=0
  for(const final of [false,true]) onCaption({final},()=>triggers++)
  for(const q of ['','问题']) onQuestion(q,()=>triggers++)
  assert.equal(triggers,2)
  const line={page:1,begin:0,end:3,text:'观察到信号'}
  const r={visits:[{page:1,at:0},{page:2,at:4}],lines:[line,{text:'后续发言',begin:5,question:'未来问题'}]}
  const input=liveContext(r,line,['当前页','未展示'])
  assert.deepEqual(input.seenPages,[{page:1,text:'当前页'}])
  assert.deepEqual(input.spoken,[])
  assert.deepEqual(input.previousQuestions,[])
})
test('仅接受本场、此前、原话可定位的补答，且人工决定优先',()=>{
  const q={id:'q',page:13,begin:0,question:'为何？'}
  const line={id:'a',page:26,begin:1200,text:'我们还做了模型比较'}
  const r={lines:[q,line,{id:'next',begin:1500,question:'未来问题'}]}
  const a={id:'q',status:'partial',quote:'模型比较'}
  assert.equal(linkReplies(r,line,[{...a,id:'other'},{...a,id:'next'},{...a,quote:'编造'},a,a]).length,1)
  assert.equal(questionStatus(q),'部分补答')
  assert.equal(q.replies[0].page,26)
  const next={...line,id:'more',begin:1800}
  r.lines.push(next)
  linkReplies(r,next,[{...a,status:'answered'}])
  assert.match(questionStatus(q),/待确认/)
  q.resolved=true
  assert.equal(linkReplies(r,next,[a]).length,0)
  assert.equal(questionStatus(q),'已确认解决')
})
test('长文献后段可定位，材料、规则或原件遭改动时复验失败',async()=>{
  const {sourceList,snapshot,verifySnapshot}=await load('snapshot')
  const list=sourceList(['课件'],['正文'.repeat(60000),'最后一页'],true)
  assert.equal(list.at(-1).page,2)
  assert.equal(list.at(-1).text,'最后一页')
  const files=[{kind:'deck',file:new File(['deck'],'test.pdf')}]
  const saved=await snapshot(list,files,'规则')
  assert.ok(await verifySnapshot(saved,files))
  assert.ok(!await verifySnapshot({...saved,rules:'新规则'},files))
  assert.ok(!await verifySnapshot(saved,[{kind:'deck',file:new File(['changed'],'test.pdf')}]))
  list[0].text='changed'
  assert.ok(!await verifySnapshot(saved,files))
})

test('每条核查只能看自己的引文，不能用相邻论断补证',async()=>{
  const criterion={text:'给出了模型选择标准',evidence:[{id:'R33',quote:'这是模型选择标准'}]}
  const combined={...criterion,text:'给出了模型选择标准；观察到混合祖源信号'}
  const calls=[]
  const result=await evaluate(sources,{claims:[valid,criterion,combined]},async batch=>{
    calls.push(batch.map(c=>c.evidence[0].id))
    if(batch[0].index===1) throw Error('第二条单独失败')
    return approved(batch)
  })
  assert.deepEqual(calls,[['P21'],['R33']])
  assert.deepEqual(result.checks.map(c=>c.status),['supports','uncertain','unmatched'])
  assert.equal(result.answer,valid.text+'【P21】')
})

test('字幕延迟返回只取结束时间前的分步内容，空记录不回退到整页',()=>{
  const line={page:1,text:'观察',begin:0,end:120}
  const r={lines:[line],visits:[{at:0,page:1}],reveals:{1:[{at:0,text:'标题'},{at:100,text:'第一组'},{at:121,text:'未展示的结论'}]}}
  const seen=()=>liveContext(r,line,['完整正文']).seenPages[0].text
  assert.equal(seen(),'第一组')
  line.end=50
  assert.equal(seen(),'标题')
  r.reveals[1]=[]
  assert.equal(seen(),'')
})
