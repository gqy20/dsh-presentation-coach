import {imageReport,type Finding} from './quality'
import {phase} from './animations'
import {fontFallbacks,typography,type Run} from './geometry'
import type {Sheet} from './layout'
import type {Deck} from './model'
import {visualReview} from './visual-review'
import {visualAudit} from './visual-audit'

type Availability='available'|'missing'|'unknown'
export function localFont(name:string):Availability{
  if(typeof document==='undefined')return 'unknown'
  try{
    const ctx=document.createElement('canvas').getContext('2d')
    if(!ctx)return 'unknown'
    const measure=(face:string)=>{
      ctx.font='48px '+face
      return ctx.measureText('WiimM0123456789科研报告').width
    }
    const families=['monospace','serif','sans-serif']
    const widths=families.map(measure)
    if(new Set(widths).size<2)return 'unknown'
    return families.some((base,i)=>measure(JSON.stringify(name)+','+base)!==widths[i])?'available':'missing'
  }catch{return 'unknown'}
}

export function preflight(deck:Deck,sheets:Sheet[],format:'pptx'|'pdf'|'both',probe=localFont,numbers?:number[]){
  const cuts:number[]=[]
  let previousExit=false
  const used=new Map<string,Set<number>>()
  const issues:(Omit<Finding,'code'>&{code?:string})[]=[]
  const seen=new Set<string>()
  const content=new Map<string,number>()
  sheets.forEach((sheet,i)=>{
    const page=numbers?.[i]??i+1
    if(numbers&&i&&page!==numbers[i-1]+1)previousExit=false
    function add(level:'error'|'warning'|'suggestion',fix:string,finding?:Finding){
      const key=page+'-'+fix+'-'+(finding?.element??'')
      if(!seen.has(key)){seen.add(key);issues.push({...finding,page,level,fix})}
    }
    function font(name:string=typography.font){
      if(!used.has(name))used.set(name,new Set())
      used.get(name)!.add(page)
    }
    function line(text:string,face?:string,runs?:Run[]){
      if(runs?.length){
        for(const run of runs)if(run.text.trim())font(run.font??face)
      }else if(text.trim())font(face)
    }
    for(const error of sheet.errors)add('error',error)
    for(const finding of sheet.findings)add(finding.level,finding.fix,finding)
    for(const warning of sheet.warnings)add('warning',warning)
    if(sheet.mathPending)add('warning','公式尚未完成渲染')
    let motion=false
    for(const item of sheet.items){
      if(item.kind==='text')line(item.value,item.font,item.runs)
      if(item.kind==='chart'){
        font(item.font)
        if(item.story&&format!=='pdf')add('suggestion','分析图表的标注与坐标文字是独立对象。在 PowerPoint 里改数据后请复核，或在制作页改表格后重新导出。')
      }
      if(item.kind==='image'&&item.data.startsWith('data:image/gif'))motion=true
      if(item.kind==='table')for(const row of item.cells)for(const cell of row)
        cell.lines.forEach((text,j)=>line(text,item.font,cell.runs?.[j]))
    }
    const slide=deck.pages[page-1]
    for(const image of imageReport(sheet.items)){
      if(image.warning)add('warning','图片 '+image.element+' 有效分辨率仅 '+image.ppi+' PPI，请核对清晰度')
    }
    if(slide.body?.trim()&&slide.title?.trim()&&!slide.picture&&!slide.course&&!slide.clip){
      const key=JSON.stringify([slide.title.trim(),slide.body.trim()])
      const first=content.get(key)
      if(first)add('suggestion','标题和正文与第 '+first+' 页相同，请核对是否需要保留')
      else content.set(key,page)
    }
    if(/^(?:点击添加标题|单击此处添加标题|Click to add title)$/i.test(slide.title?.trim()))add('warning','请替换标题占位符')
    if(format!=='pdf'&&!slide.hidden){
      if(previousExit&&slide.effect&&slide.effect!=='appear'&&slide.effect!=='cut'){
        cuts.push(page)
        add('warning','LibreOffice 转场时可能短暂重现上页已退出的对象，兼容副本会将本页改为切入')
      }
      previousExit=slide.animations?.some(a=>phase(a.effect)===2)??false
    }
    if(motion||slide.clip||slide.animations?.length||slide.effect){
      if(format!=='pptx'&&!slide.hidden)add('warning','PDF 只保留静态页面，请核对动画、转场或媒体内容')
      if(format!=='pdf')add('suggestion','请在目标播放软件中核对动画、转场或媒体效果')
    }
  })
  const {cues,...audit}=visualAudit(deck,sheets,numbers)
  const review=visualReview(deck,sheets,numbers,cues)
  for(const {page,level,code,message,element} of review)if(code!=='LOW_CONTRAST')issues.push({page,level,code,fix:message,...(element&&{element})})
  const checked=new Map<string,Availability>()
  function statusOf(name:string){
    if(!checked.has(name))checked.set(name,probe(name))
    return checked.get(name)!
  }
  const fonts=Array.from(used,([name,pages])=>{
    const status=statusOf(name)
    const alternative=status==='missing'?fontFallbacks(name).names.find(face=>statusOf(face)==='available'):undefined
    return {name,pages:[...pages],status,...(alternative&&{alternative})}
  })
  const rank={error:0,warning:1,suggestion:2}
  issues.sort((a,b)=>rank[a.level]-rank[b.level]||a.page-b.page)
  const risks=issues.filter(item=>item.level!=='suggestion').length+fonts.filter(f=>f.status!=='available').length
  return {issues,fonts,risks,cuts,pages:sheets.length,visualAudit:audit,visualReview:review.slice(0,60),visualReviewCount:review.length}
}

export function impressCopy(deck:Deck,cuts:number[]):Deck{
  const pages=new Set(cuts)
  return {...deck,pages:deck.pages.map((slide,i)=>pages.has(i+1)?{...slide,effect:'cut'}:slide)}
}
