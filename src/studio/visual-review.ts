import type {Element} from './geometry'
import {decodedImage} from './decoded-image'
import type {Sheet} from './layout'
import type {Deck} from './model'
import {spanWidth} from './measure'
import type {Finding} from './quality'
import {visualAudit,type AuditCue} from './visual-audit'

type Picture=Extract<Element,{kind:'image'}>
type Text=Extract<Element,{kind:'text'}>
type Rect=Extract<Element,{kind:'rect'}>
type Box=Pick<Element,'x'|'y'|'w'|'h'>
type RGB=[number,number,number]
type Sample={rgb:RGB;alpha:number}
type Pixels=Map<Picture,(x:number,y:number)=>Sample>
const intersects=(a:Box,b:Box)=>a.x<b.x+b.w&&a.y<b.y+b.h&&b.x<a.x+a.w&&b.y<a.y+a.h
const rgb=(s:string):RGB=>[parseInt(s.slice(0,2),16),parseInt(s.slice(2,4),16),parseInt(s.slice(4,6),16)]
const blend=(a:RGB,b:RGB,t:number):RGB=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]
function luminance(color:RGB){
  const [r,g,b]=color.map(c=>c<=10.31475?c/3294.6:((c/255+.055)/1.055)**2.4)
  return .2126*r+.7152*g+.0722*b
}
export function ink(text:Text):Box{
  const runs=text.runs??[{text:text.value,bold:text.bold}]
  const w=spanWidth(runs,text.size,text)+runs.reduce((n,r)=>n+(r.tracking??text.tracking??0)*r.text.length,0)
  const x=text.x+(text.w-w)*(text.align==='center'?.5:text.align==='right'?1:0)
  return {x,y:text.y+text.size*.15,w,h:text.size*.88}
}
function fill(n:Rect,x:number,y:number):Sample|undefined{
  if(n.path||n.arrow)return
  const u=(x-n.x)/n.w,v=(y-n.y)/n.h
  if(n.shape==='circle'&&(u-.5)**2+(v-.5)**2>.25)return
  if(n.shape==='diamond'&&Math.abs(u-.5)+Math.abs(v-.5)>.5)return
  if(n.radius){
    const r=Math.min(n.radius,n.w/2,n.h/2)
    if(Math.hypot(Math.max(0,r-n.w*Math.min(u,1-u)),Math.max(0,r-n.h*Math.min(v,1-v)))>r)return
  }
  const g=n.gradient
  return g?{rgb:blend(rgb(n.color),rgb(g.to),u),alpha:g.fromOpacity*(1-u)+g.toOpacity*u}:{rgb:rgb(n.color),alpha:n.opacity??1}
}

// Work on the ink bounds, not the often much wider text frame. Unknown image
// colors invalidate contrast until decoded. Never infer opacity from a PNG box.
export function inspectVisual(page:number,items:Element[],pixels:Pixels=new Map()){
  const findings:Finding[]=[]
  const pictures=items.filter((n):n is Picture=>n.kind==='image')
  if(pictures.length===1&&pictures[0].w*pictures[0].h>=.78*1280*720&&
    items.every(n=>n.kind==='image'||n.kind==='rect'||(n.kind==='text'&&(!n.value.trim()||n.role==='footer')))){
    findings.push({page,element:pictures[0].id,code:'IMAGE_ONLY',level:'suggestion',fix:'大图页没有独立文字。若图中含标题、说明或图解，可拆成可编辑元素，纯照片页可保留'})
  }
  for(const [i,text] of items.entries()){
    if(text.kind!=='text'||!text.value.trim())continue
    const box=ink(text),element=text.id??String(i)
    const layers:{n:Rect|Picture;j:number}[]=[]
    for(const [j,n] of items.entries()){
      if((n.kind!=='rect'&&n.kind!=='image')||!intersects(n,box))continue
      // A routed line paints only the stroke. inspectDiagram tests its path.
      if(n.kind==='rect'&&n.route)continue
      if(n.kind==='rect'&&n.arrow){
        if(j>i&&(n.opacity??1)>.1)findings.push({page,element,code:'ARROW_OVER_TEXT',level:'warning',fix:`箭头 ${n.id??j} 穿过文字 ${element}，请移动箭头或标签`})
      }else layers.push({n,j})
    }
    if(!layers.length)continue
    const limit=text.size>=(text.bold?18.67:24)?3:4.5
    const fg=luminance(rgb(text.color)),uniform=!text.runs?.some(run=>run.color&&run.color!==text.color)
    // Most body lines sit entirely on one solid background.
    const single=layers.every(({n})=>n.kind==='rect'&&!n.gradient&&!n.radius&&!n.shape&&!n.path&&
      n.x<=box.x&&n.y<=box.y&&n.x+n.w>=box.x+box.w&&n.y+n.h>=box.y+box.h)
    // Mixed-color runs may hide a low-contrast emphasis inside otherwise
    // readable text. Test them only against a single known, flat backdrop.
    if(!uniform&&single&&layers.every(({j})=>j<i)){
      let background:RGB=[255,255,255]
      for(const {n} of layers)if(n.kind==='rect')background=blend(background,rgb(n.color),n.opacity??1)
      const l=luminance(background)
      for(const run of text.runs??[]){
        if(!run.text.trim())continue
        const value=luminance(rgb(run.color??text.color)),ratio=(Math.max(value,l)+.05)/(Math.min(value,l)+.05)
        const threshold=(run.size??text.size)>=(run.bold?18.67:24)?3:4.5
        if(ratio<threshold){
          findings.push({page,element,code:'LOW_CONTRAST',level:'warning',actual:Math.floor(ratio*100)/100,limit:threshold,
            fix:`文字 ${element} 内有局部字色对比度偏低，请检查分段字色`})
          break
        }
      }
      continue
    }
    const cols=single?1:Math.max(4,Math.min(32,Math.ceil(box.w/8))),rows=single?1:4,total=cols*rows
    let hidden=0,weak=0,lowest=Infinity,blocker='',uncertain=0
    for(let k=0;k<total;k++){
      const x=box.x+box.w*(k%cols+.5)/cols,y=box.y+box.h*(Math.floor(k/cols)+.5)/rows
      let bg:RGB|undefined=[255,255,255],transmission=1,unknown=false
      for(const {n,j} of layers){
        if(x<n.x||x>=n.x+n.w||y<n.y||y>=n.y+n.h)continue
        const sample=n.kind==='rect'?fill(n,x,y):pixels.get(n)?.(x,y)
        if(!sample){
          if(n.kind==='image'){
            if(j<i)bg=undefined
            else if(n.data.startsWith('data:image/jpeg;')){transmission=0;blocker=n.id??String(j)}
            else if(!n.tex&&!n.svg)unknown=true
          }
          continue
        }
        if(j>i){
          transmission*=1-sample.alpha
          if(sample.alpha>.1)blocker=n.id??String(j)
        }else if(sample.alpha===1)bg=sample.rgb
        else if(bg&&sample.alpha>0)bg=blend(bg,sample.rgb,sample.alpha)
      }
      if(transmission<.02)hidden++
      if(unknown)uncertain++
      if(!uniform||!bg||transmission<.98)continue
      const l=luminance(bg),ratio=(Math.max(fg,l)+.05)/(Math.min(fg,l)+.05)
      if(ratio<limit){weak++;lowest=Math.min(lowest,ratio)}
    }
    if(hidden>=total*.12){
      const full=hidden===total
      findings.push({page,element,code:full?'TEXT_OCCLUDED':'TEXT_PARTLY_OCCLUDED',level:full?'error':'warning',actual:Math.round(hidden/total*100),limit:0,
        fix:`文字 ${element} ${full?'全部':'部分'}被上层元素遮住，请把文字移到 ${blocker} 上方或调整位置`})
    }else if(uncertain>=total*.5){
      findings.push({page,element,code:'CHECK_IMAGE_ALPHA',level:'suggestion',fix:`请预览确认前景图片的透明区域未遮住文字 ${element}`})
    }else if(weak>=total*.4){
      findings.push({page,element,code:'LOW_CONTRAST',level:'warning',actual:Math.floor(lowest*100)/100,limit,
        fix:`文字 ${element} 与背景对比度偏低，请换字色、移动文字或在图文之间增加遮罩`})
    }
  }
  const rank={error:0,warning:1,suggestion:2}
  return findings.sort((a,b)=>rank[a.level]-rank[b.level])
}

// Decode only intersecting local raster images, one at a time. Retain at most
// a 320×180 sample per placement and never return image bytes in findings.
async function samplePicture(n:Picture){
  const image=await decodedImage(n.data)
  const canvas=document.createElement('canvas')
  const w=canvas.width=Math.max(1,Math.min(320,Math.ceil(n.w/4)))
  const h=canvas.height=Math.max(1,Math.min(180,Math.ceil(n.h/4)))
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  const {x,y,size,sizeY}=n.crop??{x:0,y:0,size:1,sizeY:1}
  ctx.drawImage(image,x*image.width,y*image.height,size*image.width,sizeY*image.height,0,0,w,h)
  const bytes=ctx.getImageData(0,0,w,h).data
  return (px:number,py:number):Sample=>{
    const pos=4*(Math.floor((py-n.y)/n.h*h)*w+Math.floor((px-n.x)/n.w*w))
    return {rgb:[bytes[pos],bytes[pos+1],bytes[pos+2]],alpha:bytes[pos+3]/255}
  }
}
export async function reviewPixels(page:number,sheet:Sheet){
  if(typeof document==='undefined'||typeof Image==='undefined')return
  const pixels:Pixels=new Map()
  const boxes=sheet.items.filter((n):n is Text=>n.kind==='text'&&!!n.value.trim()).map(ink)
  for(const n of sheet.items){
    if(n.kind!=='image'||!/^data:image\/(?:jpeg|png|webp);base64,/.test(n.data)||!boxes.some(box=>intersects(box,n)))continue
    try{
      const sampler=await samplePicture(n)
      if(sampler)pixels.set(n,sampler)
    }catch{/* Preserve the static finding if the browser cannot decode the asset. */}
  }
  if(!pixels.size)return
  const codes=new Set(['IMAGE_ONLY','TEXT_OCCLUDED','TEXT_PARTLY_OCCLUDED','CHECK_IMAGE_ALPHA','LOW_CONTRAST','ARROW_OVER_TEXT'])
  sheet.findings=[...inspectVisual(page,sheet.items,pixels),...sheet.findings.filter(item=>!codes.has(item.code))]
}

export type VisualIssue=AuditCue|{page:number;code:'LOW_CONTRAST'|'DENSE_TEXT'|'REPEATED_LAYOUT'|'DENSITY_SPIKE';level:'warning'|'suggestion';message:string;element?:string}
const special=new Set(['paper-cover','paper-header','figure-only','defense-cover','defense-section','defense-agenda','defense-closing','agenda','divider','closing','poster'])
const ancillary=new Set(['title','subtitle','footer','source','caption','pageNumber','eyebrow'])
type Frame={page:number;signature:string;density:number;lines:number}

// These are review cues, not export failures. Ignore page furniture and
// estimate text coverage from the glyph runs, not the often full-width frames.
function frame(page:number,sheet:Sheet):Frame{
  const anchors:string[]=[]
  let area=0,lines=0
  for(const n of sheet.items){
    if(n.kind==='rect'||ancillary.has(n.role??'')||n.origin?.field==='title'||n.origin?.field==='source')continue
    if(n.kind==='image'&&(n.usage==='logo'||n.usage==='background'))continue
    if(n.kind==='text'){
      if(!n.value.trim())continue
      if(n.size>0&&n.w>0&&n.h>0){
        const box=ink(n)
        area+=Math.max(0,Math.min(n.w,box.w))*Math.min(n.h,box.h)
        lines++
      }
    }
    anchors.push([n.kind,n.role,Math.round(n.x/80),Math.round(n.y/60),Math.round(n.w/80),Math.round(n.h/60)].join('/'))
  }
  return {page,signature:anchors.sort().join('|'),density:area/(1280*720),lines}
}

export function visualReview(deck:Deck,sheets:Sheet[],numbers?:number[],cues=visualAudit(deck,sheets,numbers).cues):VisualIssue[]{
  const result:VisualIssue[]=[...cues]
  let a:Frame|undefined,b:Frame|undefined,repeat=0
  for(const [index,sheet] of sheets.entries()){
    const page=numbers?.[index]??index+1,p=deck.pages[page-1]
    if(!p||p.hidden||p.clip||p.layout==='cover'||special.has(p.course?.kind??'')||sheet.mathPending){
      a=b=undefined;repeat=0;continue
    }
    // Reuse the pixel-aware pass. Unknown raster colors must not be replaced
    // with an assumed white background in the gallery or in an audit.
    for(const f of sheet.findings)if(f.code==='LOW_CONTRAST'){
      result.push({page,code:'LOW_CONTRAST',level:'warning',element:f.element,
        message:f.actual===undefined?f.fix:`${f.fix}（${f.actual}:1，建议至少 ${f.limit}:1）`})
    }
    if(b&&page!==b.page+1){a=b=undefined;repeat=0}
    const c=frame(page,sheet)
    repeat=c.signature&&c.signature===b?.signature?repeat+1:1
    if(repeat===3)result.push({page,code:'REPEATED_LAYOUT',level:'suggestion',message:`第 ${page-2} 至 ${page} 页连续使用相似构图，可核对视觉节奏，保留刻意的逐步演示`})
    if(c.lines>=8&&c.density>=.24)result.push({page,code:'DENSE_TEXT',level:'suggestion',
      message:`正文有 ${c.lines} 个文字块，估算覆盖页面 ${Math.round(c.density*100)}%，建议精简或拆页`})
    // A dense middle page already has an actionable suggestion. Flag only
    // additional local spikes, never bridge a hidden or unauthorized page.
    if(a&&b&&a.signature&&c.signature&&b.lines>=6&&b.density>=.15&&!(b.lines>=8&&b.density>=.24)&&
      b.density>=3*Math.max(a.density,c.density)&&a.lines&&c.lines){
      result.push({page:b.page,code:'DENSITY_SPIKE',level:'suggestion',
        message:`与第 ${a.page}、${c.page} 页相比，正文占用面积明显增加，建议留出阅读时间或分步展示`})
    }
    a=b;b=c
  }
  return result.sort((x,y)=>x.page-y.page)
}
