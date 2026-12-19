// The transition/animation probe shared by the local Office check and the
// self-hosted Windows CI job. It needs no private example decks.
import assert from 'node:assert/strict'
import {transitions} from '../workspace-assets/studio.js'

// PpEntryEffect codes PowerPoint 365 reports for the ECMA-376 transitions we emit.
export const officeEffects={fade:3849,dissolve:1537,cut:257,'push-u':3855,'push-d':3852,'push-l':3853,'push-r':3854,
  'wipe-u':2818,'wipe-d':2820,'wipe-l':2817,'wipe-r':2819,'cover-l':1281,'cover-r':1283,'cover-u':1282,'cover-d':1284,
  'split-in':3586,'split-out':3585,'zoom-in':3074,'zoom-out':3073,circle:3845,diamond:3846,plus:3851,wedge:3856,wheel:3860,
  'blinds-h':769,'blinds-v':770,'checker-h':1025,'checker-v':1026,newsflash:3850,random:513}

export const expectPage=page=>({effect:page.effect??null,code:officeEffects[page.effect]??0,animations:page.effect==='appear'?1:0})

export function transitionProbe(){
  assert.deepEqual(Object.keys(officeEffects).sort(),Object.keys(transitions).sort(),'officeEffects 须与模型转场表同步')
  const pages=[...Object.keys(transitions),'appear'].map((effect,index)=>({
    id:'probe-'+index,layout:'points',title:effect,body:'第一点\n第二点\n**结论**',notes:'',source:'',seconds:60,effect}))
  return {deck:{name:'转场与动画探针',theme:'jade',footer:'page',pages},expectations:{transitions:pages.map(expectPage)}}
}
