import { fromCourse, parseMarkdown, type Deck } from './model'

export type SourceFile=Pick<FileSystemFileHandle,'getFile'|'name'>
export type Source={files:SourceFile[];raw:string;deck:Deck;needsReview?:boolean}
export async function readSource(files:SourceFile[],previous?:Source):Promise<Source> {
  const main=files.find(f=>f.name==='slides.md')??files[0]
  const script=files.find(f=>f.name==='script.md')
  if(!main || files.length>2 || files.some(f=>!f.name.toLowerCase().endsWith('.md')) ||
    (files.length===2 && (!script || main.name!=='slides.md')))throw Error('请选择一份 Markdown，或同时选择 slides.md 和 script.md')
  async function text(f:SourceFile){
    const file=await f.getFile()
    if(file.size>2*1024*1024)throw Error('单份 Markdown 不能超过 2 MiB')
    return file.text()
  }
  const [md,notes]=await Promise.all([text(main),script && script!==main?text(script):''])
  const raw=JSON.stringify([md,notes])
  if(previous?.raw===raw)return previous
  const course=/<!--\s*L\d+-P/.test(md)
  if(files.length===2 && !course)throw Error('课程源稿缺少稳定片号')
  const deck=course?fromCourse(md,notes):parseMarkdown(md,main.name.replace(/\.md$/i,''))
  let needsReview=false
  if(previous){
    const old=previous.deck.pages
    const ids=new Map(old.map(p=>[p.id,p]))
    const explicit=course||/^<!-- page /m.test(md)
    // Never infer identity from physical position. Reject conflicting evidence
    // and avoid assigning the same history to multiple new slides.
    const key=(p:Deck['pages'][number])=>p.body.trim()||p.notes.trim()?JSON.stringify([p.body.trim(),p.notes.trim()]):''
    const unique=(value:string,by:(p:Deck['pages'][number])=>string)=>{
      if(!value||deck.pages.filter(p=>by(p)===value).length!==1)return
      const hits=old.filter(p=>by(p)===value)
      return hits.length===1?hits[0]:undefined
    }
    const candidates=deck.pages.map(p=>{
      if(explicit)return ids.get(p.id)
      const title=unique(p.title.trim(),q=>q.title.trim())
      const content=unique(key(p),key)
      if(title&&content&&title!==content)return
      return content??title
    })
    const retained=new Set<string>()
    deck.pages=deck.pages.map((p,i)=>{
      const prior=candidates[i]
      if(!prior||candidates.filter(q=>q===prior).length!==1)return p
      retained.add(prior.id)
      const next={...p,id:prior.id}
      return JSON.stringify(next)===JSON.stringify(prior)?prior:next
    })
    needsReview=old.some(p=>!retained.has(p.id))
  }
  return {files,raw,deck,needsReview}
}

type Picker=(options:{multiple:boolean;types:{description:string;accept:Record<string,string[]>}[]})=>Promise<SourceFile[]>
export async function chooseSource(){
  const picker=(window as Window & {showOpenFilePicker?:Picker}).showOpenFilePicker
  if(!picker)throw Error('当前宿主不支持文件选择器，请在制作首页拖入 Markdown，或使用 DSH Web。')
  const files=await picker.call(window,{multiple:true,types:[{description:'Markdown',accept:{'text/markdown':['.md']}}]})
  return readSource(files)
}
