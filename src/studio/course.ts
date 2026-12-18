import type { Deck, Page } from './model'

export const defenseKinds={
  'defense-cover':'答辩封面','defense-agenda':'答辩目录','defense-section':'章节过渡','defense-closing':'答辩致谢',
  'defense-columns':'分栏研究内容','defense-roadmap':'技术路线图','defense-feasibility':'可行性分析','defense-schedule':'进度与成果'
}
export const paperKinds={
  ...defenseKinds,
  'paper-cover':'论文封面','paper-overview':'研究背景','paper-header':'论文截图封面','figure-left':'左图右文','figure-right':'左文右图','figure-auto':'自动图文','figure-top':'大图解读','figure-pair':'双图对照',
  'figure-grid':'实验图组','figure-focus':'局部放大','figure-only':'纯图片','paper-table':'科研表格',
  'paper-discussion':'学术讨论','paper-summary':'研究总结'
}
export const courseKinds={
  ...paperKinds,
  cover:'课程封面',agenda:'课程大纲',divider:'章节过渡',columns:'并列图文',flow:'步骤流程',
  cycle:'循环流程',branch:'判断分支',summary:'架构概览',chart:'条形图',table:'表格',pivot:'数据透视表',code:'代码示例',
  plate:'图文展示',context:'记录对照',closing:'讨论',poster:'整页海报',text:'分组正文'
}
const roles=['logo','background','title','icon','figure','inset'] as const
type Role=typeof roles[number]
export type Frame={source?:string;caption?:string;zoom?:number;zoomY?:number;x?:number;y?:number;scale?:number}
export type Reference=Frame&{role:Role;ref:string;slot?:number}
export function frame(item:Frame){
  const result:Frame={}
  if(item.source!==undefined){
    if(typeof item.source!=='string'||item.source.length>200||/[\r\n]/.test(item.source))throw Error('图片来源须为 200 字以内的单行文字')
    result.source=item.source
  }
  if(item.caption!==undefined){
    if(typeof item.caption!=='string'||item.caption.length>200||/[\x00-\x1f]/.test(item.caption))throw Error('图注应为 200 字以内的单行文字')
    result.caption=item.caption
  }
  for(const key of ['zoom','zoomY','x','y','scale'] as const){
    const value=item[key]
    if(value===undefined)continue
    if(!Number.isInteger(value)||value<(key.startsWith('zoom')?100:key==='scale'?20:0)||value>(key.startsWith('zoom')?500:100))throw Error('图片缩放或位置超出范围')
    result[key]=value
  }
  return result
}
export type Course={kind:keyof typeof courseKinds;images:Reference[];highlight?:number}
export function courseMetadata(value:Course):Course{
  if(!value||typeof value!=='object')throw Error('请提供 course.kind')
  if(value.images===undefined)value={...value,images:[]}
  if(typeof value.kind!=='string'||!Object.hasOwn(courseKinds,value.kind))throw Error('未知 course.kind，请查看 help layout 或 images')
  if(!Array.isArray(value.images)||value.images.length>32)throw Error('images 须为最多 32 项的数组，无图可省略')
  const images=value.images.map(item=>{
    if(!item||!roles.includes(item.role)||typeof item.ref!=='string'||!item.ref||item.ref.length>512||
      (item.slot!==undefined&&(!Number.isInteger(item.slot)||item.slot<0||item.slot>99)))throw Error('课程图片引用无效')
    return {role:item.role,ref:item.ref,...(item.slot!==undefined?{slot:item.slot}:{}),...frame(item)}
  })
  const highlight=value.highlight
  if(highlight!==undefined&&(!Number.isSafeInteger(highlight)||highlight<1))throw Error('代码高亮行号无效')
  return {kind:value.kind,images,...(highlight!==undefined?{highlight}:{})}
}

const imagePattern=/!\[([^\]]*)\]\(([^)\n]+)\)/g
const plain=(value:string)=>value.split(/(\x60[^\x60]+\x60)/g).map((part,index)=>index%2?part:
  part.replace(imagePattern,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1')
    .replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,'')).join('').trim()
const unstyle=(value:string)=>plain(value).replace(/\*\*|\x60/g,'')
const marker=/^\s*<!--\s*(L\d+-P[\w-]+)\s+S\d+\s+(\w+)\s*\|\s*([\d.]+)\s*min\s*\|\s*(?:来源[:：])?(.*?)-->\s*$/
function sections(slides:string){
  const result:{meta:RegExpMatchArray;rows:string[]}[]=[]
  let code=false
  for(const line of slides.split(/\r?\n/)){
    if(!code){
      const meta=line.match(marker)
      if(meta){result.push({meta,rows:[]});continue}
      if(/^\s*<!--\s*L\d+-P[\w-]+\s+S\d+/.test(line))throw Error('请检查片号、版式与时间标记')
      if(line.trim()==='---')continue
    }
    if(line.startsWith('\x60\x60\x60'))code=!code
    result.at(-1)?.rows.push(line)
  }
  if(!result.length)throw Error('找不到带稳定片号的 slides.md 页面')
  return result
}
function notesById(script:string){
  const notes=new Map<string,{title:string;notes:string}>()
  for(const part of script.split(/^### (?=片\d+)/m)){
    const [header,...content]=part.split(/^## S\d+\s/m,1)[0].split(/\r?\n/)
    const ref=header.match(/<!--\s*(L\d+-P[\w-]+)/)?.[1]
    if(!ref)continue
    const title=header.match(/^片\d+｜(.+?)(?=（[\d.]+\s*min|\s*<!--)/)?.[1]??''
    notes.set(ref,{title:unstyle(title),notes:content.filter(row=>row.trim()&&!row.startsWith('>')&&row.trim()!=='---')
      .map(row=>unstyle(row).replace(/^-\s+/,'')).join('\n').trim()})
  }
  return notes
}
export function classify(body:string[],type='',classes:string[]=[],images:Reference[]=[]):Course['kind']{
  if(classes.includes('context')&&type==='comparison')return 'context'
  if(classes.includes('chart'))return 'chart'
  if(classes.includes('pivot'))return 'pivot'
  if(type==='supplied')return 'poster'
  if(type==='cover'||type==='agenda'||type==='closing'||type==='divider')return type
  if(body.some(row=>row.startsWith('\x60\x60\x60')))return 'code'
  if(body.some(row=>row.startsWith('|')))return 'table'
  if(classes.includes('workshop-summary'))return 'summary'
  if(classes.includes('workshop-goalCycle'))return 'cycle'
  if(classes.includes('workshop-judgement'))return 'branch'
  if(classes.includes('workshop-feedback')||type==='path'||type==='flow')return 'flow'
  if(classes.includes('workshop-engineering')||classes.includes('workshop-steps'))return 'columns'
  if(images.some(item=>item.role==='figure'))return 'plate'
  if(body.filter(row=>row.startsWith('### ')).length>=2)return 'columns'
  return 'text'
}

export function courseDraft(slides:string,script:string):Deck{
  const notes=notesById(script)
  const pages:Page[]=[]
  const style=slides.split(/^<!--\s*L\d+-P/m,1)[0]
  const decoration=(selector:RegExp)=>style.match(selector)?.[1]
  const logo=decoration(/section::before\s*\{[^}]*url\(['"]?([^'")]+)/)
  const background=decoration(/section\.cover::before\s*\{[^}]*url\(['"]?([^'")]+)/)
  for(const {meta,rows} of sections(slides)){
    const [,id,type,minutes,source]=meta
    const images:Reference[]=[],body:string[]=[]
    let highlight:number|undefined
    let title='',alt='',code=false,slot=0,classes:string[]=[]
    for(const row of rows){
      if(row.startsWith('\x60\x60\x60')){code=!code;body.push(row);continue}
      if(code){body.push(row);continue}
      const line=row.trim()
      if(!line)continue
      const mark=line.match(/^<!--\s*highlight:\s*(\d+)\s*-->$/)
      if(mark)highlight=Number(mark[1])
      const style=line.match(/^<!--\s*_class:\s*(.*?)\s*-->/)
      if(style)classes=style[1].split(/\s+/)
      const inset=line.startsWith('<!-- inset:')
      if(line.startsWith('<!--')&&!inset)continue
      const heading=!title&&/^#{1,2} /.test(line)
      const icon=line.startsWith('### ')||type==='agenda'&&line.startsWith('- ')
      for(const match of line.replace(/\x60[^\x60]+\x60/g,'').matchAll(imagePattern)){
        const role=inset?'inset':heading?'title':icon?'icon':'figure'
        images.push({role,ref:match[2],...(icon?{slot}:{})})
        if(role==='figure'&&!alt)alt=match[1]
      }
      if(icon)slot++
      if(heading){title=unstyle(line.replace(/^#+\s+/,''));continue}
      if(inset)continue
      const keyword=line.match(/^<span class="keyword">(.*)<\/span>$/)
      let value=keyword?'> '+unstyle(keyword[1]):plain(line.replace(/^(-|##)\s+/,'').replace(/^\*([^*]+)\*$/,'$1'))
      if(/^\*\*.+\*\*$/.test(line))value=value.replace(/\n/g,'<br>')
      if(value.startsWith('### '))value='### '+value.slice(4).trim()
      if(value)body.push(value)
    }
    title=title||notes.get(id)?.title||alt.slice(0,160)||'第 '+(pages.length+1)+' 页'
    const kind=classify(body,type,classes,images)
    if(logo&&kind!=='poster')images.push({role:'logo',ref:logo})
    if(background&&['cover','divider','closing'].includes(kind))images.push({role:'background',ref:background})
    const section=title.match(/^(\d{1,3}\.\d{1,3})\s+(.+)/)
    const chapter=title.match(/^([一二三四五六七八九十])、/)
    const number=section?.[1]??(chapter?'〇一二三四五六七八九十'.indexOf(chapter[1])+'.0':
      pages.every(page=>page.section?.startsWith('0.'))?'0.'+(pages.length+1):undefined)
    pages.push({id,title:section?.[2]??title,layout:'course',course:{kind,images,highlight},section:number,
      body:body.join('\n'),notes:notes.get(id)?.notes??'',source:source.trim().slice(0,500),seconds:Math.round(Number(minutes)*60)})
  }
  return {name:pages[0].title,theme:'jade',footer:'page',pages}
}
