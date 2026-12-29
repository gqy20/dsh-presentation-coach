import {useLayoutEffect,useRef,useState} from 'react'

type Props={choices:{label:string;png:string}[];number:number;onPick:(index:number)=>void;onClose:()=>void}
const letter=(i:number)=>'ABC'[i]
const image=(png:string)=>'data:image/png;base64,'+png

export function DesignChoices({choices,number,onPick,onClose}:Props){
  const dialog=useRef<HTMLDialogElement>(null)
  const [index,select]=useState(0)
  const [large,zoom]=useState(false)
  const title=`第 ${number} 页 · 方案对比`
  useLayoutEffect(()=>{
    const node=dialog.current!
    node.showModal()
    node.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus()
    return ()=>node.close()
  },[])
  return <dialog ref={dialog} aria-label={title} className="draft-batch design-choices" data-large={large}
    onCancel={event=>{event.preventDefault();onClose()}} onKeyDown={event=>event.stopPropagation()}>
    <header><strong>{title}</strong>
      <button type="button" className="choice-zoom" onClick={()=>zoom(!large)}>{large?'并排对比':'放大查看'}</button>
      <button type="button" onClick={onClose}>关闭</button>
    </header>
    <div className="choice-strip" role="group" aria-label="切换方案" onKeyDown={event=>{
      if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return
      event.preventDefault()
      const buttons=Array.from(event.currentTarget.querySelectorAll('button'))
      const next=(buttons.indexOf(event.target as HTMLButtonElement)+(event.key==='ArrowRight'?1:-1)+choices.length)%choices.length
      select(next);buttons[next].focus()
    }}>
      {choices.map(({label,png},i)=><button key={i} type="button" aria-label={'查看方案 '+letter(i)} title={label}
        aria-pressed={index===i} onClick={()=>select(i)}>
        <img alt="" src={image(png)}/>
        <span><b>{letter(i)}</b><span>{label}</span></span>
      </button>)}
    </div>
    <div className="choice-detail" aria-live="polite">
      <img alt={'方案 '+letter(index)+' · '+choices[index].label} src={image(choices[index].png)}/>
      <span>{choices[index].label}</span>
    </div>
    <div className="batch-row"><small>确认预览后才会保存</small>
      <button type="button" className="choice-preview" onClick={()=>onPick(index)}>预览方案 {letter(index)}</button>
    </div>
  </dialog>
}
