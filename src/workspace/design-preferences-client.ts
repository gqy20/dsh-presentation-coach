import {useMemo,useSyncExternalStore} from 'react'
import {normalizeDesignPreferences,type DesignPreferences} from './design-preferences'

const key='coach.presentation.design-preferences.v1'
const changed='coach-design-preferences'
function subscribe(notify:()=>void){
  const external=(e:StorageEvent)=>{if(e.key===key||e.key===null)notify()}
  window.addEventListener(changed,notify)
  window.addEventListener('storage',external)
  return ()=>{
    window.removeEventListener(changed,notify)
    window.removeEventListener('storage',external)
  }
}
function snapshot(){
  try{return localStorage.getItem(key)}catch{return null}
}
export function useDesignPreferences(){
  const raw=useSyncExternalStore(subscribe,snapshot,()=>null)
  return useMemo(()=>{
    try{return raw?normalizeDesignPreferences(JSON.parse(raw)):undefined}catch{return undefined}
  },[raw])
}
export function saveDesignPreferences(value:DesignPreferences){
  const prefs=normalizeDesignPreferences(value)
  if(prefs)localStorage.setItem(key,JSON.stringify(prefs))
  else if(Object.keys(value).every(k=>k==='notes'&&!value.notes?.trim()))localStorage.removeItem(key)
  else throw Error('请检查个人设计偏好')
  window.dispatchEvent(new Event(changed))
  return prefs
}
