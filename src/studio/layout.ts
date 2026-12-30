import {supportsParts} from './chart-story'
import {systemFor} from './systems'
import {inspectLayout} from './quality'
import { validLink, footerOf, numbers, sectionPattern, lines, noteSeconds, type Deck } from './model'

// Same 1280×720 coordinate space and academic palette as Harness Lab courses/pptx/spec.json.
// All geometry, including wrapping, is shared by the SVG and editable PPTX painters.
import { palettes, paperStyle, standard, typography, units, wrap, type Element, type Run } from './geometry'
import {listEntry,richLines} from './course-blocks'
import {mixedRuns} from './mixed-fonts'
import {compose} from './elements'
import {drawCanvas} from './canvas'
import {hasMath,mathPages} from './formula'
import {mathFlow} from './math-layout'
import {academicTitle,drawAcademic,defenseTitle} from './academic'
import {frontKinds,chapters,drawDefense} from './defense'
import {paperKinds} from './course'
import { drawCourse } from './course-layout'
export type {Element} from './geometry'
const {ink,muted}=typography
export function layout(deck:Deck,index:number,section=numbers(deck)[index]) {
  const system=systemFor(deck.design?.visual)
  const pageStyle=deck.pages[index], [accent,wash,dark,light]=palettes[deck.theme]
  const p={...pageStyle,font:pageStyle.font??deck.defaultFont,paragraphGap:pageStyle.paragraphGap??deck.defaultGap}
  const items:Element[]=[], errors:string[]=[], warnings:string[]=[]
  const problems=new Map<string,{code:string;field?:string}>()
  function invalid(message:string,code:string,field?:string){
    problems.set(message,{code,field});errors.push(message)
  }
  function rect(x:number,y:number,w:number,h:number,color:string) {
    items.push({kind:'rect',x,y,w,h,color})
  }
  function label(value:string,x:number,y:number,w:number,size:number,color=ink,bold=false,runs?:Run[]) {
    if(!value)return
    if(units(value)*size>w+size*.8)invalid('单行文字过长，请分行或精简','TEXT_OVERFLOW',value===p.title?'title':undefined)
    items.push({kind:'text',value,x,y,w,h:Math.round(size*1.32),size,color,bold,runs})
  }
  function block(value:string,x:number,y:number,w:number,size:number,limit:number,color=ink,bold=false){
    const rows=wrap(value,w-size*.85,size)
    if(rows.length>limit)invalid('文字溢出 · 精简或拆页','TEXT_OVERFLOW',value===p.title?'title':'body')
    rows.slice(0,limit).forEach((r,i)=>label(r,x,y+i*Math.round(size*1.38),w,size,color,bold))
    return Math.min(rows.length,limit)*Math.round(size*1.38)
  }
  if(p.link&&!validLink(p.link))errors.push('请使用有效的 HTTP 或 HTTPS 链接')
  const paper=p.layout==='course'&&!!p.course&&Object.hasOwn(paperKinds,p.course.kind)
  const kind=p.course?.kind??''
  const front=frontKinds.includes(kind)
  const defense=!!deck.design?.defense||kind.startsWith('defense-')
  const academic=paper||deck.theme==='academic'&&['cover','points','figure'].includes(p.layout)
  const parsed=mathPages(deck)[index]
  const free=p.canvas?.mode==='free'
  const math=!free&&hasMath(parsed)?parsed:undefined
  if(math){
    errors.push(...math.errors)
    if(p.clip||!academic&&!['figure','points'].includes(p.layout)&&!(p.layout==='course'&&p.course?.kind==='text'&&!p.course.images.some(image=>image.role==='figure')))
      errors.push('公式请使用要点、图文或学术正文版式')
  }
  const body=lines(p)
  const page=String(index+1).padStart(2,'0')
  if(!sectionPattern.test(section))errors.push('请填写有效的章.节编号，如 2.3')
  if(!free&&!p.title.trim()&&!(paper&&p.course?.kind==='figure-only'||p.layout==='figure'&&p.picture&&!body.length))invalid('标题缺失 · 填写标题','REQUIRED_FIELD','title')
  if(!Number.isInteger(p.seconds)||p.seconds<1||p.seconds>3600)errors.push('预计时长应在 1 至 3600 秒之间')
  if(p.notes.trim() && noteSeconds(p)>p.seconds)warnings.push('讲稿预计超时 '+(noteSeconds(p)-p.seconds)+' 秒')
  if(!free&&p.picture && !academic && p.layout!=='figure'&&!(p.layout==='course'&&['poster','plate'].includes(p.course?.kind??'')))warnings.push('此版式不会导出配图')
  rect(0,0,1280,720,p.canvas?.background??'FFFFFF')
  if(free){
    if(p.clip)errors.push('请将音视频单独放一页')
  }else if(p.clip){
    if(!deck.assets?.[p.clip])errors.push('缺少音视频：'+p.clip)
    if(p.course?.images.length||p.picture)errors.push('音视频请单独放一页，移除配图后重试')
    block(p.title,68,22,1144,36,1,accent,true)
    rect(192,84,896,504,wash)
    label(/\.mp4$/i.test(p.clip)?'▶  视频':'▶  音频',576,314,240,28,accent,true)
    block(body.join(' · '),68,592,1144,22,1)
  }else if(system&&p.layout==='cover'&&!defense){
    drawCourse(deck,{...p,course:{kind:'cover',images:[]}},section,items,errors,warnings)
  }else if(academic){
    if(!front){
      const special=kind==='defense-columns'||kind==='defense-feasibility'
      if(special){
        const title=defenseTitle(deck,p,section)
        if(title.overflow)errors.push('标题超出区域 · 精简标题')
        title.draw(items)
      }else drawAcademic(deck,p,items,errors,warnings,math,section)
    }
    if(defense)drawDefense(deck,p,section,items,errors,warnings)
  }else if(p.layout==='course'&&!math){
    drawCourse(deck,p,section,items,errors,warnings)
  }else if(p.layout==='cover'){
    rect(0,0,1280,720,dark)
    const labelX=76+Math.ceil(units(section)*40)+24
    label(section,76,61,labelX-76,40,'8CDED4',true)
    label(deck.name,labelX,73,1200-labelX,24,'B7E3DF',true)
    const bottom=206+block(p.title||'填写封面标题',72,206,1120,standard.coverTitle,2,'FFFFFF',true)
    let y=Math.max(406,bottom+26)
    for(const text of body){
      if(y>558){errors.push('封面副标题过长');break}
      y+=block(text,76,y,1100,30,Math.max(1,Math.floor((601-y)/41)),'E1EBEA')+(p.paragraphGap??standard.coverGap)/.75
    }
  }else{
    if(system){
      const width=1280-2*system.margin
      block((deck.design?.numbering?section+'　':'')+p.title,system.margin,44,width,system.title,2,ink,true)
    }else if(deck.theme==='academic'){
      const title=academicTitle(p.title)
        if(title.overflow)invalid('标题超出区域 · 精简标题','TEXT_OVERFLOW','title')
      title.draw(items)
    }else{
      rect(68,59,9,50,accent)
      const numberWidth=Math.ceil(units(section)*standard.title)+20
      label(section,100,55,numberWidth,standard.title,accent,true)
      block(p.title||'填写页面标题',100+numberWidth,55,1110-numberWidth,standard.title,2,ink,true)
    }
    if(!body.length && !p.vectors?.length && p.layout!=='figure')invalid('正文缺失 · 填写正文','REQUIRED_FIELD','body')
    if(p.layout==='compare'){
      if(body.length!==2)invalid('对照版式需要两行正文，分别对应左右栏','COMPARE_ROWS','body')
      for(let i=0;i<2;i++){
        const x=68+i*584
        rect(x,194,560,382,i?wash:'F3F7F6')
        rect(x,194,560,6,i?accent:light)
        const val=(body[i]??'').replace(/^[-*+]\s+/,'')
        const pair=val.match(/^\*\*([^*]{1,19}?)(?:[:：]\*\*|\*\*[\s：:]+)(.+)$/)
          ??val.match(/^([^*`：:]{1,19})[:：](?!\/\/)(.+)$/)
        block(pair?pair[1].trim():'0'+(i+1),x+37,232,484,27,1,accent,true)
        const size=p.textSize?p.textSize/.75:30,pitch=Math.round(size*1.38)
        const rows=richLines((pair?.[2]??val).trim(),484-size*.85,size)
        const limit=Math.floor(250/pitch)
        if(rows.length>limit)invalid('对照栏文字溢出 · 精简或拆页','TEXT_OVERFLOW','body')
        rows.slice(0,limit).forEach((row,index)=>label(row.value,x+37,302+index*pitch,484,size,deck.theme==='academic'?paperStyle.ink:ink,false,row.runs))
      }
    }else{
      const fig=p.layout==='figure'
      if(fig){
        if(!p.picture){
          rect(68,181,642,423,wash)
          label('添加 PNG 或 JPEG 图片',205,370,475,25,accent)
          invalid('请添加配图','ASSET_REQUIRED','picture')
        } else {
          const available=body.length?642:1144
          const w=Math.min(available,423*p.picture.ratio),h=w/p.picture.ratio
          items.push({kind:'image',usage:'figure',x:68+(available-w)/2,y:181+(423-h)/2,w,h,data:p.picture.data})
        }
      }
      const x=fig?752:76, w=fig?457:1128
      if(math){
        const flow=mathFlow(math.rows,w,p.textSize?p.textSize/.75:fig?26:30,p.paragraphGap,p.textColor??ink,p.font)
        errors.push(...flow.errors)
        if(flow.height>426)errors.push('公式与正文超出版面，请缩小字号或拆页')
        for(const item of flow.items)items.push({...item,x:item.x+x,y:item.y+184+Math.max(0,(426-flow.height)/2)})
      }else{
        const options=fig?standard.figure:standard.points
        const entries=body.map(listEntry)
        const measure=([size,defaultGap]:number[])=>{
          const gap=p.paragraphGap===undefined?defaultGap:p.paragraphGap/.75
          if(p.textSize)size=p.textSize/.75
          const pitch=Math.round(size*1.38)
          const groups=entries.map(entry=>richLines(entry.text,w-85-size*.85,size))
          return {size,pitch,groups,gap,height:groups.reduce((n,g)=>n+g.length*pitch+gap,0)-gap}
        }
        let choice=measure(options[0])
        for(let n=1;choice.height>426 && n<options.length;n++)choice=measure(options[n])
        const {size,pitch,groups,gap,height}=choice
        if(height>426)invalid('正文过长，建议拆成两页','TEXT_OVERFLOW','body')
        if(size<26)warnings.push('本页内容较密，建议拆页')
        let y=184+Math.max(0,(426-height)/2)
        for(const [i,g] of groups.entries()){
          if(y>580)break
          label(entries[i].marker??String(i+1).padStart(2,'0'),x,y+Math.max(0,(size-23)/2),60,Math.min(23,size-2),accent,true)
          for(const row of g){
            if(y<=580) label(row.value,x+70,y,w-70,size,ink,false,row.runs)
            y+=pitch
          }
          y+=gap
        }
      }
    }
  }
  if(!academic&&(p.font||p.textColor))for(const item of items){
    if(item.kind==='text'&&!item.bold&&(!item.font||item.font===typography.font)&&item.y>120&&!(p.course?.kind==='context'&&item.x>=552)&&!(p.course?.kind==='code'&&item.x>=552)){
      item.font=p.font??item.font
      item.color=p.textColor??item.color
    }
  }
  const contentEnd=items.length
  const color=defense?deck.design?.defense?.color??'206250':!p.clip&&!academic&&p.layout==='cover'?'B7E3DF':muted
  const footer=front||free?'none':footerOf(deck)
  if(footer==='ruled')rect(68,637,1144,2,p.layout==='cover'?light:wash)
  if((footer==='ruled'||footer==='source')&&!(academic&&deck.design?.topSource&&p.layout!=='cover'&&!['paper-cover','paper-header'].includes(p.course?.kind??''))){
    block(p.source.trim() || (footer==='ruled'&&p.layout!=='cover'?deck.name:''),system?.margin??70,system?656:651,system?1160-2*system.margin:1040,17,2,color)
  }
  if(footer==='page'&&!(p.layout==='course'&&['cover','poster'].includes(p.course?.kind??''))){
    label(String(index+1),academic?1150:1170,656,66,deck.design?.scale?.pageNumber?deck.design.scale.pageNumber/.75:typography.page,color)
    const counter=items.at(-1)
    if(counter?.kind==='text'){counter.role='pageNumber';if(academic)counter.align='right'}
  }
  if(footer==='ruled'||footer==='source'){
    const right=system?1280-system.margin:1216
    label(page+' / '+String(deck.pages.length).padStart(2,'0'),right-98,656,98,19,color,true)
    const count=items.at(-1)
    if(system&&count?.kind==='text'){count.align='right';count.role='pageNumber'}
  }
  const footerEnd=items.length
  if(p.canvas)drawCanvas(p.canvas,deck.assets,items,errors,p.adjustments)
  const adjustments=compose(deck,index,items,errors)
  for(const item of items)if(item.kind==='chart'){
    item.font=p.font??deck.design?.visual?.typography?.body??typography.font
    if(item.story&&(item.h<260||item.w<(item.chartType==='slope'?600:440)))errors.push('分析图表空间不足，请增大图表或拆页')
  }
  for(const animation of deck.pages[index].animations??[]){
    const item=items.find(item=>item.id===animation.target)
    if(!item)errors.push('动画目标已不存在，请重新选择元素')
    if(item?.kind==='chart'&&!supportsParts(item)&&(animation.build==='series'||animation.build==='category'))
      errors.push('组合图的辅助系列不能单独播放，请切换到整图或先图表后结论')
  }
  if(academic||deck.theme==='academic'&&p.layout!=='course'){
    const options={latinFont:p.latinFont??deck.design?.latinFont,latinScale:p.latinScale??deck.design?.latinScale,codeFont:p.codeFont??deck.design?.codeFont}
    for(const item of items)if(item.kind==='text'&&!item.id?.startsWith('text-canvas-')){
      item.font??=p.font??typography.font
      item.runs=mixedRuns(item.value,item.runs,item.size,options)
    }
  }
  // Exclude the footer and intentionally sparse layouts from the trailing-gap check.
  if(academic&&!p.canvas&&!p.layerOrder&&!front&&!p.clip&&!errors.length&&p.layout!=='cover'&&!['paper-cover','paper-header','figure-only'].includes(p.course?.kind??'')){
    const bottom=footer==='none'?692:623
    const end=Math.max(0,...items.slice(1,contentEnd).concat(items.slice(footerEnd)).map(item=>item.y+item.h))
    const blank=(bottom-end)/(bottom-24)
    if(blank>.35)warnings.push('正文下方连续留白约 '+Math.round(blank*100)+'%，可增加段距、放大图文或调整布局')
  }
  const findings=inspectLayout(index+1,items,deck.design?.scale??(defense?{}:undefined))
  if(p.adjustments&&findings.some(item=>item.code==='TEXT_INTERSECTION')){
    const original=layout({...deck,pages:deck.pages.map((s,i)=>i===index?{...s,adjustments:undefined}:s)},index,section)
    const existing=new Set(original.findings.filter(item=>item.code==='TEXT_INTERSECTION').map(item=>item.element))
    if(findings.some(item=>item.code==='TEXT_INTERSECTION'&&!existing.has(item.element)))warnings.push('文字重叠，请调整位置或字号')
  }
  return {items,adjustments,findings,problems,...(math?.pending?{mathPending:true}:{}),errors:[...new Set(errors)],warnings}
}
export type Sheet=ReturnType<typeof layout>

function layoutKey(deck:Deck,index:number,section:string,design:string|undefined){
  const math=mathPages(deck)[index]
  const state=hasMath(math)?JSON.stringify([math.pending,math.errors,math.rows.flat().filter(part=>part.key).map(part=>[part.key,part.number,part.text])]):''
  const agenda=frontKinds.includes(deck.pages[index].course?.kind??'')?JSON.stringify(chapters(deck)):''
  return [agenda,state,index,deck.pages.length,section,deck.theme,footerOf(deck),deck.defaultFont,deck.defaultGap,design,deck.name].join('/')
}

// Keep a single editor's immutable page results. Off-screen pages do not
// participate in an edit, even if numbering or the theme changed globally.
export function draftPlanner(draw=layout){
  const cache=new Map<string,{page:Deck['pages'][number];assets:Deck['assets'];key:string;sheet:Sheet}>()
  function inspect(deck:Deck,active:number,full=false,visible?:ReadonlySet<number>){
    const sections=numbers(deck),design=JSON.stringify(deck.design)
    const ids=new Set(deck.pages.map(p=>p.id))
    for(const id of cache.keys())if(!ids.has(id))cache.delete(id)
    const results=deck.pages.map((page,i)=>{
      const key=layoutKey(deck,i,sections[i],design)
      const previous=cache.get(page.id)
      const valid=previous?.page===page && previous.key===key && previous.assets===deck.assets
      if(!full && valid)return {sheet:previous.sheet,pending:false}
      if(!full && i!==active&&!visible?.has(i))return {sheet:previous?.sheet,pending:true}
      const sheet=draw(deck,i,sections[i])
      cache.set(page.id,{page,assets:deck.assets,key,sheet})
      return {sheet,pending:false}
    })
    const errors=results.flatMap(({sheet,pending},i)=>pending?[]:
      (sheet?.errors??[]).map(msg=>'第 '+(i+1)+' 页 · '+msg))
    return {sections,results,errors}
  }
  return inspect
}

export function createPlanner(){
  const cache=new WeakMap<Deck['pages'][number],{assets:Deck['assets'];key:string;sheet:Sheet}>()
  return (deck:Deck)=>{
    const sections=numbers(deck),design=JSON.stringify(deck.design)
    const sheets=deck.pages.map((page,i)=>{
      const key=layoutKey(deck,i,sections[i],design)
      const hit=cache.get(page)
      if(hit?.key===key&&hit.assets===deck.assets)return hit.sheet
      const sheet=layout(deck,i,sections[i])
      cache.set(page,{assets:deck.assets,key,sheet})
      return sheet
    })
    return {sections,sheets,errors:problems(deck,sheets)}
  }
}
export function problems(deck:Deck,sheets?:Sheet[]) {
  if(!deck.name.trim())return ['项目名缺失 · 填写项目名']
  if(!deck.pages.length)return ['至少保留一页']
  return deck.pages.flatMap((_,index)=>{
    const sheet=sheets?.[index]??layout(deck,index)
    return (sheet.mathPending?['公式尚未渲染']:sheet.errors).map(msg=>'第 '+(index+1)+' 页 · '+msg)
  })
}
