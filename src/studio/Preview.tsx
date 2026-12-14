import {memo} from 'react'
import {layout,type Sheet} from './layout'
import type { Deck } from './model'

export function Preview({deck,index,sheet}:{deck:Deck;index:number;sheet?:Sheet}){
  return <Canvas sheet={sheet??layout(deck,index)} title={deck.pages[index].title} index={index}/>
}
const Canvas=memo(function Canvas({sheet,title,index}:{sheet:Sheet;title:string;index:number}){
  return <svg className="draft-canvas" viewBox="0 0 1280 720" role="img"
    aria-label={'预览第 '+(index+1)+' 页 '+title}>
    {sheet.items.map((n,i)=>{
      if(n.kind==='image')return <image key={i} x={n.x} y={n.y} width={n.w} height={n.h} href={n.data}/>
      if(n.kind==='rect')return <rect key={i} x={n.x} y={n.y} width={n.w} height={n.h} fill={'#'+n.color}/>
      return <text key={i} x={n.x} y={n.y+n.size} fill={'#'+n.color} fontSize={n.size}
        fontFamily="Microsoft YaHei, sans-serif" fontWeight={n.bold?700:400}>{n.value}</text>
    })}
  </svg>
})
