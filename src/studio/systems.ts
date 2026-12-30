import type {Visual} from './visual'
import type {Page} from './model'
import type {Paint} from './semantic'

function system(name:string,display:string,margin:number,title:number,seconds:number,colors:string[]){
  const [background,text,secondary,accent,highlight,surface,divider]=colors
  return {name,display,margin,title,seconds,palette:{background,text,secondary,accent,highlight,surface,divider}}
}
const sans='Microsoft YaHei',serif='Songti SC'
export const systems={
  academic:system('Academic',serif,88,42,.45,['FFFFFF','162637','4B6071','184D82','983D24','EDF3F9','BDCAD7']),
  editorial:system('Scientific Editorial',serif,76,46,.55,['FAF8F1','202824','53605A','005D70','B03D27','EBEAE2','C4CCC7']),
  nature:system('Nature-inspired',sans,84,44,.6,['071F1B','FCFFF5','B7D2C6','C5F577','FFA674','14352D','34564B']),
  launch:system('Product Launch',sans,96,52,.65,['101219','FCFCFF','B6BECF','93BFFF','F5B3E0','202330','414757']),
  story:system('Data Storytelling',sans,72,46,.5,['F5F8F7','0B2821','48645D','007452','AB411D','E1EEEA','A8C9BD']),
  minimal:system('Minimal',sans,104,40,.4,['FFFFFF','151515','606060','242424','2259C0','F3F3F3','D2D2D2'])
}
export type SystemId=keyof typeof systems
export function systemFor(visual?:Visual){
  if(!visual?.system||!Object.hasOwn(systems,visual.system))return
  const s=systems[visual.system]
  return {...s,display:visual.typography?.display??s.display,
    margin:Math.max(48,Math.min(160,visual.composition?.margin??s.margin)),
    palette:{...s.palette,...visual.palette,...visual.paint?.palette}}
}
export function systemPaint(visual:Visual|undefined,page:Page):Paint|undefined{
  const s=systemFor(visual)
  // Never recolor a hand-composed canvas or a photograph's contrast mask by default.
  if(!s||page.canvas?.mode==='free'&&!page.canvas.diagram||page.clip||page.course?.kind==='poster')return visual?.paint
  const roles:Paint['roles']={title:{font:s.display},heading:{font:s.display}}
  if(visual?.typography?.body&&!page.font)roles.body={font:visual.typography.body}
  return {palette:s.palette,roles:{...roles,...visual?.paint?.roles}}
}
