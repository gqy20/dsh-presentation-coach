import type {Deck,Picture,Project} from './model'

const hashes=new WeakMap<Picture,Promise<string>>()
export function assetId(pic:Picture){
  let id=hashes.get(pic)
  if(!id){
    id=crypto.subtle.digest('SHA-256',new TextEncoder().encode(pic.data)).then(bytes=>
      Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join(''))
    hashes.set(pic,id)
  }
  return id
}
export function mapPictures(deck:Deck,convert:(picture:Picture)=>Picture):Deck{
  const assets=deck.assets&&Object.fromEntries(Object.entries(deck.assets).map(([key,value])=>[key,convert(value)]))
  return {...deck,assets,pages:deck.pages.map(page=>page.picture?{...page,picture:convert(page.picture)}:page)}
}
export function mapProject(project:Project,convert:(deck:Deck)=>Deck){
  return {...project,draft:convert(project.draft),versions:project.versions.map(version=>({...version,deck:convert(version.deck)}))}
}
function visitPictures(project:Project,visit:(pic:Picture)=>void){
  const scan=(deck:Deck)=>{
    for(const p of deck.pages)if(p.picture)visit(p.picture)
    if(deck.assets)for(const pic of Object.values(deck.assets))visit(pic)
  }
  scan(project.draft)
  for(const version of project.versions)scan(version.deck)
}
export async function separate(project:Project){
  const pictures=new Set<Picture>()
  visitPictures(project,pic=>pictures.add(pic))
  const records=new Map<string,string>(),refs=new Map<Picture,Picture>()
  for(const pic of pictures){
    const data='studio:asset:'+await assetId(pic)
    records.set(data,pic.data)
    refs.set(pic,{data,ratio:pic.ratio})
  }
  return {records,project:mapProject(project,deck=>mapPictures(deck,pic=>refs.get(pic)!))}
}
export async function hydrate(project:Project,read:(key:string)=>Promise<string|undefined>){
  const records=new Map<string,string>()
  visitPictures(project,pic=>{
    if(/^studio:asset:[a-f0-9]{64}$/.test(pic.data))records.set(pic.data,'')
  })
  await Promise.all([...records.keys()].map(async key=>{
    const data=await read(key)
    if(!data)throw Error('项目素材缺失，请恢复源稿包或 JSON 备份')
    records.set(key,data)
  }))
  return mapProject(project,deck=>mapPictures(deck,pic=>{
    const data=records.get(pic.data)
    if(!data)return pic
    const picture={...pic,data}
    hashes.set(picture,Promise.resolve(pic.data.slice('studio:asset:'.length)))
    return picture
  }))
}
