import {useEffect,useRef,useState,type RefObject} from 'react'
import {speechAt,type Line} from './storage'

type PlaybackOptions={
  player:RefObject<HTMLAudioElement|null>
  started:RefObject<number>
  liveRecording:RefObject<(()=>Promise<Blob>)|undefined>
  audioUrl:string
  pdf:unknown
  lines:Line[]
  busy:boolean
  pane:boolean
  flip:(page:number,fromReplay:boolean)=>void
  warn:(error:unknown)=>void
}
export function usePlayback({player,started,liveRecording,audioUrl,pdf,lines,busy,pane,flip,warn}:PlaybackOptions){
  const previewUrl = useRef<string | undefined>(undefined)
  const [playing, setPlaying] = useState(false)
  const [playback,setPlayback]=useState<Line>()
  const following=useRef(false)
  useEffect(()=>{following.current=false;setPlayback(undefined)},[pdf])
  useEffect(() => () => {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    previewUrl.current = undefined
  }, [audioUrl])
  function syncReplay(ms:number){
    if(!following.current||busy||started.current||pane||!playing)return
    const active=speechAt(lines,ms)
    setPlayback(active)
    if(active)flip(active.page,true)
  }
  async function replay(line: Line) {
    const audio = player.current
    if (!audio) return
    if (!audioUrl && liveRecording.current) {
      let url:string
      try { url = URL.createObjectURL(await liveRecording.current()) } catch(e){warn(e);return}
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
      previewUrl.current = url
      audio.src = url
    }
    following.current=!busy&&!started.current
    if(following.current){setPlayback(line);flip(line.page,true)}
    audio.currentTime = line.begin / 1000
    void audio.play().catch(err => {
      if (err.name !== 'AbortError'){following.current=false;setPlayback(undefined);warn(err)}
    })
  }
  return {playing,setPlaying,playback,setPlayback,following,syncReplay,replay}
}
