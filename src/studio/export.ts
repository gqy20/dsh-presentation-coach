import {chartDrawing} from './chart-drawing'
import type {Chart} from './chart-story'
import {chartFrame,barLabels} from './chart-labels'
import {routePath} from './route'
import PptxGenJS from 'pptxgenjs'
import JSZip from 'jszip'
import {projectFiles,ignores} from './project-files'
import { pageFonts, validLink, type Deck } from './model'
import {sectionRanges} from './sections'
import { createPlanner,problems,type Sheet } from './layout'
import { typography } from './geometry'
import {styleCharts} from './chart-xml'
import {chartStyle} from './chart-options'
import { enhanceSlide } from './slide-xml'

function chartLayers(n:Chart){
  const {under,over,plot,nativeBand}=chartDrawing(n)
  const base=under.filter(item=>!nativeBand||item.kind!=='rect'||!item.solid)
  const pieces=[...base,...over.filter(item=>item.role!=='nativeValue')].map((row,k)=>({...row,id:n.id+'-key-'+k}))
  const w=plot.w/.96,h=plot.h/.96
  const items=[...pieces.slice(0,base.length),{...n,w,h,x:plot.x-.02*w,y:plot.y-.02*h},...pieces.slice(base.length)]
  return {items,pieces}
}

async function embedVectors(zip:JSZip,sheets:Sheet[]){
  const files=new Map<string,string>()
  for(const [index,sheet] of sheets.entries()){
    const pictures=sheet.items.filter(item=>item.kind==='image')
    if(!pictures.some(item=>item.svg))continue
    const name='slide'+(index+1)+'.xml',rels='ppt/slides/_rels/'+name+'.rels',path='ppt/slides/'+name
    let relationships=await zip.file(rels)!.async('string'),ordinal=0
    const xml=await zip.file(path)!.async('string')
    const updated=xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/g,picture=>{
      const svg=pictures[ordinal++]?.svg
      if(!svg)return picture
      const id='coachMath'+ordinal,file=files.get(svg)??'math'+files.size+'.svg'
      if(!files.has(svg)){
        files.set(svg,file)
        zip.file('ppt/media/'+file,svg.split(',')[1],{base64:true})
      }
      relationships=relationships.replace('</Relationships>','<Relationship Id="'+id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/'+file+'"/></Relationships>')
      if(!picture.includes('</a:blip>'))throw Error('无法嵌入公式矢量图')
      return picture.replace('</a:blip>','<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="'+id+'"/></a:ext></a:extLst></a:blip>')
    })
    if(ordinal!==pictures.length)throw Error('公式图形数量不匹配')
    zip.file(path,updated);zip.file(rels,relationships)
  }
}

export async function renderPptx(deck:Deck,prepared?:Sheet[],includeNotes=true) {
  const {errors,sheets}=prepared?{errors:problems(deck,prepared),sheets:prepared}:createPlanner()(deck)
  if(errors.length)throw Error(errors[0])
  const pptx=new PptxGenJS()
  pptx.layout='LAYOUT_WIDE'
  pptx.author='PPT 演讲搭子'
  pptx.title=deck.name
  const fontFace=typography.font
  const bodyFace=deck.defaultFont&&pageFonts.includes(deck.defaultFont)?deck.defaultFont:fontFace
  pptx.theme={headFontFace:fontFace,bodyFontFace:bodyFace}
  const ranges=sectionRanges(deck),used=new Set<string>()
  let sectionTitle:string|undefined
  for(const [i,page] of deck.pages.entries()){
    const boundary=ranges.find(r=>r.start===i)
    if(boundary&&(ranges.length>1||page.sectionName)){
      // PptxGenJS identifies sections by title. Keep repeated names in separate groups.
      sectionTitle=boundary.name
      for(let suffix=2;used.has(sectionTitle);suffix++)sectionTitle=`${boundary.name} (${suffix})`
      used.add(sectionTitle)
      pptx.addSection({title:sectionTitle})
    }
    const slide=pptx.addSlide(sectionTitle?{sectionTitle}:undefined)
    if(page.hidden)slide.hidden=true
    const items=sheets[i].items.flatMap((item):Sheet['items']=>{
      if(item.kind!=='chart')return [item]
      if(item.story)return chartLayers(item).items
      const {chart,key}=chartFrame(item)
      return [chart,...key.map((row,k)=>({...row,id:item.id+'-key-'+k}))]
    })
    for(const node of items){
      const box={x:node.x/96,y:node.y/96,w:node.w/96,h:node.h/96}
      // Every object is named after its element id so animations can target it by name.
      const objectName='coach-'+(node.id??page.id)
      if(node.kind==='rect'){
        const transparency=Math.round((1-(node.opacity??1))*100)
        const line=node.stroke?{color:node.stroke,width:1.125,transparency}:{transparency:100}
        if(node.arrow){
          const v=node.vertical
          slide.addShape(pptx.ShapeType.line,{objectName,x:box.x+(v?box.w/2:0),y:box.y+(v?0:box.h/2),w:v?0:box.w,h:v?box.h:0,
            line:{color:node.color,transparency,width:(v?node.w:node.h)*.75,
              beginArrowType:node.arrow==='right'?'none':'triangle',endArrowType:node.arrow==='left'?'none':'triangle'}})
        }else if(node.path||node.route){
          // PptxGenJS 4 supports custom geometry at runtime but omits it in SHAPE_NAME.
          const route=node.route,dx=route?node.x:0,dy=route?node.y:0
          const points:NonNullable<PptxGenJS.ShapeProps['points']>=(route?routePath(node):node.path!).map(p=>{
            const xy={x:(p.x-dx)/96,y:(p.y-dy)/96}
            if(!p.controls)return xy
            const [x1,y1,x2,y2]=p.controls.map((n,i)=>(n-(i%2?dy:dx))/96)
            return {...xy,curve:{type:'cubic' as const,x1,y1,x2,y2}}
          })
          if(node.solid)points.push({close:true})
          slide.addShape('custGeom' as PptxGenJS.SHAPE_NAME,{...box,objectName,points,
            fill:{color:node.color,transparency:node.solid?0:100},line:route?{
              color:node.color,width:route.width*.75,transparency,dashType:route.dash?'dash':'solid',
              beginArrowType:route.head==='start'||route.head==='both'?'triangle':'none',
              endArrowType:route.head==='end'||route.head==='both'?'triangle':'none'
            }:node.solid?{transparency:100}:{color:node.color,width:1.875}})
        }else if(node.shape==='circle'||node.shape==='diamond')slide.addShape(node.shape==='circle'?pptx.ShapeType.ellipse:pptx.ShapeType.diamond,{...box,objectName,line,fill:{color:node.color,transparency}})
        else if(node.radius)slide.addShape(pptx.ShapeType.roundRect,{...box,objectName,rectRadius:node.radius/96,line,fill:{color:node.color,transparency}})
        else slide.addShape(pptx.ShapeType.rect,{...box,objectName,line,fill:{color:node.color,transparency}})
      }else if(node.kind==='image'){
        if(node.data.startsWith('data:image/svg'))throw Error('公式缺少兼容预览图')
        if(node.crop){
          const {x,y,size,sizeY}=node.crop
          const w=box.w/size,h=box.h/sizeY
          slide.addImage({...box,objectName,w,h,data:node.data,sizing:{type:'crop',x:x*w,y:y*h,w:box.w,h:box.h}})
        }else slide.addImage({...box,objectName,data:node.data})
      }else if(node.kind==='chart'){
        if(node.story){
          slide.addChart(pptx.ChartType.line,node.series.map(s=>({name:s.name,labels:[...node.labels],values:[...s.values]})),{...box,objectName})
          continue
        }
        const fontFace=node.font??typography.font
        const chartType=node.chartType??'bar'
        const isBar=chartType==='bar'||chartType==='stacked',isColumn=chartType==='column',isLine=chartType==='line',isPie=chartType==='pie'||chartType==='donut'
        const pptxType=isLine?pptx.ChartType.line:isPie?(chartType==='donut'?pptx.ChartType.doughnut:pptx.ChartType.pie):pptx.ChartType.bar
        const data=isBar?node.series.map(s=>({name:s.name,labels:[...node.labels].reverse(),values:[...s.values].reverse()})):node.series.map(s=>({name:s.name,labels:[...node.labels],values:[...s.values]}))
        const {colors,pos,show:showLabels,format:formatCode,axisFormat,gap,max,step}=chartStyle(node)
        const bars=isBar||isColumn?barLabels(node,gap,max):undefined
        const axis={valAxisMinVal:0,valAxisMaxVal:max,valAxisMajorUnit:step,valAxisLabelFormatCode:axisFormat,valAxisLabelFontFace:fontFace}
        const gridStyle=node.grid?{style:'solid' as const,color:'D9D9D9',size:.5}:{style:'none' as const}
        const base={...box,objectName,...(node.ink&&{legendColor:node.ink,valAxisLabelColor:node.ink}),chartColors:colors,showTitle:!!node.name,title:node.name,titleFontFace:fontFace,titleFontSize:16,titleColor:node.ink??typography.ink,
          showLegend:node.series.length>1,legendPos:'b' as const,legendFontSize:12,legendFontFace:fontFace,
          dataLabelFontFace:fontFace,dataLabelFontSize:bars?.size===14?10.5:isPie&&node.labels.length>=5?11:16,dataLabelColor:node.ink??typography.ink,dataLabelFormatCode:formatCode,showValue:showLabels&&!isPie,showPercent:isPie&&showLabels,showLabel:isPie&&showLabels}
        if(isBar||isColumn){
          slide.addChart(pptxType,data,{...base,...axis,barDir:isBar?'bar':'col',barGrouping:chartType==='stacked'?'stacked':'clustered',barGapWidthPct:gap,
            catAxisLabelFontFace:fontFace,catAxisLabelFontSize:14,catAxisLabelColor:node.ink??typography.ink,catAxisLineShow:false,catGridLine:{style:'none'},
            valAxisHidden:!node.grid,valAxisLineShow:false,valGridLine:gridStyle,dataLabelPosition:pos==='inEnd'?'inEnd':'ctr'})
        }else if(isLine){
          slide.addChart(pptxType,data,{...base,...axis,lineSize:2,lineSmooth:false,lineDataSymbol:'circle',lineDataSymbolSize:6,
            catAxisLabelFontFace:fontFace,catAxisLabelFontSize:14,catAxisLabelColor:node.ink??typography.ink,catAxisLineShow:false,catGridLine:{style:'none'},
            valAxisHidden:!node.grid,valAxisLineShow:false,valGridLine:gridStyle,dataLabelPosition:'t'})
        }else{
          slide.addChart(pptxType,data,{...base,...(chartType==='donut'?{holeSize:55}:{}),firstSliceAng:0,dataLabelPosition:'outEnd'})
        }
      }else if(node.kind==='table'){
        const none={type:'none' as const,pt:0}
        slide.addTable(node.cells.map((row,index)=>row.map(cell=>({
          text:cell.runs?.some(Boolean)?cell.lines.flatMap((line,i)=>{
            const runs=cell.runs?.[i]??[{text:line,bold:false}]
            return runs.map((run,j)=>({text:run.text,options:{bold:cell.bold||run.bold,italic:run.italic,color:run.color??cell.color,
              fontSize:(run.size??cell.size)*.75,fontFace:run.font??node.font??fontFace,breakLine:i<cell.lines.length-1&&j===runs.length-1}}))
          }):cell.lines.join('\n'),options:{fontSize:cell.size*.75,color:cell.color,bold:cell.bold,align:cell.align??'left',
            border:[(node.three?index<=1:index>0)?{type:'solid',pt:node.three&&!index?1.5:1,color:node.line}:none,none,
              (node.three?index===0||index===node.cells.length-1:index<node.cells.length-1)?{type:'solid',pt:node.three&&index?1.5:1,color:node.line}:none,none] as PptxGenJS.TableCellProps['border']}
        }))),{...box,objectName,fontFace:node.font??fontFace,autoPage:false,colW:node.widths.map(value=>value/96),rowH:node.heights.map(value=>value/96),
          margin:[0,(node.paddingX??9.6)/96,0,(node.paddingX??9.6)/96],valign:'middle',align:'left'})
      }else{
        const value=node.runs?.map(run=>({text:run.text,options:{bold:run.bold||node.bold,italic:run.italic,
          ...(run.doi&&{hyperlink:{url:'https://doi.org/'+encodeURI(run.doi).replaceAll('#','%23').replaceAll('?','%3F')}}),
          ...(run.tracking===undefined?{}:{charSpacing:run.tracking*.75}),
          fontFace:run.font??node.font??fontFace,fontSize:(run.size??node.size)*.75,color:run.color??node.color}}))??node.value
        slide.addText(value,{...box,fontFace:node.font??fontFace,fontSize:node.size*.75,color:node.color,
          bold:node.bold,margin:0,paraSpaceAfter:0,paraSpaceBefore:0,align:node.align??'left',valign:'top',
          wrap:false,lang:'zh-CN',charSpacing:node.tracking===undefined?undefined:node.tracking*.75,objectName})
      }
    }
    if(page.clip){
      const video=/\.mp4$/i.test(page.clip)
      slide.addMedia({type:video?'video':'audio',extn:video?'mp4':'mp3',data:deck.assets![page.clip].data,x:2,y:.875,w:896/96,h:504/96})
    }
    if(includeNotes)slide.addNotes(page.notes)
  }
  const buffer=await pptx.write({outputType:'arraybuffer',compression:true}) as ArrayBuffer
  // PptxGenJS assigns the Latin font to all scripts. PowerPoint can then
  // substitute a serif face for adjacent Chinese text in the same paragraph.
  const covers=sheets.flatMap((sheet,i)=>sheet.items.some(node=>
    node.kind==='table'&&node.score!==undefined||node.kind==='text'&&node.runs?.some(run=>run.font))?[i+1]:[])
  const images=new Map<string,string>()
  const aliases=new Map<number,Map<string,string>>()
  sheets.forEach((sheet,i)=>{
    let n=0
    for(const node of sheet.items)if(node.kind==='image'){
      const path='image-'+(i+1)+'-'+(++n)+'.'+(node.data.startsWith('data:image/gif')?'gif':node.data.startsWith('data:image/png')?'png':'jpeg')
      const first=images.get(node.data)
      if(!first)images.set(node.data,path)
      else{
        if(!aliases.has(i))aliases.set(i,new Map())
        aliases.get(i)!.set(path,first)
      }
    }
  })
  const gradients=sheets.map((sheet,i)=>new Map(sheet.items.flatMap(node=>node.kind==='rect'&&node.gradient?
    [['coach-'+(node.id??deck.pages[i].id),node] as const]:[])))
  const routes=sheets.map((sheet,i)=>new Set(sheet.items.flatMap(node=>node.kind==='rect'&&node.route?['coach-'+(node.id??deck.pages[i].id)]:[])))
  const enhanced=deck.pages.flatMap((page,i)=>page.link||page.effect||page.animations?.length||gradients[i].size||routes[i].size?[i]:[])
  const vectors=sheets.some(sheet=>sheet.items.some(item=>item.kind==='image'&&item.svg))
  const charts=sheets.some(sheet=>sheet.items.some(n=>n.kind==='chart'))
  const audio=deck.pages.flatMap((page,i)=>page.clip&&/\.mp3$/i.test(page.clip)?[i+1]:[])
  const zip=await JSZip.loadAsync(buffer)
  // PptxGenJS only updates Latin fonts. Match the Simplified Chinese theme
  // entries too, so new text added in Office follows the deck's defaults.
  const themePath='ppt/theme/theme1.xml'
  const themeXml=await zip.file(themePath)!.async('string')
  zip.file(themePath,themeXml.replace(/<a:(major|minor)Font>[^]*?<\/a:\1Font>/g,(block,kind)=>
    block.replace(/<a:font script="Hans" typeface="[^"]*"/,`<a:font script="Hans" typeface="${kind==='major'?fontFace:bodyFace}"`)))
  // PptxGenJS 4 writes a videoFile element even for an audio relationship.
  for(const number of audio){
    const path=`ppt/slides/slide${number}.xml`
    zip.file(path,(await zip.file(path)!.async('string')).replaceAll('<a:videoFile ','<a:audioFile '))
  }
  if(audio.length){
    const path='[Content_Types].xml'
    zip.file(path,(await zip.file(path)!.async('string')).replaceAll('ContentType="audio/mp3"','ContentType="audio/mpeg"'))
  }
  if(charts)await styleCharts(zip,sheets)
  if(vectors)await embedVectors(zip,sheets)
  for(const [index,refs] of aliases){
    const path='ppt/slides/_rels/slide'+(index+1)+'.xml.rels'
    let xml=await zip.file(path)!.async('string')
    for(const [from,to] of refs){
      if(!zip.file('ppt/media/'+to)||!xml.includes('../media/'+from+'"'))continue
      xml=xml.replaceAll('../media/'+from+'"','../media/'+to+'"')
      zip.remove('ppt/media/'+from)
    }
    zip.file(path,xml)
  }
  for(const i of enhanced){
    const page=deck.pages[i],path='ppt/slides/slide'+(i+1)+'.xml'
    if(page.link&&!validLink(page.link))throw Error('请使用有效的 HTTP 或 HTTPS 链接')
    zip.file(path,enhanceSlide(await zip.file(path)!.async('string'),{title:page.title,link:page.link,gradients:gradients[i],routes:routes[i],
      charts:new Map(sheets[i].items.flatMap(n=>n.kind==='chart'&&n.id?[[n.id,{series:n.series.length,category:n.labels.length,
        reverse:n.chartType==='bar'||n.chartType==='stacked',keyRows:n.story?[]:chartFrame(n).key.map(row=>row.categoryIndex!),pieces:n.story?chartLayers(n).pieces:undefined}] as const]:[])),
      transition:page.effect&&page.effect!=='appear'?page.effect:undefined,animations:page.animations,legacyAppear:page.effect==='appear'}))
    if(page.link){
      const relPath='ppt/slides/_rels/slide'+(i+1)+'.xml.rels'
      const rel=await zip.file(relPath)!.async('string')
      const url=new URL(page.link).href.replaceAll('&','&amp;')
      zip.file(relPath,rel.replace('</Relationships>',()=>'<Relationship Id="coachLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="'+url+'" TargetMode="External"/></Relationships>'))
    }
  }
  for(const number of covers){
    const path='ppt/slides/slide'+number+'.xml'
    const part=zip.file(path)
    if(!part)throw Error('缺少第 '+number+' 页')
    const xml=await part.async('string')
    const page=deck.pages[number-1]
    const east=page.font??deck.defaultFont??typography.font
    const western=page.latinFont??deck.design?.latinFont??'Times New Roman'
    const academic=deck.theme==='academic'||page.course?.kind.startsWith('paper-')||page.course?.kind.startsWith('figure-')
    zip.file(path,academic?xml.replaceAll('<a:ea typeface="'+western+'"','<a:ea typeface="'+east+'"'):
      xml.replaceAll('<a:ea typeface="'+typography.latin+'"','<a:ea typeface="'+typography.sans+'"'))
  }
  // PptxGenJS may declare a master for every slide while emitting only one.
  const types='[Content_Types].xml'
  const source=await zip.file(types)!.async('string')
  zip.file(types,source.replace(/<Override\b[^>]*PartName="\/(ppt\/slideMasters\/slideMaster\d+\.xml)"[^>]*\/>/g,
    (entry,file)=>zip.file(file)?entry:''))
  return zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'})
}

export async function sourceArchive(deck:Deck){
  const zip=new JSZip()
  const {files,text}=await projectFiles(deck)
  for(const [path,data] of files)zip.file(path,data.split(',')[1],{base64:true})
  zip.file('slides.md',text)
  zip.file('.gitignore',ignores)
  return zip.generateAsync({type:'blob',compression:'STORE'})
}
export async function archive(files:File[]){
  const zip=new JSZip()
  for(const [i,file] of files.entries())zip.file((i+1)+'-'+file.name,await file.arrayBuffer())
  return zip.generateAsync({type:'blob',compression:'STORE'})
}

export type Job={deck:Deck;sheets:Sheet[];previous?:Blob;changed?:number[];pdf:boolean}
export async function compile(job:Job){
  const {deck,sheets,previous,changed}=job
  let buffer:ArrayBuffer
  if(previous&&changed?.length&&!changed.some(i=>sheets[i].items.some(n=>n.kind==='chart'))){
    // Preserve page numbers and relationship ids. Only media-stable edits qualify.
    const subset=sheets.map((sheet,i)=>changed.includes(i)?sheet:{adjustments:sheet.adjustments,items:[],findings:[],warnings:[],errors:[],problems:new Map()})
    const partial={...deck,pages:deck.pages.map((p,i)=>changed.includes(i)?p:{...p,link:undefined,effect:undefined,animations:undefined,notes:''})}
    const delta=await JSZip.loadAsync(await renderPptx(partial,subset))
    const base=await JSZip.loadAsync(await previous.arrayBuffer())
    for(const i of changed){
      for(const key of ['slides/slide','notesSlides/notesSlide']){
        const name='ppt/'+key+(i+1)+'.xml'
        base.file(name,await delta.file(name)!.async('uint8array'))
      }
    }
    buffer=await base.generateAsync({type:'arraybuffer',compression:'DEFLATE'})
  }else buffer=previous&&!changed?await previous.arrayBuffer():await renderPptx(deck,sheets)
  let pdfSource:ArrayBuffer|undefined
  if(job.pdf&&deck.pages.some(page=>page.hidden)){
    const pages=deck.pages.filter(page=>!page.hidden).map(page=>({...page,clip:undefined}))
    if(!pages.length)throw Error('请至少显示一页再导出 PDF')
    pdfSource=await renderPptx({...deck,pages},sheets.filter((_,i)=>!deck.pages[i].hidden),false)
  }else if(job.pdf&&deck.pages.some(page=>page.clip)){
    pdfSource=await renderPptx({...deck,pages:deck.pages.map(page=>({...page,clip:undefined}))},sheets,false)
  }else if(job.pdf){
    const zip=await JSZip.loadAsync(buffer)
    for(const part of zip.file(/^ppt\/notesSlides\/notesSlide\d+\.xml$/)){
      const xml=await part.async('string')
      zip.file(part.name,xml.replace(/<a:t>[^<]*<\/a:t>/g,'<a:t/>'))
    }
    pdfSource=await zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'})
  }
  return {buffer,pdfSource}
}
