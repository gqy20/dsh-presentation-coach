import {useEffect,useRef,useState} from 'react'
import {CoachError} from '../issues'
import {api} from './transport'
import {Icon} from '../studio/Tools'

export function SecretButton({label,icon,disabled,click,danger,pressed}:{label:string;icon:'shown'|'hidden'|'copy'|'check'|'edit'|'trash';disabled:boolean;click:()=>void;danger?:boolean;pressed?:boolean}){
  return <button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} data-danger={danger} onClick={click}><Icon name={icon}/></button>
}

export function SecretInput({label,value,disabled,change,placeholder,focus=true}:{label:string;value:string;disabled:boolean;change:(v:string)=>void;placeholder:string;focus?:boolean}){
  const [visible,reveal]=useState(false)
  useEffect(()=>{
    if(!visible)return
    const hide=()=>reveal(false),timer=setTimeout(hide,30000)
    window.addEventListener('blur',hide);document.addEventListener('visibilitychange',hide)
    return ()=>{clearTimeout(timer);window.removeEventListener('blur',hide);document.removeEventListener('visibilitychange',hide)}
  },[visible])
  return <div className="coach-secret-field">
    <input autoFocus={focus} aria-label={label} type={visible&&!disabled?'text':'password'} autoComplete="new-password" disabled={disabled} spellCheck={false} placeholder={placeholder} value={value} onChange={e=>change(e.currentTarget.value)}/>
    <SecretButton label={(visible?'隐藏':'显示')+label} icon={visible?'hidden':'shown'} pressed={visible} disabled={disabled} click={()=>reveal(!visible)}/>
  </div>
}

export function SavedCredential({kind,disabled=false,edit,remove}:{kind:'speech'|'cloud';disabled?:boolean;edit?:()=>void;remove?:()=>void}){
  const label=kind==='speech'?'语音密钥':'坚果云应用密码'
  const [value,show]=useState('')
  const [busy,wait]=useState(false)
  const [message,notice]=useState('')
  const request=useRef(0)
  useEffect(()=>{
    if(message!=='已复制')return
    const timer=setTimeout(()=>notice(''),1600)
    return ()=>clearTimeout(timer)
  },[message])
  useEffect(()=>{if(disabled){request.current++;show('');wait(false);notice('')}},[disabled])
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
    let copying=false
    try{
      const text=value||(await api('saved-credential',kind)).value
      if(id!==request.current)return
      if(typeof text!=='string'||!text)throw Error()
      if(!copy){show(text);return}
      copying=true
      await navigator.clipboard.writeText(text)
      if(id===request.current)notice('已复制')
    }catch(error){
      if(id!==request.current)return
      if(copying)notice('无法写入剪贴板，请显示后手动复制')
      else if(error instanceof CoachError&&error.code==='SPEECH_EXPIRED')notice('插件更新尚未生效，请完全退出并重新打开 DSH')
      else notice(error instanceof CoachError?error.message:'读取失败，请检查本机 DSH 连接')
    }finally{if(id===request.current)wait(false)}
  }
  const locked=busy||disabled,copied=message==='已复制'
  return <><div className="coach-secret-field" role="group" aria-label={label} aria-busy={busy}>
    {value&&!disabled?<input aria-label={'已保存的'+label} title="30 秒后自动隐藏" readOnly autoComplete="off" spellCheck={false} value={value} onFocus={e=>e.currentTarget.select()}/>:
      <span aria-hidden="true">••••••••••••••••</span>}
    <SecretButton label={(value?'隐藏':'显示')+label} icon={value?'hidden':'shown'} pressed={!!value} disabled={locked} click={()=>void read(false)}/>
    <SecretButton label={copied?'已复制':'复制'+label} icon={copied?'check':'copy'} disabled={locked} click={()=>void read(true)}/>
    {edit&&<SecretButton label={'更换'+label} icon="edit" disabled={locked} click={edit}/>}
    {remove&&<SecretButton label={'移除'+label} icon="trash" danger disabled={locked} click={remove}/>}
  </div>
  {message&&!copied&&<small role="alert">{message}</small>}</>
}
