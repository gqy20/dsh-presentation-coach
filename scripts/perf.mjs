import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {parseArgs} from 'node:util'
import {createHash} from 'node:crypto'
const {positionals:[mode,...files],values}=parseArgs({args:process.argv.slice(2).filter(arg=>arg!=='--'),allowPositionals:true,options:{
  home:{type:'string'},build:{type:'string'},project:{type:'string'},operation:{type:'string'},threshold:{type:'string'},last:{type:'string'}
}})
const root=join(values.home??process.env.DSH_HOME??'.build-tmp/perf','talk-lab')
const dir=join(root,'performance'), bench=join(root,'benchmarks')
const read=file=>JSON.parse(readFileSync(file,'utf8'))
const save=(folder,name,result)=>{
  mkdirSync(folder,{recursive:true})
  const path=join(folder,name+'.json')
  writeFileSync(path,JSON.stringify(result,null,2)+'\n')
  console.log(path)
}
function aggregate(rows){
  const groups=new Map()
  for(const row of rows){
    const key=[row.build,row.operation,row.pages??'-',row.cacheHit?'cached':row.incremental?'incremental':'normal',row.imageOnly?'image':''].join('/')
    if(!groups.has(key))groups.set(key,[])
    groups.get(key).push(row)
  }
  return [...groups].map(([key,events])=>{
    const times=events.filter(e=>e.success).map(e=>e.durationMs).sort((a,b)=>a-b)
    const q=p=>times[Math.ceil(times.length*p)-1]
    return {key,count:events.length,failed:events.length-times.length,p50:q(.5),p95:q(.95),
      mean:times.length?+(times.reduce((a,b)=>a+b,0)/times.length).toFixed(2):null}
  })
}
if(mode==='show'||mode==='summary'){
  const days=new Map(), rows=[]
  for(const name of (existsSync(dir)?readdirSync(dir):[]).sort()){
    const date=name.match(/^perf-(\d{4}-\d\d-\d\d)(?:\.\d)?\.jsonl$/)?.[1]
    if(!date)continue
    if(!days.has(date))days.set(date,[])
    for(const line of readFileSync(join(dir,name),'utf8').split('\n')){
      if(!line.trim())continue
      try{
        const e=JSON.parse(line)
        if(e.schemaVersion!==1||!Number.isFinite(e.durationMs))continue
        days.get(date).push(e)
        if((!values.project||values.project===e.projectHash)&&(!values.build||values.build===e.build)&&
          (!values.operation||values.operation===e.operation))rows.push(e)
      }catch{console.warn('Skipped incomplete record',name)}
    }
  }
  if(mode==='show')for(const row of rows.sort((a,b)=>a.at.localeCompare(b.at)).slice(-Number(values.last??100)))console.log(JSON.stringify(row))
  else{
    for(const [day,events] of days)save(join(dir,'daily'),day,aggregate(events))
    console.table(aggregate(rows))
  }
}else if(mode==='bench'){
  const {renderPptx}=await import('../workspace-assets/studio.js')
  const samples=[]
  const fixtures=files.length?files.map(read):[29,45].map(n=>({theme:'jade',name:'Benchmark',pages:Array.from({length:n},(_,i)=>({
    id:'p'+i,title:'Slide '+i,body:'Data\nAnalysis\nResults',notes:'Notes',seconds:60,layout:'points',source:''
  }))}))
  for(const deck of fixtures){
    const id=createHash('sha256').update(JSON.stringify(deck)).digest('hex').slice(0,16)
    const times=[]
    const repeats=files.length?3:11
    for(let i=0;i<=repeats;i++){
      const t=performance.now()
      const bytes=await renderPptx(deck)
      if(!bytes.byteLength)throw Error('Empty export')
      if(i)times.push(+(performance.now()-t).toFixed(2))
    }
    samples.push({id,pages:deck.pages.length,times,median:[...times].sort((a,b)=>a-b)[Math.floor(repeats/2)]})
  }
  const build=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()+
    (execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim()?'-dirty':'')
  save(bench,build+'-'+Date.now(),{schemaVersion:1,build,at:new Date().toISOString(),node:process.version,samples})
  console.table(samples)
}else if(mode==='compare'||mode==='check'){
  if(files.length!==2)throw Error('需要两份 perf:bench 报告路径')
  const [before,after]=files.map(read)
  const limit=Number(values.threshold??20)
  if(!Number.isFinite(limit)||limit<0||!before.samples.length)throw Error('无效阈值或基线')
  for(const sample of before.samples){
    const current=after.samples.find(s=>s.id===sample.id)
    if(!current||!(current.median>0)||!(sample.median>0))throw Error('缺少相同测试样本')
    const delta=(current.median/sample.median-1)*100
    console.log(sample.id,sample.pages,'pages',sample.median,'->',current.median,'ms',delta.toFixed(1)+'%')
    if(mode==='check'&&delta>limit)process.exitCode=1
  }
}else throw Error('Unknown performance command')
