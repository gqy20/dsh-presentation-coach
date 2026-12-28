import type {CanvasItem} from './canvas'
import {units} from './chart-labels'
import {assetPath} from './media'

// Recipes are authoring shortcuts. Persist editable canvas items, never a rendered page.
type Pair<T>=[T,T]
type Lane={label:string;detail?:string}
type Message={from:number;to:number;label:string;reply?:boolean}
type Frame={image:string;time:string;caption:string}
type Branch={label:string;from:string;to:string;detail:string}
type Example={title:string;subtitle?:string;summary?:string}
type Metric={label:string;value:number}
type Visual={ink?:string;accent?:string;highlight?:string;muted?:string}
export type Recipe=Visual&(
  | {kind:'cover';title:Pair<string>;image:string;eyebrow?:string;subtitle?:string;credit?:string}
  | {kind:'panel';title:Pair<string>;image:string;eyebrow?:string;lines:Pair<string>;credit?:string}
  | {kind:'comparison';title:string;eyebrow?:string;frames:Pair<Frame>;summary:string}
  | {kind:'branches';title:string;eyebrow?:string;image:string;branches:Pair<Branch>}
  | (Example&{kind:'story';image:string;steps:Lane[]})
  | (Example&{kind:'cause';image:string;steps:Lane[]})
  | (Example&{kind:'focus';image:string;detailImage:string;caption:string})
  | (Example&{kind:'metrics';rows:Metric[];unit?:string;summary:string})
  | {kind:'sequence'|'architecture';title:string;image?:string;subtitle?:string;lanes:Lane[];messages:Message[];summary?:string}
  | {kind:'feedback';title:string;subtitle?:string;steps:Lane[];labels:string[];summary?:string}
)

type Fields=Record<string,unknown>
function fields(raw:unknown,keys:string[],context:string):Fields{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error(context+' 必须为对象')
  for(const key of Object.keys(raw))if(!keys.includes(key))throw Error(context+' 未知字段 '+key)
  return raw as Fields
}
function line(raw:unknown,key:string,limit=120){
  if(typeof raw!=='string'||!raw.trim()||raw.length>limit||/[\x00-\x1f\x7f]/.test(raw))throw Error(key+' 需要单行文字，最多 '+limit+' 字符')
  return raw.trim()
}
function image(raw:unknown){
  const ref=line(raw,'image',256)
  if(assetPath('',ref)!==ref||!/\.(png|jpe?g|gif|svg)$/i.test(ref))throw Error('image 需要项目内的素材引用')
  return ref
}
function list<T>(raw:unknown,key:string,min:number,max:number,parse:(item:unknown)=>T):T[]{
  if(!Array.isArray(raw)||raw.length<min||raw.length>max)throw Error(`${key} 需要 ${min===max?min:min+'–'+max} 项`)
  return Array.from(raw,parse)
}
function pair<T>(raw:unknown,key:string,parse:(item:unknown)=>T):Pair<T>{
  const [a,b]=list(raw,key,2,2,parse)
  return [a,b]
}
function lane(raw:unknown):Lane{
  const v=fields(raw,['label','detail'],'lane')
  return {label:line(v.label,'label'),...(v.detail!==undefined&&{detail:line(v.detail,'detail')})}
}
const keys={cover:['image','eyebrow','subtitle','credit'],panel:['image','eyebrow','lines','credit'],comparison:['frames','eyebrow','summary'],branches:['image','eyebrow','branches'],
  story:['image','steps','subtitle','summary'],cause:['image','steps','subtitle','summary'],focus:['image','detailImage','caption','subtitle','summary'],metrics:['rows','unit','subtitle','summary'],
  sequence:['image','subtitle','lanes','messages','summary'],architecture:['image','subtitle','lanes','messages','summary'],feedback:['steps','labels','subtitle','summary']}
export function validateRecipe(value:unknown):Recipe{
  const kind=(value as {kind?:unknown}|null)?.kind
  if(typeof kind!=='string'||!Object.hasOwn(keys,kind))throw Error('未知构图，支持 '+Object.keys(keys).join('、'))
  const colors=['ink','accent','highlight','muted'] as const
  const v=fields(value,['kind','title',...colors,...keys[kind as keyof typeof keys]],'recipe')
  const style:Visual={}
  for(const key of colors)if(v[key]!==undefined){
    const hex=v[key]
    if(typeof hex!=='string'||!/^[0-9a-f]{6}$/i.test(hex))throw Error(key+' 需要六位十六进制颜色')
    style[key]=hex
  }
  const eyebrow=v.eyebrow===undefined?{}:{eyebrow:line(v.eyebrow,'eyebrow')}
  const subtitle=v.subtitle===undefined?{}:{subtitle:line(v.subtitle,'subtitle')}
  if(kind==='cover'||kind==='panel'){
    const base={...style,...eyebrow,image:image(v.image),title:pair(v.title,'title',s=>line(s,'title',60)),...(v.credit!==undefined&&{credit:line(v.credit,'credit')})}
    return kind==='cover'?{kind,...base,...subtitle}:{kind,...base,lines:pair(v.lines,'lines',s=>line(s,'lines'))}
  }
  const title=line(v.title,'title')
  if(kind==='comparison')return {kind,...style,title,...eyebrow,summary:line(v.summary,'summary'),frames:pair(v.frames,'frames',raw=>{
    const f=fields(raw,['image','time','caption'],'frame')
    return {image:image(f.image),time:line(f.time,'time',24),caption:line(f.caption,'caption')}
  })}
  if(kind==='branches')return {kind,...style,title,...eyebrow,image:image(v.image),branches:pair(v.branches,'branches',raw=>{
    const b=fields(raw,['label','from','to','detail'],'branch')
    return {label:line(b.label,'label'),from:line(b.from,'from'),to:line(b.to,'to'),detail:line(b.detail,'detail')}
  })}
  const base={...style,title,...subtitle,...(v.summary!==undefined&&{summary:line(v.summary,'summary')})}
  if(kind==='story'||kind==='cause')return {kind,...base,image:image(v.image),steps:list(v.steps,'steps',3,kind==='story'?3:4,lane)}
  if(kind==='focus')return {kind,...base,image:image(v.image),detailImage:image(v.detailImage),caption:line(v.caption,'caption')}
  if(kind==='metrics'){
    const rows=list(v.rows,'rows',2,5,raw=>{
      const {label,value}=fields(raw,['label','value'],'row')
      if(typeof value!=='number'||!Number.isFinite(value)||value<0)throw Error('value 需要非负数')
      return {label:line(label,'label'),value}
    })
    return {kind,...base,summary:line(v.summary,'summary'),rows,...(v.unit!==undefined&&{unit:line(v.unit,'unit',12)})}
  }
  if(kind==='feedback')return {kind,...base,steps:list(v.steps,'steps',4,4,lane),labels:list(v.labels,'labels',4,4,s=>line(s,'labels'))}
  if(kind!=='sequence'&&kind!=='architecture')throw Error('未知图解类型')
  const lanes=list(v.lanes,'lanes',2,4,lane)
  const messages=list(v.messages,'messages',1,6,raw=>{
    const m=fields(raw,['from','to','label','reply'],'message')
    const endpoint=(n:unknown)=>{
      if(typeof n!=='number'||!Number.isInteger(n)||n<1||n>lanes.length)throw Error('from 和 to 为从 1 开始的泳道序号')
      return n
    }
    const from=endpoint(m.from),to=endpoint(m.to)
    if(from===to)throw Error('消息的起点和终点不能相同')
    if(m.reply!==undefined&&typeof m.reply!=='boolean')throw Error('reply 需要布尔值')
    return {from,to,label:line(m.label,'label'),...(m.reply!==undefined&&{reply:m.reply})}
  })
  return {kind,...base,...(v.image!==undefined&&{image:image(v.image)}),lanes,messages}
}

// Two replies to opposite sides of the same sender can share a row without crossing.
function messageRows(messages:Message[]){
  const rows:Message[][]=[]
  for(const m of messages){
    const row=rows.at(-1),prev=row?.[0]
    if(row?.length===1&&prev?.reply&&m.reply&&prev.from===m.from&&(prev.to-m.from)*(m.to-m.from)<0)row.push(m)
    else rows.push([m])
  }
  return rows
}
export function recipeItems(r:Recipe):CanvasItem[]{
  const items:CanvasItem[]=[]
  const ink=r.ink??(r.kind==='branches'?'193E34':'FCFBF1'),muted=r.muted??'B9CFCA'
  const accent=r.accent??(r.kind==='branches'?'A73E20':r.kind==='comparison'||r.kind==='panel'?'FFCF54':'FF946B'),highlight=r.highlight??'93E8CE'
  const sans='PingFang SC',serif='Songti SC'
  function text(id:string,s:string|undefined,x:number,mid:number,w:number,size:number,color=ink,bold=false,align:'left'|'center'|'right'='left',font=sans){
    if(!s)return
    const fit=Math.min(size,Math.floor((w-2)/units(s)))
    if(fit<Math.min(16,size))throw Error('构图 '+id+' 文字过长，请缩短后预览')
    const role=id.startsWith('title')?'title':id.replace(/-\d+$/,'')
    items.push({kind:'text',id,role,x,y:mid-fit*.61,w,h:fit*1.22,text:s,size:fit,font,color,bold,align})
  }
  function picture(id:string,ref:string,x:number,y:number,w:number,h:number,focusY=.5){
    items.push({kind:'image',id,ref,x,y,w,h,role:id==='hero'&&x===0&&w===1280?'background':'figure',fit:'cover',focusY})
  }
  function bar(id:string,x:number,y:number,w:number,h:number,color:string){items.push({kind:'rect',id,x,y,w,h,color})}
  function dot(id:string,x:number,y:number,radius:number,color:string){items.push({kind:'rect',id,x:x-radius,y:y-radius,w:radius*2,h:radius*2,color,shape:'circle'})}
  function arrow(id:string,start:number,end:number,pos:number,color:string,vertical=false){
    const a=Math.min(start,end),d=Math.abs(start-end)
    items.push({kind:'rect',id,arrow:end<start?'left':'right',vertical,color,...(vertical?{x:pos-1.5,y:a,w:3,h:d}:{x:a,y:pos-1.5,w:d,h:3})})
  }
  if(r.kind==='cover'){
    picture('hero',r.image,0,0,1280,720)
    items.push({kind:'rect',id:'shade',x:0,y:0,w:860,h:720,color:'061617',gradient:{to:'061617',fromOpacity:.77,toOpacity:0}})
    text('eyebrow',r.eyebrow,69,78,760,22)
    bar('rule',73,186,74,5,accent)
    const size=Math.min(94,Math.floor(628/Math.max(...r.title.map(units))))
    if(size<32)throw Error('封面标题过长，请缩短两行标题')
    r.title.forEach((s,i)=>text('title-'+i,s,64,286+i*114,630,size,ink,false,'left',serif))
    text('subtitle',r.subtitle,72,516,820,29)
    text('credit',r.credit,70,663,800,19)
  }else if(r.kind==='panel'){
    picture('hero',r.image,506,0,774,720)
    text('eyebrow',r.eyebrow,56,72,410,23,accent)
    r.title.forEach((s,i)=>text('title-'+i,s,56,227+i*95,420,69,ink,true))
    bar('rule',59,413,361,2,'387076')
    r.lines.forEach((s,i)=>text('line-'+i,s,56,468+i*53,415,32))
    text('credit',r.credit,56,657,420,20,highlight)
  }else if(r.kind==='comparison'){
    text('title',r.title,59,75,r.eyebrow?855:1160,51,ink,true)
    text('eyebrow',r.eyebrow,940,80,274,21,highlight,false,'right')
    r.frames.forEach((frame,i)=>{
      const x=60+600*i
      picture('frame-'+i,frame.image,x,152,560,315)
      text('time-'+i,frame.time,x,517,115,34,accent,true)
      text('caption-'+i,frame.caption,x+127,517,433,29)
      bar('stem-'+i,x+279,556,2,34,highlight)
      dot('event-'+i,x+280,556,5,highlight)
    })
    bar('join',340,588,600,2,highlight)
    bar('common',639,588,2,26,highlight)
    dot('event-common',640,614,5,highlight)
    text('summary',r.summary,60,658,1160,27,highlight,false,'center')
  }else if(r.kind==='branches'){
    text('title',r.title,60,75,r.eyebrow?855:1160,52,ink,false,'left',serif)
    text('eyebrow',r.eyebrow,930,79,287,21,accent,false,'right')
    bar('rule',60,129,1158,2,ink)
    picture('hero',r.image,60,166,589,485)
    r.branches.forEach((b,i)=>{
      const y=199+i*252
      text('label-'+i,b.label,693,y,525,35,ink,true)
      text('from-'+i,b.from,695,y+79,145,26,accent)
      arrow('flow-'+i,853,946,y+79,accent)
      text('to-'+i,b.to,987,y+79,232,26,accent)
      text('detail-'+i,b.detail,695,y+142,525,27)
    })
    bar('divider',693,393,526,2,r.muted??'C8BFA7')
  }else if(r.kind==='story'||r.kind==='cause'||r.kind==='focus'||r.kind==='metrics'){
    text('title',r.title,64,72,1152,52,ink,false,'left',serif)
    text('subtitle',r.subtitle,64,134,1152,24,muted)
    const top=r.subtitle?178:136,h=(r.summary?596:662)-top
    function contain(id:string,ref:string,x:number,y:number,w:number,h:number){
      items.push({kind:'image',role:'figure',fit:'contain',id,ref,x,y,w,h})
    }
    if(r.kind==='metrics'){
      const max=Math.max(...r.rows.map(row=>row.value)),pitch=h/r.rows.length
      r.rows.forEach(({label,value},i)=>{
        const y=top+pitch*(i+.5),width=max?value/max*650:0
        text('label-'+i,label,64,y,220,28)
        if(width>=1)bar('bar-'+i,308,y-13,width,26,value===max?highlight:accent)
        text('value-'+i,String(value)+(r.unit??''),982,y,234,30,ink,true,'right')
      })
    }else if(r.kind==='focus'){
      contain('overview',r.image,64,top,724,h)
      contain('inset',r.detailImage,832,top,384,h-72)
      text('caption',r.caption,832,top+h-30,384,25,highlight,false,'center')
    }else if(r.kind==='story'){
      contain('hero',r.image,64,top,560,h)
      r.steps.forEach(({label,detail},i)=>{
        const y=top+h*(i+.5)/3
        text('label-'+i,label,680,detail?y-24:y,536,34,ink,true)
        text('detail-'+i,detail,680,y+28,536,25,muted)
      })
    }else{
      contain('hero',r.image,64,top,1152,h-126)
      const w=(1152-96*(r.steps.length-1))/r.steps.length
      r.steps.forEach(({label,detail},i)=>{
        const x=64+i*(w+96),y=top+h-74
        text('step-'+i,label,x,y,w,30,ink,true,'center')
        text('detail-'+i,detail,x,y+48,w,22,muted,false,'center')
        if(i)arrow('flow-'+i,x-78,x-18,y,accent)
      })
    }
    if(r.summary){
      bar('rule',64,626,1152,2,r.muted??'4A5F5E')
      text('summary',r.summary,64,669,1152,28,highlight,false,'center')
    }
  }else if(r.kind==='feedback'){
    text('title',r.title,68,70,1144,52,ink,false,'left',serif)
    text('subtitle',r.subtitle,70,134,1140,24,muted)
    const xs=[70,840,840,70],ys=[225,225,530,530]
    r.steps.forEach((s,i)=>{
      const x=xs[i],y=ys[i]
      bar('rule-'+i,x,y-40,370,3,i===3?highlight:accent)
      text('step-'+i,s.label,x,y,370,32,ink,true)
      text('detail-'+i,s.detail,x,y+54,370,22,muted)
    })
    arrow('edge-0',455,825,255,accent)
    arrow('edge-1',310,468,1025,accent,true)
    arrow('edge-2',825,455,560,accent)
    arrow('edge-3',468,310,255,highlight,true)
    text('label-0',r.labels[0],460,224,360,22,accent,false,'center')
    text('label-1',r.labels[1],678,389,325,22,accent,false,'right')
    text('label-2',r.labels[2],460,529,360,22,accent,false,'center')
    text('label-3',r.labels[3],277,389,325,22,highlight)
    text('summary',r.summary,72,665,1140,25)
  }else{
    if(r.image){
      picture('hero',r.image,0,0,1280,260,.55)
      items.push({kind:'rect',id:'shade',x:0,y:0,w:1280,h:260,color:'000000',opacity:.32})
    }
    text('title',r.title,68,93,1144,58,ink,false,'left',serif)
    text('subtitle',r.subtitle,71,191,1138,26)
    if(r.kind==='architecture'){
      // Horizontal system tracks leave a separate channel for each request or response.
      const start=r.image?318:r.subtitle?266:207,span=(r.summary?522:588)-start
      const ys=r.lanes.map((_,i)=>start+span*i/(r.lanes.length-1))
      r.lanes.forEach((l,i)=>{
        const y=ys[i]
        text('lane-'+i,l.label,70,y-(l.detail?14:0),265,28,ink,true)
        text('detail-'+i,l.detail,70,y+17,265,19,muted)
        bar('track-'+i,354,y-1,852,2,'769994')
        dot('start-'+i,354,y,4,ink)
      })
      const column=840/r.messages.length
      r.messages.forEach((m,i)=>{
        const x=360+column*(i+.5),from=ys[m.from-1],to=ys[m.to-1],dir=Math.sign(to-from)
        const color=m.reply?highlight:accent
        arrow('message-'+i,from+dir*4,to-dir*3,x,color,true)
        dot('source-'+i,x,from,4,color)
        text('message-label-'+i,m.label,x-column/2+4,ys.at(-1)!+58,column-8,22,color,false,'center')
      })
      text('summary',r.summary,73,665,1134,25)
      return items
    }
    const rows=messageRows(r.messages)
    const top=r.image?352:254,base=top+95,end=r.summary?614:671
    const pitch=Math.min(89,(end-base-54)/Math.max(1,rows.length-1))
    if(pitch<42)throw Error('泳道消息过密，请移除顶图或拆页')
    const xs=r.lanes.length===3?[73,493,933]:r.lanes.length===2?[73,870]:[60,362,664,966]
    r.lanes.forEach((l,i)=>{
      const x=xs[i],w=(xs[i+1]??1242)-x-22
      text('lane-'+i,l.label,x,top,w,31,ink,true)
      text('detail-'+i,l.detail,x,top+52,w,23,muted)
      bar('lifeline-'+i,x-1,base,2,end-base,'769994')
      dot('start-'+i,x,base,5.5,ink)
    })
    let index=0
    rows.forEach((row,j)=>row.forEach(m=>{
      const from=xs[m.from-1],to=xs[m.to-1],side=Math.sign(to-from),color=m.reply?highlight:accent
      const y=base+Math.min(50,pitch-4)+j*pitch
      arrow('message-'+index,from+side*3,to-side*6,y,color)
      text('message-label-'+index,m.label,Math.min(from,to)+9,y-Math.min(31,pitch*.47),Math.abs(to-from)-18,Math.min(21,pitch*.42),color,false,'center')
      index++
    }))
    text('summary',r.summary,73,665,1134,25)
  }
  return items
}

// Public examples use placeholder references, never a user's linked project assets.
export const recipeExamples:Record<string,Recipe>={
  story:{kind:'story',title:'一只鹭鸟的清晨',image:'assets/bird.jpg',steps:[{label:'起飞',detail:'日出前离开芦苇丛'},{label:'觅食',detail:'沿浅水滩寻找小鱼'},{label:'归巢',detail:'正午带着食物回巢'}]},
  cause:{kind:'cause',title:'暴雨怎样改变湿地？',image:'assets/basin.png',steps:[{label:'短时强降雨'},{label:'河道水位上涨'},{label:'浅滩被淹没'}]},
  focus:{kind:'focus',title:'从全景定位异常水位',image:'assets/dashboard.png',detailImage:'assets/gauge.png',caption:'红线标出警戒水位'},
  metrics:{kind:'metrics',title:'各站点的降雨量',subtitle:'示例数据，统计时段为上午八点到十二点',rows:[{label:'上游',value:45},{label:'河口',value:30},{label:'滩涂',value:20}],unit:'毫米',summary:'上游降雨量是河口的 1.5 倍'},
  cover:{kind:'cover',image:'assets/scene.png',title:['潮水退去，','海鸟去哪儿？'],eyebrow:'湿地观察',subtitle:'从一张航拍图认识潮间带',credit:'沿岸湿地 · 概念图'},
  panel:{kind:'panel',image:'assets/scene.png',title:['潮位变了，','谁先到？'],lines:['两次现场观察','记录鸟群移动'],credit:'现场记录'},
  comparison:{kind:'comparison',title:'同一片湿地的两个时刻',eyebrow:'现场记录',frames:[{image:'assets/before.png',time:'08:00',caption:'低潮时的滩涂'},{image:'assets/after.png',time:'11:00',caption:'涨潮后的浅滩'}],summary:'用相同机位记录觅食区域的变化。'},
  branches:{kind:'branches',image:'assets/map.png',title:'两条观察路线',branches:[{label:'沿海堤走',from:'入口',to:'观测点',detail:'记录潮位'},{label:'沿栈道走',from:'入口',to:'木屋',detail:'记录鸟群'}]},
  sequence:{kind:'sequence',title:'一条观测记录怎样入库？',lanes:[{label:'采集端',detail:'上报读数'},{label:'服务端',detail:'检查时间戳'},{label:'数据库',detail:'存储记录'}],messages:[{from:1,to:2,label:'上传'},{from:2,to:3,label:'写入'},{from:3,to:2,label:'返回编号',reply:true},{from:2,to:1,label:'确认收到',reply:true}]},
  architecture:{kind:'architecture',title:'观测系统如何分工？',lanes:[{label:'采集站'},{label:'接入层'},{label:'观测库'},{label:'分析端'}],messages:[{from:1,to:2,label:'观测数据'},{from:2,to:3,label:'整理入库'},{from:4,to:3,label:'查询'},{from:3,to:4,label:'返回记录',reply:true}]},
  feedback:{kind:'feedback',title:'观测站怎样校准？',steps:[{label:'采样'},{label:'校验'},{label:'诊断'},{label:'校准'}],labels:['发送样本','标出异常','选择修正量','重新采样']}
}
