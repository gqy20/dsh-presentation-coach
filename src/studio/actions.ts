import { type Deck, type Page, type Picture, type Project, normalizePage, blank, fromCourse, parseBackup, parseMarkdown } from './model'

import type { Sheet } from './layout'
import { storeProject } from './library'
import {assetPath,imageLimits} from './media'
export {assetPath} from './media'

const relative=(file:File)=>file.webkitRelativePath?.split('/').slice(1).join('/')||file.name

export function courseFolders(files:File[]){
  if(files.some(file=>relative(file)==='slides.md'))return []
  return files.map(relative).filter(path=>/^[^/]+\/slides\.md$/.test(path)).map(path=>path.split('/')[0]).sort()
}

export async function attachImages(deck:Deck,lookup:(ref:string)=>File|undefined,strict=false){
  const assets:Record<string,Picture>=Object.assign(Object.create(null),deck.assets)
  let bytes=0
  for(const [ref,limit] of imageLimits(deck)){
    const file=lookup(ref)
    if(!file)continue
    try{assets[ref]=await picture(file,limit)}catch(error){
      if(strict)throw Error('无法解码课程配图，请核对素材格式')
      if(error instanceof DOMException&&error.name==='AbortError')throw error
      continue
    }
    bytes+=assets[ref].data.length
    if(bytes>35e6)throw Error('图片合计过大，请缩小配图后重试')
  }
  return {...deck,assets}
}

export async function readProject(files:File[],folder=''){
  const byPath=new Map(files.map(file=>[relative(file),file]))
  const prefix=folder?folder+'/':''
  const slides=byPath.get(prefix+'slides.md')
  const script=byPath.get(prefix+'script.md')
  if(slides && slides.size<=2e6 && (!script||script.size<=2e6)){
    const md=await slides.text()
    if(/<!--\s*L\d+-P/.test(md)){
      const deck=fromCourse(md,await script?.text()??'')
      return attachImages(deck,ref=>{
        const path=assetPath(folder,ref)
        return path?byPath.get(path):undefined
      })
    }
  }
  if(files.reduce((sum,file)=>sum+file.size,0)>40*1024*1024) throw Error('请选择含 slides.md 的课程文件夹或 40 MiB 以内的项目文件')
  if(files.length!==1)throw Error('请选择一份项目文件，或同时选中 slides.md 和 script.md')
  const file=files[0], text=await file.text()
  return file.name.endsWith('.json')?parseBackup(text):parseMarkdown(text,file.name.replace(/\.md$/i,''))
}

async function svgImage(file:File){
  const text=await file.text()
  if(/<!DOCTYPE|<!ENTITY|<\s*(?:script|foreignObject|iframe|image|animate|set)\b|@import|\bon\w+\s*=|(?:href\s*=\s*|url\()\s*['"]?(?!['"#\s])/i.test(text))
    throw Error('SVG 不能包含脚本或外部资源')
  const image=new Image()
  const url=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}))
  try{
    image.src=url
    await image.decode()
    return image
  }finally{URL.revokeObjectURL(url)}
}
export async function picture(file:File,limit=2000):Promise<Picture>{
  const svg=/\.svg$/i.test(file.name)
  if((!svg&&!['image/jpeg','image/png'].includes(file.type))||file.size>12*1024*1024)throw Error('请选择 12 MiB 以内的 PNG、JPEG 或 SVG')
  const img=svg?await svgImage(file):await createImageBitmap(file)
  try{
    if(!img.width||!img.height)throw Error('图片尺寸无效')
    const canvas=document.createElement('canvas')
    const scale=Math.min(svg?2:1,limit/Math.max(img.width,img.height))
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
    const ctx=canvas.getContext('2d')!
    const png=svg||limit<=700
    if(!png){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)}
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    const data=png?canvas.toDataURL():canvas.toDataURL('image/jpeg',.93)
    if(data.length>6e6)throw Error('图片过大，请先缩小')
    return {data,ratio:canvas.width/canvas.height}
  }finally{if('close' in img)img.close()}
}
function filename(deck:Deck) {
  return deck.name.replace(/[<>:"/\\|?*\x00-\x1F]/g,'_').trim().slice(0,96)||'汇报'
}
export function download(deck:Deck,content:string|Blob,ext:string) {
  const file=typeof content==='string'?new Blob([content],{type:'text/plain;charset=utf-8'}):content
  const a=document.createElement('a')
  a.download=filename(deck)+ext
  a.href=URL.createObjectURL(file)
  document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
async function pptxBytes(deck:Deck,sheets:Sheet[],includeNotes:boolean){
  const path='/dsh-presentation-coach/workspace/studio.js'
  const engine:typeof import('./export')=await import(path)
  return engine.renderPptx(deck,sheets,includeNotes)
}

async function desktopPdf(deck:Deck,sheets:Sheet[]){
  const response=await fetch('/dsh-presentation-coach/workspace/export-pdf',{
    method:'POST',headers:{'x-presentation-coach':'1'},body:await pptxBytes(deck,sheets,false)
  })
  if(!response.ok||!response.headers.get('content-type')?.startsWith('application/pdf'))return
  const pdf=await response.blob()
  if(await pdf.slice(0,5).text()==='%PDF-')return pdf
}

export async function makeDeck(deck:Deck,sheets:Sheet[],format:'pptx'|'pdf') {
  const name=filename(deck)+'.'+format
  if(format==='pptx'){
    const file=new File([await pptxBytes(deck,sheets,true)],name,{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'})
    return {file,imageOnly:false}
  }
  if(location.protocol==='dsh-app:'){
    const pdf=await desktopPdf(deck,sheets).catch(()=>undefined)
    if(pdf)return {file:new File([pdf],name,{type:'application/pdf'}),imageOnly:false}
  }
  const pdfPath='/dsh-presentation-coach/workspace/pdf-export.js'
  const engine:typeof import('./pdf-export')=await import(pdfPath)
  const file=new File([await engine.renderImagePdf(sheets)],name,{type:'application/pdf'})
  return {file,imageOnly:true}
}
export function fromText(name:string,texts:string[],notes?:string[]):Deck {
  if(texts.length>100)throw Error('文本副本最多支持 100 页')
  return {name:name.slice(0,120),theme:'jade',pages:texts.map((text,i)=>{
    const [title,...body]=text.trim().split(/\r?\n/)
    const short=title.length<48 && title.trim()
    return normalizePage({...blank(short?title:'第 '+(i+1)+' 页'),body:short?body.join('\n'):text,notes:notes?.[i]??''})
  })}
}
export function newDraft(p:Page,changes:Partial<Page>):Page {
  return {...p,...changes,id:p.id}
}
// Serialize writes from rapid edits, while still detecting an edit from another window.
export class DraftQueue {
  private tail:Promise<void>=Promise.resolve()
  private revision:number
  constructor(initial:Project){this.revision=initial.revision}
  get base(){return this.revision}
  reset(revision:number){this.revision=revision}
  save(p:Project) {
    const task=this.tail.then(async()=>{
      const saved=await storeProject({...p,revision:this.revision})
      this.revision=saved.revision
    })
    this.tail=task.catch(()=>{})
    return task
  }
}
