import {readFileSync,statSync,globSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'

const round=value=>Math.round(value*100)/100
const fmt=value=>value==null?'—':Number.isInteger(value)?String(value):value.toFixed(1)
const cell=value=>String(value??'—').replaceAll('|','\\|').replaceAll('\n',' ')
const percentText=value=>value==null?'—':(value>0?'+':'')+value.toFixed(1)+'%'

export function modelOf(rows){
  return rows.find(row=>row.type==='request/header')?.data?.header?.config?.model??'unknown'
}

export function turnMetrics(rows,summary,turn){
  const start=rows.find(row=>row.type==='turn/start'&&row.data?.turn===turn)?.time
  const end=rows.find(row=>row.type==='turn/end'&&row.data?.turn===turn)?.time
  const row=summary.turns[turn]??{}
  const actions=rows.filter(item=>item.type==='tool/call'&&item.data?.turn===turn).map(item=>{
    if(item.data.name!=='ppt_studio')return 'other'
    try{return 'ppt.'+(JSON.parse(item.data.arguments).action??'other')}catch{return 'ppt.invalid'}
  })
  return {turn,seconds:start&&end?round((end-start)/1000):null,...row,actions}
}

export function runMetrics({scenario,build,model,rows,summary,sessionId,assertions,artifacts,status,error}){
  const turns=Object.keys(summary.turns??{}).map(Number).sort((left,right)=>left-right).map(turn=>turnMetrics(rows,summary,turn))
  const input=summary.totals.input??0,cache=summary.totals.cache??0
  return {schemaVersion:1,scenario:{id:scenario.id,version:scenario.version,hash:scenario.hash},build,model,
    sessionHash:sessionId&&sessionId!=='none'?createHash('sha256').update(sessionId).digest('hex').slice(0,12):null,status,
    ...(error?{error}:{ }),durationSeconds:round(turns.reduce((sum,item)=>sum+(item.seconds??0),0)),
    totals:summary.totals,cacheHitPercent:input+cache?round(cache*100/(input+cache)):null,
    errorsByCode:summary.errorsByCode,turns,assertions,artifacts}
}

export function averageRuns(runs){
  if(!runs.length)return null
  const keys=[...new Set(runs.flatMap(run=>Object.keys(run.totals??{})))]
  const average=key=>round(runs.reduce((sum,run)=>sum+(run.totals?.[key]??0),0)/runs.length)
  const totals=Object.fromEntries(keys.map(key=>[key,average(key)]))
  const input=totals.input??0,cache=totals.cache??0
  return {count:runs.length,totals,cacheHitPercent:input+cache?round(cache*100/(input+cache)):null,
    durationSeconds:round(runs.reduce((sum,run)=>sum+(run.durationSeconds??0),0)/runs.length),
    passed:runs.filter(run=>run.status==='pass').length}
}

export function legacyRuns(value){
  const list=Array.isArray(value)?value:[value]
  const runs=[]
  for(const item of list){
    const totals=item?.summary?.totals??item?.totals
    if(!totals)continue
    const seconds=item?.seconds
    runs.push({totals,cacheHitPercent:item?.summary?.cacheHitPercent??item?.cacheHitPercent??null,
      durationSeconds:Array.isArray(seconds)?seconds.reduce((sum,value)=>sum+value,0):seconds??null,status:item?.status??'legacy'})
  }
  return runs
}

export function loadBaseline(path){
  const target=resolve(path)
  if(statSync(target).isDirectory()){
    const files=globSync(join(target,'run-*','metrics.json'))
    if(files.length)return files.map(file=>JSON.parse(readFileSync(file,'utf8')))
    const summary=join(target,'summary.json')
    const value=JSON.parse(readFileSync(summary,'utf8'))
    return value.runs??[]
  }
  const value=JSON.parse(readFileSync(target,'utf8'))
  if(Array.isArray(value?.runs))return value.runs
  return value?.totals?[value]:legacyRuns(value)
}

export function compareRuns(runs,baseline){
  if(!runs.length||!baseline?.length)return null
  const current=averageRuns(runs),previous=averageRuns(baseline)
  const metrics={}
  for(const key of ['total','input','cache','output','requests','ppt','errors']){
    const after=current.totals[key]??0,before=previous.totals[key]??0
    metrics[key]={before,after,delta:round(after-before),percent:before&&after!=null?round((after-before)*100/before):null}
  }
  for(const key of ['cacheHitPercent','durationSeconds']){
    const after=current[key],before=previous[key]
    metrics[key]={before,after,delta:after==null||before==null?null:round(after-before),
      percent:before&&after!=null?round((after-before)*100/before):null}
  }
  return {current,previous,metrics}
}

export function renderRun(run){
  const lines=['# 真实模型测试 · '+run.scenario.id,'',
    '- 构建：`'+run.build.id+'` · '+run.build.version+' · DSH '+run.build.dsh,
    '- 模型：`'+run.model+'`','- 状态：'+(run.status==='pass'?'通过':run.status==='fail'?'断言未通过':'运行失败'),
    '- 总用时：'+fmt(run.durationSeconds)+' 秒',
    '- Token：'+fmt(run.totals.total)+'（非缓存输入 '+fmt(run.totals.input)+'，缓存 '+fmt(run.totals.cache)+'，输出 '+fmt(run.totals.output)+'）',
    '- 缓存命中率：'+fmt(run.cacheHitPercent)+'%','- PPT 工具调用：'+fmt(run.totals.ppt)+'，报错：'+fmt(run.totals.errors),'',
    '| 步骤 | 用时（秒） | 请求 | Token | 工具 | 报错 | 调用 |','|---|---:|---:|---:|---:|---:|---|']
  for(const turn of run.turns)lines.push('| '+turn.turn+' | '+fmt(turn.seconds)+' | '+turn.requests+' | '+fmt(turn.total)+' | '+turn.calls+' | '+turn.errors+' | '+turn.actions.join(', ')+' |')
  if(run.error)lines.push('','## 错误','','- '+(run.error.code??'ERROR')+'：'+cell(run.error.message))
  lines.push('','## 断言','','| 断言 | 结果 | 实际 |','|---|---|---|')
  for(const item of run.assertions)lines.push('| '+cell(item.id)+' | '+(item.pass?'通过':'失败')+' | '+cell(item.actual)+' |')
  lines.push('','## 产物','','- PPTX：'+(run.artifacts?.pptxBytes?fmt(run.artifacts.pptxBytes/1024)+' KB':'未导出'),
    '- 幻灯片：'+fmt(run.artifacts?.slides)+'，讲稿：'+fmt(run.artifacts?.notes),
    '- 截图：'+fmt(run.artifacts?.screenshots)+' 张','')
  return lines.join('\n')
}

export function renderSummary(runs,comparison,{build,scenario}={}){
  const average=averageRuns(runs)
  const ordinal=['一','二','三','四','五']
  const labels=runs.map((_,index)=>'第 '+ordinal[index]+' 次')
  const header='| 指标 | '+labels.join(' | ')+' | 平均 |'+(comparison?' 基线 | 变化 |':'')
  const divider='|---|'+labels.map(()=>'---:').join('|')+'|---:|'+(comparison?'---:|---:|':'')
  const lines=['# 真实模型复测汇总','',
    '- 场景：'+scenario?.id+'（'+scenario?.hash+'）',
    '- 构建：`'+build?.id+'` · '+build?.version+' · DSH '+build?.dsh,
    '- 运行：'+runs.length+' 次，通过 '+average.passed+' 次',
    '- 平均用时：'+fmt(average.durationSeconds)+' 秒','',header,divider]
  for(const [label,key] of [['总 Token','total'],['非缓存输入','input'],['缓存输入','cache'],['输出','output'],
    ['模型请求','requests'],['PPT 调用','ppt'],['报错','errors']]){
    let line='| '+label+' | '+runs.map(run=>fmt(run.totals[key])).join(' | ')+' | '+fmt(average.totals[key])
    if(comparison){const item=comparison.metrics[key];line+=' | '+fmt(item.before)+' | '+percentText(item.percent)}
    lines.push(line+' |')
  }
  lines.push('','## 各次结果','','| 运行 | 状态 | 用时 | Token | 缓存命中 | 断言 |','|---|---|---:|---:|---:|---|')
  for(const [index,run] of runs.entries()){
    const failed=run.assertions.filter(item=>!item.pass).length
    lines.push('| '+(index+1)+' | '+run.status+' | '+fmt(run.durationSeconds)+' 秒 | '+fmt(run.totals.total)+' | '+fmt(run.cacheHitPercent)+'% | '+(run.assertions.length-failed)+'/'+run.assertions.length+' |')
  }
  if(comparison)lines.push('','## 与基线对比','','| 指标 | 基线 | 本次 | 变化 |','|---|---:|---:|---:|',
    ...Object.entries(comparison.metrics).map(([key,item])=>'| '+key+' | '+fmt(item.before)+' | '+fmt(item.after)+' | '+percentText(item.percent)+' |'))
  return lines.join('\n')+'\n'
}
