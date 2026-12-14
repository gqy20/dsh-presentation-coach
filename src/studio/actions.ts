import { type Deck, type Page, type Picture, type Project, normalizePage, blank, fromCourse, parseBackup, parseMarkdown } from './model'

import type { Sheet } from './layout'
import { storeProject } from './library'

export async function readProject(files:File[]) {
  const path=(f:File)=>f.webkitRelativePath?.split('/').slice(1).join('/')||f.name
  const slides=files.find(f=>path(f)==='slides.md')
  const script=files.find(f=>path(f)==='script.md')
  if(slides && slides.size<=2e6 && (!script||script.size<=2e6)){
    const md=await slides.text()
    if(/<!--\s*L\d+-P/.test(md)){
      const deck=fromCourse(md,await script?.text()??'')
      // Only access files explicitly referenced by a page within the selected course folder.
      const byPath=new Map(files.map(f=>[path(f),f]))
      const cache=new Map<string,Picture>()
      let bytes=0
      for(const page of deck.pages){
        const ref=page.imageRef
        if(!ref || page.layout!=='figure' || !/^(?:assets|practice)\/[^:?#\\]+\.(png|jpe?g)$/i.test(ref) || ref.split('/').includes('..'))continue
        const file=byPath.get(ref)
        if(!file)continue
        let pic=cache.get(ref)
        if(!pic){
          pic=await picture(file)
          cache.set(ref,pic)
        }
        bytes+=pic.data.length
        if(bytes>35e6)throw Error('图片合计过大，请仅导入 Markdown 后按页添加配图')
        page.picture=pic
      }
      return deck
    }
  }
  if(files.reduce((n,f)=>n+f.size,0)>40*1024*1024) throw Error('请选择含 slides.md 的课程文件夹或 40 MiB 以内的项目文件')
  if(files.length!==1)throw Error('请选择一份项目文件，或同时选中 slides.md 和 script.md')
  const f=files[0], text=await f.text()
  return f.name.endsWith('.json')?parseBackup(text):parseMarkdown(text,f.name.replace(/\.md$/i,''))
}
export async function picture(file:File):Promise<Picture>{
  if(!['image/jpeg','image/png'].includes(file.type)||file.size>12*1024*1024)throw Error('请选择 12 MiB 以内的 PNG 或 JPEG')
  const img=await createImageBitmap(file)
  try{
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,2000/Math.max(img.width,img.height))
    canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale))
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(img,0,0,canvas.width,canvas.height)
    const data=canvas.toDataURL('image/jpeg',.94)
    if(data.length>6e6)throw Error('图片过大，请先缩小')
    return {data,ratio:canvas.width/canvas.height}
  }finally{img.close()}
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
export async function makeDeck(deck:Deck,sheets?:Sheet[]) {
  const path='/dsh-presentation-coach/workspace/studio.js'
  const engine:typeof import('./export')=await import(path)
  const data=await engine.renderPptx(deck,sheets)
  return new File([data],filename(deck)+'.pptx',{type:'application/vnd.openxmlformats-officedocument.presentationml.presentation'})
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
