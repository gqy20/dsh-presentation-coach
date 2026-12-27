import {scaleOf} from './type-scale'
import definitions from '../../definitions.json'
import {prune} from './project-files'
import {paperKinds} from './course'
import {designOf,brandRoles,type Brand,type Design} from './design'
import {checkedPicture,type Picture,footerOf,footers,paragraphGaps,pageFonts,themes,type Deck} from './model'

export type Template={
  brandAssets?:Record<string,Picture>
  id:string;name:string;theme:Deck['theme'];footer:NonNullable<Deck['footer']>;design:Design
  title:string;example:string;variant?:string;rules:string;defaultFont?:string;defaultGap?:number
}
export const templates:Template[]=Object.entries(definitions.templates).map(([id,t])=>({id,...t} as Template))
export function templateById(id:string){
  const t=templates.find(t=>t.id===id)
  if(!t)throw Error('未知内置模板，可选 '+templates.map(t=>t.id).join(', '))
  return t
}
export function templateSettings(t:Template,previous?:Design){
  const design=designOf({...t.design,template:t.id,designRules:t.rules,...(previous?.references&&{references:previous.references}),
    ...(previous?.visual&&{visual:previous.visual})})
  if(design.defense)design.scale=scaleOf(design.scale)
  if(previous?.defense&&design.defense)design.defense={...previous.defense,...design.defense}
  return {theme:t.theme,footer:t.footer,defaultFont:t.defaultFont,defaultGap:t.defaultGap,design}
}
export function personalTemplate(deck:Deck,name:string):Template{
  if(!name.trim()||name.trim().length>36)throw Error('请填写 1–36 字的模板名')
  const {references,template,designRules,visual,...design}=deck.design??{}
  if(visual){
    // Personal presets carry reusable tastes, never audience or project-specific guidance.
    const {audience,roles,references:caseIds,...reusable}=visual
    if(Object.keys(reusable).length)Object.assign(design,{visual:reusable})
  }
  if(design.defense){
    design.scale=scaleOf(design.scale)
    const {color,prefix}=design.defense
    design.defense={...(color&&{color}),...(prefix&&{prefix})}
  }
  const sample=templates.find(t=>t.id===template)??templateById(design.defense?'defense':isCourse(deck)?'course':deck.theme==='academic'?'literature':'general')
  const brand=courseBrand(deck)
  if(Object.keys(brand).length)design.brand=brand
  const brandAssets=brandPictures(brand,deck.assets)
  return {...sample,id:'local-'+crypto.randomUUID(),name:name.trim(),theme:deck.theme,footer:footerOf(deck),
    ...(Object.keys(brandAssets).length&&{brandAssets}),design:designOf(design),rules:designRules??sample.rules,defaultFont:deck.defaultFont,defaultGap:deck.defaultGap}
}
const key='coach.presentation.templates.v1'
export function readPersonal():Template[]{
  return parsePersonal(JSON.parse(localStorage.getItem(key)??'[]'))
}
export function parsePersonal(data:unknown):Template[]{
  if(!Array.isArray(data)||data.length>50)throw Error('个人模板列表无效')
  return data.map((t:Template)=>{
    if(!t||!/^local-[a-f0-9-]{36}$/.test(t.id)||typeof t.name!=='string'||typeof t.example!=='string'||typeof t.title!=='string'||
      !Object.hasOwn(themes,t.theme)||!Object.hasOwn(footers,t.footer)||typeof t.rules!=='string'||
      t.defaultFont!==undefined&&!pageFonts.includes(t.defaultFont)||t.defaultGap!==undefined&&!paragraphGaps.includes(t.defaultGap))throw Error('个人模板无效')
    templateSettings(t)
    return {...t,brandAssets:brandPictures(t.design.brand??{},t.brandAssets)}
  })
}
export function storePersonal(list:Template[]){
  if(list.length>50)throw Error('最多保留 50 个个人模板')
  localStorage.setItem(key,JSON.stringify(list))
}

export function isCourse(deck:Deck){
  return deck.design?.template==='course'||deck.pages.some(p=>p.course&&!Object.hasOwn(paperKinds,p.course.kind))
}
export function courseBrand(deck:Deck):Brand{
  if(deck.design?.brand)return deck.design.brand
  const brand:Brand={}
  const pages=deck.pages.filter(p=>p.course&&p.course.kind!=='poster'&&!Object.hasOwn(paperKinds,p.course.kind))
  for(const role of brandRoles){
    const counts=new Map<string,number>()
    for(const p of pages)for(const image of p.course!.images)if(image.role===role&&deck.assets?.[image.ref])
      counts.set(image.ref,(counts.get(image.ref)??0)+1)
    const ref=[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]
    if(ref&&/^assets\/[a-zA-Z0-9_-]{1,128}\.(png|jpg|jpeg|svg)$/i.test(ref))brand[role]=ref
  }
  const org=pages.find(p=>p.course?.kind==='cover')?.body.split('\n').slice(2).map(s=>s.trim()).find(s=>/^[\p{L}0-9 ·（）()-]{1,75}(协会|公司|中心|学会|研究所|大学|研究院|学院|实验室)$/u.test(s))
  if(org)brand.organization=org
  return brand
}
function brandPictures(brand:Brand,assets?:Deck['assets']){
  const pictures:Record<string,Picture>={}
  for(const role of brandRoles){
    const ref=brand[role]
    if(!ref)continue
    const pic=assets?.[ref]
    if(!pic)throw Error('缺少课程品牌素材')
    pictures[ref]=checkedPicture(pic)
  }
  return pictures
}
export function changeBrand(deck:Deck,brand:Brand,assets?:Deck['assets']):Deck{
  const previous=courseBrand(deck)
  const merged={...deck.assets}
  for(const [ref,pic] of Object.entries(brandPictures(brand,{...merged,...assets}))){
    if(merged[ref]&&merged[ref].data!==pic.data)throw Error('品牌素材路径与项目冲突，请重新上传')
    merged[ref]=pic
  }
  const pages=deck.pages.map(p=>{
    if(!p.course||p.course.kind==='poster'||Object.hasOwn(paperKinds,p.course.kind))return p
    const images=p.course.images.filter(i=>i.role!=='logo'&&i.role!=='background')
    const body=p.course.kind==='cover'&&previous.organization?p.body.split('\n').filter((s,i)=>i<2||s.trim()!==previous.organization).join('\n'):p.body
    return {...p,body,course:{...p.course,images}}
  })
  return prune({...deck,design:designOf({...deck.design,brand}),pages,assets:merged})
}
export function usePreset(deck:Deck,t:Template):Deck{
  const next=t.design.brand?changeBrand(deck,t.design.brand,t.brandAssets):deck
  const settings=templateSettings(t,deck.design)
  if(next.design?.brand)settings.design.brand=next.design.brand
  return {...next,...settings}
}
export function localPreset(id:string){
  const t=readPersonal().find(t=>t.id===id)
  if(!t)throw Error('找不到该本机模板，请用 templates 重新查询')
  return t
}
