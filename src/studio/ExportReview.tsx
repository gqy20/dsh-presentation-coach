import {useEffect,useRef} from 'react'
import type {preflight} from './preflight'

export function ExportReview({report,close,jump,copy}:{copy:()=>void;report:ReturnType<typeof preflight>;close:()=>void;jump:(page:number)=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{ref.current?.showModal()},[])
  return <dialog ref={ref} aria-label="导出前检查" onCancel={close} onKeyDown={e=>e.stopPropagation()}
    style={{width:'min(520px,90vw)',maxHeight:'80vh',overflow:'auto',border:0,borderRadius:12,padding:20,lineHeight:1.6}}>
    <button style={{float:'right'}} onClick={close}>关闭</button>
    <strong>导出前检查 · {report.pages} 页</strong>
    <p>{report.risks} 项风险 · {report.issues.filter(row=>row.level==='suggestion').length} 项建议</p>
    {!!report.cuts.length&&<div>
      <p>兼容副本将第 {report.cuts.join('、')} 页改为直接切入，保留对象动画和原稿设置。</p>
      <button onClick={copy}>下载 LibreOffice 兼容副本</button>
    </div>}
    <strong>本机字体</strong>
    <p>根据浏览器测量估计。字体替换可能改变换行和表格行高，请在目标设备的 PowerPoint、Keynote 或 LibreOffice 中复核。</p>
    {report.fonts.map(f=><div key={f.name}>{f.name} · {{available:'可用',missing:'可能缺失',unknown:'无法判断'}[f.status]}
      <details><summary>使用此字体的 {f.pages.length} 页</summary>
        {f.pages.map(n=><button key={n} onClick={()=>jump(n)}>第 {n} 页</button>)}</details></div>)}
    <hr/>
    <strong>排版与播放</strong>
    {!report.issues.length&&<p>未发现排版或播放问题</p>}
    {report.issues.map(({page,level,fix},i)=><p key={i}>
      <button onClick={()=>jump(page)}>第 {page} 页</button> {{error:'错误',warning:'提醒',suggestion:'建议'}[level]} · {fix}
    </p>)}
  </dialog>
}
