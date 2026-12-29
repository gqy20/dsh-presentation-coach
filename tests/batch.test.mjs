import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({stdin:{contents:[
  "export * from './src/studio/quality'",
  "export * from './src/studio/table-text'",
  "export * from './src/studio/templates'",
  "export * from './src/studio/project-files'",
  "export * from './src/studio/inline-edit'",
  "export * from './src/studio/layout'",
  "export * from './src/studio/batch'",
  "export * from './src/studio/workspace-files'",
  "export * from './src/studio/model'",
  "export * from './src/studio/agent'"
].join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {elementReport,textOf,richLines,inspectLayout,imageReport,styleReport,createPlanner,numbers,templates,personalTemplate,changeBrand,storePersonal,readPersonal,projectFiles,parseBackup,formatExcerpt,layout,markdown,parseMarkdown,createDeck,creationReceipt,applyBatch,checkDeck,pageRange,fromWorkspace,SlideBridge,checkpoint,project}=
  await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const pages=Array.from({length:20},(_,index)=>({title:'标题'+(index+1),body:'正文',source:'来源',notes:'讲稿',section:'1.'+(index+1)}))
const all={scope:'all',numbers:pageRange('1-20',20)}
const selected={scope:'selected',numbers:pageRange('5-12',20)}
const updates=selected.numbers.map(number=>({number,title:'2.2 改后'+number}))

test('按授权更新文献来源，留版记录渲染器',()=>{
  const original=createDeck({pages})
  const update=number=>applyBatch(original,{updates:[{number,source:'Test, 2026, Fig. 2'}]},selected).deck
  assert.throws(()=>update(4))
  const next=update(5)
  assert.equal(next.pages[4].source,'Test, 2026, Fig. 2')
  assert.equal(original.pages[4].source,'来源')
  assert.ok(checkpoint(project(next),'修改来源').versions[0].renderer.version)
})

test('科研版式按授权引用图片，修改图注保留原稿并拒绝非法参数',()=>{
  const img={role:'figure',ref:'assets/a.png'}
  const deck=createDeck({theme:'academic',pages:[{course:{kind:'figure-only',images:[img]}},{title:'第二页',body:'发现'}]})
  deck.assets={[img.ref]:{data:'test',ratio:2}}
  checkDeck(deck)
  const batch={updates:[{number:2,variant:'figure-focus',images:[{...img,caption:'局部',zoom:240,x:30}]}]}
  assert.throws(()=>applyBatch(deck,batch,{scope:'page',numbers:[2]}),/授权页/)
  const next=applyBatch(deck,batch,{scope:'all',numbers:[1,2]}).deck
  assert.equal(next.pages[1].course.images[0].zoom,240)
  assert.equal(deck.pages[0].course.images[0].zoom,undefined)
  const update=images=>applyBatch(next,{updates:[{number:2,images}]},{scope:'page',numbers:[2]})
  assert.equal(update([{...img,caption:'新'}]).deck.pages[1].course.images[0].caption,'新')
  assert.throws(()=>update([{...img,x:-1}]),/超出/)
  assert.throws(()=>update([{...img,zoom:501}]),/超出/)
  assert.throws(()=>update([]),/需要/)
  assert.throws(()=>applyBatch(deck,batch,{scope:'page',numbers:[2]},{[img.ref]:{data:'other',ratio:2}}),/同名/)
})

test('批量改稿固定原页码，保留片号、节号、来源与改前版本',()=>{
  const original=createDeck({pages})
  const before=checkpoint(project(original),'生成')
  const {deck,followId}=applyBatch(original,{updates},selected)
  assert.equal(followId,deck.pages[11].id)
  assert.equal(deck.pages.length,20)
  for(const [index,page] of deck.pages.entries()){
    if(index<4||index>=12)assert.equal(page,original.pages[index])
    else assert.deepEqual(page,{...original.pages[index],title:'改后'+(index+1)})
  }
  const saved=checkpoint({...before,draft:deck},'批量保存')
  assert.equal(saved.versions.length,2)
  assert.equal(saved.versions[1].deck.pages[4].title,'标题5')
  assert.deepEqual(pageRange('1, 3，5-8, 8',20),[1,3,5,6,7,8])
  for(const text of ['0','1-','2-1','3-30',''])assert.throws(()=>pageRange(text,20))
})

test('跟随最后实际修改的片号，忽略未改动的字段和全稿样式，重排后按新位置显示',()=>{
  const original=createDeck({pages})
  const order=[...all.numbers].reverse()
  const {deck,followId}=applyBatch(original,{order,theme:'indigo',updates:[
    {number:12,title:'先改十二页'},{number:5,notes:'最后改第五页'},{number:8,notes:'讲稿'}
  ]},all)
  assert.equal(followId,original.pages[4].id)
  assert.equal(deck.pages[15].id,followId)
  assert.equal(deck.pages[12],original.pages[7])
  for(const input of [{theme:'indigo'},{footer:'none'},{order},{delete:[2]}])
    assert.equal(applyBatch(original,input,all).followId,undefined)
  const inserted=applyBatch(original,{insert:[
    {after:20,title:'先追加末页',body:'内容'},{after:2,title:'后插入第三页',body:'内容'}
  ]},all)
  assert.equal(inserted.followId,inserted.deck.pages[2].id)
})

test('越权、未知字段、无效版面、重复改写和页数越界均不能部分生效',()=>{
  const deck=createDeck({pages})
  const copy=structuredClone(deck)
  for(const input of [{updates:[...updates,{number:4,body:'越界'}]}, {theme:'indigo'}, {delete:[6]},
    {insert:[{after:5,title:'插入'}]}, {order:[5,6]}, {updates:[{number:5,source:'来源\n## 注入'}]},
    {updates:[updates[0],updates[0]]},{updates:[{number:5,title:'改稿'},{number:6,body:'仅一行',layout:'compare'}]},
    {updates:[{number:6,layout:'figure',imageFrom:4}]}])assert.throws(()=>applyBatch(deck,input,selected))
  assert.deepEqual(deck,copy)
  for(const input of [{delete:all.numbers},{order:[1,1]},{delete:[5],updates},{theme:'bad'},{updates:[{number:2,id:'other'}]}])
    assert.throws(()=>applyBatch(deck,input,all))
  assert.throws(()=>createDeck({pages:Array(101).fill(pages[0])}))
  assert.throws(()=>checkDeck(createDeck({pages:[{title:'缺内容',layout:'points'}]})),/第 1 页/)
})

test('全稿增删、排序、主题和页脚在同一候选中完成',()=>{
  const deck=createDeck({pages})
  const order=all.numbers.slice(1).reverse()
  const {deck:result,followId}=applyBatch(deck,{updates,order,delete:[1],theme:'indigo',footer:'none',
    insert:[{after:20,title:'加页',body:'正文'}]},all)
  assert.equal(result.pages[0].id,deck.pages[19].id)
  assert.equal(result.pages[1].title,'加页')
  assert.equal(result.pages[1].id,followId)
  assert.equal(result.pages[2].id,deck.pages[18].id)
  assert.equal(result.theme,'indigo')
  assert.equal(result.footer,'none')
  assert.equal(result.pages.length,20)
  assert.equal(new Set(result.pages.map(page=>page.id)).size,20)
})

test('创建自动选择封面和分栏；批量切换课程子版式时校验结构',()=>{
  const deck=createDeck({pages:[{title:'首页'},{title:'对比',body:'### 甲\n样例一\n### 乙\n样例二'}]})
  assert.equal(deck.pages[0].layout,'cover')
  assert.equal(deck.pages[1].course.kind,'columns')
  const access={scope:'selected',numbers:[2]}
  const {deck:next}=applyBatch(deck,{updates:[{number:2,variant:'flow'}]},access)
  assert.equal(next.pages[1].course.kind,'flow')
  assert.throws(()=>applyBatch(deck,{updates:[{number:2,variant:'table'}]},access),/表格/)
  assert.deepEqual(deck.pages[1].course.images,[])
})

test('按 DSH 会话工作目录解析课程，只读被引用的素材，拒绝越界目标',async()=>{
  const files={'courses/test/slides.md':'<!-- L1-P01 S0 plate | 1min | 来源: 示例 -->\n## 示例\n![](../assets/a.png)',
    'courses/test/script.md':'### 片1｜示例 <!-- L1-P01 -->\n讲稿','courses/assets/a.png':'png'}
  const read=[]
  const fs={resolve:async path=>path,contains:(root,path)=>root==='.'&&path!=='outside',
    stat:async path=>files[path]&&{type:'file'},readBytes:async path=>{read.push(path);return Buffer.from(files[path])}}
  const context={fs,workingDirectory:{ensure:async()=>'/test'}}
  const make=directory=>fromWorkspace(context,{id:'agent'},new AbortController().signal,{directory})
  const result=await make('courses/test')
  assert.equal(result.deck.pages[0].notes,'讲稿')
  assert.deepEqual(read,Object.keys(files))
  assert.equal(result.media['../assets/a.png'],'cG5n')
  await assert.rejects(make('../outside'))
  fs.resolve=async path=>path.endsWith('png')?'outside':path
  await assert.rejects(make('courses/test'),/越出/)
})

function host(){
  const bridge=new SlideBridge(),hooks={}
  bridge.install({on:(name,fn)=>hooks[name]=fn,tools:{register(){},guard(){}}})
  const agent={id:'session'}
  const base={sessionId:agent.id,token:crypto.randomUUID()}
  const snapshots=selected.numbers.map(number=>({...pages[number-1],number,layout:'points',seconds:60,hasPicture:false}))
  const target={project:'demo',pageId:'p5',revision:'a',index:4,total:20,section:'1.5',name:'示例',source:'来源',
    page:snapshots[0],scope:'selected',snapshots,hasPicture:false,autoApply:crypto.randomUUID()}
  const send=async()=>{
    const message={id:crypto.randomUUID(),source:{kind:'user'}}
    hooks['agent/inbox/inserted']({agent,message})
    const {messages}=await hooks['agent/pre-step']({agent,messages:[message]},async()=>({kind:'enter',messages:[message]}))
    return messages[1]?.content[0].text.match(/ref=([a-f0-9-]+)/)?.[1]
  }
  const run=(action,value,ref,id=agent.id)=>bridge.tool.execute({action,ref,payload:JSON.stringify(value)},
    {agent:{id},signal:new AbortController().signal})
  return {base,bridge,target,send,run,agent,hooks}
}
test('批量返回多页字段约束，追踪号不授予回执或跨会话反馈权限',async()=>{
  const {base,bridge,target,send,run}=host()
  bridge.focus({...base,target})
  const ref=await send()
  await run('status',null,ref)
  await assert.rejects(run('batch',{updates:[{number:5,textSize:36},{number:6,textColor:'bad'},{number:7,title:'保留'}]},ref),error=>{
    const issue=JSON.parse(error.message)
    assert.equal(issue.next,'retry_batch')
    assert.deepEqual(issue.issues.map(item=>[item.page,item.field]),[[5,'textSize'],[6,'textColor']])
    assert.deepEqual(issue.issues[0].allowed,[14,32])
    assert.equal(bridge.feedbackContext('session',issue.traceId),'BATCH_VALIDATION_FAILED')
    assert.equal(bridge.feedbackContext('other',issue.traceId),undefined)
    return true
  })
  const retry=run('batch',{retry:true,updates:[{number:5,textSize:30},{number:6,textColor:'ABCDEF'}]},ref)
  const {answer}=bridge.focus(base)
  assert.equal(answer.batch.updates[2].title,'保留')
  assert.equal(bridge.commands.trace('session',answer.receipt),answer.traceId)
  assert.equal(bridge.commands.reply('session',answer.traceId),false)
  bridge.commands.reply('session',answer.receipt,'未知失败')
  await assert.rejects(retry,/PANEL_FAILED.*check_status/)
  await assert.rejects(run('batch',{updates},ref),/ALREADY_SUBMITTED/)
})

test('建稿回执区分候选与保存，课程简写不覆盖冲突字段',()=>{
  const content={title:'示例',body:'### 甲\n内容一\n### 乙\n内容二'}
  const deck=createDeck({pages:[{...content,variant:'columns',notes:'保密'},{...content,layout:'columns'}]})
  checkDeck(deck)
  for(const page of deck.pages)assert.equal(page.course.kind,'columns')
  assert.deepEqual(JSON.parse(creationReceipt(deck,'saved')),{name:deck.name,state:'saved',total:2,notes:1,theme:'jade',layoutErrors:0,initialVersion:true,next:'done'})
  assert.deepEqual(JSON.parse(creationReceipt(deck,'pending')),{name:deck.name,state:'pending',total:2,notes:1,theme:'jade',layoutErrors:0,initialVersion:false,next:'wait_user'})
  for(const conflict of [{layout:'compare',variant:'columns'},{variant:'unknown'},{layout:'flow',course:{kind:'columns',images:[]}}])
    assert.throws(()=>createDeck({pages:[{...content,...conflict}]}),/新页/)
})

test('统一排版独立校验类别与授权，默认只处理授权页，重复执行不产生新稿',()=>{
  const deck=createDeck({pages:[1,2].map(n=>({title:'标题'+n,body:'内容',canvas:{mode:'free',background:'0C2022',items:[
    {kind:'rect',id:'rule',x:64,y:575,w:1152,h:2,color:'436668'},
    {kind:'text',id:'end',role:'body',text:'这是一条结论',x:64,y:605,w:1152,h:48,size:36,font:'Songti SC',color:'FCFBF1'}]}}))})
  const access={scope:'selected',numbers:[2]}
  for(const standardize of [null,{pages:[]},{pages:[2,2]},{pages:[1]},{categories:['align']},{categories:[]},{category:'summary'}])
    assert.throws(()=>applyBatch(deck,{standardize},access))
  assert.throws(()=>applyBatch(deck,{standardize:{},updates:[{number:2,title:'混入改稿'}]},access))
  assert.throws(()=>applyBatch(deck,{design:{consistency:{margin:80}}},access))
  const applied=applyBatch(deck,{standardize:{}},access)
  assert.deepEqual(applied.standardized,[2]);assert.equal(applied.deck.pages[0],deck.pages[0])
  assert.equal(applied.deck.pages[1].adjustments['text-canvas-end'].align,'center')
  assert.equal(applied.deck.pages[1].adjustments['rect-canvas-rule'].y,626)
  assert.equal(applyBatch(applied.deck,{standardize:{}},access).deck,applied.deck)
})

test('按需帮助与摘要不返回讲稿，字段读取限定授权页',async()=>{
  const {base,bridge,target,send,run,agent}=host()
  assert.ok(bridge.tool.description.length<800)
  const help=payload=>bridge.tool.execute({action:'help',payload},{agent,signal:AbortSignal.timeout(1000)})
  assert.equal(await help('create，layout create'),await help('create')+'\n'+await help('layout'))
  assert.ok(JSON.parse(await help('__proto__')).topics.includes('create'))
  assert.match(await bridge.tool.execute({action:'help',payload:'footer'},{agent,signal:AbortSignal.timeout(1000)}),/01 \/ 07/)
  bridge.focus({...base,target})
  const ref=await send()
  const status=JSON.parse(await run('status'))
  assert.equal(status.linked,true)
  assert.equal(status.name,undefined)
  const summary=JSON.parse(await run('status',null,ref))
  assert.deepEqual(summary.numbers,selected.numbers)
  assert.equal(summary.revision,'a')
  assert.doesNotMatch(JSON.stringify(summary),/讲稿|正文/)
  assert.deepEqual(JSON.parse(await run('read',{pages:[5],fields:['title']},ref)),[{number:5,title:'标题5'}])
  await assert.rejects(run('read',{pages:[5],fields:['secret']},ref),/可读字段/)
  await assert.rejects(run('read',{pages:[1],fields:['title']},ref))
  await assert.rejects(run('status',null,ref,'other'),/REF_EXPIRED/)
})

test('长任务保留活跃授权，结束后旧引用立即失效',async context=>{
  context.mock.timers.enable({apis:['Date'],now:10000})
  const {base,bridge,target,send,run,agent,hooks}=host()
  agent.status='running'
  bridge.focus({...base,target})
  const ref=await send()
  for(let step=0;step<10;step++){
    context.mock.timers.tick(50000)
    assert.ok(bridge.focus(base).linked)
  }
  assert.equal(JSON.parse(await run('status',null,ref)).total,20)
  hooks['agent/status']({agent,status:'idle'})
  await assert.rejects(run('status',null,ref),/REF_EXPIRED/)
})

test('长会话历史摘要不新增改稿授权，新一轮仅按发送时的范围生效',async()=>{
  const {base,bridge,target,send,run,agent,hooks}=host()
  bridge.focus({...base,target})
  const ref=await send()
  const messages=[{id:'summary',source:{kind:'system'},content:[{type:'text',text:'ref='+ref}]}]
  const decision=await hooks['agent/pre-step']({agent,messages},async()=>({kind:'enter',messages}))
  assert.deepEqual(decision.messages,messages)
  await assert.rejects(run('read',[1],ref))
  const next=await send()
  assert.ok(next&&next!==ref)
  await assert.rejects(run('read',[5],ref),/REF_SUPERSEDED|REF_EXPIRED/)
  await assert.rejects(run('read',[1],next))
  assert.equal(JSON.parse(await run('read',[5],next))[0].number,5)
})

test('运行中断联仍撤销授权，旧宿主无运行状态时保留五分钟上限',async context=>{
  context.mock.timers.enable({apis:['Date'],now:10000})
  const {base,bridge,target,send,run,agent}=host()
  bridge.focus({...base,target})
  const ref=await send()
  for(let step=0;step<7;step++){
    context.mock.timers.tick(50000)
    bridge.focus(base)
  }
  await assert.rejects(run('status',null,ref),/REF_EXPIRED/)
  agent.status='running'
  const next=await send()
  context.mock.timers.tick(61000)
  await assert.rejects(run('status',null,next),/PANEL_OFFLINE/)
})

test('超时不能重发结果未知的批次',async context=>{
  context.mock.timers.enable({apis:['setTimeout']})
  const {base,bridge,target,send,run}=host()
  bridge.focus({...base,target})
  const ref=await send()
  await run('status',null,ref)
  const pending=run('batch',{updates},ref)
  bridge.focus(base)
  context.mock.timers.tick(31000)
  await assert.rejects(pending,/RESULT_UNKNOWN/)
  await assert.rejects(run('batch',{retry:true,updates},ref),/只能提交一次/)
})

test('范围样式不可越权，明确失败后仅重传修正页，保留其余更新',async()=>{
  const {base,bridge,target,send,run}=host()
  bridge.focus({...base,target})
  const ref=await send()
  await run('status',null,ref)
  const style={textSize:20}
  await assert.rejects(run('batch',{range:'all',style},ref),/SCOPE_DENIED/)
  await assert.rejects(run('batch',{range:'4-7',style},ref))
  const pending=run('batch',{range:'5-7',style},ref)
  const {answer}=bridge.focus(base)
  assert.deepEqual(answer.batch.updates,[5,6,7].map(number=>({number,...style})))
  bridge.commands.reply('session',answer.receipt,'字号过大',undefined,{code:'BATCH_VALIDATION_FAILED',next:'correct',count:1,issues:[{page:6,code:'STYLE_SIZE_OUT_OF_RANGE',message:'字号过大'}]})
  await assert.rejects(pending,/BATCH_VALIDATION_FAILED.*retry/)
  await assert.rejects(run('batch',{retry:true,updates:[{number:8,textSize:18}]},ref),/原批次/)
  const retry=run('batch',{retry:true,updates:[{number:6,textSize:18}]},ref)
  const next=bridge.focus(base).answer
  assert.deepEqual(next.batch.updates.map(row=>row.textSize),[20,18,20])
  bridge.commands.reply('session',next.receipt,'','ok')
  assert.equal(await retry,'ok')
  await assert.rejects(run('batch',{retry:true,updates:[{number:6,textSize:18}]},ref),/只能提交一次/)
})

test('整稿授权可直接导出，改稿仍需读取，回执绑定当前会话',async()=>{
  const {base,bridge,target,send,run}=host()
  const exportFile=ref=>bridge.tool.execute({action:'export',payload:'both',ref},{agent:{id:'session'},signal:new AbortController().signal})
  bridge.focus({...base,target})
  let ref=await send()
  await run('outline',null,ref)
  await assert.rejects(exportFile(ref),/整份项目/)
  target.scope='all'
  target.snapshots=all.numbers.map(number=>({...pages[number-1],number,layout:'points',seconds:60,hasPicture:false}))
  bridge.focus({...base,target})
  ref=await send()
  await assert.rejects(run('batch',{updates},ref),/读取/)
  await assert.rejects(exportFile('invalid'),/REF_EXPIRED/)
  const pending=exportFile(ref)
  const {answer}=bridge.focus(base)
  assert.equal(answer.format,'both')
  assert.equal(bridge.commands.reply('someone',answer.receipt,'','ok'),false)
  bridge.commands.reply('session',answer.receipt,'','ok')
  assert.equal(await pending,'ok')
})

test('批量设置字号、字体、颜色、段距与转场，拒绝非法链接',()=>{
  const deck=createDeck({pages})
  const style={font:'Georgia',textSize:18,textColor:'405060',paragraphGap:12,effect:'fade'}
  const result=applyBatch(deck,{updates:[{number:1,...style}]},all)
  for(const key in style)assert.equal(result.deck.pages[0][key],style[key])
  for(const patch of [{font:'unknown'},{textSize:-1},{textColor:'red'},{link:'javascript:alert(1)'},{effect:'unknown'}]){
    assert.throws(()=>applyBatch(deck,{updates:[{number:1,...patch}]},all))
  }
})

test('batch 切换数据透视版式并保存 pivot 参数，扩展转场生效，非法透视参数拒绝',()=>{
  const deck=createDeck({pages})
  const body='|季度|地区|人数|\n|---|---|---|\n|一|东|8|\n|二|西|6|'
  const next=applyBatch(deck,{updates:[{number:1,variant:'pivot',body,pivot:{rows:'季度',cols:'地区',value:'人数'}},{number:2,effect:'push-u'}]},all).deck
  assert.equal(next.pages[0].course.kind,'pivot')
  assert.deepEqual(next.pages[0].pivot,{rows:'季度',cols:'地区',value:'人数'})
  assert.deepEqual(layout(next,0).errors,[])
  assert.equal(next.pages[1].effect,'push-u')
  assert.throws(()=>applyBatch(next,{updates:[{number:1,pivot:null}]},all),/透视参数/)
  assert.equal(applyBatch(next,{updates:[{number:1,variant:'text',pivot:null}]},all).deck.pages[0].pivot,undefined)
  for(const pivot of [{rows:'季度',value:'季度'},{rows:'季度',value:'人数',agg:'median'},{value:'人数'},{rows:'季度',cols:'季度',value:'人数'},{rows:'季度',value:'人数',extra:true},
    {rows:'季度',value:'人数',sort:'random'},{rows:'季度',value:'人数',limit:21},{rows:'季度',value:'人数',percent:true,agg:'avg'},{rows:'季度',value:'人数',decimals:3}]){
    assert.throws(()=>applyBatch(deck,{updates:[{number:1,variant:'pivot',body,pivot}]},all))
  }
  const sorted=applyBatch(deck,{updates:[{number:1,variant:'pivot',body,pivot:{rows:'季度',value:'人数',sort:'value',limit:5,percent:true,decimals:1}}]},all).deck
  assert.deepEqual(layout(sorted,0).errors,[])
  assert.deepEqual(sorted.pages[0].pivot,{rows:'季度',value:'人数',sort:'value',limit:5,percent:true,decimals:1})
  assert.throws(()=>applyBatch(deck,{updates:[{number:3,effect:'morph'}]},all))
})

test('未开右栏也能由用户会话打开和新建，回执不能跨会话领取或重复提交',async()=>{
  const {bridge,run,send}=host()
  await assert.rejects(run('create',{pages}))
  await send()
  for(const action of ['open','templates','create']){
    const result=run(action,{pages})
    assert.equal(bridge.commands.take('someone'),undefined)
    const work=bridge.commands.take('session')
    assert.equal(work.kind,action)
    assert.equal(bridge.commands.take('session'),undefined)
    if(action==='create')assert.equal(work.deck.pages.length,20)
    assert.equal(bridge.commands.reply('someone',work.id,'',action),false)
    assert.equal(bridge.commands.reply('session',work.id,'',action),true)
    assert.equal(await result,action)
  }
  await assert.rejects(run('create',{pages}),/重复/)
  await assert.rejects(run('outline'))
})

test('选页读取受限、校验失败可重提、保存后拒绝重复；范围撤回注销旧引用',async()=>{
  const {base,bridge,target,send,run}=host()
  bridge.focus({...base,target})
  const ref=await send()
  assert.deepEqual(JSON.parse(await run('outline',null,ref)).pages.map(page=>page.number),selected.numbers)
  await assert.rejects(run('read',[4,5],ref))
  await assert.rejects(run('read',[5],ref,'someone'))
  assert.equal(JSON.parse(await run('read',[5],ref))[0].title,'标题5')
  await assert.rejects(run('batch',{updates:[{number:1,title:'非法'}]},ref))
  const pending=run('batch',{updates},ref)
  const {answer}=bridge.focus(base)
  assert.equal(bridge.focus(base).answer,undefined)
  assert.equal(answer.batch.updates.length,8)
  bridge.commands.reply('session',answer.receipt,'校验失败',undefined,{code:'BATCH_VALIDATION_FAILED',next:'correct'})
  await assert.rejects(pending,/校验失败/)
  const retry=run('batch',{updates},ref)
  bridge.commands.reply('session',bridge.focus(base).answer.receipt,'','已保存')
  assert.equal(await retry,'已保存')
  await assert.rejects(run('batch',{updates},ref))
  bridge.focus({...base,target:{...target,scope:'page',snapshots:undefined}})
  await assert.rejects(run('read',[5],ref))
})

test('科研分栏与截图封面，设置随源稿往返',()=>{
  const images=[{role:'figure',ref:'assets/p.png'}]
  const design={numbering:true,direction:'auto',share:60,bullets:false,align:'center'}
  const deck=createDeck({design,theme:'academic',pages:[
    {title:'标题',variant:'paper-header',images,body:'姓名 日期'},
    {title:'结果',variant:'figure-top',images,body:'发现'},
    {title:'问题',course:{kind:'paper-overview'},body:'背景'}
  ]})
  assert.deepEqual(parseMarkdown(markdown(deck)).design,design)
  deck.assets={'assets/p.png':{data:'test',ratio:.8}}
  checkDeck(deck)
  const cover=layout(deck,0).items
  const title=cover.find(x=>x.value==='标题')
  assert.equal(title.align,'center')
  assert.ok(!cover.some(node=>node.value==='1.1'))
  const row=layout(deck,1,'12.34').items
  const number=row.find(node=>node.value==='12.34'),heading=row.find(node=>node.value==='结果')
  assert.equal(number.color,heading.color)
  assert.equal(number.size,heading.size)
  assert.equal(number.size*.75,30)
  assert.ok(Math.abs(number.y+number.size*.58-heading.y-heading.size*.6)<1)
  assert.equal(heading.x-number.x-number.w,8)
  assert.ok(cover.find(x=>x.kind==='image').y<title.y&&title.y<cover.find(x=>x.value==='姓名 日期').y)
  const fig=d=>layout(d,1).items.find(x=>x.kind==='image')
  const text=d=>layout(d,1).items.find(x=>x.value==='发现')
  assert.ok(fig(deck).x+fig(deck).w<=text(deck).x)
  assert.equal(text(deck).align,'center')
  assert.ok(!layout(deck,1).items.some(x=>x.shape==='circle'))
  const access={scope:'all',numbers:[1,2,3]}
  const right=applyBatch(deck,{updates:[{number:2,course:{kind:'figure-right'}}]},access).deck
  assert.ok(fig(right).x>=text(right).x+text(right).w)
  deck.assets['assets/p.png'].ratio=2
  assert.ok(fig(deck).y+fig(deck).h<=text(deck).y)
  assert.throws(()=>applyBatch(deck,{design:{share:99}},access))
  assert.throws(()=>applyBatch(deck,{design},{scope:'page',numbers:[1]}))
})

test('预览限定授权页，找回引用限定当前智能体',async()=>{
  const {bridge,target,base,send,run,agent}=host()
  bridge.focus({...base,target})
  const ref=await send()
  const status=()=>bridge.tool.execute({action:'status'},{agent,signal:AbortSignal.timeout(1000)}).then(JSON.parse)
  assert.equal((await status()).ref,ref)
  assert.equal(JSON.parse(await run('status')).ref,undefined)
  await assert.rejects(run('preview',{number:1},ref))
  const pending=run('preview',{number:5},ref)
  const {answer}=bridge.focus(base)
  assert.equal(answer.previewPage,5)
  bridge.commands.reply('session',answer.receipt,'',JSON.stringify({boxes:[],png:'hidden'}))
  assert.equal(JSON.parse(await pending).png,undefined)
  assert.equal((await status()).ref,ref)
  bridge.focus({...base,clear:true})
  assert.equal((await status()).ref,undefined)
})

test('科研表格保留列宽、对齐、局部样式与表后间距',()=>{
  const body='@widths 50 25 25\n| 说明 | A | B |\n| :--- | :---: | ---: |\n| 结果**突出** | 42 | **[color=#A23632]降低[/color]** |\n一句**结论**'
  const deck=createDeck({design:{tableGap:32},pages:[{variant:'paper-table',title:'比较',body}]})
  const sheet=layout(parseMarkdown(markdown(deck)),0)
  assert.deepEqual(sheet.errors,[])
  const t=sheet.items.find(x=>x.kind==='table')
  assert.ok(t.three)
  assert.equal(t.line,'000000')
  assert.equal(t.widths[0],2*t.widths[2])
  assert.deepEqual(t.cells[1].map(c=>c.align),[undefined,'center','right'])
  assert.equal(t.cells[1][0].bold,false)
  assert.equal(t.cells[1][0].runs[0][1].bold,true)
  assert.equal(t.cells[1][2].runs[0][0].color,'A23632')
  assert.equal(Math.round(sheet.items.find(x=>x.value==='一句结论').y-t.y-t.h),32)
  deck.pages[0].body=body.replace('50 25 25','50 50')
  assert.ok(layout(deck,0).errors.some(s=>s.includes('列宽')))
})

test('选词局部加粗、取消及颜色互不覆盖，重复文本不误改',()=>{
  const s=formatExcerpt('数据与结论','数据与结论',0,2)
  assert.equal(s,'**数据**与结论')
  const c=formatExcerpt(s,'数据与结论',0,2,'123456')
  assert.equal(c,'**[color=#123456]数据[/color]**与结论')
  assert.equal(formatExcerpt(c,'数据与结论',0,2,''),s)
  assert.equal(formatExcerpt(c,'数据与结论',0,2),'[color=#123456]数据[/color]与结论')
  assert.equal(formatExcerpt('数据\n数据','数据',0,2),undefined)
})

test('学术页脚不遮蔽留白提示，封面豁免，表后结论独立居中',()=>{
  const deck=createDeck({theme:'academic',footer:'page',pages:[
    {variant:'paper-cover',title:'封面'},
    {variant:'paper-discussion',title:'讨论',body:'短问题'},
    {variant:'paper-table',title:'表格',body:'@align center\n| 指标 | 预期 |\n|---|---|\n| A | 高 |\n比较**结果**'}
  ]})
  assert.equal(layout(deck,0).warnings.length,0)
  const sparse=layout(deck,1)
  assert.equal(sparse.errors.length,0)
  assert.match(sparse.warnings.join(),/留白/)
  assert.equal(sparse.items.find(n=>n.value==='2').align,'right')
  const table=layout(deck,2)
  assert.equal(table.items.find(n=>n.value==='比较结果').align,'center')
  assert.ok(!table.items.some(n=>n.value==='@align center'))
})

test('图下说明独立居中，讨论页双栏对齐并保留结论',()=>{
  const deck=createDeck({theme:'academic',footer:'page',pages:[
    {variant:'figure-top',title:'图',images:[{role:'figure',ref:'assets/a.png'}],body:'@align center\n图下**说明**'},
    {variant:'paper-discussion',title:'如何判断？',body:'观察\n### 解释一\n依据一\n### 解释二\n依据二\n> **下一步**验证'}
  ]})
  deck.assets={'assets/a.png':{data:'test',ratio:2}}
  const a=layout(deck,0),b=layout(deck,1)
  assert.deepEqual([...a.errors,...b.errors],[])
  const line=a.items.find(i=>i.value==='图下说明')
  assert.equal(line.align,'center')
  assert.equal(line.x+line.w/2,640)
  const get=s=>b.items.find(i=>i.value===s)
  assert.equal(get('依据一').y,get('依据二').y)
  assert.ok(get('解释一').x<get('解释二').x)
  assert.ok(get('下一步验证').y>get('依据二').y)
})

test('科研图页区分并列要点、分类和独立结论，来源避开标题',()=>{
  const deck=createDeck({theme:'academic',design:{topSource:true},pages:[
    {title:'区域',source:'Journal 2019',variant:'figure-left',images:[{role:'figure',ref:'assets/a.png'}],body:'证据一\n证据二\n> 共同结论'}
  ]})
  deck.assets={'assets/a.png':{data:'test',ratio:1}}
  const sheet=layout(deck,0),get=value=>sheet.items.find(item=>item.value===value)
  assert.deepEqual(sheet.errors,[])
  assert.equal(sheet.items.filter(n=>n.shape==='circle').length,2)
  assert.ok(sheet.items.find(n=>n.shape==='circle').w>=10)
  assert.equal(get('共同结论').align,'center')
  assert.ok(get('区域').x+get('区域').w<get('Journal 2019').x)
  deck.pages[0].body='### 材料\n样本\n### 方法\n比对'
  const grouped=layout(deck,0)
  assert.ok(!grouped.items.some(n=>n.shape==='circle'))
  assert.equal(grouped.items.find(n=>n.value==='材料').bold,true)
  deck.pages[0].course.kind='figure-focus'
  deck.pages[0].body=''
  assert.equal(layout(deck,0).items.filter(n=>n.kind==='rect'&&n.w<1280).length,4)
})

test('图下间距分别作用于普通说明和独立结论，允许零值',()=>{
  for(const body of ['说明','> 说明']){
    const deck=createDeck({theme:'academic',pages:[{variant:'figure-top',title:'示例',images:[{role:'figure',ref:'assets/a.png'}],body}]})
    deck.assets={'assets/a.png':{data:'test',ratio:1}}
    for(const figureGap of [0,36,56]){
      deck.design={figureGap,tableGap:84}
      const {items}=layout(deck,0)
      const pic=items.find(i=>i.kind==='image')
      assert.equal(Math.round(items.find(i=>i.value==='说明').y-pic.y-pic.h),figureGap)
    }
  }
})

test('科研页眉保留文献引用，组会标签仅留在源稿',()=>{
  const sources=['组会讨论 · 2026-10-16','Genome Biology 2026']
  const deck=createDeck({theme:'academic',design:{topSource:true},footer:'page',pages:sources.map(source=>({title:'讨论',variant:'paper-discussion',body:'问题',source}))})
  assert.deepEqual(parseMarkdown(markdown(deck)).pages.map(p=>p.source),sources)
  sources.forEach((source,i)=>assert.equal(layout(deck,i).items.some(x=>x.value===source),i===1))
})

test('科研表格按内容选宽，单页批量样式可叠加、保存和重置',()=>{
  const page=value=>({title:'结果',variant:'paper-table',body:'| 指标 | 预期 |\n|---|---|\n| '+value+' | 高 |'})
  const deck=createDeck({design:{numbering:true},pages:[page('A'),page('分化过程中局部基因流受限与背景选择和遗传分化')]})
  const table=(d,i=0)=>layout(d,i).items.find(n=>n.kind==='table')
  const a=table(deck),b=table(deck,1)
  assert.ok(a.w<b.w&&a.x*2+a.w===1280&&a.score>0)
  const patch=(d,options)=>applyBatch(d,{updates:[{number:1,table:options}]},{scope:'page',numbers:[1]}).deck
  const base=applyBatch(deck,{design:{table:{width:85,density:'compact'}}},{scope:'all',numbers:[1,2]}).deck
  assert.equal(base.design.numbering,true)
  const next=patch(patch(base,{width:75,columns:[2,1]}),{fontSize:22,rowHeight:60,cellAlign:['left','right']})
  const saved=parseMarkdown(markdown(next))
  const t=table(saved)
  assert.equal(t.w,960)
  assert.equal(t.widths[0],640)
  assert.equal(t.heights[0],80)
  assert.equal(t.cells[1][1].align,'right')
  assert.equal(table(patch(saved,null)).w,1088)
  assert.throws(()=>patch(base,{width:120}))
  assert.throws(()=>patch(base,{columns:[1]}))
  assert.throws(()=>patch(base,{density:'wrong'}))
})

test('页眉按来源匹配，期刊独立斜体，图号与自定义模板可往返',()=>{
  const ref={source:'原始来源',author:'Wang et al.',year:'2019',journal:'Genome Biology',short:'Genome Biol.',doi:'10.1186/s13059-019-1729-9'}
  const deck=createDeck({theme:'academic',footer:'page',design:{topSource:true,references:[ref]},pages:[
    {variant:'paper-discussion',title:'比较',body:'问题',source:ref.source,figureLabel:'Fig. 2'}]})
  const d=parseMarkdown(markdown(deck))
  const header=()=>layout(d,0).items.find(x=>x.align==='right'&&x.y<90)
  assert.equal(header().value,'Wang et al., Genome Biology, 2019')
  assert.deepEqual(header().runs.filter(x=>x.italic).map(x=>x.text),[ref.journal])
  assert.equal(header().runs.find(x=>x.italic).doi,ref.doi)
  for(const [format,value] of [['year','Wang et al., 2019'],['short','Wang et al., Genome Biol., 2019'],['figure','Wang et al., 2019, Fig. 2'],['custom','Wang et al. (2019)']]){
    d.design.citationFormat=format
    d.design.citationTemplate='{author} ({year})'
    assert.equal(header().value,value)
  }
  d.design.topSource=false
  assert.equal(header(),undefined)
  assert.throws(()=>createDeck({design:{citationTemplate:'{invalid}'},pages:[pages[0]]}))
})

test('科研表头按列继承，数字百分比右对齐，显式表头可覆盖',()=>{
  const deck=createDeck({pages:[{variant:'paper-table',title:'比较',body:'| 解释 | 状态 | 比例 | 数量 |\n|---|---|---|---|\n| 较长的说明文字 | 上升 | 12.5% | 1,234 |\n| 另一个解释 | 下降 | −3% | 0 |'}]})
  const rows=()=>layout(deck,0).items.find(n=>n.kind==='table').cells.map(r=>r.map(c=>c.align??'left'))
  const expected=['left','center','right','right']
  assert.deepEqual(rows(),[expected,expected,expected])
  deck.pages[0].table={headerAlign:'center'}
  assert.deepEqual(rows(),[Array(4).fill('center'),expected,expected])
})

test('符号形状与尺寸按页覆盖并在 Markdown 往返后保留',()=>{
  const deck=createDeck({theme:'academic',design:{bulletShape:'square'},pages:[{title:'观察',body:'第一项\n第二项',variant:'paper-discussion'}]})
  const next=applyBatch(deck,{updates:[{number:1,bulletShape:'circle',bulletSize:40,bulletGap:16}]},{scope:'page',numbers:[1]}).deck
  const sheet=layout(parseMarkdown(markdown(next)),0)
  const dot=sheet.items.find(n=>n.shape==='circle')
  const line=sheet.items.find(n=>n.value==='第一项')
  assert.equal(dot.w,dot.h)
  assert.ok(Math.abs(dot.w-line.size*.4)<.01)
  assert.ok(Math.abs(line.x-dot.x-dot.w-16)<.01)
  assert.throws(()=>createDeck({design:{bulletSize:0},pages:[pages[0]]}))
})

test('科研中西文混排保留强调、代码和单页覆盖',()=>{
  const deck=createDeck({theme:'academic',design:{latinScale:105},pages:[
    {title:'结果 A',body:'窗口为 **20 kb**，使用 `code`',variant:'paper-discussion'},
    {title:'表格',variant:'paper-table',body:'| FST 预期 | 数据 |\n|---|---|\n| 下降 | 20% |'}
  ]})
  const text=d=>layout(d,0).items.find(t=>t.value?.includes('窗口为'))
  const t=text(deck)
  assert.equal(t.runs.map(r=>r.text).join(''),t.value)
  const latin=t.runs.find(r=>r.text==='20 kb')
  assert.equal(latin.font,'Times New Roman')
  assert.equal(latin.bold,true)
  assert.equal(latin.size,t.size*105/100)
  assert.equal(t.runs.find(r=>r.text==='code').font,'Consolas')
  assert.equal(t.font,process.platform==='darwin'?'PingFang SC':'Microsoft YaHei')
  const table=layout(deck,1).items.find(t=>t.kind==='table')
  assert.equal(table.cells[0][0].runs[0][0].font,'Times New Roman')
  const changed=applyBatch(deck,{updates:[{number:1,latinFont:'Arial',codeFont:'Courier New'}]},{scope:'page',numbers:[1]}).deck
  const restored=text(parseMarkdown(markdown(changed)))
  assert.equal(restored.runs.find(r=>r.text==='20 kb').font,'Arial')
  assert.equal(restored.runs.find(r=>r.text==='code').font,'Courier New')
  assert.throws(()=>createDeck({design:{latinScale:120},pages:[pages[0]]}))
})

test('讨论页双栏编号、证据和问题分行对齐',()=>{
  const deck=createDeck({pages:[{title:'讨论',variant:'paper-discussion',body:'引导\n### 解释甲\n证据甲\n问题甲<br>后半句\n### 解释乙\n证据乙\n问题乙\n> 验证步骤'}]})
  const sheet=layout(deck,0)
  const at=value=>sheet.items.find(t=>t.value===value)
  assert.deepEqual(sheet.errors,[])
  for(const [a,b] of [['01','02'],['解释甲','解释乙'],['证据甲','证据乙'],['问题甲','问题乙']])assert.equal(at(a).y,at(b).y)
  for(const [number,label,question,center] of [['01','证据甲','问题甲',320],['02','证据乙','问题乙',960]]){
    assert.equal(at(number).x,at(label).x)
    assert.equal(at(number).x,at(question).x)
    const title=at(number==='01'?'解释甲':'解释乙')
    assert.ok(Math.abs((at(number).x+title.x+3*title.size)/2-center)<.01)
  }
  assert.ok(at('后半句').y>at('问题甲').y)
  assert.equal(at('验证步骤').align,'center')
  deck.pages[0].body=deck.pages[0].body.slice(3)
  const compact=layout(deck,0)
  assert.deepEqual(compact.errors,[])
  for(const label of ['01','02','验证步骤']){
    const item=compact.items.find(t=>t.value===label)
    assert.equal(item.x,at(label).x)
    assert.ok(item.y<at(label).y)
  }
})

test('科研标题仅将标记的物种全名设为斜体',()=>{
  const title='古老多态性如何塑造 *Boechera stricta* 的基因组变异？'
  const deck=parseMarkdown(markdown(createDeck({theme:'academic',pages:[{title,body:'汇报人：葛庆宇',variant:'paper-cover'}]})))
  const nodes=layout(deck,0).items.filter(n=>n.kind==='text'&&n.bold)
  assert.equal(nodes.map(n=>n.value).join(''),title.replaceAll('*',''))
  assert.equal(nodes.flatMap(n=>n.runs??[]).filter(r=>r.italic).map(r=>r.text).join(''),'Boechera stricta')
})

test('内置模板预览可布局，切换保留内容与来源，个人模板不复制书目或正文',()=>{
  assert.equal(templates.length,5)
  for(const t of templates){
    const d=createDeck({template:t.id,pages:[{variant:t.variant,title:t.title,body:t.example}]})
    assert.deepEqual(layout(d,0).errors,[],t.name)
    assert.equal(parseMarkdown(markdown(d)).design.designRules,t.rules)
  }
  const reference={source:'仅本稿',author:'Li',journal:'Journal',year:'2025'}
  const d=createDeck({template:'literature',design:{references:[reference]},pages:[pages[0]]})
  assert.equal(d.theme,'academic')
  assert.throws(()=>applyBatch(d,{template:'general'},{scope:'page',numbers:[1]}),/整份项目/)
  const next=applyBatch(d,{template:'progress'},{scope:'all',numbers:[1]}).deck
  assert.deepEqual(next.pages,d.pages)
  assert.equal(next.design.topSource,false)
  assert.deepEqual(next.design.references,[reference])
  const saved=personalTemplate(next,'我的组会')
  assert.ok(!JSON.stringify(saved).includes('仅本稿'))
  assert.equal(saved.design.references,undefined)
  assert.equal(saved.pages,undefined)
  assert.throws(()=>createDeck({template:'missing',pages:[pages[0]]}))
})
test('模板规则仅由授权 ref 按需读取',async()=>{
  const {base,bridge,target,send,run}=host()
  bridge.focus({...base,target:{...target,design:{template:'literature',designRules:'优先短标题'}}})
  const ref=await send()
  assert.equal(JSON.parse(await run('rules',null,ref)).designPreferences,'优先短标题')
  assert.ok(!(await run('outline',null,ref)).includes('优先短标题'))
  await assert.rejects(run('rules',null,ref,'another-session'))
})
test('图文与表格斜体保留加粗与颜色，代码内星号保持原文',()=>{
  const d=createDeck({template:'literature',pages:[{title:'结果',variant:'paper-table',
    body:'| 物种 | 数量 |\n|---|---|\n| ***Boechera stricta*** | 10 |\n> *B. stricta* 的分布'}]})
  const sheet=layout(d,0)
  const run=sheet.items.find(t=>t.kind==='table').cells[1][0].runs[0][0]
  assert.ok(run.bold&&run.italic)
  assert.ok(sheet.items.some(t=>t.value?.includes('分布')&&t.runs.some(r=>r.italic)))
  assert.equal(formatExcerpt('*物种*','物种',0,2),'***物种***')
})

test('本机品牌只复用机构与品牌图，切换受全稿权限控制，删除模板不影响项目',async t=>{
  const pic={data:'data:image/png;base64,AAAA',ratio:2}
  const logo='assets/logo.png',figure='assets/figure.png'
  const d=createDeck({pages:[{title:'课程',body:'主题\n目标\n示例学院\n主讲 李某',variant:'cover',images:[{role:'logo',ref:logo},{role:'figure',ref:figure}]}],assets:{[logo]:pic,[figure]:{...pic,data:'data:image/png;base64,BBBB'}}})
  const saved=personalTemplate(d,'样例')
  assert.deepEqual(saved.design.brand,{logo,organization:'示例学院'})
  assert.deepEqual(Object.keys(saved.brandAssets),[logo])
  assert.doesNotMatch(JSON.stringify(saved),/李某|BBBB/)
  let stored
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>stored,setItem:(_,s)=>stored=s}})
  t.after(()=>{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage})
  storePersonal([saved])
  assert.equal(readPersonal()[0].id,saved.id)
  const input={template:saved.id}
  assert.throws(()=>applyBatch(d,input,{scope:'page',numbers:[1]}),/整份项目/)
  const next=applyBatch(d,input,{scope:'all',numbers:[1]}).deck
  storePersonal([])
  assert.throws(()=>applyBatch(d,input,{scope:'all',numbers:[1]}),/本机模板/)
  assert.ok(next.pages[0].body.includes('李某'))
  assert.ok(!next.pages[0].body.includes('示例学院'))
  assert.equal(parseBackup(JSON.stringify(next)).assets[logo].data,pic.data)
  const {files,text}=await projectFiles(next)
  assert.equal(files.get(parseMarkdown(text).design.brand.logo),pic.data)
  const removed=changeBrand(next,{})
  assert.deepEqual(Object.keys(removed.assets),[figure])
  assert.throws(()=>changeBrand(next,{logo:'../private.png'}))
})
test('智能体创建时仅传本机模板编号，由右栏解析',async()=>{
  const {bridge,send,run}=host()
  await send()
  const template='local-'+crypto.randomUUID()
  const result=run('create',{template,pages})
  const work=bridge.commands.take('session')
  assert.equal(work.localTemplate,template)
  bridge.commands.reply('session',work.id,'','ok')
  await result
})

test('答辩目录随章节重排和改名刷新，个人模板只保留样式与品牌',async()=>{
  const deck=createDeck({template:'defense',design:{defense:{presenter:'答辩人甲',date:'2026年',advisor:'导师乙'}},pages:[
    {variant:'defense-cover',title:'研究计划'},{variant:'defense-agenda',title:'目录'},
    {variant:'defense-section',title:'研究问题'},{variant:'defense-feasibility',title:'条件',body:'### 理论\n已有研究\n### 材料\n已收集'},
    {variant:'defense-section',title:'进度安排'},{variant:'defense-closing',title:'谢谢'}]})
  const planner=createPlanner()
  const before=planner(deck)
  assert.deepEqual(before.errors,[])
  assert.deepEqual(numbers(deck),['0.0','0.0','1.0','1.1','2.0','2.0'])
  const saved=personalTemplate(deck,'实验室')
  assert.deepEqual(saved.design.defense,{color:'206250',prefix:'part'})
  assert.doesNotMatch(JSON.stringify(saved),/答辩人甲|导师乙|2026年/)
  const all={scope:'all',numbers:[1,2,3,4,5,6]}
  const updated=applyBatch(deck,{order:[1,2,5,3,4,6],updates:[{number:5,title:'时间计划'}],design:{defense:{date:'2027年'}}},all).deck
  assert.equal(updated.design.defense.presenter,'答辩人甲')
  const logo='assets/new.png'
  const branded=applyBatch(updated,{design:{brand:{logo}}},all,{[logo]:{data:'data:image/png;base64,AAAA',ratio:4}}).deck
  assert.ok(planner(branded).sheets.every(s=>s.items.some(i=>i.asset===logo)))
  assert.throws(()=>applyBatch(updated,{design:{brand:{logo}}},all),/品牌图片/)
  const styled=applyBatch(branded,{design:{defense:{prefix:'brand'}}},all).deck
  const header=layout(styled,4).items
  assert.ok(header.some(i=>i.value==='Part 2'&&i.color==='FFFFFF'&&i.font==='Calibri'))
  assert.ok(header.some(i=>i.kind==='rect'&&i.color==='206250'&&i.y===7))
  const local={scope:'page',numbers:[5]}
  const withHeader=headerMode=>applyBatch(styled,{updates:[{number:5,headerMode}]},local).deck
  const special=withHeader('title')
  assert.equal(parseMarkdown(markdown(special)).pages[4].headerMode,'title')
  assert.ok(layout(special,4).items.some(i=>i.value==='条件'&&i.color==='FFFFFF'))
  assert.ok(!layout(withHeader('none'),4).items.some(i=>i.value==='Part 2'))
  assert.equal(applyBatch(special,{updates:[{number:5,headerMode:null}]},local).deck.pages[4].headerMode,undefined)
  assert.throws(()=>withHeader('bad'))
  assert.equal(updated.design.defense.date,'2027年')
  const next=planner(updated)
  assert.ok(next.sheets[1].items.some(i=>i.value==='1.  时间计划'))
  assert.ok(next.sheets[3].items.some(i=>i.value==='2.  研究问题'&&i.bold))
  assert.ok(next.sheets[4].items.some(i=>i.value==='Part 2'))
  assert.equal(parseMarkdown((await projectFiles(updated)).text).design.defense.date,'2027年')
  assert.throws(()=>applyBatch(deck,{design:{defense:{color:'red'}}},all))
  assert.throws(()=>applyBatch(deck,{design:{defense:{presenter:'乙'}}},{scope:'page',numbers:[1]}))
})
test('答辩分栏与原生进度表支持智能体建稿',()=>{
  const deck=createDeck({pages:[
    {title:'问题',variant:'defense-columns',body:'### 目标一\n第一项\n### 目标二\n第二项\n> 总结'},
    {title:'安排',variant:'defense-schedule',body:'| 阶段 | 内容 |\n| --- | --- |\n| 一 | 准备 |\n预期成果'}]})
  assert.equal(deck.design.template,'defense')
  assert.equal(layout(deck,0).items.some(i=>i.value==='目标二'),true)
  assert.equal(layout(deck,1).items.some(i=>i.kind==='table'),true)
})

test('答辩图下要点按组对齐，双图左侧保留全高，宽图的图注与要点分栏',()=>{
  const a='assets/a.png',b='assets/b.png'
  const assets={[a]:{data:'data:image/png;base64,AAAA',ratio:1.3},[b]:{data:'data:image/png;base64,BBBB',ratio:3}}
  const d=createDeck({template:'defense',pages:[{title:'结果',variant:'figure-pair',images:[{role:'figure',ref:a,caption:'图注'},{role:'figure',ref:b}],body:'第一组\n第二组\n第三组'}],assets})
  const rows=layout(d,0).items.filter(i=>i.value?.endsWith('组'))
  assert.ok(rows.length===3&&rows.every(i=>i.x===rows[0].x&&i.x>450))
  const access={scope:'page',numbers:[1]}
  const next=applyBatch(d,{updates:[{number:1,figureNotes:'right'}]},access).deck
  assert.equal(parseMarkdown(markdown(next)).pages[0].figureNotes,'right')
  for(const deck of [next,applyBatch(next,{updates:[{number:1,variant:'figure-top',images:[{role:'figure',ref:b,caption:'图注'}]}]},access).deck]){
    const {items,errors}=layout(deck,0)
    assert.deepEqual(errors,[])
    const caption=items.find(i=>i.value==='图注'),note=items.find(i=>i.value==='第一组')
    assert.ok(caption.x+caption.w<=note.x)
    const images=items.filter(i=>i.kind==='image')
    assert.ok(images.at(-1).y+images.at(-1).h<note.y)
    if(images.length===2)assert.ok(images[0].h>images[1].h)
  }
})

test('答辩样式按项目合并，保留单页优先级及个人模板快照',()=>{
  const deck=createDeck({template:'defense',design:{scale:{coverMargin:45,body:21}},pages:[
    {variant:'defense-cover',title:'课题'},{variant:'defense-columns',title:'问题',body:'### 目标一\n第一项\n### 目标二\n第二项'}]})
  const access={scope:'all',numbers:[1,2]}
  const next=applyBatch(deck,{design:{scale:{body:22}}},access).deck
  assert.equal(next.design.scale.coverMargin,45)
  assert.equal(next.design.scale.version,1)
  assert.equal(personalTemplate(next,'项目').design.scale.body,22)
  assert.equal(parseMarkdown(markdown(next)).design.scale.body,22)
  assert.equal(layout(next,1).items.find(n=>n.role==='body').size*.75,22)
  const small=applyBatch(next,{updates:[{number:2,textSize:16}]},access).deck
  assert.ok(layout(small,1).findings.some(f=>f.page===2&&f.code==='BODY_SMALL'&&f.actual===16))
  for(const scale of [{version:2},{body:0},{fake:22},{caption:'18'}]){
    assert.throws(()=>applyBatch(next,{design:{scale}},access))
  }
  assert.throws(()=>applyBatch(next,{design:{scale:{body:22}}},{scope:'page',numbers:[2]}))
})

test('样式统计只读取本轮授权页，不消耗提交机会',async()=>{
  const {bridge,target,base,send,run}=host()
  bridge.focus({...base,target})
  const ref=await send()
  await assert.rejects(run('styles',{pages:[1]},ref))
  const pending=run('styles',{pages:[5]},ref)
  const {answer}=bridge.focus(base)
  assert.deepEqual(answer.auditPages,[5])
  bridge.commands.reply('session',answer.receipt,'',JSON.stringify({pages:1,issues:[]}))
  assert.equal(JSON.parse(await pending).pages,1)
  assert.equal(JSON.parse(await run('status',undefined,ref)).submitted,false)
})

test('短尾行保留英文词组、空格和局部强调',()=>{
  const lines=richLines('筛选最优模型以重建最可能的 **HHS** 路径',485,30,undefined,{})
  assert.equal(lines.at(-1).value,'HHS 路径')
  assert.equal(lines.at(-1).runs[0].bold,true)
})

test('统计按页去重并且不包含正文，图片计算裁切后的有效分辨率',()=>{
  const sheet={items:[1,2].map(()=>({kind:'text',role:'body',size:28,value:'私人原文'})),errors:[],findings:[]}
  const report=styleReport([2,5],()=>sheet)
  assert.equal(report.distribution['body:21'],2)
  assert.ok(!JSON.stringify(report).includes('私人原文'))
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
  const [pic]=imageReport([{kind:'image',role:'figure',data,w:48,h:48,crop:{size:.5,sizeY:1}}])
  assert.equal(pic.ppi,1)
  assert.equal(pic.warning,'LOW_RESOLUTION')
})

test('预检按原授权校验，不能消耗正式提交或突破范围',async()=>{
  const {bridge,target,base,send,run}=host()
  bridge.focus({...base,target})
  const ref=await send()
  const summary=JSON.parse(await run('read',{pages:[5],compact:true},ref))[0]
  assert.equal(summary.number,5)
  assert.equal(summary.notes,undefined)
  assert.equal(summary.body,undefined)
  const updates=[{number:5,title:'测试'}]
  await assert.rejects(run('preview',{number:5,updates:[...updates,{number:1,title:'越权'}]},ref))
  for(let i=0;i<2;i++){
    const pending=run('preview',{number:5,updates,compact:true},ref)
    const {answer}=bridge.focus(base)
    assert.equal(answer.compact,true)
    assert.deepEqual(answer.batch.updates,updates)
    bridge.commands.reply('session',answer.receipt,'',JSON.stringify({checked:[5]}))
    assert.deepEqual(JSON.parse(await pending).checked,[5])
  }
  const pending=run('batch',{updates},ref)
  const {answer}=bridge.focus(base)
  bridge.commands.reply('session',answer.receipt,'','saved')
  assert.equal(await pending,'saved')
})
test('双竖图可并排置左，按角色定位不能猜测重复元素',()=>{
  const images=['a','b'].map(name=>({role:'figure',ref:'assets/'+name+'.png',caption:'补图 '+name+' 读段比对至另一物种组装',source:'Author et al., 2026, Journal, Fig. S10'}))
  const deck=createDeck({theme:'academic',pages:[{title:'比较',variant:'figure-left',images,body:'两项证据\n分组核对'}]})
  deck.assets=Object.fromEntries(images.map(({ref})=>[ref,{data:'test',ratio:.31}]))
  const sheet=layout(deck,0)
  assert.deepEqual(sheet.errors,[])
  const pics=sheet.items.filter(n=>n.role==='figure')
  assert.equal(pics.length,2)
  assert.ok(pics[0].x+pics[0].w<pics[1].x&&pics[1].x+pics[1].w<sheet.items.find(n=>n.role==='body').x)
  const apply=patch=>applyBatch(deck,{updates:[{number:1,elements:[patch]}]},{scope:'all',numbers:[1]})
  assert.throws(()=>apply({role:'figure',x:50}),/ordinal/)
  assert.equal(layout(apply({role:'figure',ordinal:1,x:50}).deck,0).items.find(n=>n.role==='figure').x,50)
})

test('学术章节序号与标题同行，分组标题不占用项目符号',()=>{
  const deck=createDeck({theme:'academic',pages:[
    {title:'方法与结果',variant:'divider',body:'PART 02'},
    {title:'分组',layout:'points',body:'### 观察\n- 证据甲\n### 判断\n- 证据乙'}
  ]})
  const divider=layout(deck,0).items
  assert.ok(divider.some(n=>n.value==='2 方法与结果'))
  assert.ok(!divider.some(n=>n.value==='PART 02'))
  const items=layout(deck,1).items
  assert.equal(items.filter(n=>n.shape==='circle').length,2)
  assert.ok(items.find(n=>n.value==='观察').x<items.find(n=>n.value==='证据甲').x)
})

test('学术目录按章并排显示问题，普通目录保留原文',()=>{
  const deck=createDeck({theme:'academic',pages:[
    {title:'目录',variant:'agenda',body:'1 背景 :: 为什么？\n2 方法与结果 :: 如何验证？\n3 讨论 :: 有何局限？'},
    {title:'目录',variant:'agenda',body:'研究背景\n讨论'}
  ]})
  const sheet=layout(deck,0)
  assert.deepEqual(sheet.errors,[])
  const get=v=>sheet.items.find(n=>n.value===v)
  assert.ok(!sheet.items.some(n=>n.kind==='rect'&&n.w>900&&n.h<3))
  const a=get('2 方法与结果'),b=get('如何验证？')
  assert.ok(a.x+a.w<b.x&&Math.abs(a.y+a.h/2-b.y-b.h/2)<1)
  assert.ok(layout(deck,1).items.some(n=>n.value==='研究背景'))
})

test('学术文献列表独立编号，续行对齐作者，普通要点仍有圆点',()=>{
  const deck=createDeck({name:'文献',theme:'academic',pages:[{title:'参考文献',body:'[1] Gómez-Ramos et al. PNAS 123(33): e2604805123 (2026). doi:10.1073/pnas.2604805123\n[2] Lowry & Willis. PLoS Biol.',layout:'points',textSize:22}]})
  const sheet=createPlanner()(deck).sheets[0]
  assert.deepEqual(sheet.errors,[])
  const items=sheet.items.filter(x=>x.kind==='text')
  assert.equal(items.find(x=>x.value==='[1]').x,items.find(x=>x.value==='[2]').x)
  assert.equal(items.find(x=>x.value.startsWith('Gómez')).x,items.find(x=>x.value.startsWith('doi:')).x)
  assert.ok(!sheet.items.some(x=>x.shape==='circle'))
  deck.pages[0].body='第一项\n第二项'
  assert.ok(createPlanner()(deck).sheets[0].items.some(x=>x.shape==='circle'))
})

test('参考文献利用西文字宽，期刊与孤行年份一起换行',()=>{
  const body='[1] Gómez-Ramos, I., Sánchez-Villegas, R., Mohan, A. V., et al. Chromosomal inversions accelerate genetic evolution and drive ecological speciation across an island gradient. *PNAS* **123**, e2604805123 (2026).'
  const deck=createDeck({theme:'academic',pages:[{title:'参考文献',layout:'points',body,textSize:19}]})
  const sheet=layout(deck,0)
  assert.deepEqual(sheet.errors,[])
  const lines=sheet.items.filter(item=>item.role==='body'&&item.value!=='[1]')
  assert.ok(lines[0].value.length>85)
  assert.match(lines.at(-1).value,/PNAS 123, e2604805123 \(2026\)\./)
})

test('学术纯文字页整体内收，保留分组缩进和参考文献左边界',()=>{
  const deck=createDeck({theme:'academic',pages:[
    {title:'问题',layout:'points',body:'### 理论预期\n- 第一条\n- 第二条'},
    {title:'文献',layout:'points',body:'[1] Example'}
  ]})
  const a=layout(deck,0),b=layout(deck,1)
  const x=(sheet,value)=>sheet.items.find(item=>item.value===value).x
  assert.deepEqual(a.errors,[])
  assert.ok(x(a,'理论预期')>x(b,'[1]'))
  assert.ok(x(a,'第一条')>x(a,'理论预期'))
  assert.equal(x(a,'第一条'),x(a,'第二条'))
})

test('图片检查按版式用途分级，不把标识及表头图标当作科研结果图',()=>{
  const items=['figure','resource','illustration','logo','icon','background'].map(usage=>({
    kind:'image',role:'figure',usage,x:0,y:0,w:80,h:40,data:'',id:usage}))
  assert.deepEqual(inspectLayout(1,items).map(i=>[i.code,i.level]),[
    ['SMALL_FIGURE','warning'],['SMALL_RESOURCE','suggestion'],['SMALL_ILLUSTRATION','suggestion']])
  assert.deepEqual(imageReport(items).map(i=>i.usage),['figure','resource','illustration'])
})

test('DSH 读页包含隐藏、图表和动画配置，不携带素材',async()=>{
  const {bridge,base,target,send,run}=host()
  const extra={hidden:true,chart:{type:'line'},animations:[{target:'text-1',effect:'fade',trigger:'click',duration:0.5}],headerTracking:0}
  const page=textOf({...target.page,...extra,picture:'private'})
  assert.ok(!('picture' in page))
  Object.assign(target.snapshots[0],page)
  bridge.focus({...base,target})
  const ref=await send()
  const [row]=JSON.parse(await run('read',{pages:[5],fields:Object.keys(extra)},ref))
  assert.equal(row.chart.type,'line')
  assert.equal(row.animations[0].effect,'fade')
  assert.equal(row.hidden,true)
  assert.equal(row.headerTracking,0)
  assert.equal(row.body,undefined)
})

test('能力发现不要求关联，元素查询仅授权页且可分页',async()=>{
  const {bridge,base,send,run,target}=host()
  const caps=JSON.parse(await run('capabilities'))
  assert.ok(caps.actions.includes('elements')&&caps.help.includes('chart')&&caps.help.includes('timeline'))
  bridge.focus({...base,target})
  const ref=await send()
  await assert.rejects(run('elements',{number:1},ref))
  await assert.rejects(run('elements',{number:5,offset:-1},ref))
  const items=Array.from({length:61},(_,i)=>({id:'i'+i,kind:'image',data:'private'}))
  items[0]={kind:'chart',id:'c',series:[{},{}],labels:['a']}
  const report=elementReport(items,[{target:'c',effect:'fade',build:'series'}],0)
  assert.equal(report.timeline.length,2)
  assert.equal(report.nextOffset,60)
  assert.equal(elementReport(items,[],60).elements.length,1)
  assert.ok(!JSON.stringify(report).includes('private'))
})

test('audit 严格限制授权页与导出格式，检查不消耗提交机会',async()=>{
  const {bridge,target,base,send,run}=host()
  bridge.focus({...base,target})
  const ref=await send()
  await assert.rejects(run('audit',{pages:[1]},ref))
  await assert.rejects(run('audit',{format:'exe'},ref))
  for(const invalid of [{story:'yes'},{rehearsal:1},{story:false},{story:true,format:'pdf'},{story:true,pages:[1]},{rehearsal:true,pages:[1]}])
    await assert.rejects(run('audit',invalid,ref))
  await assert.rejects(run('styles',{story:true},ref))
  const focused=run('audit',{story:true,rehearsal:true},ref)
  const request=bridge.focus(base).answer
  assert.deepEqual(request.auditPages,selected.numbers)
  assert.equal(request.story,true);assert.equal(request.rehearsal,true)
  bridge.commands.reply('session',request.receipt,'','{"issues":[]}')
  await assert.rejects(focused,/右栏尚未支持/)
  const pending=run('audit',{format:'pdf'},ref)
  const {answer}=bridge.focus(base)
  assert.deepEqual(answer.auditPages,selected.numbers)
  assert.equal(answer.auditFormat,'pdf')
  bridge.commands.reply('session',answer.receipt,'','{"issues":[]}')
  assert.deepEqual(JSON.parse(await pending).issues,[])
  assert.equal(JSON.parse(await run('status',undefined,ref)).submitted,false)
})
