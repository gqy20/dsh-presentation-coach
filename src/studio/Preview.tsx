import {pathData} from './diagram'
import {memo} from 'react'
import {useFormulas} from './math-client'
import {layout,type Sheet} from './layout'
import type { Deck } from './model'
import {drawables,fontFamily} from './geometry'

export function Preview({deck,index,sheet,playable}:{deck:Deck;index:number;sheet?:Sheet;playable?:boolean}){
  const page=deck.pages[index]
  const ready=useFormulas(deck)
  const canvas=<Canvas sheet={sheet&&!(ready&&sheet.mathPending)?sheet:layout(deck,index)} title={page.title} index={index}/>
  const data=playable&&page.clip&&deck.assets?.[page.clip]?.data
  if(!data)return canvas
  const Player=data.startsWith('data:video/')?'video':'audio'
  return <div style={{position:'relative',width:'100%'}}>{canvas}
    <Player key={page.id} controls preload="metadata" src={data} onKeyDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}
      style={{position:'absolute',left:'15%',top:'11.6667%',width:'70%',height:'70%',background:'#192e33'}}/>
  </div>
}
const Canvas=memo(function Canvas({sheet,title,index}:{sheet:Sheet;title:string;index:number}){
  return <svg className="draft-canvas" viewBox="0 0 1280 720" role="img"
    aria-label={'预览第 '+(index+1)+' 页 '+title}>
    {drawables(sheet.items).map((n,i)=>{
      if(n.kind==='image'&&n.crop)return <svg key={i} x={n.x} y={n.y} width={n.w} height={n.h} overflow="hidden">
        <image x={-n.crop.x*n.w/n.crop.size} y={-n.crop.y*n.h/n.crop.sizeY} width={n.w/n.crop.size} height={n.h/n.crop.sizeY} href={n.data}/>
      </svg>
      if(n.kind==='image')return <image key={i} x={n.x} y={n.y} width={n.w} height={n.h} href={n.data}/>
      if(n.kind==='rect'&&n.path)return <path key={i} transform={'translate('+n.x+' '+n.y+')'} d={pathData(n.path)} fill={n.solid?'#'+n.color:'none'} stroke={n.solid?'none':'#'+n.color} strokeWidth={2.5}/>
      if(n.kind==='rect'&&n.shape==='circle')return <ellipse key={i} cx={n.x+n.w/2} cy={n.y+n.h/2} rx={n.w/2} ry={n.h/2} fill={'#'+n.color}/>
      if(n.kind==='rect'&&n.shape==='diamond')return <polygon key={i} points={[n.x+n.w/2,n.y,n.x+n.w,n.y+n.h/2,n.x+n.w/2,n.y+n.h,n.x,n.y+n.h/2].join(' ')} fill={'#'+n.color}/>
      if(n.kind==='rect')return <rect key={i} rx={n.radius} stroke={n.stroke?'#'+n.stroke:undefined} strokeWidth={1.5} x={n.x} y={n.y} width={n.w} height={n.h} fill={'#'+n.color}/>
      return <text key={i} x={n.x+(n.align==='right'?n.w:n.align?n.w/2:0)} textAnchor={n.align==='right'?'end':n.align?'middle':'start'} y={n.y+n.size} fill={'#'+n.color} fontSize={n.size}
        fontFamily={fontFamily(n.font)} letterSpacing={n.tracking} fontWeight={n.bold?700:400} xmlSpace="preserve">
        {n.runs?n.runs.map((run,index)=><tspan key={index} fontStyle={run.italic?'italic':undefined} fontWeight={run.bold||n.bold?700:400}
          fill={run.color?'#'+run.color:undefined} fontSize={run.size} letterSpacing={run.tracking}
          fontFamily={run.font?fontFamily(run.font):undefined}>{run.text}</tspan>):n.value}
      </text>
    })}
  </svg>
})
