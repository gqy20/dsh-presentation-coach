import {pathData} from './diagram'
import {decodedImage} from './decoded-image'
import {routePaint} from './route'
import {PDFDocument} from 'pdf-lib'
import {arrowPath,drawables,fontFamily,type Drawable} from './geometry'
import type {Sheet} from './layout'

function drawText(ctx:CanvasRenderingContext2D,node:Extract<Drawable,{kind:'text'}>){
  const runs=node.runs??[{text:node.value,bold:node.bold}]
  const parts=runs.map(run=>{
    const font=(run.italic?'italic ':'')+(node.bold||run.bold?'700 ':'400 ')+(run.size??node.size)+'px '+fontFamily(run.font??node.font)
    const spacing=(run.tracking??node.tracking??0)+'px'
    ctx.letterSpacing=spacing
    ctx.font=font
    return {text:run.text,font,spacing,width:ctx.measureText(run.text).width,color:run.color??node.color}
  })
  let left=node.x
  if(node.align)left+=(node.w-parts.reduce((sum,part)=>sum+part.width,0))/(node.align==='center'?2:1)
  for(const part of parts){
    ctx.fillStyle='#'+part.color
    ctx.letterSpacing=part.spacing
    ctx.font=part.font
    ctx.fillText(part.text,left,node.y+node.size)
    left+=part.width
  }
}

export async function paintPage(ctx:CanvasRenderingContext2D,sheet:Sheet){
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,1280,720)
  for(const node of drawables(sheet.items)){
    if(node.kind==='rect'){
      ctx.save()
      ctx.globalAlpha=node.opacity??1
      ctx.fillStyle='#'+node.color
      const {x,y,w,h,gradient}=node
      if(gradient){
        const fill=ctx.createLinearGradient(x,y,x+w,y)
        const alpha=(value:number)=>Math.round(value*255).toString(16).padStart(2,'0')
        fill.addColorStop(0,'#'+node.color+alpha(gradient.fromOpacity))
        fill.addColorStop(1,'#'+gradient.to+alpha(gradient.toOpacity))
        ctx.fillStyle=fill
      }
      if(node.route){
        const {path,tips,dash,width}=routePaint(node)
        ctx.strokeStyle='#'+node.color
        ctx.lineWidth=width
        ctx.lineJoin='round'
        if(dash)ctx.setLineDash(dash)
        ctx.stroke(new Path2D(pathData(path)))
        if(tips)ctx.fill(new Path2D(tips))
      }else if(node.arrow)ctx.fill(new Path2D(arrowPath(node)))
      else if(node.path){
        ctx.translate(x,y)
        const path=new Path2D(pathData(node.path))
        ctx.lineWidth=2.5
        ctx.strokeStyle='#'+node.color
        if(node.solid)ctx.fill(path)
        else ctx.stroke(path)
      }else if(node.radius||node.stroke||node.shape==='circle'||node.shape==='diamond'){
        ctx.beginPath()
        if(node.shape==='circle')ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2)
        else if(node.shape==='diamond'){
          ctx.moveTo(x+w/2,y);ctx.lineTo(x+w,y+h/2);ctx.lineTo(x+w/2,y+h);ctx.lineTo(x,y+h/2)
          ctx.closePath()
        }else ctx.roundRect(x,y,w,h,node.radius??0)
        ctx.fill()
        if(node.stroke){ctx.strokeStyle='#'+node.stroke;ctx.lineWidth=1.5;ctx.stroke()}
      }else ctx.fillRect(x,y,w,h)
      ctx.restore()
    }else if(node.kind==='image'){
      const image=await decodedImage(node.data)
      const {x,y,size,sizeY}=node.crop??{x:0,y:0,size:1,sizeY:1}
      ctx.drawImage(image,x*image.width,y*image.height,size*image.width,sizeY*image.height,node.x,node.y,node.w,node.h)
    }else drawText(ctx,node)
  }
}

export async function previewSheet(sheet:Sheet){
  const canvas=document.createElement('canvas')
  canvas.width=768;canvas.height=432
  const ctx=canvas.getContext('2d')!
  ctx.scale(.6,.6)
  await paintPage(ctx,sheet)
  return canvas.toDataURL('image/png').split(',')[1]
}

async function rasterPage(ctx:CanvasRenderingContext2D,sheet:Sheet){
  await paintPage(ctx,sheet)
  const blob=await new Promise<Blob>((resolve,reject)=>ctx.canvas.toBlob(
    data=>data?resolve(data):reject(Error('页面编码失败')),'image/jpeg',.95))
  return blob.arrayBuffer()
}

export async function renderImagePdf(sheets:Sheet[]){
  const pdf=await PDFDocument.create()
  const canvas=document.createElement('canvas')
  canvas.width=2560
  canvas.height=1440
  const ctx=canvas.getContext('2d',{alpha:false})
  if(!ctx)throw Error('无法创建 PDF 画布')
  ctx.scale(2,2)
  try{
    for(const [index,sheet] of sheets.entries()){
      try{
        const image=await pdf.embedJpg(await rasterPage(ctx,sheet))
        pdf.addPage([960,540]).drawImage(image,{x:0,y:0,width:960,height:540})
      }catch{
        throw Error('第 '+(index+1)+' 页无法生成 PDF，请检查配图或重试')
      }
    }
    return (await pdf.save()).buffer as ArrayBuffer
  }finally{canvas.width=0;canvas.height=0}
}
