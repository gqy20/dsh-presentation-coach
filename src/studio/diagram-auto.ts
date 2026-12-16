import {validateDiagram,type Diagram} from './diagram'

// Run only on explicit agent requests. Persist the order so preview/export stay synchronous.
type GraphRow={body?:string;variant?:string;course?:{kind:string}}
export function autoGraph(row:GraphRow){
  return (row.variant??row.course?.kind)==='defense-roadmap'&&typeof row.body==='string'&&row.body.trim().startsWith('{')&&JSON.parse(row.body)?.auto===true
}
export async function arrangeGraphs(rows:GraphRow[]){
  for(const row of rows){
    if((row.variant??row.course?.kind)!=='defense-roadmap'||!row.body?.trim().startsWith('{'))continue
    const d:Diagram&{auto?:boolean}=JSON.parse(row.body)
    if(d.auto!==true)continue
    validateDiagram(d)
    const edges=d.edges??[]
    const columns=d.columns
    const index=new Map(columns.flatMap((col,i)=>col.map(n=>[n.id,i] as const)))
    if(edges.some(([a,b])=>index.get(a)!+1!==index.get(b)))throw Error('自动排序仅支持相邻阶段之间的连线')
    const {default:ELK}=await import('elkjs/lib/elk.bundled.js')
    // The bundled adapter runs in process and has no Worker to terminate.
    const engine=new ELK()
    const result=await engine.layout({id:'graph',layoutOptions:{'elk.algorithm':'layered','elk.direction':'RIGHT'},
      children:columns.flat().map(n=>({id:'n-'+n.id,width:200,height:80})),
      edges:edges.map(([a,b],i)=>({id:'e-'+i,sources:['n-'+a],targets:['n-'+b]}))})
    const order=new Map(result.children?.map(n=>[n.id.slice(2),n.y??0]))
    for(const col of columns)col.sort((a,b)=>order.get(a.id)!-order.get(b.id)!)
    delete d.auto
    row.body=JSON.stringify(d)
  }
}
