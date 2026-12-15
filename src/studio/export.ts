import PptxGenJS from 'pptxgenjs'
import JSZip from 'jszip'
import type { Deck } from './model'
import { createPlanner,problems,type Sheet } from './layout'
import { typography } from './geometry'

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
    for(const node of sheets[i].items){
      const box={x:node.x/96,y:node.y/96,w:node.w/96,h:node.h/96}
      if(node.kind==='rect'){
        slide.addShape(pptx.ShapeType.rect,{...box,line:{transparency:100},fill:{color:node.color}})
      }else if(node.kind==='image'){
        slide.addImage({...box,data:node.data})
      }else if(node.kind==='table'){
        const none={type:'none' as const,pt:0}
        slide.addTable(node.cells.map((row,index)=>row.map(cell=>({
          text:cell.lines.join('\n'),options:{fontSize:cell.size*.75,color:cell.color,bold:cell.bold,align:cell.align??'left',
            border:[index?{type:'solid',pt:1,color:node.line}:none,none,index<node.cells.length-1?{type:'solid',pt:1,color:node.line}:none,none] as PptxGenJS.TableCellProps['border']}
        }))),{...box,fontFace,autoPage:false,colW:node.widths.map(value=>value/96),rowH:node.heights.map(value=>value/96),
          margin:[0,.1,0,.1],valign:'middle',align:'left'})
      }else{
        const value=node.runs?.map(run=>({text:run.text,options:{bold:run.bold||node.bold,
          ...(run.tracking===undefined?{}:{charSpacing:run.tracking*.75}),
          fontFace:run.font??node.font??fontFace,fontSize:(run.size??node.size)*.75,color:run.color??node.color}}))??node.value
        slide.addText(value,{...box,fontFace:node.font??fontFace,fontSize:node.size*.75,color:node.color,
          bold:node.bold,margin:0,paraSpaceAfter:0,paraSpaceBefore:0,align:node.align??'left',valign:'top',
          wrap:false,lang:'zh-CN',charSpacing:node.tracking===undefined?undefined:node.tracking*.75,objectName:'coach-'+page.id})
      }
    }
    if(includeNotes)slide.addNotes(page.notes)
  }
  const buffer=await pptx.write({outputType:'arraybuffer',compression:true}) as ArrayBuffer
  // PptxGenJS assigns the Latin font to all scripts. PowerPoint can then
  // substitute a serif face for adjacent Chinese text in the same paragraph.
  const covers=sheets.flatMap((sheet,i)=>sheet.items.some(node=>
    node.kind==='text'&&node.runs?.some(run=>run.font===typography.latin))?[i+1]:[])
  if(!covers.length)return buffer
  const zip=await JSZip.loadAsync(buffer)
  for(const number of covers){
    const path='ppt/slides/slide'+number+'.xml'
    const part=zip.file(path)
    if(!part)throw Error('缺少第 '+number+' 页')
    const xml=await part.async('string')
    zip.file(path,xml.replaceAll('<a:ea typeface="'+typography.latin+'"','<a:ea typeface="'+typography.sans+'"'))
  }
  return zip.generateAsync({type:'arraybuffer',compression:'DEFLATE'})
}
