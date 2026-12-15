import {memo} from 'react'
import {layout,type Sheet} from './layout'
import type { Deck } from './model'
import {drawables,fontFamily} from './geometry'

export function Preview({deck,index,sheet}:{deck:Deck;index:number;sheet?:Sheet}){
  return <Canvas sheet={sheet??layout(deck,index)} title={deck.pages[index].title} index={index}/>
}
const Canvas=memo(function Canvas({sheet,title,index}:{sheet:Sheet;title:string;index:number}){
  return <svg className="draft-canvas" viewBox="0 0 1280 720" role="img"
    aria-label={'预览第 '+(index+1)+' 页 '+title}>
    {drawables(sheet.items).map((n,i)=>{
      if(n.kind==='image')return <image key={i} x={n.x} y={n.y} width={n.w} height={n.h} href={n.data}/>
      if(n.kind==='rect')return <rect key={i} x={n.x} y={n.y} width={n.w} height={n.h} fill={'#'+n.color}/>
      return <text key={i} x={n.x+(n.align==='right'?n.w:n.align?n.w/2:0)} textAnchor={n.align==='right'?'end':n.align?'middle':'start'} y={n.y+n.size} fill={'#'+n.color} fontSize={n.size}
        fontFamily={fontFamily(n.font)} letterSpacing={n.tracking} fontWeight={n.bold?700:400} xmlSpace="preserve">
        {n.runs?n.runs.map((run,index)=><tspan key={index} fontWeight={run.bold||n.bold?700:400}
          fill={run.color?'#'+run.color:undefined} fontSize={run.size} letterSpacing={run.tracking}
          fontFamily={run.font?fontFamily(run.font):undefined}>{run.text}</tspan>):n.value}
      </text>
    })}
  </svg>
})
