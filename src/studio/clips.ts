import type {Picture} from './model'

export function clipType(ref:string){
  if(typeof ref!=='string'||!/^assets\/[\w\p{L} .-]+\.(mp4|mp3)$/iu.test(ref)||ref.length>200)throw Error('音视频须为 assets/ 下的 MP4 或 MP3 文件')
  return /\.mp4$/i.test(ref)?'video/mp4':'audio/mpeg'
}
export function clipData(ref:string,bytes:string):Picture{
  const mime=clipType(ref)
  if(!bytes||bytes.length>24e6||!/^[\da-zA-Z+/]+={0,2}$/.test(bytes))throw Error('音视频无效或超过 18 MB')
  const head=atob(bytes.slice(0,16))
  if(mime==='video/mp4'?head.slice(4,8)!=='ftyp':!head.startsWith('ID3')&&!(head.charCodeAt(0)===255&&(head.charCodeAt(1)&224)===224))throw Error('音视频内容与扩展名不符')
  return {data:'data:'+mime+';base64,'+bytes,ratio:1}
}
export async function readClip(file:File){
  if(file.size>18e6)throw Error('音视频不能超过 18 MB')
  const bytes=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(reader.error)
    reader.onload=()=>resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(file)
  })
  return clipData('assets/'+file.name.split('/').pop(),bytes)
}
