import {useEffect,useMemo,useRef,useState} from 'react'
import {preflight} from './preflight'
import {Icon} from './Tools'
import type {OutputFormat} from './actions'
import type {Deck} from './model'
import type {Sheet} from './layout'

type Issue=ReturnType<typeof preflight>['issues'][number]
function groupIssues(issues:Issue[]){
  const groups=new Map<string,{key:string;level:Issue['level'];fix:string;pages:Set<number>}>()
  for(const {level,code,fix,page} of issues){
    const key=JSON.stringify([level,code,fix])
    if(!groups.has(key))groups.set(key,{key,level,fix,pages:new Set()})
    groups.get(key)!.pages.add(page)
  }
  return [...groups.values()]
}

export function ExportReview({draft,sheets,initial,close,jump,copy}:{
  draft:Deck;sheets:Sheet[];initial:OutputFormat;copy:()=>void;close:()=>void;jump:(page:number)=>void
}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{ref.current?.showModal()},[])
  const [format,select]=useState(initial)
  const result=useMemo(()=>{
    try{return {report:preflight(draft,sheets,format)}}
    catch(error){return {error:error instanceof Error?error.message:String(error)}}
  },[draft,sheets,format])
  return <dialog className="draft-export-review" ref={ref} aria-label="导出前检查" onCancel={close} onKeyDown={e=>e.stopPropagation()}>
    <header className="draft-row">
      <strong>导出前检查 · {sheets.length} 页</strong>
      <button className="draft-icon" aria-label="关闭" title="关闭" onClick={close}><Icon name="close"/></button>
    </header>
    <div className="draft-row">
      <div role="group" aria-label="检查格式">{(['pptx','pdf','both'] as const).map(f=><button key={f} aria-pressed={format===f} onClick={()=>select(f)}>
        {{pptx:'PPTX',pdf:'PDF',both:'两种'}[f]}</button>)}</div>
      {result.report&&<span role="status">{result.report.risks?`${result.report.risks} 项风险`:'未发现风险'}</span>}
    </div>
    {result.report?<Report key={format} report={result.report} jump={jump} copy={copy}/>:<p role="alert">检查失败 · {result.error}</p>}
  </dialog>
}

function Report({report,jump,copy}:{report:ReturnType<typeof preflight>;jump:(page:number)=>void;copy:()=>void}){
  const [view,setView]=useState<'report'|'fonts'>('report')
  const fonts=report.fonts.filter(f=>f.status!=='available')
  const groups=groupIssues(report.issues)
  const suggestions=report.issues.filter(row=>row.level==='suggestion').length
  function links(pages:Iterable<number>){
    return <div className="draft-export-links">{Array.from(pages,n=><button key={n} type="button" aria-label={`第 ${n} 页`} title={`跳到第 ${n} 页`} onClick={()=>jump(n)}>{n}</button>)}</div>
  }
  function rows(suggest:boolean){
    return groups.filter(g=>(g.level==='suggestion')===suggest).map(g=><div key={g.key} className="draft-export-issue">
      <p>{!suggest&&<b data-level={g.level}>{g.level==='error'?'错误':'提醒'}</b>}{g.fix}</p>{links(g.pages)}
    </div>)
  }
  return <>
    {!!report.fonts.length&&<div role="group" aria-label="检查内容" className="draft-export-categories">
      <button aria-pressed={view==='report'} onClick={()=>setView('report')}>检查结果</button>
      <button aria-pressed={view==='fonts'} data-warning={!!fonts.length} onClick={()=>setView('fonts')}>字体 {fonts.length?`· ${fonts.length} 种需核对`:`· ${report.fonts.length} 种可用`}</button>
    </div>}
    <section key={view}>
      {view==='fonts'?<>
        <small>按本机浏览器估计，个别缺字可能使用其他字体。PPTX 保留指定字体，请在播放设备上复核换行。</small>
        {[...fonts,...report.fonts.filter(f=>f.status==='available')].map(f=><div key={f.name} className="draft-export-issue">
          {f.name} · {{available:'可用',missing:'可能缺失',unknown:'无法判断'}[f.status]} · {f.pages.length} 页
          {f.status==='missing'&&<p>{f.alternative?`可改用本机的 ${f.alternative}，或安装原字体后复查。`:'请安装原字体，或改用本机可用的字体后复查。'}</p>}
          {links(f.pages)}
        </div>)}
      </>:<>
      {!groups.length&&<p>{fonts.length?'请核对播放设备上的字体。':'排版与播放检查通过'}</p>}
      {rows(false)}
      {!!report.cuts.length&&<div className="draft-export-issue">
        <small>仅副本更改转场，保留对象动画。</small>
        <button onClick={copy}>下载 LibreOffice 兼容副本</button>
      </div>}
      {!!suggestions&&<><strong>{suggestions} 项建议</strong>{rows(true)}</>}
      </>}
    </section>
  </>
}
