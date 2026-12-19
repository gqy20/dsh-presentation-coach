import PptxGenJS from 'pptxgenjs'
import JSZip from 'jszip'
import {projectFiles,ignores} from './project-files'
import { validLink, transitions, type Deck } from './model'
import { createPlanner,problems,type Sheet } from './layout'
import { typography } from './geometry'
import { defaultPalette } from './chart-options'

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
  pptx.theme={headFontFace:fontFace,bodyFontFace:fontFace}
  for(const [i,page] of deck.pages.entries()){
    const slide=pptx.addSlide()
    if(page.hidden)slide.hidden=true
    for(const node of sheets[i].items){
      const box={x:node.x/96,y:node.y/96,w:node.w/96,h:node.h/96}
      if(node.kind==='rect'){
        if(node.path){
          // PptxGenJS 4 supports custom geometry at runtime but omits it in SHAPE_NAME.
          const points:NonNullable<PptxGenJS.ShapeProps['points']>=node.path.map(p=>{
            const xy={x:p.x/96,y:p.y/96}
            if(!p.controls)return xy
            const [x1,y1,x2,y2]=p.controls.map(n=>n/96)
            return {...xy,curve:{type:'cubic' as const,x1,y1,x2,y2}}
          })
          if(node.solid)points.push({close:true})
          slide.addShape('custGeom' as PptxGenJS.SHAPE_NAME,{...box,points,
            fill:{color:node.color,transparency:node.solid?0:100},line:node.solid?{transparency:100}:{color:node.color,width:1.875}})
        }else if(node.radius)slide.addShape(pptx.ShapeType.roundRect,{...box,rectRadius:node.radius/96,line:node.stroke?{color:node.stroke,width:1.125}:{transparency:100},fill:{color:node.color}})
        else slide.addShape(node.shape==='circle'?pptx.ShapeType.ellipse:node.shape==='diamond'?pptx.ShapeType.diamond:pptx.ShapeType.rect,{...box,line:{transparency:100},fill:{color:node.color}})
      }else if(node.kind==='image'){
        if(node.data.startsWith('data:image/svg'))throw Error('公式缺少兼容预览图')
        if(node.crop){
          const {x,y,size,sizeY}=node.crop
          const w=box.w/size,h=box.h/sizeY
          slide.addImage({...box,w,h,data:node.data,sizing:{type:'crop',x:x*w,y:y*h,w:box.w,h:box.h}})
        }else slide.addImage({...box,data:node.data})
      }else if(node.kind==='chart'){
        const chartType=node.chartType??'bar'
        const isBar=chartType==='bar'||chartType==='stacked',isColumn=chartType==='column',isLine=chartType==='line',isPie=chartType==='pie'||chartType==='donut'
        const pptxType=isLine?pptx.ChartType.line:isPie?(chartType==='donut'?pptx.ChartType.doughnut:pptx.ChartType.pie):pptx.ChartType.bar
        const data=isBar?node.series.map(s=>({name:s.name,labels:[...node.labels].reverse(),values:[...s.values].reverse()})):node.series.map(s=>({name:s.name,labels:[...node.labels],values:[...s.values]}))
        const colors=isPie?node.labels.map((_,i)=>(node.colors?.length?node.colors:defaultPalette)[i%(node.colors?.length||defaultPalette.length)]):node.series.map(s=>s.color)
        const labelPos=node.labelPos??'outEnd',showLabels=labelPos!=='none'
        const formatCode=node.format==='comma'?'#,##0':node.format==='percent'?'0.0%':'General'
        const gridStyle=node.grid?{style:'solid' as const,color:'D9D9D9',size:.5}:{style:'none' as const}
        const base={...box,chartColors:colors,showTitle:true,title:node.name,titleFontFace:fontFace,titleFontSize:16,titleColor:typography.ink,
          showLegend:node.series.length>1,legendPos:'b' as const,legendFontSize:12,legendFontFace:fontFace,
          dataLabelFontFace:fontFace,dataLabelFontSize:16,dataLabelColor:typography.ink,dataLabelFormatCode:formatCode,showValue:showLabels&&!isPie,showPercent:isPie&&showLabels,showLabel:isPie&&showLabels}
        if(isBar||isColumn){
          // Stacked bars reject outEnd labels; OOXML only allows ctr/inEnd/inBase for stacked grouping.
          const stackedPos=chartType==='stacked'?(labelPos==='inEnd'?'inEnd':'ctr'):(labelPos==='ctr'?'ctr':labelPos==='inEnd'?'inEnd':'outEnd')
          slide.addChart(pptxType,data,{...base,barDir:isBar?'bar':'col',barGrouping:chartType==='stacked'?'stacked':'clustered',barGapWidthPct:node.gap??60,
            catAxisLabelFontFace:fontFace,catAxisLabelFontSize:14,catAxisLabelColor:typography.ink,catAxisLineShow:false,catGridLine:{style:'none'},
            valAxisHidden:!node.grid,valAxisLineShow:false,valGridLine:gridStyle,dataLabelPosition:stackedPos})
        }else if(isLine){
          slide.addChart(pptxType,data,{...base,lineSize:2,lineSmooth:true,lineDataSymbol:'circle',lineDataSymbolSize:6,
            catAxisLabelFontFace:fontFace,catAxisLabelFontSize:14,catAxisLabelColor:typography.ink,catAxisLineShow:false,catGridLine:{style:'none'},
            valAxisHidden:!node.grid,valAxisLineShow:false,valGridLine:gridStyle,dataLabelPosition:'t'})
        }else{
          slide.addChart(pptxType,data,{...base,...(chartType==='donut'?{holeSize:55}:{}),firstSliceAng:270,dataLabelPosition:'bestFit'})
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
        }))),{...box,fontFace:node.font??fontFace,autoPage:false,colW:node.widths.map(value=>value/96),rowH:node.heights.map(value=>value/96),
          margin:[0,(node.paddingX??9.6)/96,0,(node.paddingX??9.6)/96],valign:'middle',align:'left'})
      }else{
        const value=node.runs?.map(run=>({text:run.text,options:{bold:run.bold||node.bold,italic:run.italic,
          ...(run.doi&&{hyperlink:{url:'https://doi.org/'+encodeURI(run.doi).replaceAll('#','%23').replaceAll('?','%3F')}}),
          ...(run.tracking===undefined?{}:{charSpacing:run.tracking*.75}),
          fontFace:run.font??node.font??fontFace,fontSize:(run.size??node.size)*.75,color:run.color??node.color}}))??node.value
        slide.addText(value,{...box,fontFace:node.font??fontFace,fontSize:node.size*.75,color:node.color,
          bold:node.bold,margin:0,paraSpaceAfter:0,paraSpaceBefore:0,align:node.align??'left',valign:'top',
          wrap:false,lang:'zh-CN',charSpacing:node.tracking===undefined?undefined:node.tracking*.75,objectName:'coach-'+page.id})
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
      const path='image-'+(i+1)+'-'+(++n)+'.'+(node.data.startsWith('data:image/png')?'png':'jpeg')
      const first=images.get(node.data)
      if(!first)images.set(node.data,path)
      else{
        if(!aliases.has(i))aliases.set(i,new Map())
        aliases.get(i)!.set(path,first)
      }
    }
  })
  const enhanced=deck.pages.flatMap((page,i)=>page.link||page.effect?[i]:[])
  const vectors=sheets.some(sheet=>sheet.items.some(item=>item.kind==='image'&&item.svg))
  if(!vectors&&!covers.length&&!aliases.size&&!enhanced.length)return buffer
  const zip=await JSZip.loadAsync(buffer)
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
    let xml=await zip.file(path)!.async('string')
    const objects=xml.match(/<p:sp>[\s\S]*?<\/p:sp>|<p:pic>[\s\S]*?<\/p:pic>/g)??[]
    const texts=objects.filter(s=>s.includes('<a:t>'))
    const title=texts.find(s=>s.includes('<a:t>'+page.title.replaceAll('&','&amp;').replaceAll('<','&lt;')))??
      texts[0]??objects.filter(s=>s.startsWith('<p:pic>')).at(-1)
    if(page.link){
      if(!title||!validLink(page.link))throw Error('此页没有可链接的标题或图片，或链接无效')
      const relPath='ppt/slides/_rels/slide'+(i+1)+'.xml.rels'
      const rel=await zip.file(relPath)!.async('string')
      const url=new URL(page.link).href.replaceAll('&','&amp;')
      zip.file(relPath,rel.replace('</Relationships>',()=>'<Relationship Id="coachLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="'+url+'" TargetMode="External"/></Relationships>'))
      xml=xml.replace(title,()=>title.replace(/<p:cNvPr ([^>]*?)\s*\/>|<p:cNvPr ([^>]+)>/,(_,a,b)=>
        '<p:cNvPr '+(a??b)+'><a:hlinkClick r:id="coachLink"/>'+(a?'</p:cNvPr>':'')))
    }
    const tail:string[]=[]
    if(page.effect==='appear'){
      const target=(texts.filter(s=>!/^.*<a:t>\d+<\/a:t>/.test(s)).at(-1)??title)?.match(/<p:cNvPr id="(\d+)"/)?.[1]
      if(!target)throw Error('此页没有可应用动画的对象')
      tail.push(appear(target))
    }else if(page.effect)tail.push('<p:transition spd="med">'+transitions[page.effect].xml+'</p:transition>')
    if(tail.length){
      // ECMA-376 CT_Slide order: cSld, clrMapOvr, transition, timing, extLst.
      if(!xml.includes('</p:clrMapOvr>'))throw Error('幻灯片缺少 clrMapOvr，无法写入转场或动画')
      xml=xml.replace('</p:clrMapOvr>',()=>'</p:clrMapOvr>'+tail.join(''))
    }
    zip.file(path,xml)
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
  return zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'})
}

function appear(id:string){
  const wait=(delay:string)=>'<p:stCondLst><p:cond delay="'+delay+'"/></p:stCondLst>'
  const event=(name:string)=>'<p:'+name+'CondLst><p:cond evt="on'+name[0].toUpperCase()+name.slice(1)+'" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:'+name+'CondLst>'
  const group=(n:number,attrs:string,body:string)=>'<p:par><p:cTn id="'+n+'" '+attrs+'>'+wait(n===3?'indefinite':'0')+'<p:childTnLst>'+body+'</p:childTnLst></p:cTn></p:par>'
  const action='<p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold">'+wait('0')+'</p:cTn><p:tgtEl><p:spTgt spid="'+id+'"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>'
  const click=group(5,'presetID="1" presetClass="entr" presetSubtype="0" fill="hold" nodeType="clickEffect"',action)
  return '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>'+
    group(3,'fill="hold"',group(4,'fill="hold"',click))+'</p:childTnLst></p:cTn>'+event('prev')+event('next')+'</p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst><p:bldP spid="'+id+'" grpId="0"/></p:bldLst></p:timing>'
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
  if(previous&&changed?.length){
    // Preserve page numbers and relationship ids. Only media-stable edits qualify.
    const subset=sheets.map((sheet,i)=>changed.includes(i)?sheet:{adjustments:sheet.adjustments,items:[],findings:[],warnings:[],errors:[],problems:new Map()})
    const partial={...deck,pages:deck.pages.map((p,i)=>changed.includes(i)?p:{...p,link:undefined,effect:undefined,notes:''})}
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
