import {promptText} from '../prompts'
import {templates} from './templates'

// Only bundled resources belong in this unauthenticated index.
const topics:Record<string,string>={...promptText.studio.help!}
for(const t of templates)topics[t.id]=JSON.stringify({template:t.id,name:t.name,rules:t.rules,example:{title:t.title,variant:t.variant,body:t.example}})
export const helpTopics=Object.keys(topics)
const groups={
  design:helpTopics.filter(k=>k.includes('.')),
  templates:templates.map(t=>t.id),
  operations:Object.keys(promptText.studio.help!).filter(k=>!k.includes('.')),
}
export function studioHelp(payload:unknown){
  const keys=typeof payload==='string'&&payload.length<=128?[...new Set(payload.trim().split(/[,，、\s]+/))]:[]
  if(!keys.length||keys.length>4||keys.some(key=>!Object.hasOwn(topics,key)))
    return JSON.stringify({topics:helpTopics,max:4,groups,start:'新稿或重设计查 workflow.design，已有稿先查 rules，预览后查 quality.visual。'})
  return keys.map(key=>topics[key]).join('\n')
}
