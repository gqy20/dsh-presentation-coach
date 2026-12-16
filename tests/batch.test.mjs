import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({stdin:{contents:[
  "export * from './src/studio/layout'",
  "export * from './src/studio/batch'",
  "export * from './src/studio/workspace-files'",
  "export * from './src/studio/model'",
  "export * from './src/studio/agent'"
].join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {layout,markdown,parseMarkdown,createDeck,creationReceipt,applyBatch,checkDeck,pageRange,fromWorkspace,SlideBridge,checkpoint,project}=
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
  assert.deepEqual(JSON.parse(creationReceipt(deck,'saved')),{state:'saved',total:2,notes:1,theme:'jade',layoutErrors:0,initialVersion:true,next:'done'})
  assert.deepEqual(JSON.parse(creationReceipt(deck,'pending')),{state:'pending',total:2,notes:1,theme:'jade',layoutErrors:0,initialVersion:false,next:'wait_user'})
  for(const conflict of [{layout:'compare',variant:'columns'},{variant:'unknown'},{layout:'flow',course:{kind:'columns',images:[]}}])
    assert.throws(()=>createDeck({pages:[{...content,...conflict}]}),/新页/)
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

test('未开右栏也能由用户会话打开和新建，回执不能跨会话领取或重复提交',async()=>{
  const {bridge,run,send}=host()
  await assert.rejects(run('create',{pages}))
  await send()
  for(const action of ['open','create']){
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
  const design={direction:'auto',share:60,bullets:false,align:'center'}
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
  assert.ok(cover.find(x=>x.kind==='image').y<title.y&&title.y<cover.find(x=>x.value==='姓名 日期').y)
  const fig=d=>layout(d,1).items.find(x=>x.kind==='image')
  const text=d=>layout(d,1).items.find(x=>x.value==='发现')
  assert.ok(fig(deck).x+fig(deck).w<=text(deck).x)
  assert.equal(text(deck).align,'center')
  assert.ok(!layout(deck,1).items.some(x=>x.value==='◆'))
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
