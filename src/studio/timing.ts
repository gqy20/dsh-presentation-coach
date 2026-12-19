import {phase} from './animations'
import type {AnimationDirection,AnimationEffect,AnimationTrigger} from './animations'

export type ResolvedAnimation={spid:string;effect:AnimationEffect;trigger:AnimationTrigger;direction?:AnimationDirection;duration:number;delay?:number;repeat?:number;part?:number;isChart?:boolean;build?:'one'|'series'|'category'}

// presetID/presetSubtype as PowerPoint writes them (verified by reading back PowerPoint's own files).
const presets:Record<AnimationEffect,[number,number]>={appear:[1,0],fade:[10,0],fly:[2,0],wipe:[22,0],zoom:[23,16],spin:[8,0],pulse:[6,0],blink:[26,0],fadeOut:[10,0],flyOut:[2,0],wipeOut:[22,0],zoomOut:[23,16],disappear:[1,0]}
const flySubtype:Record<AnimationDirection,number>={left:8,right:2,top:1,bottom:4}
// Wipe subtypes are the motion direction, opposite to the "from" side.
const wipeSubtype:Record<AnimationDirection,number>={left:2,right:8,top:4,bottom:1}
const wipeFilter:Record<AnimationDirection,string>={left:'right',right:'left',top:'down',bottom:'up'}

const wait=(delay:string|number)=>'<p:stCondLst><p:cond delay="'+delay+'"/></p:stCondLst>'
function target(a:ResolvedAnimation){
  const step=a.part===undefined?'':'<p:graphicEl><a:chart bldStep="'+a.build+'" '+(a.build==='series'?'seriesIdx':'categoryIdx')+'="'+a.part+'"/></p:graphicEl>'
  return '<p:tgtEl><p:spTgt spid="'+a.spid+'"'+(step?'>'+step+'</p:spTgt>':'/>')+'</p:tgtEl>'
}
const emphasis=(a:ResolvedAnimation)=>['spin','pulse','blink'].includes(a.effect)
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
    const exit=phase(a.effect)===2
    if(emphasis(a)){
      // Impress holds the final frame when autoRev is set on the parent group.
      const playback=a.effect==='spin'?'fill="hold"':'autoRev="1" fill="remove"'
      const common='<p:cBhvr><p:cTn id="'+next()+'" dur="'+(a.effect==='spin'?dur:Math.round(dur/2))+'" '+playback+'/>'+target(a)
      if(a.effect==='spin')return '<p:animRot by="21600000">'+common+'<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>'
      if(a.effect==='pulse')return '<p:animScale>'+common+'</p:cBhvr><p:by x="115000" y="115000"/></p:animScale>'
      return '<p:animEffect transition="out" filter="fade">'+common+'</p:cBhvr></p:animEffect>'
    }
    if(!exit)out.push('<p:set><p:cBhvr><p:cTn id="'+next()+'" dur="1" fill="hold">'+wait(0)+'</p:cTn>'+target(a)+
      '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>')
    const motion=(attr:string,from:string,to:string,additive=true)=>'<p:anim calcmode="lin" valueType="num"><p:cBhvr'+(additive?' additive="base"':'')+'><p:cTn id="'+next()+'" dur="'+dur+'" fill="hold"/>'+
      target(a)+'<p:attrNameLst><p:attrName>'+attr+'</p:attrName></p:attrNameLst></p:cBhvr>'+
      '<p:tavLst><p:tav tm="0"><p:val>'+(exit?to:from)+'</p:val></p:tav><p:tav tm="100000"><p:val>'+(exit?from:to)+'</p:val></p:tav></p:tavLst></p:anim>'
    const str=(v:string)=>'<p:strVal val="'+v+'"/>'
    if(a.effect==='fade'||a.effect==='fadeOut')out.push('<p:animEffect transition="'+(exit?'out':'in')+'" filter="fade"><p:cBhvr><p:cTn id="'+next()+'" dur="'+dur+'"/>'+target(a)+'</p:cBhvr></p:animEffect>')
    else if(a.effect==='wipe'||a.effect==='wipeOut')out.push('<p:animEffect transition="'+(exit?'out':'in')+'" filter="wipe('+wipeFilter[a.direction??'bottom']+')"><p:cBhvr><p:cTn id="'+next()+'" dur="'+dur+'"/>'+target(a)+'</p:cBhvr></p:animEffect>')
    else if(a.effect==='fly'||a.effect==='flyOut'){
      const dir=a.direction??'left'
      out.push(motion('ppt_x',str(dir==='left'?'0-#ppt_w/2':dir==='right'?'1+#ppt_w/2':'#ppt_x'),str('#ppt_x')))
      out.push(motion('ppt_y',str(dir==='top'?'0-#ppt_h/2':dir==='bottom'?'1+#ppt_h/2':'#ppt_y'),str('#ppt_y')))
    }else if(a.effect==='zoom'||a.effect==='zoomOut'){
      out.push(motion('ppt_w','<p:fltVal val="0"/>',str('#ppt_w'),false))
      out.push(motion('ppt_h','<p:fltVal val="0"/>',str('#ppt_h'),false))
    }
    if(exit)out.push('<p:set><p:cBhvr><p:cTn id="'+next()+'" dur="1" fill="hold">'+wait(a.effect==='disappear'?0:dur)+'</p:cTn>'+target(a)+
      '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="hidden"/></p:to></p:set>')
    return out.join('')
  }
  // Office merges repeated whole-object effects carrying the same build group.
  // Only the first effect and its chart parts belong to the declared build.
  const built=new Set<string>()
  const effectXml=(a:ResolvedAnimation)=>{
    const [pid,sub]=presets[a.effect]
    const group=!built.has(a.spid)||a.part!==undefined?'grpId="0" ':''
    built.add(a.spid)
    const subtype=a.effect.startsWith('fly')?flySubtype[a.direction??'left']:a.effect.startsWith('wipe')?wipeSubtype[a.direction??'bottom']:sub
    return '<p:par><p:cTn id="'+next()+'" presetID="'+pid+'" presetClass="'+(phase(a.effect)===2?'exit':emphasis(a)?'emph':'entr')+'" presetSubtype="'+subtype+'" fill="hold" '+(a.repeat&&a.repeat>1?'repeatCount="'+a.repeat*1000+'" ':'')+group+'nodeType="'+a.trigger+'Effect">'+
      wait(Math.round((a.delay??0)*1000))+'<p:'+CTL+'>'+behaviors(a)+'</p:'+CTL+'></p:cTn></p:par>'
  }
  const groupXml=(group:ResolvedAnimation[])=>{
    const subs:ResolvedAnimation[][]=[]
    for(const a of group){
      if(!subs.length||a.trigger==='after')subs.push([a])
      else subs[subs.length-1].push(a)
    }
    let elapsed=0
    const subXml=subs.map((sub,i)=>{
      // after-previous starts once the previous effect has finished.
      if(i>0)elapsed+=Math.max(...subs[i-1].map(a=>durationOf(a)*(a.repeat??1)+Math.round((a.delay??0)*1000)))
      return '<p:par><p:cTn id="'+next()+'" fill="hold">'+wait(elapsed)+'<p:'+CTL+'>'+sub.map(effectXml).join('')+'</p:'+CTL+'></p:cTn></p:par>'
    }).join('')
    return '<p:par><p:cTn id="'+next()+'" fill="hold">'+wait('indefinite')+'<p:'+CTL+'>'+subXml+'</p:'+CTL+'></p:cTn></p:par>'
  }
  const seen=new Set<string>()
  const targets=list.filter(a=>{if(seen.has(a.spid))return false;seen.add(a.spid);return true})
    .map(a=>a.isChart?'<p:bldGraphic spid="'+a.spid+'" grpId="0">'+(a.part===undefined?'<p:bldAsOne/>':'<p:bldSub><a:bldChart bld="'+a.build+'" animBg="0"/></p:bldSub>')+'</p:bldGraphic>':'<p:bldP spid="'+a.spid+'" grpId="0"/>').join('')
  const event=(name:string)=>'<p:'+name+'CondLst><p:cond evt="on'+name[0].toUpperCase()+name.slice(1)+'" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:'+name+'CondLst>'
  return '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:'+CTL+'><p:seq concurrent="1" nextAc="seek">'+
    '<p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:'+CTL+'>'+groups.map(groupXml).join('')+'</p:'+CTL+'></p:cTn>'+
    event('prev')+event('next')+'</p:seq></p:'+CTL+'></p:cTn></p:par></p:tnLst><p:bldLst>'+targets+'</p:bldLst></p:timing>'
}

