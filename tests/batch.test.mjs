import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({stdin:{contents:[
  "export * from './src/studio/batch'",
  "export * from './src/studio/workspace-files'",
  "export * from './src/studio/model'",
  "export * from './src/studio/agent'"
].join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {createDeck,applyBatch,checkDeck,pageRange,fromWorkspace,SlideBridge,checkpoint,project}=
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
  return {base,bridge,target,send,run}
}
test('导出需要整稿授权和本轮读取，回执绑定当前会话',async()=>{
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
  await assert.rejects(exportFile(ref),/读取/)
  await run('outline',null,ref)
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
  bridge.commands.reply('session',answer.receipt,'校验失败')
  await assert.rejects(pending,/校验失败/)
  const retry=run('batch',{updates},ref)
  bridge.commands.reply('session',bridge.focus(base).answer.receipt,'','已保存')
  assert.equal(await retry,'已保存')
  await assert.rejects(run('batch',{updates},ref))
  bridge.focus({...base,target:{...target,scope:'page',snapshots:undefined}})
  await assert.rejects(run('read',[5],ref))
})
