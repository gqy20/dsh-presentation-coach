import {prune} from './project-files'
import {applyElements,type ElementPatch} from './elements'
import {vector} from './vectors'
import {clipType} from './clips'
import {styleKeys,blank, checkedPage, footers, parseSource, heading, maxPages, normalizePage, parseBackup,
  themes, type Deck, type Page} from './model'
import {classify, courseMetadata, paperKinds, type Course, type Reference} from './course'
import {layout} from './layout'

export type Scope='page'|'selected'|'all'
export type Access={scope:Scope;numbers:number[]}
export type Snapshot={clip?:string;number:number;section:string;title:string;layout:Page['layout'];body:string;notes:string;seconds:number;source:string;hasPicture:boolean;course?:Course}
type Fields=Partial<Pick<Page,typeof styleKeys[number]|'paragraphGap'|'layout'|'title'|'body'|'notes'|'seconds'>>
type NewPage=Fields&{svg?:string;clip?:string;source?:string;section?:string;picture?:Page['picture'];course?:Page['course'];image?:string}
type Settings={theme?:Deck['theme'];footer?:Deck['footer'];name?:string}
export type Batch=Settings&{
  directory?:string
  updates?:(Fields&{elements?:ElementPatch[];source?:string;clip?:string|null;number:number;imageFrom?:number;variant?:Course['kind'];images?:Reference[]})[]
  insert?:(NewPage&{after:number})[]
  delete?:number[]
  order?:number[]
}
export type Creation=Settings&{pages?:NewPage[];markdown?:string;script?:string;assets?:Deck['assets']}

export function pageRange(text:string,total:number){
  const pages=new Set<number>()
  for(const token of text.split(/[,，、]/)){
    const match=token.trim().match(/^(\d+)(?:\s*[-–—至]\s*(\d+))?$/)
    if(!match)throw Error('请输入页码，例如 1,3,5-12')
    const first=Number(match[1]),last=Number(match[2]??match[1])
    if(first<1||last>total||first>last)throw Error('页码超出范围或顺序有误')
    for(let number=first;number<=last;number++)pages.add(number)
  }
  return [...pages].sort((left,right)=>left-right)
}

function fields(value:unknown,allowed:string[]){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!allowed.includes(key)))
    throw Error('改稿含未知字段或格式不正确')
}
function settings(input:Settings){
  const {theme,footer,name}=input
  if(theme!==undefined&&(typeof theme!=='string'||!Object.hasOwn(themes,theme)))throw Error('未知主题')
  if(footer!==undefined&&(typeof footer!=='string'||!Object.hasOwn(footers,footer)))throw Error('未知页脚')
  if(name!==undefined&&(typeof name!=='string'||!name.trim()||name.length>120))throw Error('请检查项目名')
  return {...(name&&{name}),...(theme&&{theme}),...(footer&&{footer})}
}
const editable=[...styleKeys,'paragraphGap','layout','title','body','notes','seconds']
const newFields=[...editable,'source','clip','section','picture','course']
function newPage({image,svg,...input}:NewPage,index:number){
  if(svg!==undefined)input.picture=vector(svg).picture
  fields(input,newFields)
  const value={...blank(),...input}
  if(image!==undefined){
    if(typeof image!=='string'||!image||input.course||input.picture)throw Error('请提供单一的课程图片引用')
    value.layout='course'
    value.course={kind:'plate',images:[{role:'figure',ref:image}]}
    return normalizePage(value)
  }
  if(!input.layout){
    if(input.picture)value.layout='figure'
    else if(input.course||/^### |\*\*|^\||^\x60\x60\x60/m.test(value.body))value.layout='course'
    else if(index===0&&!value.body.trim())value.layout='cover'
  }
  if(value.layout==='course'&&!value.course)value.course={kind:classify(value.body.split('\n')),images:[]}
  return normalizePage(value)
}
export function createDeck(input:Creation){
  fields(input,['name','theme','footer','pages','markdown','script','assets'])
  if((input.markdown!==undefined)===(input.pages!==undefined))throw Error('请提供 pages 或 markdown 其中一项')
  let deck:Deck
  if(input.markdown!==undefined){
    if(typeof input.markdown!=='string'||typeof (input.script??'')!=='string')throw Error('Markdown 和讲稿应为文本')
    deck=parseSource(input.markdown,input.script,input.name)
  }else{
    if(!Array.isArray(input.pages)||!input.pages.length||input.pages.length>maxPages)throw Error('新项目须有 1 至 100 页')
    deck={name:input.name??'新汇报',theme:'jade',pages:input.pages.map(newPage)}
  }
  return parseBackup(JSON.stringify({footer:'page',...deck,...settings(input),assets:input.assets}))
}
export function checkDeck(deck:Deck,indices?:number[]){
  const errors:string[]=[]
  for(const index of indices??deck.pages.map((_,index)=>index)){
    const sheet=layout(deck,index)
    if(sheet.errors.length)errors.push('第 '+(index+1)+' 页 · '+sheet.errors.join('、'))
  }
  if(errors.length)throw Error(errors.slice(0,6).join('；')+'。请修正后重新提交整批')
}
export function allowed(number:number,access:Access){
  if(!Number.isInteger(number)||!access.numbers.includes(number))throw Error('页码不在本轮授权范围内')
}
export function validateBatch(input:Batch,access:Access,total:number){
  fields(input,['name','theme','footer','directory','updates','delete','insert','order'])
  const global=Object.keys(settings(input)).length>0
  if(access.scope!=='all'&&(global||input.order!==undefined||input.insert!==undefined||input.delete!==undefined))
    throw Error('增删、重排和全稿设置需要「整份项目」授权')
  for(const list of [input.updates,input.insert,input.delete,input.order]){
    if(list!==undefined&&(!Array.isArray(list)||list.length>maxPages))throw Error('批量参数应为最多 100 项的数组')
  }
  const seen=new Set<number>()
  for(const update of input.updates??[]){
    fields(update,[...editable,'elements','source','clip','number','imageFrom','variant','images'])
    allowed(update.number,access)
    if(update.elements!==undefined&&Object.keys(update).length!==2)throw Error('元素修改不能与同页其他字段混用')
    if(update.source!==undefined&&(typeof update.source!=='string'||update.source.length>500||/[\r\n]/.test(update.source)))throw Error('来源须为 500 字以内的单行文字')
    if(update.clip!=null)clipType(update.clip)
    if(update.images!==undefined)courseMetadata({kind:update.variant??'figure-top',images:update.images})
    if(update.imageFrom!==undefined)allowed(update.imageFrom,access)
    if(seen.has(update.number)||Object.keys(update).length<2)throw Error('页码重复或没有修改内容')
    seen.add(update.number)
  }
  const removed=new Set<number>()
  for(const number of input.delete??[]){
    allowed(number,access)
    if(seen.has(number)||removed.has(number))throw Error('不能重复删除或同时修改和删除同一页')
    removed.add(number)
  }
  if(input.order){
    if(input.order.length!==total-removed.size||new Set(input.order).size!==input.order.length||
      input.order.some(number=>!access.numbers.includes(number)||removed.has(number)))throw Error('重排须列出所有保留的原页码各一次')
  }
  for(const addition of input.insert??[]){
    fields(addition,['after','svg',...newFields])
    if(addition.after!==0)allowed(addition.after,access)
    if(removed.has(addition.after))throw Error('插入位置不能是已删页')
  }
  const count=total-removed.size+(input.insert?.length??0)
  if(count<1||count>maxPages)throw Error('整份项目须有 1 至 100 页')
  if(!global&&!seen.size&&!removed.size&&!input.insert?.length&&!input.order)throw Error('未提供任何修改')
}

export function batchRefs(input:Batch){
  const refs=new Set<string>()
  for(const update of input.updates??[])for(const image of update.images??[])refs.add(image.ref)
  for(const update of input.updates??[])if(update.clip)refs.add(update.clip)
  for(const added of input.insert??[]){
    if(added.clip)refs.add(added.clip)
    if(added.image)refs.add(added.image)
    if(added.course)for(const image of courseMetadata(added.course).images)refs.add(image.ref)
  }
  return refs
}
export function applyBatch(deck:Deck,input:Batch,access:Access,imported?:Deck['assets']){
  validateBatch(input,access,deck.pages.length)
  const pages=deck.pages.slice()
  const changed=new Set<string>()
  let followId:string|undefined
  const refs=new Set(access.numbers.flatMap(number=>deck.pages[number-1].course?.images.map(item=>item.ref)??[]))
  for(const number of access.numbers){const clip=deck.pages[number-1].clip;if(clip)refs.add(clip)}
  const assets=imported||input.updates?.some(update=>update.elements)?{...deck.assets}:deck.assets
  if(imported&&assets){
    for(const [ref,picture] of Object.entries(imported)){
      if(Object.hasOwn(assets,ref)&&assets[ref].data!==picture.data)throw Error('素材同名，请改用新的文件名')
      assets[ref]=picture
      refs.add(ref)
    }
    if(Object.values(assets).reduce((sum,pic)=>sum+pic.data.length,0)>35e6)throw Error('图片合计过大')
  }
  for(const {number,imageFrom,variant,images,clip,elements,...patch} of input.updates??[]){
    const original=deck.pages[number-1]
    if(elements!==undefined){
      const updated=applyElements(original,layout(deck,number-1).items,elements,assets!)
      pages[number-1]=checkedPage(updated,updated)
      changed.add(original.id);followId=original.id
      continue
    }
    const value={...original,...patch}
    if(variant&&!patch.layout&&Object.hasOwn(paperKinds,variant))value.layout='course'
    if(images!==undefined){
      if(value.layout!=='course'||images.some(item=>!refs.has(item.ref)))throw Error('仅可引用授权页的图片')
      if(!Object.hasOwn(paperKinds,variant??original.course?.kind??''))throw Error('请使用科研版式调整图片')
    }
    if(original.layout==='course'&&value.layout!=='course')throw Error('请保留课程页结构')
    const page=checkedPage(value,original)
    if(patch.source!==undefined)page.source=patch.source
    if(clip===null)delete page.clip
    else if(clip){if(!refs.has(clip))throw Error('仅可使用授权的音视频');page.clip=clip}
    if(images!==undefined)delete page.picture
    if(!Number.isInteger(value.seconds)||value.seconds<1||value.seconds>3600)throw Error('预计时长应为 1 至 3600 秒')
    page.seconds=value.seconds
    page.title=heading(page.title).title
    if(variant!==undefined&&page.layout!=='course')throw Error('课程版式需指定 layout 为 course')
    if(page.layout==='course')page.course=courseMetadata({
      ...page.course,kind:variant??page.course?.kind??classify(page.body.split('\n')),images:images??page.course?.images??[]
    })
    if(imageFrom!==undefined){
      const source=deck.pages[imageFrom-1]
      const ref=source.course?.images.find(item=>item.role==='figure')?.ref
      const picture=source.picture??(ref?deck.assets?.[ref]:undefined)
      if(!picture||page.layout!=='figure')throw Error('图文页需要可用的原稿配图')
      page.picture=picture
    }
    if(page.source===original.source&&page.clip===original.clip&&page.paragraphGap===original.paragraphGap&&styleKeys.every(k=>page[k]===original[k])&&page.layout===original.layout&&page.title===original.title&&page.body===original.body&&
      page.notes===original.notes&&page.seconds===original.seconds&&page.picture===original.picture&&
      JSON.stringify(page.course)===JSON.stringify(original.course))continue
    pages[number-1]=page
    changed.add(page.id)
    followId=page.id
  }
  const order=input.order??pages.map((_,index)=>index+1).filter(number=>!input.delete?.includes(number))
  const additions=new Map<number,Page[]>()
  for(const {after,...data} of input.insert??[]){
    const page=createDeck({pages:[data]}).pages[0]
    additions.set(after,[...(additions.get(after)??[]),page])
    changed.add(page.id)
    followId=page.id
  }
  const result:Page[]=[]
  for(const number of [0,...order]){
    if(number)result.push(pages[number-1])
    result.push(...(additions.get(number)??[]))
  }
  const next=prune({...deck,...settings(input),pages:result,...(assets&&{assets})})
  if(Object.values(next.assets??{}).reduce((sum,pic)=>sum+pic.data.length,0)>35e6)throw Error('素材合计过大')
  const indices=result.flatMap((page,index)=>changed.has(page.id)?[index]:[])
  checkDeck(next,access.scope==='all'?undefined:indices)
  return {deck:next,followId}
}
