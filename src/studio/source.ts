import { fromCourse, parseMarkdown, type Deck } from './model'

export type SourceFile=Pick<FileSystemFileHandle,'getFile'|'name'>
export type Source={files:SourceFile[];raw:string;deck:Deck;needsReview?:boolean;unmatched?:{incoming:string[];prior:string[]}}
async function sourceText(files:SourceFile[]) {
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
  return {md,notes,raw:JSON.stringify([md,notes]),name:main.name}
}

export async function readSource(files:SourceFile[],previous?:Source):Promise<Source> {
  return parseSource(files,await sourceText(files),previous)
}

export async function readStableSource(files:SourceFile[],previous:Source,
  wait=()=>new Promise<void>(resolve=>setTimeout(resolve,300))):Promise<Source|undefined> {
  const first=await sourceText(files)
  if(first.raw===previous.raw)return files===previous.files?previous:{...previous,files}
  await wait()
  const second=await sourceText(files)
  if(first.raw!==second.raw)return
  return parseSource(files,second,previous)
}

function parseSource(files:SourceFile[],{md,notes,raw,name}:Awaited<ReturnType<typeof sourceText>>,previous?:Source):Source {
  if(previous?.raw===raw)return files===previous.files?previous:{...previous,files}
  const course=/<!--\s*L\d+-P/.test(md)
  if(files.length===2 && !course)throw Error('课程源稿缺少稳定片号')
  const deck=course?fromCourse(md,notes):parseMarkdown(md,name.replace(/\.md$/i,''))
  let needsReview=false
  let unmatched:Source['unmatched']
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
    const incoming:string[]=[]
    deck.pages=deck.pages.map((p,i)=>{
      const prior=candidates[i]
      if(!prior||candidates.filter(q=>q===prior).length!==1){
        incoming.push(p.id)
        return p
      }
      retained.add(prior.id)
      const next={...p,id:prior.id}
      return JSON.stringify(next)===JSON.stringify(prior)?prior:next
    })
    const prior=old.filter(p=>!retained.has(p.id)).map(p=>p.id)
    needsReview=prior.length>0
    if(!explicit&&prior.length&&incoming.length)unmatched={incoming,prior}
  }
  return {files,raw,deck,needsReview,unmatched}
}

export function lastSourceEdit(previous:Deck,next:Deck){
  const prior=new Map(previous.pages.map(page=>[page.id,page]))
  for(const page of [...next.pages].reverse()){
    const old=prior.get(page.id)
    if(!old||old!==page&&JSON.stringify(old)!==JSON.stringify(page))return page.id
    if(previous.assets!==next.assets){
      const refs=[page.imageRef,page.clip,...(page.course?.images??[]).map(image=>image.ref),...(page.vectors??[]).map(item=>item.ref)]
      if(refs.some(ref=>ref&&previous.assets?.[ref]?.data!==next.assets?.[ref]?.data))return page.id
    }
  }
}

export function mapSourcePages(source:Source,choices:ReadonlyMap<string,string>):Source {
  const unmatched=source.unmatched
  if(!choices.size)return source
  const targets=new Set(choices.values())
  if(!unmatched||targets.size!==choices.size||
    [...choices].some(([incoming,prior])=>!unmatched.incoming.includes(incoming)||!unmatched.prior.includes(prior)))
    throw Error('每个旧片号只能关联到一张未匹配页')
  const pages=source.deck.pages.map(page=>({...page,id:choices.get(page.id)??page.id}))
  return {...source,deck:{...source.deck,pages},unmatched:undefined}
}

type Picker=(options:{multiple:boolean;types:{description:string;accept:Record<string,string[]>}[]})=>Promise<SourceFile[]>
export async function chooseSourceFiles(){
  const picker=(window as Window & {showOpenFilePicker?:Picker}).showOpenFilePicker
  if(!picker)throw Error('当前宿主不支持文件选择器，请在制作首页拖入 Markdown，或使用 DSH Web。')
  return picker.call(window,{multiple:true,types:[{description:'Markdown',accept:{'text/markdown':['.md']}}]})
}
export async function chooseSource(){
  return readSource(await chooseSourceFiles())
}
