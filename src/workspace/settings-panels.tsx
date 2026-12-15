import {useEffect,useState} from 'react'
import {Button} from '@deepseek-ai/dsh-client-ui-primitives/client'
import {footerOf,footers,pageFonts,paragraphGaps,themes,type Deck} from '../studio/model'
import {renderer} from '../studio/renderer'
import {homepage} from '../../package.json'
import {assetUsage,cleanAssets} from './storage'
import {api} from './transport'
import {Feedback,useConfirmation} from './progress'

export type ProjectControls={
  draft?:Deck
  edit?:(diff:Partial<Deck>)=>void
  openEditor?:()=>void
  clearCache?:()=>void
  folder?:string
  branch?:string
  readBranch?:()=>Promise<void>
  disabled?:boolean
}
export function ProjectSettings({draft,edit,openEditor,disabled,folder,branch,readBranch}:ProjectControls){
  const [failed,setFailed]=useState(false)
  if(!draft)return <p>请先打开制作项目。外部课件只读。</p>
  return <section className="coach-def-body">
    <div className="coach-setting-row"><strong>{draft.name}</strong><small>{draft.pages.length} 页</small></div>
    <fieldset disabled={!edit||disabled}>
      <label className="coach-setting-row">主题<select value={draft.theme} onChange={event=>edit?.({theme:event.target.value as Deck['theme']})}>
        {Object.entries(themes).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="coach-setting-row">全稿页脚<select value={footerOf(draft)} onChange={event=>edit?.({footer:event.target.value as Deck['footer']})}>
        {Object.entries(footers).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="coach-setting-row">默认正文字体<select value={draft.defaultFont??''} onChange={event=>edit?.({defaultFont:event.target.value||undefined})}>
        <option value="">跟随版式</option>{pageFonts.map(font=><option key={font}>{font}</option>)}
      </select></label>
      <label className="coach-setting-row">默认段距<select value={draft.defaultGap??''} onChange={event=>edit?.({defaultGap:event.target.value===''?undefined:Number(event.target.value)})}>
        <option value="">跟随版式</option>{paragraphGaps.map(gap=><option key={gap} value={gap}>{gap} 磅</option>)}
      </select></label>
    </fieldset>
    {edit?<small>单页指定的字体和段距优先。</small>:<div className="coach-setting-row">试讲版本只读{openEditor&&<Button disabled={disabled} onClick={openEditor}>返回制作</Button>}</div>}
    {folder&&<div className="coach-setting-row"><span>{folder}<small>{failed?'未找到可读的 Git 分支':branch}</small></span>
      <Button disabled={disabled} onClick={()=>{setFailed(false);void readBranch?.().catch(()=>setFailed(true))}}>查看 Git 分支</Button></div>}
  </section>
}

export function StorageSettings({clearCache,disabled}:ProjectControls){
  const [usage,setUsage]=useState<Awaited<ReturnType<typeof assetUsage>>>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [notice,confirm]=useConfirmation()
  useEffect(()=>{void assetUsage().then(setUsage).catch(()=>setError('无法读取素材占用'))},[])
  async function clean(){
    setBusy(true);setError('')
    try{
      const count=await cleanAssets()
      clearCache?.()
      confirm({text:'已清理 '+count+' 份未引用素材'+(clearCache?'，已清空导出缓存':'')})
      setUsage(await assetUsage())
    }catch(error){setError(error instanceof Error?error.message:'清理失败')}
    finally{setBusy(false)}
  }
  return <section className="coach-def-body">
    <div className="coach-setting-row">本机项目素材<small>{usage?usage.count+' 份 · 约 '+(usage.bytes/1048576).toFixed(2)+' MiB':'—'}</small></div>
    <div className="coach-setting-row"><span>仅清理插件存储<small>保留源稿目录和所有版本引用的素材。</small></span>
      <Button disabled={disabled||busy} onClick={()=>void clean()}>{clearCache?'清理缓存与未引用素材':'清理未引用素材'}</Button></div>
    <Feedback progress={busy?'正在清理':''} error={error} dismiss={()=>setError('')} result={notice?.text}/>
  </section>
}

type EventRow={at:string;level:string;category:string;action?:string;operation?:string;durationMs?:number;success?:boolean;requestId?:string}
type Snapshot={level:string;events:EventRow[];metrics:EventRow[];platform:string;node:string}
const names:Record<string,string>={recorded:'已记录',rejected:'已拒绝','rate limited':'已限流',started:'启动',stopped:'停止',completed:'完成',failed:'失败',ready:'就绪',finished:'结束',forbidden:'禁止访问',import:'导入',preview:'预览',save:'保存',batch:'批量修改',layout:'排版',formula:'公式',
  'export.pptx':'导出 PPT','export.pdf':'导出 PDF','export.both':'联合导出','export.multi':'批量导出',speech:'语音识别',feedback:'运行反馈',question:'现场分析',research:'深入研读',plugin:'插件',route:'请求'}
export function Diagnostics({about}:{about:boolean}){
  const [snapshot,setSnapshot]=useState<Snapshot>()
  const [failed,setFailed]=useState(false)
  const [refresh,reload]=useState(0)
  const [filter,setFilter]=useState('perf')
  const metrics=filter==='perf'
  useEffect(()=>{
    let active=true
    setFailed(false)
    api('diagnostics').then(data=>{if(active)setSnapshot(data)}).catch(()=>{if(active)setFailed(true)})
    return ()=>{active=false}
  },[refresh])
  const rows=metrics?snapshot?.metrics:filter==='feedback'?snapshot?.events.filter(row=>row.category==='feedback'):snapshot?.events
  return <section className="coach-def-body">
    {about?<>
      <div className="coach-setting-row">PPT 演讲搭子<strong>v{renderer.version}</strong></div>
      <div className="coach-setting-row">构建<small>{renderer.build}</small></div>
      {snapshot&&<div className="coach-setting-row">宿主环境<small>{snapshot.platform} · Node {snapshot.node}</small></div>}
      <div className="coach-setting-row">项目地址<a href={homepage} target="_blank" rel="noreferrer">GitHub ↗</a></div>
    </>:<>
      <div className="coach-setting-row">
        <select aria-label="诊断类型" value={filter} onChange={event=>setFilter(event.target.value)}>
          <option value="perf">性能记录</option><option value="host">运行日志</option><option value="feedback">反馈记录</option>
        </select><Button onClick={()=>reload(value=>value+1)}>刷新</Button>
      </div>
      <small>本次宿主运行 · 最近 40 条{!metrics&&snapshot?' · '+snapshot.level:''}</small>
      {rows&&!rows.length&&<p>暂无记录</p>}
      {rows?.map((row,index)=><div key={index} className="coach-setting-row" title={row.requestId}>
        <time>{new Date(row.at).toLocaleTimeString('zh-CN',{hour12:false})}</time>
        <span>{names[row.operation??row.category]??row.operation??row.category}{row.action&&' · '+names[row.action]}</span>
        <small>{row.durationMs!==undefined?row.durationMs+' ms · ':''}{row.success===undefined?row.level:row.success?'成功':'失败'}</small>
      </div>)}
    </>}
    {failed&&<p role="alert">无法读取宿主诊断信息</p>}
  </section>
}
