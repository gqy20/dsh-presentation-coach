import {mathjax} from '@mathjax/src/js/mathjax.js'
import {TeX} from '@mathjax/src/js/input/tex.js'
import {SVG} from '@mathjax/src/js/output/svg.js'
import {liteAdaptor} from '@mathjax/src/js/adaptors/liteAdaptor.js'
import {RegisterHTMLHandler} from '@mathjax/src/js/handlers/html.js'
import {MathJaxTexFont} from '@mathjax/mathjax-tex-font/js/svg.js'
import '@mathjax/src/js/input/tex/base/BaseConfiguration.js'
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js'
import {MhchemReplacements} from '@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js'

MhchemReplacements.clear()
MhchemReplacements.set('\\rightleftharpoons',/\\long(?:rightleftharpoons|Rightleftharpoons|Leftrightharpoons)/g)
MhchemReplacements.set('\\leftrightarrows',/\\longleftrightarrows/g)
const adaptor=liteAdaptor()
RegisterHTMLHandler(adaptor)
const input=new TeX({packages:['base','ams','mhchem'],maxBuffer:8192})
const output=new SVG({fontData:MathJaxTexFont,fontCache:'none',linebreaks:{inline:false}})
const engine=mathjax.document('',{InputJax:input,OutputJax:output})

export function renderFormula(tex:string,display:boolean){
  input.reset()
  const node=engine.convert(tex,{display,em:32,ex:16,containerWidth:1152})
  const markup=adaptor.outerHTML(node)
  const error=markup.match(/data-mjx-error="([^"]*)"/)
  if(error)throw Error(error[1].slice(0,120))
  const svg=markup.match(/<svg\b[\s\S]*<\/svg>/)?.[0]?.replace(/ data-latex="[^"]*"/g,'')
  const bounds=svg?.match(/viewBox="([^"]+)"/)?.[1].split(/\s+/).map(Number)
  if(!svg||svg.includes('<mjx-break')||!bounds||!(bounds[2]>0&&bounds[3]>0)||bounds[2]>100000||bounds[3]>16000||svg.length>500000||/<(?:script|image|foreignObject)\b|(?:href|src)=|url\(/i.test(svg))throw Error('公式超出限制或无法绘制')
  return {svg,width:bounds[2]/1000,height:bounds[3]/1000,ascent:-bounds[1]/1000}
}

if(typeof self!=='undefined'&&typeof document==='undefined')self.onmessage=({data})=>{
  try{self.postMessage(renderFormula(data.tex,data.display))}
  catch(error){self.postMessage({error:error instanceof Error?error.message:'公式错误'})}
}
