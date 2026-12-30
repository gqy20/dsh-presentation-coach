import {capabilities} from './capabilities'
import {CloudPanel,stages} from './CloudPanel'
import {Icon} from '../studio/Tools'
import {typography} from '../studio/geometry'
import {pickDirectory} from './directory-picker'
import {discoverProjects,migrateProjects,rebindProject,unlinkedCount} from '../studio/managed'
import {useEffect,useId,useState} from 'react'
import {Button,IconClockOutlineRegular} from '@deepseek-ai/dsh-client-ui-primitives/client'
import {footerOf,footers,pageFonts,paragraphGaps,themes,type Deck} from '../studio/model'
import {citationFormats,defaultTemplate,validateCitations} from '../studio/citations'
import {TemplateSettings} from '../studio/TemplatePicker'
import {isCourse} from '../studio/templates'
import {westernFonts,codeFonts} from '../studio/mixed-fonts'
import {bulletShapes,directions,type Design} from '../studio/design'
import {renderer} from '../studio/renderer'
import {homepage} from '../../package.json'
import {configure,settings as archiveSettings,syncRecords} from './archive'
import {cleanRecordingObjects,recordingUsage} from './recordings'
import {assetUsage,cleanAssets,read} from './storage'
import {api} from './transport'
import {Feedback,useConfirmation} from './progress'
import {promptMeta} from './definitions'
import {CallPanel,ms,type TraceRow} from './CallPanel'
import {designChoices,type DesignPreferences} from './design-preferences'
import {saveDesignPreferences,useDesignPreferences} from './design-preferences-client'

export type ProjectControls={
  project?:string
  readOnly?:boolean
  onReadOnly?:(value:boolean)=>void
  draft?:Deck
  edit?:(diff:Partial<Deck>)=>void
  openEditor?:()=>void
  clearCache?:()=>void
  folder?:string
  branch?:string
  readBranch?:()=>Promise<void>
  disabled?:boolean
}
function CitationTemplate({design,change}:{design:Design;change:(patch:Design)=>void}){
  const [value,setValue]=useState(design.citationTemplate??defaultTemplate)
  const [error,setError]=useState('')
  useEffect(()=>setValue(design.citationTemplate??defaultTemplate),[design.citationTemplate])
  return <>
    <label className="coach-setting-row">引用模板<input value={value} maxLength={120} onChange={e=>setValue(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={()=>{
        try{validateCitations({citationTemplate:value});setError('');change({citationTemplate:value})}
        catch{setError('模板未保存，请检查占位符')}
      }}/></label>
    <small>{error||'{author} · {journal} · {short} · {year} · {figure}'}</small>
  </>
}
function PersonalDesign(){
  const saved=useDesignPreferences()
  const [pending,stage]=useState<DesignPreferences>()
  const [message,report]=useState('')
  const current=pending??saved??{}
  const result=!pending&&message
  function change(key:keyof DesignPreferences,value:string){
    const next={...current,[key]:value}
    if(!value)delete next[key]
    stage(next);report('')
  }
  function save(){
    try{
      const result=saveDesignPreferences(current)
      report(result?'已保存':'已清空');stage(undefined)
    }catch{report('未保存，请检查本机存储或输入内容')}
  }
  return <fieldset className="coach-personal-design" aria-label="个人设计偏好">
    <small>本机项目共用，关联会话的 AI 可读。项目规则优先，保存不改稿。</small>
    {(Object.keys(designChoices) as (keyof typeof designChoices)[]).map(key=>{
      const {label,options}=designChoices[key]
      return <label key={key} className="coach-setting-row">{key==='purpose'?'用途':label}<select aria-label={label} value={current[key]??''} onChange={e=>change(key,e.target.value)}>
        <option value="">不限</option>
        {Object.entries(options).map(([v,text])=><option value={v} key={v}>{text}</option>)}
      </select></label>
    })}
    <label className="coach-design-rules">补充<textarea rows={2} maxLength={360} aria-label="补充偏好" value={current.notes??''}
      placeholder="大图优先，少用边框" onChange={e=>change('notes',e.target.value)}/></label>
    <div className="coach-setting-row">
      <button type="button" disabled={!Object.keys(current).length} onClick={()=>{stage({});report('保存后清空')}}>清空</button>
      <small role="status">{pending?message:''}</small>
      {pending&&<button type="button" onClick={()=>{stage(undefined);report('')}}>取消</button>}
      <div role="status"><button type="button" aria-label={result||'保存偏好'} disabled={!pending} onClick={save}>{result||'保存'}</button></div>
    </div>
  </fieldset>
}
export function ProjectSettings({draft,edit,openEditor,disabled,folder,branch,readBranch}:ProjectControls){
  const [failed,setFailed]=useState(false)
  const [category,select]=useState('常规')
  if(!draft)return <section className="coach-def-body"><strong>个人偏好</strong><PersonalDesign/></section>
  const design=draft.design??{}
  const hasCover=!!(design.defense||isCourse(draft)||design.brand)
  const categories=['常规',...(hasCover?['封面']:[]),'排版','表格','偏好']
  const active=categories.includes(category)?category:'常规'
  const shape=design.bullets===false?'none':design.bulletShape??'circle'
  const change=(diff:Design)=>edit?.({design:{...design,...diff}})
  return <section className="coach-def-body">
    <div className="coach-rule-tabs coach-deck-categories" role="group" aria-label="文稿设置分类">
      {categories.map(name=><button type="button" key={name} aria-pressed={active===name} onClick={()=>select(name)}>{name}</button>)}
    </div>
    {active==='偏好'&&<PersonalDesign/>}
    <fieldset disabled={!edit||disabled}>
      <TemplateSettings draft={draft} edit={edit} category={active}>
      <label className="coach-setting-row">主题<select value={draft.theme} onChange={event=>edit?.({theme:event.target.value as Deck['theme']})}>
        {Object.entries(themes).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="coach-setting-row">页脚<select aria-label="全稿页脚" value={footerOf(draft)} onChange={event=>edit?.({footer:event.target.value as Deck['footer']})}>
        {Object.entries(footers).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
      <label className="coach-setting-row" title="单页指定的字体优先">正文字体<select value={draft.defaultFont??''} onChange={event=>edit?.({defaultFont:event.target.value||undefined})}>
        <option value="">默认 · {draft.design?.visual?.typography?.body??typography.font}</option>{pageFonts.map(font=><option key={font}>{font}</option>)}
      </select></label>
      <label className="coach-setting-row" title="单页指定的段距优先">段距<select value={draft.defaultGap??''} onChange={event=>edit?.({defaultGap:event.target.value===''?undefined:Number(event.target.value)})}>
        <option value="">跟随版式</option>{paragraphGaps.map(gap=><option key={gap} value={gap}>{gap} 磅</option>)}
      </select></label>
      </TemplateSettings>
      {active==='排版'&&<>
      <label className="coach-setting-row">西文字体<select aria-label="科研西文字体" value={design.latinFont??westernFonts[0]} onChange={e=>change({latinFont:e.target.value})}>
        {westernFonts.map(font=><option key={font}>{font}</option>)}
      </select></label>
      <label className="coach-setting-row">西文字号 · {design.latinScale??100}%<input aria-label="西文字号比例" type="range" min="90" max="110" value={design.latinScale??100} onChange={e=>change({latinScale:Number(e.target.value)})}/></label>
      <label className="coach-setting-row">代码字体<select aria-label="科研代码字体" value={design.codeFont??codeFonts[0]} onChange={e=>change({codeFont:e.target.value})}>
        {codeFonts.map(font=><option key={font}>{font}</option>)}
      </select></label>
      <label className="coach-setting-row">页眉引用<select value={design.topSource?design.citationFormat??'journal':'off'}
        onChange={e=>change(e.target.value==='off'?{topSource:false}:{topSource:true,citationFormat:e.target.value as Design['citationFormat']})}>
        <option value="off">隐藏</option>
        {Object.entries(citationFormats).map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select></label>
      {design.topSource&&design.citationFormat==='custom'&&<CitationTemplate design={design} change={change}/>}
      <label className="coach-setting-row">节号<select value={(design.numbering??draft.pages.some(p=>!!p.section))?'on':'off'} onChange={e=>change({numbering:e.target.value==='on'})}><option value="on">标题左侧</option><option value="off">隐藏</option></select></label>
      <label className="coach-setting-row">大图解读<select value={design.direction??'top'} onChange={e=>change({direction:e.target.value as Design['direction']})}>
        {Object.entries(directions).map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select></label>
      <label className="coach-setting-row">左右布局图宽 · {design.share??60}%<input type="range" min="40" max="75" value={design.share??60} onChange={e=>change({share:Number(e.target.value)})}/></label>
      <label className="coach-setting-row">正文对齐<select value={design.align??'left'} onChange={e=>change({align:e.target.value as Design['align']})}><option value="left">左对齐</option><option value="center">居中</option></select></label>
      <label className="coach-setting-row">项目符号<select value={shape} onChange={e=>change({bullets:e.target.value!=='none',bulletShape:e.target.value as Design['bulletShape']})}>
        {Object.entries(bulletShapes).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      {shape!=='none'&&<>
        <label className="coach-setting-row">符号大小 · {design.bulletSize??38}%<input type="range" min="20" max="80" value={design.bulletSize??38} onChange={e=>change({bulletSize:Number(e.target.value)})}/></label>
        <label className="coach-setting-row">符号间距 · {design.bulletGap??18} px<input type="range" min="4" max="40" value={design.bulletGap??18} onChange={e=>change({bulletGap:Number(e.target.value)})}/></label>
      </>}
      <label className="coach-setting-row">图下间距 · {design.figureGap??36} px<input type="range" min="0" max="96" value={design.figureGap??36} onChange={e=>change({figureGap:Number(e.target.value)})}/></label>
      </>}
      {active==='表格'&&<>
      <label className="coach-setting-row">表宽<select value={design.table?.width??'auto'} onChange={e=>change({table:{...design.table,width:e.target.value==='auto'?'auto':Number(e.target.value)}})}>
        <option value="auto">自适应</option>{Array.from(new Set([65,75,85,90,design.table?.width])).map(w=>typeof w==='number'?<option key={w} value={w}>{w}%</option>:null)}
      </select></label>
      <label className="coach-setting-row">行距<select value={design.table?.density??'standard'} onChange={e=>change({table:{...design.table,density:e.target.value as 'compact'|'standard'|'loose'}})}>
        <option value="compact">紧凑</option><option value="standard">标准</option><option value="loose">宽松</option>
      </select></label>
      <label className="coach-setting-row">样式<select aria-label="表格样式" value={design.tableStyle??'three'} onChange={e=>change({tableStyle:e.target.value as Design['tableStyle']})}><option value="three">三线表</option><option value="rows">行分隔线</option></select></label>
      {(['headerAlign','cellAlign'] as const).map(key=><label key={key} className="coach-setting-row">{key==='headerAlign'?'表头对齐':'内容对齐'}<select value={design[key]??(key==='headerAlign'?'follow':'auto')} onChange={e=>change({[key]:e.target.value})}>
        {key==='cellAlign'?<option value="auto">自动 · 数值靠右</option>:<option value="follow">跟随列</option>}<option value="left">靠左</option><option value="center">居中</option><option value="right">靠右</option>
      </select></label>)}
      {(['firstBold','headerBold','emphasis'] as const).map(key=><label key={key} className="coach-setting-row">{({firstBold:'首列加粗',headerBold:'表头加粗',emphasis:'智能体强调关键数据'})[key]}<select value={(design[key]??key!=='firstBold')?'on':'off'} onChange={e=>change({[key]:e.target.value==='on'})}><option value="on">开启</option><option value="off">关闭</option></select></label>)}
      <label className="coach-setting-row">表后间距 · {design.tableGap??48} px<input type="range" min="0" max="96" value={design.tableGap??48} onChange={e=>change({tableGap:Number(e.target.value)})}/></label>
      </>}
    </fieldset>
    {active!=='偏好'&&!edit&&<div className="coach-setting-row">试讲版本只读{openEditor&&<Button disabled={disabled} onClick={openEditor}>返回制作</Button>}</div>}
    {active!=='偏好'&&folder&&<div className="coach-setting-row"><span>{folder}<small>{failed?'未找到可读的 Git 分支':branch}</small></span>
      <Button disabled={disabled} onClick={()=>{setFailed(false);void readBranch?.().catch(()=>setFailed(true))}}>查看 Git 分支</Button></div>}
  </section>
}

function CopyAction({label,value,preview}:{label:string;value:string;preview?:string}){
  const [result,report]=useState('')
  useEffect(()=>{
    if(!result)return
    const timer=setTimeout(()=>report(''),result==='已复制'?1800:3500)
    return ()=>clearTimeout(timer)
  },[result])
  async function copy(){
    try{await navigator.clipboard.writeText(value);report('已复制')}
    catch{report('复制失败')}
  }
  return <button type="button" className="coach-copy-action" aria-label={'复制'+label} title={result||'复制'+label+' · '+value}
    data-result={result} onClick={()=>void copy()}>
    {result!=='复制失败'&&preview}<Icon name={result==='已复制'?'check':'copy'} size={15}/><span role="status">{result}</span>
  </button>
}

export function StorageSettings({project,draft,clearCache,disabled}:ProjectControls){
  const outputId=useId()
  const [root,setRoot]=useState('')
  const [unlinked,count]=useState(0)
  const [hasRecords,setHasRecords]=useState(false)
  useEffect(()=>{void unlinkedCount().then(count).catch(()=>setError('无法读取本机项目'))},[])
  async function browse(){
    setBusy(true);setError('');setOperation('选择项目目录')
    try{
      const path=await pickDirectory()
      if(path)setRoot(path)
    }catch(e){
      if(!(e instanceof DOMException&&e.name==='AbortError'))setError('无法打开文件夹，请手动输入路径')
    }finally{setBusy(false);setOperation('')}
  }
  const [output,setOutput]=useState('')
  const [moved,setMoved]=useState<Awaited<ReturnType<typeof discoverProjects>>['moved']>([])
  const [original,setOriginal]=useState('')
  const [operation,setOperation]=useState('')
  const [scope,setScope]=useState('off')
  const [recordings,setRecordings]=useState<Awaited<ReturnType<typeof recordingUsage>>>()
  function measure(){
    void recordingUsage().then(setRecordings).catch(()=>setError('无法统计录音'))
    void read<unknown[]>('reports').then(rows=>setHasRecords(!!rows?.length)).catch(()=>setError('无法读取试讲记录'))
  }
  useEffect(()=>{
    measure()
    void archiveSettings().then(s=>setScope(s.enabled?s.audio?'audio':'text':'off')).catch(()=>setError('无法读取试讲配置'))
  },[original])
  async function records(action:string){
    setBusy(true);setError('');setOperation('正在检查文件')
    try{
      if(action==='scan'||action==='migrate'){
        const projects=await discoverProjects()
        setMoved(projects.moved)
        const stats=await syncRecords(action==='migrate')
        measure()
        const pending=stats.failed+projects.blocked
        const added=[projects.added&&projects.added+' 个项目',stats.added&&stats.added+' 场试讲'].filter(Boolean)
        confirm({text:[added.length?'新增 '+added.join('、'):'',pending&&pending+' 项待检查'].filter(Boolean).join('，')||'无新增内容'})
      }else{
        await configure(original,action!=='off',action==='audio')
        setScope(action)
        confirm({text:action==='off'?'已停止同步，保留已有文件':'已更新'})
      }
    }catch(e){setError(e instanceof Error?e.message:'试讲归档失败')}
    finally{setOperation('');setBusy(false)}
  }
  useEffect(()=>{void api('project-disk',{action:'settings'}).then(({path,output})=>{
    setOutput(output??'');setOriginal(path);setRoot(path)
  }).catch(()=>setError('无法读取默认目录'))},[])
  async function manage(migrate:boolean){
    setBusy(true);setError('');setOperation(migrate?'正在迁移项目':'正在保存目录')
    try{
      if(migrate){confirm({text:await migrateProjects()});count(await unlinkedCount())}
      else{
        const {path}=await api('project-disk',{action:'configure',path:root.trim()})
        setOriginal(path);setRoot(path);confirm({text:'已保存，现有项目位置不变'})
      }
    }catch(e){setError(e instanceof Error?e.message:'项目操作失败')}
    finally{setBusy(false);setOperation('')}
  }
  const [usage,setUsage]=useState<Awaited<ReturnType<typeof assetUsage>>>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [notice,confirm]=useConfirmation()
  useEffect(()=>{void assetUsage().then(setUsage).catch(()=>setError('无法读取素材占用'))},[])
  async function clean(){
    setBusy(true);setError('')
    try{
      const count=await cleanAssets()+await cleanRecordingObjects()
      measure()
      clearCache?.()
      confirm({text:'已清理 '+count+' 份未引用素材'+(clearCache?'，已清空导出缓存':'')})
      setUsage(await assetUsage())
    }catch(error){setError(error instanceof Error?error.message:'清理失败')}
    finally{setBusy(false)}
  }
  const locked=busy||disabled
  const changed=root!==original
  const unavailable=locked||!original||changed
  const sizes=[['项目素材',usage?.bytes??0],['试讲材料',recordings?.files??0],['录音',recordings?.audio??0],['录音片段',recordings?.partial??0]] as const
  const total=sizes.reduce((sum,[,bytes])=>sum+bytes,0)
  const size=(bytes:number)=>bytes<104858?Math.ceil(bytes/1024)+' KiB':(bytes/1048576).toFixed(1)+' MiB'
  return <section className="coach-def-body coach-storage">
    <div className="storage-head">
      <label htmlFor="coach-default-root">项目目录</label>
      <button type="button" disabled={unavailable} title="扫描项目与试讲记录" aria-label="扫描目录" onClick={()=>void records('scan')}><Icon name="reflow"/></button>
    </div>
    <div className="storage-path">
      <input id="coach-default-root" aria-label="本机项目目录" value={root} title={root} placeholder="本机路径" disabled={locked}
        onKeyDown={e=>{if(e.nativeEvent.isComposing)return
          if(e.key==='Enter'&&changed&&root.trim()){e.preventDefault();void manage(false)}
          if(e.key==='Escape'&&changed){e.stopPropagation();setRoot(original)}
        }} onChange={e=>setRoot(e.target.value)}/>
      {!changed&&root&&<CopyAction key={root} label="项目目录" value={root}/>}
      <button type="button" disabled={locked} aria-label="选择文件夹" title="选择文件夹" onClick={()=>void browse()}><Icon name="file" size={19}/></button>
      {changed&&<button type="button" disabled={locked||!root.trim()} aria-label="保存项目目录" title="保存项目目录" onClick={()=>void manage(false)}><Icon name="save" size={18}/></button>}
    </div>
    {changed&&<div className="storage-line" role="status"><small>保存或取消后可同步，已有项目不移动。</small>
      <button type="button" disabled={locked} onClick={()=>setRoot(original)}>取消</button></div>}
    {unlinked>0&&<div className="storage-line"><span>{unlinked} 个项目未关联目录</span>
      <button type="button" disabled={unavailable} title="复制到项目目录并保留原稿" onClick={()=>void manage(true)}>复制到此目录</button></div>}
    {moved.map(item=><div key={item.id} className="storage-line"><span>原目录 {item.previous}<br/>新目录 {item.path}</span>
      <button disabled={unavailable} onClick={async()=>{
        setBusy(true)
        try{await rebindProject(item);setMoved(list=>list.filter(row=>row.id!==item.id));confirm({text:'请重新打开项目核对源稿'})}
        catch(e){setError(e instanceof Error?e.message:'关联失败')}finally{setBusy(false)}
      }}>确认换目录</button></div>)}
    <div className="draft-preference coach-output"><div><label htmlFor={outputId}>历史版本和导出文件仅存本机</label>
      {output?<div className="coach-copy-value"><small title={output}>{output}</small><CopyAction key={output} label="导出目录" value={output}/></div>:<small>仅影响新生成的文件</small>}
      </div><input id={outputId} type="checkbox" role="switch" disabled={unavailable} checked={!!output} onChange={async event=>{
        setBusy(true)
        try{const result=await api('project-disk',{action:'artifacts',localOnly:event.target.checked});setOutput(result.output??'')}
        catch{setError('无法保存存储设置')}finally{setBusy(false)}
      }}/></div>
    <CloudPanel root={original} disabled={unavailable} scope={scope} project={project} projectName={draft?.name}/>
    <div className="storage-line coach-sync-group">
      <strong>试讲同步</strong>
      <div role="group" aria-label="试讲同步" className="storage-modes">
        {([['off','仅本机'],['text','复盘记录'],['audio','含录音']] as const).map(([id,label])=>
          <button type="button" key={id} disabled={unavailable} aria-pressed={scope===id} title={id==='audio'?'复盘记录和录音，压缩需要 FFmpeg':id==='text'?'含课件、讲稿、发言和追问':label}
            onClick={()=>void records(id)}>{label}</button>)}
      </div>
    </div>
    {scope!=='off'&&<small>项目目录保存课件、讲稿、发言{scope==='audio'?'、追问和录音':'和追问，不含录音'}。</small>}
    {hasRecords&&<div className="storage-line"><span>历史试讲</span>
      <button type="button" disabled={unavailable} title="保留本机原记录" onClick={()=>void records('migrate')}>{scope==='off'?'全部归档到本机':'全部归档到项目目录'}</button></div>}
    <div className="storage-head"><strong>{total?'本机占用约 '+size(total):'本机存储'}</strong>
      <button type="button" disabled={locked} title="保留原稿、历史版本与试讲材料" onClick={()=>void clean()}>{clearCache?'清理缓存和闲置素材':'清理闲置素材'}</button></div>
    {usage&&recordings&&total>0&&<div className="storage-usage">
      {total>0&&<div className="storage-meter" aria-hidden="true">{sizes.map(([label,bytes])=><i key={label} style={{flex:bytes}}/>)}</div>}
      <div>{sizes.map(([label,bytes])=><small hidden={!bytes} key={label}>{label} {size(bytes)}</small>)}</div>
    </div>}
    <Feedback progress={busy?operation||'正在清理':''} error={error} dismiss={()=>setError('')} result={notice?.text}/>
  </section>
}

type EventRow=TraceRow&{stage?:string;http?:number;uploaded?:number;downloaded?:number;reused?:number;conflicts?:number;level:string;category:string;success?:boolean;requestId?:string;code?:string;page?:number}
type Snapshot={level:string;events:EventRow[];metrics:EventRow[];platform:string;arch?:string;node:string;dsh?:string}
const platforms:Record<string,string>={win32:'Windows',darwin:'macOS',linux:'Linux'}
const levels:Record<string,string>={info:'信息',warn:'警告',error:'错误',debug:'调试'}
const views={
  calls:['AI 调用','暂无调用','AI 调用'],
  perf:['性能记录','暂无性能记录','性能'],
  host:['运行日志','暂无运行日志','运行'],
  sync:['云端同步','暂无同步记录','同步'],
  feedback:['反馈记录','近期暂无反馈','反馈'],
} as const
const names:Record<string,string>={recorded:'已记录',rejected:'已拒绝','rate limited':'已限流',started:'启动',stopped:'停止',completed:'完成',failed:'失败',ready:'就绪',finished:'结束',forbidden:'禁止访问',import:'导入',preview:'预览',save:'保存',batch:'批量修改',layout:'排版',formula:'公式',
  media:'媒体解码','batch.layout':'布局检查','batch.snapshot':'版本快照','batch.formula':'公式校验','batch.persist':'保存状态更新','batch.sync':'目录同步','batch.update':'撤销记录与页面跟随',
  studio:'制作','tool completed':'操作完成','request failed':'请求失败','creation acknowledged':'项目已创建','export acknowledged':'导出已确认','batch acknowledged':'批改已确认',
  'candidate submitted':'已提交修改','turn linked':'已关联会话','tool rejected':'操作被拒绝','tool failed':'操作失败',
  'context read':'已读取上下文','pre-step skipped':'已跳过预处理','selection image unavailable':'选区图像不可用',focus:'更新关联范围',
  'sync.read':'读取源稿','sync.write':'写入源稿','export.pptx':'导出 PPT','export.pdf':'导出 PDF','export.both':'联合导出','export.multi':'批量导出',speech:'语音识别',feedback:'运行反馈',question:'现场分析',research:'深入研读',plugin:'插件',route:'请求'}
// FontFaceSet.check alone also succeeds for unknown system fonts.
function fontReport(){
  const ctx=document.createElement('canvas').getContext('2d')
  if(!ctx)return '无法检测本机字体'
  const width=(face:string)=>{
    ctx.font='48px '+face
    return ctx.measureText('科研汇报 Wmi 012345').width
  }
  const absent=[typography.font,'Calibri','Times New Roman','Consolas'].filter(name=>
    ['serif','monospace','sans-serif'].every(base=>width('"'+name+'",'+base)===width(base)))
  return absent.length?'可能缺少 '+absent.join('、')+'，请检查换行和表格。':'常用字体齐全'
}

export function Diagnostics({about,sessionId}:{about:boolean;sessionId?:string}){
  const [fonts]=useState(fontReport)
  const [snapshot,setSnapshot]=useState<Snapshot>()
  const [failed,setFailed]=useState(false)
  const [refresh,reload]=useState(0)
  const [loading,setLoading]=useState(true)
  const [filter,setFilter]=useState<keyof typeof views>(sessionId?'calls':'perf')
  const [trace,findTrace]=useState('')
  const metrics=filter==='perf'
  const [copyState,setCopyState]=useState('')
  useEffect(()=>{
    if(!copyState)return
    const timer=setTimeout(()=>setCopyState(''),1800)
    return ()=>clearTimeout(timer)
  },[copyState,filter])
  useEffect(()=>{
    let active=true
    setFailed(false)
    setLoading(true)
    api('diagnostics').then(data=>{if(active)setSnapshot(data)}).catch(()=>{if(active)setFailed(true)}).finally(()=>{if(active)setLoading(false)})
    return ()=>{active=false}
  },[refresh])
  const prefix=trace.trim().toLowerCase()
  const rows=metrics?snapshot?.metrics:filter==='sync'?snapshot?.events.filter(r=>r.category==='sync'&&(!prefix||(r.traceId||r.requestId)?.toLowerCase().startsWith(prefix))):filter==='feedback'?snapshot?.events.filter(row=>row.category==='feedback'):snapshot?.events
  async function copyDiagnostics(){
    try{
      await navigator.clipboard.writeText(JSON.stringify({pluginVersion:renderer.version,build:renderer.build,promptVersion:promptMeta.version,
        platform:snapshot?.platform,arch:snapshot?.arch,node:snapshot?.node,dsh:snapshot?.dsh,events:rows},null,2))
      setCopyState('已复制')
    }catch{setCopyState('复制失败')}
  }
  return <section className={about?'coach-def-body coach-about':'coach-def-body coach-diagnostics'}>
    {about?<>
      <div className="coach-setting-row">版本<div className="coach-copy-value"><strong>v{renderer.version}</strong><CopyAction label="插件版本" value={renderer.version}/></div></div>
      {snapshot?.dsh&&<div className="coach-setting-row">DSH<small>{snapshot.dsh}</small></div>}
      {snapshot&&<div className="coach-setting-row">课件转换<small>{capabilities(snapshot.platform).office?'优先用 PowerPoint，失败时用内置预览':'内置 PPTX 预览，导出图片版 PDF。旧版 PPT 需转为 PPTX 或 PDF。'}</small></div>}
      <div className="coach-setting-row">本机字体<small>{fonts}</small></div>
      <div className="coach-setting-row">仓库<a href={homepage} target="_blank" rel="noreferrer">GitHub ↗</a></div>
      <div className="coach-setting-row">构建<div className="coach-copy-value"><small title={renderer.build}>{renderer.build}</small><CopyAction label="构建版本" value={renderer.build}/></div></div>
      <div className="coach-setting-row">提示词<div className="coach-copy-value"><small title={promptMeta.hash}>v{promptMeta.version} · {promptMeta.hash.slice(0,12)}</small><CopyAction label="提示词版本" value={`v${promptMeta.version} · ${promptMeta.hash}`}/></div></div>
      {snapshot&&<div className="coach-setting-row">环境<small>{platforms[snapshot.platform]??snapshot.platform} {snapshot.arch} · Node {snapshot.node}</small></div>}
    </>:<>
      <div className="coach-log-tools">
        <div className="coach-rule-tabs" role="group" aria-label="诊断类型">
          {(Object.keys(views) as (keyof typeof views)[]).map(key=><button key={key} type="button" title={views[key][0]} aria-label={views[key][0]} aria-pressed={filter===key} onClick={e=>{
            setFilter(key);setCopyState('');e.currentTarget.closest('.coach-settings-scroll')?.scrollTo(0,0)
          }}>{views[key][2]}</button>)}
        </div>
        <button type="button" aria-label="刷新" title="刷新" disabled={loading} onClick={()=>reload(value=>value+1)}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 5v6h-6M20 11a8 8 0 1 0-1.6 6"/></svg>
        </button>
      </div>
      {filter==='calls'&&<CallPanel key={`${sessionId}-${refresh}`} sessionId={sessionId} names={names} events={snapshot?.events??[]} metrics={snapshot?.metrics??[]}/>}
      {!failed&&filter!=='calls'&&<div className="coach-log-content" aria-busy={loading}>
        {(filter==='sync'||!!rows?.length)&&<div className="coach-log-meta" title={snapshot&&`日志级别：${levels[snapshot.level]??snapshot.level}`}>
          {filter==='sync'&&<input type="search" aria-label="同步 ID" placeholder="筛选同步 ID" value={trace} onChange={e=>{findTrace(e.target.value);setCopyState('')}}/>}
          {!!rows?.length&&<><span role="status">{filter==='sync'?'':'本次运行 · '}{rows.length} 条</span>
            <button type="button" title={copyState||'复制诊断'} aria-label={copyState||'复制诊断'} disabled={loading} onClick={copyDiagnostics}>
              <Icon name={copyState==='已复制'?'check':'copy'} size={15}/>{copyState||'复制诊断'}</button></>}
        </div>}
        {rows?.length?<ul>{rows.map((row,index)=>{
            const operation=row.stage?stages[row.stage]??row.stage:row.operation??row.category
            const id=row.traceId||row.requestId
            const idLabel=row.category==='sync'?'同步 ID':row.traceId?'追踪 ID':'请求 ID'
            const status=row.success===undefined?row.level:row.success?'success':'error'
            const action=row.action&&names[row.action]
            const result=row.success===undefined?(row.level==='info'?'':levels[row.level]??row.level):row.success?'成功':'失败'
            const showAction=row.action!=='finished'&&action&&action!==result&&!(row.success===true&&row.action==='completed')
            const detail=[row.stage&&row.uploaded!==undefined&&`上传 ${row.uploaded} · 下载 ${row.downloaded??'—'} · 复用 ${row.reused??'—'}`,row.conflicts?`冲突 ${row.conflicts}`:'',row.page?`第 ${row.page} 页`:'',row.code].filter(Boolean).join(' · ')
            return <li key={index} title={[row.traceId,row.requestId!==row.traceId&&row.requestId].filter(Boolean).join(' · ')}>
              <time dateTime={row.at}>{new Date(row.at).toLocaleTimeString('zh-CN',{hour12:false})}</time>
              <span className="coach-log-op">{showAction&&operation==='studio'?action:<>{names[operation]??operation}{showAction&&' · '+action}</>}{row.http&&!row.code&&' · '+row.http}</span>
              {(id||detail)&&<div className="coach-log-extra">
                {id&&<CopyAction key={id} label={idLabel+' '+id.slice(0,8)} value={id} preview={id.slice(0,8)}/>}
                {detail&&<small className="coach-log-detail">{detail}</small>}
              </div>}
              <span className="coach-log-duration">{row.durationMs!==undefined&&ms(row.durationMs)}</span>
              {result&&<span data-status={status}>{result}</span>}
            </li>
          })}</ul>:<div className="coach-log-empty" role="status"><IconClockOutlineRegular/>{loading?'正在读取…':filter==='sync'&&prefix?'没有匹配的同步 ID':views[filter][1]}</div>}
      </div>}
    </>}
    {failed&&<p role="alert">无法读取宿主诊断信息。{about&&<Button onClick={()=>reload(value=>value+1)}>重试</Button>}</p>}
  </section>
}
