import {assetId} from './assets'
import {imageRefs} from './canvas'
import {markdown,parseMarkdown,type Deck,type Picture} from './model'
import {renderer} from './renderer'
export const marker='<!-- coach-project:1 '
export const ignores='/dist/\n/.cache/\n'
export function referenced(deck:Deck){
  const refs=new Set<string>()
  const brand=deck.design?.brand
  for(const ref of [brand?.logo,brand?.background])if(ref)refs.add(ref)
  for(const page of deck.pages){
    for(const ref of imageRefs(page.canvas))refs.add(ref)
    for(const item of page.vectors??[])refs.add(item.ref)
    if(page.clip)refs.add(page.clip)
    if(page.imageRef)refs.add(page.imageRef)
    for(const item of page.course?.images??[])refs.add(item.ref)
  }
  return refs
}
export function prune(deck:Deck){
  if(!deck.assets)return deck
  const refs=referenced(deck)
  const entries=Object.entries(deck.assets).filter(([ref])=>refs.has(ref))
  if(entries.length===Object.keys(deck.assets).length)return deck
  return {...deck,assets:Object.fromEntries(entries)}
}
export async function projectFiles(deck:Deck){
  if(!deck.name.trim()||/[\r\n]/.test(deck.name)||deck.pages.some(page=>/[\r\n]/.test(page.source)))throw Error('请检查项目名和单行来源')
  const files=new Map<string,string>()
  async function include(pic?:Picture){
    if(!pic)throw Error('源稿素材缺失 · 补齐后再保存')
    const ext=pic.data.startsWith('data:image/svg+xml')?'svg':pic.data.startsWith('data:video/')?'mp4':pic.data.startsWith('data:audio/')?'mp3':pic.data.startsWith('data:image/gif')?'gif':pic.data.startsWith('data:image/png')?'png':'jpg'
    const path='assets/'+await assetId(pic)+'.'+ext
    files.set(path,pic.data)
    return path
  }
  const pages=await Promise.all(deck.pages.map(async page=>{
    const course=page.course&&{...page.course,images:await Promise.all(page.course.images.map(async item=>({...item,ref:await include(deck.assets?.[item.ref])})))}
    const clip=page.clip&&await include(deck.assets?.[page.clip])
    const imageRef=page.picture?await include(page.picture):page.imageRef
    if(imageRef&&!page.picture)throw Error('原稿配图缺失 · 添加图片')
    const vectors=page.vectors&&await Promise.all(page.vectors.map(async item=>({...item,ref:await include(deck.assets?.[item.ref])})))
    const canvas=page.canvas&&{...page.canvas,items:await Promise.all(page.canvas.items.map(async item=>item.kind==='image'?{...item,ref:await include(deck.assets?.[item.ref])}:item))}
    return {...page,course,clip,imageRef,vectors,canvas}
  }))
  if(deck.design?.brand){
    const brand={...deck.design.brand}
    for(const k of ['logo','background'] as const)if(brand[k])brand[k]=await include(deck.assets?.[brand[k]])
    deck={...deck,design:{...deck.design,brand}}
  }
  const text=marker+JSON.stringify(renderer)+' -->\n'+markdown({...deck,pages})+'\n'
  if(new TextEncoder().encode(text).length>2e6||[...files.values()].reduce((sum,data)=>sum+data.length,0)>35e6)throw Error('源稿超过 2 MB 或素材合计超过限制')
  const parsed=parseMarkdown(text)
  if(markdown(parsed)!==markdown({...deck,pages}))throw Error('源稿无法无损往返，请检查标题或页面标记')
  return {files,text}
}
export function changes(before:Deck,after:Deck){
  const result:string[]=[]
  if(before.name!==after.name||before.theme!==after.theme||before.footer!==after.footer||before.defaultFont!==after.defaultFont||JSON.stringify(before.design)!==JSON.stringify(after.design)||before.defaultGap!==after.defaultGap)result.push('全稿设置')
  const settings=result.length>0
  const ids=new Set(after.pages.map(page=>page.id))
  const retained=before.pages.filter(page=>ids.has(page.id))
  const positions=new Map(retained.map((page,index)=>[page.id,index]))
  const removed=before.pages.filter(page=>!ids.has(page.id))
  let count=removed.length,position=0
  if(removed.length)result.push('删除 '+removed.length+' 页')
  after.pages.forEach((page,index)=>{
    const prior=positions.get(page.id)
    if(prior===undefined){count++;result.push('新增第 '+(index+1)+' 页');return}
    const old=retained[prior]
    const fields:string[]=[]
    if(prior!==position++)fields.push('顺序')
    if(old.title!==page.title)fields.push('标题')
    if(old.body!==page.body)fields.push('正文')
    if(old.notes!==page.notes)fields.push('讲稿')
    if(old.source!==page.source)fields.push('来源')
    if(old.picture?.data!==page.picture?.data||old.clip!==page.clip||[...referenced({...after,pages:[page]})].some(ref=>before.assets?.[ref]?.data!==after.assets?.[ref]?.data))fields.push('素材')
    if(!fields.length&&old!==page&&JSON.stringify({...old,picture:old.picture?.ratio})!==JSON.stringify({...page,picture:page.picture?.ratio}))fields.push('版式或参数')
    if(fields.length){count++;result.push('第 '+(index+1)+' 页：'+fields.join('、'))}
  })
  const summary=[settings?'全稿设置':'',count?count+' 页变更':''].filter(Boolean).join(' · ')
  return {summary:summary||'一致',details:result}
}
