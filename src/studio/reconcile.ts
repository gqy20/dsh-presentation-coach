import {layout} from './layout'
import type {Deck,Page} from './model'
import {checkBox,bounds,type Adjustment} from './elements'
import type {Element} from './geometry'

type Stats={durationMs:number;removed:number;remapped:number;reflowed:number}
export const repairs=new WeakMap<Deck,Stats>()
const unique=(items:Element[])=>items.length===1?items[0]:undefined
const text=(item:Element)=>item.kind==='text'?item.value:undefined

// Prefer an unchanged paragraph. Only infer a rewrite when one old and one
// new text fragment remain in the same field and role.
function target(item:Element,old:Element[],next:Element[],changed:boolean){
  const same=next.find(node=>node.id===item.id)
  if(item.kind==='image'&&same?.asset===item.asset){
    const previous=old.filter(n=>n.kind==='image'),current=next.filter(n=>n.kind==='image')
    if(previous.length===current.length&&previous.every((n,i)=>current[i].asset===n.asset))return same
  }
  if(item.kind==='image'&&item.asset&&!item.id?.startsWith('vector-')){
    const group=(items:Element[])=>items.filter(node=>node.kind==='image'&&node.asset===item.asset)
    if(group(next).length)return group(old).length===1?unique(group(next)):undefined
    if(same?.kind==='image'&&same.asset&&old.some(node=>node.asset===same.asset))return
    if(old.filter(node=>node.kind==='image').length!==next.filter(node=>node.kind==='image').length)return
  }
  if(item.kind!=='text'||!changed)return same
  const peers=(items:Element[])=>items.filter(node=>node.kind==='text'&&node.role===item.role&&node.origin?.field===item.origin?.field)
  const before=peers(old),after=peers(next)
  const matches=after.filter(node=>text(node)===item.value)
  if(matches.length)return before.filter(node=>text(node)===item.value).length===1?unique(matches):undefined
  if(!item.origin&&!item.role)return
  const unmatched=(a:Element[],b:Element[])=>a.filter(node=>!b.some(other=>text(other)===text(node)))
  if(before.length===after.length&&unique(unmatched(before,after))===item){
    const replacement=unique(unmatched(after,before))
    if(replacement&&before.indexOf(item)===after.indexOf(replacement))return replacement
  }
}

export function reconcile(before:Deck,next:Deck,allowed?:Set<string>){
  const started=performance.now()
  const stats={durationMs:0,removed:0,remapped:0,reflowed:0}
  let changed=false
  const pages=next.pages.map((page,index)=>{
    if(!page.adjustments||!Object.keys(page.adjustments).length||(allowed&&!allowed.has(page.id)))return page
    const previous=before.pages.findIndex(p=>p.id===page.id)
    if(previous<0)return page
    const old=before.pages[previous]
    const reflow=old.layout!==page.layout||old.course?.kind!==page.course?.kind||before.theme!==next.theme
    if(old===page&&!reflow&&before.design===next.design&&before.footer===next.footer&&previous===index)return page
    const plain=(deck:Deck,i:number)=>layout({...deck,pages:deck.pages.map((p,j)=>i===j?{...p,adjustments:undefined}:p)},i)
    const a=plain(before,previous),b=plain(next,index)
    if(a.mathPending||b.mathPending||b.errors.length)return page
    const out:NonNullable<Page['adjustments']>={}
    const changedText=old.body!==page.body||old.title!==page.title||old.source!==page.source
    for(const [key,style] of Object.entries(page.adjustments)){
      const id=a.adjustments.aliases.get(key)??key
      const from=a.items.find(node=>node.id===id)
      const to=from&&target(from,a.items,b.items,changedText)
      if(!to?.id||out[to.id]){stats.removed++;continue}
      let position=true
      try{checkBox({...bounds(to),...style})}catch{position=false}
      const moved=from&&changedText&&from.kind==='text'&&(from.y!==to.y||from.x!==to.x)
      let value:Adjustment=style
      if((!position||reflow||moved)&&['x','y','w','h'].some(k=>Object.hasOwn(style,k))){
        const {x,y,w,h,...appearance}=style
        value=appearance
        stats.reflowed++
      }
      if(!Object.keys(value).length){stats.removed++;continue}
      if(to.id!==key)stats.remapped++
      out[to.id]=value
    }
    if(JSON.stringify(out)===JSON.stringify(page.adjustments))return page
    changed=true
    return {...page,adjustments:Object.keys(out).length?out:undefined}
  })
  if(!changed)return next
  const result={...next,pages}
  stats.durationMs=performance.now()-started
  repairs.set(result,stats)
  return result
}
