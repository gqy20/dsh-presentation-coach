import PptxGenJS from 'pptxgenjs'
import type { Deck } from './model'
import { createPlanner,problems,type Sheet } from './layout'

// Export is in a lazy browser bundle. Neither local files nor slide contents go to the host.
export async function renderPptx(deck:Deck,prepared?:Sheet[]) {
  const {errors,sheets}=prepared?{errors:problems(deck,prepared),sheets:prepared}:createPlanner()(deck)
  if(errors.length)throw Error(errors[0])
  const pptx=new PptxGenJS()
  pptx.layout='LAYOUT_WIDE'
  pptx.author='PPT 演讲搭子'
  pptx.title=deck.name
  const fontFace='Microsoft YaHei'
  pptx.theme={headFontFace:fontFace,bodyFontFace:fontFace}
  for(const [i,page] of deck.pages.entries()){
    const slide=pptx.addSlide()
    for(const node of sheets[i].items){
      const box={x:node.x/96,y:node.y/96,w:node.w/96,h:node.h/96}
      if(node.kind==='rect'){
        slide.addShape(pptx.ShapeType.rect,{...box,line:{transparency:100},fill:{color:node.color}})
      }else if(node.kind==='image'){
        slide.addImage({...box,data:node.data})
      }else{
        slide.addText(node.value,{...box,fontFace,fontSize:node.size*.75,color:node.color,
          bold:node.bold,margin:0,paraSpaceAfter:0,paraSpaceBefore:0,align:'left',valign:'top',
          wrap:false,lang:'zh-CN',objectName:'coach-'+page.id})
      }
    }
    slide.addNotes(page.notes)
  }
  return await pptx.write({outputType:'arraybuffer',compression:true}) as ArrayBuffer
}
