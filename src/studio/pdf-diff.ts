import type {Element} from './geometry'

type Box={x:number;y:number;w:number;h:number}
export type Difference=Box & {label:string;element?:string}
export type Extracted={value:string;x:number;y:number}
export const width=960,height=540
const tile=20,cols=width/tile,rows=height/tile

export function pageOrder(pages:{hidden?:boolean}[],count:number,includeHidden=false){
  const order=pages.flatMap((p,i)=>includeHidden||!p.hidden?[i+1]:[])
  if(order.length!==count)throw Error(`预计 ${order.length} 页，实际 ${count} 页。请核对隐藏页和导出范围，页码不一致时无法逐页对照。`)
  return order
}

function area(a:Box,b:Box){
  return Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))
}
function identify(box:Box,items:Element[]):Difference{
  let score=.04,target:Element|undefined
  for(const node of items){
    const overlap=area(box,node)
    const weight=overlap/(box.w*box.h+node.w*node.h-overlap)
    if(weight>score){score=weight;target=node}
  }
  const label=target?.kind==='text'?`「${target.value.slice(0,24)}」附近`:target?{chart:'图表',table:'表格',rect:'图形',image:'图片'}[target.kind]+'区域':'局部画面'
  return {...box,label:label+'有差异',element:target?.id}
}

// Allow a one-pixel raster shift in both directions. An extra stroke may have
// a nearby match in only one image, so checking just one direction loses ink.
function matches(a:Uint8ClampedArray,b:Uint8ClampedArray,i:number,j:number){
  return Math.abs(a[i]-b[j])+Math.abs(a[i+1]-b[j+1])+Math.abs(a[i+2]-b[j+2])<108
}
function nearby(a:Uint8ClampedArray,b:Uint8ClampedArray,i:number,x:number,y:number){
  for(let dy=y? -1:0;dy<=(y===height-1?0:1);dy++)for(let dx=x? -1:0;dx<=(x===width-1?0:1);dx++){
    if((dx||dy)&&matches(a,b,i,i+4*(dy*width+dx)))return true
  }
  return false
}
export function regions(a:Uint8ClampedArray,b:Uint8ClampedArray,items:Element[]){
  if(a.length!==width*height*4||b.length!==a.length)throw Error('对照画布尺寸不一致')
  const bins=new Uint16Array(cols*rows)
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
    if(matches(a,b,i,i)||nearby(a,b,i,x,y)&&nearby(b,a,i,x,y))continue
    bins[Math.floor(y/tile)*cols+Math.floor(x/tile)]++
  }
  const result:{box:Box;count:number}[]=[]
  for(let start=0;start<bins.length;start++){
    if(bins[start]<16)continue
    let left=cols,top=rows,right=0,bottom=0,count=0
    const stack=[start]
    while(stack.length){
      const i=stack.pop()!
      if(bins[i]<16)continue
      count+=bins[i];bins[i]=0
      const x=i%cols,y=Math.floor(i/cols)
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y)
      if(x)stack.push(i-1)
      if(y)stack.push(i-cols)
      if(x<cols-1)stack.push(i+1)
      if(y<rows-1)stack.push(i+cols)
    }
    const s=1280/cols
    if(count>=50)result.push({box:{x:left*s,y:top*s,w:(right-left+1)*s,h:(bottom-top+1)*s},count})
  }
  return result.sort((a,b)=>b.count-a.count).map(({box})=>identify(box,items))
}

// PDF runs can split or combine native labels. A missing text layer in an
// image-only PDF gives no evidence of missing content. Compare only exact,
// unique matches; the visual pass covers glyphs, outlines and raster text.
const key=(s:string)=>s.normalize('NFKC').replace(/\s/g,'')
export function displaced(items:Element[],runs:Extracted[]){
  const labels=items.filter(n=>n.kind==='text'&&key(n.value).length>=3)
  const result:Difference[]=[]
  for(const node of labels){
    if(node.kind!=='text')continue
    const value=key(node.value)
    if(labels.some(n=>n!==node&&n.kind==='text'&&key(n.value)===value))continue
    const matches=runs.filter(r=>key(r.value)===value)
    if(matches.length!==1)continue
    const [{x,y}]=matches
    if(x>=node.x-10&&x<=node.x+node.w+10&&Math.abs(y-node.y-node.size)<Math.max(10,node.size*.42))continue
    result.push({x:node.x,y:node.y,w:node.w,h:node.h,label:`「${node.value.slice(0,24)}」文字位置变化`,element:node.id})
  }
  return result
}
