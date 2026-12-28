import {open,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {stats} from './call-analysis'

type Group={operation:string;pages:number;mode:string;versions:Map<string,number[]>}
export async function performanceHistory(home=process.env.DSH_HOME||join(homedir(),'.dsh')){
  const folder=join(home,'talk-lab','performance')
  const files=(await readdir(folder,{withFileTypes:true})).filter(f=>f.isFile()&&/^perf-\d{4}-\d\d-\d\d(?:\.[1-3])?\.jsonl$/.test(f.name))
    .map(f=>f.name).sort((a,b)=>b.slice(0,15).localeCompare(a.slice(0,15))||(Number(a[16])||0)-(Number(b[16])||0))
  const groups=new Map<string,Group>()
  // Limit each explicit diagnostic query to the latest 2 MiB of our own performance logs.
  let remaining=2*1024*1024
  for(const name of files.slice(0,8)){
    if(!remaining)break
    const file=await open(join(folder,name),'r')
    try{
      const {size}=await file.stat(),offset=Math.max(0,size-remaining)
      const buffer=Buffer.alloc(size-offset)
      const {bytesRead}=await file.read(buffer,0,buffer.length,offset)
      remaining-=bytesRead
      const lines=buffer.toString('utf8',0,bytesRead).split('\n')
      if(offset)lines.shift()
      for(const line of lines.reverse()){
        let row
        try{row=JSON.parse(line)}catch{continue}
        if(!row||row.success!==true||!['save','batch','preview','layout','export.pptx','export.pdf','export.both'].includes(row.operation)||
          !Number.isInteger(row.pages)||row.pages<1||row.pages>100||typeof row.build!=='string'||!/^[0-9a-f]{7,40}(?:-dirty)?$/.test(row.build)||
          !Number.isFinite(row.durationMs)||row.durationMs<0||typeof row.projectHash!=='string'||!/^[a-f0-9]{12}$/.test(row.projectHash))continue
        const {operation,pages,build}=row
        const mode=row.cacheHit?'缓存':row.incremental?'增量':row.imageOnly?'图片':'普通'
        const key=[row.projectHash,operation,pages,mode].join('/')
        if(!groups.has(key))groups.set(key,{operation,pages,mode,versions:new Map()})
        const {versions}=groups.get(key)!
        if(!versions.has(build))versions.set(build,[])
        versions.get(build)!.push(row.durationMs)
      }
    }finally{await file.close()}
  }
  return [...groups.values()].filter(g=>g.versions.size>1).slice(0,10).map(({operation,pages,mode,versions})=>({operation,pages,mode,
    versions:[...versions].slice(0,2).map(([build,values])=>({build,count:values.length,medianMs:stats(values).medianMs}))}))
}
