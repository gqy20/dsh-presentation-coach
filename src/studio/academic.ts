import {lineWidth} from './measure'
import {drawDiagram} from './diagram'
import {px,scaleOf} from './type-scale'
import {citation} from './citations'
import {blocks,listEntry,richLines,tableNode} from './course-blocks'
import {palettes,paperStyle,typography,units,wrap,type Element} from './geometry'
import {footerOf,lines,type Deck,type Page} from './model'
import type {MathPage} from './formula'
import {mathFlow} from './math-layout'
import type {Frame} from './course'

export function defenseTitle(deck:Deck,page:Page,section:string){
  const titleSize=px(scaleOf(deck.design?.scale).title),pitch=Math.ceil(titleSize*1.32)
  const config=deck.design?.defense,brand=deck.design?.brand
  const mode=page.headerMode??(deck.design?.numbering===false?'none':config?.prefix??'number')
  const color=config?.color??'206250',part='Part '+section.split('.')[0]
  if(mode!=='brand'&&mode!=='title'){
    return academicTitle(page.title,false,mode==='none'?'':mode==='part'?part:section,brand?.logo?260:0,color,titleSize)
  }
  const summary=mode==='title',label=summary?page.title:part
  const font=summary?typography.font:'Calibri',size=summary?titleSize:28/.75
  const mark=brand?.background,icon=mark&&deck.assets?.[mark]
  const left=icon?72:12
  const end=summary?Math.max(183,left+Math.ceil(units(label)*size)+24):189+Math.max(0,part.length-6)*20
  const x=end+21,width=(brand?.logo?966:1230)-x
  const tracking=(page.headerTracking??0)/.75
  const rows=summary?[]:richLines(page.title,width-12,titleSize+tracking)
  return {height:Math.max(46,rows.length*pitch),overflow:end>(brand?.logo?966:1230)||rows.length>2||
    rows.some(row=>units(row.value)*titleSize>width),draw(items:Element[]){
    items.push({kind:'rect',x:icon?30:0,y:7,w:end-(icon?30:0),h:49,color})
    if(icon){
      items.push({kind:'rect',shape:'circle',x:0,y:1.5,w:60,h:60,color:'FFFFFF'})
      const w=Math.min(58,58*icon.ratio),h=w/icon.ratio
      items.push({kind:'image',asset:mark||undefined,data:icon.data,x:(58-w)/2,y:33-h/2,w,h})
    }
    items.push({kind:'text',role:'chapterNumber',value:label,x:left,y:34-size*.66,w:end-left-10,h:size*1.32,
      size,font,color:'FFFFFF',bold:true,align:'right',runs:[{text:label,font,bold:true}]})
    rows.forEach(({value,runs},i)=>items.push({kind:'text',value,x,tracking,y:34-pitch/2+pitch*i,w:width,h:pitch,size:titleSize,role:"title",color,bold:true,
      font:typography.font,runs:(runs??[{text:value,bold:true}]).map(r=>({...r,font:typography.font}))}))
  }}
}
export function academicTitle(value:string,cover=false,section='',reserve=0,ink:string=paperStyle.ink,override?:number){
  const {margin}=paperStyle
  const size=override??(cover?paperStyle.coverTitle:reserve===260&&!!section?
    Math.max(32,Math.min(paperStyle.title,Math.floor((1280-2*margin-reserve-36)/Math.max(1,units(value)+units(section))))):paperStyle.title)
  // YaHei digits have a shorter cap height than CJK glyphs. Match optical centers.
  const numberOffset=size*.025
  const numberWidth=section?Math.ceil(units(section)*size)+6:0
  const offset=section?numberWidth+8:0
  const width=1280-2*margin-offset-reserve
  const title=value.trim()
  const rows=richLines(title,width-20,size)
  return {height:rows.length*size*1.32,overflow:rows.length>(cover?3:2)||rows.some(row=>units(row.value)*size>width),
    draw(items:Element[],start=24){
      if(section)items.push({kind:'text',value:section,x:margin,y:start+numberOffset,w:numberWidth,h:size*1.32,size,color:ink,bold:true})
      rows.forEach(({value,runs},index)=>items.push({kind:'text',role:'title',value,runs,x:margin+offset,y:start+index*size*1.32,w:width,h:size*1.32,size,color:ink,bold:true}))
    }}
}

function headerSource(value:string){
  const source=value.trim()
  return /^组会(?:讨论|汇报)(?:\s*[·•｜|—-]?\s*\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}日?)?$/.test(source)?'':source
}

export function drawAcademic(deck:Deck,page:Page,items:Element[],errors:string[],warnings:string[],math?:MathPage,section=''){
  const scale=scaleOf(deck.design?.scale)
  const defense=deck.design?.defense
  const kind=page.course?.kind==='defense-roadmap'?'figure-top':page.course?.kind==='defense-schedule'?'paper-table':page.layout==='course'?page.course!.kind:page.layout==='cover'?'paper-cover':page.layout==='figure'?'figure-top':'paper-discussion'
  const accent=defense?.color??palettes[deck.theme][0],ink=paperStyle.ink,left=paperStyle.margin,width=1280-2*left
  const overview=kind==='paper-overview',cover=kind==='paper-cover',only=kind==='figure-only',summary=kind==='paper-summary'
  let bottom=footerOf(deck)==='none'?692:623
  const raw=!defense&&deck.design?.topSource&&!cover&&kind!=='paper-header'?headerSource(page.source):''
  const {value:source,runs}=citation(deck.design??{},raw,page.figureLabel)
  const sourceSize=runs?14/.75:18
  const reserve=source?Math.min(runs?460:360,Math.ceil(units(source)*sourceSize)+36):0
  const title=defense&&!cover&&kind!=='paper-header'?defenseTitle(deck,page,section):academicTitle(page.title,cover,(deck.design?.numbering??!!page.section)&&!cover&&kind!=='paper-header'&&!/^(参考文献|致谢|目录|references|thanks)$/i.test(page.title.trim())&&page.title.trim()?section:'',defense&&deck.design?.brand?.logo?260:reserve,defense?accent:ink)
  if(title.overflow)errors.push('标题超出区域 · 精简标题')
  function text(value:string,x:number,y:number,w:number,size:number,color:string,bold=false,center=false,role?:string,measuredWidth?:number){
    if((measuredWidth??units(value)*size)>w)errors.push('单行文字过长 · 分行或精简')
    items.push({kind:'text',role,value,x,y,w,h:size*1.32,size,color,bold,align:center?'center':undefined})
  }
  let top=title.height?46+title.height:26
  if(source){
    const rows=wrap(source,reserve-32,sourceSize)
    if(rows.length>2)errors.push('页眉来源过长 · 缩短来源或关闭页眉来源')
    let cursor=0
    rows.slice(0,2).forEach((value,i)=>{
      const start=source.indexOf(value,cursor)
      cursor=start+value.length
      let offset=0
      const parts=runs?.map(run=>{
        const text=run.text.slice(Math.max(0,start-offset),Math.max(0,cursor-offset))
        offset+=run.text.length
        return {...run,text}
      }).filter(run=>run.text)
      items.push({kind:'text',value,runs:parts,x:left+width-reserve+24,y:rows.length===1?37:25+i*24,
        w:reserve-24,h:24,size:sourceSize,color:paperStyle.captionInk,bold:false,align:'right'})
    })
    top=Math.max(top,90)
  }
  if(page.course?.kind==='defense-roadmap'&&page.body.trim().startsWith('{')){
    title.draw(items)
    drawDiagram(deck,page,items,errors,top,bottom)
    return
  }
  const table=kind==='paper-table'
  const figureGap=deck.design?.figureGap??36,tableGap=page.table?.gap??deck.design?.tableGap??48
  const widths=table?lines(page).find(line=>line.startsWith('@widths ')):undefined
  const conclusionAlign=table||kind.startsWith('figure-')?lines(page).find(line=>/^@align (left|center)$/.test(line)):undefined
  const body=lines(page).filter(line=>line!==conclusionAlign&&(!table||line!==widths&&!/^\|.*\|$/.test(line)))
  const takeaway=!math&&(table||kind.startsWith('figure-'))&&body.at(-1)?.startsWith('> ')?body.pop()!.slice(2):''
  const takeawayStart=items.length
  if(takeaway){
    const size=22/.75
    const rows=richLines(takeaway,width-24,size)
    if(rows.length>2)errors.push('核心结论过长 · 精简结论')
    const start=bottom-rows.length*size*1.4
    rows.forEach((row,i)=>{
      text(row.value,left,start+i*size*1.4,width,size,ink,!row.runs?.some(run=>run.bold),true)
      const node=items.at(-1)!
      if(node.kind==='text')node.runs=row.runs
    })
    bottom=start-(table?tableGap:figureGap)
  }
  const takeawayEnd=items.length
  const refs=page.layout==='course'?page.course!.images.filter(item=>item.role==='figure'):[]
  const figures=refs.map(item=>({frame:item as Frame,picture:Object.hasOwn(deck.assets??{},item.ref)?deck.assets![item.ref]:undefined}))
  if(!refs.length&&page.picture)figures.push({frame:{},picture:page.picture})
  if(only&&(body.length||takeaway))errors.push('纯图片页含正文 · 清空正文或切换版式')
  const focus=kind==='figure-focus'
  const header=kind==='paper-header'
  const direction=kind==='figure-top'?deck.design?.direction??'top':kind.slice(7)
  const side=body.length&&['figure-top','figure-auto','figure-left','figure-right'].includes(kind)&&
    (direction==='auto'?(figures[0]?.picture?.ratio??2)<1.35:direction==='left'||direction==='right')
  const ratio=figures[0]?.picture?.ratio??1.4
  const adaptive=!!side&&!defense&&!math&&deck.design?.share===undefined
  const pairSide=side&&figures.length===2
  const combined=pairSide?2*Math.max(ratio,figures[1].picture?.ratio??ratio):ratio
  const preferred=Math.min(.61,Math.max(pairSide ? .45 : .35,combined*(bottom-top-56)/width+.06))
  // Reserve room for the longest paragraphs before assigning the illustration column.
  const longest=Math.max(0,...body.map(v=>units(v.replace(/[*]/g,''))))
  const textReserve=Math.min(.54,Math.max(.38,(longest*px(page.textSize??22)+56)/width))
  const wide=adaptive&&!pairSide&&ratio>=1.45&&body.length<=4
  const compactSide=wide&&ratio>=2.2&&page.bulletShape==='none'&&body.reduce((n,s)=>n+units(s),0)<100
  const share=compactSide ? .74:wide?Math.min(.7,Math.max(.6,ratio*.32),1-Math.min(.4,Math.max(.3,textReserve*.6))):
    adaptive?Math.min(preferred,1-textReserve,body.length>=4 ? .51 : .59):undefined
  const autoShare=defense?Math.max(42,Math.min((page.textSize??24)>=24?58:64,42+(ratio-.6)*18)):60
  const imageWidth=side?width*(share??(deck.design?.share??autoShare)/100):width
  const notes=['figure-top','figure-pair','figure-grid'].includes(kind)?page.figureNotes:undefined
  const split=notes==='right'&&!side&&!math&&body.length>0&&
    (kind==='figure-pair'||kind==='figure-top'&&figures.length===1)
  const pair=split&&kind==='figure-pair'
  const wideRight=(figures[1]?.picture?.ratio??0)>2
  const columnWidth=pair?(width-paperStyle.columnGap)*(wideRight ? .43 : .51):width*(body.some(s=>units(s)>18) ? .43 : .55)
  const textWidth=side?width-imageWidth-paperStyle.columnGap:split?width-columnWidth-paperStyle.columnGap:width
  const imageLeft=side&&direction==='right'?left+width-imageWidth:left
  const columnStart=split||side&&direction!=='right'?left+width-textWidth:left
  let textLeft=columnStart
  const max=pairSide?2:header?1:kind==='figure-grid'?6:kind==='figure-pair'?2:kind.startsWith('figure-')?1:0
  if(max&&(!figures.length||figures.length>max||kind==='figure-pair'&&figures.length!==2))
    errors.push(max===6?'实验图组需要 1–6 张图':'此版式需要 '+max+' 张图')
  if(!max&&figures.length)warnings.push('当前版式不显示配图')
  if(!max&&!table&&!cover&&!body.length)errors.push('正文缺失 · 填写正文')
  const grouped=side&&body.some(line=>line.startsWith('### '))
  const size=page.textSize?page.textSize/.75:!cover&&deck.design?.scale?.body?px(scale.body):cover?paperStyle.coverBody:side?32:max?22/.75:table?paperStyle.figureBody:paperStyle.body
  const gap=(page.paragraphGap??(max?paperStyle.figureGap:paperStyle.gap))/.75
  // Extended discussion: optional lead, two matched (heading, evidence, question) groups and conclusion.
  const discussion=body.length===7?['',...body]:body
  if(kind==='paper-discussion'&&!math&&discussion.length===8&&discussion[1].startsWith('### ')&&discussion[4].startsWith('### ')&&discussion[7].startsWith('> ')){
    const [lead,a,first,questionA,b,second,questionB,conclusion]=discussion
    title.draw(items)
    const col=(width-96)/2
    const rows=[
      {values:lead?[lead]:[],pt:size,w:width,space:0},
      {values:[a.slice(4),b.slice(4)],pt:size+4,w:col-58,space:lead?64:0},
      {values:[first,second],pt:size,w:col,space:22},
      {values:[questionA,questionB],pt:size,w:col,space:10},
      {values:[conclusion.slice(2)],pt:size,w:width,space:64}
    ].map(row=>{
      const columns=row.values.map(v=>v.split('<br>').flatMap(line=>richLines(line,row.w-12,row.pt)))
      return {...row,columns,height:Math.max(0,...columns.map(lines=>lines.length))*row.pt*1.46}
    })
    // Center the visible block in its half of the slide, keeping a shared left edge.
    const blocksBySide=[0,1].map(side=>{
      let span=0,box=0
      for(const {columns,pt} of rows.slice(1,4)){
        const offset=columns===rows[1].columns?58:0
        for(const {value} of columns[side]){
          const estimated=units(value)*pt
          span=Math.max(span,offset+estimated/1.04)
          box=Math.max(box,offset+estimated+12)
        }
      }
      return {x:320+side*640-span/2,w:Math.min(col,box)}
    })
    const used=rows.reduce((sum,r)=>sum+r.space+r.height,0)
    if(used>bottom-top){errors.push('讨论内容过长 · 精简两栏文字');return}
    let y=top+(bottom-top-used)/2
    rows.forEach(({columns,pt,w,space,height},index)=>{
      y+=space
      columns.forEach((lines,j)=>{
        const block=columns.length===2?blocksBySide[j]:undefined
        const x=block?.x??left
        const inset=index===1?58:0
        if(index===1)text(j?'02':'01',x,y+1,52,pt,accent,true)
        lines.forEach((row,k)=>{
          text(row.value,x+inset,y+k*pt*1.46,block?block.w-inset:w,pt,index===1?accent:page.textColor??ink,index===1||index===2,index===4)
          const item=items.at(-1)!
          if(item.kind==='text'){item.runs=row.runs;item.font=page.font}
        })
      })
      y+=height
    })
    return
  }
  if(kind==='paper-discussion'&&!math&&body.length===6&&body[1].startsWith('### ')&&body[3].startsWith('### ')&&body[5].startsWith('> ')){
    title.draw(items)
    const col=(width-96)/2
    function paragraph(value:string,x:number,y:number,w:number,pt:number,color:string,bold=false,center=false){
      const rows=richLines(value,w-12,pt)
      for(const row of rows){
        text(row.value,x,y,w,pt,color,bold,center)
        const item=items.at(-1)!
        if(item.kind==='text'){item.runs=row.runs;item.font=page.font}
        y+=pt*1.48
      }
      return y
    }
    const leadEnd=paragraph(body[0],left,top+8,width,size,ink)
    const end=body[5].slice(2)
    const footSize=Math.min(size,30)
    const footTop=bottom-32-richLines(end,width-44,footSize).length*footSize*1.48
    const headingSize=size+5
    const h=Math.max(...[1,3].map(i=>richLines(body[i].slice(4),col-12,headingSize).length*headingSize*1.48))
    const contentHeight=h+16+Math.max(...[2,4].map(i=>richLines(body[i],col-12,size).length*size*1.48))
    const space=(footTop-leadEnd-contentHeight)/2
    if(space<24){errors.push('讨论内容过长 · 精简两栏文字');return}
    const y=leadEnd+space
    items.push({kind:'rect',x:640,y,w:2,h:contentHeight,color:paperStyle.tableLine})
    for(const i of [1,3]){
      const x=i===1?left:left+col+96
      paragraph(body[i].slice(4),x,y,col,headingSize,accent,true)
      paragraph(body[i+1],x,y+h+16,col,size,page.textColor??ink)
    }
    items.push({kind:'rect',x:left,y:footTop,w:width,h:bottom-footTop,color:palettes[deck.theme][1]})
    paragraph(end,left+16,footTop+16,width-32,footSize,ink,false,true)
    return
  }
  if(!math&&overview&&body.length){
    const lead=body.shift()!.replace(/^### /,'')
    const heading=richLines(lead,width-52,32)
    const height=heading.length*44+32
    if(top+height>bottom)errors.push('研究问题过长 · 精简问题')
    items.push({kind:'rect',x:left,y:top,w:width,h:height,color:palettes[deck.theme][1]})
    heading.forEach((row,index)=>{
      text(row.value,left+24,top+16+index*44,width-48,32,accent,true)
      const item=items.at(-1)!
      if(item.kind==='text')item.runs=row.runs
    })
    top+=height
  }
  const center=header||(notes&&!side?notes==='center':conclusionAlign?conclusionAlign==='@align center':deck.design?.align==='center')
  const shape=page.bulletShape??(deck.design?.bullets===false?'none':deck.design?.bulletShape??'circle')
  const diameter=size*(page.bulletSize??deck.design?.bulletSize??38)/100
  const bulletGap=page.bulletGap??deck.design?.bulletGap??18
  const references=page.layout==='points'&&body.length>0&&body.every(line=>/^\[\d{1,3}\]\s+\S/.test(line))
  const entries=body.map(line=>references?{marker:line.split(/\s/)[0],text:line.replace(/^\[\d+\]\s+/,'')}:cover?{text:line,marker:undefined}:listEntry(line))
  const gutter=summary||entries.some(entry=>entry.marker)?Math.max(44,diameter+bulletGap):diameter+bulletGap
  const indent=references?size*(entries.some(entry=>(entry.marker?.length??0)>3)?3:2):cover||header||grouped||max&&body.length===1||(table||max&&!side)&&center||shape==='none'?0:gutter
  if(math&&table&&math.rows.some(row=>row[0]?.text.startsWith('|')&&row.some(part=>part.key)))errors.push('表格内公式请移到正文')
  const flow=math&&mathFlow(math.rows.filter(row=>!table||!row[0]?.text.startsWith('|')),textWidth,size,gap*.75,page.textColor??ink,page.font)
  const lineSize=(i:number)=>defense&&grouped&&body[i].startsWith('### ')?Math.max(size,px(scale.heading)):size
  const linePitch=(i:number)=>lineSize(i)*scale.lineHeight
  if(defense&&body.length&&size*.75<scale.minBody)warnings.push('答辩正文小于 '+scale.minBody+' pt，建议调整图文比例或拆页')
  const face={font:page.font,latinFont:page.latinFont??deck.design?.latinFont,latinScale:page.latinScale??deck.design?.latinScale,
    codeFont:page.codeFont??deck.design?.codeFont,bibliography:references}
  const wrapGroups=(margin:number)=>flow?[]:entries.map((entry,i)=>{
    const value=entry.text.replace(/^### /,'')
    const room=textWidth-indent-16-2*margin
    const rows=richLines(value,room,lineSize(i),undefined,{...face,bold:body[i].startsWith('### ')})
    if(references){
      const split=value.match(/^(.*)\s+(doi:\S+)$/i)
      if(split&&rows.length>1)return split.slice(1).flatMap(part=>richLines(part,room,lineSize(i),undefined,face))
      // Move the publication details together when a year or page range would be stranded.
      const journal=value.match(/^(.+?\.)\s+(\*[^*]+\*\s+\*\*[^*]+\*\*.*)$/)
      if(journal&&rows.length>1&&rows.at(-1)!.value.length<24){
        const balanced=journal.slice(1).flatMap(part=>richLines(part,room,lineSize(i),undefined,face))
        if(balanced.length===rows.length)return balanced
      }
      return rows
    }
    if(!adaptive)return rows
    // Use the exporter's conservative width too when the measured font is narrower.
    const fits=rows.every(r=>units(r.value)*lineSize(i)<=room+16)
    const safe=fits?rows:richLines(value,room,lineSize(i))
    const awkward=(lines:typeof safe)=>lines.length>1&&(lines.at(-1)!.value.trim().length<=2||
      lines.some(row=>/[（(]$/.test(row.value.trimEnd())))
    if(awkward(safe)){
      for(const factor of [.95,.9,.85,.8]){
        const trial=richLines(value,room*factor,lineSize(i))
        if(trial.length===safe.length&&!awkward(trial))return trial
      }
      warnings.push('正文有孤字或行末开括号，建议调整栏宽或缩短文字')
    }
    return safe
  })
  let groups=wrapGroups(0)
  let margin=0
  // Inset plain academic lists only while each paragraph keeps its line count.
  if(page.layout==='points'&&!defense&&!references&&!flow&&!side&&!max&&!table&&!page.vectors?.length&&!page.clip&&
    !center&&!conclusionAlign&&deck.design?.align===undefined&&body.length){
    for(const fraction of [.06,.03]){
      const candidate=Math.round(textWidth*fraction)
      const trial=wrapGroups(candidate)
      if(trial.some((rows,i)=>rows.length>groups[i].length))continue
      groups=trial
      margin=candidate
      textLeft+=margin
      break
    }
  }
  // Center the list as one block, keeping a common bullet and text baseline.
  if(!side&&!flow&&!center&&(split||notes==='block'||defense&&!notes&&!conclusionAlign&&max&&body.length>1&&deck.design?.align===undefined)){
    const used=Math.max(0,...groups.flat().map(row=>units(row.value)*size))+indent
    textLeft+=Math.max(0,(textWidth-used)/2)
  }
  const bodyWidth=textWidth-(textLeft-columnStart)-margin
  const after=(i:number)=>i===body.length-1?0:grouped?(body[i+1].startsWith('### ')?Math.max(24,gap):4):gap
  const height=flow?.height??groups.reduce((sum,group,i)=>sum+group.length*linePitch(i)+after(i),0)
  const start=cover?Math.max(30,(bottom-top-height)/2):24
  const titleTop=header?bottom-height-title.height-16:start
  const begin=items.length
  title.draw(items,titleTop)
  if(header){
    for(const node of items.slice(begin))if(node.kind==='text')node.align='center'
    top=26
  }
  const bodyTop=side?top+(bottom-top-height)/2:max||table?bottom-height:cover?start+top:top+24
  if(bodyTop+height>bottom+1||bodyTop<top)errors.push('正文超出版面，请缩小字号或拆页')
  if(flow){
    errors.push(...flow.errors)
    for(const item of flow.items)items.push({...item,x:item.x+textLeft,y:item.y+bodyTop})
  }
  const bodyStart=items.length
  let cursor=bodyTop
  groups.forEach((group,index)=>{
    const heading=body[index].startsWith('### ')
    const inset=heading?0:indent
    if(inset){
      const marker=entries[index].marker??(summary?String(index+1):undefined)
      if(marker){
        const markerSize=references?size:Math.min(size*.72,23)
        text(marker,textLeft,cursor+(size-markerSize)*.6,references?indent:42,markerSize,references?page.textColor??ink:accent,!references,false,references?'body':undefined)
      }else if(shape!=='none'){
        const h=shape==='dash'?diameter*.25:diameter
        items.push({kind:'rect',shape,x:textLeft+indent-bulletGap-diameter,y:cursor+size*.62-h/2,w:diameter,h,color:accent})
      }
    }
    for(const row of group){
      if(cursor+linePitch(index)<=bottom+1){
        text(row.value,textLeft+inset,cursor,bodyWidth-inset,lineSize(index),heading?accent:page.textColor??ink,heading,center,heading?'heading':'body',
          references?lineWidth(row.runs??[{text:row.value,bold:false}],size,face)(row.value,0):undefined)
        const node=items.at(-1)!
        if(node.kind==='text'){node.runs=row.runs;node.font=page.font}
      }
      cursor+=linePitch(index)
    }
    cursor+=after(index)
  })
  const available=side?bottom-top:header?titleTop-top-20:bodyTop-top-(body.length?figureGap:0)
  if(table){
    const {table:rows,alignments}=blocks(page.body)
    if(!rows.length){errors.push('表格缺失 · 填写 Markdown 表格');return}
    const options={...deck.design?.table,...page.table}
    const design={...deck.design,table:options,latinFont:page.latinFont??deck.design?.latinFont,
      latinScale:page.latinScale??deck.design?.latinScale,codeFont:page.codeFont??deck.design?.codeFont}
    const distance=body.length?tableGap:0
    const area=bottom-height-top-distance
    const node=tableNode(rows,{x:left,y:top,w:width,h:area},page.textSize?page.textSize/.75:deck.design?.scale?.body?px(scale.body):28,accent,ink,
      (options.tableStyle??design.tableStyle)==='rows'?paperStyle.tableLine:'000000',errors,false,alignments,design,widths?.slice(8).trim().split(/\s+/).map(Number),page.font,warnings)
    if(node){
      if(defense&&node.cells.some(row=>row.some(cell=>cell.size*.75<scale.minTable)))warnings.push('答辩表格小于 '+scale.minTable+' pt，建议调整列宽或拆页')
      const shift=node.y+node.h+distance-bodyTop
      for(const item of items.slice(bodyStart))item.y+=shift
      if(takeaway)for(const item of items.slice(takeawayStart,takeawayEnd))item.y-=node.y-top
      items.push(node)
    }
  }
  if(!max||!figures.length)return
  if(focus)figures.unshift({frame:{caption:'原图'},picture:figures[0].picture})
  const count=figures.length,columns=count>=5||count===3?3:Math.min(count,2),rows=Math.ceil(count/columns)
  const standardWidth=(imageWidth-paperStyle.columnGap*(columns-1))/columns,cellHeight=(available-paperStyle.rowGap*(rows-1))/rows
  const captionSize=defense||deck.design?.scale?.caption?px(scale.caption):19
  const captions=figures.map(({frame},index)=>{
    const cellWidth=pairSide?imageWidth:split?(index?textWidth:columnWidth):standardWidth
    const value=[frame.caption,frame.source].filter(Boolean).join(' · ')
    const rows=wrap(value,cellWidth-(defense?30:12),captionSize)
    if(adaptive&&rows.length>1&&frame.caption&&frame.source){
      const separated=[frame.caption,frame.source].flatMap(v=>wrap(v,cellWidth-12,captionSize))
      if(separated.length<=rows.length)return separated
    }
    if(defense&&rows.length===2&&(split||units(rows[1])<units(rows[0])*.5)){
      const parts=value.match(/^(.+?)\s*(（[^（）]+）)$/)
      if(parts&&parts.slice(1).every(s=>units(s)*captionSize<cellWidth-8))return parts.slice(1)
    }
    return rows
  })
  const captionPitch=defense||deck.design?.scale?.caption?Math.ceil(captionSize*1.32):26
  const captionGap=defense||deck.design?.scale?.captionGap!==undefined?px(scale.captionGap):6
  figures.forEach(({frame,picture},index)=>{
    const cellWidth=pair?(index?textWidth:columnWidth):standardWidth
    const captionRows=pairSide?captions.flat().length:split?captions[index].length:Math.max(...captions.map(group=>group.length))
    const captionHeight=captionRows*captionPitch
    const area=pair&&index===0?bottom-top:cellHeight
    const imageHeight=area-(split&&!pair?0:captionRows?captionHeight+captionGap:0)
    if(imageHeight<110||captionRows>(pairSide?6:3)||split&&!pair&&captionHeight>height+figureGap-10){
      errors.push('图文空间不足 · 精简图注、正文或拆页');return
    }
    if(!picture){errors.push('第 '+(index+1)+' 张配图缺失 · 添加图片');return}
    const x=pair&&index?left+columnWidth+paperStyle.columnGap:imageLeft+(index%columns)*(cellWidth+paperStyle.columnGap),y=top+Math.floor(index/columns)*(cellHeight+paperStyle.rowGap)
    const size=100/(frame.zoom??(focus&&index===1?200:100))
    const sizeY=frame.zoomY?100/frame.zoomY:size
    const ratio=picture.ratio*size/sizeY
    const w=Math.min(cellWidth,imageHeight*ratio)*(frame.scale??100)/100,h=w/ratio
    const offsetX=(frame.x??50)/100,offsetY=(frame.y??(split&&(!pair||index===1)?70:50))/100
    if(side&&w<cellWidth*.55)warnings.push('图片两侧留白较多，可缩小图宽占比')
    if(!defense&&w*h<width*(bottom-top)*.065)warnings.push('图 '+(index+1)+' 占比过小，建议改用侧栏或拆页')
    if(Math.min(w,h)<(defense?150:90))warnings.push('图 '+(index+1)+' 显示较小，建议单独展示')
    items.push({kind:'image',role:'figure',data:picture.data,w,h,x:x+(cellWidth-w)*(adaptive&&!pairSide&&frame.x===undefined&&size===1?(direction==='right' ? .2 : .8):size===1?offsetX:.5),y:y+(imageHeight-h)*(sizeY===1?offsetY:.5),
      crop:size===1&&sizeY===1?undefined:{x:(1-size)*offsetX,y:(1-sizeY)*offsetY,size,sizeY}})
    if(focus&&index===0){
      const zoom=figures[1].frame
      const rw=w*100/(zoom.zoom??200),rh=h*100/(zoom.zoomY??zoom.zoom??200)
      const ox=x+(cellWidth-w)/2+(w-rw)*(zoom.x??50)/100
      const oy=y+(imageHeight-h)/2+(h-rh)*(zoom.y??50)/100
      if(rw<w||rh<h){
        for(const y of [oy,oy+rh-2])items.push({kind:'rect',x:ox,y,w:rw,h:2,color:accent})
        for(const x of [ox,ox+rw-2])items.push({kind:'rect',x,y:oy,w:2,h:rh,color:accent})
      }
    }
    const captionTop=wide&&frame.y===undefined?y+(imageHeight+h)/2+captionGap:split&&!pair?bottom-captionHeight-Math.max(0,(height-captionHeight)/2):y+imageHeight+captionGap
    const prior=pairSide&&index===1?captions[0].length:0
    captions[index].forEach((line,row)=>text(line,pairSide?imageLeft:x,captionTop+(row+prior)*captionPitch,
      pairSide?imageWidth:split&&!pair?columnWidth:cellWidth,captionSize,paperStyle.captionInk,false,true,'caption'))
  })
}
