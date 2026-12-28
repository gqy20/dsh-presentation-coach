import {blank,checkedPage,continuation,maxPages,type Deck,type Picture} from './model'
import {preserveSections} from './sections'
import {canvasId,canvasOf} from './canvas'
import {layout} from './layout'
import {drawables,type Element} from './geometry'
import {blocks} from './course-blocks'

export type PageAction='copy'|'hide'|'show'|'delete'|'move'
export function batchPages(deck:Deck,ids:string[],action:PageAction,before?:string){
  const keys=new Set(ids)
  const chosen=deck.pages.filter(p=>keys.has(p.id))
  if(!chosen.length||chosen.length!==keys.size)throw Error('页面已变化，请重新选择')
  let pages=deck.pages.slice()
  let active=chosen[0].id
  if(action==='move'||action==='delete'){
    pages=pages.filter(p=>!keys.has(p.id))
    if(action==='move'){
      const at=before===undefined?pages.length:pages.findIndex(p=>p.id===before)
      if(at<0)throw Error('请移动到未选中的页面前')
      pages.splice(at,0,...chosen)
    }else active=pages[Math.min(deck.pages.indexOf(chosen[0]),pages.length-1)]?.id
  }else if(action==='copy'){
    if(pages.length+chosen.length>maxPages)throw Error('复制后超过 100 页上限')
    const copies=chosen.map(p=>continuation(p,true))
    pages.splice(pages.indexOf(chosen[chosen.length-1])+1,0,...copies)
    active=copies[0].id
  }else pages=pages.map(p=>keys.has(p.id)?{...p,hidden:action==='hide'}:p)
  if(!pages.some(p=>!p.hidden))throw Error('须至少保留一张未隐藏的页面')
  return {pages:action==='move'||action==='delete'?preserveSections(deck,pages,false,keys):pages,active}
}

const textFields=['title','body','notes','source','figureLabel'] as const
export const fields={title:'标题',body:'正文',canvas:'画布',diagram:'图解',table:'表格',chart:'图表',notes:'讲稿',source:'来源',figureLabel:'图号'}
export type Field=keyof typeof fields
type Entry={field:Field;line:string;elementId?:string;readOnly?:boolean}
export type Hit=Entry&{id:string;at:number;end:number;number:number;order:number}
type Rendered={text:Extract<Element,{kind:'text'}>[];data:Entry[]}
const cache=new WeakMap<Deck,Map<number,Rendered>>()
function rendered(deck:Deck,index:number){
  const pages=cache.get(deck)??new Map<number,Rendered>()
  const cached=pages.get(index)
  if(cached)return cached
  const page=deck.pages[index],result:Rendered={text:[],data:[]}
  const {text,data}=result
  let items:Element[]=[]
  // A page still being edited may not lay out yet. Its source remains searchable.
  try{items=layout(deck,index).items}catch{}
  for(const item of items){
    if(item.kind==='text'&&item.origin)text.push(item)
    if(item.kind==='table')for(const row of item.cells)for(const cell of row)
      data.push({field:'table',line:cell.lines.join(''),elementId:item.id,readOnly:true})
    if(item.kind==='chart')for(const label of drawables([item]))if(label.kind==='text')
      data.push({field:'chart',line:label.value,elementId:item.id,readOnly:true})
  }
  // Keep malformed or incomplete tables searchable without editing the source columns.
  if(!data.length&&page.layout==='course')for(const row of blocks(page.body).table)
    for(const line of row)data.push({line,field:page.course?.kind==='chart'?'chart':'table',readOnly:true})
  pages.set(index,result);cache.set(deck,pages)
  return result
}
const protectedText=/^`{3}[^\n]*\n[\s\S]*?^`{3}[^\n]*|<!--[\s\S]*?-->|^\s*@\w+.*$|^\s*(?:#{1,6}|[-+*>]|\d+[.)])\s+|^\s*\|?[\s:|-]*---[\s:|-]*\|?\s*$|^\s*\d+\.\d+\s+|!\[[^\]\n]*\]\([^)\n]*\)|\]\([^)\n]*\)|(?:https?:\/\/|assets\/)[^\s）]+|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|[*_|`]/gim
export function search(deck:Deck,query:string,field:Field|'all',matchCase=false,only?:string){
  const hits:Hit[]=[]
  if(!query.trim())return hits
  const pattern=new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),matchCase?'gu':'giu')
  deck.pages.forEach((p,i)=>{
    if(only&&p.id!==only)return
    const {text,data}=p.canvas?.mode==='free'||['canvas','diagram','notes','figureLabel'].includes(field)?{text:[],data:[]}:rendered(deck,i)
    let order=0
    function scan(entry:Entry,markdown=false,title=false){
      order++
      if(field!=='all'&&field!==entry.field&&!(title&&field==='title'))return
      const value=entry.line
      const spans=markdown?[...value.matchAll(protectedText)]:[]
      if(entry.field==='body'&&data.length){
        spans.push(...value.matchAll(/^[ \t]*\|.*\|[ \t]*$/gm))
        spans.sort((a,b)=>a.index-b.index)
      }
      let k=0
      for(const m of value.matchAll(pattern)){
        const end=m.index+m[0].length
        while(spans[k]&&spans[k].index+spans[k][0].length<=m.index)k++
        if(spans[k]&&spans[k].index<end)continue
        const elementId=entry.elementId??text.find(node=>node.origin?.field===entry.field&&node.origin.offset<=m.index&&node.origin.offset+node.value.length>m.index)?.id
        hits.push({...entry,elementId,id:p.id,at:m.index,end,number:i+1,order})
        if(hits.length>10000)throw Error('匹配超过一万处，请缩小范围')
      }
    }
    if(p.canvas?.mode!=='free'){
      scan({field:'title',line:p.title},true)
      scan({field:'body',line:p.body},true)
      for(const entry of data)scan(entry)
    }
    if(p.canvas)for(const item of p.canvas.items)if(item.kind==='text'){
      const diagram=!!p.canvas.diagram
      scan({field:diagram?'diagram':'canvas',line:item.text,elementId:canvasId(item),readOnly:diagram||item.locked},false,
        item.role==='title'||item.id==='title'||item.text===p.title)
    }
    for(const key of ['notes','source','figureLabel'] as const)scan({field:key,line:p[key]??''},true)
  })
  return hits
}

export function replaceText(deck:Deck,hits:Hit[],replacement:string){
  if(/[\r\n\x00-\x08\x0b\x0c\x0e-\x1f]/.test(replacement))throw Error('替换文字请使用单行文本')
  const grouped=new Map<string,Map<string,Hit[]>>()
  for(const hit of hits){
    if(hit.readOnly||['table','chart','diagram'].includes(hit.field))throw Error('匹配内容只读')
    const page=grouped.get(hit.id)??new Map<string,Hit[]>()
    const key=hit.field==='canvas'?hit.elementId!:hit.field
    if(!page.has(key))page.set(key,[])
    page.get(key)!.push(hit)
    grouped.set(hit.id,page)
  }
  function update(value:string,matches:Hit[]){
    let at=0,text=''
    for(const m of matches){
      if(value!==m.line||m.at<at)throw Error('文字已变化，请重新查找')
      text+=value.slice(at,m.at)+replacement
      at=m.end
      if(text.length>16000)throw Error('替换后文字过长')
    }
    return text+value.slice(at)
  }
  const pages=deck.pages.map(p=>{
    const changes=grouped.get(p.id)
    if(!changes)return p
    const next={...p}
    for(const field of textFields){
      const matches=changes.get(field)
      if(matches)next[field]=update(p[field]??'',matches)
      changes.delete(field)
    }
    if(changes.size&&p.canvas){
      const items=p.canvas.items.map(item=>{
        const key=canvasId(item),matches=changes.get(key)
        if(!matches||item.kind!=='text')return item
        if(p.canvas?.diagram||item.locked)throw Error('匹配内容只读')
        changes.delete(key)
        const text=update(item.text,matches)
        if(!text.trim())throw Error('画布文字不能为空')
        return {...item,text}
      })
      next.canvas=canvasOf({...p.canvas,items})
    }
    if(!changes.size)grouped.delete(p.id)
    if(next.source.length>500)throw Error('来源超过 500 字')
    checkedPage(next,next)
    return next
  })
  if(grouped.size)throw Error('页面或元素已变化，请重新查找')
  return pages
}

export function insertImages(deck:Deck,index:number,pictures:Picture[],names:string[]){
  const page=deck.pages[index]
  const useCurrent=!page.picture&&!page.imageRef&&!page.course&&!page.clip&&
    (page.layout==='figure'||page.layout==='points'&&!page.body.trim()&&!page.animations?.length&&!page.vectors?.length)
  if(!pictures.length||deck.pages.length+pictures.length-Number(useCurrent)>maxPages)throw Error('图片数量超过可用页数')
  const added=pictures.map((picture,i)=>{
    const title=(names[i]??'').replace(/\.[^.]*$/,'').trim().slice(0,160)||'图片'
    const base=useCurrent&&!i?page:blank(title,'figure')
    return {...base,title:base.title||title,layout:'figure' as const,picture}
  })
  const pages=deck.pages.slice()
  pages.splice(index+Number(!useCurrent),Number(useCurrent),...added)
  return {pages,active:added[0].id}
}

export function shortcut(e:Pick<KeyboardEvent,'key'|'ctrlKey'|'metaKey'|'altKey'|'shiftKey'|'isComposing'|'defaultPrevented'>,typing:boolean){
  if(e.defaultPrevented||e.isComposing||e.altKey)return
  if(!e.ctrlKey&&!e.metaKey)return !typing&&e.key==='F5'?'play':!typing&&e.key==='?'?'help':undefined
  const key=e.key.toLowerCase()
  if(key==='s'&&!e.shiftKey)return 'save'
  if(key==='f')return e.shiftKey?'replace':'search'
  if(key==='h'&&!e.metaKey&&!e.shiftKey)return 'replace'
  if(typing)return
  if(key==='z')return e.shiftKey?'redo':'undo'
  if(e.shiftKey)return
  if(key==='y')return 'redo'
  if(key==='d')return 'copy'
  if((key==='m'&&!e.metaKey)||key==='enter')return 'add'
}
