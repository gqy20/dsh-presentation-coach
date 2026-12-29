import {assetId} from './assets'
import {imageRefs,type CanvasItem} from './canvas'
import {wrap} from './geometry'
import {measure} from './measure'
import {maxPages,type Deck,type Page,type Picture} from './model'
import {prune,referenced} from './project-files'
import {frameTime,type ReadingFrame} from './ReadingFrames'

export type ReadingEdit={
  mode:'original'|'append'|'replace';title:string;text:string;image?:string;frames:ReadingFrame[]
  base:string;media?:string
}
export type Edits=Map<string,ReadingEdit>
type Stamp={base:string;media?:string}
export type Stamps=Map<string,Stamp>
export const mediaMode=(p:Page)=>p.clip?'replace':'original'
export const emptyEdit=(page:Page,stamp:Stamp):ReadingEdit=>({...stamp,mode:mediaMode(page),title:'',text:'',frames:[]})

// Keep only digests of the source page and assets. The local reading draft must
// never contain unselected speaker notes, hidden slides or a copy of the deck.
export async function readingStamps(deck:Deck):Promise<Stamps>{
  const result:Stamps=new Map()
  for(const page of deck.pages){
    if(page.hidden)continue
    const refs=referenced({...deck,pages:[page]})
    const assets=[]
    for(const ref of refs){
      const pic=deck.assets?.[ref]
      assets.push([ref,pic&&await assetId(pic),pic?.ratio])
    }
    const picture=page.picture&&[await assetId(page.picture),page.picture.ratio]
    const data=JSON.stringify([{...page,picture},assets,deck.design,deck.theme,deck.defaultFont,deck.defaultGap,deck.footer])
    const clip=page.clip&&deck.assets?.[page.clip]
    result.set(page.id,{base:await assetId({data,ratio:1}),media:clip?await assetId(clip):undefined})
  }
  return result
}

export function sourceImages(deck:Deck,page:Page){
  const refs=page.canvas?.mode==='free'?imageRefs(page.canvas):[...page.course?.images.filter(i=>i.role==='figure').map(i=>i.ref)??[],...imageRefs(page.canvas)]
  const images=new Map<string,Picture>()
  if(page.picture&&page.canvas?.mode!=='free')images.set('picture',page.picture)
  for(const ref of refs){
    const pic=deck.assets?.[ref]
    if(pic?.data.startsWith('data:image/'))images.set('ref:'+ref,pic)
  }
  return images
}

function rows(text:string,width:number,size:number,font:string,bold=false){
  const length=(s:string)=>measure(s,size,font,bold)
  const lines=text.replace(/\t/g,' ').split(/\r?\n/).flatMap(t=>wrap(t,width-size*1.25,size,length))
  if(lines.some(t=>length(t)>width))throw Error('单个词或网址过长，请手动换行')
  return lines
}

function readingPage(deck:Deck,source:Page,edit:ReadingEdit,id:string,assets:Record<string,Picture>){
  const title=edit.title.trim()||source.title.trim(),body=edit.text.trim()
  if(!title)throw Error('请填写阅读标题')
  const visual=deck.design?.visual,palette=visual?.palette
  const face=visual?.typography?.display??'Songti SC',font=visual?.typography?.body??'PingFang SC'
  const dark=!!(palette?.background&&palette?.text),background=dark?palette!.background!:'FAFAF7'
  const color=dark?palette!.text!:'193E34',accent=dark?palette?.highlight??color:'306453'
  const items:CanvasItem[]=[]
  const images:{pic:Picture;caption?:string}[]=[]
  if(source.clip){
    for(const frame of edit.frames){
      if(!source.clip.match(/\.mp4$/i)||!/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(frame.data)||!Number.isFinite(frame.seconds)||frame.seconds<0||!Number.isFinite(frame.ratio)||frame.ratio<=0||images.length>=3)throw Error('视频帧不可用，请重新选帧')
      images.push({pic:{data:frame.data,ratio:frame.ratio},caption:frameTime(frame.seconds)})
    }
  }else if(edit.image){
    const pic=sourceImages(deck,source).get(edit.image)
    if(!pic)throw Error('原图已变化，请重新选择')
    images.push({pic})
  }
  if(!body&&!images.length)throw Error(source.clip?'请补充媒体说明或选取视频帧':'请填写阅读说明或选图')
  const headings=rows(title,1152,46,face,true)
  if(headings.length>2)throw Error('阅读标题超过两行，请缩短')
  headings.forEach((text,i)=>items.push({kind:'text',id:`title-${i}`,role:'title',text,color,font:face,bold:true,x:64,y:42+i*62,w:1152,h:60,size:46}))
  const top=64+headings.length*62,available=664-top
  const side=images.length===1&&!!body,wide=images.length>1
  const width=side?488:1152,size=wide?27:30,pitch=wide?40:46
  const lines=rows(body,width,size,font)
  const lineHeight=lines.length*pitch
  if(lineHeight>available-(wide?254:0))throw Error('说明超出一页，请精简或减少换行')
  const y=wide?664-lineHeight:top+(available-lineHeight)/2
  lines.forEach((text,i)=>items.push({kind:'text',id:`body-${i}`,role:'body',text,color,font,x:side?728:64,y:y+i*pitch,w:width,h:pitch-4,size}))
  images.forEach(({pic,caption},i)=>{
    const w=side?620:(1152-24*(images.length-1))/images.length,x=64+i*(w+24)
    const room=available-(wide?lineHeight+24:0)-(caption?46:0)
    const h=Math.min(room,w/pic.ratio),start=top+(room-h)/2
    const extension=pic.data.startsWith('data:image/png')?'png':pic.data.startsWith('data:image/svg+xml')?'svg':pic.data.startsWith('data:image/gif')?'gif':'jpg'
    let ref=edit.image?.startsWith('ref:')&&!source.clip?edit.image.slice(4):''
    if(!ref){
      let k=0
      do{ref=`assets/reading-${id}-${i}-${k++}.${extension}`}while(Object.hasOwn(assets,ref))
      assets[ref]=pic
    }
    items.push({kind:'image',id:`image-${i}`,role:'figure',ref,x,y:start,w,h:Math.max(1,h),fit:'contain'})
    if(caption)items.push({kind:'text',id:`time-${i}`,role:'time',text:caption,font,color:accent,x,y:start+h+8,w,h:32,size:22,align:'center'})
  })
  const page:Page={id,title,body,notes:'',layout:'points',source:source.source,seconds:source.seconds,
    section:source.section,group:source.group??source.id,canvas:{mode:'free',background,items}}
  if(edit.mode==='replace'){page.chapter=source.chapter;page.sectionName=source.sectionName}
  return page
}

// A row maps to either the untouched native page, a new reading page or both.
// Invalid pages still get a source preview, but cannot be exported.
export function readingEdition(deck:Deck,edits:Edits,stamps:Stamps){
  const pages:Page[]=[],assets={...deck.assets},used=new Set(deck.pages.map(p=>p.id))
  const rows:{source:Page;number:number;index:number;issue?:string;stale:boolean}[]=[]
  deck.pages.forEach((source,i)=>{
    if(source.hidden)return
    const stamp=stamps.get(source.id)!,edit=edits.get(source.id)??emptyEdit(source,stamp)
    const stale=edit.base!==stamp.base
    let issue=stale?'演讲版已更新，请复核阅读内容':undefined
    const original={...source,notes:'',animations:undefined,effect:undefined,clip:undefined}
    if(edit.mode==='original'&&!source.clip)pages.push(original)
    else{
      const start=pages.length
      if(edit.mode==='append'&&!source.clip)pages.push(original)
      try{
        if(source.clip&&edit.mode!=='replace')throw Error('原页已换为媒体，请改用图文')
        if(edit.frames.length&&(!source.clip||!stamp.media||edit.media!==stamp.media))throw Error('视频已变化，请清除旧帧后重新选择')
        let id=source.id
        if(edit.mode==='append'){
          let k=0
          do{id='read-'+source.id.slice(0,64)+'-'+k++}while(used.has(id))
          used.add(id)
        }
        pages.push(readingPage(deck,source,edit,id,assets))
      }catch(e){
        issue=e instanceof Error?e.message:'请检查图文内容'
        if(pages.length===start)pages.push(original)
      }
    }
    rows.push({source,number:i+1,index:pages.length-1,issue,stale})
  })
  const error=pages.length>maxPages?`阅读版超过 ${maxPages} 页，请减少追加页`:!pages.length?'没有可导出的可见页':undefined
  const edition=prune({...deck,name:deck.name.slice(0,115)+' 阅读版',pages,assets})
  return {edition,rows,error,ready:!error&&!rows.some(row=>row.issue)}
}
