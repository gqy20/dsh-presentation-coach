import {creationReview} from './brief'
import {systemFor} from './systems'
import {storyMotion} from './story-motion'
import {prune} from './project-files'
import {updateSection,preserveSections} from './sections'
import {validateStyle,applyStyle,type Restyle,type Transform} from './style-batch'
import {standardize,type Category} from './consistency'
import {applyElements,type ElementPatch} from './elements'
import {canvasOf,canvasRefs,imageRefs,type CanvasInput} from './canvas'
import {vector} from './vectors'
import {clipType} from './clips'
import {styleKeys,blank, checkedPage, footers, parseSource, heading, maxPages, normalizePage, parseBackup,
  themes, type Deck, type Page} from './model'
import {classify, courseKinds, courseMetadata, paperKinds, type Course, type Reference} from './course'
import {layout} from './layout'
import {reconcile} from './reconcile'
import {CoachError,pageIssue,validation,type Detail} from '../issues'

export type Scope='page'|'selected'|'all'
export type Access={scope:Scope;numbers:number[]}
export type Snapshot={pageId?:string;visualRevision?:string;canvas?:Page['canvas'];clip?:string;number:number;section:string;sectionName?:string;title:string;layout:Page['layout'];body:string;notes:string;seconds:number;source:string;hasPicture:boolean;course?:Course}
type Fields=Partial<Pick<Page,typeof styleKeys[number]|'paragraphGap'|'layout'|'title'|'body'|'notes'|'seconds'>>
type NewPage=Fields&{canvas?:Page['canvas'];svg?:string;clip?:string;source?:string;section?:string;sectionName?:string;picture?:Page['picture'];course?:Page['course'];image?:string}
type Settings={template?:string;design?:Deck['design'];theme?:Deck['theme'];footer?:Deck['footer'];name?:string}
export const categories=['title','margin','rule','summary','typography'] as const satisfies readonly Category[]
export type Batch=Settings&{
  restyle?:Restyle
  transform?:Transform
  renumber?:true
  standardize?:{pages?:number[];categories?:Category[]}
  directory?:string
  updates?:(Fields&{section?:string|null;sectionName?:string|null;canvas?:CanvasInput|null;elements?:ElementPatch[];source?:string;clip?:string|null;number:number;imageFrom?:number;variant?:Course['kind'];images?:Reference[]})[]
  insert?:(CreationPage&{after:number})[]
  delete?:number[]
  order?:number[]
}
type CreationPage=Omit<NewPage,'layout'|'canvas'>&{canvas?:CanvasInput;layout?:Page['layout']|Course['kind'];variant?:Course['kind'];images?:Reference[]}
export type Creation=Settings&{pages?:CreationPage[];markdown?:string;script?:string;assets?:Deck['assets']}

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
  if(!value||typeof value!=='object'||Array.isArray(value))
    throw new CoachError('INVALID_FIELDS','改稿含未知字段或格式不正确',{allowed})
  const field=Object.keys(value).find(key=>!allowed.includes(key))
  if(field!==undefined)throw new CoachError('INVALID_FIELDS',`改稿含未知字段 ${field.slice(0,64)}`,{field:field.slice(0,64),allowed})
}
import {templateById,templateSettings,localPreset,usePreset} from './templates'
import {checkTable,designOf} from './design'
function settings(input:Settings){
  if(input.template!==undefined&&!(typeof input.template==='string'&&/^local-[a-f0-9-]{36}$/.test(input.template)))templateById(input.template)
  const {theme,footer,name}=input
  if(theme!==undefined&&(typeof theme!=='string'||!Object.hasOwn(themes,theme)))throw new CoachError('INVALID_THEME','未知主题',{field:'theme',allowed:Object.keys(themes)})
  if(footer!==undefined&&(typeof footer!=='string'||!Object.hasOwn(footers,footer)))throw new CoachError('INVALID_FOOTER','未知页脚',{field:'footer',allowed:Object.keys(footers)})
  if(name!==undefined&&(typeof name!=='string'||!name.trim()||name.length>120))throw new CoachError('INVALID_NAME','请检查项目名',{field:'name'})
  return {...(input.design!==undefined&&{design:designOf(input.design)}),...(name&&{name}),...(theme&&{theme}),...(footer&&{footer})}
}
const editable=[...styleKeys,'animations','paragraphGap','layout','title','body','notes','seconds']
const newFields=[...editable,'source','clip','section','sectionName','picture','course','canvas']
function newPage({image,svg,variant,images,canvas,layout:layoutName,...fieldsIn}:CreationPage,index:number,design?:Deck['design']){
  if(!variant&&!fieldsIn.course&&fieldsIn.chart&&(!layoutName||layoutName==='course'))variant='chart'
  const input:NewPage={...fieldsIn,...(layoutName!==undefined&&{layout:layoutName as Page['layout']})}
  if(canvas!==undefined)input.canvas=canvasOf(canvas,design?.visual?.palette,design)
  const shorthand=layoutName&&layoutName!=='cover'&&Object.hasOwn(courseKinds,layoutName)?layoutName as Course['kind']:undefined
  if(images!==undefined&&!variant&&!shorthand)throw Error('images 需要指定 variant')
  if(variant!==undefined||shorthand){
    const kind=variant===undefined?shorthand:variant
    if(typeof kind!=='string'||!Object.hasOwn(courseKinds,kind)||input.course||image!==undefined||svg!==undefined||input.picture||
      (layoutName!==undefined&&layoutName!=='course'&&layoutName!==kind))
      throw new CoachError('INVALID_LAYOUT','新页请用 course:{kind:"columns",images:[]}，不要混用其他版式或单图字段',{field:'course',help:'layout'})
    input.layout='course'
    input.course={kind,images:images??[]}
  }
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
  if(value.course)value.course=courseMetadata(value.course)
  return normalizePage(value)
}
export function createDeck(input:Creation){
  fields(input,['template','design','name','theme','footer','pages','markdown','script','assets'])
  if((input.markdown!==undefined)===(input.pages!==undefined))throw Error('请提供 pages 或 markdown 其中一项')
  let deck:Deck
  if(input.markdown!==undefined){
    if(typeof input.markdown!=='string'||typeof (input.script??'')!=='string')throw Error('Markdown 和讲稿应为文本')
    deck=parseSource(input.markdown,input.script,input.name)
  }else{
    if(!Array.isArray(input.pages)||!input.pages.length||input.pages.length>maxPages)throw new CoachError('INVALID_PAGE_COUNT','新项目须有 1 至 100 页',{field:'pages',allowed:[1,maxPages]})
    const issues:Detail[]=[],pages:Page[]=[]
    input.pages.forEach((data,index)=>{
      try{
        const page=newPage(data,index,input.design)
        checkedPage(page,page)
        pages.push(page)
      }catch(error){issues.push(pageIssue(error,index+1))}
    })
    validation(issues)
    deck={name:input.name??'新汇报',theme:'jade',pages}
  }
  const template=input.template??(!deck.design&&deck.pages.some(p=>p.course?.kind.startsWith('defense-'))?'defense':undefined)
  const preset=template===undefined?undefined:templateSettings(templateById(template),deck.design)
  const options=settings(input)
  if(preset)options.design={...preset.design,...options.design,...(options.design?.scale&&{scale:{...preset.design.scale,...options.design.scale}}),...(options.design?.defense&&{defense:{...preset.design.defense,...options.design.defense}})}
  const result=parseBackup(JSON.stringify({footer:'page',...deck,...preset,...options,assets:input.assets}))
  const system=systemFor(input.design?.visual)
  if(system&&input.pages){
    result.pages=result.pages.map((page,i)=>{
      if(Object.hasOwn(input.pages![i],'animations')||page.course?.kind!=='chart'&&!page.canvas?.diagram)return page
      const sheet=layout(result,i)
      return sheet.errors.length?page:storyMotion(page,sheet.items,system.seconds)
    })
  }
  return result
}
export function creationReceipt(deck:Deck,state:'saved'|'pending'){
  return JSON.stringify({state,name:deck.name,total:deck.pages.length,notes:deck.pages.filter(page=>page.notes.trim()).length,
    theme:deck.theme,layoutErrors:0,...(deck.design?.visual?.system&&{review:creationReview(deck),instruction:state==='saved'?'已保存，直接向用户汇报，结束本轮。不要再调用工具或查询项目。':'请等待用户确认，勿重复提交。'}),initialVersion:state==='saved',next:state==='saved'?'done':'wait_user'})
}
export function checkDeck(deck:Deck,indices?:number[]){
  const errors:Detail[]=[]
  for(const index of indices??deck.pages.map((_,index)=>index)){
    const sheet=layout(deck,index)
    for(const message of sheet.errors)errors.push({page:index+1,message,code:'LAYOUT_INVALID',...sheet.problems.get(message)})
  }
  validation(errors)
}
export function allowed(number:number,access:Access){
  if(!Number.isInteger(number)||!access.numbers.includes(number))throw new CoachError('SCOPE_DENIED','页码不在本轮授权范围内',{next:'new_turn',help:'structure'})
}
export function expandBatch(input:Batch & {range?:string;style?:Fields;retry?:boolean},access:Access,total:number,previous?:Batch):Batch{
  if(input?.retry===true){
    fields(input,['retry','updates'])
    if(!previous?.updates||!Array.isArray(input.updates)||!input.updates.length)throw new CoachError('RETRY_UNAVAILABLE','没有可修正的原批次，请重新提交',{field:'retry'})
    const replacements=new Map(input.updates.map(update=>[update.number,update]))
    if(replacements.size!==input.updates.length||input.updates.some(update=>!previous.updates!.some(row=>row.number===update.number)))throw Error('只能替换原批次已有的更新页')
    return {...previous,updates:previous.updates.map(row=>replacements.get(row.number)??row)}
  }
  if(input?.range===undefined&&input?.style===undefined)return input
  fields(input,['range','style'])
  fields(input.style,['latinFont','latinScale','codeFont','bulletShape','bulletSize','bulletGap','table','chart','animations','font','textSize','textColor','paragraphGap','effect'])
  if(typeof input.range!=='string'||input.range.length>500)throw Error('样式范围请用 all 或 2-5,7')
  if(input.range==='all'&&access.scope!=='all')throw new CoachError('SCOPE_DENIED','全稿样式需要「整份项目」授权',{next:'new_turn'})
  const numbers=input.range==='all'?access.numbers:pageRange(input.range,total)
  return {updates:numbers.map(number=>{allowed(number,access);return {...input.style,number}})}
}
export function validateBatch(input:Batch,access:Access,total:number){
  if(input?.restyle!==undefined||input?.transform!==undefined){
    fields(input,[input.restyle!==undefined?'restyle':'transform'])
    return validateStyle(input,access,total)
  }
  if(input?.standardize!==undefined){
    fields(input,['standardize'])
    fields(input.standardize,['pages','categories'])
    const {pages=access.numbers,categories:list}=input.standardize
    if(!Array.isArray(pages)||!pages.length||pages.length>total||new Set(pages).size!==pages.length)
      throw new CoachError('INVALID_PAGES','standardize.pages 须为非空且不重复的页码数组',{field:'standardize.pages'})
    for(const number of pages)allowed(number,access)
    if(list!==undefined&&(!Array.isArray(list)||!list.length||new Set(list).size!==list.length||list.some(k=>!categories.includes(k))))
      throw new CoachError('INVALID_CATEGORY','standardize.categories 请使用不重复的排版类别',{field:'standardize.categories',allowed:categories})
    return
  }
  fields(input,['template','design','name','theme','footer','directory','updates','delete','insert','order','renumber'])
  if(input.renumber!==undefined&&input.renumber!==true)throw Error('renumber 仅支持 true')
  const global=Object.keys(settings(input)).length>0||input.template!==undefined||input.renumber
  if(access.scope!=='all'&&(global||input.order!==undefined||input.insert!==undefined||input.delete!==undefined))
    throw new CoachError('SCOPE_DENIED','增删、重排和全稿设置需要「整份项目」授权',{next:'new_turn'})
  for(const list of [input.updates,input.insert,input.delete,input.order]){
    if(list!==undefined&&(!Array.isArray(list)||list.length>maxPages))throw Error('批量参数应为最多 100 项的数组')
  }
  const seen=new Set<number>()
  const issues:Detail[]=[]
  for(const update of input.updates??[]){
    if(update&&'course' in update){
      if(update.variant!==undefined||update.images!==undefined)throw Error('请勿混用 course 与 variant、images')
      const course=courseMetadata(update.course as Course)
      update.variant=course.kind
      if((update.course as Course).images!==undefined)update.images=course.images
      delete update.course
    }
    fields(update,[...editable,'section','sectionName','elements','source','clip','number','imageFrom','variant','images','canvas'])
    if(access.scope!=='all'&&(update.section!==undefined||update.sectionName!==undefined))throw new CoachError('SCOPE_DENIED','分节需要整份项目授权',{next:'new_turn'})
    allowed(update.number,access)
    if(update.imageFrom!==undefined)allowed(update.imageFrom,access)
    if(seen.has(update.number)||Object.keys(update).length<2)throw new CoachError('INVALID_UPDATE','页码重复或没有修改内容',{page:update.number,field:'updates'})
    seen.add(update.number)
    try{
      if(update.canvas!=null)canvasOf(update.canvas)
      if(update.source!==undefined&&(typeof update.source!=='string'||update.source.length>500||/[\r\n]/.test(update.source)))throw new CoachError('INVALID_SOURCE','来源须为 500 字以内的单行文字',{field:'source'})
      if(update.seconds!==undefined&&(!Number.isInteger(update.seconds)||update.seconds<1||update.seconds>3600))throw new CoachError('INVALID_DURATION','预计时长应为 1 至 3600 秒',{field:'seconds',allowed:[1,3600]})
      const base=blank()
      const {section,sectionName,...patch}=update
      if(section!==undefined||sectionName!==undefined)updateSection(base,{section,sectionName})
      checkedPage({...base,...patch},base)
      if(update.clip!=null)clipType(update.clip)
      if(update.images!==undefined)courseMetadata({kind:update.variant??'figure-top',images:update.images})
    }catch(error){issues.push(pageIssue(error,update.number,update.images?'images':update.clip?'clip':undefined))}
  }
  const removed=new Set<number>()
  for(const number of input.delete??[]){
    allowed(number,access)
    if(seen.has(number)||removed.has(number))throw Error('不能重复删除或同时修改和删除同一页')
    removed.add(number)
  }
  if(input.order){
    if(input.order.length!==total-removed.size||new Set(input.order).size!==input.order.length||
      input.order.some(number=>!access.numbers.includes(number)||removed.has(number)))throw new CoachError('INVALID_ORDER','重排须列出所有保留的原页码各一次',{field:'order'})
  }
  for(const addition of input.insert??[]){
    fields(addition,['after','variant','images','svg',...newFields])
    if(addition.after!==0)allowed(addition.after,access)
    if(removed.has(addition.after))throw Error('插入位置不能是已删页')
  }
  const count=total-removed.size+(input.insert?.length??0)
  if(count<1||count>maxPages)throw Error('整份项目须有 1 至 100 页')
  if(!global&&!seen.size&&!removed.size&&!input.insert?.length&&!input.order)throw Error('未提供任何修改')
  validation(issues)
}

export function batchRefs(input:Batch){
  const refs=new Set<string>()
  const brand=input.design?.brand
  for(const ref of [brand?.logo,brand?.background])if(ref)refs.add(ref)
  for(const update of input.updates??[])for(const image of update.images??[])refs.add(image.ref)
  for(const update of input.updates??[])for(const ref of canvasRefs(update.canvas))refs.add(ref)
  for(const update of input.updates??[])if(update.clip)refs.add(update.clip)
  for(const added of input.insert??[]){
    for(const ref of canvasRefs(added.canvas))refs.add(ref)
    if(added.clip)refs.add(added.clip)
    if(added.image)refs.add(added.image)
    if(added.images)for(const image of courseMetadata({kind:added.variant??'figure-top',images:added.images}).images)refs.add(image.ref)
    if(added.course)for(const image of courseMetadata(added.course).images)refs.add(image.ref)
  }
  return refs
}
export function applyBatch(deck:Deck,input:Batch,access:Access,imported?:Deck['assets']){
  validateBatch(input,access,deck.pages.length)
  if(input.restyle||input.transform){
    const result=applyStyle(deck,input,access)
    checkDeck(result.deck,result.changed.map(n=>n-1))
    return {deck:result.deck,followId:undefined,standardized:result.changed}
  }
  if(input.standardize){
    const result=standardize(deck,{...input.standardize,pages:input.standardize.pages??access.numbers})
    checkDeck(result.deck,result.changed.map(n=>n-1))
    return {deck:result.deck,followId:undefined,standardized:result.changed}
  }
  const pages=deck.pages.slice()
  const changed=new Set<string>()
  let followId:string|undefined
  const refs=new Set(access.numbers.flatMap(number=>deck.pages[number-1].course?.images.map(item=>item.ref)??[]))
  for(const number of access.numbers){
    const page=deck.pages[number-1]
    for(const ref of imageRefs(page.canvas))refs.add(ref)
    for(const vector of page.vectors??[])refs.add(vector.ref)
  }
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
  const pageErrors:Detail[]=[]
  for(const {number,imageFrom,variant,images,clip,canvas,elements,section,sectionName,...patch} of input.updates??[]){
    try{
      const original=deck.pages[number-1]
      const sectionEdit=section!==undefined||sectionName!==undefined
      if(!sectionEdit&&elements!==undefined&&canvas===undefined&&variant===undefined&&images===undefined&&clip===undefined&&imageFrom===undefined&&!Object.keys(patch).length){
        // Keep stale IDs until the explicit reset patch can resolve them.
        changed.add(original.id);followId=original.id
        continue
      }
      const value={...original,...patch}
      if(patch.table){
        checkTable(patch.table)
        value.table={...original.table,...patch.table}
      }
      if(variant&&!patch.layout&&Object.hasOwn(courseKinds,variant))value.layout='course'
      if(images!==undefined){
        if(images.some(item=>!refs.has(item.ref)))throw new CoachError('ASSET_DENIED','仅可引用授权页的图片',{field:'images'})
        if(value.layout!=='course')throw new CoachError('LAYOUT_IMAGE_UNSUPPORTED','请使用课程版式放置图片',{field:'layout'})
        if(!Object.hasOwn(paperKinds,variant??original.course?.kind??''))throw Error(`第 ${number} 页请使用科研版式调整图片，单图用 variant:figure-top，多图用 figure-grid`)
      }
      if(original.layout==='course'&&value.layout!=='course')throw Error('请保留课程页结构')
      const page=checkedPage(value,original)
      if(canvas!==undefined){
        if(canvas===null)delete page.canvas
        else {
          page.canvas=canvasOf(canvas,(input.design?.visual??deck.design?.visual)?.palette,{...deck.design,...input.design})
          if(imageRefs(page.canvas).some(ref=>!refs.has(ref)))throw new CoachError('ASSET_DENIED','画布仅可引用授权页或本次导入的图片',{field:'canvas'})
        }
        // A replacement canvas carries its own paint order and geometry.
        delete page.layerOrder
        if(page.adjustments)page.adjustments=Object.fromEntries(Object.entries(page.adjustments).filter(([id])=>!/^(text|image|rect)-canvas-/.test(id)))
      }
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
      if(!sectionEdit&&elements===undefined&&canvas===undefined&&page.source===original.source&&page.clip===original.clip&&page.paragraphGap===original.paragraphGap&&styleKeys.every(k=>page[k]===original[k])&&page.layout===original.layout&&page.title===original.title&&page.body===original.body&&
        page.notes===original.notes&&page.seconds===original.seconds&&page.picture===original.picture&&
        JSON.stringify(page.course)===JSON.stringify(original.course))continue
      pages[number-1]=sectionEdit?updateSection(page,{section,sectionName}):page
      changed.add(page.id)
      followId=page.id
    }catch(error){pageErrors.push(pageIssue(error,number))}
  }
  validation(pageErrors)
  const order=input.order??pages.map((_,index)=>index+1).filter(number=>!input.delete?.includes(number))
  const additions=new Map<number,Page[]>()
  for(const {after,...data} of input.insert??[]){
    if(canvasRefs(data.canvas).some(ref=>!refs.has(ref)))throw new CoachError('ASSET_DENIED','画布仅可引用授权页或本次导入的图片',{field:'canvas'})
    const page=createDeck({pages:[data]}).pages[0]
    if(data.canvas&&page.canvas?.diagram)page.canvas=canvasOf(data.canvas,(input.design?.visual??deck.design?.visual)?.palette,{...deck.design,...input.design})
    additions.set(after,[...(additions.get(after)??[]),page])
    changed.add(page.id)
    followId=page.id
  }
  const result:Page[]=[]
  for(const number of [0,...order]){
    if(number)result.push(pages[number-1])
    result.push(...(additions.get(number)??[]))
  }
  const updated={...deck,pages:input.insert?.length||input.delete?.length||input.order||input.renumber?preserveSections(deck,result,input.renumber):result,...(assets&&{assets})}
  const preset=input.template===undefined?updated:usePreset(updated,input.template.startsWith('local-')?localPreset(input.template):templateById(input.template))
  const options=settings(input)
  const base=preset.design
  if(options.design)options.design={...base,...options.design,...(options.design.scale&&{scale:{...base?.scale,...options.design.scale}}),...(options.design.defense&&{defense:{...base?.defense,...options.design.defense}}),...(options.design.table&&{table:{...base?.table,...options.design.table}})}
  if(options.design?.brand){
    const brand={...base?.brand,...options.design.brand}
    for(const ref of [brand.logo,brand.background])if(ref&&!preset.assets?.[ref])throw Error('缺少品牌图片，请提供工作区目录或项目素材')
    options.design.brand=brand
  }
  let next=reconcile(deck,{...preset,...options},access.scope==='all'?undefined:changed)
  // Resolve role/ordinal and IDs against the candidate after layout, project
  // settings and page order have been applied. Never persist a partial edit.
  for(const {number,elements} of input.updates??[]){
    if(elements===undefined)continue
    try{
      const index=next.pages.findIndex(page=>page.id===deck.pages[number-1].id)
      const page=next.pages[index],sheet=layout(next,index)
      const adjustments=Object.fromEntries(Object.entries(page.adjustments??{}).map(([id,value])=>[sheet.adjustments.aliases.get(id)??id,value]))
      const modified=applyElements({...page,adjustments},sheet.items,elements,next.assets!)
      next.pages[index]=checkedPage(modified,modified)
    }catch(error){pageErrors.push(pageIssue(error,number))}
  }
  validation(pageErrors)
  next=prune(next)
  if(Object.values(next.assets??{}).reduce((sum,pic)=>sum+pic.data.length,0)>35e6)throw Error('素材合计过大')
  const indices=result.flatMap((page,index)=>changed.has(page.id)?[index]:[])
  checkDeck(next,access.scope==='all'?undefined:indices)
  return {deck:next,followId}
}
