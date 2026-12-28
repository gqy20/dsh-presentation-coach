// Share immutable raster data between pixel review, preview and PDF rendering.
// Keep the source and estimated RGBA footprint bounded, including in-flight keys.
const cache=new Map<string,{image:Promise<HTMLImageElement>;bytes:number}>()
let bytes=0
function trim(){
  while(cache.size>16||bytes>48*1024*1024){
    const [key,entry]=cache.entries().next().value!
    bytes-=entry.bytes
    cache.delete(key)
  }
}
async function load(data:string){
  const image=new Image()
  image.src=data
  await image.decode()
  return image
}
export function decodedImage(data:string){
  if(data.length>6*1024*1024||!/^data:image\/(jpeg|png);base64,/.test(data))return load(data)
  const hit=cache.get(data)
  if(hit){cache.delete(data);cache.set(data,hit);return hit.image}
  const entry={image:load(data),bytes:data.length*2}
  cache.set(data,entry)
  bytes+=entry.bytes
  trim()
  entry.image.then(image=>{
    if(cache.get(data)!==entry)return
    const pixels=image.naturalWidth*image.naturalHeight*4
    if(pixels>24*1024*1024){bytes-=entry.bytes;cache.delete(data);return}
    entry.bytes+=pixels
    bytes+=pixels
    trim()
  },()=>{
    if(cache.get(data)===entry){bytes-=entry.bytes;cache.delete(data)}
  })
  return entry.image
}
