import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({stdin:{contents:['figure-trim','elements','selection','layout','model','project-files','batch','vectors','agent'].map(name=>"export * from './src/studio/"+name+"'").join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {marginFrame,changes,vector,sourceOf,createDeck,layout,applyBatch,describe,projectFiles,parseBackup,parseMarkdown,markdown,pick,alignElements,distribute,snap,SlideBridge}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const svg='<svg viewBox="0 0 300 100"><text x="20" y="50">示意文字</text></svg>'
const make=()=>createDeck({name:'测试',pages:[{title:'第一标题',body:'新的观点'},{title:'二',body:'其他'}]})
test('版本摘要区分全稿设置与页变更，增删页不误报后续页重排',()=>{
  const deck=make(),extra={...deck,pages:[{...deck.pages[0],id:'extra'},...deck.pages]}
  assert.equal(changes(deck,deck).summary,'一致')
  assert.equal(changes(deck,{...deck,name:'新名称'}).summary,'全稿设置')
  assert.deepEqual(changes(deck,extra),{summary:'1 页变更',details:['新增第 1 页']})
  assert.equal(changes(extra,deck).summary,'1 页变更')
  assert.equal(changes(deck,{...deck,pages:[...deck.pages].reverse()}).summary,'2 页变更')
})
const access={scope:'page',numbers:[1]}
const patch=(deck,...elements)=>applyBatch(deck,{updates:[{number:1,elements}]},access).deck
const lookup=deck=>layout(deck,0).items.find(item=>item.value===deck.pages[0].title)
test('选区：移动、字号、局部替换、还原与版本隔离',()=>{
  const deck=make(),original=lookup(deck),id=original.id
  const result=patch(deck,{id,size:27,x:200,color:'ff0000',bold:false,replace:'新',start:0,end:2})
  assert.equal(result.pages[0].title,'新标题')
  assert.equal(lookup(result).size,27)
  assert.equal(lookup(result).x,200)
  assert.equal(lookup(result).color,'ff0000')
  assert.equal(lookup(patch(result,{id,reset:true})).size,original.size)
  assert.equal(lookup(deck).value,'第一标题')
  assert.deepEqual(lookup(parseMarkdown(markdown(result))),lookup(result))
  for(const change of [{id,x:2000},{id,size:500},{id:'invalid',size:30},{id,color:'abc'},{id,replace:'x',end:800}])assert.throws(()=>patch(deck,change))
  assert.throws(()=>applyBatch(deck,{updates:[{number:2,elements:[{id,size:25}]}]},access),/授权/)
})
test('SVG 生成、节点编辑、备份及源稿素材分离',async()=>{
  const deck=patch(make(),{id:'new',svg,x:300,y:340,w:600,h:200})
  const item=layout(deck,0).items.at(-1)
  assert.match(describe(item).svg,/示意文字/)
  const edited=patch(deck,{id:item.id,nodeEdit:{node:1,text:'新内容',fill:'#222222'}})
  const restored=parseBackup(JSON.stringify(edited))
  assert.match(sourceOf(layout(restored,0).items.at(-1).data),/新内容/)
  assert.equal(Object.keys(restored.assets).length,1)
  assert.match(sourceOf(item.data),/示意文字/)
  const {files,text}=await projectFiles(edited)
  assert.match([...files.keys()][0],/\.svg$/)
  assert.doesNotMatch(text,/base64/)
  assert.equal(parseMarkdown(text).pages[0].vectors[0].id,item.id)
  assert.equal(createDeck({pages:[{title:'配图',svg}]}).pages[0].picture.ratio,3)
})
test('禁止脚本、外部引用、非法节点和无效尺寸',()=>{
  for(const body of ['<script/>','<foreignObject/>','<rect onload="do()"/>','<rect fill="url(&#104;ttps://bad)"/>','<image href="file:///"/>','<style/>','<animate/>'])assert.throws(()=>vector('<svg viewBox="0 0 10 10">'+body+'</svg>'))
  assert.throws(()=>vector('<svg viewBox="0 0 -1 5"/>'))
  assert.throws(()=>vector(svg,{node:2,text:'不存在'}))
})
test('吸附、等距、碰撞框选排除整页底色',()=>{
  const items=[0,50,80].map(x=>({x,y:10,w:10,h:10,id:String(x),kind:'rect'}))
  assert.equal(snap({...items[0],x:42},items.slice(1),4).box.x,40)
  assert.deepEqual(distribute(items,'x').map(change=>change.x),[0,40,80])
  assert.equal(pick([...items,{kind:'rect',x:0,y:0,w:1280,h:720}],{x:8,y:6,w:60,h:10}).length,2)
})
test('发送时冻结跨页引用，视觉仅在模型明确支持时附加，失败降级',async()=>{
  const bridge=new SlideBridge(),hooks={},deck=make(),base={token:crypto.randomUUID(),sessionId:'test'}
  bridge.install({on:(name,fn)=>hooks[name]=fn,tools:{register(){},guard(){}}})
  const agent={id:'test',model:{current:()=>({provider:'test',model:'test'})}}
  const selection={number:2,box:{x:10,y:20,w:90,h:50},label:'区域',elements:[],shot:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGBbnRc7QAAAABJRU5ErkJggg=='}
  const target={project:'test',revision:'v1',index:0,total:2,pageId:deck.pages[0].id,page:deck.pages[0],name:'测试',source:'',section:'1.1',references:[selection]}
  for(const mode of ['text','image','failed']){
    bridge.vision={llm:{resolveModelInfo:async()=>({inputModalities:[mode==='text'?'text':'image']})},attachments:{saveImages:async()=>{if(mode==='failed')throw Error();return [{id:'photo'}]}}}
    selection.key=crypto.randomUUID()
    bridge.focus({...base,target})
    const message={id:crypto.randomUUID(),source:{kind:'user'}}
    hooks['agent/inbox/inserted']({agent,message})
    assert.ok(bridge.focus({...base,target}).consumed.includes(selection.key))
    assert.equal(bridge.active.get('test').target.references.length,0)
    const {messages}=await hooks['agent/pre-step']({agent,messages:[message]},async()=>({kind:'enter',messages:[message]}))
    const content=messages.at(-1).content,ref=content[0].text.match(/ref=([a-f0-9-]+)/)[1]
    assert.equal(content.some(part=>part.type==='image'),mode==='image')
    const exec={agent,signal:new AbortController().signal}
    const context=JSON.parse(await bridge.tool.execute({ref,action:'context'},exec))
    assert.equal(context.references[0].number,2)
    assert.equal(context.references[0].shot,undefined)
    await assert.rejects(bridge.tool.execute({ref,action:'read',payload:'[2]'},exec),/授权/)
  }
})

test('多选按真实边界对齐，混合字号按基线，整组居中保留距离',()=>{
  const a={id:'a',kind:'text',x:20,y:40,w:80,h:50,size:36}
  const b={id:'b',kind:'text',x:180,y:80,w:40,h:30,size:18}
  const items=[a,b]
  const move=(mode,list=items)=>{
    const patches=alignElements(list,mode)
    return list.map(t=>({...t,...patches.find(p=>p.id===t.id)}))
  }
  for(const [mode,coord] of Object.entries({
    left:t=>t.x,right:t=>t.x+t.w,centerX:t=>t.x+t.w/2,
    top:t=>t.y,bottom:t=>t.y+t.h,centerY:t=>t.y+t.h/2,baseline:t=>t.y+t.size
  })){
    const horizontal=['left','centerX','right'].includes(mode)
    const [first,second]=move(mode,horizontal?[a,{...b,y:120}]:items)
    assert.equal(coord(first),coord(second))
  }
  const [first,second]=move('page')
  assert.equal(second.x-first.x,160)
  assert.equal(second.y-first.y,40)
  assert.equal(first.x+second.x+second.w,1280)
  assert.equal(first.y+second.y+second.h,720)
  assert.throws(()=>alignElements(items,'left'),/重叠/)
  assert.throws(()=>alignElements([a,{...b,kind:'image'}],'baseline'),/文字/)
  assert.deepEqual(alignElements([a,{...b,y:a.y}],'top'),[])
})

const update=(deck,fields)=>applyBatch(deck,{updates:[{number:1,...fields}]},access).deck
const entry=(deck,value)=>layout(deck,0).items.find(item=>item.value===value)
test('插入正文保留样式，位置跟随重排，改写迁移，删除不污染相邻段落',()=>{
  const base=update(make(),{body:'第一段\n第二段'})
  const {id}=entry(base,'第二段')
  const styled=patch(base,{id,color:'aa0000',bold:true,x:200})
  const more=update(styled,{body:'前言\n第一段\n第二段'})
  assert.equal(entry(more,'第二段').id,id)
  assert.equal(entry(more,'第二段').color,'aa0000')
  assert.notEqual(entry(more,'第二段').x,200)
  const replaced=update(more,{body:'前言\n第一段\n新内容'})
  assert.equal(entry(replaced,'新内容').bold,true)
  const removed=update(styled,{body:'第一段'})
  assert.equal(removed.pages[0].adjustments,undefined)
  assert.equal(entry(styled,'第二段').x,200)
})
test('版式切换保留标题强调并重算位置，失效记录可定向清除',()=>{
  const deck=make(),{id}=lookup(deck)
  const edited=patch(deck,{id,color:'aa0000',x:200})
  const cover=update(edited,{layout:'cover'})
  assert.equal(lookup(cover).color,'aa0000')
  assert.equal(cover.pages[0].adjustments[id].x,undefined)
  edited.pages[0].adjustments['text-lost']={x:78}
  const sheet=layout(edited,0)
  assert.deepEqual(sheet.adjustments.stale,['text-lost'])
  assert.ok(!sheet.warnings.some(s=>s.includes('手动布局')))
  assert.deepEqual(patch(edited,{id:'text-lost',reset:true}).pages[0].adjustments,{[id]:{color:'aa0000',x:200}})
})
test('旧位置编号在插段前迁移，重复文本不猜测归属',()=>{
  const deck=make()
  let code=2166136261
  for(const ch of 'body:0')code=Math.imul(code^ch.charCodeAt(0),16777619)
  const key='text-'+(code>>>0).toString(36)+'-0'
  deck.pages[0].adjustments={[key]:{color:'aa0000'}}
  assert.equal(entry(deck,'新的观点').color,'aa0000')
  const more=update(deck,{body:'新段\n新的观点'})
  assert.equal(entry(more,'新的观点').color,'aa0000')
  assert.notEqual(entry(more,'新段').color,'aa0000')
  assert.equal(update(more,{body:'新的观点\n新的观点'}).pages[0].adjustments,undefined)
})

test('仅提醒实际重叠，越界坐标清理时保留有效样式',()=>{
  const deck=update(make(),{body:'甲段\n乙段'})
  const a=entry(deck,'甲段'),b=entry(deck,'乙段')
  const moved=patch(deck,{id:b.id,y:a.y})
  assert.ok(layout(moved,0).warnings.some(message=>message.includes('重叠')))
  deck.pages[0].adjustments={[a.id]:{x:1250,color:'ff0000'}}
  const result=update(deck,{notes:'讲稿'})
  assert.equal(entry(result,'甲段').color,'ff0000')
  assert.equal(entry(result,'甲段').x,a.x)
})

test('智能去白边保留边缘标注，整幅图或全白图不裁',()=>{
  const rgba=new Uint8ClampedArray(100*100*4).fill(255)
  assert.equal(marginFrame(rgba,100,100),undefined)
  for(const [x,y] of [[7,32],[82,71]])rgba[(100*y+x)*4]=5
  const frame=marginFrame(rgba,100,100)
  assert.ok(frame.zoom>100&&frame.zoomY>100)
  const start=(1-100/frame.zoom)*frame.x/100
  assert.ok(start<.07&&start+100/frame.zoom>.83)
  rgba.fill(0);assert.equal(marginFrame(rgba,100,100),undefined)
})
