import {isDeepStrictEqual as equal} from 'node:util'
import type {Selection} from './agent'
import type {Batch,Snapshot} from './batch'

// Only compare validated snapshots from the same live grant. The caller must
// still check session/token ownership and validate the batch against `after`.
function rows(t:Selection):Snapshot[]|undefined{
  if((t.scope??'page')==='page')return [{...t.page,pageId:t.pageId,visualRevision:t.visualRevision,
    number:t.index+1,source:t.source,section:t.section,clip:t.clip,course:t.course,canvas:t.canvas,hasPicture:t.hasPicture}]
  const list:Snapshot[]|undefined=t.snapshots
  if(!list?.length||t.scope==='all'&&list.length!==t.total||!list.some(r=>r.number===t.index+1&&r.pageId===t.pageId))return
  return list
}

// Notes and timing can be changed independently. Treat the entire visual
// composition as one field: replacing a canvas clears layer order and manual
// adjustments, and editing the body may invalidate per-element formatting.
export function canRebase(before:Selection,after:Selection,batch:Batch):boolean{
  if(before.project!==after.project||before.scope!==after.scope||before.total!==after.total||
    before.readOnly||after.readOnly||before.autoApply!==after.autoApply||before.candidate||after.candidate||
    before.name!==after.name||before.theme!==after.theme||before.footer!==after.footer||!equal(before.design,after.design))return false
  if(!batch||Object.keys(batch).some(k=>k!=='updates')||!Array.isArray(batch.updates)||!batch.updates.length)return false
  const from=rows(before),to=rows(after)
  if(!from||!to||from.length!==to.length||new Set(from.map(r=>r.pageId)).size!==from.length||
    new Set(from.map(r=>r.number)).size!==from.length||from.some((r,i)=>!r.pageId||r.pageId!==to[i].pageId||r.number!==to[i].number||r.section!==to[i].section))return false
  const seen=new Set<number>()
  for(const update of batch.updates){
    if(!update||seen.has(update.number)||update.images!==undefined||update.imageFrom!==undefined||update.clip!==undefined)return false
    // A referenced asset can be replaced by an edit on a different page.
    const c=update.canvas
    if(c&&('items' in c&&c.items.some(n=>n.kind==='image')||'recipe' in c&&('image' in c.recipe||'frames' in c.recipe)))return false
    seen.add(update.number)
    const i=from.findIndex(r=>r.number===update.number)
    if(i===-1)return false
    const {notes,seconds,...visual}=from[i],{notes:newNotes,seconds:newSeconds,...newVisual}=to[i]
    if(update.notes!==undefined&&notes!==newNotes||update.seconds!==undefined&&seconds!==newSeconds)return false
    const keys=Object.keys(update).filter(k=>k!=='number')
    if(!keys.length)return false
    if(keys.some(k=>k!=='notes'&&k!=='seconds')&&(!visual.visualRevision||!equal(visual,newVisual)))return false
  }
  return true
}
