import {numbers,sectionPattern,type Deck,type Page} from './model'

export function checkedSectionName(name:unknown){
  if(typeof name!=='string'||!name.trim()||name.length>64||/[\x00-\x1f\x7f]/.test(name))throw Error('节名须为 1 至 64 个字符的单行文字')
  return name.trim()
}

export function updateSection(page:Page,change:{section?:string|null;sectionName?:string|null}){
  const next={...page}
  if(change.section!==undefined){
    if(change.section===null)delete next.section
    else{
      if(typeof change.section!=='string'||!sectionPattern.test(change.section))throw Error('节号格式应为 2.3')
      next.section=change.section
    }
    delete next.group
  }
  if(change.sectionName!==undefined){
    if(change.sectionName===null)delete next.sectionName
    else{
      next.sectionName=checkedSectionName(change.sectionName)
      next.chapter=true
      delete next.group
    }
  }
  return next
}

// An explicit number may also be the only chapter boundary in an older draft.
export function sectionRanges(deck:Deck,labels=numbers(deck)){
  const ranges:{id:string;start:number;end:number;name:string}[]=[]
  deck.pages.forEach((p,i)=>{
    if(!i||p.chapter||p.sectionName||p.course?.kind==='defense-section'||labels[i].split('.')[0]!==labels[i-1].split('.')[0]){
      ranges.push({id:p.id,start:i,end:i+1,name:p.sectionName||(p.course?.kind==='defense-section'?p.title:'')||`第 ${ranges.length+1} 节`})
    }else ranges[ranges.length-1].end=i+1
  })
  return ranges
}

// Transfer the boundary to the first surviving member. When a single page is
// dragged away, the section stays with its remaining pages. A whole group moves intact.
export function preserveSections(deck:Deck,result:Page[],renumber=false,moved?:ReadonlySet<string>){
  const positions=new Map(result.map((p,i)=>[p.id,i]))
  const oldIds=new Set(deck.pages.map(p=>p.id))
  const pages=result.slice()
  for(const range of sectionRanges(deck)){
    const first=deck.pages[range.start]
    const members=deck.pages.slice(range.start,range.end).filter(p=>positions.has(p.id))
    if(!members.length||first.course?.kind==='defense-section')continue
    const remaining=moved?members.filter(p=>!moved.has(p.id)):members
    const to=Math.min(...(remaining.length?remaining:members).map(p=>positions.get(p.id)!))
    const from=positions.get(first.id)
    const original=from===undefined?first:pages[from]
    if(from!==undefined&&from!==to){
      const copy={...original}
      delete copy.chapter
      delete copy.sectionName
      pages[from]=copy
    }
    const target=pages[to]
    const sectionName=target.sectionName??original.sectionName
    const reordered=to>0&&pages.slice(0,to).some(p=>oldIds.has(p.id)&&!members.some(m=>m.id===p.id))
    const boundary=!!(sectionName||original.chapter||range.start>0||reordered)
    if(boundary&&(!target.chapter||sectionName!==target.sectionName)){
      pages[to]={...target,chapter:true,...(sectionName&&{sectionName})}
    }
  }
  if(!renumber)return pages
  return pages.map(p=>{
    if(!p.section)return p
    const next={...p}
    delete next.section
    return next
  })
}

export function moveSection(deck:Deck,from:number,to:number){
  const ranges=sectionRanges(deck)
  if(!ranges[from]||!ranges[to]||from===to)return deck.pages
  ranges.splice(to,0,...ranges.splice(from,1))
  return preserveSections(deck,ranges.flatMap(({start,end})=>deck.pages.slice(start,end)))
}

export function mergeSection(deck:Deck,index:number){
  const range=sectionRanges(deck)[index]
  if(!range||!index||deck.pages[range.start].course?.kind==='defense-section')return deck.pages
  return deck.pages.map((p,i)=>{
    if(i<range.start||i>=range.end)return p
    const next={...p}
    delete next.chapter
    delete next.sectionName
    delete next.section
    return next
  })
}
