import {blank,checkedPage,continuation,maxPages,type Deck,type Picture} from './model'
import {preserveSections} from './sections'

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

export const fields={title:'标题',body:'正文',notes:'讲稿',source:'来源',figureLabel:'图号'}
export type Field=keyof typeof fields
export type Hit={id:string;field:Field;at:number;end:number;number:number}
const protectedText=/^`{3}[^\n]*\n[\s\S]*?^`{3}[^\n]*|<!--[\s\S]*?-->|^\s*@\w+.*$|^\s*(?:#{1,6}|[-+*>]|\d+[.)])\s+|^\s*\|?[\s:|-]*---[\s:|-]*\|?\s*$|^\s*\d+\.\d+\s+|!\[[^\]\n]*\]\([^)\n]*\)|\]\([^)\n]*\)|(?:https?:\/\/|assets\/)[^\s）]+|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|[*_|`]/gim
export function search(deck:Deck,query:string,field:Field|'all',matchCase=false,only?:string){
  const hits:Hit[]=[]
  if(!query.trim())return hits
  const pattern=new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),matchCase?'gu':'giu')
  deck.pages.forEach((p,i)=>{
    if(only&&p.id!==only)return
    for(const key of Object.keys(fields) as Field[]){
      if(field!=='all'&&field!==key)continue
      const value=p[key]??''
      const spans=[...value.matchAll(protectedText)]
      let k=0
      for(const m of value.matchAll(pattern)){
        const end=m.index+m[0].length
        while(spans[k]&&spans[k].index+spans[k][0].length<=m.index)k++
        if(spans[k]&&spans[k].index<end)continue
        hits.push({id:p.id,field:key,at:m.index,end,number:i+1})
        if(hits.length>10000)throw Error('匹配超过一万处，请缩小范围')
      }
    }
  })
  return hits
}

export function replaceText(deck:Deck,hits:Hit[],replacement:string){
  if(/[\r\n\x00-\x08\x0b\x0c\x0e-\x1f]/.test(replacement))throw Error('替换文字请使用单行文本')
  const grouped=new Map<string,Hit[]>()
  for(const hit of hits){
    const key=hit.id+':'+hit.field
    if(!grouped.has(key))grouped.set(key,[])
    grouped.get(key)!.push(hit)
  }
  return deck.pages.map(p=>{
    const next={...p}
    let changed=false
    for(const field of Object.keys(fields) as Field[]){
      const matches=grouped.get(p.id+':'+field)
      if(!matches)continue
      const value=p[field]??''
      let at=0,text=''
      for(const m of matches){
        text+=value.slice(at,m.at)+replacement
        at=m.end
        if(text.length>16000)throw Error('替换后文字过长')
      }
      next[field]=text+value.slice(at)
      changed=true
    }
    if(!changed)return p
    if(next.source.length>500)throw Error('来源超过 500 字')
    checkedPage(next,next)
    return next
  })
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
