import type {Deck} from './model'
import type {Sheet} from './layout'
import type {renderFormula} from './math-engine'

type Shape=ReturnType<typeof renderFormula>
type Result=Shape|{error:string}
type Render=(tex:string,display:boolean)=>Promise<Result>|Result
export type Part={text:string;display?:boolean;number?:string;key?:string;result?:Result}
export type MathPage={rows:Part[][];errors:string[];pending:boolean}
const documents=new WeakMap<Deck,MathPage[]>()
const cache=new Map<string,Promise<Result>>()
const preparing=new WeakMap<Deck,Promise<Stats>>()
type Stats={formulas:number;hits:number;misses:number;failed:number}
const name='[\\w.:-]+'
const label=new RegExp('\\\\label\\{('+name+')\\}','g')
const reference=new RegExp('\\\\(eqref|ref)\\{('+name+')\\}','g')

export async function withFallbacks(sheets:Sheet[],raster:(source:string)=>Promise<string>){
  const images=new Map<string,string>()
  const output:Sheet[]=[]
  for(const sheet of sheets){
    const items=[]
    for(const node of sheet.items){
      if(node.kind!=='image'||!node.data.startsWith('data:image/svg+xml;')){items.push(node);continue}
      const svg=node.data
      const data=images.get(svg)??await raster(svg)
      images.set(svg,data)
      items.push({...node,data,svg})
    }
    output.push({...sheet,items})
  }
  return output
}

function parse(deck:Deck){
  const labels=new Map<string,string>()
  let counter=0
  const pages=deck.pages.map(page=>{
    const rows:Part[][]=[],errors:string[]=[]
    let fenced=false,block:string[]|undefined
    function display(source:string){
      const tag=source.match(/\\tag\{([^{}]{1,18})\}/)
      const ids=[...source.matchAll(label)]
      const number=tag?.[1]??(ids.length?String(++counter):undefined)
      for(const [,id] of ids){
        if(labels.has(id))errors.push('公式标签重复：'+id)
        else labels.set(id,number!)
      }
      const text=source.replace(label,'').replace(/\\tag\{[^{}]*\}/,'').trim()
      rows.push([{text,display:true,number}])
    }
    for(const raw of page.body.split(/\r?\n/)){
      const line=raw.trim()
      if(!line)continue
      if(line.startsWith('\x60\x60\x60'))fenced=!fenced
      if(fenced||line.startsWith('\x60\x60\x60')){rows.push([{text:line}]);continue}
      if(block||line.startsWith('$$')){
        const rest=block?line:line.slice(2)
        block??=[]
        if(rest.endsWith('$$')){block.push(rest.slice(0,-2));display(block.join('\n'));block=undefined}
        else block.push(rest)
        continue
      }
      const parts:Part[]=[]
      let start=0
      for(const match of line.matchAll(/\x60[^\x60]*\x60|(?<!\\)\$(?![\s$])((?:\\.|[^$\\])+?)(?<!\\)\$|\\(?:eqref|ref)\{[\w.:-]+\}/g)){
        if(match[0].startsWith('\x60'))continue
        if(match.index!>start)parts.push({text:line.slice(start,match.index)})
        parts.push(match[1]?{text:match[1],display:false}:{text:match[0],key:'ref'})
        start=match.index!+match[0].length
      }
      if(start<line.length)parts.push({text:line.slice(start)})
      if(parts.some(part=>part.display===undefined&&!part.key&&/(?<!\\)\$(?=[A-Za-z\\{])/.test(part.text.replace(/\x60[^\x60]*\x60/g,''))))errors.push('行内公式缺少结尾 $')
      rows.push(parts)
    }
    if(block)errors.push('独立公式缺少结尾 $$')
    return {rows,errors,pending:false}
  })
  for(const page of pages)for(const part of page.rows.flat()){
    if(part.display===undefined&&!part.key)continue
    part.text=part.text.replace(reference,(_,kind,id)=>{
      const value=labels.get(id)
      if(!value)page.errors.push('找不到公式标签：'+id)
      return kind==='ref'?value??'?':'('+(value??'?')+')'
    })
    if(part.display===undefined)continue
    part.key=(part.display?'block:':'inline:')+part.text
    page.pending=true
  }
  return pages
}
export function mathPages(deck:Deck){
  let pages=documents.get(deck)
  if(!pages){pages=deck.pages.some(page=>/\$|\\(?:eqref|ref)\{/.test(page.body))?parse(deck):[];documents.set(deck,pages)}
  return pages
}
export function hasMath(page?:MathPage){
  return !!page&&(page.errors.length>0||page.rows.some(row=>row.some(part=>part.key)))
}
export function prepareMath(deck:Deck,render:Render){
  const active=preparing.get(deck)
  if(active)return active
  const run=async()=>{
    const stats={formulas:0,hits:0,misses:0,failed:0}
    for(const page of mathPages(deck)){
      let ordinal=0
      for(const part of page.rows.flat()){
        if(part.display===undefined||!part.key)continue
        ordinal++;stats.formulas++
        if(part.result){stats.hits++;if('error' in part.result)stats.failed++;continue}
        if(ordinal>64){
          part.result={error:'单页超过 64 条公式'};stats.failed++
          if(ordinal===65)page.errors.push(part.result.error)
          continue
        }
        let task=cache.get(part.key)
        if(task)stats.hits++
        else{
          stats.misses++
          task=Promise.resolve().then(()=>{
            if(!part.text||part.text.length>2048)throw Error('公式为空、超过 2048 字符')
            return render(part.text,part.display!)
          }).catch(error=>({error:error instanceof Error?error.message:'无法渲染公式'}))
          if(cache.size>=256)cache.delete(cache.keys().next().value!)
          cache.set(part.key,task)
        }
        const result=await task
        part.result=result
        if('error' in result){
          cache.delete(part.key)
          page.errors.push('公式 '+ordinal+'：'+result.error);stats.failed++
        }
      }
      page.pending=false
    }
    return stats
  }
  const task=run().finally(()=>preparing.delete(deck))
  preparing.set(deck,task)
  return task
}
