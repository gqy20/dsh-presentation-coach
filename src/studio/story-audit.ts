import {numbers as sectionNumbers,type Deck,type Page} from './model'
import type {Sheet} from './layout'
import {visualReview} from './visual-review'
import {units} from './chart-labels'

type Cue={page:number;code:string;message:string}
type Heading={number:number;title:string;section?:string;sectionName?:string;outlineOnly?:boolean}
const compact=(text:string)=>text.trim().replace(/\s+/g,' ')
const short=(text:string)=>{
  const chars=Array.from(text)
  return chars.length>64?chars.slice(0,63).join('')+'…':text
}
function heading(page:Page,sheet:Sheet){
  if(page.canvas?.mode!=='free')return {title:compact(page.title)}
  const labels=sheet.items.flatMap(item=>item.kind==='text'&&
    (item.role==='title'||item.id==='text-canvas-title'||item.role==='heading')?[item.value]:[])
  const title=compact(labels.join(' '))
  return title?{title}:{title:compact(page.title),outlineOnly:true}
}
function continued(a:Page,b:Page){
  return b.group?b.group===(a.group??a.id):!!b.section&&a.section===b.section
}

// Only the caller's paired page/sheet entries may participate in the story.
// In particular, deriving automatic sections scans the entire project.
export function storyAudit(deck:Deck,sheets:Sheet[],numbers:number[]){
  if(sheets.length!==numbers.length||new Set(numbers).size!==numbers.length||numbers.some(n=>!Number.isInteger(n)||n<1||n>deck.pages.length))
    throw Error('请提供与检查页一一对应的排版结果')
  const entries=numbers.map((number,i)=>({number,sheet:sheets[i],page:deck.pages[number-1]})).sort((a,b)=>a.number-b.number)
  const full=entries.length===deck.pages.length
  const labels=full?sectionNumbers(deck):undefined
  const pages:Heading[]=[],hidden:number[]=[],issues:Cue[]=[],checks:Cue[]=[]
  let last='',repeated=false
  for(const {page,sheet,number} of entries){
    if(page.hidden){hidden.push(number);continue}
    const {title,outlineOnly}=heading(page,sheet)
    const section=labels?.[number-1]??page.section,previous=pages.at(-1)
    const adjacent=previous?.number===number-1
    const boundary=page.chapter||page.sectionName||page.course?.kind==='defense-section'||
      (section&&previous?.section&&section.split('.')[0]!==previous.section.split('.')[0])
    if(adjacent&&boundary&&checks.length<8)checks.push({page:number,code:'TRANSITION',
      message:`第 ${number} 页进入新章节。连读第 ${number-1}、${number} 页标题，核对上节结论如何引出新问题。`})
    pages.push({number,title:short(title),...(outlineOnly&&{outlineOnly}),...(section&&{section}),...(page.sectionName&&{sectionName:short(page.sectionName)})})
    const key=outlineOnly?'':title.normalize('NFKC').toLowerCase()
    const continuation=adjacent&&continued(deck.pages[number-2],page)
    const same=!!key&&adjacent&&!boundary&&key===last
    if(same&&!repeated&&!continuation)issues.push({page:number,code:'REPEATED_TITLE',
      message:`第 ${number-1}、${number} 页标题相同。若展示不同证据，可在标题点明新增发现。分步演示可保留。`})
    repeated=same;last=key
    const length=Array.from(title.replace(/\s/g,'')).length
    if(!outlineOnly&&(length>=64||units(title)>=33))issues.push({page:number,code:'LONG_TITLE',
      message:`标题含 ${length} 个非空白字符。试读时若难以一口气说完，可把限定条件移至副标题，保留结论。`})
  }
  if(full&&pages.length>1){
    const first=pages[0].number,end=pages.at(-1)!.number
    checks.unshift({page:first,code:'OPENING',message:`从第 ${first} 页开始，听众能否说出这场分享要解决的问题？`})
    checks.push({page:end,code:'CLOSING',message:`对照第 ${first} 页，核对第 ${end} 页或结束语是否回应开场，并给出结论或下一步。`})
  }
  // Passing explicit cues avoids the separate, unrelated visual audit.
  for(const {page,code,message} of visualReview(deck,entries.map(e=>e.sheet),entries.map(e=>e.number),[])){
    if(code==='REPEATED_LAYOUT'){
      if([page-2,page-3].every(i=>continued(deck.pages[i],deck.pages[i+1])))continue
    }else if(code!=='DENSE_TEXT'&&code!=='DENSITY_SPIKE')continue
    issues.push({page,code,message})
  }
  issues.sort((a,b)=>a.page-b.page)
  return {scope:full?'full' as const:'partial' as const,hidden,pages,checks,issues:issues.slice(0,40),totalIssues:issues.length,truncated:issues.length>40}
}
