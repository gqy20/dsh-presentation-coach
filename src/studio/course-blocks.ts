import { academicTable } from './table-fit'
import {inlineRuns,richLines} from './table-text'
import { units, type Cell, type Element } from './geometry'

import type {Design,TableAlign} from './design'
export type Group={heading:string;lines:string[]}

export function chartSource(body:string){
  return body.split('\n').map(row=>{
    const s=row.trim()
    if(!s||s.startsWith('|')||s.startsWith('>')||s.startsWith('**'))return row
    if(row.includes('\t'))return '|'+row.split('\t').map(v=>v.replaceAll('|','\\|')).join('|')+'|'
    return s.includes('|')?'|'+s+'|':row
  }).join('\n')
}

export function blocks(input:string,context=false){
  const groups:Group[]=[], intro:string[]=[], code:string[]=[], table:string[][]=[]
  let alignments:(TableAlign|undefined)[]=[]
  let keyword='',conclusion='',caption='',fenced=false,hasCode=false
  const rows=input.split(/\r?\n/)
  for(const row of rows){
    const line=row.trim()
    if(line.startsWith('\x60\x60\x60')){
      const language=line.slice(3).trim()
      if(!fenced&&!caption&&language&&language!=='text')caption=/^(md|markdown)$/i.test(language)?'Markdown':language
      fenced=!fenced;hasCode=true;continue
    }
    if(fenced){code.push(row);continue}
    if(!line)continue
    if(line.startsWith('> ')&&!keyword){keyword=line.slice(2);continue}
    if(line.startsWith('#### ')&&!caption&&input.includes('```')){caption=line.slice(5);continue}
    if(line.startsWith('### ')){groups.push({heading:line.slice(4).trim(),lines:[]});continue}
    if(/^\|.*\|$/.test(line)){
      const cells=line.slice(1,-1).split(/(?<!\\)\|/).map(cell=>cell.trim().replace(/\\\|/g,'|'))
      if(!cells.every(cell=>/^:?-{3,}:?$/.test(cell)))table.push(cells)
      else alignments=cells.map(cell=>cell.endsWith(':')?cell.startsWith(':')?'center':'right':cell.startsWith(':')?'left':undefined)
      continue
    }
    const target=groups.at(-1)?.lines??intro
    target.push(line)
  }
  const last=groups.at(-1)?.lines??intro
  let emphasis=last.length-1
  while(emphasis>=0&&!/^\*\*.+\*\*$/.test(last[emphasis]))emphasis--
  // A bold key/value pair belongs to the comparison panel, even without a takeaway.
  if(context&&emphasis>=0&&/^\*\*.{1,10}?(?:　+|\s{2,}|：)/.test(last[emphasis]))emphasis=-1
  if(emphasis>=0)conclusion=last.splice(emphasis,1)[0].slice(2,-2)
  return {groups,intro,table,alignments,keyword,conclusion,caption,code,hasCode,fenced}
}

export function listEntry(line:string){
  const text=line.replace(/^[-*+•◆]\s+(?=\S)/,'')
  const numbered=text.match(/^(?:(\d{1,3})[.)、．]\s*|(0\d)\s+)(?=[^\d\s])/)
  return numbered?{marker:numbered[1]??numbered[2],text:text.slice(numbered[0].length)}:{marker:undefined,text}
}

export {inlineRuns,richLines} from './table-text'

export function tableNode(rows:string[][],box:{x:number;y:number;w:number;h:number},
  size:number,accent:string,ink:string,line:string,errors:string[],illustrated=false,alignments:(TableAlign|undefined)[]=[],design?:Design,ratios?:number[],face?:string,warnings:string[]=[]):Extract<Element,{kind:'table'}>|undefined{
  const count=rows[0]?.length
  if(!count||count>10||rows.length>20||rows.some(row=>row.length!==count)){
    errors.push('请核对表格列数，单页最多 20 行、10 列')
    return
  }
  const plain=rows.map(row=>row.map(v=>inlineRuns(v).map(run=>run.text).join('')))
  if(ratios&&(ratios.length!==count||ratios.some(v=>!Number.isFinite(v)||v<=0||v>1000))){errors.push('列宽须与表格列数一致，使用正数比例');return}
  if(design)return academicTable(rows,plain,box,size,accent,ink,line,errors,warnings,alignments,design,ratios,face)

  const weight=ratios??plain[0].map((_,column)=>Math.max(5,...plain.map(row=>units(row[column])))+2)
  const total=weight.reduce((sum,item)=>sum+item,0)
  const widths=!ratios&&illustrated&&count===3?[.24,.372,.388].map(fraction=>box.w*fraction):weight.map(item=>box.w*item/total)
  for(let font=size;font>=20;font--){
    const cells:Cell[][]=rows.map((row,index)=>row.map((value,column)=>{

      const align=alignments[column]??(illustrated&&column>0?'center':'left')
      const cellSize=illustrated&&!index?font+3:font
      const rich=richLines(value,widths[column]-20,cellSize)
      const lines=rich.map(line=>line.value)
      return {lines,runs:rich.map(line=>line.runs),bold:!index||!column,color:index?ink:accent,size:cellSize,
        align:align==='left'?undefined:align}
    }))
    const needed=cells.map(row=>Math.ceil(Math.max(font,...row.map(cell=>cell.lines.length*cell.size))*1.4)+10)
    const height=needed.reduce((sum,item)=>sum+item,0)
    if(height>box.h)continue
    if(cells.some(row=>row.some((cell,column)=>cell.lines.some(text=>units(text)*cell.size>widths[column]-16))))continue
    const extra=Math.min(illustrated?50:42,(box.h-height)/rows.length)
    const heights=needed.map(value=>value+extra)
    const used=height+extra*rows.length
    return {kind:'table',three:false,...box,y:box.y+(box.h-used)/2,h:used,widths,heights,cells,line}
  }
  errors.push('表格溢出 · 精简或拆页')
}
