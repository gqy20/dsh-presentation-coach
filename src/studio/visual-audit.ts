import type {Sheet} from './layout'
import {numbers,sectionPattern,type Deck} from './model'
import {roleOf} from './semantic'

type Code='BACKGROUND_COLOR'|'TITLE_COLOR'|'TITLE_WEIGHT'|'ACCENT_COLOR'|'FIGURE_CROP'|'SMALL_FIGURE'|'SECTION_REPEAT'|'SECTION_ORDER'|'SECTION_GAP'
export type AuditCue={page:number;code:Code;level:'suggestion';message:string;element?:string}
type Samples=Map<string,Map<number,string|undefined>>
const accents=new Map(Object.entries({accent:'强调',highlight:'高亮',from:'起点',to:'终点',time:'时间',label:'标签',summary:'总结',action:'动作',result:'结果',condition:'条件',step:'步骤',conclusion:'结论',eyebrow:'引题',index:'序号',number:'数字'}))

// Count pages, not elements. Compare like roles and never infer a color from a photo.
export function visualAudit(deck:Deck,sheets:Sheet[],selected?:number[]){
  const cues:AuditCue[]=[]
  const samples=new Map<string,Samples>()
  function add(page:number,code:Code,message:string,element?:string){
    cues.push({page,code,level:'suggestion',message,...(element&&{element})})
  }
  function sample(key:string,value:string,page:number,element?:string){
    if(!samples.has(key))samples.set(key,new Map())
    const group=samples.get(key)!
    if(!group.has(value))group.set(value,new Map())
    group.get(value)!.set(page,element)
  }
  const full=sheets.length===deck.pages.length&&(!selected||selected.every((n,i)=>n===i+1))
  const sections=full&&deck.pages.every(p=>p.id)?numbers(deck):undefined
  const seen=new Map<string,number>()
  let prev:{page:number;chapter:number;part:number}|undefined
  for(const [i,sheet] of sheets.entries()){
    const page=selected?.[i]??i+1,p=deck.pages[page-1]
    if(!p||p.hidden)continue
    const section=sections?.[page-1]??p.section
    if(!prev||prev.page+1!==page)seen.clear()
    if(section&&sectionPattern.test(section)){
      const [chapter,part]=section.split('.').map(Number),key=chapter+'.'+part
      const first=seen.get(key),group=p.group||p.id
      if(first&&part){
        const origin=deck.pages[first-1]
        if(!group||group!==(origin.group||origin.id))add(page,'SECTION_REPEAT',`节号 ${key} 与第 ${first} 页重复，请核对续页或重新编号`)
      }else if(prev&&prev.page+1===page&&part){
        if(chapter<prev.chapter||chapter===prev.chapter&&part<prev.part)add(page,'SECTION_ORDER','节号倒退，请核对页面顺序或固定编号')
        else if(chapter>prev.chapter+1||chapter===prev.chapter&&part>prev.part+1||chapter===prev.chapter+1&&part>1)add(page,'SECTION_GAP','节号跳跃，请核对本页与上页的编号')
      }
      if(!first)seen.set(key,page)
      prev={page,chapter,part}
    }else prev=undefined
    if(p.layout==='cover'||['paper-cover','defense-cover','defense-section','defense-agenda','defense-closing','divider','agenda','closing','poster'].includes(p.course?.kind??''))continue
    const background=[...sheet.items].reverse().find(n=>n.x<=0&&n.y<=0&&n.w>=1280&&n.h>=720&&(n.kind==='image'||n.kind==='rect'&&n.opacity!==0))
    if(background?.kind==='rect'&&!background.gradient&&(background.opacity??1)===1)sample('background',background.color.toUpperCase(),page,background.id)
    for(const n of sheet.items){
      if(n.kind==='text'&&n.value.trim()){
        const role=roleOf(n)
        const title=role==='title'||n.origin?.field==='title'||(!n.role&&n.value===p.title&&n.y<140)
        if(!title&&!accents.has(role))continue
        const runs=n.runs?.filter(r=>r.text.trim())
        const colors=new Set(runs?.length?runs.map(r=>(r.color??n.color).toUpperCase()):[n.color.toUpperCase()])
        if(colors.size===1)sample(title?'titleColor':role,[...colors][0],page,n.id)
        if(title){
          const weights=new Set(runs?.length?runs.map(r=>r.bold??n.bold):[n.bold])
          if(weights.size===1)sample('titleWeight',[...weights][0]?'bold':'regular',page,n.id)
        }
      }
      if(n.kind!=='image'||!['figure','resource','inset','illustration'].includes(n.usage??n.role??''))continue
      const crop=n.crop
      if(crop&&Math.min(crop.size,crop.sizeY)<=.85){
        const axis=crop.size<crop.sizeY?'宽度':'高度'
        add(page,'FIGURE_CROP',`原图${axis}裁去约 ${Math.round((1-Math.min(crop.size,crop.sizeY))*100)}%，请核对边缘信息或改为完整显示`,n.id)
      }
      if((n.usage==='figure'||n.usage==='inset'||n.role==='figure')&&n.w*n.h<1280*720*.06)
        add(page,'SMALL_FIGURE','配图占页面不足 6%，若需辨读图中文字，请放大或增加局部特写',n.id)
    }
  }
  const distribution:Record<string,{value:string;count:number;pages:number[]}[]>={}
  let truncated=false
  for(const [role,values] of samples){
    const rows=[...values].sort((a,b)=>b[1].size-a[1].size)
    distribution[role]=rows.slice(0,8).map(([value,pages])=>({value,count:pages.size,pages:[...pages.keys()]}))
    if(rows.length>8)truncated=true
    if(rows.length<2)continue
    const code=role==='background'?'BACKGROUND_COLOR':role==='titleColor'?'TITLE_COLOR':role==='titleWeight'?'TITLE_WEIGHT':'ACCENT_COLOR'
    const label=role==='background'?'背景色':role==='titleColor'?'标题颜色':role==='titleWeight'?'标题字重':`${accents.get(role)}色`
    // A tie has no preferred style. Identify one pair for review without prescribing a winner.
    const [main,peers]=rows[0],reference=peers.keys().next().value
    const flagged=new Set<number>()
    for(const [value,pages] of rows.slice(1))for(const [page,element] of pages){
      if(flagged.has(page)||peers.has(page))continue
      flagged.add(page)
      const show=(v:string)=>v==='bold'?'粗体':v==='regular'?'常规':'#'+v
      add(page,code,`${label}为${show(value)}，第 ${reference} 页为${show(main)}，请核对是否需要统一`,element)
    }
  }
  return {distribution,truncated,cues}
}
