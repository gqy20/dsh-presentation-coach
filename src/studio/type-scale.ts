// Public sizes and distances are in PowerPoint points. Layout uses CSS pixels.
export const px=(pt:number)=>pt/.75
export const pt=(pixels:number)=>Math.round(pixels*75)/100
export const defenseV1={
  version:1,coverTitle:40,coverSubtitle:28,closing:60,agenda:60,chapter:44,entry:32,
  title:24,heading:22,body:20,caption:18,pageNumber:13.5,coverMargin:39,captionGap:7.5,
  lineHeight:1.4,minBody:20,minCaption:18,minTable:18
} as const
export type Scale=Partial<Record<keyof typeof defenseV1,number>>
export function checkScale(input:Scale){
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('字号配置须为对象')
  for(const [key,value] of Object.entries(input)){
    const [min,max]=key==='version'?[1,1]:key==='lineHeight'?[1.3,2]:
      key==='coverMargin'?[0,120]:key==='captionGap'?[0,40]:
      ['agenda','chapter','closing','coverTitle'].includes(key)?[18,80]:
      key==='pageNumber'?[9,20]:key==='title'?[16,28]:[12,36]
    if(!Object.hasOwn(defenseV1,key)||!Number.isFinite(value)||value<min||value>max)
      throw Error('无效排版参数 '+key+'，范围 '+min+'–'+max)
  }
}
export function scaleOf(scale?:Scale){return {...defenseV1,...scale}}
