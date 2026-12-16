import { typography,wrap,type Run } from './geometry'

import {lineWidth,type Face} from './measure'

export function inlineRuns(value:string){
  const runs:Run[]=[]
  for(const part of value.split(/(\x60[^\x60]+\x60|\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*\n]+\*)/g).filter(Boolean)){
    const strong=part.startsWith('**')&&part.endsWith('**')&&part.length>4
    const italic=part.startsWith('*')&&part.endsWith('*')&&(!strong||part.startsWith('***'))&&part.length>2
    const n=(strong?2:0)+(italic?1:0)
    const content=n?part.slice(n,-n):part
    if(part.startsWith('\x60')&&part.endsWith('\x60')&&part.length>2){runs.push({text:part.slice(1,-1),bold:false,font:typography.code});continue}
    for(const segment of content.split(/(\[color=#[\da-fA-F]{6}\][^\n]*?\[\/color\])/g).filter(Boolean)){
      const m=segment.match(/^\[color=#([\da-fA-F]{6})\](.*?)\[\/color\]$/)
      runs.push({text:m?.[2]??segment,bold:strong,...(italic&&{italic}),...(m&&{color:m[1]})})
    }
  }
  return runs
}
export function richLines(value:string,width:number,size:number,runs=inlineRuns(value),face?:Face){
  const plain=runs.map(run=>run.text).join('')
  let cursor=0
  const widthOf=face?lineWidth(runs,size,face):undefined
  const lines=wrap(plain,width,size,widthOf)
  if(widthOf&&lines.length>1){
    const last=lines.at(-1)!,before=lines.at(-2)!
    const suffix=before.match(/(?:[一-鿿]{3}|[A-Za-z][A-Za-z0-9.-]*)$/u)?.[0]
    // wrap trims boundary spaces. Move whole words with their original separator.
    const tailStart=plain.trimEnd().length-last.length
    const cut=plain.slice(0,tailStart).trimEnd().length-(suffix?.length??0)
    const tail=plain.slice(cut).trimEnd()
    if(suffix&&before.length>=8&&/^[一-鿿，。！？]{1,2}$/u.test(last)&&tail.startsWith(suffix)
      &&widthOf(tail,cut)<=width){
      lines[lines.length-2]=before.slice(0,-suffix.length).trimEnd()
      lines[lines.length-1]=tail
    }
  }
  return lines.map(line=>{
    const start=plain.indexOf(line,cursor)
    cursor=start+line.length
    let offset=0
    const parts:Run[]=[]
    for(const run of runs){
      const text=run.text.slice(Math.max(0,start-offset),Math.max(0,cursor-offset))
      if(text)parts.push({...run,text})
      offset+=run.text.length
      if(offset>=cursor)break
    }
    return {value:line,runs:parts.some(part=>part.italic||part.bold||part.font||part.color)?parts:undefined}
  })
}
