import {layout} from './layout'
import type { Deck } from './model'

export function Preview({deck,index}:{deck:Deck;index:number}){
  return <svg className="draft-canvas" viewBox="0 0 1280 720" role="img"
    aria-label={'预览第 '+(index+1)+' 页 '+deck.pages[index].title}>
    {layout(deck,index).items.map((n,i)=>{
      if(n.kind==='image')return <image key={i} x={n.x} y={n.y} width={n.w} height={n.h} href={n.data}/>
      if(n.kind==='rect')return <rect key={i} x={n.x} y={n.y} width={n.w} height={n.h} fill={'#'+n.color}/>
      return <text key={i} x={n.x} y={n.y+n.size} fill={'#'+n.color} fontSize={n.size}
        fontFamily="Microsoft YaHei, sans-serif" fontWeight={n.bold?700:400}>{n.value}</text>
    })}
  </svg>
}
