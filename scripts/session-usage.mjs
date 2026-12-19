import {readFileSync,readdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {parseArgs} from 'node:util'
import {zstdDecompressSync} from 'node:zlib'
import {createHash} from 'node:crypto'

export function* events(buffer){
  let pending=Buffer.alloc(0)
  while(buffer.length){
    const {buffer:chunk,engine}=zstdDecompressSync(buffer,{info:true,maxOutputLength:64*1024*1024})
    if(!engine.bytesWritten)throw Error('无效压缩帧')
    buffer=buffer.subarray(engine.bytesWritten)
    pending=Buffer.concat([pending,chunk])
    let end
    while((end=pending.indexOf(10))!==-1){
      if(end)yield JSON.parse(pending.toString('utf8',0,end))
      pending=pending.subarray(end+1)
    }
  }
  if(pending.length)yield JSON.parse(pending.toString())
}
export const readEvents=(buffer)=>[...events(buffer)]

const counters=()=>({requests:0,input:0,cache:0,output:0,total:0,calls:0,ppt:0,errors:0,expired:0,bundleReads:0,bundleChars:0,
  repeatedBatches:0,savedBatches:0,retryBatches:0,recoveredBatches:0,createAttempts:0,savedCreates:0,postCreateCalls:0,postCreateRequests:0,postCreateTokens:0})
const actions=new Set(['projects','examples','openProject','duplicate','capabilities','elements','audit','preview','styles','rules','templates','open','create','help','status','read','context','outline','edit','propose','batch','export'])
function parse(value){try{return JSON.parse(value)}catch{return null}}

export function analyze(buffer,id){
  const turns=new Map(),tools=new Map(),calls=new Map(),batches=new Set()
  const errorsByCode={}
  const afterSave=new Map()
  let verified=false,resumed=false,missingUsage=0,pendingResumeInput=0
  for(const {type,data,id:header,version} of events(buffer)){
    if(type==='session'){
      if(header!==id||version!==4)throw Error('会话标识或格式不符')
      verified=true
    }
    if(type==='request/header')resumed=data.reason==='resume'
    if(!['assistant/message','tool/call','tool/result'].includes(type))continue
    if(!verified||!Number.isInteger(data.turn))throw Error('缺少会话或轮次')
    if(!turns.has(data.turn))turns.set(data.turn,counters())
    const row=turns.get(data.turn)
    if(type==='assistant/message'){
      row.requests++
      const usage=data.usage
      if(row.savedCreates)afterSave.set(data.turn,{step:data.step,tokens:usage?.totalTokens??0,counted:false})
      if(!usage)missingUsage++
      else{
        const {inputTokens,cacheReadTokens=0,outputTokens,totalTokens}=usage
        if(![inputTokens,cacheReadTokens,outputTokens,totalTokens].every(value=>Number.isSafeInteger(value)&&value>=0))throw Error('用量格式不符')
        row.input+=inputTokens;row.cache+=cacheReadTokens;row.output+=outputTokens;row.total+=totalTokens
        if(resumed)pendingResumeInput+=inputTokens
      }
      resumed=false
    }else if(type==='tool/call'){
      row.calls++
      const ppt=data.name==='ppt_studio'
      const args=ppt?parse(data.arguments):null
      const name=ppt?'ppt.'+(actions.has(args?.action)?args.action:'other'):
        ['read','grep','glob','cordis_inspect','pwsh','read_image'].includes(data.name)?data.name:'other'
      if(!tools.has(name))tools.set(name,{calls:0,resultChars:0,errors:0})
      const tool=tools.get(name)
      tool.calls++
      if(ppt)row.ppt++
      if(name==='ppt.create')row.createAttempts++
      const request=afterSave.get(data.turn)
      if(ppt&&request&&request.step===data.step){
        row.postCreateCalls++
        if(!request.counted){
          row.postCreateRequests++
          row.postCreateTokens+=request.tokens
          request.counted=true
        }
      }
      const bundle=['read','grep','glob'].includes(name)&&/workspace-assets/i.test(data.arguments)
      if(bundle)row.bundleReads++
      if(name==='ppt.batch'&&typeof args.payload==='string'){
        const hash=createHash('sha256').update(args.payload).digest('hex')
        if(batches.has(hash))row.repeatedBatches++
        batches.add(hash)
      }
      const retry=name==='ppt.batch'&&parse(args.payload)?.retry===true
      if(retry)row.retryBatches++
      calls.set(data.callId,{tool,ppt,bundle,name,row,retry})
    }else{
      const call=calls.get(data.message.toolCallId)
      if(!call)continue
      calls.delete(data.message.toolCallId)
      const text=data.message.content.map(block=>block.text??'').join('')
      call.tool.resultChars+=text.length
      if(call.bundle)call.row.bundleChars+=text.length
      const result=call.ppt?parse(text.replace(/^Error:\s*/,'')):null
      if(data.error||/^Error:/.test(text)||result?.code){
        call.tool.errors++
        if(call.ppt){
          call.row.errors++
          const code=typeof result?.code==='string'&&/^[A-Z][A-Z0-9_]{1,47}$/.test(result.code)?result.code:
            /REF_EXPIRED|没有本轮有效的 PPT 引用/.test(text)?'REF_EXPIRED':'UNKNOWN'
          errorsByCode[code]=(errorsByCode[code]??0)+1
          if(code==='REF_EXPIRED')call.row.expired++
        }
      }else if(call.name==='ppt.create'&&(/^已在右栏新建并保存/.test(text)||result?.state==='saved')){
        call.row.savedCreates++
      }else if(call.name==='ppt.batch'&&(/^整批已保存/.test(text)||result?.state==='saved')){
        call.row.savedBatches++
        if(call.retry)call.row.recoveredBatches++
      }
    }
  }
  if(!verified)throw Error('空会话')
  const totals=counters()
  for(const row of turns.values())for(const key in totals)totals[key]+=row[key]
  const rate=(part,total)=>total?Number((100*part/total).toFixed(2)):null
  return {totals,cacheHitPercent:rate(totals.cache,totals.input+totals.cache),pptErrorPercent:rate(totals.errors,totals.ppt),
    errorsByCode,recoveryPercent:rate(totals.recoveredBatches,totals.retryBatches),
    failedTurnTokens:[...turns.values()].reduce((sum,row)=>sum+(row.errors?row.total:0),0),
    resumeInput:pendingResumeInput,missingUsage,pendingTools:calls.size,tools:Object.fromEntries(tools),turns:Object.fromEntries(turns)}
}

function load(root,id){
  if(!/^session-[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id))throw Error('需指定 session-UUID')
  const entries=readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()&&
    readdirSync(join(root,entry.name),{withFileTypes:true}).some(child=>child.isDirectory()&&child.name===id))
  if(entries.length!==1)throw Error('未找到唯一会话')
  return analyze(readFileSync(join(root,entries[0].name,id,'session.v4.jsonl.zstd')),id)
}

if(import.meta.main){
  try{
    const {values,positionals}=parseArgs({args:process.argv.slice(2).filter(arg=>arg!=='--'),allowPositionals:true,
      options:{home:{type:'string'},json:{type:'boolean'},compare:{type:'string'}}})
    if(positionals.length!==1)throw Error('需指定一个会话')
    const root=join(values.home??process.env.DSH_HOME??join(homedir(),'.dsh'),'sessions')
    const report=load(root,positionals[0])
    if(values.compare){
      const baseline=load(root,values.compare)
      report.delta=Object.fromEntries(Object.entries(report.totals).map(([key,value])=>[key,value-baseline.totals[key]]))
    }
    if(values.json)console.log(JSON.stringify(report,null,2))
    else{
      const {tools,turns,...summary}=report
      console.log('会话整体（非插件独占）；errors 仅计 PPT 错误',summary)
      console.table(tools);console.table(turns)
    }
  }catch{
    console.error('无法分析：请检查 session-UUID、DSH_HOME、Node 24 和 v4 日志是否完整。')
    process.exitCode=1
  }
}
