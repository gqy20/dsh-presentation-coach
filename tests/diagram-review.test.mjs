import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const bundle=await build({stdin:{contents:`export * from './quality';export * from './preflight';export * from './route';export * from './canvas'`,resolveDir:process.cwd()+'/src/studio'},bundle:true,platform:'node',format:'esm',write:false})
const {inspectLayout,preflight,routeRect,canvasOf,drawCanvas}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const node=(id,x,y)=>({kind:'rect',id:'rect-canvas-node-'+id,x,y,w:100,h:60,color:'FFFFFF'})
const label=(id,x,y)=>({kind:'text',id:'text-canvas-'+id,value:'角色',align:'center',x,y,w:100,h:24,size:20,color:'000000',bold:false})
const line=(id,points,options)=>routeRect('rect-canvas-'+id,points,'000000',options)
const codes=items=>inspectLayout(1,items).map(f=>f.code)

test('五种原生图解的连线和标注通过预检，跨栏、回流和不同方向不误报',()=>{
  const nodes=['甲','乙','丙'].map((label,i)=>({id:String(i),label,detail:'执行第 '+(i+1)+' 步'}))
  const edges=[{from:'0',to:'1',label:'输入'},{from:'0',to:'2',label:'输出'}]
  for(const kind of ['feedback','steps','sequence','flow','architecture'])for(const direction of ['RIGHT','DOWN']){
    const diagram={kind,direction,title:'图解',nodes,edges:kind==='feedback'||kind==='steps'?undefined:edges,summary:'观察反馈'}
    const canvas=canvasOf({mode:'free',diagram})
    const items=[{kind:'rect',x:0,y:0,w:1280,h:720,color:'0C2022'}],errors=[]
    drawCanvas(canvas,{},items,errors)
    assert.deepEqual(errors,[])
    assert.deepEqual(inspectLayout(3,items),[],kind+' '+direction)
  }
})

test('生命线以参与者和标题中轴为准，预检包含改动后物件及实际页码',()=>{
  const actor=node('p',50,50),name=label('label-p',50,64),life=line('life-p',[[100,110],[100,520]],{dash:true})
  assert.deepEqual(codes([actor,name,life]),[])
  const items=[actor,name,{...life,x:life.x+25}]
  const findings=inspectLayout(1,items)
  const report=preflight({pages:[{},{}]},[{findings,items,errors:[],warnings:[]}],'both',()=> 'available',[2])
  assert.equal(report.issues.length,1)
  const issue=report.issues[0]
  assert.equal(issue.code,'DIAGRAM_LIFELINE_OFFSET')
  assert.equal(issue.actual,25)
  assert.equal(issue.element,life.id)
  assert.equal(issue.page,2)
  const old={...life,id:'rect-canvas-lifeline-0'}
  assert.deepEqual(codes([label('lane-0',100,60),old]),['DIAGRAM_LIFELINE_OFFSET'])
})

test('端口接触允许，节点重叠与穿透分别诊断',()=>{
  const a=node('a',50,50),b=node('b',350,50),edge=line('edge-0',[[150,80],[350,80]],{head:'end'})
  assert.deepEqual(codes([a,b,edge]),[])
  assert.deepEqual(codes([a,b,{...edge,role:'edge',w:160}]),['DIAGRAM_EDGE_DETACHED'])
  assert.deepEqual(codes([a,label('label-a',95,55)]),['DIAGRAM_LABEL_OUTSIDE'])
  assert.deepEqual(codes([a,b,edge,node('c',190,50)]),['DIAGRAM_EDGE_THROUGH_NODE'])
  assert.deepEqual(codes([a,node('d',140,50)]),['DIAGRAM_NODE_OVERLAP'])
})

test('标签碰撞按字面检查，跨栏时序消息底板可以遮住生命线',()=>{
  const life=line('life-a',[[280,100],[280,500]],{width:2,dash:true}),message=label('message-0',230,225)
  assert.deepEqual(codes([life,message]),['DIAGRAM_EDGE_OVER_TEXT'])
  const mask={...node('mask',230,221),id:'rect-canvas-mask-0',h:30}
  assert.deepEqual(codes([life,mask,message]),[])
  assert.deepEqual(codes([mask,life,message]),['DIAGRAM_EDGE_OVER_TEXT'])
  assert.deepEqual(codes([message,label('message-1',270,225)]),[])
  assert.ok(codes([message,label('message-1',246,225)]).includes('DIAGRAM_LABEL_OVERLAP'))
})

test('回流线不遮住包围盒内的空白，曲线按实际弧线核查',()=>{
  const box=node('mid',250,190),text=label('label-mid',250,198)
  const loop=line('edge-0',[[100,120],[100,360],[500,360],[500,120]],{curve:'round'})
  assert.deepEqual(codes([box,text,loop]),[])
  const curve=line('edge-1',[[100,100],[100,400],[500,400],[500,100]],{curve:'cubic'})
  assert.deepEqual(codes([box,text,curve]),[])
  assert.deepEqual(codes([label('message-1',250,314),curve]),['DIAGRAM_EDGE_OVER_TEXT'])
  assert.deepEqual(codes([label('message-1',250,89),curve]),[])
})

test('交叉为建议，共用端口和生命线不计为交叉',()=>{
  const edge=line('edge-0',[[100,200],[500,200]])
  const findings=inspectLayout(1,[edge,line('edge-1',[[300,100],[300,300]])])
  assert.equal(findings[0].code,'DIAGRAM_EDGE_CROSSING')
  assert.equal(findings[0].level,'suggestion')
  assert.deepEqual(codes([edge,line('edge-2',[[100,200],[100,400]]),line('life-a',[[300,100],[300,300]])]),[])
})
