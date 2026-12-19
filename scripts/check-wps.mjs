import {expire} from './artifacts.mjs'
import {renderPptx} from '../workspace-assets/studio.js'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {writeFile,mkdir,mkdtemp} from 'node:fs/promises'
const pages=[],sheets=[]
function add(effect,background,steps=[]){
  const animations=steps.flatMap(row=>row.map((name,i)=>({
    target:'rect-'+i,effect:name,trigger:['click','with','after'][i],duration:1
  })))
  pages.push({id:'probe-'+pages.length,title:'Motion',notes:'',body:'',layout:'points',effect,animations})
  const items=[{id:'rect-bg',kind:'rect',x:0,y:0,w:1280,h:720,color:background}]
  if(steps.length)for(const [i,color] of ['FF0000','00CC00','0000FF'].entries())
    items.push({id:'rect-'+i,kind:'rect',x:100+i*400,y:220,w:270,h:220,color})
  sheets.push({items,errors:[]})
}
add(undefined,'FFFFFF',[['fade','wipe','appear'],['blink','pulse','spin'],['fadeOut','wipeOut','disappear']])
add('push-l','444444',[['fly','zoom','fade'],['flyOut','zoomOut','fadeOut']])
add('fade','EEEEEE')
add('wipe-r','333333')
add('cut','FFFFFF')
await mkdir('.build-tmp',{recursive:true})
const dir=await mkdtemp(resolve('.build-tmp','wps-'))
await writeFile(resolve(dir,'play.pptx'),new Uint8Array(await renderPptx({name:'Motion',theme:'jade',pages},sheets)))
execFileSync('powershell.exe',['-NoProfile','-File','scripts/check-wps.ps1',dir],{stdio:'inherit',timeout:150000})
await expire('wps',dir)
