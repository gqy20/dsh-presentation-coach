import {blocks,listEntry,richLines,tableNode} from './course-blocks'
import {palettes,paperStyle,units,wrap,type Element} from './geometry'
import {footerOf,lines,type Deck,type Page} from './model'
import type {MathPage} from './formula'
import {mathFlow} from './math-layout'
import type {Frame} from './course'

export function academicTitle(value:string,cover=false){
  const {margin,ink}=paperStyle,width=1280-2*margin
  const size=cover?paperStyle.coverTitle:paperStyle.title
  const rows=wrap(value.trim(),width-20,size)
  return {height:rows.length*size*1.32,overflow:rows.length>(cover?3:2)||rows.some(row=>units(row)*size>width),
    draw(items:Element[],start=24){
      rows.forEach((value,index)=>items.push({kind:'text',value,x:margin,y:start+index*size*1.32,w:width,h:size*1.32,size,color:ink,bold:true}))
    }}
}

export function drawAcademic(deck:Deck,page:Page,items:Element[],errors:string[],warnings:string[],math?:MathPage){
  const kind=page.layout==='course'?page.course!.kind:page.layout==='cover'?'paper-cover':page.layout==='figure'?'figure-top':'paper-discussion'
  const accent=palettes[deck.theme][0],ink=paperStyle.ink,left=paperStyle.margin,width=1280-2*left
  const overview=kind==='paper-overview',cover=kind==='paper-cover',only=kind==='figure-only',summary=kind==='paper-summary'
  const bottom=footerOf(deck)==='none'?692:623
  const title=academicTitle(page.title,cover)
  if(title.overflow)errors.push('标题过长，请精简')
  function text(value:string,x:number,y:number,w:number,size:number,color:string,bold=false,center=false){
    if(units(value)*size>w)errors.push('单行文字过长，请分行或精简')
    items.push({kind:'text',value,x,y,w,h:size*1.32,size,color,bold,align:center?'center':undefined})
  }
  let top=title.height?46+title.height:26
  const table=kind==='paper-table'
  const body=lines(page).filter(line=>!table||!/^\|.*\|$/.test(line))
  const refs=page.layout==='course'?page.course!.images.filter(item=>item.role==='figure'):[]
  const figures=refs.map(item=>({frame:item as Frame,picture:Object.hasOwn(deck.assets??{},item.ref)?deck.assets![item.ref]:undefined}))
  if(!refs.length&&page.picture)figures.push({frame:{},picture:page.picture})
  if(only&&body.length)errors.push('纯图片页请清空正文，或切换到大图解读')
  const focus=kind==='figure-focus'
  const max=kind==='figure-grid'?6:kind==='figure-pair'?2:kind.startsWith('figure-')?1:0
  if(max&&(!figures.length||figures.length>max||kind==='figure-pair'&&figures.length!==2))
    errors.push(max===6?'实验图组需要 1 至 6 张图':'此版式需要 '+max+' 张图')
  if(!max&&figures.length)warnings.push('此版式不显示配图')
  if(!max&&!table&&!cover&&!body.length)errors.push('请填写正文')
  const size=page.textSize?page.textSize/.75:cover?paperStyle.coverBody:table||max?paperStyle.figureBody:paperStyle.body
  const gap=(page.paragraphGap??(max?paperStyle.figureGap:paperStyle.gap))/.75,pitch=size*1.4
  if(!math&&overview&&body.length){
    const lead=body.shift()!.replace(/^### /,'')
    const heading=richLines(lead,width-52,32)
    const height=heading.length*44+32
    if(top+height>bottom)errors.push('研究问题过长，请精简')
    items.push({kind:'rect',x:left,y:top,w:width,h:height,color:palettes[deck.theme][1]})
    heading.forEach((row,index)=>text(row.value,left+24,top+16+index*44,width-48,32,accent,true))
    top+=height
  }
  const indent=cover?0:44
  if(math&&table&&math.rows.some(row=>row[0]?.text.startsWith('|')&&row.some(part=>part.key)))errors.push('表格内公式请移到正文')
  const flow=math&&mathFlow(math.rows.filter(row=>!table||!row[0]?.text.startsWith('|')),width,size,gap*.75,page.textColor??ink,page.font)
  const entries=body.map(line=>cover?{text:line,marker:undefined}:listEntry(line))
  const groups=flow?[]:entries.map(entry=>richLines(entry.text.replace(/^### /,''),width-indent-16,size))
  const height=flow?.height??groups.reduce((sum,group)=>sum+group.length*pitch,0)+Math.max(0,body.length-1)*gap
  const start=cover?Math.max(30,(bottom-top-height)/2):24
  title.draw(items,start)
  const bodyTop=max||table?bottom-height:cover?start+top:top+24
  if(bodyTop+height>bottom+1||bodyTop<top)errors.push('正文超出版面，请缩小字号或拆页')
  if(flow){
    errors.push(...flow.errors)
    for(const item of flow.items)items.push({...item,x:item.x+left,y:item.y+bodyTop})
  }
  let cursor=bodyTop
  groups.forEach((group,index)=>{
    if(!cover)text(entries[index].marker??(summary?String(index+1):'◆'),left,cursor+size*.12,42,Math.min(size*.72,23),accent,true)
    for(const row of group){
      if(cursor+pitch<=bottom+1){
        text(row.value,left+indent,cursor,width-indent,size,page.textColor??ink,body[index].startsWith('### '))
        const node=items.at(-1)!
        if(node.kind==='text'){node.runs=row.runs;node.font=page.font}
      }
      cursor+=pitch
    }
    cursor+=gap
  })
  const available=bodyTop-top-(body.length?18:0)
  if(table){
    const rows=blocks(page.body).table
    if(!rows.length){errors.push('请填写 Markdown 表格');return}
    const node=tableNode(rows,{x:left,y:top,w:width,h:available},26,accent,ink,paperStyle.tableLine,errors)
    if(node)items.push(node)
  }
  if(!max||!figures.length)return
  if(focus)figures.unshift({frame:{caption:'原图'},picture:figures[0].picture})
  const count=figures.length,columns=count>=5||count===3?3:Math.min(count,2),rows=Math.ceil(count/columns)
  const cellWidth=(width-paperStyle.columnGap*(columns-1))/columns,cellHeight=(available-paperStyle.rowGap*(rows-1))/rows
  const captions=figures.map(({frame})=>wrap([frame.caption,frame.source].filter(Boolean).join(' · '),cellWidth-12,19))
  const captionRows=Math.max(...captions.map(group=>group.length))
  const imageHeight=cellHeight-(captionRows?captionRows*26+6:0)
  if(imageHeight<110||captionRows>3){errors.push('图文空间不足，请精简图注、正文或拆页');return}
  figures.forEach(({frame,picture},index)=>{
    if(!picture){errors.push('第 '+(index+1)+' 张配图缺失，请补图');return}
    const x=left+(index%columns)*(cellWidth+paperStyle.columnGap),y=top+Math.floor(index/columns)*(cellHeight+paperStyle.rowGap)
    const size=100/(frame.zoom??(focus&&index===1?200:100))
    const sizeY=frame.zoomY?100/frame.zoomY:size
    const ratio=picture.ratio*size/sizeY
    const w=Math.min(cellWidth,imageHeight*ratio)*(frame.scale??100)/100,h=w/ratio
    const offsetX=(frame.x??50)/100,offsetY=(frame.y??50)/100
    if(Math.min(w,h)<90)warnings.push('图 '+(index+1)+' 显示较小，建议单独展示')
    items.push({kind:'image',data:picture.data,w,h,x:x+(cellWidth-w)*(size===1?offsetX:.5),y:y+(imageHeight-h)*(sizeY===1?offsetY:.5),
      crop:size===1&&sizeY===1?undefined:{x:(1-size)*offsetX,y:(1-sizeY)*offsetY,size,sizeY}})
    captions[index].forEach((line,row)=>text(line,x,y+imageHeight+6+row*26,cellWidth,19,paperStyle.captionInk,false,true))
  })
}
