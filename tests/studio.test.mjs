import {test} from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

async function moduleOf(path) {
  const {outputFiles}=await build({entryPoints:['src/'+path+'.ts'],bundle:true,platform:'node',format:'esm',write:false})
  return import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
}
const model={...await moduleOf('studio/model'),...await moduleOf('studio/rehearsal')}
const {problems,layout,createPlanner,draftPlanner}=await moduleOf('studio/layout')
const {ZipArchive}=await moduleOf('pptx/zip')
const {SlideBridge}=await moduleOf('studio/agent')
const {renderPptx}=await import(pathToFileURL(resolve('workspace-assets/studio.js')).href)
function example(){
  return {name:'观测手册',theme:'jade',pages:[
    {...model.blank('光照记录','cover'),body:'实验记录',notes:'先说明观测时间。'},
    {...model.blank('比较两个时段','compare'),body:'清晨：A & B\n午后：C < D',notes:'第一句\n第二句',source:'记录表 2'}]}
}


test('学术对照页标题与正文页对齐，保留局部强调与代码，不重复列表标记',()=>{
  const deck=example()
  const texts=()=>layout(deck,1).items.filter(item=>item.kind==='text')
  assert.ok(texts().some(item=>item.value==='1.2'))
  deck.theme='academic'
  const page=deck.pages[1]
  page.body='**清晨**　使用 `A`\n**午后：**发现 **差异**'
  const compare=texts()
  assert.ok(!compare.some(item=>/1\.2|\*\*|`/.test(item.value)))
  assert.ok(compare.some(item=>item.runs?.some(run=>run.text==='差异'&&run.bold)))
  assert.ok(compare.some(item=>item.runs?.some(run=>run.text==='A'&&run.font)))
  page.layout='points'
  page.body='- **发现**\n02 观察\n3. 结论\n10 mg\n-5 度'
  const points=texts()
  assert.deepEqual(points[0],compare[0])
  assert.deepEqual(points.slice(1,8).map(item=>item.value),['发现','02','观察','3','结论','10 mg','-5 度'])
  assert.equal(layout(deck,1).items.filter(item=>item.shape==='circle').length,3)
  deck.theme='jade'
  assert.ok(texts().some(item=>item.value==='发现'&&item.runs[0].bold))
})

test('项目字体与段距随源稿和版本保留，单页覆盖优先',()=>{
  const draft=model.empty()
  draft.pages=[{...model.blank('正文','points'),body:'第一段\n第二段'}]
  const styled={...draft,defaultFont:'Georgia',defaultGap:0}
  const restored=model.parseMarkdown(model.markdown(styled))
  assert.equal(restored.defaultFont,'Georgia')
  assert.equal(restored.defaultGap,0)
  const body=deck=>layout(deck,0).items.filter(item=>item.kind==='text'&&item.value.includes('段'))
  assert.equal(body(restored)[0].font,'Georgia')
  const override={...styled,pages:[{...styled.pages[0],font:'Arial',paragraphGap:24}]}
  assert.equal(body(override)[0].font,'Arial')
  assert.ok(body(override)[1].y-body(override)[0].y>body(styled)[1].y-body(styled)[0].y)
  assert.equal(model.checkpoint({draft:styled,versions:[{deck:draft}]},'排版').versions.length,2)
  assert.throws(()=>model.parseBackup(JSON.stringify({...draft,defaultGap:-1})))
})

test('编辑仅重排变化页，并在节号、页码、主题和页脚变化时刷新',()=>{
  const plan=createPlanner()
  const d=example()
  const before=plan(d)
  const changed={...d,pages:[{...d.pages[0],title:'新标题'},d.pages[1]]}
  const next=plan(changed)
  assert.equal(next.sheets[1],before.sheets[1])
  assert.notEqual(next.sheets[0],before.sheets[0])
  assert.equal(plan(changed).sheets[0],next.sheets[0])
  for(const variant of [
    {...changed,pages:[{...changed.pages[0],section:'3.1'},d.pages[1]]},
    {...changed,pages:[d.pages[1],changed.pages[0]]},
    {...changed,pages:[...changed.pages,model.blank('续页')]},
    {...changed,theme:'indigo'}, {...changed,name:'另一份报告'},
    {...changed,pages:[changed.pages[0],{...d.pages[1],body:'只有一行'}]}
  ]){
    const result=plan(variant)
    assert.deepEqual(result.errors,problems(variant))
    assert.deepEqual(result.sheets,variant.pages.map((_,i)=>layout(variant,i)))
  }
})
test('讲稿修改、新增配图会生成独立试讲版本，原快照不跟随草稿',()=>{
  const d=example()
  const p=model.checkpoint(model.project(d),'试讲')
  assert.equal(model.checkpoint({...p,draft:structuredClone(d)},'再次试讲').versions.length,1)
  const old=model.bind(p)
  const edited=model.changePage(d,d.pages[1],[{...d.pages[1],notes:'修改后的备注'}])
  const next=model.checkpoint({...p,draft:edited},'试讲')
  assert.notEqual(model.bind(next).version,old.version)
  assert.equal(next.versions[1].deck.pages[1].notes,d.pages[1].notes)
  const picture={ratio:1,data:'data:image/png;base64,AA=='}
  const changed=model.changePage(edited,edited.pages[1],[{...edited.pages[1],picture}])
  assert.equal(model.checkpoint({...next,draft:changed},'添加配图').versions.length,3)
  assert.deepEqual(model.parseBackup(JSON.stringify(edited)),edited)
})


test('自动编辑、翻页、主题与排序不触发全量重排，手动重排和导出刷新每一页',()=>{
  const calls=[]
  const plan=draftPlanner((deck,i,section)=>{calls.push(i);return layout(deck,i,section)})
  const d=example()
  d.pages.push({...model.blank('数据'),body:'说明'})
  assert.deepEqual(plan(d,1).results.map(x=>x.pending),[true,false,true])
  assert.deepEqual(calls.splice(0),[1])
  plan(d,1,true)
  assert.deepEqual(calls.splice(0),[0,1,2])
  const themed={...d,theme:'indigo',name:'第二稿'}
  const partial=plan(themed,1)
  assert.deepEqual(calls.splice(0),[1])
  assert.equal(partial.results[0].pending,true)
  plan(themed,0)
  assert.deepEqual(calls.splice(0),[0])
  const moved={...themed,pages:[...themed.pages].reverse()}
  plan(moved,0)
  assert.deepEqual(calls.splice(0),[0])
  const full=plan(moved,0,true)
  assert.deepEqual(calls.splice(0),[0,1,2])
  assert.deepEqual(full.results.map(r=>r.sheet),moved.pages.map((_,i)=>layout(moved,i)))
  assert.deepEqual(full.errors,problems(moved))
  plan(moved,0)
  assert.equal(calls.length,0)
})
test('不沿用过期排版检查，导出时拦截未访问页的新错误',async()=>{
  const plan=draftPlanner(), d=example()
  plan(d,0,true)
  const invalid={...d,pages:[d.pages[0],{...d.pages[1],title:''}]}
  assert.deepEqual(plan(invalid,0).errors,[])
  assert.equal(plan(invalid,0).results[1].pending,true)
  assert.match(plan(invalid,0,true).errors[0],/第 2 页/)
  await assert.rejects(renderPptx(invalid),/第 2 页/)
})
test('Markdown 关联只读导入，更新保留未变化页面及其片号，损坏时拒绝替换',async()=>{
  const {readSource,lastSourceEdit}=await moduleOf('studio/source')
  let raw=model.markdown(example())
  const files=[{name:'draft.md',getFile:async()=>new File([raw],'draft.md')}]
  const one=await readSource(files)
  assert.equal(await readSource(files,one),one)
  raw=raw.replace('光照记录','早晨记录')
  const two=await readSource(files,one)
  assert.equal(two.deck.pages[0].title,'早晨记录')
  assert.equal(two.deck.pages[0].id,one.deck.pages[0].id)
  assert.equal(two.deck.pages[1],one.deck.pages[1])
  assert.equal(lastSourceEdit(one.deck,two.deck),one.deck.pages[0].id)
  assert.equal(lastSourceEdit(two.deck,{...two.deck,pages:[...two.deck.pages].reverse()}),undefined)
  const changed=two.deck.pages.map(page=>({...page,notes:'新讲稿'}))
  assert.equal(lastSourceEdit(two.deck,{...two.deck,pages:changed}),changed[1].id)
  raw=''
  await assert.rejects(readSource(files,two),/没有识别/)
  assert.equal(two.deck.pages[0].title,'早晨记录')
  await assert.rejects(readSource([...files,...files]),/同时选择/)
})

test('无片号源稿同时改名重排时按内容匹配，冲突时不迁移旧记录',async()=>{
  const {readSource}=await moduleOf('studio/source')
  let raw='## 观察\n- A\n## 结论\n- B'
  const files=[{name:'draft.md',getFile:async()=>new File([raw],'draft.md')}]
  const initial=await readSource(files)
  const [a,b]=initial.deck.pages
  raw='## 新结论\n- B\n## 新观察\n- A'
  const moved=await readSource(files,initial)
  assert.deepEqual(moved.deck.pages.map(p=>p.id),[b.id,a.id])
  assert.equal(moved.needsReview,false)
  for(const text of ['## 观察\n- B\n## 结论\n- A','## 同名\n- A\n## 同名\n- A','## 未知\n- C']){
    raw=text
    const conflict=await readSource(files,initial)
    assert.ok(conflict.needsReview)
    assert.ok(conflict.deck.pages.every(p=>p.id!==a.id&&p.id!==b.id))
  }
  raw='## 观察\n- A'
  assert.ok((await readSource(files,initial)).needsReview)
})
test('课程正文和讲稿要连续两次一致，临时空文件与交错写入不会被采用',async()=>{
  const {readSource,readStableSource}=await moduleOf('studio/source')
  const original='<!-- L1-P01 S1 points | 1min | 来源: 示例 -->\n# 原标题\n正文'
  let slides=original, notes='### 片1 <!-- L1-P01 -->\n原讲稿'
  const files=[
    {name:'slides.md',getFile:async()=>new File([slides],'slides.md')},
    {name:'script.md',getFile:async()=>new File([notes],'script.md')},
  ]
  const base=await readSource(files)
  slides=''
  assert.equal(await readStableSource(files,base,async()=>{slides=original.replace('原标题','新标题')}),undefined)
  assert.equal(await readStableSource(files,base,async()=>{notes=notes.replace('原讲稿','新讲稿')}),undefined)
  const stable=await readStableSource(files,base,async()=>{})
  assert.equal(stable.deck.pages[0].title,'新标题')
  assert.equal(stable.deck.pages[0].notes,'新讲稿')
  assert.equal(stable.deck.pages[0].id,base.deck.pages[0].id)
  notes=''
  assert.equal((await readStableSource(files,stable,async()=>{})).deck.pages[0].notes,'')
})

test('源文件改名或恢复授权后可沿用片号，人工映射不能重复使用旧片号',async()=>{
  const {readSource,readStableSource,mapSourcePages}=await moduleOf('studio/source')
  const initial='## 首页\n- 原文\n## 结论\n- 稳定内容'
  const unavailable=[{name:'原稿.md',getFile:async()=>{throw new DOMException('权限丢失','NotAllowedError')}}]
  const base=await readSource([{name:'原稿.md',getFile:async()=>new File([initial],'原稿.md')}])
  await assert.rejects(readStableSource(unavailable,base),{name:'NotAllowedError'})
  let raw=initial
  const reselected=[{name:'改名.md',getFile:async()=>new File([raw],'改名.md')}]
  const restored=await readStableSource(reselected,base)
  assert.equal(restored.files,reselected)
  assert.equal(restored.deck,base.deck)
  raw='## 新页甲\n- 新内容甲\n## 新页乙\n- 新内容乙'
  const changed=await readStableSource(reselected,restored,async()=>{})
  const [first,second]=changed.unmatched.incoming
  const [prior]=changed.unmatched.prior
  assert.throws(()=>mapSourcePages(changed,new Map([[first,prior],[second,prior]])),/只能关联/)
  assert.deepEqual(mapSourcePages(changed,new Map([[second,prior]])).deck.pages.map(page=>page.id),[first,prior])
  assert.equal(changed.deck.pages[1].id,second)
})
test('本地改稿只创建候选，保留原稿，其他指令不自动请求模型',()=>{
  const page=example().pages[1]
  const [edited]=model.localEdit(page,'把标题改成「测试修改」')
  assert.equal(edited.title,'测试修改')
  assert.equal(page.title,'比较两个时段')
  assert.equal(model.localEdit(page,'时长设为 2 分钟')[0].seconds,120)
  assert.equal(model.localEdit(page,'拆成两页').length,2)
  assert.equal(model.localEdit(page,'帮我重写整个文档'),undefined)
  assert.throws(()=>model.localEdit(page,'时长设为 0 秒'))
})
test('Markdown 和项目文件保留片号、文本、来源、讲稿与主题',()=>{
  const d=example()
  d.pages[1].notes+='。\n## 备注里的标题\n---'
  assert.deepEqual(model.parseMarkdown(model.markdown(d)),d)
  assert.deepEqual(model.parseBackup(JSON.stringify(d)),d)
  d.pages[1].id=d.pages[0].id
  assert.throws(()=>model.parseBackup(JSON.stringify(d)),/重复/)
  assert.throws(()=>model.parseMarkdown('无标题'),/没有识别/)
})
test('全稿页脚控制预览、重排与导出，旧项目沿用原样式',async()=>{
  const deck=example()
  const plan=createPlanner()
  const inspect=draftPlanner()
  const previous=model.checkpoint(model.project(deck),'旧稿')
  assert.equal(model.footerOf(deck),'ruled')
  assert.equal(model.empty().footer,'page')
  inspect(deck,0,true)
  for(const footer of ['page','source','ruled','none']){
    const draft={...deck,footer}
    const sheet=plan(draft).sheets[1]
    assert.deepEqual(sheet,layout(draft,1))
    assert.deepEqual(inspect(draft,1).results[1].sheet,sheet)
    assert.equal(sheet.items.some(item=>item.kind==='rect'&&item.y===637),footer==='ruled')
    const xml=await ZipArchive.open(await renderPptx(draft)).text('ppt/slides/slide2.xml')
    assert.equal(xml.includes('记录表 2'),['source','ruled'].includes(footer))
    assert.equal(xml.includes('<a:t>2</a:t>'),footer==='page')
    assert.equal(xml.includes('02 / 02'),['source','ruled'].includes(footer))
    assert.deepEqual(model.parseMarkdown(model.markdown(draft)),draft)
    assert.deepEqual(model.parseBackup(JSON.stringify(draft)),draft)
    assert.equal(model.checkpoint({...previous,draft},'改页脚').versions.length,footer==='ruled'?1:2)
  }
  assert.throws(()=>model.parseBackup(JSON.stringify({...deck,footer:'bad'})),/页脚/)
})
test('课程保留围栏中的分隔线和通配符，讲稿不带下一节标题，海报使用讲稿标题',()=>{
  const slides=['<!-- L9-P39 S2 editor | 1min | 来源: 示例 -->','## 3.1 规则','```text','---','paths:', '  - "analysis/**/*.py"','---','- 保留种子','```','---',
    '<!-- L9-P44 S3 supplied | 1min | 来源: 手册 -->','![二维码](assets/code.png)'].join('\r\n')
  const script='### 片1｜规则 <!-- L9-P39 -->\n说明\n---\n## S3 总结\n### 片2｜手册（1 min｜累计 1:00–2:00） <!-- L9-P44 -->\n讨论'
  const deck=model.fromCourse(slides,script)
  assert.equal(deck.pages.length,2)
  assert.equal(deck.pages[0].body,'```text\n---\npaths:\n  - "analysis/**/*.py"\n---\n- 保留种子\n```')
  assert.equal(deck.pages[0].notes,'说明')
  assert.equal(deck.pages[1].title,'手册')
  assert.equal(model.fromCourse(slides,'').pages[1].title,'二维码')
})
test('按稳定片号配对课程源文件，不依赖当前放映页码',()=>{
  const d=model.fromCourse('<!-- L10-P76 S1 spread | 1.25min | 来源: 表 1 -->\n## 结果\n实验<br>记录\n---\n<!-- L10-P02 S1 plate | 1min | 来源: 表 2 -->\n## 条件',
    '### 片1｜条件 <!-- L10-P02 -->\n- 另一页\n### 片2｜结果 <!-- L10-P76 -->\n- **观察** 差异\n> 备查 私人备注')
  assert.deepEqual(d.pages.map(o=>o.notes),['观察 差异','另一页'])
  assert.equal(d.pages[0].seconds,75)
  assert.equal(d.pages[0].body,'实验\n记录')
})
test('重排、拆分、旧版试讲和同名项目相互隔离',()=>{
  const d=example(), p=model.checkpoint(model.project(d),'试讲'), r={studio:model.bind(p),lines:[{page:2,text:'原话'}]}
  const changed=model.changePage(d,d.pages[1],model.splitPage(d.pages[1]))
  const next=model.checkpoint({...p,draft:{...changed,pages:changed.pages.reverse()}},'拆页')
  assert.equal(p.versions[0].deck.pages.length,2)
  assert.equal(next.versions.length,2)
  assert.equal(model.feedback(r,p.id,next.draft.pages[1].id)[0].text,'原话')
  assert.deepEqual(model.feedback(r,p.id,next.draft.pages[0].id),[])
  assert.deepEqual(model.feedback(r,model.project(d).id,d.pages[1].id),[])
  assert.deepEqual(model.feedback({lines:r.lines},p.id,d.pages[1].id),[])
})
test('未核查、冲突和无引文的论断不会变成改稿依据',()=>{
  const c={text:'A',evidence:[{id:'R1',quote:'原文'}]}
  assert.deepEqual(model.suggestions([{checks:[{...c,status:'partial'},{...c,status:'contradicts'},{...c,status:'supports',evidence:[]}]}]),[])
  assert.equal(model.suggestions([{checks:[{...c,status:'supports'}]}])[0].text,'A')
})
test('版面检查阻止空标题、过长正文、缺图或对照项不齐的导出',async()=>{
  const d=example()
  assert.deepEqual(problems(d),[])
  for(const item of [{title:''},{layout:'figure'},{body:'单行'},{body:'测试'.repeat(600)+'\n对照'}]){
    const bad={...d,pages:[{...d.pages[1],...item}]}
    assert.ok(problems(bad).length)
    await assert.rejects(renderPptx(bad),/第 1 页/)
  }
  assert.ok(layout(d,0).items.every(x=>x.x+x.w<=1280 && x.y+x.h<=720))
})
test('PDF 转换用的临时演示文稿不包含讲稿，后续 PPTX 导出仍保留讲稿',async()=>{
  const deck=example()
  const {sheets}=createPlanner()(deck)
  const copy=ZipArchive.open(await renderPptx(deck,sheets,false))
  assert.match(await copy.text('ppt/slides/slide1.xml'),/光照记录/)
  for(const path of copy.paths.filter(path=>path.endsWith('.xml'))){
    assert.doesNotMatch(await copy.text(path),/先说明观测时间|第一句|第二句/)
  }
  const normal=ZipArchive.open(await renderPptx(deck,sheets))
  assert.match(await normal.text('ppt/notesSlides/notesSlide1.xml'),/先说明观测时间/)
})

test('导出使用真实 PPTX 文本和备注，特殊字符转义，插图进入媒体包',async()=>{
  const d=example()
  d.pages.push({...model.blank('图片','figure'),picture:{ratio:1,data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGBbnRc7QAAAABJRU5ErkJggg=='}})
  const zip=ZipArchive.open(await renderPptx(d))
  const xml=await zip.text('ppt/slides/slide2.xml')
  assert.match(xml,/A &amp; B/)
  assert.match(xml,/C &lt; D/)
  const notes=await zip.text('ppt/notesSlides/notesSlide2.xml')
  assert.match(notes,/第一句/)
  assert.match(notes,/第二句/)
  assert.match(await zip.text('ppt/slides/slide3.xml'),/<p:pic>/)
})

test('节号与片号分开，增删、拆分、重排、章节边界和手动覆盖',()=>{
  const a=model.blank('问题'),b=model.blank('结论'),c={...model.blank('下一章'),chapter:true}
  const d={name:'汇报',theme:'jade',pages:[a,b,c]}
  assert.deepEqual(model.numbers(d),['1.1','1.2','2.1'])
  const copy=model.continuation(b,true)
  const more={...d,pages:[a,b,copy,c]}
  assert.deepEqual(model.numbers(more),['1.1','1.2','1.2','2.1'])
  assert.deepEqual(model.numbers({...d,pages:[copy,b,c,a]}),['1.1','1.1','2.1','2.2'])
  assert.deepEqual(model.parseMarkdown(model.markdown(more)),more)
  const custom=model.parseMarkdown('# 演示\n## 2.3 试讲\n- 一\n- 二\n## 2.3 核查')
  assert.equal(custom.pages[0].title,'试讲')
  assert.deepEqual(model.numbers(custom),['2.3','2.3'])
  const split=model.splitPage(custom.pages[0])
  assert.ok(split.every(p=>p.section==='2.3'))
  assert.equal(layout(custom,0).items.filter(n=>n.value==='2.3').length,1)
  assert.deepEqual(model.parseMarkdown(model.markdown(custom)),custom)
  assert.deepEqual(model.numbers(model.parseBackup(JSON.stringify(custom))),['2.3','2.3'])
  assert.ok(problems({...d,pages:[{...a,section:'3.'}]}).some(x=>x.includes('编号')))
})
test('预览与导出共用左上节号，不覆盖右下页码和讲稿',async()=>{
  const d=example()
  d.pages[1].section='2.3'
  const xml=ZipArchive.open(await renderPptx(d))
  for(const [i,section] of ['1.1','2.3'].entries()){
    const lbl=layout(d,i).items.find(x=>x.value===section)
    assert.ok(lbl.x<140 && lbl.y<100)
    const content=await xml.text('ppt/slides/slide'+(i+1)+'.xml')
    assert.equal(content.split('<a:t>'+section+'</a:t>').length,2)
    assert.ok(content.includes('0'+(i+1)+' / 02'))
  }
})

function bridgeFixture(logger){
  const bridge=new SlideBridge(logger), hooks={},registered={}
  bridge.install({on:(event,fn)=>{hooks[event]=fn},tools:{register:t=>registered.tool=t,guard:g=>registered.guard=g}})
  const target={project:'project1',revision:'rev1',name:'测试汇报',pageId:'pg-a',index:0,total:2,section:'2.3',
    page:example().pages[1],hasPicture:false,source:'表 2'}
  const base={sessionId:'sessionA',token:crypto.randomUUID()}
  const focus=(override={})=>bridge.focus({...base,target:{...target,...override}})
  const agent=id=>({session:{header:{id}}})
  const entry=(id='msg',session=base.sessionId)=>({agent:agent(session),message:{id,source:{kind:'user'}}})
  const queue=(ev=entry())=>hooks['agent/inbox/inserted'](ev)
  async function step(ev=entry()){
    const {messages}=await hooks['agent/pre-step']({agent:ev.agent,messages:[ev.message]},async()=>({kind:'enter',messages:[ev.message]}))
    return messages[1]?.content[0].text.match(/ref=([a-f0-9-]+)/)?.[1]
  }
  const run=(ref,action,payload='',id=base.sessionId)=>registered.tool.execute({ref,action,payload},{agent:agent(id),signal:new AbortController().signal})
  return {bridge,registered,focus,base,entry,queue,step,run,hooks}
}
test('原生会话固定发送时的页面，翻页后结果仍返回原片号，跨会话及重复提交会被拒绝',async()=>{
  const {bridge,focus,base,queue,step,run,registered}=bridgeFixture()
  focus();queue();focus({pageId:'pg-b',index:1,section:'2.4'})
  const ref=await step()
  assert.ok(ref)
  assert.equal(registered.guard({name:'other'}),undefined)
  assert.ok(registered.guard({name:'ppt_studio',arguments:{ref:'wrong'}}))
  await assert.rejects(run(ref,'edit','改成两栏对照'),/先读取/)
  await assert.rejects(run(ref,'context','','sessionB'),/引用/)
  const ctx=JSON.parse(await run(ref,'context'))
  assert.equal(ctx.section,'2.3')
  assert.equal(ctx.number,1)
  await assert.rejects(run(ref,'propose','[]'))
  await assert.rejects(run(ref,'propose',JSON.stringify([{...ctx.page,layout:'unknown'}])))
  await run(ref,'edit','标题改成 7.8 新标题')
  const proposal=bridge.focus(base).answer
  assert.equal(proposal.pageId,'pg-a')
  assert.equal(proposal.pages[0].title,'新标题')
  assert.equal(proposal.pages[0].id,undefined)
  assert.equal(bridge.focus({...base,cursor:proposal.cursor}).answer,undefined)
  await assert.rejects(run(ref,'edit','标题改为 其他'))
  queue();await step()
  await assert.rejects(run(ref,'context'))
})
test('ppt_studio 记录读取、提交与拒绝，日志不包含页面正文',async()=>{
  const events=[]
  const logger={
    debug:(...args)=>events.push(['debug',...args]),
    info:(...args)=>events.push(['info',...args]),
    warn:(...args)=>events.push(['warn',...args]),
    error:(...args)=>events.push(['error',...args]),
    child(){return logger},
  }
  const {focus,queue,step,run}=bridgeFixture(logger)
  focus();queue()
  const ref=await step()
  await run(ref,'context')
  await run(ref,'edit','标题改成 7.8 新标题')
  await assert.rejects(run(ref,'edit','标题改成 8.8'))
  const context=events.find(([level,category,message])=>level==='debug'&&category==='studio'&&message==='context read')
  const submitted=events.find(([level,category,message])=>level==='info'&&category==='studio'&&message==='candidate submitted')
  const failed=events.find(([level,category,message])=>level==='error'&&category==='studio'&&message==='tool failed')
  assert.equal(context[3].page,1)
  assert.equal(context[3].autoApply,false)
  assert.equal(submitted[3].page,1)
  assert.equal(submitted[3].pages,1)
  assert.ok(failed)
  assert.doesNotMatch(JSON.stringify(events),/清晨|实验记录|新标题/)
})
test('取消关联、换项目、换版本、撤回和非用户消息不能复用旧选择',async()=>{
  const {bridge,focus,base,queue,step,entry,run,hooks}=bridgeFixture()
  focus();queue();hooks['agent/inbox/discarded'](entry())
  assert.equal(await step(),undefined)
  queue();focus({revision:'rev2'});assert.equal(await step(),undefined)
  queue();focus({project:'other'});assert.equal(await step(),undefined)
  const system=entry();system.message.source.kind='tool'
  queue(system);assert.equal(await step(system),undefined)
  queue();const ref=await step()
  bridge.focus({...base,clear:true})
  await assert.rejects(run(ref,'context'))
  queue();assert.equal(await step(),undefined)
})
test('后续消息基于未接受的候选稿继续修改，不能改来源和节号',async()=>{
  const {bridge,focus,base,queue,step,run}=bridgeFixture()
  focus();queue()
  const ref=await step()
  const {page}=JSON.parse(await run(ref,'context'))
  await run(ref,'propose',JSON.stringify([{...page,title:'第二稿',section:'4.9',source:'伪造'}]))
  const candidate=bridge.focus(base).answer.pages
  assert.equal(candidate[0].section,undefined)
  assert.equal(candidate[0].source,undefined)
  focus({candidate});queue()
  const second=await step()
  await run(second,'context')
  await run(second,'edit','时长设为 45 秒')
  assert.equal(bridge.focus(base).answer.pages[0].title,'第二稿')
  assert.equal(bridge.focus(base).answer.pages[0].seconds,45)
})

test('自动应用要求发送时授权持续有效，拆页也可应用',async()=>{
  const grant=crypto.randomUUID()
  const renewed=crypto.randomUUID()
  const cases=[
    {sent:undefined,current:undefined,want:undefined},
    {sent:undefined,current:grant,want:undefined},
    {sent:grant,current:undefined,want:undefined},
    {sent:grant,current:renewed,want:undefined},
    {sent:grant,current:grant,want:grant},
    {sent:grant,current:grant,want:grant,split:true},
  ]
  for(const {sent,current,want,split} of cases){
    const {bridge,focus,base,queue,step,run}=bridgeFixture()
    focus({autoApply:sent})
    queue()
    focus({pageId:'pg-b',index:1,section:'2.4',autoApply:current})
    const ref=await step()
    const context=JSON.parse(await run(ref,'context'))
    assert.equal(context.autoApply,Boolean(want))
    assert.equal(JSON.parse(await run(ref,'status')).autoApply,context.autoApply)
    const updates=[{...context.page,title:'仅修改原页'}]
    if(split)updates.push({...context.page,title:'拆出的第二页'})
    assert.equal(JSON.parse(await run(ref,'propose',JSON.stringify(updates))).state,'submitted')
    const answer=bridge.focus(base).answer
    assert.equal(answer.pageId,'pg-a')
    assert.equal(answer.index,0)
    assert.equal(answer.autoApply,want,JSON.stringify({sent,current,split}))
  }
})

test('课程会话候选保留结构，不能改成要点或拆分，素材不进模型上下文',async()=>{
  const {bridge,focus,base,queue,step,run}=bridgeFixture()
  const page={...model.blank('数据','course'),course:{kind:'table',images:[{role:'title',ref:'secret.png'}]},body:'| 年份 | 数量 |\n| 2026 | 3 |'}
  focus({page})
  queue()
  const ref=await step()
  const context=await run(ref,'context')
  assert.doesNotMatch(context,/secret.png/)
  await assert.rejects(run(ref,'propose',JSON.stringify([{...page,layout:'points'}])),/原版式/)
  await assert.rejects(run(ref,'propose',JSON.stringify([page,page])),/原版式/)
  await run(ref,'edit','标题改成 数量变化')
  const result=model.checkedPage(bridge.focus(base).answer.pages[0],page)
  assert.equal(result.title,'数量变化')
  assert.deepEqual(result.course,page.course)
})
test('会话改稿提示会告知自动应用状态和单页范围',async()=>{
  const grant=crypto.randomUUID()
  for(const authorization of [undefined,grant]){
    const {hooks,focus,queue,entry}=bridgeFixture()
    focus({autoApply:authorization})
    queue()
    const {messages}=await hooks['agent/pre-step']({agent:entry().agent,messages:[entry().message]},
      async()=>({kind:'enter',messages:[entry().message]}))
    const text=messages[1].content[0].text
    assert.match(text,authorization?/已开启自动应用/:/未开启自动应用/)
    assert.match(text,/只能修改本轮绑定的这一页/)
  }
})

test('会话反馈授权只对当前关联会话有效',()=>{
  const {bridge,focus,base}=bridgeFixture()
  focus({feedback:true})
  assert.equal(bridge.allowsFeedback(base.sessionId),true)
  assert.equal(bridge.allowsFeedback('other'),false)
  focus({clear:true})
  assert.equal(bridge.allowsFeedback(base.sessionId),false)
})

const {sessionOf}=await moduleOf('workspace/session-id')
const {activityFeed}=await moduleOf('workspace/session-activity')

test('0.3 的 Agent 与 Session ID 和旧版 header 取值一致，冲突时拒绝',()=>{
  assert.equal(sessionOf({id:'a'}),'a')
  assert.equal(sessionOf({session:{id:'a'}}),'a')
  assert.equal(sessionOf({session:{header:{id:'a'}}}),'a')
  assert.equal(sessionOf({id:'new',session:{header:{id:'old'}}}),undefined)
  assert.equal(sessionOf({id:'',session:{id:'old'}}),undefined)
  assert.equal(sessionOf(undefined),undefined)
})

test('0.3 会话面板只列出本会话的任务，跳回右栏，旧清理回调不清除新活动',()=>{
  const opened=[]
  const feed=activityFeed(s=>opened.push(s))
  const a=feed.registration.observe('a'),b=feed.registration.observe('b')
  let n=0
  const stop=a.subscribe(()=>{n++})
  const endOld=feed.publish('a','draft','attention','第 3 页 · 改稿待确认')
  const snap=a.getSnapshot()
  assert.equal(snap[0].status,'attention')
  assert.equal(a.getSnapshot(),snap)
  assert.equal(b.getSnapshot().length,0)
  const endNew=feed.publish('a','draft','attention','第 6 页 · 改稿待确认')
  endOld()
  assert.equal(a.getSnapshot()[0].text,'第 6 页 · 改稿待确认')
  a.getSnapshot()[0].action.onClick()
  assert.deepEqual(opened,['a'])
  const finish=feed.publish('a','render','running','生成 PPTX')
  assert.equal(a.getSnapshot().length,2)
  stop();finish();endNew()
  assert.equal(n,3)
  assert.equal(a.getSnapshot().length,0)
})

test('断线后可补登记，其他窗口已接管时不抢回引用',()=>{
  const {bridge,base}=bridgeFixture()
  const target={project:'test',revision:'r1',pageId:'p1',page:example().pages[0],hasPicture:false,
    name:'演示',section:'1.1',index:0,total:2,source:''}
  assert.equal(bridge.focus(base).reason,'missing')
  assert.equal(bridge.focus({...base,target,resume:true}).linked,true)
  const other={...base,token:crypto.randomUUID()}
  assert.equal(bridge.focus({...other,target}).linked,true)
  assert.equal(bridge.focus(base).reason,'other')
  assert.equal(bridge.focus({...base,target,resume:true}).linked,false)
  assert.equal(bridge.focus(other).linked,true)
})

test('备用页保留片号，Markdown 与 PPTX 保留隐藏状态',async()=>{
  const draft=model.empty()
  draft.pages=[model.blank('正文'),{...model.blank('备用页'),hidden:true}]
  for(const p of draft.pages)p.body='讲稿要点'
  const restored=model.parseMarkdown(model.markdown(draft))
  assert.equal(restored.pages[1].hidden,true)
  assert.equal(restored.pages[1].id,draft.pages[1].id)
  const zip=ZipArchive.open(await renderPptx(draft))
  assert.match(await zip.text('ppt/slides/slide2.xml'),/show="0"/)
  assert.doesNotMatch(await zip.text('ppt/slides/slide1.xml'),/show="0"/)
})

test('长稿只为当前页与可见缩略图计算布局，手动全量检查仍覆盖所有页面',()=>{
  const draft=example()
  draft.pages=Array.from({length:100},(_,i)=>({...model.blank('样例 '+i),body:'正文'}))
  const calls=[]
  const inspect=draftPlanner((d,i,section)=>{calls.push(i);return layout(d,i,section)})
  const near=new Set([0,1,2])
  inspect(draft,0,false,near)
  assert.deepEqual(calls.splice(0),[0,1,2])
  const next={...draft,pages:draft.pages.map((p,i)=>i?p:{...p,title:'更新'})}
  inspect(next,0,false,near)
  assert.deepEqual(calls.splice(0),[0])
  inspect(next,50,false,new Set([49,50,51]))
  assert.deepEqual(calls.splice(0),[49,50,51])
  assert.equal(inspect(next,50,true).results.filter(r=>r.sheet).length,100)
  assert.equal(calls.length,100)
})
