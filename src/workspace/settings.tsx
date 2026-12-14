import { useRef, type ReactNode } from 'react'
import { Button, Modal, IconCloseOutlineRegular, IconPlayOutlineRegular, IconFolderOpenOutlineRegular, IconEditOutlineRegular, IconNewChatOutlineRegular, IconSearchOutlineRegular, IconBranchOutlineRegular, IconChecklistOutlineRegular, IconCodeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { SpeechSettings } from './speech-settings'
import { IconMicrophoneOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { DefinitionPanel } from './definition-panel'
import type { DefinitionId } from './definitions'

const pages = [
  {id:null, label:'材料', icon:IconFolderOpenOutlineRegular},
  {id:'speech', label:'语音识别', icon:IconMicrophoneOutlineRegular},
  {id:'session', label:'本场规则', icon:IconEditOutlineRegular},
  {id:'question', label:'现场分析', icon:IconNewChatOutlineRegular},
  {id:'research', label:'深入研读', icon:IconSearchOutlineRegular},
  {id:'hooks', label:'事件钩子', icon:IconBranchOutlineRegular},
  {id:'evidence', label:'引文核对', icon:IconChecklistOutlineRegular},
  {id:'project', label:'开发约定', icon:IconCodeOutlineRegular},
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

type Props = {
  engine:'dsh'|'qwen'
  onEngine:(v:'dsh'|'qwen')=>void
  definition: DefinitionId | 'speech' | null
  onDefinition: (id: DefinitionId | 'speech' | null) => void
  open: boolean
  onClose: () => void
  rules: string
  onRules: (rules: string) => void
  materialName: string
  materialError: string
  reading: boolean
  onMaterial: (file: File) => void
  sample?: File
  onSample: (file: File) => void
  locked: boolean
  canPlay: boolean
  onPlay: () => void
}

export function CoachSettings(props: Props) {
  const heading = props.definition ? pages.find(page => page.id === props.definition)!.label : '演讲材料'
  return <Modal headless open={props.open} onClose={props.onClose} title="演讲设置" className="coach-settings-modal">
    <h2 className="coach-settings-title">演讲设置</h2>
    <h3 className="coach-section-title">{heading}</h3>
    <Button className="coach-settings-close" size="sm" icon={<IconCloseOutlineRegular size={16}/>}
      aria-label="关闭" title="关闭" onClick={props.onClose}/>
    <select className="coach-def-select" aria-label="设置页面" value={props.definition ?? 'materials'}
      onChange={e => props.onDefinition(pages.find(page => page.id === e.currentTarget.value)?.id ?? null)}>
      {pages.map(page => <option key={page.label} value={page.id ?? 'materials'}>{page.label}</option>)}
    </select>
    <nav className="coach-settings-nav" aria-label="设置导航">
      {pages.map(({id,label,icon: Icon}) => <button key={label} type="button"
        className={id === 'question' ? 'start-definitions' : undefined}
        aria-current={props.definition === id ? 'page' : undefined} onClick={() => props.onDefinition(id)}>
        <Icon size={16}/><span>{label}</span>
      </button>)}
    </nav>
    <div key={props.definition ?? 'materials'} className="coach-settings-scroll" tabIndex={0} role="region"
      aria-label={heading}>
      {props.definition === 'speech' ? (props.open && <SpeechSettings locked={props.locked}/>) : props.definition ? <DefinitionPanel id={props.definition} rules={props.rules} locked={props.locked} edit={props.onRules}/> :
      <section className="coach-def-body">
        <label className="coach-reading-mode">研读方式<select disabled={props.locked} value={props.engine} onChange={e=>props.onEngine(e.currentTarget.value==='qwen'?'qwen':'dsh')}>
          <option value="dsh">DSH 原生 Agent</option><option value="qwen">千问直接研读</option>
        </select></label>
        <p className="muted">{props.engine==='dsh'?'DSH 检索课件与文献，调用记录可能保留在会话中。':'课件和文献文本将发送至千问。'}<br/>语音识别、追问和引文核查使用千问。</p>
        <FileRow label="参考文献" name={props.reading ? '读取中…' : props.materialName} hint="PDF、Markdown 或文本"
          accept=".pdf,.md,.txt" disabled={props.locked} onSelect={props.onMaterial}/>
        {props.materialError && <p role="alert">{props.materialError}</p>}
        <FileRow label="示例音频" name={props.sample?.name} hint="本地录音" accept="audio/*"
          disabled={props.locked} onSelect={props.onSample}>
          {props.sample && <Button aria-label="播放样音" title="播放样音" icon={<IconPlayOutlineRegular/>}
            disabled={!props.canPlay} onClick={props.onPlay}/>}
        </FileRow>
      </section>}
    </div>
  </Modal>
}
