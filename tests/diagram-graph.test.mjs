import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const {outputFiles}=await build({stdin:{contents:"export * from './src/studio/diagram-graph'; export * from './src/studio/diagram-import'",resolveDir:process.cwd()},bundle:true,platform:'browser',format:'esm',write:false})
const {layoutGraph,parseMermaid}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
const area={x:66,y:172,w:1148,h:435}
const flow='flowchart LR\ntitle: 通行裁决\nA["玩家"]-->|报信|B[领队] --> C[山路]\nB -- 求助 --> D[药师]\nC -.->|拒绝| B'
const overlap=(a,b)=>a.x<b.x+b.w-.01&&b.x<a.x+a.w-.01&&a.y<b.y+b.h-.01&&b.y<a.y+a.h-.01
function verify(d,g){
  const all=[...g.nodes,...g.edges.flatMap(e=>e.label?[e.label]:[])]
  for(const [i,b] of all.entries()){
    assert.ok(b.x>=area.x-.01&&b.y>=area.y-.01&&b.x+b.w<=area.x+area.w+.01&&b.y+b.h<=area.y+area.h+.01,JSON.stringify(b))
    for(const next of all.slice(i+1))assert.ok(!overlap(b,next),JSON.stringify([b,next]))
  }
  function anchor(id,[x,y]){
    const b=g.nodes.find(n=>n.id===id)
    assert.ok(Math.abs(Math.max(Math.abs((x-b.x)*2/b.w-1),Math.abs((y-b.y)*2/b.h-1))-1)<1e-6)
  }
  for(const [i,{points}] of g.edges.entries()){
    assert.ok(points.length>=2)
    anchor(d.edges[i].from,points[0]);anchor(d.edges[i].to,points.at(-1))
    for(const [x,y] of points)assert.ok(x>=area.x&&x<=area.x+area.w&&y>=area.y&&y<=area.y+area.h)
  }
}

test('Mermaid 解析中文分支、链式语句、循环和虚线，保留稳定节点顺序',()=>{
  const d=parseMermaid(flow)
  assert.equal(d.title,'通行裁决')
  assert.deepEqual(d.nodes.map(n=>n.label),['玩家','领队','山路','药师'])
  assert.deepEqual(d.edges.map(e=>e.label),['报信',undefined,'求助','拒绝'])
  assert.equal(d.edges.at(-1).reply,true)
})

test('时序参与者声明、请求与回应方向可直接用于原生时序图',()=>{
  const d=parseMermaid('sequenceDiagram\nparticipant AI as Python 智能体\nparticipant SV as C++ 游戏服务器\nactor UE as UE5 客户端\nAI->>SV: 通行申请\nSV-->>AI: 拒绝\nSV-->>UE: 停车')
  assert.deepEqual(d.nodes.map(n=>n.id),['AI','SV','UE'])
  assert.deepEqual(d.edges,[{from:'AI',to:'SV',label:'通行申请'},{from:'SV',to:'AI',label:'拒绝',reply:true},{from:'SV',to:'UE',label:'停车',reply:true}])
})

test('Mermaid 不执行指令、不允许 HTML、点击事件、原型键和过量输入',()=>{
  for(const extra of ['%%{init: {}}%%','click A foo','A[<b>文字</b>]','__proto__ --> B','A-->A','B'.repeat(16001)])assert.throws(()=>parseMermaid('graph LR;A-->B;'+extra))
  assert.throws(()=>parseMermaid('sequenceDiagram\nA->>B: OK\nactivate A'))
})

test('Dagre 两个方向分支、环路及重边，标签不碰撞，坐标有界、端点贴边且可重复生成',()=>{
  for(const direction of ['LR','TD','TB']){
    for(const src of [flow,'graph LR;A-->B;A-->|并行|B;B-->C;C-->A','graph LR;A-->B;A-->C;B-->D;C-->D']){
      const d=parseMermaid(src.replace('LR',direction)),g=layoutGraph(d,area)
      verify(d,g)
      assert.deepEqual(layoutGraph(d,area),g)
    }
  }
})

test('反向边与平行边分别占用节点边界的独立端口',()=>{
  const {edges}=layoutGraph(parseMermaid('graph LR;A-->|请求|B;B-->|返回|A'),area)
  assert.notDeepEqual(edges[0].points[0],edges[1].points.at(-1))
  assert.notDeepEqual(edges[1].points[0],edges[0].points.at(-1))
})

test('手动移动绝对坐标后，连线重新锚定且标签平移',()=>{
  const d=parseMermaid('flowchart LR;A-->|转发|B;B-->C')
  const before=layoutGraph(d,area)
  d.nodes[1].y=before.nodes[1].y+90
  const g=layoutGraph(d,area)
  assert.equal(g.nodes[1].y,d.nodes[1].y)
  assert.ok(Math.abs(g.edges[0].label.y-before.edges[0].label.y-45)<.001)
  verify(d,g)
})
