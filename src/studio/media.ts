import type {Deck} from './model'

export function assetPath(folder:string,ref:string){
  if(folder&&(/[/\\:]/.test(folder)||folder.startsWith('.')))return
  if(!ref||ref.startsWith('/')||/[:?#\\%\x00-\x1f]/.test(ref)||!/\.(png|jpe?g|svg|mp4|mp3)$/i.test(ref))return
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
  for(const page of deck.pages)for(const {ref,role} of page.course?.images??[]){
    const limit=role==='logo'?240:role==='title'?420:role==='icon'?460:role==='background'?1400:
      page.course?.kind==='cover'||ref.includes('/illustrations/')?700:1800
    limits.set(ref,Math.max(limit,limits.get(ref)??0))
  }
  for(const page of deck.pages)if(page.imageRef?.startsWith('assets/')&&!page.picture)limits.set(page.imageRef,2000)
  for(const page of deck.pages)if(page.clip)limits.set(page.clip,0)
  return limits
}
