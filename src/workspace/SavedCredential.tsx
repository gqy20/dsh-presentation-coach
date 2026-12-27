import {useEffect,useRef,useState} from 'react'
import {api} from './transport'

export function SavedCredential({kind}:{kind:'speech'|'cloud'}){
  const label=kind==='speech'?'语音密钥':'坚果云应用密码'
  const [value,show]=useState('')
  const [busy,wait]=useState(false)
  const [message,notice]=useState('')
  const request=useRef(0)
  useEffect(()=>{
    const hide=()=>{request.current++;show('');wait(false);notice('')}
    window.addEventListener('blur',hide)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      request.current++
      window.removeEventListener('blur',hide)
      document.removeEventListener('visibilitychange',hide)
    }
  },[])
  useEffect(()=>{
    if(!value)return
    const timer=setTimeout(()=>show(''),30000)
    return ()=>clearTimeout(timer)
  },[value])
  async function read(copy:boolean){
    notice('')
    if(!copy&&value){show('');return}
    const id=++request.current
    wait(true)
    try{
      const text=value||(await api('saved-credential',kind)).value
      if(id!==request.current)return
      if(!copy){show(text);return}
      await navigator.clipboard.writeText(text)
      if(id===request.current)notice('已复制')
    }catch{
      if(id===request.current)notice(copy?'复制失败，请在本机桌面显示后手动复制':'无法显示，请在本机 DSH 桌面检查已保存的凭据')
    }finally{if(id===request.current)wait(false)}
  }
  return <div className="coach-saved-secret">
    <span>{label}</span>
    <button type="button" disabled={busy} aria-label={(value?'隐藏':'显示')+label} aria-pressed={!!value} onClick={()=>void read(false)}>{value?'隐藏':'显示'}</button>
    <button type="button" disabled={busy} aria-label={'复制'+label} onClick={()=>void read(true)}>复制</button>
    <small role="status">{message||(value?'30 秒后自动隐藏':'')}</small>
    {value&&<input aria-label={'已保存的'+label} readOnly autoComplete="off" spellCheck={false} value={value} onFocus={e=>e.currentTarget.select()}/>}
  </div>
}
