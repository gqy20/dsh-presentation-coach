import type {Design} from './design'
import type {Run} from './geometry'

export const citationFormats={
  journal:'作者、期刊、年份',year:'作者、年份',short:'作者、期刊缩写、年份',
  figure:'作者、年份、图号',custom:'自定义'
}
export type Reference={source:string;author:string;year:string;journal:string;short?:string;doi?:string}
export type CitationDesign={
  references?:Reference[]
  citationFormat?:keyof typeof citationFormats
  citationTemplate?:string
}
export const defaultTemplate='{author}, {journal}, {year}'
const token=/\{(author|journal|short|year|figure)\}/g
function label(v:unknown,max=120){
  return typeof v==='string'&&v.length<=max&&v.trim()!==''&&!/[\r\n<>]/.test(v)
}
export function validateCitations(d:CitationDesign){
  if(d.citationFormat!==undefined&&(typeof d.citationFormat!=='string'||!Object.hasOwn(citationFormats,d.citationFormat)))throw Error('未知文献引用格式')
  const template=d.citationTemplate
  if(template!==undefined&&(!label(template)||/[{}]/.test(template.replace(token,''))))throw Error('引用模板仅支持 {author} {journal} {short} {year} {figure}')
  if(d.references===undefined)return
  if(!Array.isArray(d.references)||d.references.length>100)throw Error('请提供最多 100 条文献')
  const seen=new Set<string>()
  for(const r of d.references){
    if(!r||typeof r!=='object'||Object.keys(r).some(k=>!['source','author','journal','short','year','doi'].includes(k))||
      !label(r.source,500)||!label(r.author)||!label(r.journal)||typeof r.year!=='string'||!/^\d{4}[a-z]?$/.test(r.year)||
      (r.short!==undefined&&!label(r.short))||(r.doi!==undefined&&(!label(r.doi,240)||!/^10\.\d{4,9}\/\S+$/i.test(r.doi))))throw Error('文献须提供来源、作者、期刊与四位年份，DOI 只填编号')
    if(seen.has(r.source.trim()))throw Error('文献来源重复')
    seen.add(r.source.trim())
  }
}

export function citation(d:Design,source:string,figure?:string){
  const ref=d.references?.find(r=>r.source.trim()===source)
  if(!ref)return {value:source,runs:undefined}
  const format=d.citationFormat??'journal'
  const pattern={
    journal:defaultTemplate,short:'{author}, {short}, {year}',year:'{author}, {year}',
    figure:'{author}, {year}'+(figure?', {figure}':''),custom:d.citationTemplate??defaultTemplate
  }[format]
  const values={...ref,short:ref.short||ref.journal,figure:figure??''}
  const runs:Run[]=[]
  let start=0
  for(const m of pattern.matchAll(token)){
    const key=m[1] as keyof typeof values
    if(m.index>start)runs.push({text:pattern.slice(start,m.index),bold:false})
    const italic=key==='journal'||key==='short'
    runs.push({text:values[key]??'',bold:false,italic,...(italic&&ref.doi&&{doi:ref.doi})})
    start=m.index+m[0].length
  }
  if(start<pattern.length)runs.push({text:pattern.slice(start),bold:false})
  return {value:runs.map(r=>r.text).join(''),runs}
}
