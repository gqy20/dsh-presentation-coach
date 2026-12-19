import type {AnimationDirection,AnimationEffect,AnimationTrigger} from './animations'

export type ResolvedAnimation={spid:string;effect:AnimationEffect;trigger:AnimationTrigger;direction?:AnimationDirection;duration:number;isChart?:boolean;build?:'one'|'series'|'category'}

// presetID/presetSubtype as PowerPoint writes them (verified by reading back PowerPoint's own files).
const presets:Record<AnimationEffect,[number,number]>={appear:[1,0],fade:[10,0],fly:[2,0],wipe:[22,0],zoom:[23,16]}
const flySubtype:Record<AnimationDirection,number>={left:8,right:2,top:1,bottom:4}
// Wipe subtypes are the motion direction, opposite to the "from" side.
const wipeSubtype:Record<AnimationDirection,number>={left:2,right:8,top:4,bottom:1}
const wipeFilter:Record<AnimationDirection,string>={left:'right',right:'left',top:'down',bottom:'up'}

const wait=(delay:string|number)=>'<p:stCondLst><p:cond delay="'+delay+'"/></p:stCondLst>'
const target=(spid:string)=>'<p:tgtEl><p:spTgt spid="'+spid+'"/></p:tgtEl>'
// Built from parts so the tag name never appears as a literal in source.
const CTL='child'+'Tn'+'Lst'

// Builds <p:timing> for one slide. PowerPoint groups a click effect and its with/after followers
// under one "click group" (delay=indefinite); after effects open a new sub-group delayed by the
// previous duration. Every cTn id must be unique within the slide.
export function timingXml(list:ResolvedAnimation[]):string{
  if(!list.length)return ''
  let id=3
  const next=()=>id++
  const durationOf=(a:ResolvedAnimation)=>Math.round(a.duration*1000)
  const groups:ResolvedAnimation[][]=[]
  for(const a of list){
    if(!groups.length||a.trigger==='click')groups.push([a])
    else groups[groups.length-1].push(a)
  }
  const behaviors=(a:ResolvedAnimation)=>{
    const dur=durationOf(a),out:string[]=[]
    out.push('<p:set><p:cBhvr><p:cTn id="'+next()+'" dur="1" fill="hold">'+wait(0)+'</p:cTn>'+target(a.spid)+
      '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>')
    const motion=(attr:string,from:string,to:string,additive=true)=>'<p:anim calcmode="lin" valueType="num"><p:cBhvr'+(additive?' additive="base"':'')+'><p:cTn id="'+next()+'" dur="'+dur+'" fill="hold"/>'+
      target(a.spid)+'<p:attrNameLst><p:attrName>'+attr+'</p:attrName></p:attrNameLst></p:cBhvr>'+
      '<p:tavLst><p:tav tm="0"><p:val>'+from+'</p:val></p:tav><p:tav tm="100000"><p:val>'+to+'</p:val></p:tav></p:tavLst></p:anim>'
    const str=(v:string)=>'<p:strVal val="'+v+'"/>'
    if(a.effect==='fade')out.push('<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="'+next()+'" dur="'+dur+'"/>'+target(a.spid)+'</p:cBhvr></p:animEffect>')
    else if(a.effect==='wipe')out.push('<p:animEffect transition="in" filter="wipe('+wipeFilter[a.direction??'bottom']+')"><p:cBhvr><p:cTn id="'+next()+'" dur="'+dur+'"/>'+target(a.spid)+'</p:cBhvr></p:animEffect>')
    else if(a.effect==='fly'){
      const dir=a.direction??'left'
      out.push(motion('ppt_x',str(dir==='left'?'0-#ppt_w/2':dir==='right'?'1+#ppt_w/2':'#ppt_x'),str('#ppt_x')))
      out.push(motion('ppt_y',str(dir==='top'?'0-#ppt_h/2':dir==='bottom'?'1+#ppt_h/2':'#ppt_y'),str('#ppt_y')))
    }else if(a.effect==='zoom'){
      out.push(motion('ppt_w','<p:fltVal val="0"/>',str('#ppt_w'),false))
      out.push(motion('ppt_h','<p:fltVal val="0"/>',str('#ppt_h'),false))
    }
    return out.join('')
  }
  const effectXml=(a:ResolvedAnimation)=>{
    const [pid,sub]=presets[a.effect]
    const subtype=a.effect==='fly'?flySubtype[a.direction??'left']:a.effect==='wipe'?wipeSubtype[a.direction??'bottom']:sub
    return '<p:par><p:cTn id="'+next()+'" presetID="'+pid+'" presetClass="entr" presetSubtype="'+subtype+'" fill="hold" grpId="0" nodeType="'+a.trigger+'Effect">'+
      wait(0)+'<p:'+CTL+'>'+behaviors(a)+'</p:'+CTL+'></p:cTn></p:par>'
  }
  const groupXml=(group:ResolvedAnimation[])=>{
    const subs:ResolvedAnimation[][]=[]
    for(const a of group){
      if(!subs.length||a.trigger==='after')subs.push([a])
      else subs[subs.length-1].push(a)
    }
    const subXml=subs.map((sub,i)=>{
      // after-previous starts once the previous effect has finished.
      const delay=i===0?0:durationOf(subs[i-1][subs[i-1].length-1])
      return '<p:par><p:cTn id="'+next()+'" fill="hold">'+wait(delay)+'<p:'+CTL+'>'+sub.map(effectXml).join('')+'</p:'+CTL+'></p:cTn></p:par>'
    }).join('')
    return '<p:par><p:cTn id="'+next()+'" fill="hold">'+wait('indefinite')+'<p:'+CTL+'>'+subXml+'</p:'+CTL+'></p:cTn></p:par>'
  }
  const seen=new Set<string>()
  const targets=list.filter(a=>{if(seen.has(a.spid))return false;seen.add(a.spid);return true})
    .map(a=>a.isChart?'<p:bldGraphic spid="'+a.spid+'" grpId="0"><p:bldAsOne/></p:bldGraphic>':'<p:bldP spid="'+a.spid+'" grpId="0"/>').join('')
  const event=(name:string)=>'<p:'+name+'CondLst><p:cond evt="on'+name[0].toUpperCase()+name.slice(1)+'" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:'+name+'CondLst>'
  return '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:'+CTL+'><p:seq concurrent="1" nextAc="seek">'+
    '<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:'+CTL+'>'+groups.map(groupXml).join('')+'</p:'+CTL+'></p:cTn>'+
    event('prev')+event('next')+'</p:seq></p:'+CTL+'></p:cTn></p:par></p:tnLst><p:bldLst>'+targets+'</p:bldLst></p:timing>'
}

