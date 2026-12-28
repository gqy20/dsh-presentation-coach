import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {Icon} from './Tools'
import {createDeck} from './batch'
import {empty,type Deck} from './model'
import {headerModes,defenseFields,type Defense} from './design'
import {assetId} from './assets'
import {picture} from './actions'
import {Preview} from './Preview'
import {templates,usePreset,courseBrand,changeBrand,isCourse,personalTemplate,readPersonal,storePersonal,type Template} from './templates'

export function TemplatePicker({draft,close,apply}:{draft?:Deck;close:()=>void;apply:(deck:Deck)=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [list,setList]=useState<Template[]>([])
  const [id,setId]=useState(draft?.design?.template??'general')
  const [error,fail]=useState('')
  useEffect(()=>{
    dialog.current?.showModal()
    try{setList(readPersonal())}catch{fail('个人模板读取失败，请检查本机存储')}
  },[])
  const all=[...templates,...list]
  const selected=all.find(t=>t.id===id)??templates[0]
  const sample=useMemo(()=>createDeck({pages:[{title:selected.title,body:selected.example,layout:selected.variant?'course':'points',
    ...(selected.variant&&{course:{kind:selected.variant as NonNullable<Deck['pages'][number]['course']>['kind'],images:[]}})}]}),[selected])
  function choose(){
    const deck=draft??empty()
    if(!draft&&selected.design.defense){
      deck.pages[0].layout='course'
      deck.pages[0].course={kind:'defense-cover',images:[]}
    }else if(!draft&&(selected.id==='course'||selected.variant==='flow'||selected.design.brand)){
      deck.pages[0].layout='course'
      deck.pages[0].course={kind:'cover',images:[]}
    }
    try{apply(usePreset(deck,selected))}catch(e){fail((e as Error).message)}
  }
  return <dialog ref={dialog} className="coach-template-picker" aria-label="选择演示模板" onCancel={close}>
    <header><strong>{draft?'切换模板':'新建项目'}</strong><button type="button" aria-label="关闭模板" onClick={close}>×</button></header>
    <div className="coach-template-list">{all.map(t=><button type="button" key={t.id} aria-pressed={selected.id===t.id} onClick={()=>setId(t.id)}>{t.name}</button>)}</div>
    <Preview deck={usePreset(sample,selected)} index={0}/>
    {error&&<small role="alert">{error}</small>}
    <footer>
      {list.includes(selected)&&<button type="button" onClick={()=>{
        try{const next=list.filter(t=>t!==selected);storePersonal(next);setList(next);setId('general')}
        catch{fail('无法移除个人模板')}
      }}>移除个人模板</button>}
      {!draft&&<button type="button" onClick={()=>apply(empty())}>空白项目</button>}
      <button type="button" className="coach-template-apply" onClick={choose}>{draft?'应用到全稿':'使用模板'}</button>
    </footer>
  </dialog>
}

export function TemplateSettings({draft,edit,children}:{draft:Deck;edit?:(diff:Partial<Deck>)=>void;children?:ReactNode}){
  const [open,show]=useState(false)
  const [name,setName]=useState('')
  const [message,status]=useState('')
  const [rules,write]=useState(draft.design?.designRules??'')
  useEffect(()=>write(draft.design?.designRules??''),[draft.design?.designRules])
  const design=draft.design??{}
  const brand=courseBrand(draft)
  const defense=design.defense
  const updateDefense=(patch:Defense)=>edit?.({design:{...design,defense:{...defense,...patch}}})
  const label=templates.find(t=>t.id===design.template)?.name??(design.template?'个人模板':'未选择')
  return <>
    <div className="coach-setting-row"><span>设计模板</span><button type="button" aria-label="切换模板" title="切换模板" onClick={()=>show(true)}>{label} <Icon name="edit" size={15}/></button></div>
    {open&&<TemplatePicker draft={draft} close={()=>show(false)} apply={deck=>{edit?.(deck);show(false);status('')}}/>}
    {children}
    {(defense||isCourse(draft)||design.brand)&&<details className="coach-pref-group" open={!!defense}>
    <summary>{defense?'答辩信息与封面':'封面与章节背景'}</summary>
    {defense&&<>
      {Object.entries(defenseFields).map(([key,label])=>{
        const current=defense[key as keyof Defense]??''
        return <label className="coach-setting-row" key={key}>{label}<input key={current} defaultValue={current} maxLength={key==='titleEn'?220:80}
          onBlur={e=>{if(current!==e.target.value.trim())updateDefense({[key]:e.target.value.trim()})}}/></label>
      })}
      <label className="coach-setting-row">章节编号<select aria-label="章节编号" value={defense.prefix??'number'} onChange={e=>updateDefense({prefix:e.target.value as Defense['prefix']})}>{Object.entries(headerModes).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label className="coach-setting-row">答辩主题色<input type="color" key={defense.color} defaultValue={'#'+(defense.color??'206250')} onBlur={e=>updateDefense({color:e.target.value.slice(1)})}/></label>
    </>}
      <label className="coach-setting-row">封面机构<input key={brand.organization} maxLength={80} defaultValue={brand.organization} placeholder="可选" onBlur={e=>{
        const organization=e.target.value.trim()
        if(organization!==(brand.organization??''))edit?.(changeBrand(draft,{...brand,organization}))
      }}/></label>
      {(['logo','background'] as const).map(role=>{
        const title=role==='logo'?(defense?'学校 Logo':'课程 Logo'):(defense?'答辩装饰图':'封面与章节背景')
        return <div className="coach-setting-row" key={role}><span>{title}</span>
          <div className="coach-image-tools">
          {brand[role]&&<button type="button" aria-label={'移除'+title} title={'移除'+title} onClick={()=>{const next={...brand};delete next[role];edit?.(changeBrand(draft,next))}}><Icon name="trash"/></button>}
          <button type="button" aria-label={(brand[role]?'替换':'添加')+title} title={(brand[role]?'替换':'添加')+title}
            onClick={e=>(e.currentTarget.nextElementSibling as HTMLInputElement).click()}><Icon name={brand[role]?'reflow':'add'} size={18}/></button>
          <input hidden type="file" accept="image/png,image/gif,image/jpeg,image/svg+xml" aria-label={title} onChange={async e=>{
            const file=e.target.files?.[0];e.target.value=''
            if(!file)return
            try{
              const pic=await picture(file,role==='logo'?640:1400)
              const ref='assets/'+await assetId(pic)+(pic.data.startsWith('data:image/svg')?'.svg':pic.data.startsWith('data:image/gif')?'.gif':pic.data.startsWith('data:image/png')?'.png':'.jpg')
              edit?.(changeBrand(draft,{...brand,[role]:ref},{[ref]:pic}));status('')
            }catch(err){status((err as Error).message)}
          }}/>
          </div>
        </div>
      })}
    </details>}
    <details className="coach-pref-group"><summary>设计规则与个人模板</summary>
    <label className="coach-design-rules">设计规则<textarea aria-label="项目设计规则" rows={2} maxLength={1800} value={rules}
      placeholder="例如：标题左对齐，结论加粗" onChange={e=>write(e.target.value)} onBlur={()=>{if(rules!==(design.designRules??''))edit?.({design:{...design,designRules:rules}})}}/></label>
    <div className="coach-setting-row coach-save-template"><input aria-label="个人模板名称" placeholder="个人模板名称" maxLength={36} value={name} onChange={e=>{setName(e.target.value);status('')}}/>
      <button type="button" disabled={!name.trim()} onClick={()=>{
        try{
          const saved=personalTemplate(draft,name),list=readPersonal()
          if([...templates,...list].some(t=>t.name===saved.name))throw Error('模板名已存在')
          storePersonal([...list,saved]);setName('');status('已保存到本机')
        }catch(e){status((e as Error).message)}
      }}><Icon name="save" size={15}/>另存为模板</button></div>
    {message&&<small role="status">{message}</small>}
    </details>
  </>
}
