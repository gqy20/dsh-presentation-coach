import { numbers, sectionPattern, lines, noteSeconds, type Deck } from './model'

// Same 1280×720 coordinate space and academic palette as Harness Lab courses/pptx/spec.json.
// All geometry, including wrapping, is shared by the SVG and editable PPTX painters.
export type Element =
  | {kind:'text';x:number;y:number;w:number;h:number;value:string;size:number;color:string;bold:boolean}
  | {kind:'rect';x:number;y:number;w:number;h:number;color:string}
  | {kind:'image';x:number;y:number;w:number;h:number;data:string}
const palettes={
  jade:['006A70','E1EBEA','173D41','479FA1'],
  indigo:['354D95','E9EDFA','182752','6379B5']
}
const ink='192E33', muted='50666A'
function units(s:string) {
  return Array.from(s).reduce((sum,c)=>sum+(/[^\x00-\x7f]/u.test(c)?1.04:/[MW@%]/.test(c)?.94:/[il.,' ]/.test(c)?.36:.64),0)
}
function wrap(s:string, width:number, size:number) {
  const result:string[]=[]
  let buffer=''
  for(const token of s.match(/\d+(?:\.\d+)?\s?(?:次|个|组|例|页|种|人|年|月|天|秒|%|％)|[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*|./gu)??[]){
    if(buffer && units(buffer+token)*size>width && !/^[，。；：、？！）》]/.test(token)){
      result.push(buffer.trim())
      buffer=''
    }
    buffer+=token
  }
  if(buffer.trim()) result.push(buffer.trim())
  return result
}
export function layout(deck:Deck,index:number,section=numbers(deck)[index]) {
  const p=deck.pages[index], [accent,wash,dark,light]=palettes[deck.theme]
  const items:Element[]=[], errors:string[]=[], warnings:string[]=[]
  function rect(x:number,y:number,w:number,h:number,color:string) {
    items.push({kind:'rect',x,y,w,h,color})
  }
  function label(value:string,x:number,y:number,w:number,size:number,color=ink,bold=false) {
    if(!value)return
    if(units(value)*size>w+size*.8)errors.push('单行文字过长，请分行或精简')
    items.push({kind:'text',value,x,y,w,h:Math.round(size*1.32),size,color,bold})
  }
  function block(value:string,x:number,y:number,w:number,size:number,limit:number,color=ink,bold=false){
    const rows=wrap(value,w-size*.85,size)
    if(rows.length>limit)errors.push('文字超出版面，请精简或拆页')
    rows.slice(0,limit).forEach((r,i)=>label(r,x,y+i*Math.round(size*1.38),w,size,color,bold))
    return Math.min(rows.length,limit)*Math.round(size*1.38)
  }
  const body=lines(p)
  const page=String(index+1).padStart(2,'0')
  if(!sectionPattern.test(section))errors.push('请填写有效的章.节编号，如 2.3')
  if(!p.title.trim())errors.push('请填写标题')
  if(!Number.isInteger(p.seconds)||p.seconds<1||p.seconds>3600)errors.push('预计时长应在 1 至 3600 秒之间')
  if(!p.notes.trim())warnings.push('尚未填写讲稿')
  else if(noteSeconds(p)>p.seconds)warnings.push('讲稿预计超时 '+(noteSeconds(p)-p.seconds)+' 秒')
  if(!p.source.trim() && p.layout!=='cover')warnings.push('未填写来源')
  if(p.picture && p.layout!=='figure')warnings.push('此版式不会导出配图')
  rect(0,0,1280,720,'FFFFFF')
  if(p.layout==='cover'){
    rect(0,0,1280,720,dark)
    const labelX=76+Math.ceil(units(section)*40)+24
    label(section,76,61,labelX-76,40,'8CDED4',true)
    label(deck.name,labelX,73,1200-labelX,24,'B7E3DF',true)
    const bottom=206+block(p.title||'填写封面标题',72,206,1120,60,2,'FFFFFF',true)
    let y=Math.max(406,bottom+26)
    for(const text of body){
      if(y>558){errors.push('封面副标题过长');break}
      y+=block(text,76,y,1100,30,Math.max(1,Math.floor((601-y)/41)),'E1EBEA')+8
    }
  }else{
    rect(68,59,9,50,accent)
    const numberWidth=Math.ceil(units(section)*42)+20
    label(section,100,55,numberWidth,42,accent,true)
    block(p.title||'填写页面标题',100+numberWidth,55,1110-numberWidth,42,2,ink,true)
    if(!body.length && p.layout!=='figure')errors.push('请填写正文')
    if(p.layout==='compare'){
      if(body.length!==2)errors.push('对照版式需要两行正文，分别对应左右栏')
      for(let i=0;i<2;i++){
        const x=68+i*584
        rect(x,194,560,382,i?wash:'F3F7F6')
        rect(x,194,560,6,i?accent:light)
        const val=body[i]??''
        const cut=val.search(/[：:]/)
        const hasLabel=cut>0 && cut<20
        block(hasLabel?val.slice(0,cut):'0'+(i+1),x+37,232,484,27,1,accent,true)
        block(hasLabel?val.slice(cut+1):val,x+37,315,484,34,5,ink,true)
      }
    }else{
      const fig=p.layout==='figure'
      if(fig){
        if(!p.picture){
          rect(68,181,642,423,wash)
          label('添加 PNG 或 JPEG 图片',205,370,475,25,accent)
          errors.push('请添加配图')
        } else {
          const available=body.length?642:1144
          const w=Math.min(available,423*p.picture.ratio),h=w/p.picture.ratio
          items.push({kind:'image',x:68+(available-w)/2,y:181+(423-h)/2,w,h,data:p.picture.data})
        }
      }
      const x=fig?752:76, w=fig?457:1128
      // First reduce the vertical gaps, then use a smaller body size for dense source pages.
      // If no readable option fits we reject the export, without shortening the source.
      const options=fig?[[26,23],[25,14],[24,9]]:[[32,27],[32,16],[30,14],[28,10],[26,8],[24,6]]
      const measure=([size,gap]:number[])=>{
        const pitch=Math.round(size*1.38)
        const groups=body.map(t=>wrap(t,w-85-size*.85,size))
        return {size,pitch,groups,gap,height:groups.reduce((n,g)=>n+g.length*pitch+gap,0)-gap}
      }
      let choice=measure(options[0])
      for(let n=1;choice.height>426 && n<options.length;n++)choice=measure(options[n])
      const {size,pitch,groups,gap,height}=choice
      if(height>426)errors.push('正文过长，建议拆成两页')
      if(size<26)warnings.push('本页内容较密，建议拆页')
      let y=184+Math.max(0,(426-height)/2)
      for(const [i,g] of groups.entries()){
        if(y>580)break
        label(String(i+1).padStart(2,'0'),x,y+Math.max(0,(size-23)/2),60,Math.min(23,size-2),accent,true)
        for(const row of g){
          if(y<=580) label(row,x+70,y,w-70,size,ink)
          y+=pitch
        }
        y+=gap
      }
    }
  }
  const color=p.layout==='cover'?'B7E3DF':muted
  rect(68,637,1144,2,p.layout==='cover'?light:wash)
  const footer=p.source.trim() || (p.layout==='cover'?'':deck.name)
  block(footer,70,651,1040,17,2,color)
  label(page+' / '+String(deck.pages.length).padStart(2,'0'),1118,656,98,19,color,true)
  return {items,errors:[...new Set(errors)],warnings}
}
export type Sheet=ReturnType<typeof layout>

// Keep a single editor's immutable page results. Off-screen pages do not
// participate in an edit, even if numbering or the theme changed globally.
export function draftPlanner(draw=layout){
  const cache=new Map<string,{page:Deck['pages'][number];key:string;sheet:Sheet}>()
  function inspect(deck:Deck,active:number,full=false){
    const sections=numbers(deck)
    const ids=new Set(deck.pages.map(p=>p.id))
    for(const id of cache.keys())if(!ids.has(id))cache.delete(id)
    const results=deck.pages.map((page,i)=>{
      const key=[i,deck.pages.length,sections[i],deck.theme,deck.name].join('/')
      const previous=cache.get(page.id)
      const valid=previous?.page===page && previous.key===key
      if(!full && valid)return {sheet:previous.sheet,pending:false}
      if(!full && i!==active)return {sheet:previous?.sheet,pending:true}
      const sheet=draw(deck,i,sections[i])
      cache.set(page.id,{page,key,sheet})
      return {sheet,pending:false}
    })
    const errors=results.flatMap(({sheet,pending},i)=>pending?[]:
      (sheet?.errors??[]).map(msg=>'第 '+(i+1)+' 页 · '+msg))
    return {sections,results,errors}
  }
  return inspect
}

export function createPlanner(){
  const cache=new WeakMap<Deck['pages'][number],{key:string;sheet:Sheet}>()
  return (deck:Deck)=>{
    const sections=numbers(deck)
    const sheets=deck.pages.map((page,i)=>{
      const key=[i,deck.pages.length,sections[i],deck.theme,deck.name].join('/')
      const hit=cache.get(page)
      if(hit?.key===key)return hit.sheet
      const sheet=layout(deck,i,sections[i])
      cache.set(page,{key,sheet})
      return sheet
    })
    return {sections,sheets,errors:problems(deck,sheets)}
  }
}
export function problems(deck:Deck,sheets?:Sheet[]) {
  if(!deck.name.trim())return ['请填写项目名']
  if(!deck.pages.length)return ['至少保留一页']
  return deck.pages.flatMap((_,i)=>(sheets?.[i]??layout(deck,i)).errors.map(msg=>'第 '+(i+1)+' 页 · '+msg))
}
