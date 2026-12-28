import { useRef, type ReactNode } from 'react'
import { Button, Modal, IconCloseOutlineRegular, IconPlayOutlineRegular, IconFolderOpenOutlineRegular, IconEditOutlineRegular, IconChecklistOutlineRegular, IconCodeOutlineRegular, IconMicrophoneOutlineRegular, IconSettingsOutlineRegular, IconClockOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Feedback } from './progress'
import { SpeechSettings } from './speech-settings'
import { DefinitionPanel } from './definition-panel'
import type { DefinitionId } from './definitions'
import { Diagnostics, ProjectSettings, StorageSettings, type ProjectControls } from './settings-panels'

const pages = [
  {id:'deck', label:'演示文稿', icon:IconPlayOutlineRegular},
  {id:'agent', label:'智能体', icon:IconSettingsOutlineRegular},
  {id:null, label:'试讲材料', icon:IconFolderOpenOutlineRegular},
  {id:'speech', label:'语音识别', icon:IconMicrophoneOutlineRegular},
  {id:'session', label:'试讲规则', icon:IconEditOutlineRegular},
  {id:'storage',label:'存储与同步',icon:IconChecklistOutlineRegular},
  {id:'diagnostics',label:'日志与诊断',icon:IconClockOutlineRegular},
  {id:'about',label:'关于',icon:IconCodeOutlineRegular},
] as const

type FileRowProps = {
  label: string
  name?: string
  hint: string
  accept: string
  disabled: boolean
  onSelect: (file: File) => void
  children?: ReactNode
}

function FileRow({label, name, hint, accept, disabled, onSelect, children}: FileRowProps) {
  const input = useRef<HTMLInputElement>(null)
  const action = name ? '更换' : '选择'
  return <div className="coach-file-row">
    <div className="coach-file-info">
      <span>{label}</span>
      <small title={name}>{name || hint}</small>
    </div>
    <div className="coach-file-actions">
      <input ref={input} type="file" hidden aria-label={label} accept={accept} disabled={disabled}
        onChange={e => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) onSelect(file)
        }}/>
      <Button disabled={disabled} aria-label={action+label} title={action+label} onClick={() => input.current?.click()}><IconFolderOpenOutlineRegular size={16}/></Button>
      {children}
    </div>
  </div>
}

function SessionToggle({label,hint,checked,change}:{label:string;hint:string;checked:boolean;change:(enabled:boolean)=>void}){
  return <label className="draft-preference">
    <span>{label}<small>{hint}</small></span>
    <input type="checkbox" role="switch" checked={checked} aria-label={label} aria-description={hint} onChange={event=>change(event.currentTarget.checked)}/>
  </label>
}

const definitions={session:'本场规则',question:'现场分析',research:'深入研读',evidence:'引文核对',hooks:'事件钩子',project:'开发约定'}
const advanced=(id:string)=>id==='hooks'||id==='project'
export type SettingsPage = DefinitionId | typeof pages[number]['id']
export type SettingsProps = {
  sessionId?:string
  definition: SettingsPage
  onDefinition: (id: SettingsPage) => void
  project:ProjectControls
  agent?:{autoApply:boolean;feedback:boolean;onApply:(value:boolean)=>void;onFeedback:(value:boolean)=>void}
  open: boolean
  onClose: () => void
  rules: string
  onRules: (rules: string) => void
  materialName: string
  materialError: string
  dismissMaterialError: () => void
  reading: boolean
  onMaterial: (file: File) => void
  sample?: File
  onSample: (file: File) => void
  locked: boolean
  canPlay: boolean
  onPlay: () => void
}

function AgentPreferences({agent,project}:{agent:NonNullable<SettingsProps['agent']>;project:ProjectControls}){
  const current=project.readOnly?'view':agent.autoApply?'auto':'confirm'
  return <section className="coach-def-body">
    <fieldset className="coach-ai-mode"><legend>AI 修改方式</legend>
      {!project.onReadOnly&&<small>打开制作项目后可设置仅查看。</small>}
      {([['view','仅查看','可分析和预览，不能改稿'],['confirm','先确认','确认后保存修改'],['auto','直接保存','授权范围内直接保存，可撤销']] as const).map(([mode,label,hint])=>
        <label key={mode}><input type="radio" name="coach-ai-mode" aria-label={label} aria-description={hint}
          checked={mode===current} disabled={mode==='view'&&!project.onReadOnly} onChange={()=>{
            if(mode!=='view')agent.onApply(mode==='auto')
            project.onReadOnly?.(mode==='view')
          }}/><span>{label}<small>{hint}</small></span></label>)}
    </fieldset>
    <SessionToggle label="允许反馈" hint="仅记录到本机" checked={agent.feedback} change={agent.onFeedback}/>
    <small>仅对当前会话生效</small>
  </section>
}

export function CoachSettings(props: SettingsProps) {
  const active=props.definition&&Object.hasOwn(definitions,props.definition)?'session':props.definition
  const heading=pages.find(page=>page.id===active)!.label
  const ruleTabs=(more:boolean)=>Object.entries(definitions).filter(([id])=>advanced(id)===more).map(([id,label])=>
    <button type="button" key={id} aria-pressed={props.definition===id} onClick={()=>props.onDefinition(id as DefinitionId)}>{label}</button>)
  return <Modal headless open={props.open} onClose={props.onClose} title="演讲搭子设置" className="coach-settings-modal">
    <h2 className="coach-settings-title">演讲搭子设置</h2>
    <h3 className="coach-section-title">{heading}</h3>
    <Button className="coach-settings-close" size="sm" icon={<IconCloseOutlineRegular size={16}/>}
      aria-label="关闭" title="关闭" onClick={props.onClose}/>
    <select className="coach-def-select" aria-label="设置页面" value={active ?? 'materials'}
      onChange={e => props.onDefinition(pages.find(page => page.id === e.currentTarget.value)?.id ?? null)}>
      {pages.map(page => <option key={page.label} value={page.id ?? 'materials'}>{page.label}</option>)}
    </select>
    <nav className="coach-settings-nav" aria-label="设置导航">
      {pages.map(({id,label,icon: Icon}) => <button key={label} type="button"
        className={id === 'storage' ? 'start-definitions' : undefined}
        aria-current={active === id ? 'page' : undefined} onClick={() => props.onDefinition(id)}>
        <Icon size={16}/><span>{label}</span>
      </button>)}
    </nav>
    <div key={active ?? 'materials'} className="coach-settings-scroll" tabIndex={0} role="region"
      aria-label={heading}>
      {!props.open?null:props.definition==='deck'?<ProjectSettings {...props.project}/>:props.definition==='agent'?
        props.agent?<AgentPreferences agent={props.agent} project={props.project}/>:<p>请在 DSH 会话右栏中设置智能体权限。</p>:
      props.definition==='storage'?<StorageSettings {...props.project} disabled={props.locked||props.project.disabled}/>:
      props.definition==='diagnostics'||props.definition==='about'?<Diagnostics sessionId={props.sessionId} about={props.definition==='about'}/>:
      props.definition==='speech'?<SpeechSettings locked={props.locked}/>:props.definition?<>
        <div className="coach-rule-tabs coach-common-rules">{ruleTabs(false)}</div>
        <details className="coach-pref-group" open={advanced(props.definition)}><summary>高级规则{advanced(props.definition)&&' · '+definitions[props.definition as DefinitionId]}</summary>
          <div className="coach-rule-tabs">{ruleTabs(true)}</div>
        </details>
        <DefinitionPanel id={props.definition} rules={props.rules} locked={props.locked} edit={props.onRules}/>
      </> :
      <section className="coach-def-body">
        <FileRow label="参考文献" name={props.reading ? '读取中…' : props.materialName} hint="PDF、Markdown 或文本"
          accept=".pdf,.md,.txt" disabled={props.locked} onSelect={props.onMaterial}/>
        <Feedback progress={props.reading?'正在读取文献':''} error={props.materialError} dismiss={props.dismissMaterialError}/>
        <FileRow label="示例音频" name={props.sample?.name} hint="本地录音" accept="audio/*"
          disabled={props.locked} onSelect={props.onSample}>
          {props.sample && props.canPlay && <Button aria-label="播放样音" title="播放样音" icon={<IconPlayOutlineRegular/>}
            disabled={!props.canPlay} onClick={props.onPlay}/>}
        </FileRow>
        <details className="coach-pref-group"><summary>使用的模型</summary>追问和研读使用 DSH 默认模型，语音识别使用千问。</details>
      </section>}
    </div>
  </Modal>
}
