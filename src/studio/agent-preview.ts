import {layout,type Sheet} from './layout'
import {numbers,type Deck} from './model'
import {paintPage} from './pdf-export'
import {reviewPixels} from './visual-review'
import {previewReview} from './preview-review'

// Each immutable draft owns its own results. A new draft invalidates global styles,
// numbering and media together, even if the page object itself is unchanged.
type Tile={sheet:Sheet;canvas:HTMLCanvasElement;png?:string;review?:ReturnType<typeof previewReview>}
let cache=new WeakMap<Deck,Map<string,Tile>>()
if(typeof document!=='undefined')document.fonts?.addEventListener('loadingdone',()=>{cache=new WeakMap()})
function check(valid:()=>boolean){if(!valid())throw Error('预览授权已改变')}
function surface(width:number,height:number){
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  return canvas
}
function encode(canvas:HTMLCanvasElement){
  let current=canvas
  for(;;){
    const png=current.toDataURL('image/png').split(',')[1]
    if(!png)throw Error('预览编码失败')
    if(png.length<2100000)return png
    current=surface(Math.floor(current.width*.8),Math.floor(current.height*.8))
    current.getContext('2d')!.drawImage(canvas,0,0,current.width,current.height)
  }
}
async function render(deck:Deck,n:number,width:number,valid:()=>boolean,section?:string){
  check(valid)
  const tiles=cache.get(deck)??new Map<string,Tile>()
  cache.set(deck,tiles)
  const key=n+'/'+width,hit=tiles.get(key)
  if(hit)return {tile:hit,cacheHits:1}
  const sheet=layout(deck,n-1,section),canvas=surface(width,Math.round(width*9/16))
  const ctx=canvas.getContext('2d')!
  ctx.scale(width/1280,canvas.height/720)
  await paintPage(ctx,sheet)
  check(valid)
  await reviewPixels(n,sheet)
  check(valid)
  const tile:Tile={sheet,canvas}
  if(!sheet.mathPending&&document.fonts?.status!=='loading'){
    tiles.set(key,tile)
    let pixels=0
    for(const [id,t] of [...tiles].reverse()){
      pixels+=t.canvas.width*t.canvas.height
      if(pixels>5000000)tiles.delete(id)
    }
  }
  return {tile,cacheHits:0}
}
export async function pagePreview(deck:Deck,n:number,valid:()=>boolean,review=false){
  const {tile,cacheHits}=await render(deck,n,768,valid)
  check(valid)
  return {sheet:tile.sheet,png:tile.png??=encode(tile.canvas),cacheHits,
    review:review?(tile.review??=previewReview(tile.canvas,tile.sheet)):undefined}
}
export async function overview(deck:Deck,pages:number[],columns:number,valid:()=>boolean){
  const rows=Math.ceil(pages.length/columns),gap=10,label=24
  const width=Math.floor(Math.min(512,2400/columns,(7800/rows-label)*16/9,Math.sqrt(5000000/pages.length)))
  const height=Math.round(width*9/16),sections=numbers(deck)
  const canvas=surface(columns*(width+gap)+gap,rows*(height+label)+gap)
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#20242a';ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.font='600 15px sans-serif';ctx.fillStyle='#fafafa'
  let totalElements=0,totalFindings=0,cacheHits=0
  const overview=[],errors:string[]=[],warnings:string[]=[]
  for(const [i,number] of pages.entries()){
    const {tile,cacheHits:hits}=await render(deck,number,width,valid,sections[number-1])
    const {sheet}=tile,x=gap+(i%columns)*(width+gap),y=Math.floor(i/columns)*(height+label)
    ctx.fillText(String(number),x,y+18);ctx.drawImage(tile.canvas,x,y+label)
    cacheHits+=hits;totalElements+=sheet.items.length;totalFindings+=sheet.findings.length
    overview.push({number,errors:sheet.errors.length,warnings:sheet.warnings.length,findings:sheet.findings.length})
    for(const issue of sheet.errors)if(errors.length<12)errors.push(`${number} · ${issue}`)
    for(const issue of sheet.warnings)if(warnings.length<12)warnings.push(`${number} · ${issue}`)
    if(!hits&&i%3===2)await new Promise(resolve=>setTimeout(resolve,0))
  }
  check(valid)
  return {png:encode(canvas),overview,totalElements,totalFindings,cacheHits,errors,warnings}
}
