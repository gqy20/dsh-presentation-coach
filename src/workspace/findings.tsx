import type { Line } from './storage'
import type { Check } from './evidence'

export const verdict:Record<Check['status'],string>={
  supports:'原文支持',partial:'部分支持',contradicts:'原文相悖',unrelated:'引文无关',uncertain:'待复核',unmatched:'未通过定位',
}
export function Findings({line,flip}:{line:Line;flip:(page:number)=>void}){
  if(!line.checks) return <section>
    <p className="muted">旧版记录 · 未经逐条核查</p>
    <div><p>{line.result}</p>
      {line.evidence?.map((e,i)=><blockquote key={i}>【{e.id}】{e.quote}</blockquote>)}
    </div>
  </section>
  const approved=line.checks.filter(c=>c.status==='supports')
  const pending=line.checks.filter(c=>c.status!=='supports')
  const evidence=(c:Check)=><>
    <small className="meta">{verdict[c.status]} · {c.reason}</small>
    {c.evidence.map((e,i)=><blockquote key={i} tabIndex={-1} id={c.evidence.findIndex(x=>x.id===e.id)===i ? "quote-"+c.index+"-"+e.id : undefined} className="evidence">
      <small title={e.end==null?undefined:`字符 ${1+(e.start??0)}–${e.end}`}>{e.id.startsWith('P')?<button className="citation" onClick={()=>flip(Number(e.id.slice(1)))}>幻灯片 · {e.id}</button>
        : (line.sourceName||'参考文献')+' · '+e.id+(e.page?' · 第 '+e.page+' 页':'')}</small>
      {e.context&&e.context.includes(e.quote)&&e.quote?<div>
        {e.context.slice(0,e.context.indexOf(e.quote))}<mark>{e.quote}</mark>{e.context.slice(e.context.indexOf(e.quote)+e.quote.length)}
      </div>:<><div>{e.quote}</div>{e.context&&<p>{e.context}</p>}</>}
    </blockquote>)}
  </>
  return <>
    {approved.map(c=><section className="finding" key={c.index}>
      <p className="analysis">{c.text}{Array.from(new Set(c.evidence.map(e=>e.id))).map(id=>
        <button key={id} className="citation" onClick={()=>id.startsWith('P') ? flip(Number(id.slice(1))) :
          document.getElementById('quote-'+c.index+'-'+id)?.focus()}>【{id}】</button>)}</p>
      {evidence(c)}
    </section>)}
    {!approved.length && <h3 className="insufficient" role="status">证据不足</h3>}
    {!!pending.length && <section className="review-queue">
      <h3>未采纳 · {pending.length} 条</h3>
      {pending.map(c=><section key={c.index}>
        {c.text && <p>待核对的草稿 · {c.text}</p>}{evidence(c)}
      </section>)}
    </section>}
  </>
}
