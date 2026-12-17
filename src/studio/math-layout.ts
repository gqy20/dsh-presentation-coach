import {spanWidth} from './measure'
import {units,type Element} from './geometry'
import type {Part} from './formula'
import theme from './theme.json'

function dataUri(svg:string,width:number,height:number,color:string){
  const scale=Math.min(3,4096/Math.max(width,height))
  const source=svg.replace(/width="[^"]+" height="[^"]+"/,'width="'+Math.ceil(width*scale)+'" height="'+Math.ceil(height*scale)+'"').replaceAll('currentColor','#'+color)
  const bytes=new TextEncoder().encode(source)
  let binary=''
  for(let offset=0;offset<bytes.length;offset+=8192)binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192))
  return 'data:image/svg+xml;base64,'+btoa(binary)
}

export function mathFlow(rows:Part[][],width:number,size:number,spacing:number|undefined,color:string,font?:string){
  const items:Element[]=[],errors:string[]=[]
  const {displayScale,numberSize}=theme.math
  const gap=spacing===undefined?theme.math.gap:spacing/.75
  let height=0
  for(const row of rows){
    const display=row[0]?.display,number=row[0]?.number
    let line:Element[]=[],used=0,above=size,below=size*.32
    let bold=false
    function flush(){
      if(!line.length)return
      const offset=display?(width-used)/2:0
      for(const item of line){item.x+=offset;item.y+=height+above;items.push(item)}
      if(number)items.push({kind:'text',value:'('+number+')',x:0,y:height+(above+below-numberSize*1.32)/2,w:width,h:numberSize*1.32,size:numberSize,color,bold:false,align:'right'})
      height+=above+below+size*.12
      line=[];used=0;above=size;below=size*.32
    }
    for(const part of row){
      const shape=part.result
      if(shape&&'svg' in shape){
        const scale=size*(display?displayScale:1),wide=shape.width*scale,tall=shape.height*scale
        const padding=display?0:size*.14
        if(wide+2*padding+(number?2*(units(number)+2)*numberSize:0)>width)errors.push('公式过宽，请分行或减小字号')
        if(used+wide+2*padding>width)flush()
        above=Math.max(above,shape.ascent*scale);below=Math.max(below,tall-shape.ascent*scale)
        line.push({kind:'image',tex:part.text,x:used+padding,y:-shape.ascent*scale,w:wide,h:tall,data:dataUri(shape.svg,wide,tall,color)})
        used+=wide+2*padding
        continue
      }
      const text=part.display===undefined?part.text:shape?'[公式错误]':'…'
      if(!used&&text.startsWith('### '))bold=true
      for(const token of text.replace(/^### /,'').match(/\*\*|[A-Za-z0-9]+|./gu)??[]){
        if(token==='**'){bold=!bold;continue}
        const wide=Math.max(units(token)*size,spanWidth([{text:token,bold}],size,{font}))
        if(used+wide>width)flush()
        if(!used&&!token.trim())continue
        if(wide>width)errors.push('单行文字过长，请分行或精简')
        const last=line.at(-1)
        if(last?.kind==='text'&&last.bold===bold){last.value+=token;last.w+=wide}
        else line.push({kind:'text',value:token,x:used,y:-size,w:wide,h:size*1.32,size,color,bold,font})
        used+=wide
      }
    }
    flush();height+=gap
  }
  return {items,height:Math.max(0,height-gap),errors}
}
