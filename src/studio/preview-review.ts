import type {Sheet} from './layout'
import type {Finding} from './quality'

// A quiet tile may be solid artwork, a dark background or a gradient. Never
// treat it as empty space available for text. Edges describe detail, not gaze.
export function pixelEvidence({width,height,data}:Pick<ImageData,'width'|'height'|'data'>){
  const size=24,cols=Math.ceil(width/size),rows=Math.ceil(height/size)
  const cells=new Uint16Array(cols*rows),zones=Array<number>(9).fill(0)
  let edges=0
  const delta=(i:number,j:number)=>Math.max(Math.abs(data[i]-data[j]),Math.abs(data[i+1]-data[j+1]),Math.abs(data[i+2]-data[j+2]))
  for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=4){
    if((!x||delta(i,i-4)<24)&&(!y||delta(i,i-4*width)<24))continue
    edges++
    cells[Math.floor(y/size)*cols+Math.floor(x/size)]++
    zones[Math.floor(y*3/height)*3+Math.floor(x*3/width)]++
  }
  let quiet=0
  for(let i=0;i<cells.length;i++){
    const area=Math.min(size,width-i%cols*size)*Math.min(size,height-Math.floor(i/cols)*size)
    if(cells[i]*100<area)quiet+=area
  }
  const pct=(n:number,total:number)=>total?Math.round(n*1000/total)/10:0
  return {size:[width,height],quietAreaPct:pct(quiet,width*height),edgePct:pct(edges,width*height),
    edgeShare3x3Pct:zones.map(n=>pct(n,edges)),
    method:'与左或上邻像素任一色道相差至少 24 算边缘。24×24 像素块内边缘不足 1% 算低细节区，可含纯色图形。九宫格从左到右逐行表示边缘分布，不代表注意力。'}
}

function priorities(findings:Finding[]){
  const seen=new Set<string>(),out=[]
  for(const level of ['error','warning','suggestion'])for(const item of findings){
    if(item.level!==level||seen.has(item.code))continue
    seen.add(item.code)
    out.push({code:item.code,level,element:item.element?.slice(0,96),fix:item.fix.slice(0,120)})
    if(out.length===2)return out
  }
  return out
}

export function previewReview(canvas:HTMLCanvasElement,sheet:Pick<Sheet,'findings'|'items'|'mathPending'|'errors'>){
  const priority=priorities(sheet.findings)
  const evidence={source:'preview-canvas',visualInspection:'待目检。仅为单页静态预览的机器辅助，未验证导出或放映。',priority}
  if(sheet.mathPending)return {...evidence,unavailable:'公式尚未排版完成，请稍后重新预览'}
  const ctx=canvas.getContext('2d')
  if(!ctx)return {...evidence,unavailable:'无法读取预览画布'}
  let pixels:ReturnType<typeof pixelEvidence>
  try{pixels=pixelEvidence(ctx.getImageData(0,0,canvas.width,canvas.height))}
  catch{return {...evidence,unavailable:'无法读取预览像素，请查看预览图'}}
  const checks:string[]=[]
  if(sheet.errors.length)checks.push('先处理 errors 中的版式或内容错误，再复查构图。')
  const {quietAreaPct,edgeShare3x3Pct:shares,edgePct}=pixels
  const peak=Math.max(...shares)
  const zone=['左上','上中','右上','左中','中央','右中','左下','下中','右下'][shares.indexOf(peak)]
  if(!edgePct)checks.push('明显边缘不足 0.05%，核对是否有内容缺失、被覆盖或与背景同色。')
  else if(quietAreaPct<15)checks.push('低细节区不足 15%，缩小查看标题是否混入背景。必要时简化标题附近的纹理或装饰。')
  else if(peak>=55)checks.push(`约 ${peak}% 的边缘位于${zone}，请核对该区域是否对应主要内容，刻意偏置可保留。`)
  else checks.push('缩小查看能否辨认主结论，再按原尺寸核对证据和标注的对应关系。')
  let title=0,body=0
  for(const item of sheet.items){
    if(item.kind!=='text'||!item.value.trim())continue
    if(item.role==='title'||item.origin?.field==='title')title=Math.max(title,item.size)
    else if(item.role==='body'||item.origin?.field==='body')body=Math.max(body,item.size)
  }
  if(title&&body&&title<=body&&checks.length<2)checks.push('标题字号未大于正文，查看位置、字重或颜色能否区分层次。')
  return {...evidence,pixels,...(title&&body&&{layout:{maxTitlePx:title,maxBodyPx:body}}),checks}
}
