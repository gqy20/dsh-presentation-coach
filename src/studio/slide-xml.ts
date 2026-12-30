import {DOMParser,XMLSerializer,type Element as XmlElement} from '@xmldom/xmldom'
import {phase,type Animation} from './animations'
import {timingXml,type ResolvedAnimation} from './timing'
import {transitions,type Transition} from './model'
import type {RectElement} from './geometry'

const NS={p:'http://schemas.openxmlformats.org/presentationml/2006/main',a:'http://schemas.openxmlformats.org/drawingml/2006/main',
  r:'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
export type SlideEnhance={routes?:Set<string>;gradients?:Map<string,RectElement>;charts?:Map<string,{series:number;category:number;reverse:boolean;keyRows:number[];pieces?:import('./geometry').Drawable[]}>;title:string;link?:string;transition?:Transition;animations?:Animation[];legacyAppear?:boolean}

// Post-processes one slide with a real DOM: object ids are renumbered so animation targets
// resolve reliably, and transition/timing are inserted in CT_Slide order (cSld, clrMapOvr,
// transition, timing, extLst) instead of by string splicing.
export function enhanceSlide(xml:string,opts:SlideEnhance):string{
  const doc=new DOMParser({onError:()=>{throw Error('幻灯片 XML 解析失败')}}).parseFromString(xml,'application/xml')
  const sld=doc.documentElement!
  const all=(name:string)=>Array.from(doc.getElementsByTagName(name)) as XmlElement[]
  const text=(el:XmlElement)=>Array.from(el.getElementsByTagName('a:t')).map(t=>t.textContent??'').join('')

  // The slide's group shape keeps id 1; every drawn object is renumbered in document order.
  const nameToId=new Map<string,string>()
  let next=2
  for(const nv of all('p:cNvPr')){
    const parent=nv.parentNode as XmlElement|null
    if(parent?.localName==='nvGrpSpPr')continue
    nv.setAttribute('id',String(next))
    const name=nv.getAttribute('name')
    if(name&&!nameToId.has(name))nameToId.set(name,String(next))
    next++
  }

  // A route stays open, even after users recolor the shape in PowerPoint.
  if(opts.routes?.size)for(const shape of all('p:sp')){
    const name=shape.getElementsByTagName('p:cNvPr').item(0)?.getAttribute('name')
    if(!name||!opts.routes.has(name))continue
    const path=shape.getElementsByTagName('a:path').item(0),line=shape.getElementsByTagName('a:ln').item(0)
    if(!path||!line)throw Error('缺少连线路径或描边')
    path.setAttribute('fill','none')
    line.setAttribute('cap','flat')
    line.insertBefore(doc.createElementNS(NS.a,'a:round'),line.getElementsByTagName('a:headEnd').item(0))
  }

  // PptxGenJS emits only solid fills. Replace the shape fill, leaving the
  // shape's stroke, geometry, stacking order and animation identity intact.
  if(opts.gradients?.size){
    let written=0
    for(const shape of all('p:sp')){
      const name=shape.getElementsByTagName('p:cNvPr').item(0)?.getAttribute('name')
      const node=name?opts.gradients.get(name):undefined
      if(!node?.gradient)continue
      const style=shape.getElementsByTagName('p:spPr').item(0)!
      const fill=Array.from(style.childNodes).find(n=>n.nodeName==='a:solidFill')
      if(!fill)throw Error('渐变形状缺少填充')
      const grad=doc.createElementNS(NS.a,'a:gradFill')
      const child=(parent:XmlElement,tag:string)=>{
        const element=doc.createElementNS(NS.a,'a:'+tag)
        parent.appendChild(element)
        return element
      }
      const stops=child(grad,'gsLst')
      const add=(pos:string,color:string,alpha:number)=>{
        const stop=child(stops,'gs')
        stop.setAttribute('pos',pos)
        const rgb=child(stop,'srgbClr')
        rgb.setAttribute('val',color)
        child(rgb,'alpha').setAttribute('val',String(Math.round(alpha*(node.opacity??1)*100000)))
      }
      add('0',node.color,node.gradient.fromOpacity)
      add('100000',node.gradient.to,node.gradient.toOpacity)
      const linear=child(grad,'lin')
      linear.setAttribute('ang','0')
      linear.setAttribute('scaled','0')
      style.replaceChild(grad,fill)
      written++
    }
    if(written!==opts.gradients.size)throw Error('渐变形状与图层不匹配')
  }

  if(opts.link){
    const shapes=all('p:sp')
    const title=shapes.find(sp=>text(sp).includes(opts.title))??shapes[0]
    const nv=title?.getElementsByTagName('p:cNvPr').item(0) as XmlElement|null
    if(!nv)throw Error('此页没有可链接的标题或图片，或链接无效')
    const link=doc.createElement('a:hlinkClick')
    link.setAttribute('xmlns:r',NS.r)
    link.setAttribute('r:id','coachLink')
    nv.appendChild(link)
  }

  for(const stale of [...all('p:transition'),...all('p:timing')])stale.parentNode?.removeChild(stale)
  const anchor=all('p:clrMapOvr')[0]
  if(!anchor)throw Error('幻灯片缺少 clrMapOvr，无法写入转场或动画')
  const trailing=all('p:extLst').find(el=>el.parentNode===sld)??null
  const insert=(fragment:string)=>{
    const holder=new DOMParser().parseFromString('<w xmlns:p="'+NS.p+'" xmlns:a="'+NS.a+'" xmlns:r="'+NS.r+'">'+fragment+'</w>','application/xml')
    sld.insertBefore(doc.importNode(holder.documentElement!.firstChild!,true),trailing)
  }

  if(opts.transition)insert('<p:transition spd="med">'+transitions[opts.transition].xml+'</p:transition>')
  const resolved:ResolvedAnimation[]=[]
  const missing:string[]=[]
  for(const a of opts.animations??[]){
    const spid=nameToId.get('coach-'+a.target)
    if(!spid){missing.push(a.target);continue}
    const info=opts.charts?.get(a.target)
    const build=info&&a.build&&a.build!=='focus'&&a.build!=='one'&&phase(a.effect)===0?a.build:undefined
    const steps=info&&build?info[build]:1
    for(let i=0;i<steps;i++){
      const part=build==='category'&&info?.reverse?steps-1-i:i
      const effect:ResolvedAnimation={spid,effect:a.effect,trigger:i?'click':a.trigger??'click',direction:a.direction,
        duration:a.duration??.5,delay:a.delay,repeat:a.repeat,isChart:a.target.startsWith('chart-'),build,part:build?part:undefined}
      resolved.push(effect)
      if(info?.pieces&&phase(a.effect)!==1){
        const focus=a.build==='focus'&&phase(a.effect)===0
        let clicked=false
        const pieces=info.pieces.map((piece,k)=>({piece,k,late:focus&&piece.role==='chartFocus'}))
        for(const {piece,k,late} of pieces.sort((a,b)=>Number(a.late)-Number(b.late))){
          const at=build==='category'?piece.categoryIndex:build==='series'?piece.seriesIndex:0
          if((at??0)!==i)continue
          const key=nameToId.get('coach-'+a.target+'-key-'+k)
          if(!key)continue
          resolved.push({spid:key,effect:phase(a.effect)===2?'fadeOut':'fade',duration:effect.duration,trigger:late&&!clicked?'click':'with',delay:a.delay})
          if(late)clicked=true
        }
      }
      info?.keyRows.forEach((row,k)=>{
        if(build==='category'?row!==i:i!==0)return
        const key=nameToId.get('coach-'+a.target+'-key-'+k)
        if(key&&!['spin','pulse','blink'].includes(a.effect))resolved.push({spid:key,effect:phase(a.effect)===2?'fadeOut':'fade',duration:effect.duration,trigger:'with',delay:a.delay})
      })
    }
  }
  if(missing.length)throw Error('动画目标已变化：'+missing.join('、')+'，请重新选择元素')
  if(opts.legacyAppear){
    const target=all('p:sp').filter(sp=>text(sp)&&!/^\d+$/.test(text(sp))).at(-1)
    const spid=target?(target.getElementsByTagName('p:cNvPr').item(0) as XmlElement|null)?.getAttribute('id'):null
    if(!spid)throw Error('此页没有可应用动画的对象')
    resolved.push({spid,effect:'appear',trigger:'click',duration:.5})
  }
  if(resolved.length)insert(timingXml(resolved))
  return new XMLSerializer().serializeToString(doc)
}
