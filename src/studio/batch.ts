import {styleKeys,blank, checkedPage, footers, fromCourse, heading, maxPages, normalizePage, parseBackup,
  parseMarkdown, themes, type Deck, type Page} from './model'
import {classify, courseMetadata, type Course} from './course'
import {layout} from './layout'

export type Scope='page'|'selected'|'all'
export type Access={scope:Scope;numbers:number[]}
export type Snapshot={number:number;section:string;title:string;layout:Page['layout'];body:string;notes:string;seconds:number;source:string;hasPicture:boolean}
type Fields=Partial<Pick<Page,typeof styleKeys[number]|'paragraphGap'|'layout'|'title'|'body'|'notes'|'seconds'>>
type NewPage=Fields&{source?:string;section?:string;picture?:Page['picture'];course?:Page['course'];image?:string}
type Settings={theme?:Deck['theme'];footer?:Deck['footer'];name?:string}
export type Batch=Settings&{
  updates?:(Fields&{number:number;imageFrom?:number;variant?:Course['kind']})[]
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
const newFields=[...editable,'source','section','picture','course']
function newPage({image,...input}:NewPage,index:number){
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
    deck=/<!--\s*L\d+-P/.test(input.markdown)?fromCourse(input.markdown,input.script??''):parseMarkdown(input.markdown,input.name)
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
  fields(input,['name','theme','footer','updates','delete','insert','order'])
  const global=Object.keys(settings(input)).length>0
  if(access.scope!=='all'&&(global||input.order!==undefined||input.insert!==undefined||input.delete!==undefined))
    throw Error('增删、重排和全稿设置需要「整份项目」授权')
  for(const list of [input.updates,input.insert,input.delete,input.order]){
    if(list!==undefined&&(!Array.isArray(list)||list.length>maxPages))throw Error('批量参数应为最多 100 项的数组')
  }
  const seen=new Set<number>()
  for(const update of input.updates??[]){
    fields(update,[...editable,'number','imageFrom','variant'])
    allowed(update.number,access)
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
    fields(addition,['after',...newFields])
    if(addition.after!==0)allowed(addition.after,access)
    if(removed.has(addition.after))throw Error('插入位置不能是已删页')
  }
  const count=total-removed.size+(input.insert?.length??0)
  if(count<1||count>maxPages)throw Error('整份项目须有 1 至 100 页')
  if(!global&&!seen.size&&!removed.size&&!input.insert?.length&&!input.order)throw Error('未提供任何修改')
}

export function applyBatch(deck:Deck,input:Batch,access:Access){
  validateBatch(input,access,deck.pages.length)
  const pages=deck.pages.slice()
  const changed=new Set<string>()
  let followId:string|undefined
  for(const {number,imageFrom,variant,...patch} of input.updates??[]){
    const original=deck.pages[number-1]
    const value={...original,...patch}
    if(original.layout==='course'&&value.layout!=='course')throw Error('请保留课程页结构')
    const page=checkedPage(value,original)
    if(!Number.isInteger(value.seconds)||value.seconds<1||value.seconds>3600)throw Error('预计时长应为 1 至 3600 秒')
    page.seconds=value.seconds
    page.title=heading(page.title).title
    if(variant!==undefined&&page.layout!=='course')throw Error('课程版式需指定 layout 为 course')
    if(page.layout==='course')page.course=courseMetadata({
      ...page.course,kind:variant??page.course?.kind??classify(page.body.split('\n')),images:page.course?.images??[]
    })
    if(imageFrom!==undefined){
      const source=deck.pages[imageFrom-1]
      const ref=source.course?.images.find(item=>item.role==='figure')?.ref
      const picture=source.picture??(ref?deck.assets?.[ref]:undefined)
      if(!picture||page.layout!=='figure')throw Error('图文页需要可用的原稿配图')
      page.picture=picture
    }
    if(page.paragraphGap===original.paragraphGap&&styleKeys.every(k=>page[k]===original[k])&&page.layout===original.layout&&page.title===original.title&&page.body===original.body&&
      page.notes===original.notes&&page.seconds===original.seconds&&page.picture===original.picture&&
      page.course?.kind===original.course?.kind)continue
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
  const next={...deck,...settings(input),pages:result}
  const indices=result.flatMap((page,index)=>changed.has(page.id)?[index]:[])
  checkDeck(next,access.scope==='all'?undefined:indices)
  return {deck:next,followId}
}
