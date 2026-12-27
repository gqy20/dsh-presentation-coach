import {hostCapabilities} from '../workspace/host-capabilities'
import { type Deck, type Page, type Picture, type Project, normalizePage, blank, parseSource, isCourse, parseBackup, parseMarkdown } from './model'

import {mathPages,hasMath,withFallbacks} from './formula'
import type { Sheet } from './layout'
import { storeProject } from './library'
import {readClip} from './clips'
import {vector,vectorPrefix} from './vectors'
import {assetPath,loadAssets,validateSvg} from './media'
export {assetPath} from './media'

const relative=(file:File)=>file.webkitRelativePath?.split('/').slice(1).join('/')||file.name

export function courseFolders(files:File[]){
  if(files.some(file=>relative(file)==='slides.md'))return []
  return files.map(relative).filter(path=>/^[^/]+\/slides\.md$/.test(path)).map(path=>path.split('/')[0]).sort()
}

export async function attachImages(deck:Deck,lookup:(ref:string)=>File|undefined,strict=false){
  return loadAssets(deck,lookup,(file,limit)=>limit?picture(file,limit):readClip(file),strict)
}

export async function readProject(files:File[],folder=''){
  const byPath=new Map(files.map(file=>[relative(file),file]))
  const prefix=folder?folder+'/':''
  const slides=byPath.get(prefix+'slides.md')
  const script=byPath.get(prefix+'script.md')
  if(slides && slides.size<=2e6 && (!script||script.size<=2e6)){
    const md=await slides.text()
    const course=isCourse(md)
    if(course||!script){
      const deck=parseSource(md,await script?.text())
      return attachImages(deck,ref=>{
        const path=assetPath(folder,ref)
        return path?byPath.get(path):undefined
      })
    }
  }
  if(files.reduce((sum,file)=>sum+file.size,0)>40*1024*1024) throw Error('项目过大 · 选择含 slides.md 的课程文件夹或 40 MiB 以内的文件')
  if(files.length!==1)throw Error('文件选择无效 · 选择项目文件，或同时选中 slides.md 和 script.md')
  const file=files[0], text=await file.text()
  if(/\.json$/i.test(file.name)){
    if(JSON.parse(text)?.projectId&&text.includes('assets/'))throw Error('托管项目需连同 assets 一起打开，请使用打开源稿目录')
    return parseBackup(text)
  }
  return parseMarkdown(text,file.name.replace(/\.md$/i,''))
}

async function svgImage(file:File){
  const text=await file.text()
  validateSvg(text)
  const image=new Image()
  const url=URL.createObjectURL(new Blob([text],{type:'image/svg+xml'}))
  try{
    image.src=url
    await image.decode()
    return image
  }finally{URL.revokeObjectURL(url)}
}
export async function picture(file:File,limit=2000):Promise<Picture>{
  if(!file.type&&/\.(gif|png|jpe?g)$/i.test(file.name))file=new File([file],file.name,{type:/\.gif$/i.test(file.name)?'image/gif':/\.png$/i.test(file.name)?'image/png':'image/jpeg'})
  const svg=/\.svg$/i.test(file.name)
  if((!svg&&!['image/jpeg','image/png','image/gif'].includes(file.type))||file.size>12*1024*1024)throw Error('请选择 12 MiB 以内的 PNG、JPEG、GIF 或 SVG')
  if(svg)return vector(await file.text()).picture
  const gif=file.type==='image/gif'
  if(gif&&file.size>4400000)throw Error('请先将 GIF 压缩至 4.4 MB 以内，以保留动画')
  const img=await createImageBitmap(file)
  try{
    if(!img.width||!img.height)throw Error('图片尺寸无效')
    if(file.size<=4400000&&Math.max(img.width,img.height)<=limit){
      const signature=new Uint8Array(await file.slice(0,8).arrayBuffer())
      const magic=gif?[71,73,70,56]:file.type==='image/png'?[137,80,78,71,13,10,26,10]:[255,216,255]
      if(!magic.every((byte,index)=>signature[index]===byte))throw Error('图片内容与格式不符')
      const data=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader()
        reader.onerror=()=>reject(reader.error)
        reader.onload=()=>resolve(String(reader.result))
        reader.readAsDataURL(file)
      })
      return {data,ratio:img.width/img.height}
    }
    if(gif)throw Error('请先将 GIF 长边缩至 '+limit+' 像素以内，以保留动画')
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,limit/Math.max(img.width,img.height))
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
    const ctx=canvas.getContext('2d')!
    const png=limit<=700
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
export type OutputFormat='pptx'|'pdf'|'both'
type Job=Parameters<typeof import('./export').compile>[0]
type Result=Awaited<ReturnType<typeof import('./export').compile>>
const path='/dsh-presentation-coach/workspace/studio.js'
export async function downloadSource(deck:Deck){
  const engine:typeof import('./export')=await import(path)
  download(deck,await engine.sourceArchive(deck),'.zip')
}
async function compile(job:Job,stats:Record<string,number|string|boolean>){
  let worker:Worker|undefined
  try{
    worker=new Worker(path,{type:'module'})
    const result=await new Promise<Result & {error?:string}>((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('导出超时')),90000)
      worker!.onmessage=e=>{clearTimeout(timeout);resolve(e.data)}
      worker!.onerror=()=>{clearTimeout(timeout);reject(Error('Worker unavailable'))}
      worker!.postMessage(job)
    })
    if(result.error)throw Error(result.error)
    stats.worker=true
    return result
  }catch(e){
    if(typeof Worker!=='undefined'&&e instanceof Error&&e.name!=='SecurityError'&&e.message!=='Worker unavailable')throw e
    stats.worker=false
    const engine:typeof import('./export')=await import(path)
    return engine.compile(job)
  }finally{worker?.terminate()}
}
type Entry={deck:Deck;sheets:Sheet[];pptx?:File;pdf?:File;imageOnly?:boolean}
function delta(old:Deck,next:Deck,beforeSheets:Sheet[],afterSheets:Sheet[]){
  if([beforeSheets,afterSheets].some(sheets=>sheets.some(sheet=>sheet.items.some(item=>item.kind==='image'&&item.data.startsWith(vectorPrefix)))))return
  if(mathPages(old).some(hasMath)||mathPages(next).some(hasMath))return
  const images=(sheet:Sheet)=>sheet.items.flatMap(node=>node.kind==='image'?[node.data]:[])
  if(old.assets!==next.assets||old.name!==next.name||old.theme!==next.theme||old.footer!==next.footer||old.defaultFont!==next.defaultFont||JSON.stringify(old.design)!==JSON.stringify(next.design)||old.defaultGap!==next.defaultGap||
    old.pages.length!==next.pages.length)return
  const changed:number[]=[]
  for(const [index,page] of next.pages.entries()){
    const before=old.pages[index]
    if(before.clip||page.clip)return
    if(before===page)continue
    if(page.link||before.link||page.course?.kind==='chart'||page.section!==before.section||page.chapter!==before.chapter||page.group!==before.group)return
    if(page.id!==before.id||page.picture!==before.picture||page.layout!==before.layout||
      JSON.stringify(before.course)!==JSON.stringify(page.course))return
    const a=images(beforeSheets[index]),b=images(afterSheets[index])
    if(a.length!==b.length||a.some((value,i)=>value!==b[i]))return
    changed.push(index)
  }
  if(changed.length&&changed.length<next.pages.length)return changed
}
export class ExportCache{
  private last?:Entry
  clear(){this.last=undefined}
  async build(deck:Deck,sheets:Sheet[],format:OutputFormat,stats:Record<string,number|string|boolean>){
    const hit=this.last?.deck===deck
    const entry:Entry=hit?this.last!:{deck,sheets}
    const needPdf=format!=='pptx'&&!entry.pdf
    if(needPdf&&deck.pages.every(p=>p.hidden))throw Error('无法导出 · 至少保留一张可见页面')
    const desktop=needPdf&&location.protocol==='dsh-app:'&&(await hostCapabilities()).office
    const name=filename(deck)
    stats.cacheHit=!!(hit&&!needPdf&&(format==='pdf'||entry.pptx))
    stats.images=sheets.reduce((sum,s)=>sum+s.items.filter(x=>x.kind==='image').length,0)
    let pdfSource:ArrayBuffer|undefined
    if((format!=='pdf'&&!entry.pptx)||desktop){
      const start=performance.now()
      const changed=!hit&&this.last?.pptx?delta(this.last.deck,deck,this.last.sheets,sheets):undefined
      stats.incremental=!!changed
      stats.changed=changed?.length??(entry.pptx?0:deck.pages.length)
      const prepared=await withFallbacks(sheets,async svg=>{
        const bytes=Uint8Array.from(atob(svg.split(',')[1]),char=>char.charCodeAt(0))
        const image=await svgImage(new File([bytes],'formula.svg',{type:'image/svg+xml'}))
        const canvas=document.createElement('canvas')
        canvas.width=image.naturalWidth;canvas.height=image.naturalHeight
        canvas.getContext('2d')!.drawImage(image,0,0)
        return canvas.toDataURL('image/png')
      })
      const result=await compile({deck,sheets:prepared,pdf:desktop,changed,previous:changed?this.last?.pptx:entry.pptx},stats)
      pdfSource=result.pdfSource
      entry.pptx??=new File([result.buffer],name+'.pptx',{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'})
      stats.pptxMs=performance.now()-start
    }
    if(needPdf){
      const start=performance.now()
      if(pdfSource){
        try{
          const res=await fetch('/dsh-presentation-coach/workspace/export-pdf',{
            method:'POST',headers:{'x-presentation-coach':'1',...(typeof stats.traceId==='string'&&{'x-coach-trace-id':stats.traceId})},body:pdfSource})
          stats.conversionId=res.headers.get('x-coach-request-id')??''
          if(res.ok&&res.headers.get('content-type')?.startsWith('application/pdf')){
            const blob=await res.blob()
            if(await blob.slice(0,5).text()==='%PDF-')entry.pdf=new File([blob],name+'.pdf',{type:'application/pdf'})
          }
        }catch{/* Use the local renderer when PowerPoint is unavailable. */}
      }
      if(!entry.pdf){
        const pdfPath='/dsh-presentation-coach/workspace/pdf-export.js'
        const engine:typeof import('./pdf-export')=await import(pdfPath)
        entry.pdf=new File([await engine.renderImagePdf(sheets.filter((_,i)=>!deck.pages[i].hidden))],name+'.pdf',{type:'application/pdf'})
        entry.imageOnly=true
      }
      stats.pdfMs=performance.now()-start
    }
    this.last=entry
    const files=format==='both'?[entry.pptx!,entry.pdf!]:[entry[format]!]
    stats.bytes=files.reduce((sum,file)=>sum+file.size,0)
    stats.imageOnly=format!=='pptx'&&!!entry.imageOnly
    return files
  }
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
  save(p:Project,guard?:()=>void) {
    const task=this.tail.then(async()=>{
      const saved=await storeProject({...p,revision:this.revision},guard)
      this.revision=saved.revision
    })
    this.tail=task.catch(()=>{})
    return task
  }
}
