import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({stdin:{contents:`export {diagramItems} from './src/studio/diagram-layout';export {diagramOf} from './src/studio/diagram-native'`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {diagramOf,diagramItems}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const nodes=['甲','乙','丙','丁'].map((label,i)=>({id:String(i),label,detail:'执行第 '+(i+1)+' 步'}))
const edges=[{from:'2',to:'1',label:'提交意图'},{from:'1',to:'2',label:'返回裁决',reply:true},{from:'1',to:'0',label:'同步状态',reply:true}]
const sequence={kind:'sequence',nodes:nodes.slice(0,3),edges,title:'时序',subtitle:'示例',summary:'检查通行条件'}
const center=n=>n.x+n.w/2
function render(input){
  const d=diagramOf(input),copy=structuredClone(d),rows=diagramItems(d)
  assert.deepEqual(copy,d)
  assert.deepEqual(rows,diagramItems(d))
  assert.equal(new Set(rows.map(i=>i.id)).size,rows.length)
  for(const i of rows)assert.ok(i.x>=0&&i.y>=0&&i.x+i.w<=1280&&i.y+i.h<=720,i.id)
  const get=id=>rows.find(i=>i.id===id)
  for(const n of d.nodes){
    const box=get('node-'+n.id)
    for(const id of ['label-',...(n.detail?['detail-']:[])]){
      const label=get(id+n.id)
      assert.equal(label.group,box.id)
      assert.ok(Math.abs(center(label)-center(box))<.001)
      assert.equal(label.align,'center')
    }
  }
  return get
}

test('时序图参与者与生命线居中，请求和回复在不同行，消息随手动节点联动',()=>{
  const get=render({...sequence,nodes:sequence.nodes.map((n,i)=>i===1?{...n,x:475,y:181}:n)})
  for(const n of sequence.nodes){
    const box=get('node-'+n.id),life=get('life-'+n.id)
    assert.ok(life.route.dash)
    assert.deepEqual(life.route.points[0],[center(box),box.y+box.h])
    assert.equal(center(life),center(box))
  }
  let bottom=0
  edges.forEach((e,i)=>{
    const line=get('edge-'+i),label=get('message-'+i)
    assert.ok(label.y>bottom&&label.y+label.h<line.y)
    assert.equal(line.route.dash,!!e.reply)
    assert.equal(line.route.points[0][0],center(get('node-'+e.from)))
    assert.equal(line.route.points[1][0],center(get('node-'+e.to)))
    bottom=line.y
  })
})

test('时序图跨泳道文字遮住中间生命线，八条消息不挤进参与者',()=>{
  const get=render({...sequence,edges:Array(8).fill({from:'0',to:'2',label:'发送消息'})})
  assert.equal(center(get('mask-0')),center(get('life-1')))
  assert.ok(get('message-0').y>=get('life-0').y)
  assert.ok(get('edge-7').y<get('life-0').y+get('life-0').h)
})

test('反馈环末条边从底部回到首节点，移动后折点与标签重排',()=>{
  const d=diagramOf({kind:'feedback',title:'反馈',nodes:nodes.map((n,i)=>i===3?{...n,x:964,y:271}:n)})
  d.edges[3].label='观察结果'
  const get=render(d),start=get('node-3'),end=get('node-0'),loop=get('edge-3')
  assert.equal(loop.route.curve,'round')
  assert.deepEqual(loop.route.points[0],[center(start),start.y+start.h])
  assert.deepEqual(loop.route.points.at(-1),[center(end),end.y+end.h])
  assert.equal(center(get('message-3')),(center(start)+center(end))/2)
  assert.equal(get('edge-2').route.points.length,4)
})

test('步骤图左右等距，继承自定义颜色，长标签需要精简',()=>{
  const d={title:'记忆',nodes:nodes.slice(0,3),kind:'steps',theme:'light',palette:{accent:'A04B2B'}}
  const get=render(d)
  assert.equal(get('edge-0').color,d.palette.accent)
  assert.equal(get('edge-1').w,get('edge-0').w)
  assert.throws(()=>render({...d,nodes:[nodes[0],{id:'long',label:'长'.repeat(200)}]}),/文字空间不足/)
})

test('通用流程图和架构图提供独立节点、语义标签及可编辑折线',()=>{
  for(const kind of ['architecture','flow'])for(const direction of ['RIGHT','DOWN']){
    const get=render({kind,direction,title:'数据流',nodes:nodes.slice(0,3),edges:[{from:'0',to:'1',label:'输入'},{from:'0',to:'2',label:'输出'}]})
    assert.equal(get('message-0').text,'输入')
    assert.equal(get('edge-1').route.head,'end')
  }
})
