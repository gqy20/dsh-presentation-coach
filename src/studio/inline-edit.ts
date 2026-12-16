import {inlineRuns} from './course-blocks'

// Locate a unique rendered line in its original Markdown paragraph.
export function formatExcerpt(body:string,line:string,start:number,end:number,color?:string){
  if(start<0||end<=start||end>line.length||!line||color&&!/^[0-9a-f]{6}$/i.test(color))return
  const rows=body.split('\n')
  let result:string|undefined
  for(const [index,raw] of rows.entries()){
    const runs=inlineRuns(raw)
    const plain=runs.map(r=>r.text).join('')
    const at=plain.indexOf(line)
    if(at<0)continue
    if(result!==undefined||at!==plain.lastIndexOf(line)||runs.some(r=>r.font))return
    const a=at+start,b=at+end
    let offset=0
    const chars=runs.flatMap(r=>r.text.split('').map(text=>({...r,text})))
    const bold=!chars.slice(a,b).every(c=>c.bold)
    for(const c of chars.slice(a,b)){
      if(color===undefined)c.bold=bold
      else c.color=color||undefined
    }
    let value=''
    while(offset<chars.length){
      const from=offset,strong=chars[from].bold,italic=chars[from].italic
      let group=''
      while(offset<chars.length&&chars[offset].bold===strong&&chars[offset].italic===italic){
        const first=offset,hue=chars[first].color
        while(offset<chars.length&&chars[offset].bold===strong&&chars[offset].italic===italic&&chars[offset].color===hue)offset++
        const text=plain.slice(first,offset)
        group+=hue?'[color=#'+hue+']'+text+'[/color]':text
      }
      const marks=(strong?'**':'')+(italic?'*':'')
      value+=marks+group+marks
    }
    if(inlineRuns(value).map(r=>r.text).join('')!==plain)return
    result=value
    rows[index]=value
  }
  if(result!==undefined&&rows.join('\n').length<=8000)return rows.join('\n')
}
