import {canvasId} from './canvas'
import {consistencySpec,dark} from './consistency-spec'
import {applyElements,intersects,type Adjustment,type ElementPatch} from './elements'
import {layout,type Element,type Sheet} from './layout'
import {spanWidth} from './measure'
import {numbers,type Deck,type Page} from './model'

export type Category='title'|'margin'|'rule'|'summary'|'typography'
type Options={pages?:number[];categories?:Category[]}
type Issue={number:number;category:Category;message:string;fixable:boolean}
type Text=Extract<Element,{kind:'text'}>
type Rule=Extract<Element,{kind:'rect'}>
const special=new Set(['cover','paper-cover','paper-header','figure-only','defense-cover','defense-section','defense-agenda','defense-closing','agenda','divider','closing','poster'])
const annotations=/^(?:来源|资料|数据来源|参考|图注|注[：:]|备注|说明[：:]|出处|图片来源|source\b|https?:|doi\b|\[\d+\]|第?\s*\d+\s*(?:页|\/\s*\d+)?$)/i
const text=(item:Element):item is Text=>item.kind==='text'
const wide=(item:Element)=>item.w>=800&&Math.abs(item.x+item.w/2-640)<=50
const rounded=(value:number)=>Math.round(value*10)/10
const single=<T>(rows:T[])=>rows.length===1?rows[0]:undefined

// The ruled template footer contains source and page numbers. Infer a conclusion
// only on free canvases with an unambiguous line and one prominent sentence.
function identify(page:Page,items:Element[]){
  const labels=items.filter(text)
  const title=single(labels.filter(t=>t.role==='title'||!t.role&&t.origin?.field==='title'&&t.value===page.title))
  const subtitle=single(labels.filter(t=>t.role==='subtitle'&&t.y<=192&&wide(t)))
  const line=single(items.filter((item):item is Rule=>item.kind==='rect'&&item.y>=500&&item.y<=680&&wide(item)&&item.h<=8&&
    !item.arrow&&!item.path&&!item.route&&!item.gradient&&!item.shape&&(!item.role||item.role==='rule')&&!!item.id?.startsWith('rect-canvas-')))
  const conclusion=(t:Text)=>!annotations.test(t.value.trim())&&t.origin?.field!=='source'&&t.value.trim()!==page.source.trim()
  const explicit=labels.filter(t=>t.role==='summary'||t.role==='conclusion')
  let summary=single(explicit.filter(t=>t.y>=510&&conclusion(t)))
  if(!explicit.length&&line&&page.canvas?.mode==='free'){
    const last=single(labels.filter(t=>t.y>=line.y))
    if(last&&(!last.role||last.role==='body')&&wide(last)&&last.y>=line.y+line.h&&conclusion(last)){
      // A previous partial fix may have moved only the conclusion. Recognise
      // the original pair instead of loosening the distance limit for all pages.
      const a=page.canvas.items.find(i=>canvasId(i)===line.id)
      const b=page.canvas.items.find(i=>canvasId(i)===last.id)
      const original=a&&b?.kind==='text'&&b.size>=24&&b.y>=a.y+a.h&&b.y-a.y<=72
      if(original||last.size>=24&&last.y-line.y<=72)summary=last
    }
  }
  return {title:title&&title.y<=100?title:undefined,subtitle,summary,rule:summary&&line&&line.y<summary.y?line:undefined}
}

function fits(item:Text){
  const width=spanWidth(item.runs??[{text:item.value,bold:item.bold}],item.size,item)+Math.max(0,item.tracking??0)*Math.max(0,item.value.length-1)
  return width<=item.w+1&&item.size<=item.h
}
function safe(before:Sheet,after:Sheet,patches:ElementPatch[]){
  if(after.mathPending||after.adjustments.invalid.length||after.errors.length)return after.errors[0]??'页面仍有无效调整或公式待渲染'
  for(const {id} of patches){
    const target=after.items.find(item=>item.id===id)
    if(!target)return '元素已变化'
    if(text(target)&&!fits(target))return '文字过长，请先精简文字'
    const prior=before.items.find(item=>item.id===id)!
    // Narrower columns, source labels and figures must retain their own space.
    if(after.items.some(other=>other!==target&&intersects(target,other)&&
      !(other.kind==='rect'&&other.w>=1200&&other.h>=690)&&
      !before.items.some(old=>old.id===other.id&&intersects(prior,old))))return '会与其他元素重叠'
  }
  const added=after.findings.find(f=>!before.findings.some(old=>old.element===f.element&&old.code===f.code))
  return added?.fix
}

export function standardize(deck:Deck,options:Options={}){
  const spec=consistencySpec(deck.design),sections=numbers(deck),issues:Issue[]=[],changed:number[]=[]
  const enabled=(key:Category)=>!options.categories||options.categories.includes(key)
  const width=1280-2*spec.margin,pages=deck.pages.slice()
  for(const [index,page] of deck.pages.entries()){
    const number=index+1
    if(options.pages&&!options.pages.includes(number)||page.layout==='cover'||page.clip||page.hidden||special.has(page.course?.kind??''))continue
    if(page.canvas?.items.some(i=>i.kind==='image'&&i.w>=1200&&i.h>=680))continue
    let sheet=layout(deck,index,sections[index])
    const {title,subtitle,summary,rule}=identify(page,sheet.items)
    const native=new Map(page.canvas?.items.map(node=>[canvasId(node),node]))
    // Header and conclusion are independent. Keep a rule and its sentence
    // together so an unsafe sentence cannot leave a line crossing the text.
    for(const bottom of [false,true]){
      const patches=new Map<string,ElementPatch>(),messages=new Map<Category,string[]>()
      function propose(category:Category,item:Element,label:string,style:Adjustment){
        if(!enabled(category)||!item.id)return
        const changes:string[]=[]
        const patch=patches.get(item.id)??{id:item.id}
        const names={x:'左距',y:'纵坐标',w:'宽度',h:'高度',font:'字体',size:'字号',align:'对齐',color:'颜色',bold:'粗体'}
        const readable=(value:unknown)=>typeof value==='number'?rounded(value):value==='left'?'居左':value==='center'?'居中':value==='right'?'居右':value??'默认'
        for(const [key,wanted] of Object.entries(style)){
          const current=Reflect.get(item,key)??(key==='align'?'left':undefined)
          if(current===wanted||typeof current==='number'&&typeof wanted==='number'&&Math.abs(current-wanted)<.5||key==='color'&&current?.toUpperCase()===String(wanted).toUpperCase())continue
          changes.push(`${names[key as keyof typeof names]} ${readable(current)} → ${readable(wanted)}`)
          Object.assign(patch,{[key]:wanted})
        }
        if(!changes.length)return
        patches.set(item.id,patch)
        messages.set(category,[...messages.get(category)??[],label+' '+changes.join('，')])
      }
      function margin(item:Element,label:string){
        if(wide(item))propose('margin',item,label,{x:spec.margin,w:width})
        else if(Math.abs(item.x-spec.margin)<=20)propose('margin',item,label,{x:spec.margin})
      }
      let blocked:string|undefined
      if(!bottom){
        if(title){
          margin(title,'标题')
          propose('title',title,'标题',{y:spec.titleY})
          propose('typography',title,'标题',{font:spec.titleFont,size:spec.titleSize,...(title.h<spec.titleSize&&{h:Math.ceil(spec.titleSize*1.24)})})
        }
        if(subtitle){margin(subtitle,'副标题');propose('title',subtitle,'副标题',{y:spec.subtitleY})}
      }else if(summary){
        if(rule){
          const color=dark(page.canvas?.background??'FFFFFF')?spec.ruleColor:spec.lightRuleColor
          margin(rule,'结论线')
          propose('rule',rule,'结论线',{y:spec.ruleY,h:spec.ruleHeight,color})
        }
        margin(summary,'结论')
        propose('summary',summary,'结论',{y:spec.summaryY,h:spec.summaryHeight,align:spec.summaryAlign})
        propose('typography',summary,'结论',{size:spec.summarySize,font:spec.summaryFont})
        if(rule){
          const y=patches.get(rule.id!)?.y??rule.y
          const end=Math.max(0,...sheet.items.filter(i=>i.id!==rule.id&&i.id!==summary.id&&i.y<Math.max(rule.y,y)&&!(i.kind==='rect'&&i.w>=1200&&i.h>=690)).map(i=>i.y+i.h))
          if(end>y-spec.gap+.5){
            blocked=`正文到结论线须留 ${spec.gap} px，请先调整正文`
            if(enabled('rule'))messages.set('rule',[...messages.get('rule')??[],`当前可用间距 ${rounded(y-end)} px`])
          }
          if(y+(patches.get(rule.id!)?.h??rule.h)>(patches.get(summary.id!)?.y??summary.y))blocked='请同时调整结论和横线'
        }
      }
      if(!messages.size)continue
      for(const id of patches.keys()){
        const node=native.get(id)
        if(node?.locked||node?.group)blocked='元素已锁定或属于分组'
      }
      if(!blocked&&patches.size){
        try{
          const edits=[...patches.values()]
          const next=applyElements(pages[index],sheet.items,edits,{})
          // Style/position patches never change the source layout. Preserve the
          // exact old canvas even if the diagram generator has since changed.
          if(page.canvas)next.canvas=page.canvas
          const trial=layout({...deck,pages:pages.map((p,i)=>i===index?next:p)},index,sections[index])
          blocked=safe(sheet,trial,edits)
          if(!blocked){pages[index]=next;sheet=trial}
        }catch(error){blocked=error instanceof Error?error.message:'无法安全调整'}
      }
      for(const [category,parts] of messages)issues.push({number,category,message:parts.join('、')+(blocked?' · '+blocked:''),fixable:!blocked})
    }
    if(page!==pages[index])changed.push(number)
  }
  return {deck:changed.length?{...deck,pages}:deck,issues,changed}
}
