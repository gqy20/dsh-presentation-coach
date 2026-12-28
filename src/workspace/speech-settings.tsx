import {useEffect,useState} from 'react'
import {api} from './transport'
import {SavedCredential,SecretInput} from './SavedCredential'

type Source='plugin'|'system'|'none'
export function SpeechSettings({locked}:{locked:boolean}){
  const [source,setSource]=useState<Source|null>(),[origin,setOrigin]=useState('')
  const [key,setKey]=useState(''),[mode,setMode]=useState<'view'|'edit'|'remove'>('view')
  const [busy,wait]=useState(false),[notice,notify]=useState(''),[error,fail]=useState('')
  const [attempt,retry]=useState(0)
  useEffect(()=>{
    let active=true
    setSource(undefined);fail('')
    api('speech-status').then(r=>{if(active){
      setSource(r.source)
      if(r.ref)setOrigin((r.environment?'环境变量':'DSH 凭据')+' · '+r.ref)
    }}).catch(()=>{if(active){setSource(null);fail('读取配置失败')}})
    return ()=>{active=false}
  },[attempt])
  useEffect(()=>{
    if(!notice)return
    const timer=setTimeout(()=>notify(''),3000)
    return ()=>clearTimeout(timer)
  },[notice])
  const configured=source==='plugin'||source==='system',editing=mode==='edit'||source==='none',removing=mode==='remove'
  const disabled=locked||busy
  function reset(next:typeof mode='view'){setKey('');fail('');notify('');setMode(next)}
  async function submit(remove=false){
    if(disabled||!source||removing!==remove||editing&&!key.trim())return
    wait(true);fail('');notify('')
    try{
      const result=remove?await api('speech-forget'):await api('speech-verify',editing?{key:key.trim()}:{})
      if(result.ref)setOrigin((result.environment?'环境变量':'DSH 凭据')+' · '+result.ref)
      setSource(result.source);reset();notify(remove?'已移除':editing?'已保存':'连接正常')
    }catch(e){fail(e instanceof Error?e.message:'连接失败，请重试')}
    finally{wait(false)}
  }
  const hint=source==='system'?origin||'本机密钥':source==='plugin'?'已保存到 DSH 凭据服务':'需要开通千问实时语音服务'
  return <form className="coach-def-body coach-speech" onSubmit={e=>{e.preventDefault();void submit()}} onKeyDown={e=>{
    if(e.key==='Escape'&&mode!=='view'){e.preventDefault();e.stopPropagation();if(!disabled)reset()}
  }}>
    <div className="coach-key-line">
      <strong>千问 API Key</strong>
      {source==='none'?<a href="https://help.aliyun.com/zh/model-studio/get-api-key/" target="_blank" rel="noreferrer">获取密钥 ↗</a>:
        <span role="status" title={hint} data-ready={configured}>{notice||(mode==='edit'?'更换中':source==='system'?'系统密钥':source==='plugin'?'已配置':source===undefined?'读取中…':'读取失败')}</span>}
      {source===null?<button type="button" onClick={()=>retry(attempt+1)}>重试</button>:configured&&!editing&&!removing&&
        <button type="submit" disabled={disabled}>{busy?'测试中…':error?'重试':'测试连接'}</button>}
    </div>
    {source&&(removing?<div className="coach-secret-controls" role="group" aria-label="移除确认">
      <span>移除插件密钥？</span><button type="button" autoFocus disabled={disabled} onClick={()=>reset()}>取消</button>
      <button type="button" data-danger disabled={disabled} onClick={()=>void submit(true)}>{busy?'移除中…':'确认移除'}</button>
    </div>:editing?<>
      <SecretInput label="千问 API Key" value={key} disabled={disabled} placeholder={configured?'输入新密钥':'输入已开通实时语音的密钥'} change={v=>{setKey(v);fail('')}}/>
      <div className="coach-secret-controls">
        {configured&&<button type="button" disabled={disabled} onClick={()=>reset()}>取消</button>}
        <button type="submit" disabled={disabled||!key.trim()}>{busy?'测试中…':'测试并保存'}</button>
      </div>
    </>:<SavedCredential kind="speech" disabled={disabled} edit={()=>reset('edit')} remove={source==='plugin'?()=>reset('remove'):undefined}/>)}
    {error&&source!==null&&<small role="alert">{error}</small>}
  </form>
}
