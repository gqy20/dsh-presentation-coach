import {useEffect,useRef,useState} from 'react'

export type ReadingFrame={data:string;seconds:number;ratio:number}
type Props={src:string;value:ReadingFrame[];onChange:(frames:ReadingFrame[])=>void;disabled?:boolean}

export function frameTime(seconds:number){
  const ticks=Math.round(seconds*100),pad=(n:number)=>String(n).padStart(2,'0')
  return `${pad(Math.floor(ticks/6000))}:${pad(Math.floor(ticks/100)%60)}.${pad(ticks%100)}`
}

function capture(video:HTMLVideoElement):ReadingFrame{
  if(video.seeking||video.readyState<2||!video.videoWidth||!video.videoHeight)throw Error('画面尚未就绪，请稍后重试。')
  const canvas=document.createElement('canvas'),scale=Math.min(1,1600/Math.max(video.videoWidth,video.videoHeight))
  canvas.width=Math.max(1,Math.round(video.videoWidth*scale))
  canvas.height=Math.max(1,Math.round(video.videoHeight*scale))
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error('无法读取画面，请重新打开阅读版。')
  ctx.drawImage(video,0,0,canvas.width,canvas.height)
  return {data:canvas.toDataURL('image/jpeg',.92),seconds:video.currentTime,ratio:canvas.width/canvas.height}
}

function waitFor(video:HTMLVideoElement,event:'loadeddata'|'seeked',signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    function finish(){
      clearTimeout(timer)
      video.removeEventListener(event,ready);video.removeEventListener('error',fail);signal.removeEventListener('abort',fail)
    }
    function ready(){finish();resolve()}
    function fail(){finish();reject(Error('取帧失败，请检查视频或暂停后手动选取。'))}
    const timer=setTimeout(fail,10000)
    video.addEventListener(event,ready);video.addEventListener('error',fail);signal.addEventListener('abort',fail)
  })
}

// Keep sampling separate from the user's playhead. Pick a clear, distinct frame
// from each third of the clip without assuming what its contents mean.
async function sample(src:string,signal:AbortSignal){
  const video=document.createElement('video'),canvas=document.createElement('canvas')
  canvas.width=96;canvas.height=54
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!
  const picks:{frame:ReadingFrame;pixels:Uint8ClampedArray}[]=[]
  try{
    video.muted=true;video.playsInline=true;video.preload='auto';video.src=src
    await waitFor(video,'loadeddata',signal)
    if(!Number.isFinite(video.duration)||video.duration<=0)throw Error('无法读取时长，请暂停后手动选取。')
    for(let part=0;part<3;part++){
      let best:typeof picks[number]|undefined,score=0
      for(const offset of [.2,.5,.8]){
        if(signal.aborted)return []
        video.currentTime=video.duration*(part+offset)/3
        await waitFor(video,'seeked',signal)
        ctx.drawImage(video,0,0,96,54)
        const pixels=ctx.getImageData(0,0,96,54).data
        let edges=0,light=0
        for(let i=0;i<pixels.length;i+=4){
          light+=pixels[i]+pixels[i+1]+pixels[i+2]
          if(i%384)edges+=Math.abs(pixels[i+1]-pixels[i-3])
          if(i>=384)edges+=Math.abs(pixels[i+1]-pixels[i-383])
        }
        if(light<96*54*3*8||edges<=Math.max(score,96*54*2))continue
        if(picks.some(p=>{
          let delta=0
          for(let i=0;i<pixels.length;i++)delta+=Math.abs(p.pixels[i]-pixels[i])
          return delta<96*54*3*5
        }))continue
        best={frame:capture(video),pixels};score=edges
      }
      if(best)picks.push(best)
    }
    return picks.map(p=>p.frame)
  }finally{video.removeAttribute('src');video.load()}
}

export function ReadingFrames({src,value,onChange,disabled}:Props){
  const player=useRef<HTMLVideoElement>(null),job=useRef<AbortController|null>(null)
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('')
  const [choices,setChoices]=useState<ReadingFrame[]>([])
  const local=/^data:video\/[\w.+-]+;base64,/i.test(src)
  useEffect(()=>{
    setChoices([]);setBusy(false);setMessage('');setReady((player.current?.readyState??0)>=2)
    return ()=>{job.current?.abort();job.current=null}
  },[src])
  async function suggest(){
    if(job.current)return
    const controller=new AbortController()
    job.current=controller;setBusy(true);setMessage('')
    try{
      const frames=await sample(src,controller.signal)
      if(controller.signal.aborted)return
      setChoices(frames)
      if(!frames.length)setMessage('未找到清晰且有差异的画面，可暂停后手动选取。')
    }catch{if(!controller.signal.aborted)setMessage('未能提取候选画面，可暂停后手动选取。')}
    finally{if(job.current===controller){job.current=null;setBusy(false)}}
  }
  function add(frame:ReadingFrame){
    if(value.some(v=>frameTime(v.seconds)===frameTime(frame.seconds))){setMessage('已选取这个时刻。');return}
    setMessage('');onChange([...value,frame].sort((a,b)=>a.seconds-b.seconds))
  }
  const full=value.length>=3
  const remaining=choices.filter(c=>!value.some(v=>frameTime(v.seconds)===frameTime(c.seconds)))
  function strip(frames:ReadingFrame[],selected:boolean){
    return <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:6}}>
      {frames.map(frame=>{
        const time=frameTime(frame.seconds)
        return <button key={time} type="button" aria-label={(selected?'移除':'选取')+time} disabled={disabled||!selected&&full}
          style={{display:'block',padding:3,minWidth:0,width:'100%',height:'auto',fontVariantNumeric:'tabular-nums'}} onClick={()=>{
            if(selected){setMessage('');onChange(value.filter(v=>v!==frame))}else add(frame)
          }}>
          <img src={frame.data} alt="" style={{display:'block',width:'100%',aspectRatio:'16/9',objectFit:'contain',marginBottom:3}}/>{time}
        </button>
      })}
    </div>
  }
  return <section aria-label="录像关键帧" style={{display:'grid',gap:8,minWidth:0,gridTemplateColumns:'minmax(0,1fr)'}}>
    {local&&<video ref={player} aria-label="选择录像时刻" controls playsInline muted preload="auto" src={src}
      style={{display:'block',width:'100%',maxHeight:240}} onKeyDown={e=>e.stopPropagation()}
      onLoadedData={()=>setReady(true)} onSeeking={()=>setReady(false)} onSeeked={()=>setReady(true)}
      onError={()=>{setReady(false);setMessage('此视频无法解码，请检查本机播放支持。')}}/>}
    {local&&<div className="batch-row">
      <button type="button" disabled={disabled||full||!ready} onClick={()=>{
        const video=player.current!
        video.pause()
        try{add(capture(video))}catch{setMessage('画面尚未就绪，请稍后重试。')}
      }}>选取当前画面</button>
      <button type="button" disabled={disabled||!ready||full||busy} onClick={suggest}>{busy?'正在取帧…':'提取候选'}</button>
    </div>}
    {(!local||message)&&<small role="status">{local?message:'缺少本地录像，请检查视频素材。'}</small>}
    {!!remaining.length&&!full&&<><small>候选画面 · 点击选取</small>{strip(remaining,false)}</>}
    {!!value.length&&<><small>已选 {value.length} / 3 · 点击移除</small>{strip(value,true)}</>}
  </section>
}
