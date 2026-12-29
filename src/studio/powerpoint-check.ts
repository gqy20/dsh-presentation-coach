export type MediaCheck={videos:number;audios:number;issues:string[]}
export type PowerPointCheck={platform:'darwin'|'win32';media:MediaCheck;pdf:Blob}

// Only the explicit export-review action calls this. Never use for automatic preflight.
export async function verifyPowerPoint(pptx:Blob,signal?:AbortSignal,engine:'Keynote'|'PowerPoint'='PowerPoint'):Promise<PowerPointCheck>{
  if(pptx.size>256*1024*1024)throw Error(`${engine} 静态检查仅支持 256 MB 以内的演示稿`)
  const key=engine.toLowerCase()
  const response=await fetch('/dsh-presentation-coach/workspace/verify-'+key,{
    method:'POST',headers:{'x-presentation-coach':'1','x-coach-static-check':key},body:pptx,signal,
  })
  if(!response.ok)throw Error((await response.json().catch(()=>null))?.error||`${engine} 静态检查失败`)
  const platform=response.headers.get('x-coach-platform')
  const media:MediaCheck=JSON.parse(decodeURIComponent(response.headers.get('x-coach-media')||'null'))
  if((platform!=='darwin'&&platform!=='win32')||!Array.isArray(media?.issues)||response.headers.get('content-type')!=='application/pdf')
    throw Error(`未收到 ${engine} 静态检查结果`)
  return {pdf:await response.blob(),media,platform}
}
