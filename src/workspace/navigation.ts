import type {SlideDocument} from './slides'

export function pageOrder(doc:SlideDocument|undefined){
  const slides=doc&&('model' in doc?doc.model.slides:'draft' in doc?doc.draft.pages:undefined)
  const pages=Array.from({length:doc?.numPages??0},(_,i)=>i+1)
  const main=slides?pages.filter(n=>!slides[n-1]?.hidden):pages
  const backup=slides?pages.filter(n=>slides[n-1]?.hidden):[]
  return {main,backup,hidden:pages.length-main.length,first:main[0],last:main.at(-1),
    next:(n:number)=>main.find(i=>i>n),previous:(n:number)=>main.filter(i=>i<n).at(-1)}
}

export function compatibility(doc:SlideDocument){
  if(!('model' in doc))return ''
  const slides=doc.model.slides
  const affected=slides.filter(s=>s.partialMotion||s.shapes.some(v=>v.kind==='text'&&v.unavailable)).map(s=>s.number)
  const animated=slides.filter(s=>s.animations?.length).length
  return ['内置预览',animated&&animated+' 页含动画',affected.length&&'第 '+affected.slice(0,8).join('、')+(affected.length>8?' 等':'')+' 页有简化内容','排版可能与原稿不同'].filter(Boolean).join(' · ')
}
