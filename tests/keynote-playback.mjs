// Opt-in Mac playback probe. ffmpeg creates a moving test pattern and a quiet
// calibration tone. The test never records the screen or the microphone.
import {execFileSync} from 'node:child_process'
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
import {renderPptx,createPlanner} from '../workspace-assets/studio.js'
import JSZip from 'jszip'

assert.equal(process.platform,'darwin')
await mkdir('.build-tmp',{recursive:true})
const dir=await mkdtemp(resolve('.build-tmp','Keynote-'))
console.log(dir)
const stem='Playback-'+crypto.randomUUID(),src=join(dir,stem+'.pptx'),dst=join(dir,'playback.m4v')
const run=(bin,args)=>execFileSync(bin,args,{timeout:150000,maxBuffer:8*1024*1024})
const deck={name:'Keynote 验证',theme:'jade',assets:{},pages:[]}
const page=(id,title,body)=>({id,title,body,source:'',notes:'',layout:'points',seconds:10})
deck.pages.push(page('intro','01   动画与翻页','点击显示这行文字'))
for(const video of [true,false]){
  const clip=video?'pattern.mp4':'tone.mp3',path=join(dir,clip)
  run('ffmpeg',['-v','error','-f','lavfi','-i',video?'testsrc2=size=640x360:rate=24':'sine=frequency=997:sample_rate=44100','-t','4',...(video?['-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart']:['-af','volume=0.1','-c:a','libmp3lame']),path])
  deck.assets[clip]={data:`data:${video?'video/mp4':'audio/mpeg'};base64,${(await readFile(path)).toString('base64')}`}
  deck.pages.push({...page(video?'video':'audio',video?'02   动态测试图':'03   音频测试',''),clip})
}
deck.pages.push(page('end','04   完成','最后一页'))
const sheets=createPlanner()(deck).sheets
const target=sheets[0].items.find(n=>n.kind==='text'&&n.value.includes('点击显示'))?.id
assert.ok(target)
deck.pages[0].animations=[{target,effect:'fade',trigger:'click',duration:1,delay:0}]
const bytes=await renderPptx(deck,sheets)
const zip=await JSZip.loadAsync(bytes)
assert.match(await zip.file('ppt/slides/slide1.xml').async('string'),/clickEffect/)
await writeFile(src,new Uint8Array(bytes))
console.log(stem)
if(process.argv.includes('--movie')){
  const script=`on run argv
    set src to (POSIX file (item 1 of argv)) as alias
    set dst to POSIX file (item 2 of argv)
    set stem to item 3 of argv
    set copyID to missing value
    tell application id "com.apple.Keynote"
      with timeout of 120 seconds
        try
          set priorIDs to id of every document
          open src
          set docs to (every document whose name starts with stem)
          if (count of docs) is not 1 then error number -1728
          set candidateID to id of item 1 of docs
          if priorIDs contains candidateID then error number -1728
          set copyID to candidateID
          export document id copyID to dst as QuickTime movie with properties {movie format:format360p, movie codec:h264}
          close document id copyID saving no
        on error msg number n
          if copyID is not missing value then
            try
              close document id copyID saving no
            end try
          end if
          error msg number n
        end try
      end timeout
    end tell
  end run`
  run('/usr/bin/osascript',['-e',script,src,dst,stem])
  const {streams}=JSON.parse(run('ffprobe',['-v','error','-show_entries','stream=codec_name,duration,width,height','-of','json',dst]).toString())
  assert.ok(streams.some(s=>s.codec_name==='h264'&&s.width===640&&s.height===360))
  assert.ok(streams.some(s=>s.codec_name==='aac'))
  const decode=args=>run('ffmpeg',['-v','error','-i',dst,...args,'pipe:1'])
  // Sample the fixed fixture at 4 fps. Full slide cuts change far more
  // pixels than the title fade or the motion inside the test pattern.
  const video=decode(['-an','-vf','fps=4,scale=160:90','-pix_fmt','gray','-f','rawvideo'])
  const frame=160*90,cuts=[]
  let fade=0,motion=0
  for(let start=frame;start<video.length;start+=frame){
    let changed=0
    for(let i=start;i<start+frame;i++)if(Math.abs(video[i]-video[i-frame])>10)changed++
    if(changed>4000)cuts.push(start/frame/4)
    else if(!cuts.length&&changed>25)fade++
    else if(cuts.length===1&&changed>200)motion++
  }
  assert.equal(cuts.length,3,`Expected four slides, cuts at ${cuts}`)
  assert.ok(fade>=2&&motion>=10,`Missing fade or motion: ${fade}, ${motion}`)
  // Count positive zero crossings in 100 ms windows on the audio slide.
  const pcm=decode(['-vn','-ar','16000','-ac','1','-f','s16le'])
  let tone=0
  for(let start=Math.round(cuts[1]*32000);start+3200<=Math.min(pcm.length,cuts[2]*32000);start+=3200){
    let crossings=0,peak=0,prev=0
    for(let i=start;i<start+3200;i+=2){
      const sample=pcm.readInt16LE(i)
      if(prev<=0&&sample>0)crossings++
      peak=Math.max(peak,Math.abs(sample));prev=sample
    }
    if(peak>50&&Math.abs(crossings-99.7)<2)tone++
  }
  assert.ok(tone>=30,`Expected at least 3s of 997 Hz tone, got ${tone/10}s`)
  console.log({cuts,fade,motion,toneSeconds:tone/10})
}
