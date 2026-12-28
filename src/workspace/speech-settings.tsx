import { useEffect, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { Feedback, useConfirmation } from './progress'
import { api } from './transport'
import {SavedCredential} from './SavedCredential'

export function SpeechSettings({locked}: {locked: boolean}) {
  const [source, setSource] = useState<'plugin' | 'system' | 'none' | null>()
  const [origin,setOrigin]=useState('')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useConfirmation()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api('speech-status').then(r => { if (active) {
      setSource(r.source)
      if(r.ref)setOrigin((r.environment?'环境变量':'DSH 凭据')+' · '+r.ref)
    } })
      .catch(() => { if (active) {setSource(null);setError('读取配置失败，请重新打开设置')} })
    return () => { active = false }
  }, [])
  async function submit(remove = false) {
    setBusy(true); setError(''); setNotice(undefined)
    try {
      const result = remove ? await api('speech-forget') : await api('speech-verify', key.trim() ? {key:key.trim()} : {})
      if(result.ref)setOrigin((result.environment?'环境变量':'DSH 凭据')+' · '+result.ref)
      setSource(result.source); setKey(''); setNotice({text:remove ? '已移除插件密钥' : '实时转写已连接'})
    } catch (e) { setError(e instanceof Error ? e.message : '连接失败，请重试') }
    finally { setBusy(false) }
  }
  return <form className="coach-def-body coach-speech" onSubmit={e => { e.preventDefault(); void submit() }}>
    <div className="coach-key-line">
      <label htmlFor="coach-speech-key">千问 API Key</label>
      <p id="coach-key-hint">{source === 'system' ? origin||'本机密钥' : source === 'plugin' ? '已保存到 DSH 凭据服务' : source===undefined?'正在读取配置…':'请使用已开通实时语音服务的千问或百炼密钥'}</p>
    </div>
    <div className="coach-speech-actions">
    <input aria-describedby="coach-key-hint" id="coach-speech-key" type="password" autoComplete="off" spellCheck={false}
      value={key} disabled={locked || busy} onChange={e => { setKey(e.currentTarget.value); setNotice(undefined); setError('') }}
      placeholder={source && source !== 'none' ? '粘贴新密钥以更换' : '粘贴 API Key'}/>
    <Button type="submit" variant="primary" disabled={locked || busy || (!key.trim() && (!source || source === 'none'))}>
      {busy ? '处理中…' : key.trim() || source === 'none' ? '验证并保存' : '测试连接'}</Button>
    </div>
    {source === 'none' && <a href="https://help.aliyun.com/zh/model-studio/get-api-key/" target="_blank" rel="noreferrer">如何获取 API Key</a>}
    <Feedback progress="" result={notice?.text} error={error} dismiss={()=>setError('')}/>
    {source&&source!=='none'&&<div className="coach-secret-actions">
      {!busy&&!key&&<SavedCredential kind="speech"/>}
      {source==='plugin'&&<Button type="button" disabled={locked||busy} onClick={()=>void submit(true)}>移除密钥</Button>}
    </div>}
  </form>
}
