import { typography,wrap,type Run } from './geometry'

export function inlineRuns(value:string){
  const runs:Run[]=[]
  for(const part of value.split(/(\x60[^\x60]+\x60|\*\*[^*]+\*\*)/g).filter(Boolean)){
    const strong=part.startsWith('**')&&part.endsWith('**')&&part.length>4
    const content=strong?part.slice(2,-2):part
    if(part.startsWith('\x60')&&part.endsWith('\x60')&&part.length>2){runs.push({text:part.slice(1,-1),bold:false,font:typography.code});continue}
    for(const segment of content.split(/(\[color=#[\da-fA-F]{6}\][^\n]*?\[\/color\])/g).filter(Boolean)){
      const m=segment.match(/^\[color=#([\da-fA-F]{6})\](.*?)\[\/color\]$/)
      runs.push({text:m?.[2]??segment,bold:strong,...(m&&{color:m[1]})})
    }
  }
  return runs
}
export function richLines(value:string,width:number,size:number,runs=inlineRuns(value)){
  const plain=runs.map(run=>run.text).join('')
  let cursor=0
  return wrap(plain,width,size).map(line=>{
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
