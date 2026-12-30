import {briefEnds} from './brief-layout'
import {systemFor,systems} from './systems'
import {selectChart,storyError,storyTypes,supportsStory} from './chart-story'
import {spanWidth} from './measure'
import { chartSource,blocks, richLines, tableNode, type Group } from './course-blocks'
import { palettes, paperStyle, typography as style, units, type Element } from './geometry'
import { box, drawCode, drawContext, drawCoverText, type Box, type Line } from './course-panels'
import type { Deck, Page, Picture } from './model'
import type { Course } from './course'
import { pivotRows } from './pivot'
import { sortSeries, defaultPalette, type ChartOptions } from './chart-options'

type Role=Course['images'][number]['role']

export function drawCourse(deck:Deck,page:Page,section:string,items:Element[],errors:string[],warnings:string[]){
  const {kind='text',images:original=[]}=page.course??{}
  const brand=deck.design?.brand
  const images:Course['images']=brand&&kind!=='poster'?[...original.filter(i=>i.role!=='logo'&&i.role!=='background'),
    ...(['logo','background'] as const).flatMap(role=>brand[role]?[{role,ref:brand[role],slot:undefined}]:[])]:original
  // Permit direct spreadsheet paste and unwrapped pipe rows on chart pages.
  // Keep the original body verbatim for source round-trips and local edits.
  const source=kind!=='chart'?page.body:chartSource(page.body)
  const {groups,intro,table,alignments,keyword,conclusion,caption,code,hasCode,fenced}=blocks(source,kind==='context')
  const [accent,wash]=palettes[deck.theme]
  const paragraphGap=page.paragraphGap===undefined?undefined:page.paragraphGap/.75
  const system=systemFor(deck.design?.visual)
  const {ink,top,bottom}=style,margin=system?.margin??style.margin
  const width=1280-2*margin
  const refs=(role:Role)=>images.filter(image=>image.role===role)
  const picture=(role:Role,index=0)=>{
    const image=role==='icon'?images.find(item=>item.role===role&&item.slot===index):refs(role)[index]
    return image&&deck.assets?.[image.ref]
  }
  const missing=images.filter(item=>!deck.assets?.[item.ref]&&!(item.role==='figure'&&page.picture&&item===refs('figure')[0]))
  if(missing.length)warnings.push('素材未加载 · '+missing.length+' 张，重新打开含共享素材的上级目录')
  if(fenced)errors.push('代码块未闭合')
  const pictures=[...refs('figure'),...refs('inset')].map(item=>deck.assets?.[item.ref]).filter((item):item is Picture=>!!item)
  if(page.picture&&(kind==='plate'||kind==='poster'))pictures.splice(0,1,page.picture)
  if(kind==='table'&&!table.length)errors.push('表格缺失 · 使用竖线分隔各列')
  if(kind==='code'&&!hasCode)errors.push('代码块缺失 · 用三个反引号包围代码')
  if(kind==='context'&&(groups.length!==2||intro.length))errors.push('记录对照需两组三级标题和对应内容')
  if(page.course?.highlight&&page.course.highlight>code.length)warnings.push('高亮行超出代码范围')
  if((kind==='branch'||kind==='cycle')&&groups.length!==6)errors.push('此流程需要六个三级标题')
  if(kind==='summary'&&groups.length!==5)errors.push('架构概览需要五个三级标题')
  if((kind==='columns'||kind==='flow')&&groups.length<2)warnings.push('建议用 ### 小标题划分两组以上内容')
  function fit(image:Picture|undefined,area:Box,usage:Role='figure'){
    if(!image)return
    const w=Math.min(area.w,area.h*image.ratio),h=w/image.ratio
    items.push({kind:'image',usage,...box(area.x+(area.w-w)/2,area.y+(area.h-h)/2,w,h),data:image.data})
  }
  function rect(area:Box,color:string){items.push({kind:'rect',...area,color})}
  function stack(lines:Line[],area:Box,center=false,gap=8){
    if(!lines.length)return
    for(let shrink=0;shrink<=10;shrink++){
      const drawn:Extract<Element,{kind:'text'}>[]=[]
      let offset=0
      for(const line of lines){
        const base=line.size??style.body
        const size=Math.max(Math.min(19,base),base-shrink)
        if(drawn.length)offset+=line.before??gap
        const rows=line.code||line.runs?[{value:line.value,runs:line.runs}]:richLines(line.value,area.w-size*.45,size)
        for(const {value,runs} of rows){
          const h=Math.ceil(size*1.38)
          const fitted=runs&&line.runs&&shrink?runs.map(run=>({...run,size:run.size?run.size*size/base:undefined})):runs
          drawn.push({kind:'text',...box(area.x,offset,area.w,h),value,runs:fitted,size,color:line.color??ink,
            bold:!!line.bold,align:line.right?'right':center?'center':undefined,tracking:line.tracking,
            font:line.font??(line.code?style.code:style.font)})
          offset+=h
        }
      }
      const height=offset
      if(height>area.h||drawn.some(node=>Math.max(units(node.value)*node.size+(node.tracking??0)*Array.from(node.value).length,
        spanWidth(node.runs??[{text:node.value,bold:node.bold}],node.size,node))>area.w)){
        if(shrink<10)continue
        errors.push('课程内容溢出 · 精简或拆页')
      }
      const start=area.y+Math.max(0,(area.h-height)/2)
      for(const node of drawn)items.push({...node,y:start+node.y})
      return
    }
  }
  const headline=(value:string,size=style.heading,color=accent):Line=>({value,size,bold:true,color})
  const paint={stack,rect,accent,gap:paragraphGap}
  const body=(values:string[],size=page.textSize?page.textSize/.75:style.body)=>values.map(value=>({value,size,color:style.bodyInk}))
  const groupLines=(group:Group)=>[headline(group.heading),...body(group.lines)]
  const all:Line[]=[...body(intro),...groups.flatMap(group=>[
    {...headline(group.heading),before:paragraphGap??(caption?40:24)},
    ...body(group.lines).map((line,index)=>({...line,before:index?(groups.length===1?paragraphGap??5:5):caption?16:9}))
  ])]
  const special=['cover','divider','closing'].includes(kind)
  if((table.length||hasCode)&&special)errors.push('请切换到表格或代码版式以显示完整内容')
  if(kind==='poster'&&pictures.length){
    const full=deck.footer==='none'||deck.footer==='page'
    gallery(box(0,0,1280,full?720:628))
    return
  }
  if(kind==='poster'||kind==='plate'&&!pictures.length&&!all.length)errors.push('配图缺失 · 添加原稿图片')
  if(special)fit(picture('background'),box(0,0,1280,720),'background')
  fit(picture('logo'),kind==='cover'?box(1108,47,82,40):box(1110,24,86,40),'logo')
  if(system&&deck.design?.visual?.style==='research-brief'&&(kind==='cover'||kind==='closing')&&!images.length&&!page.picture){
    briefEnds(page,kind,system,items,errors)
    return
  }
  if(system&&special&&!picture('background')&&pictures.length<=1){
    const photo=picture('title')??pictures[0]
    const x=margin,w=photo?628-margin:width
    if(photo){
      const crop=box(684,100,596-margin,500)
      const frame=refs('title')[0]??refs('figure')[0]
      const scale=Math.max(crop.w/photo.ratio,crop.h)*(frame?.zoom??100)/100
      const size=crop.w/(scale*photo.ratio),sizeY=crop.h/scale
      items.push({kind:'image',usage:'title',data:photo.data,...crop,crop:{x:(1-size)*(frame?.x??50)/100,y:(1-sizeY)*(frame?.y??50)/100,size,sizeY}})
    }
    const closing=kind==='closing'
    const lead={...headline(page.title,system.title+(closing?9:23)),font:system.display}
    const org=kind==='cover'&&brand?.organization&&!intro.includes(brand.organization)?[headline(brand.organization,21)]:[]
    rect(box(x,100,66,5),system.palette.accent)
    // Prefer a slightly smaller single line over isolating a unit or two glyphs.
    const lines=[lead,...all,...(conclusion?[headline(conclusion.replace(/<br\s*\/?>/gi,' '),32)]:[]),...org]
    stack(lines.map(line=>{
      const size=line.size??style.body
      const fit=Math.floor(w/(units(line.value)+.9))
      return fit>=size*.75&&fit<size?{...line,size:fit}:line
    }),box(x,130,w,462),false,23)
    return
  }
  if(kind==='cover'){
    fit(pictures.at(-1),box(755,96,455,455))
    if(pictures.length>1)fit(pictures[0],box(957,deck.footer==='source'||deck.footer==='ruled'?550:590,233,82),'logo')
    if(brand?.organization&&!intro.includes(brand.organization)){
      while(intro.length<2)intro.push('')
      intro.push(brand.organization)
    }
    drawCoverText(paint,page.title,intro,[...groups.flatMap(groupLines),...body(conclusion?[conclusion]:[])])
    return
  }
  if(kind==='divider'||kind==='closing'){
    const image=picture('title')??pictures[0]
    const part=kind==='divider'&&deck.theme==='academic'&&page.body.trim().match(/^part\s+0*([1-9]\d*)$/i)
    const title=part?part[1]+' '+page.title:page.title
    const titleSize=Math.min(style.divider,Math.floor((image?700:width-28)/units(title)))
    const content=kind==='divider'?[headline(title,Math.max(38,titleSize),ink),...(part?[]:all),...body(conclusion?[conclusion]:[])]:
      [headline(page.title,34),...all,...conclusion.split(/<br\s*\/?>/i).map(line=>headline(line,style.discussion,ink))]
    stack(content,box(margin,134,image?725:width,420),false,22)
    fit(image,box(841,139,342,381),'title')
    return
  }
  const paired=kind==='context'&&groups.length===2&&!intro.length
  const takeaway=conclusion.split(/<br\s*\/?>/i).map(line=>headline(line,paired?31:style.conclusion,ink))
  const illustratedTable=table.length>0&&pictures.length===table[0].length-1&&pictures.length>1
  const conclusionBottom=paired?615:illustratedTable&&(deck.footer==='page'||deck.footer==='none')?682:bottom
  const reserve=conclusion?(units(conclusion)*style.conclusion>width-18||takeaway.length>1?92:62):0
  const area=box(margin,top,width,bottom-top-reserve-10)
  if(conclusion)stack(takeaway,box(margin,conclusionBottom-reserve-5,width,reserve),true,1)
  if(kind==='agenda'){
    if(groups.length||table.length||hasCode)errors.push('大纲每行一个章节，请移除小标题、表格或代码')
    // Opt in with one question per chapter. Keep simple and illustrated agendas intact.
    const entries=intro.map(line=>line.match(/^(.+?)\s+::\s+(.+)$/))
    if(deck.theme==='academic'&&!refs('icon').length&&entries.length>=2&&entries.length<=5&&entries.every(Boolean)){
      stack([headline(page.title,48,ink)],box(margin,54,width,82))
      const height=Math.min(150,470/entries.length)
      const start=374-height*entries.length/2
      entries.forEach((entry,i)=>{
        const y=start+i*height
        stack([headline(entry![1],38,accent)],box(margin,y,320,height-4))
        stack([{value:entry![2],size:30,color:ink}],box(margin+342,y,width-342,height-4))
      })
      return
    }
    stack([headline(page.title,53,ink)],box(margin,top,340,area.h))
    intro.forEach((line,index)=>{
      const height=area.h/intro.length,y=top+height*index
      fit(picture('icon',index),box(477,y+8,72,height-16),'icon')
      stack([headline(line,33,ink)],box(572,y,622,height))
    })
    return
  }
  const icon=picture('title')
  fit(icon,box(92,39,54,54),'icon')
  const titleStart=(system?margin:92)+(icon?69:0)
  const titleEnd=keyword?820:system&&!picture('logo')?1280-margin:1090
  const title=(deck.design?.numbering??!system)&&!/^\d+\.0$/.test(section)&&(page.section||!images.length)?section+'　'+page.title:page.title
  stack([{...headline(title,system?.title??style.title,ink),font:system?.display}],box(titleStart,17,titleEnd-titleStart,104))
  if(keyword)stack([{value:keyword,color:accent,size:24,right:true}],box(810,34,258,72))
  if(!page.body.trim()&&!pictures.length)errors.push('正文缺失 · 填写正文')
  function gallery(area:Box){
    if(!pictures.length)return
    const cols=pictures.length<=2?pictures.length:Math.ceil(Math.sqrt(pictures.length))
    const span=area.w/cols, height=area.h/Math.ceil(pictures.length/cols)
    pictures.forEach((pic,index)=>fit(pic,box(area.x+index%cols*span+6,area.y+Math.floor(index/cols)*height+6,span-12,height-12)))
  }
  if(kind==='chart'){
    const opts:ChartOptions=page.chart??{}
    const chartType=selectChart(opts,table[0]??[],page.title,!!system)
    const story=supportsStory(chartType)&&(!!system||storyTypes.includes(chartType)||opts.type==='auto'||!!opts.intent||opts.highlight!==undefined||!!opts.interval||opts.reference!==undefined||!!opts.unit)
    const maxRows=chartType==='line'||story&&chartType==='column'||['scatter','bubble','confidence','difference','error','combo'].includes(chartType)?20:chartType==='pie'||chartType==='donut'?8:10
    const cols=table[0]?.length??0
    if(table.length<2||table.length>maxRows+1||cols<2||table.some(r=>r.length!==cols)||all.length||hasCode||pictures.length){
      errors.push('图表需要表格：首列类别，其余列为数值系列，首行表头；'+(maxRows===20?'最多 20 行':chartType==='pie'||chartType==='donut'?'饼图最多 8 行':'最多 10 行'));return
    }
    if(story&&cols>9){errors.push('分析图表最多支持 8 个数值列，请拆图');return}
    const dataRows=table.slice(1)
    if(dataRows.some(r=>r.slice(1).some(v=>!/^[-+]?\d+(?:\.\d+)?$/.test(v)||Math.abs(+v)>1e100||(!story&&+v<0)))){
      errors.push(story?'图表数值列须为有效数字':'图表数值列须为非负数');return
    }
    const issue=storyError(chartType,opts,dataRows.map(row=>row.slice(1).map(Number)))
    if(issue){errors.push(issue);return}
    const palette={...(system??systems.story).palette,...deck.design?.visual?.paint?.palette,...page.paint?.palette}
    if(!system&&!deck.design?.visual?.paint?.palette?.background&&!page.paint?.palette?.background)palette.background='FFFFFF'
    const colors=story||system?[palette.accent,palette.highlight,palette.secondary,...defaultPalette]:defaultPalette
    if((chartType==='pie'||chartType==='donut')&&cols>2){errors.push('饼图和环形图只用一个数值列');return}
    const labels=dataRows.map(r=>r[0])
    const series=table[0].slice(1).map((name,j)=>({name,values:dataRows.map(r=>+r[j+1]),color:opts.colors?.[j]??colors[j%colors.length]}))
    if((chartType==='pie'||chartType==='donut')&&!series[0].values.some(v=>v>0)){
      errors.push('数值合计为零，无法计算占比。请修改数据或改用柱状图。');return
    }
    const sorted=sortSeries(labels,series,opts.sort)
    const intent=opts.intent??(chartType==='slope'&&/名次|排名|rank/i.test(page.title+' '+table[0].join(' '))?'rank':undefined)
    items.push({kind:'chart',...area,name:table[0].slice(1).join(' / '),labels:sorted.labels,series:sorted.series,
      ...(system&&{ink:palette.text}),...(story&&{story:{...opts,intent,palette,system:deck.design?.visual?.system}}),chartType,sort:opts.sort,labelPos:opts.labelPos,format:opts.format,digits:opts.digits,gap:opts.gap,grid:opts.grid,colors:opts.colors??(system?colors.slice(0,8):undefined)})
    return
  }
  if(kind==='pivot'){
    const spec=page.pivot
    if(!table.length)errors.push('数据透视表需要一张竖线表格：首行列名，之后每行一条记录')
    else if(table.some(row=>row.length!==table[0].length))errors.push('原始数据每行列数须与表头一致')
    else if(!spec)errors.push('请在透视参数中指定行字段与值字段，可选列字段、聚合方式与合计')
    else if(all.length||hasCode||pictures.length)errors.push('透视页只放原始数据表，结论单独一行加粗')
    else{
      try{
        const matrix=pivotRows(table,spec)
        if(matrix.length>20||matrix[0].length>10)errors.push('透视结果 '+matrix.length+' 行 × '+matrix[0].length+' 列，超过 20 行、10 列，请换更粗的字段或拆页')
        else{
          // Same options as paper-table: width, density, columns, cellAlign and tableStyle apply to the result.
          const options={...deck.design?.table,...page.table}
          const design={...deck.design,table:options,latinFont:page.latinFont??deck.design?.latinFont,
            latinScale:page.latinScale??deck.design?.latinScale,codeFont:page.codeFont??deck.design?.codeFont}
          const node=tableNode(matrix,box(margin,top,width,area.h),page.textSize?page.textSize/.75:style.table,accent,style.bodyInk,
            (options.tableStyle??design.tableStyle)==='rows'?paperStyle.tableLine:'000000',errors,false,[],design,undefined,page.font,warnings)
          if(node)items.push(node)
        }
      }catch(error){errors.push((error as Error).message)}
    }
    return
  }
  if(table.length){
    if(all.length||code.length)errors.push('表格页请将补充说明标为独立结论')
    const icons=illustratedTable
    const side=!!pictures.length&&!icons
    const inset=side?Math.round(area.w*.31):0
    const tableArea=icons?box(92,216,1096,Math.min(376,conclusionBottom-reserve-226)):
      box(margin+inset,top,width-inset,area.h)
    const node=tableNode(table,tableArea,style.table,accent,style.bodyInk,wash,errors,icons,alignments)
    if(node){
      items.push(node)
      if(side)gallery(box(margin,top,inset-24,area.h))
      if(icons){
        let left=node.x+node.widths[0]
        pictures.forEach((pic,index)=>{
          fit(pic,box(left,node.y-105,node.widths[index+1],104),'icon')
          left+=node.widths[index+1]
        })
      }
    }
    return
  }
  if(hasCode){
    drawCode(paint,caption,code,page.course?.highlight,area)
    const lift=pictures.length?96:0
    if(lift)gallery(box(92,top,436,lift))
    stack(all,box(92,top+lift,436,area.h-lift-(caption?22:0)),false,paragraphGap??10)
    return
  }
  if(paired){drawContext(paint,groups);return}
  if(kind==='summary'&&groups.length===5&&!intro.length){
    const [first,model,execute,govern,last]=groups
    const [result,...extra]=last.lines
    for(const [index,group] of [first,{...last,lines:[result??'']}].entries()){
      const left=index?965:57
      fit(pictures[index],box(left,219,255,145))
      stack(groupLines(group),box(left,364,255,118),true)
    }
    stack([headline(model.heading,27),...body(model.lines,24)],box(322,109,636,86),true,1)
    stack([headline('↕',31)],box(580,192,120,44),true)
    rect(box(346,240,588,252),wash)
    stack([headline(extra[0]??'',29,ink)],box(350,243,580,53),true)
    for(const [index,group] of [execute,govern].entries()){
      stack([headline(group.heading,28),...body(group.lines,24)],box(351+index*289,297,287,182),true,5)
      stack([headline('→',37)],box(index?932:293,322,55,58),true)
    }
    stack(extra.slice(1).map(line=>headline(line,24)),box(322,493,636,area.h+top-493),true)
    return
  }
  const illustrated=pictures.length===groups.length&&groups.length>1&&kind==='columns'
  if(pictures.length===2&&!groups.length&&intro.length===2){
    for(const [index,pic] of pictures.entries()){
      const left=margin+index*(width/2+10)
      fit(pic,box(left,top,width/2-10,area.h-80))
      stack(body([intro[index]],24),box(left,top+area.h-78,width/2-10,78),true)
    }
    return
  }
  if(pictures.length&&!illustrated){
    const imageWidth=all.length?Math.round(width*(pictures[0].ratio<1.12 ? .39 : .57)):width
    gallery(box(margin,top,imageWidth,area.h))
    const left=margin+imageWidth+34
    if(groups.length>1&&!intro.length&&paragraphGap===undefined){
      const height=area.h/groups.length
      groups.forEach((group,index)=>stack(groupLines(group),box(left,top+height*index,width-imageWidth-34,height),false,5))
    }else if(all.length)stack(all,box(left,top,width-imageWidth-34,area.h),false,paragraphGap??11)
    return
  }
  if(kind!=='text'&&groups.length>=2&&!intro.length){
    if(groups.length>9){errors.push('分栏过多，请拆页');return}
    const cols=groups.length===4?2:Math.min(groups.length,3)
    const count=Math.ceil(groups.length/cols)
    const span=width/cols
    const branching=['cycle','branch'].includes(kind)&&groups.length===6
    const height=(area.h-(branching?64:0))/count
    const link=(value:string,x:number,y:number)=>stack([headline(value,35)],box(x-26,y-26,52,52),true)
    for(const [index,group] of groups.entries()){
      const row=Math.floor(index/cols),column=index%cols
      const left=margin+column*span,y=top+height*row+(branching&&row?64:0)
      const image=picture('icon',index)??pictures[index]
      const lift=image?height*.47:0
      fit(image,box(left+16,y+6,span-32,lift-10),picture('icon',index)?'icon':'figure')
      const center=!!image||branching||kind==='flow'
      const padding=branching?31:12
      const lines=groupLines(group)
      if(!branching&&group.lines.length){
        const widest=Math.max(...group.lines.map(line=>units(line.replace(/\*\*/g,''))))
        const fitSize=Math.floor((span-2*padding)/(widest+.5))
        if(!page.textSize&&fitSize>=style.small)for(const line of lines.slice(1))line.size=Math.min(style.body,fitSize)
      }
      stack(lines,box(left+padding,y+lift,span-2*padding,height-lift),center,paragraphGap??8)
      if(column<cols-1&&(kind==='flow'||branching&&!row))link('→',left+span,y+height*(image ? .25 : .48))
    }
    if(branching){
      const mid=top+height+32
      if(kind==='cycle'){
        link('↑',margin+span*.5,mid)
        link('↓',margin+span*1.5,mid)
        link('←',margin+span,mid+32+height/2)
        link('→',margin+span*2,mid+32+height/2)
      }else{
        rect(box(margin+span*.5,mid-16,2*span,2),accent)
        rect(box(margin+span*2.5,mid-48,2,34),accent)
        for(const column of [0,1,2])link('↓',margin+span*(column+.5),mid+6)
      }
    }
    return
  }
  stack(all,area,false,paragraphGap??16)
}
