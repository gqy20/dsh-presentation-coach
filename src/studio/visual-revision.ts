import {uid,type Deck,type Picture} from './model'
import {referenced} from './project-files'

// These values never leave the editor. Only an opaque revision is attached to
// the authorization snapshot. Changing notes, timing or another page's media
// should not falsely invalidate a visual edit.
type Visual={revision:string;fields:string;pictures:(Picture|undefined)[]}
export function visualRevisions(deck:Deck,previous?:Map<string,Visual>){
  const result=new Map<string,Visual>()
  for(const page of deck.pages){
    const refs=[...referenced({...deck,pages:[page]})].sort()
    const {chapter,group,adjustments,layerOrder,imageRef,vectors}=page
    const fields=JSON.stringify([deck.defaultFont,deck.defaultGap,deck.design?.visual?.paint,page.paint,chapter,group,adjustments,layerOrder,imageRef,vectors,refs])
    const pictures=[page.picture,...refs.map(ref=>deck.assets?.[ref])]
    const old=previous?.get(page.id)
    const same=old&&old.fields===fields&&pictures.every((p,i)=>p?.data===old.pictures[i]?.data&&p?.ratio===old.pictures[i]?.ratio)
    result.set(page.id,{revision:same?old.revision:uid(),fields,pictures})
  }
  return result
}
