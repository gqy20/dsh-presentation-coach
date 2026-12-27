import type {Deck,Picture} from './model'

export function assetPath(folder:string,ref:string){
  if(folder&&(/[/\\:]/.test(folder)||folder.startsWith('.')))return
  if(!ref||ref.startsWith('/')||/[:?#\\%\x00-\x1f]/.test(ref)||!/\.(png|gif|jpe?g|svg|mp4|mp3)$/i.test(ref))return
  const parts=folder?[folder]:[]
  for(const segment of ref.split('/')){
    if(segment==='..'){
      if(!parts.length)return
      parts.pop()
    }else if(segment&&segment!=='.')parts.push(segment)
  }
  const path=parts.join('/')
  if(/^(?:assets|practice)\//.test(path)||(folder&&/^[^/.][^/]*\/(?:assets|practice)\//.test(path)))return path
}

export function imageLimits(deck:Deck){
  const limits=new Map<string,number>()
  const brand=deck.design?.brand
  if(brand?.logo)limits.set(brand.logo,640)
  if(brand?.background)limits.set(brand.background,1400)
  for(const page of deck.pages)for(const {ref,role} of page.course?.images??[]){
    const limit=role==='logo'?240:role==='title'?420:role==='icon'?460:role==='background'?1400:
      page.course?.kind==='cover'||ref.includes('/illustrations/')?700:1800
    limits.set(ref,Math.max(limit,limits.get(ref)??0))
  }
  for(const page of deck.pages)if(page.imageRef?.startsWith('assets/')&&!page.picture)limits.set(page.imageRef,2000)
  for(const page of deck.pages)for(const placement of page.vectors??[])limits.set(placement.ref,2000)
  for(const page of deck.pages)for(const item of page.canvas?.items??[])if(item.kind==='image')limits.set(item.ref,2000)
  for(const page of deck.pages)if(page.clip)limits.set(page.clip,0)
  return limits
}
export function validateSvg(text:string){
  if(/<!DOCTYPE|<!ENTITY|<\s*(?:script|foreignObject|iframe|image|animate|set)\b|@import|\bon\w+\s*=|(?:href\s*=\s*|url\()\s*['"]?(?!['"#\s])/i.test(text))
    throw Error('SVG 不能包含脚本或外部资源')
}

export async function loadAssets<Input>(deck:Deck,lookup:(ref:string)=>Input|undefined,decode:(file:Input,limit:number)=>Promise<Picture>,strict=true){
  const assets:Record<string,Picture>=Object.assign(Object.create(null),deck.assets)
  let bytes=0
  for(const [ref,limit] of imageLimits(deck)){
    const file=lookup(ref)
    if(!file){
      if(strict&&!assets[ref])throw Error('缺少配图，请核对源稿目录：'+ref)
      continue
    }
    try{assets[ref]=await decode(file,limit)}catch(error){
      if(!limit)throw error
      if(strict)throw Error('无法解码课程配图：'+ref+'（'+(error instanceof Error?error.message:'格式错误')+'）')
      if(error instanceof DOMException&&error.name==='AbortError')throw error
      continue
    }
    bytes+=assets[ref].data.length
    if(bytes>35e6)throw Error('素材合计过大，请缩小后重试')
  }
  const pages=deck.pages.map(page=>page.imageRef&&assets[page.imageRef]&&!page.picture?
    {...page,picture:assets[page.imageRef]}:page)
  return {...deck,assets,pages}
}
