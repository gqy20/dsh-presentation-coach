import { useEffect, useMemo, useRef, useState } from 'react'
import { Progress, useSessionWork } from '../workspace/progress'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useConversation,textOf,type Session } from './Conversation'
import { stamp, type Report } from '../workspace/storage'
import { createProject, projects, getProject } from './library'
import {
  type Page, type Deck, type Project, type Binding, type Layout,
  themes,layouts,blank,empty,bind,duration,splitPage,lines,noteSeconds,feedback,suggestions,
  checkedPage,numbers,heading,sectionPattern,continuation,checkpoint,changePage,markdown,maxPages,uid
} from './model'
import { layout, problems } from './layout'
import { Preview } from './Preview'
import { newDraft, readProject, download, makeDeck, picture, DraftQueue } from './actions'

type Props={
  session?:Session
  onClose:()=>void
  onRehearse:(file:File,link:Binding)=>Promise<void>
  report?:Report
  link?:Binding
  current?:Deck
  initial:number
}
type Proposal={deck:Deck;index:number;count:number;reason:string;detail?:string;native?:boolean}
function message(err:unknown){return err instanceof Error ? err.message : String(err)}
function InputFile({label,accept,multiple,directory,onPick}:{label:string;accept:string;multiple?:boolean;directory?:boolean;onPick:(files:File[])=>void}){
  const input=useRef<HTMLInputElement>(null)
  return <>
    <input ref={input} {...(directory?{webkitdirectory:''}:{})} hidden type="file" aria-label={label+'文件'} accept={accept} multiple={multiple} onChange={e=>{
      const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value=''
      if(files.length)onPick(files)
    }}/>
    <button type="button" onClick={()=>input.current?.click()}>{label}</button>
  </>
}

export function Studio(props:Props){
  const [list,setList]=useState<Awaited<ReturnType<typeof projects>>>([])
  const [selected,setSelected]=useState<Project>()
  const [busy,setBusy]=useState(true)
  const [operation,describe]=useState('读取本机项目')
  useSessionWork(props.session,'studio',busy?operation:'')
  const [error,setError]=useState('')
  const initialized=useRef(false)
  async function run(fn:()=>Promise<void>,name='读取本机项目'){
    describe(name)
    setError('');setBusy(true)
    try{await fn()}catch(e){setError(message(e))}finally{setBusy(false)}
  }
  useEffect(()=>{
    if(initialized.current)return
    initialized.current=true
    void run(async()=>{
      const entries=await projects()
      setList(entries)
      const id=props.link?.project??(props.session?sessionStorage.getItem('ppt-project:'+props.session.sessionId):entries[0]?.id)
      if(id) setSelected(await getProject(id))
    })
  },[])
  useEffect(()=>{
    if(props.session&&selected)sessionStorage.setItem('ppt-project:'+props.session.sessionId,selected.id)
  },[props.session,selected?.id])
  async function create(d:Deck){
    const p=await createProject(d)
    setSelected(p); setList(await projects())
  }
  const picker=<div className="draft-actions">
    <select aria-label="切换项目" value={selected?.id??''} onChange={e=>{
      const id=e.currentTarget.value
      void run(async()=>setSelected(await getProject(id)))
    }}>
      {!selected && <option value="" disabled>本机项目</option>}
      {list.map(it=><option key={it.id} value={it.id}>{it.id===selected?.id ? selected.draft.name : it.name}</option>)}
    </select>
    <button onClick={()=>void run(()=>create(empty()))}>新建</button>
    <InputFile label="导入" accept=".md,.json" multiple onPick={files=>void run(async()=>create(await readProject(files)),'导入汇报')}/>
    <InputFile label="导入课程目录" accept="" directory multiple onPick={files=>void run(async()=>create(await readProject(files)),'读取课程与配图')}/>
    {props.current&&!props.link&&<button title="只提取已识别的文字和备注，图片、样式与动画不会复制"
      onClick={()=>void run(()=>create(props.current!))}>从课件提取文字</button>}
  </div>
  return <div className="draft-studio">
    <Progress text={busy?operation:''}/>
    {error&&<div role="alert">{error}</div>}
    {selected?<Editor key={selected.id} {...props} p={selected} busy={busy} run={run} picker={picker}
       onSaved={item=>{
         setSelected(item)
         setList(prev=>prev.map(e=>e.id===item.id?{...e,name:item.draft.name}:e))
       }}/>:
    <div className="draft-welcome">
      {!props.session&&<button aria-label="返回演讲" onClick={props.onClose}>‹ 返回演讲</button>}
      <h1>制作汇报</h1>
      {busy?<p>正在读取本机项目…</p>:<>
        <p>新建一份汇报，或导入 Markdown、项目 JSON。内容保存在本机。</p>
        {props.session?<p>选定项目后，当前页会关联到本次 DSH 对话。可点击输入框旁的页码解除关联。</p>:<p>在 DSH 会话顶部点「PPT 制作」，即可边对话边改稿。已有课件也可提取文字另建草稿。</p>}
        {picker}
      </>}
    </div>}
  </div>
}
type EditorProps=Props & {
  p:Project; busy:boolean; picker:React.ReactNode
  onSaved:(p:Project)=>void; run:(fn:()=>Promise<void>,name?:string)=>Promise<void>
}
function Editor({session,p:initial,initial:position,report,link,onClose,onRehearse,busy,picker,onSaved,run}:EditorProps){
  const [p,set]=useState(initial)
  const [queue]=useState(()=>new DraftQueue(initial))
  const [id,select]=useState(()=>link?.project===p.id && p.draft.pages.some(s=>s.id===link.pages[position-1])?
    link.pages[position-1]:p.draft.pages[0].id)
  const fields=useRef<HTMLDivElement>(null)
  const [tab,setTab]=useState<'edit'|'review'|'versions'>(report?.studio?.project===initial.id?'review':'edit')
  const [proposal,preview]=useState<Proposal>()
  const [compare,setCompare]=useState<'prior'|'next'|'both'>('next')
  const [generation,reset]=useState(0)
  const [expanded,expand]=useState(!session)
  useEffect(()=>{
    if(session&&expanded)fields.current?.scrollIntoView({block:'nearest'})
  },[expanded,session])
  const [saveStatus,status]=useState('已保存')
  const [saveError,fail]=useState('')

  const [undo,remember]=useState<Deck[]>([])
  const [redo,forward]=useState<Deck[]>([])
  const current=useRef(p)
  const timeout=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const draft=p.draft, idx=Math.max(0,draft.pages.findIndex(s=>s.id===id)), page=draft.pages[idx]
  const speech=feedback(report,p.id,page.id)
  const checks=suggestions(speech)
  const original=link?.project===p.id ? p.versions.find(v=>v.id===link.version):undefined
  const total=draft.pages.reduce((sum,x)=>sum+x.seconds,0)
  const audit=layout(draft,idx)
  const invalid=problems(draft)
  const frozen=busy || !!proposal
  useSessionWork(session,'candidate',proposal?'第 '+(proposal.index+1)+' 页 · 改稿待确认':'','attention')
  const pendingSave=saveStatus!=='已保存'
  const sections=numbers(draft)
  const revision=useMemo(()=>uid(),[draft,generation])
  const selectedIndex=proposal?.native?proposal.index:idx
  const active=draft.pages[selectedIndex]
  const binding=useConversation(session,{
    project:p.id,revision,pageId:active.id,index:selectedIndex,total:draft.pages.length,section:sections[selectedIndex],
    name:draft.name,page:textOf(active),hasPicture:!!active.picture,source:active.source,
    candidate:proposal?.native?proposal.deck.pages.slice(proposal.index,proposal.index+proposal.count).map(textOf):undefined,
    remarks:tab==='review'?feedback(report,p.id,active.id).slice(-6).map(l=>[l.text,l.question,...suggestions([l]).map(c=>c.text)].filter(Boolean).join(' · ')).join('\n'):undefined
  },busy||pendingSave||!!(proposal&&!proposal.native)||!sectionPattern.test(sections[selectedIndex]),answer=>{
    if(answer.project!==p.id || answer.revision!==revision || current.current.draft!==draft)return
    const original=draft.pages[answer.index]
    if(!original || original.id!==answer.pageId)return
    try{
      const pages=answer.pages.map((next,i)=>{
        const base=i?{...continuation(original),source:original.source}:original
        return {...checkedPage(next,base),seconds:next.seconds}
      })
      setCompare('next')
      preview({deck:changePage(draft,original,pages),index:answer.index,count:pages.length,
        reason:answer.reason,native:true,detail:'仅替换发送消息时选中的页面。可在对话中继续修改候选。'})
    }catch(e){fail(message(e))}
  })
  async function flush(value:Project){
    timeout.current=undefined
    clearTimeout(timeout.current)
    status('保存中…')
    try{
      await queue.save(value)
      if(current.current===value){status('已保存');fail('');onSaved(value)}
    }catch(e){
      if(current.current===value){status('未保存');fail(message(e))}
      throw e
    }
  }
  useEffect(()=>()=>{if(timeout.current){clearTimeout(timeout.current);void queue.save(current.current).catch(console.error)}},[queue])
  function change(next:Project,track=true) {
    if(track && next.draft!==p.draft){
      remember(prev=>[p.draft,...prev].slice(0,50));forward([])
    }
    current.current=next;set(next);status('保存中…')
    clearTimeout(timeout.current)
    timeout.current=setTimeout(()=>void flush(next).catch(()=>{}),260)

  }
  function edit(diff:Partial<Deck>){change({...p,draft:{...draft,...diff}})}
  function update(diff:Partial<Page>){
    edit(changePage(draft,page,[newDraft(page,diff)]))
  }
  function go(target:string){select(target)}
  function move(delta:number){
    const pages=[...draft.pages]
    pages.splice(idx,1);pages.splice(idx+delta,0,page)
    edit({pages})
  }
  function insert(copy:boolean){
    const next=copy?continuation(page,true):blank()
    edit(changePage(draft,page,[page,next]));go(next.id);setTab('edit')
  }
  function propose(changes:Page[],reason:string,detail?:string){
    if(draft.pages.length+changes.length-1>maxPages)throw Error('拆分后超过 100 页上限')
    preview({deck:changePage(draft,page,changes),reason,detail,index:idx,count:changes.length})
  }
  function accept(result:Proposal){
    const before=checkpoint(p,'修改前')
    const after=checkpoint({...before,draft:result.deck},result.reason)
    change(after);go(result.deck.pages[result.index].id)
    preview(undefined);setTab('edit')
  }
  async function output(play:boolean){
    if(invalid.length)throw Error(invalid[0])
    const next=checkpoint(p,play?'进入试讲':'导出 PPTX')
    const file=await makeDeck(next.draft)
    current.current=next;set(next)
    await flush(next)
    if(play)await onRehearse(file,bind(next))
    else download(draft,file,'.pptx')
  }
  function history(back:boolean){
    const from=back?undo:redo, target=from[0]
    if(!target)return
    if(back){remember(from.slice(1));forward([draft,...redo])}
    else{forward(from.slice(1));remember([draft,...undo])}
    change({...p,draft:target},false)
    if(!target.pages.some(t=>t.id===id))go(target.pages[Math.min(idx,target.pages.length-1)].id)
  }
  const beforeIndex=proposal?.native?proposal.index:idx
  const before=draft.pages[beforeIndex]
  const after=proposal?.deck.pages[proposal.index]
  return <div ref={binding.anchor} className={'draft-editor'+(session?' draft-native':'')+(expanded?' expanded':'')}>
    <header className="draft-toolbar">
      {!session&&<button aria-label="返回演讲" disabled={busy||!!proposal} onClick={()=>void run(async()=>{
        if(pendingSave)await flush(p)
        onClose()
      })}>‹ 返回演讲</button>}
      {binding.button}
      <fieldset disabled={frozen||pendingSave}>{picker}</fieldset>
      {!session&&<small className="draft-route">对话改稿请在会话右栏打开「PPT 制作」</small>}
      <span className="draft-state" role="status">{busy?'':saveStatus}</span>
      <div className="draft-actions">
        <button disabled={frozen} onClick={()=>{change(checkpoint(p,'手动保存'),false);setTab('versions');expand(true)}}>存为版本</button>
        <Button size="sm" disabled={frozen} onClick={()=>void run(()=>output(false),'生成 PPTX')}>导出 PPTX</Button>
        <Button size="sm" variant="primary" disabled={frozen} onClick={()=>void run(()=>output(true),'准备试讲与讲者备注')}>进入试讲</Button>
      </div>
    </header>
    {saveError&&<div role="alert">{saveError} <button onClick={()=>void run(()=>flush(p))}>重试保存</button></div>}

    {proposal ?
      <div className="draft-diff">
        <div className="draft-row"><h2>{proposal.reason}</h2>
          <button onClick={()=>{reset(x=>x+1);preview(undefined)}}>取消</button>
          <Button size="sm" variant="primary" onClick={()=>accept(proposal)}>接受修改</Button>
        </div>
        {proposal.detail&&<p>{proposal.detail}</p>}
        {proposal.native&&after&&<>
          <div className="draft-tabs draft-compare">
            <button aria-pressed={compare==='prior'} onClick={()=>setCompare('prior')}>原稿</button>
            <button aria-pressed={compare==='next'} onClick={()=>setCompare('next')}>候选稿</button>
            <button aria-pressed={compare==='both'} onClick={()=>setCompare('both')}>并排对照</button>
          </div>
          {before.title!==after.title&&<div className="draft-change"><del>{before.title}</del><strong>{after.title}</strong></div>}
          {before.seconds!==after.seconds&&<div className="draft-change"><del>{duration(before.seconds)}</del><strong>{duration(after.seconds)}</strong></div>}
        </>}
        <div className="draft-pair" data-compare={proposal.native?compare:undefined}>
          {[draft,proposal.deck].map((d,i)=><section key={i}>
            <h3>{i?'修改后':'当前版本'} · {d.pages.length} 页</h3>
            {(i?d.pages.slice(proposal.index,proposal.index+proposal.count):[draft.pages[beforeIndex]]).map((s,k)=>{
              const n=i?proposal.index+k:beforeIndex
              return <div key={s.id}><Preview deck={d} index={n}/>
                {layout(d,n).errors.map(e=><p key={e} role="alert">{e}</p>)}
                <h4>讲稿 · {duration(s.seconds)}</h4><p>{s.notes||'未填写'}</p>
              </div>
            })}
          </section>)}
        </div>
      </div>:
    <fieldset className="draft-grid" disabled={busy}>
      <nav className="draft-nav" aria-label="页面大纲">
        <div className="draft-row"><strong>大纲 · {draft.pages.length} 页</strong>
          <button disabled={draft.pages.length>=maxPages} onClick={()=>insert(false)}>＋ 加页</button>
        </div>
        <div className="draft-pages">
          {draft.pages.map((s,i)=><button key={s.id} aria-current={s.id===page.id?'page':undefined} onClick={()=>go(s.id)}>
            <b>{String(i+1).padStart(2,'0')}</b><span>{sections[i]}　{s.title||'未命名页'}
            <small>{layouts[s.layout]} · {stamp(s.seconds*1000)} {layout(draft,i).errors.length?'· 待调整':''}
              {feedback(report,p.id,s.id).length?' · 有发言':''}</small></span>
          </button>)}
        </div>
        <small>预计总时长 {duration(total)}</small>
      </nav>

      <div className="draft-main">
        <div className="draft-row">
          <input className="draft-name" aria-label="项目名" maxLength={120} value={draft.name} onChange={e=>edit({name:e.target.value})}/>
          <select aria-label="主题" value={draft.theme} onChange={e=>edit({theme:e.target.value as Deck['theme']})}>
            {Object.entries(themes).map(([k,v])=><option value={k} key={k}>{v}</option>)}
          </select>
          <button disabled={!undo.length} onClick={()=>history(true)}>撤销</button>
          <button disabled={!redo.length} onClick={()=>history(false)}>重做</button>
        </div>
        {session&&<div className="draft-turn">
          <button aria-label="上一张" disabled={idx===0} onClick={()=>go(draft.pages[idx-1].id)}>‹</button>
          <select aria-label="选择幻灯片" value={page.id} onChange={e=>go(e.target.value)}>
            {draft.pages.map((s,i)=><option key={s.id} value={s.id}>{i+1} / {draft.pages.length}　{sections[i]}　{s.title||'未命名页'}</option>)}
          </select>
          <button aria-label="下一张" disabled={idx===draft.pages.length-1} onClick={()=>go(draft.pages[idx+1].id)}>›</button>
          <button onClick={()=>{insert(false);expand(true)}} disabled={draft.pages.length>=maxPages}>＋ 加页</button>
        </div>}
        <div className="draft-paper"><Preview deck={draft} index={idx}/></div>
        <div className="draft-row">
          <small>第 {idx+1} 页 · {layouts[page.layout]}</small>
          {session&&<button aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded?'收起编辑':'编辑与版本'}</button>}
          <button disabled={idx===0} onClick={()=>move(-1)}>上移</button>
          <button disabled={idx===draft.pages.length-1} onClick={()=>move(1)}>下移</button>
          <button disabled={draft.pages.length>=maxPages} onClick={()=>insert(true)}>复制</button>
          <button disabled={draft.pages.length===1} onClick={()=>{
            edit(changePage(draft,page,[]));go(draft.pages[idx+1]?.id??draft.pages[idx-1].id)
          }}>删除页</button>
        </div>
        <label className="draft-notes">讲者备注
          <small>按每分钟 180 字估算，约 {duration(noteSeconds(page))}</small>
          <textarea aria-label="讲者备注" value={page.notes} maxLength={16000} rows={4} placeholder="写下这一页要讲的话，导出时会进入 PowerPoint 备注。" onChange={e=>update({notes:e.target.value})}/>
        </label>
        {audit.errors.length>0&&<p role="alert">{audit.errors.join(' · ')}</p>}
        {audit.warnings.length>0&&<small>{audit.warnings.join(' · ')}</small>}
        {invalid.length>0&&<details><summary>导出前还有 {invalid.length} 处需要调整</summary>
          {invalid.map(s=><p key={s}>{s}</p>)}</details>}
      </div>
      <div ref={fields} className="draft-side">
        <div className="draft-tabs">
          <button aria-pressed={tab==='edit'} onClick={()=>setTab('edit')}>编辑</button>
          <button aria-pressed={tab==='review'} onClick={()=>setTab('review')}>试讲反馈{speech.length?' · '+speech.length:''}</button>
          <button aria-pressed={tab==='versions'} onClick={()=>setTab('versions')}>版本</button>
        </div>
        {tab==='edit'?<>
          <div className="draft-fields">
            <label>版式<select value={page.layout} onChange={e=>update({layout:e.target.value as Layout})}>
              {Object.entries(layouts).map(([k,v])=><option key={k} value={k}>{v}</option>)}
            </select></label>
            <label>预计秒数<input type="number" min="1" max="3600" value={page.seconds||''}
              onChange={e=>update({seconds:Number(e.currentTarget.value)})}/></label>
          </div>
          <div className="draft-fields">
            <label>标题编号<select aria-label="编号方式" value={page.section!==undefined?'manual':page.chapter?'chapter':page.group?'group':'auto'} onChange={e=>{
              const mode=e.currentTarget.value
              const prior=draft.pages[idx-1]
              update({chapter:mode==='chapter'?true:undefined,group:mode==='group'&&prior&&!prior.section?prior.group||prior.id:undefined,
                section:mode==='manual'?sections[idx]:mode==='group'&&prior?.section?prior.section:undefined})
            }}>
              <option value="auto">自动递增</option>
              <option value="chapter" disabled={idx===0}>从此页新章</option>
              <option value="group" disabled={idx===0}>沿用上一节</option>
              <option value="manual">指定节号</option>
            </select></label>
            <label>章.节<input aria-label="标题节号" readOnly={page.section===undefined} value={page.section??sections[idx]}
              maxLength={7} placeholder="2.3" onChange={e=>update({section:e.target.value})}/></label>
          </div>
          <label>页面标题<input maxLength={160} value={page.title} placeholder="这页要讲清什么？"
            onChange={e=>update({title:e.target.value})} onBlur={e=>{const h=heading(e.target.value);if(h.section)update({...h,chapter:undefined,group:undefined})}}/></label>
          {page.layout==='figure'&&<div className="draft-row">
            <InputFile label={page.picture?'更换图片':'添加图片'} accept="image/png,image/jpeg" onPick={files=>void run(async()=>update({picture:await picture(files[0])}))}/>
            {page.picture&&<button onClick={()=>update({picture:undefined})}>移除图片</button>}
          </div>}
          <label>{page.layout==='cover'?'副标题':'正文'}
            <textarea aria-label={page.layout==='cover'?'副标题':'正文'} rows={5} maxLength={8000} value={page.body}
              placeholder={page.layout==='compare'?'分两行写，例如\n观察：记录到了什么\n推断：证据支持什么':'每行一条，不用手动编号'}
              onChange={e=>update({body:e.target.value})}/>
          </label>
          {page.imageRef && !page.picture&&<small>原稿配图 {page.imageRef.split('/').pop()}。可切换图文版式手动补图。</small>}
          {page.layout==='compare'&&<small>左右栏各一行，用中文冒号分隔标签和内容。</small>}
          <label>来源<input maxLength={500} placeholder="图号、文献或 DOI" value={page.source} onChange={e=>update({source:e.target.value})}/></label>
          <button disabled={lines(page).length<2 || draft.pages.length>=maxPages || page.layout==='figure'}
            onClick={()=>propose(splitPage(page),'按要点拆成两页','讲稿保留在第一页，请为续页补充讲稿。')}>拆成两页并预览</button>
        </>:tab==='review'?<>
          {original&&<small>试讲版本 · {new Date(original.date).toLocaleString()}<br/>按片号关联，移动页面后仍可查看。</small>}
          {!speech.length&&<p>{report?.studio?.project===p.id?'本页暂无发言，请选择有发言的页面。':'从此项目进入试讲，停止录音后返回制作。查看往期反馈时，请从「记录」打开报告后进入制作。'}</p>}
          {speech.map(l=><div className="draft-feedback" key={l.id}>
            <small>{stamp(l.begin)} · 试讲时第 {l.page} 页</small>
            <p>{l.text}</p>
            {l.question&&<strong>{l.question}</strong>}
            {l.checks?.filter(c=>c.status!=='supports').map(c=>
              <p key={c.index}>待核查 · {c.reason}</p>)}
            <button disabled={page.notes.length+l.text.length+1>16000} onClick={()=>propose([{...page,notes:[page.notes,l.text].filter(Boolean).join('\n')}],'将试讲原话补入讲稿')}>补入讲稿</button>
          </div>)}
          {checks.map((c,i)=><div className="draft-feedback" key={i}>
            <strong>有引文支持的候选表述</strong><p>{c.text}</p><small>{c.evidence}</small>
            <button onClick={()=>propose([{...page,body:c.text,layout:'points'}],'用已核查表述替换正文',c.evidence)}>预览替换正文</button>
          </div>)}
        </>:<>
          <p>导出、试讲或接受改稿时保留版本。恢复会替换整份草稿，当前内容也会留档。</p>
          {!p.versions.length&&<small>还没有保存的版本。</small>}
          {p.versions.map((v,i)=>{
            const n=Math.max(0,v.deck.pages.findIndex(s=>s.id===page.id))
            return <div className="draft-feedback" key={v.id}>
              <strong>V{p.versions.length-i} · {v.reason}</strong>
              <small>{new Date(v.date).toLocaleString()} · {v.deck.pages.length} 页</small>
              <button onClick={()=>preview({deck:v.deck,reason:'恢复版本 V'+(p.versions.length-i),index:n,count:1,
                detail:'下方对照选中页面。接受后将恢复该版本的全部页面和顺序。'+(v.deck.pages[n].id!==page.id?'该版本没有当前片号，右侧显示首页。':'')})}>对比并恢复</button>
            </div>
          })}
        </>}
        <details className="draft-files">
          <summary>源文件与备份</summary>
          <p>项目 JSON 保存当前稿和配图。Markdown 只含文字、讲稿和片号。两者均可导入为独立项目。</p>
          <div className="draft-actions">
            <button onClick={()=>download(draft,JSON.stringify(draft),'.json')}>导出项目</button>
            <button onClick={()=>download(draft,markdown(draft),'.md')}>导出 Markdown</button>
          </div>
          <p>Markdown 用 ## 开始一页，- 写要点，&gt; 写讲稿。可同时选 Harness Lab 的 slides.md 和 script.md，按片号提取文本草稿。「导入课程目录」还会读取图文页引用的本地 PNG 和 JPEG。</p>
        </details>
      </div>
    </fieldset>}
  </div>
}
