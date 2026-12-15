import {useRef} from 'react'

export function TextDetail({label,title,text}:{label:string;title:string;text:string}){
  const dialog=useRef<HTMLDialogElement>(null)
  return <>
    <button type="button" className="coach-detail-link" aria-haspopup="dialog" onClick={()=>dialog.current?.showModal()}>{label}</button>
    <dialog ref={dialog} className="coach-text-detail" aria-label={title} onKeyDown={event=>event.stopPropagation()}>
      <header><strong>{title}</strong><button type="button" aria-label="关闭详情" onClick={()=>dialog.current?.close()}>×</button></header>
      <pre tabIndex={0}>{text.trim()}</pre>
    </dialog>
  </>
}
