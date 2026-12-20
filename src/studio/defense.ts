import {px,pt,scaleOf} from './type-scale'
import type {Deck,Page} from './model'
import {richLines} from './course-blocks'
import type {Element} from './geometry'

export const frontKinds=['defense-cover','defense-agenda','defense-section','defense-closing']
export function chapters(deck:Deck){
  return deck.pages.filter(p=>p.course?.kind==='defense-section').map(p=>p.title)
}
export function drawDefense(deck:Deck,page:Page,section:string,items:Element[],errors:string[],warnings:string[]){
  const scale=scaleOf(deck.design?.scale),margin=px(scale.coverMargin)
  const config=deck.design?.defense??{},brand=deck.design?.brand
  const color=config.color??'206250',ink='182F32',kind=page.course?.kind
  const figures=page.course?.images.filter(i=>i.role==='figure')??[]
  const rect=(x:number,y:number,w:number,h:number,c=color)=>items.push({kind:'rect',x,y,w,h,color:c})
  function text(value:string,x:number,y:number,w:number,h:number,size:number,c=ink,bold=false,center:boolean|'right'=false,role='label'){
    if(!value)return
    const lines=(s:number)=>value.split('\n').flatMap(line=>richLines(line,w-8,s,undefined,{font:page.font,bold,latinFont:page.latinFont??deck.design?.latinFont,latinScale:page.latinScale??deck.design?.latinScale}))
    const requested=size
    let rows=lines(size)
    while(rows.length*size*1.32>h&&size>19)rows=lines(--size)
    if(rows.length*size*1.32>h)errors.push('答辩文字溢出 · 精简「'+value.slice(0,12)+'」')
    if(size<requested)warnings.push('「'+value.slice(0,12)+'」已从 '+Math.round(requested*.75)+' pt 缩至 '+(size*.75).toFixed(1)+' pt')
    const top=y+(h-rows.length*size*1.32)/2
    rows.forEach(({value,runs},i)=>items.push({kind:'text',role,requestedPt:pt(requested),value,runs,x,y:top+size*1.32*i,w,h:size*1.32,size,color:c,bold,align:center==='right'?'right':center?'center':undefined}))
  }
  function image(ref:string|undefined,x:number,y:number,w:number,h:number){
    if(!ref)return
    const pic=deck.assets?.[ref]
    if(!pic){errors.push('配图缺失 · 添加答辩图片');return}
    const width=Math.min(w,h*pic.ratio),height=width/pic.ratio
    items.push({kind:'image',usage:ref===brand?.logo?'logo':ref===brand?.background?'background':'illustration',data:pic.data,asset:ref,x:x+(w-width)/2,y:y+(h-height)/2,w:width,h:height})
  }
  const chapter=Number(section.split('.')[0])
  if(frontKinds.includes(kind??'')){
    image(brand?.logo,margin,28,276,65)
    if(kind==='defense-cover'||kind==='defense-closing'){
      const cover=kind==='defense-cover'
      rect(0,190,1280,236)
      if(brand?.background)items.push({kind:'rect',shape:'circle',x:577,y:92,w:126,h:126,color:'FFFFFF'})
      image(brand?.background,584,99,112,112)
      text(page.title,56,218,1168,106,px(cover?scale.coverTitle:scale.closing),'FFFFFF',true,true,cover?'coverTitle':'closing')
      text(cover?config.titleEn||page.body:page.body,48,324,1184,102,px(scale.coverSubtitle),'FFFFFF',false,true,'coverSubtitle')
      if(cover){
        const metadata=[['答辩人',[config.presenter,config.degree].filter(Boolean).join('　')],['答辩时间',config.date],['指导老师',config.advisor],['培养单位',config.department||brand?.organization]]
        metadata.forEach(([k,v],i)=>{if(v)text(k+'：'+v,i%2?636:88,490+Math.floor(i/2)*65,i%2?580:530,62,25,ink,true)})
        text(config.type??'',1280-margin-384,28,384,65,24,color,false,'right')
      }
    }else{
      const titles=chapters(deck),active=kind==='defense-section'?chapter:0
      const list=titles.length?titles:page.body.split('\n').filter(Boolean)
      if(!list.length)warnings.push('添加答辩章节页后自动生成目录')
      rect(brand?.background?82:0,260,brand?.background?418:500,170)
      if(brand?.background)items.push({kind:'rect',shape:'circle',x:0,y:245,w:200,h:200,color:'FFFFFF'})
      image(brand?.background,25,270,150,150)
      text(active?'Part '+active:page.title,brand?.background?205:0,260,brand?.background?285:500,170,px(active?scale.chapter:scale.agenda),'FFFFFF',true,true,active?'chapter':'agenda')
      const step=Math.min(82,550/Math.max(1,list.length))
      list.forEach((title,i)=>text((i+1)+'.  '+title,568,364+(i-list.length/2)*step,660,step-4,px(scale.entry),!active||i+1===active?color:'84918D',!active||i+1===active,false,'entry'))
    }
    return
  }
  image(brand?.logo,983,16,249,64)
  if(kind!=='defense-columns'&&kind!=='defense-feasibility')return
  const groups:{heading:string;body:string[]}[]=[]
  let conclusion=''
  for(const line of page.body.split('\n').map(v=>v.trim()).filter(Boolean)){
    if(line.startsWith('### '))groups.push({heading:line.slice(4),body:[]})
    else if(line.startsWith('> '))conclusion+=line.slice(2)
    else if(groups.length)groups.at(-1)!.body.push(line)
    else errors.push('分组请用 ### 小标题开头')
  }
  const columns=kind==='defense-columns'
  if(groups.length<2||groups.length>(columns?3:4)){errors.push(columns?'请填写 2–3 组研究内容':'请填写 2–4 组可行性分析');return}
  const slots=figures.map((f,i)=>f.slot??i)
  if(slots.some(n=>n>=groups.length)||new Set(slots).size!==slots.length)errors.push('每张分栏配图需对应不同的有效栏位')
  if(figures.length>(columns?groups.length:0))errors.push('配图数量超过可用分栏')
  const bottom=conclusion?535:620
  const start=Math.max(122,...items.filter(t=>t.kind==='text').map(t=>t.y+t.h+24))
  const width=1160/groups.length,height=(bottom-start)/groups.length
  groups.forEach(({heading,body},i)=>{
    if(!body.length)warnings.push('「'+heading+'」缺少说明')
    if(columns){
      const x=72+i*width,w=width-24
      rect(x,start,w,80)
      text(heading,x+8,start,w-16,80,px(deck.design?.scale?.heading??20),'FFFFFF',true,true,'heading')
      const ref=figures[slots.indexOf(i)]?.ref
      if(ref)image(ref,x,start+96,w,conclusion?112:186)
      const y=start+(ref?(conclusion?220:290):100)
      text(body.join('\n'),x,y,w,bottom-y,px(page.textSize??scale.body),ink,false,true,'body')
    }else{
      const y=start+i*height
      rect(64,y,1152,height-16,'F0F5F3')
      text(heading,88,y,248,height-16,32,color,true)
      text(body.join('\n'),350,y,840,height-16,px(page.textSize??scale.body),ink,false,false,'body')
    }
  })
  if(conclusion){
    rect(72,555,1136,74,color)
    text(conclusion,88,555,1104,74,25,'FFFFFF',true,true)
  }
}
