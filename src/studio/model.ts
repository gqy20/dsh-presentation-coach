import {CoachError} from '../issues'
import {renderer} from './renderer'
import {loadElements,type Adjustment,type Placement} from './elements'
import {imageRefs,type Canvas} from './canvas'
import {sourceOf,vectorPrefix,vector} from './vectors'
import {clipType,clipData} from './clips'
import { classify, courseDraft, courseMetadata, paperKinds, type Course } from './course'
import {checkPivot,type Pivot} from './pivot'
import {checkChart,type ChartOptions} from './chart-options'
import {checkAnimations,type Animation} from './animations'

export const layouts = { cover:'封面', points:'要点', compare:'对照', figure:'图文', course:'课程' }
export const themes = { jade:'松石', indigo:'靛蓝', academic:'学术' }
// ECMA-376 slide transitions. PowerPoint writes the same markup itself;
// the 2010+ "dynamic content" transitions are Microsoft extensions and stay out.
export const transitions = {
  fade:{label:'淡出',xml:'<p:fade/>'},dissolve:{label:'溶解',xml:'<p:dissolve/>'},cut:{label:'切入',xml:'<p:cut/>'},
  'push-u':{label:'向上推进',xml:'<p:push dir="u"/>'},'push-d':{label:'向下推进',xml:'<p:push dir="d"/>'},
  'push-l':{label:'向左推进',xml:'<p:push dir="l"/>'},'push-r':{label:'向右推进',xml:'<p:push dir="r"/>'},
  'wipe-u':{label:'向上擦除',xml:'<p:wipe dir="u"/>'},'wipe-d':{label:'向下擦除',xml:'<p:wipe dir="d"/>'},
  'wipe-l':{label:'向左擦除',xml:'<p:wipe dir="l"/>'},'wipe-r':{label:'向右擦除',xml:'<p:wipe dir="r"/>'},
  'cover-l':{label:'向左覆盖',xml:'<p:cover dir="l"/>'},'cover-r':{label:'向右覆盖',xml:'<p:cover dir="r"/>'},
  'cover-u':{label:'向上覆盖',xml:'<p:cover dir="u"/>'},'cover-d':{label:'向下覆盖',xml:'<p:cover dir="d"/>'},
  'split-in':{label:'向内劈裂',xml:'<p:split orient="horz" dir="in"/>'},'split-out':{label:'向外劈裂',xml:'<p:split orient="horz" dir="out"/>'},
  'zoom-in':{label:'放大',xml:'<p:zoom dir="in"/>'},'zoom-out':{label:'缩小',xml:'<p:zoom dir="out"/>'},
  circle:{label:'圆形',xml:'<p:circle/>'},diamond:{label:'菱形',xml:'<p:diamond/>'},plus:{label:'加号',xml:'<p:plus/>'},
  wedge:{label:'楔入',xml:'<p:wedge/>'},wheel:{label:'轮辐',xml:'<p:wheel spokes="4"/>'},
  'blinds-h':{label:'水平百叶窗',xml:'<p:blinds dir="horz"/>'},'blinds-v':{label:'垂直百叶窗',xml:'<p:blinds dir="vert"/>'},
  'checker-h':{label:'水平棋盘',xml:'<p:checker dir="horz"/>'},'checker-v':{label:'垂直棋盘',xml:'<p:checker dir="vert"/>'},
  newsflash:{label:'新闻快报',xml:'<p:newsflash/>'},random:{label:'随机',xml:'<p:random/>'},
} as const
export type Transition=keyof typeof transitions
export const pageFonts=['Microsoft YaHei','PingFang SC','思源黑体 CN','Noto Serif SC','Arial','Georgia','Times New Roman','Consolas']
export const styleKeys=['hidden','figureNotes','headerTracking','headerMode','latinFont','latinScale','codeFont','bulletShape','bulletSize','bulletGap','figureLabel','table','pivot','chart','font','textSize','textColor','effect','link'] as const
export function validLink(value:string){
  try{const url=new URL(value);return /^https?:$/.test(url.protocol)&&!url.username&&!url.password&&url.href.length<=1500
    &&!/[\s"'<>]/.test(value)}catch{return false}
}
export const paragraphGaps=[0,6,12,18,24,30]
export const footers = { page:'仅页码', source:'来源与页码', ruled:'横线、来源与页码', none:'无页脚' }
export type Layout = keyof typeof layouts
export type Picture = { data:string; ratio:number }
export type Page = {
  figureNotes?:'right'|'block'|'left'|'center'
  headerTracking?:number
  headerMode?:keyof typeof pageHeaders
  id:string; layout:Layout; title:string; body:string; notes:string; source:string; seconds:number
  picture?: Picture; imageRef?:string; clip?:string
  course?:Course
  adjustments?:Record<string,Adjustment>;vectors?:Placement[];canvas?:Canvas;layerOrder?:string[]
  latinFont?:string;latinScale?:number;codeFont?:string
  bulletShape?:import('./design').BulletStyle['bulletShape'];bulletSize?:number;bulletGap?:number
  figureLabel?:string
  table?:import('./design').TableOptions
  hidden?:boolean
  paragraphGap?:number
  pivot?:Pivot
  chart?:ChartOptions
  animations?:Animation[]
  font?:string;textSize?:number;textColor?:string;effect?:Transition|'appear';link?:string
  section?:string; sectionName?:string; chapter?:true; group?:string
  paint?:import('./semantic').Paint
}
import {preserveSections,checkedSectionName} from './sections'
import {checkFonts} from './mixed-fonts'
import {pageHeaders,checkBullet,checkTable,designOf,type Design} from './design'
export type Deck = { design?:Design; name:string; pages:Page[]; theme:keyof typeof themes; defaultFont?:string; defaultGap?:number; footer?:keyof typeof footers; assets?:Record<string,Picture> }
export function sameAssets(left:Deck,right:Deck){
  const a=left.assets,b=right.assets
  if(a===b)return true
  if(!a||!b)return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&
    (a[k]===b[k]||a[k].ratio===b[k].ratio&&a[k].data===b[k].data))
}
export const footerOf = (deck:Deck) => deck.footer ?? (deck.theme==='academic'?'page':'ruled')
export type Version = { renderer?:{version:string;build:string;themeVersion:number}; id:string; date:number; reason:string; deck:Deck; task?:{id:string;base:string;step:number} }
export type Project = { id:string; revision:number; draft:Deck; versions:Version[]; schema?:number }
export type Binding = { project:string; version:string; pages:string[] }
export const uid = () => crypto.randomUUID()
export const maxPages=100
export const blank = (title='', layout:Layout='points'): Page =>
  ({id:uid(), title, layout, body:'', notes:'', source:'', seconds:60})
export const project = (draft:Deck): Project => ({ id:uid(), revision:0, draft, versions:[] })
export const empty = ():Deck => ({name:'未命名汇报',theme:'jade',footer:'page',pages:[blank('','cover')]})
export const duration = (s:number) => Math.floor(s/60)+' 分 '+String(s%60).padStart(2,'0')+' 秒'
export const lines = (p:Page) => p.body.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
export const noteSeconds = (p:Pick<Page,'notes'>) =>
  Math.ceil((p.notes.match(/[\u3400-\u9fff]|[a-zA-Z]+|\d+(?:\.\d+)?/g)?.length??0)/3)


export const speakingSeconds=(p:Page)=>noteSeconds(p)||p.seconds
export const presentationSeconds=(pages:Page[])=>pages.reduce((sum,p)=>p.hidden?sum:sum+speakingSeconds(p),0)

export const sectionPattern=/^\d{1,3}\.\d{1,3}$/
export function heading(title:string){
  const match=title.match(/^\s*(\d{1,3}\.\d{1,3})[\s　]+(.+)$/)
  return match?{section:match[1],title:match[2].trim()}:{title}
}
export function normalizePage(p:Page):Page {
  const h=heading(p.title)
  return {...p,...h,...(p.section?{section:p.section}:{})}
}
// Explicit chapter.section anchors may repeat. Automatic groups follow their first
// occurrence, independently of the physical slide index and stable rehearsal ID.
export function numbers(d:Deck) {
  const defense=d.pages.some(p=>p.course?.kind==='defense-section')
  let chapter=defense?0:1, section=0
  const groups=new Map<string,string>()
  return d.pages.map((page,i)=>{
    if(defense){
      if(page.course?.kind==='defense-section'){chapter++;section=0;groups.clear();return chapter+'.0'}
      if(!chapter||page.course?.kind==='defense-closing'||page.course?.kind==='defense-agenda')return chapter+'.0'
    }
    if((page.chapter||page.sectionName) && i>0){chapter++;section=0;groups.clear()}
    const group=page.group||page.id
    const existing=groups.get(group)
    if(existing && !page.section)return existing
    if(page.section && sectionPattern.test(page.section)){
      ;[chapter,section]=page.section.split('.').map(Number)
    }else section++
    const n=page.section ?? chapter+'.'+section
    groups.set(group,n)
    return n
  })
}
export function continuation(page:Page,copy=false):Page {
  const next=copy?{...page,id:uid()}:blank()
  delete next.chapter
  delete next.sectionName
  if(page.section)next.section=page.section
  else next.group=page.group||page.id
  return next
}

function atCheckpoint(p:Project) {
  const last=p.versions[0]?.deck
  return last===p.draft || (last?.name===p.draft.name && last.theme===p.draft.theme && last.defaultFont===p.draft.defaultFont && JSON.stringify(last.design)===JSON.stringify(p.draft.design) && last.defaultGap===p.draft.defaultGap && footerOf(last)===footerOf(p.draft) &&
    sameAssets(last,p.draft) && last.pages.length===p.draft.pages.length && last.pages.every((page,i)=>{
      const other=p.draft.pages[i]
      if(page===other)return true
      const {picture:a,...left}=page, {picture:b,...right}=other
      return a?.ratio===b?.ratio && a?.data===b?.data && JSON.stringify(left)===JSON.stringify(right)
    }))
}
export function checkpoint(p:Project, reason:string): Project {
  if(atCheckpoint(p))return p
  const v = {renderer,id:uid(), date:Date.now(), reason, deck:p.draft}
  return {...p,versions:[v,...p.versions]}
}
// Each successful save is a restore point. Consecutive automatic saves in a
// task share one undo entry, only while the draft still matches the last save.
export function taskUndo(p:Project){
  const task=p.versions[0]?.task
  if(!task||!atCheckpoint(p))return
  return p.versions.find(v=>v.id===task.base)?.deck
}
export function taskCheckpoint(p:Project,draft:Deck,reason:string,batch:boolean,taskId?:string){
  const before=checkpoint(p,batch?'批量修改前':'修改前')
  const next=checkpoint({...before,draft},reason)
  const head=before.versions[0],prior=head.task
  if(!taskId||next.versions===before.versions)return {next,base:p.draft,continued:false}
  const start=prior?.id===taskId?before.versions.find(v=>v.id===prior.base):undefined
  const step=start&&prior?prior.step+1:1
  next.versions[0].task={id:taskId,base:(start??head).id,step}
  return {next,base:start?.deck??head.deck,continued:!!start}
}
export function bind(p:Project): Binding {
  const v=p.versions[0]
  if(!v) throw Error('请先保存试讲版本')
  return {project:p.id,version:v.id,pages:v.deck.pages.map(s=>s.id)}
}

export type PageDiff = { id:string; title:string; kind:'changed'|'local-only'|'saved-only' }
const equalPage=(a:Page,b:Page)=>a===b||a.picture?.data===b.picture?.data&&a.picture?.ratio===b.picture?.ratio&&
  JSON.stringify({...a,picture:undefined})===JSON.stringify({...b,picture:undefined})
// With a base draft, only pages both sides actually edited need a decision;
// untouched local pages adopt the other window's edits automatically.
export function diffDecks(local:Deck, saved:Deck, base?:Deck): PageDiff[] {
  const localById=new Map(local.pages.map(p=>[p.id,p]))
  const savedById=new Map(saved.pages.map(p=>[p.id,p]))
  const baseById=new Map(base?.pages.map(p=>[p.id,p])??[])
  const diffs:PageDiff[]=[]
  for(const page of saved.pages){
    const mine=localById.get(page.id)
    if(!mine)diffs.push({id:page.id,title:page.title,kind:'saved-only'})
    else if(!equalPage(mine,page)){
      const prior=baseById.get(page.id)
      if(!prior || !equalPage(mine,prior))
        diffs.push({id:page.id,title:mine.title||page.title,kind:'changed'})
    }
  }
  for(const page of local.pages)
    if(!savedById.has(page.id))diffs.push({id:page.id,title:page.title,kind:'local-only'})
  return diffs
}
// Merge onto the saved ordering. Local-only pages follow their local predecessor.
// Header fields (name, theme) come from the local draft: it is the later edit.
export function mergeDecks(local:Deck, saved:Deck, choices:Record<string,'local'|'saved'>, base?:Deck):Deck {
  const localById=new Map(local.pages.map(p=>[p.id,p]))
  const baseById=new Map(base?.pages.map(p=>[p.id,p])??[])
  const savedIds=new Set(saved.pages.map(p=>p.id))
  const pages:Page[]=[]
  const placed=new Set<string>()
  for(const page of saved.pages){
    const mine=localById.get(page.id)
    const prior=baseById.get(page.id)
    const untouched=!!(mine&&prior&&equalPage(mine,prior))
    const pick=choices[page.id]??(mine&&!untouched?'local':'saved')
    if(mine && pick==='local'){pages.push(mine);placed.add(page.id)}
    else if(pick==='saved'){pages.push(page);placed.add(page.id)}
  }
  for(const [i,page] of local.pages.entries()){
    if(savedIds.has(page.id)||placed.has(page.id)||(choices[page.id]??'local')==='saved')continue
    const anchor=local.pages.slice(0,i).reverse().find(p=>placed.has(p.id))
    const at=anchor?pages.findIndex(p=>p.id===anchor.id)+1:pages.length
    pages.splice(at,0,page)
    placed.add(page.id)
  }
  if(!pages.length||pages.length>maxPages)throw Error('合并结果须有 1 至 100 页')
  return {...local,pages,...((saved.assets||local.assets)&&{assets:{...saved.assets,...local.assets}})}
}
export function isCourse(text:string){return /<!--\s*L\d+-P/.test(text)}
export function parseSource(text:string,script='',fallback='汇报'){
  return isCourse(text)?fromCourse(text,script):parseMarkdown(text,fallback)
}

export function changePage(deck:Deck, p:Page, next:Page[]): Deck {
  const idx=deck.pages.findIndex(item=>item.id===p.id)
  if(idx<0) throw Error('原页已变动，请重新选择')
  const pages=[...deck.pages]
  pages.splice(idx,1,...next)
  if(!pages.length || pages.length>maxPages || new Set(pages.map(x=>x.id)).size!==pages.length)
    throw Error('项目须有 1 至 100 页，且片号不能重复')
  return {...deck,pages:next.length===1?pages:preserveSections(deck,pages)}
}
export function splitPage(p:Page) {
  const parts=lines(p)
  if(parts.length<2) throw Error('至少需要两行正文才能拆页')
  const pivot=Math.ceil(parts.length/2)
  const first=Math.max(1,Math.ceil(p.seconds/2))
  return [{...p,body:parts.slice(0,pivot).join('\n'),layout:'points' as const,seconds:first},
    {...continuation(p),title:p.title+'（续）',body:parts.slice(pivot).join('\n'),source:p.source,seconds:Math.max(1,p.seconds-first)}]
}
export const editableKeys=[...styleKeys,'animations','paragraphGap','layout','title','body','notes','seconds'] as const
export type Editable=Pick<Page,typeof editableKeys[number]>
export function textOf(page:Page):Editable{
  return Object.fromEntries(editableKeys.filter(key=>page[key]!==undefined).map(key=>[key,page[key]])) as Editable
}

export function checkedPage(input:unknown, base:Page):Page {
  if(!input || typeof input!=='object') throw Error('缺少改稿内容')
  const t=input as Record<string,unknown>
  function field(k:string,n:number) {
    const v=t[k]
    if(typeof v!=='string'|| v.length>n || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v))
      throw new CoachError('INVALID_FIELD','页面字段缺失、过长或含无效字符：'+k,{field:k,allowed:[0,n]})
    return v
  }
  const layout=field('layout',12)
  const title=field('title',160)
  if(!Object.hasOwn(layouts,layout))throw new CoachError('INVALID_LAYOUT','未知版式',{field:'layout',allowed:Object.keys(layouts)})
  if(/[\r\n]/.test(title))throw new CoachError('INVALID_TITLE','标题应为单行文字',{field:'title'})
  const page={...base,layout:layout as Layout,title,body:field('body',8000),notes:field('notes',16000)}
  for(const key of [...styleKeys,'paragraphGap'] as const)if(Object.hasOwn(t,key)){
    if(t[key]==null)delete page[key]
    else Object.assign(page,{[key]:t[key]})
  }
  if(Object.hasOwn(t,'animations')){if(t.animations==null)delete page.animations;else page.animations=t.animations as Animation[]}
  if(page.hidden!==undefined&&typeof page.hidden!=='boolean')throw Error('隐藏状态必须为布尔值')
  if(page.figureNotes!==undefined&&!['right','block','left','center'].includes(page.figureNotes))throw Error('未知图下说明布局')
  if(page.headerTracking!==undefined&&(!Number.isInteger(page.headerTracking)||page.headerTracking<0||page.headerTracking>6))throw Error('页眉字距应为 0–6 磅')
  if(page.headerMode!==undefined&&(typeof page.headerMode!=='string'||!Object.hasOwn(pageHeaders,page.headerMode)))throw Error('未知答辩页眉样式')
  checkFonts(page)
  checkBullet(page)
  if(page.figureLabel!==undefined&&(typeof page.figureLabel!=='string'||page.figureLabel.length>48||/[\r\n]/.test(page.figureLabel)))throw Error('引用图号须为 48 字以内的单行文字')
  if(page.table!==undefined)checkTable(page.table)
  if(page.pivot!==undefined)page.pivot=checkPivot(page.pivot)
  if(page.chart!==undefined)page.chart=checkChart(page.chart)
  if(page.animations!==undefined)page.animations=checkAnimations(page.animations)
  if(page.font!==undefined&&!pageFonts.includes(page.font))throw new CoachError('INVALID_FONT','未知字体',{field:'font',allowed:pageFonts})
  if(page.textSize!==undefined&&(!Number.isInteger(page.textSize)||page.textSize<14||page.textSize>32))throw new CoachError('STYLE_SIZE_OUT_OF_RANGE','字号须为 14 至 32 磅',{field:'textSize',actual:typeof page.textSize==='number'?page.textSize:undefined,allowed:[14,32]})
  if(page.textColor!==undefined&&(typeof page.textColor!=='string'||!/^[a-f0-9]{6}$/i.test(page.textColor)))throw new CoachError('INVALID_COLOR','颜色须为六位十六进制',{field:'textColor'})
  if(page.effect!==undefined&&page.effect!=='appear'&&!Object.hasOwn(transitions,page.effect))
    throw new CoachError('INVALID_EFFECT','未知动画',{field:'effect',allowed:['appear',...Object.keys(transitions)]})
  if(page.link!==undefined&&(typeof page.link!=='string'||!validLink(page.link)))throw new CoachError('INVALID_LINK','请使用有效的 HTTP 或 HTTPS 链接',{field:'link'})
  if(page.paragraphGap!==undefined&&!paragraphGaps.includes(page.paragraphGap))throw new CoachError('INVALID_GAP','段距无效',{field:'paragraphGap',allowed:paragraphGaps})
  return page
}

// Unambiguous commands stay on-device. Broader requests require an explicit model action.
export function localEdit(p:Page, input:string):Page[]|undefined {
  const s=input.trim()
  const edit=s.match(/^(?:把|将)?(?:本页|这一页的?)?(标题|讲稿|备注|正文|来源)(?:改成|改为|替换为|设为)[：:\s]*([\s\S]+)$/)
  if(edit){
    const field=({标题:'title',讲稿:'notes',备注:'notes',正文:'body',来源:'source'} as const)[edit[1] as '标题'|'讲稿'|'备注'|'正文'|'来源']
    const value=edit[2].trim().replace(/^[“「]([\s\S]+)[”」]$/,'$1')
    if(!value || (field==='source' && (/[\r\n]/.test(value)||value.length>500)))throw Error('请检查替换内容')
    const next={...p,[field]:value}
    return [checkedPage(next,next)]
  }
  if(/^(?:把|将)?(?:本页|这一页)?(?:按要点)?拆(?:分)?(?:成|为)?[两二2]页[。！]?$/.test(s)){
    if(p.layout==='figure')throw Error('图文页请先手动确认配图属于哪一页')
    return splitPage(p)
  }
  if(/^(?:把|将)?(?:本页|这一页)?(?:改为|改成|切换为)(?:左右|两栏|双栏)?对照(?:版式|页)?[。！]?$/.test(s)){
    if(lines(p).length!==2)throw Error('请先将对照内容分成两行')
    return [{...p,layout:'compare'}]
  }
  const timing=s.match(/^(?:把|将)?(?:本页|这一页的?)?(?:预计)?时长(?:改成|改为|设为)\s*(\d+)\s*(分钟|秒)$/)
  if(timing){
    const seconds=Number(timing[1])*(timing[2]==='分钟'?60:1)
    if(seconds<1||seconds>3600)throw Error('预计时长应在 1 至 3600 秒之间')
    return [{...p,seconds}]
  }
}

export function checkedPicture(pic:Picture){
  if(typeof pic?.data==='string'&&pic.data.startsWith(vectorPrefix)&&pic.data.length<2100000)return vector(sourceOf(pic.data)).picture
  if(!pic||typeof pic.data!=='string' || pic.data.length>6e6 || !/^data:image\/(jpeg|png|gif);base64,[a-zA-Z0-9+/]+=*$/.test(pic.data)
    || !Number.isFinite(pic.ratio) || pic.ratio<=0) throw Error('仅支持内嵌 PNG / JPEG / GIF')
  if(pic.data.startsWith('data:image/gif;')){
    const raw=atob(pic.data.slice('data:image/gif;base64,'.length))
    if(!/^GIF8[79]a/.test(raw)||raw.length<14||!raw.endsWith('\x3b'))throw Error('GIF 内容无效')
    const w=raw.charCodeAt(6)+256*raw.charCodeAt(7),h=raw.charCodeAt(8)+256*raw.charCodeAt(9)
    if(!w||!h||w*h>16000000)throw Error('GIF 尺寸无效')
    return {data:pic.data,ratio:w/h}
  }
  return {data:pic.data,ratio:pic.ratio}
}
export function fromCourse(slides:string,script:string){
  return parseBackup(JSON.stringify(courseDraft(slides,script)))
}
export function parseBackup(text:string):Deck {
  const data=JSON.parse(text)
  if(typeof data?.theme!=='string'||typeof data?.name!=='string' || !Array.isArray(data.pages) || !data.pages.length ||
      data.pages.length>maxPages || !Object.hasOwn(themes,data.theme)) throw Error('项目格式不正确')
  const ids=new Set<string>()
  const pages=data.pages.map((val:Page)=>{
    const page=checkedPage(val,blank())
    loadElements(page,val)
    if(typeof val.id!=='string' || !/^[\w-]{1,80}$/.test(val.id)||ids.has(val.id)) throw Error('片号无效或重复')
    ids.add(val.id)
    if(!Number.isInteger(val.seconds)||val.seconds<1||val.seconds>3600||typeof val.source!=='string'||val.source.length>500)
      throw Error('请检查预计时长或来源')
    if(val.clip!==undefined){clipType(val.clip);page.clip=val.clip}
    if(typeof val.imageRef==='string')page.imageRef=val.imageRef.slice(0,512)
    if(val.picture)page.picture=checkedPicture(val.picture)
    if(val.course)page.course=courseMetadata(val.course)
    if(val.paragraphGap!==undefined){
      if(!paragraphGaps.includes(val.paragraphGap))throw Error('段距无效')
      page.paragraphGap=val.paragraphGap
    }
    if(val.section!==undefined){
      if(typeof val.section!=='string'||!sectionPattern.test(val.section))throw Error('节号格式应为 2.3')
      page.section=val.section
    }
    if(val.sectionName!==undefined)page.sectionName=checkedSectionName(val.sectionName)
    if(val.chapter===true)page.chapter=true
    if(typeof val.group==='string'&&/^[\w-]{1,80}$/.test(val.group))page.group=val.group
    return normalizePage({...page,id:val.id,seconds:val.seconds,source:val.source})
  })
  if(data.footer!==undefined && (typeof data.footer!=='string'||!Object.hasOwn(footers,data.footer)))throw Error('页脚格式不正确')
  if(data.defaultFont!==undefined&&!pageFonts.includes(data.defaultFont))throw Error('未知默认字体')
  if(data.defaultGap!==undefined&&!paragraphGaps.includes(data.defaultGap))throw Error('默认段距无效')
  const deck:Deck={...(data.design!==undefined&&{design:designOf(data.design)}),...(data.defaultFont&&{defaultFont:data.defaultFont}),...(data.defaultGap!==undefined&&{defaultGap:data.defaultGap}),name:data.name.slice(0,120),theme:data.theme,pages,...(data.footer && {footer:data.footer})}
  if(data.assets){
    const assets:Record<string,Picture>=Object.create(null)
    let bytes=0
    const brand=deck.design?.brand
    const refs=deck.pages.flatMap(page=>[...page.course?.images??[],...page.vectors??[]].map(i=>i.ref).concat(imageRefs(page.canvas)))
    for(const ref of [...refs,brand?.logo,brand?.background]){
      if(!ref)continue
      if(!Object.hasOwn(data.assets,ref)||assets[ref])continue
      assets[ref]=checkedPicture(data.assets[ref])
      bytes+=assets[ref].data.length
      if(bytes>35e6)throw Error('图片合计过大')
    }
    for(const {clip} of deck.pages)if(clip&&Object.hasOwn(data.assets,clip)&&!assets[clip]){
      const dataUrl=data.assets[clip]?.data
      if(typeof dataUrl!=='string'||!dataUrl.startsWith('data:'+clipType(clip)+';base64,'))throw Error('音视频格式错误')
      assets[clip]=clipData(clip,dataUrl.split(',')[1])
      bytes+=dataUrl.length
      if(bytes>35e6)throw Error('素材合计过大')
    }
    deck.assets=assets
  }
  return deck
}

// Text interchange. Prefix each paragraph so headings in speaker notes remain literal.
export function markdown(d:Deck) {
  const footer=d.footer?'\n<!-- footer '+d.footer+' -->':''
  const defaults=(d.design?'\n<!-- design '+JSON.stringify(d.design).replaceAll('-->', '--\\u003e')+' -->':'')+(d.defaultFont?'\n<!-- default-font '+d.defaultFont+' -->':'')+(d.defaultGap!==undefined?'\n<!-- default-gap '+d.defaultGap+' -->':'')
  return '# '+d.name+'\n<!-- theme '+d.theme+' -->'+footer+defaults+'\n\n'+d.pages.map(p=>[
    '<!-- page '+p.id+' '+p.layout+' '+p.seconds+(p.chapter?' chapter':p.group?' group-'+p.group:'')+' -->','## '+(p.section?p.section+' ':'')+p.title,
    ...(p.sectionName?['<!-- section-name '+encodeURIComponent(p.sectionName)+' -->']:[]),
    ...(p.chapter&&p.group?['<!-- group '+p.group+' -->']:[]),
    ...(p.clip?['<!-- media: '+p.clip+' -->']:[]),
    ...(p.paint||p.adjustments||p.vectors||p.canvas||p.layerOrder?['<!-- elements '+encodeURIComponent(JSON.stringify({paint:p.paint,adjustments:p.adjustments,vectors:p.vectors,canvas:p.canvas,layerOrder:p.layerOrder}))+' -->']:[]),
    ...(p.animations?.length?['<!-- animations '+encodeURIComponent(JSON.stringify(p.animations))+' -->']:[]),
    ...(p.pivot?['<!-- pivot '+Object.entries(p.pivot).map(([k,v])=>k+'='+v).join(' ')+' -->']:[]),
    ...(p.imageRef?['<!-- picture '+encodeURIComponent(p.imageRef)+' -->']:[]),
    ...(p.course&&Object.hasOwn(paperKinds,p.course.kind)?[
      '<!-- layout: '+p.course.kind+' -->',...p.course.images.map(image=>'<!-- image: '+JSON.stringify(image).replaceAll('-->', '--\\u003e')+' -->')
    ]:p.course?['<!-- course '+encodeURIComponent(JSON.stringify(p.course))+' -->']:[]),
    ...(styleKeys.some(k=>p[k]!==undefined)?['<!-- style '+encodeURIComponent(JSON.stringify(Object.fromEntries(styleKeys.map(k=>[k,p[k]]))))+' -->']:[]),
    ...(p.paragraphGap===undefined?[]:['<!-- paragraph-gap '+p.paragraphGap+' -->']),
    ...p.body.split('\n').map(t=>'- '+t),...p.notes.split('\n').map(t=>'> '+t),
    '来源：'+p.source
  ].join('\n')).join('\n\n---\n\n')
}
export function parseMarkdown(input:string, fallback='汇报'):Deck {
  const text=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')
  const name=text.match(/^# (.+)$/m)?.[1]?.trim() || fallback
  const theme=text.includes('<!-- theme academic -->')?'academic':text.includes('<!-- theme indigo -->')?'indigo':'jade'
  const header=text.split(/^## /m,1)[0]
  const defaultFont=header.match(/^<!-- default-font (.+) -->$/m)?.[1]
  const design=header.match(/^<!-- design (.+) -->$/m)?.[1]
  const gap=header.match(/^<!-- default-gap (\d+) -->$/m)?.[1]
  const footer=text.match(/^<!-- footer (\w+) -->$/m)?.[1]
  const pages:Page[]=[]
  let p:Page|undefined, meta:string[]|undefined
  let body:string[]=[],notes:string[]=[]
  let raw=false,code=false
  const flush=()=>{
    if(p&&raw&&p.course&&Object.hasOwn(paperKinds,p.course.kind))p.layout='course'
    else if(p&&raw&&body.some(line=>/^### |^\||\x60|\*\*|<br\s*\/?>/i.test(line))){
      p.layout='course'
      p.course={kind:classify(body),images:[],...(p.course?.highlight!==undefined?{highlight:p.course.highlight}:{})}
      let inside=false
      body=body.map(line=>{
        if(line.startsWith('```'))inside=!inside
        return inside||/^\*\*.+\*\*$/.test(line)?line:line.replace(/\x60[^\x60]+\x60|<br\s*\/?>/gi,part=>part.startsWith('\x60')?part:'\n')
      })
    }
    if(p) pages.push({...p,body:body.join('\n'),notes:notes.join('\n')})
    p=undefined; body=[]; notes=[];raw=false;code=false
  }
  for(const row of text.split('\n')){
    if(raw&&(code||row.startsWith('```'))){
      if(row.startsWith('```'))code=!code
      body.push(row)
      continue
    }
    const header=row.match(/^<!-- page ([\w-]+) (\w+) (\d+)(?: (chapter|group-[\w-]+))? -->$/)
    if(header){flush();meta=header;continue}
    if(/^## /.test(row)){
      flush()
      p=blank(row.slice(3))
      raw=!meta
      if(meta){p.id=meta[1];p.layout=meta[2] as Layout;p.seconds=Number(meta[3]);if(meta[4]==='chapter')p.chapter=true;else if(meta[4])p.group=meta[4].slice(6);meta=undefined}
    }else if(p){
      const variant=row.match(/^<!--\s*layout:\s*([\w-]+)\s*-->$/)
      const image=raw&&row.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)
      if(row.startsWith('<!-- section-name ')&&row.endsWith(' -->')){
        p.sectionName=checkedSectionName(decodeURIComponent(row.slice(18,-4)))
      }else if(/^<!-- group [\w-]{1,80} -->$/.test(row)){
        p.group=row.slice(11,-4)
      }else if(row.startsWith('<!-- media: ')&&row.endsWith(' -->')){
        if(p.clip)throw Error('每页最多一个音视频')
        p.clip=row.slice(12,-4)
      }else if(variant){
        if(!Object.hasOwn(paperKinds,variant[1]))throw Error('未知科研版式')
        p.course={kind:variant[1] as Course['kind'],images:p.course?.images??[]}
      }else if(row.startsWith('<!-- image: ')&&row.endsWith(' -->')&&p.course){
        p.course.images.push(JSON.parse(row.slice(12,-4)))
      }else if(image){
        p.course??={kind:'figure-top',images:[]}
        p.course.images.push({role:'figure',ref:image[2],caption:image[1]})
      }else if(row.startsWith('<!-- course ')&&row.endsWith(' -->'))p.course=courseMetadata(JSON.parse(decodeURIComponent(row.slice(12,-4))))
      else if(row.startsWith('<!-- elements ')&&row.endsWith(' -->'))loadElements(p,JSON.parse(decodeURIComponent(row.slice(14,-4))))
      else if(row.startsWith('<!-- animations ')&&row.endsWith(' -->'))p.animations=checkAnimations(JSON.parse(decodeURIComponent(row.slice(16,-4))))
      else if(row.startsWith('<!-- pivot ')&&row.endsWith(' -->')){
        const params:Record<string,unknown>=Object.fromEntries(row.slice(11,-4).split(' ').map(pair=>{const eq=pair.indexOf('=');return [pair.slice(0,eq),pair.slice(eq+1)]}))
        if(params.totals!==undefined)params.totals=params.totals==='true'
        if(params.percent!==undefined)params.percent=params.percent==='true'
        if(params.limit!==undefined)params.limit=Number(params.limit)
        if(params.decimals!==undefined)params.decimals=Number(params.decimals)
        p.pivot=checkPivot(params)
      }
      else if(row.startsWith('<!-- picture ')&&row.endsWith(' -->'))p.imageRef=decodeURIComponent(row.slice(13,-4))
      else if(row.startsWith('<!-- style ')&&row.endsWith(' -->')){
        const style=JSON.parse(decodeURIComponent(row.slice(11,-4)))
        for(const k of styleKeys)if(Object.hasOwn(style,k))Object.assign(p,{[k]:style[k]})
      }
      else if(/^<!-- paragraph-gap \d+ -->$/.test(row))p.paragraphGap=Number(row.split(' ')[2])
      else if(raw&&/^<!--\s*highlight:\s*\d+\s*-->$/.test(row))p.course={kind:'code',images:[],highlight:Number(row.match(/\d+/)?.[0])}
      else if(row.startsWith('> ')) notes.push(row.slice(2))
      else if(row.startsWith('来源：'))p.source=row.slice(3)
      else if(row.startsWith('- '))body.push(row.slice(2))
      else if(row.trim() && row!=='---' && !row.startsWith('<!--'))body.push(row)
    }
  }
  flush()
  if(!pages.length)throw Error('没有识别到页面。请用「## 标题」开始每一页。')
  return parseBackup(JSON.stringify({name,pages,theme,footer,design:design&&JSON.parse(design),defaultFont,defaultGap:gap===undefined?undefined:Number(gap)}))
}
