import {diagramOf,type Diagram,type DiagramNode} from './diagram-native'

// Parse only plain text. No Mermaid runtime, HTML, links, callbacks or directives.
export function parseMermaid(source:string):Diagram{
  if(typeof source!=='string'||source.length>16000||/[<\x00-\x08\x0b\x0c\x0e-\x1f]|%%\{/.test(source))throw Error('Mermaid 仅允许 16000 字以内的纯文本图解')
  const lines=source.split(/\r?\n|;/).map(s=>s.trim()).filter(s=>s&&!s.startsWith('%%'))
  const head=lines.shift(),sequence=head==='sequenceDiagram'
  const flow=head?.match(/^(?:graph|flowchart)\s+(LR|TD|TB)$/)
  if(!flow&&!sequence)throw Error('支持 flowchart LR、TD、TB 和 sequenceDiagram')
  const nodes=new Map<string,DiagramNode>(),edges:Diagram['edges']=[]
  let title=sequence?'时序图':'流程图'
  function node(id:string,name?:string){
    const label=name?.trim().replace(/^"(.*)"$/,'$1')
    if(!nodes.has(id)||label!==undefined)nodes.set(id,{id,label:label??id})
    return id
  }
  for(const [index,line] of lines.entries()){
    function unsupported():never{throw Error(`不支持第 ${index+1} 条 Mermaid 语句，请使用简单节点和有向连线`)}
    const heading=line.match(/^title\s*:\s*(.+)$/)
    if(heading){title=heading[1];continue}
    if(sequence){
      const actor=line.match(/^(?:participant|actor)\s+([\w-]+)(?:\s+as\s+(.+))?$/)
      if(actor){node(actor[1],actor[2]);continue}
      const msg=line.match(/^([\w-]+?)\s*(--?>>?)\s*([\w-]+)\s*:\s*(.+)$/)
      if(!msg)unsupported()
      edges.push({from:node(msg[1]),to:node(msg[3]),label:msg[4],...(msg[2].startsWith('--')&&{reply:true})})
      continue
    }
    let rest=line
    function readNode(){
      const m=rest.match(/^([\w-]+?)(?=\s|\[|-->|-\.->|$)(?:\s*\[([^\[\]]+)\])?/)
      if(!m)unsupported()
      rest=rest.slice(m[0].length).trim()
      return node(m[1],m[2])
    }
    let from=readNode()
    while(rest){
      const arrow=rest.match(/^(-->|-\.->)\s*(?:\|([^|]+)\|\s*)?/)??rest.match(/^(--)\s+(.+?)\s+-->\s*/)
      if(!arrow)unsupported()
      rest=rest.slice(arrow[0].length)
      const to=readNode()
      edges.push({from,to,...(arrow[2]&&{label:arrow[2].trim()}),...(arrow[1]==='-.->'&&{reply:true})})
      from=to
    }
  }
  return diagramOf({kind:sequence?'sequence':'flow',title,nodes:[...nodes.values()],edges,...(flow&&{direction:flow[1]==='LR'?'RIGHT':'DOWN'})})
}
