// Personal advice for the agent. Keep these values separate from Deck.design.
export const designChoices={
  purpose:{label:'主要用途',options:{talk:'现场演讲',reading:'独立阅读'}},
  weight:{label:'视觉强度',options:{light:'轻盈',balanced:'适中',bold:'鲜明'}},
  density:{label:'信息密度',options:{low:'精简',balanced:'均衡',high:'密集'}}
} as const
export type DesignPreferences={
  [K in keyof typeof designChoices]?:keyof typeof designChoices[K]['options']
}&{notes?:string}

export function normalizeDesignPreferences(value:unknown):DesignPreferences|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return
  const result:Record<string,string>={}
  for(const [key,v] of Object.entries(value)){
    if(typeof v!=='string')return
    if(key==='notes'){
      if(v.length>360||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v))return
      if(v.trim())result.notes=v.trim()
    }else{
      if(!Object.hasOwn(designChoices,key)||!Object.hasOwn(designChoices[key as keyof typeof designChoices].options,v))return
      result[key]=v
    }
  }
  if(Object.keys(result).length)return result
}
