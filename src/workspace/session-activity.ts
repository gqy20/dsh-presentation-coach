/** Optional DSH 0.3 session panel. Keep document text and notes out of the activity list. */
export const panelId = '@gqy20/dsh-presentation-coach'
export type WorkStatus = 'running' | 'attention'
type Work = { id: string; status: WorkStatus; text: string; action: { kind:'goto'; onClick:()=>void } }
type Observer = { getSnapshot(): readonly Work[]; subscribe(fn:()=>void):()=>void }
type Registration = {id:string;title():string;observe(sessionId:string):Observer}
export type PanelScope = {
  effect(setup:()=>()=>void):void
  sessionPanelActivities: {register(registration:Registration):()=>void}
}

export function activityFeed(open:(id:string)=>void) {
  const items=new Map<string,readonly Work[]>()
  const listeners=new Map<string,Set<()=>void>>()
  const empty:readonly Work[]=[]
  function notify(id:string) {
    for(const listener of listeners.get(id)??[]) listener()
  }
  const registration:Registration={
    id:panelId, title:()=> 'PPT 制作',
    observe(id){
      return {
        getSnapshot:()=>items.get(id)??empty,
        subscribe(fn){
          const set=listeners.get(id)??new Set()
          listeners.set(id,set)
          set.add(fn)
          return ()=>{
            set.delete(fn)
            if(!set.size) listeners.delete(id)
          }
        }
      }
    }
  }
  return {registration,
    publish(sessionId:string,key:string,status:WorkStatus,text:string){
      const item:Work={id:key,status,text,action:{kind:'goto',onClick:()=>open(sessionId)}}
      const prev=items.get(sessionId)??empty
      items.set(sessionId,[...prev.filter(o=>o.id!==key),item])
      notify(sessionId)
      return ()=>{
        const current=items.get(sessionId)
        if(!current?.includes(item))return
        const rest=current.filter(o=>o!==item)
        if(rest.length)items.set(sessionId,rest)
        else items.delete(sessionId)
        notify(sessionId)
      }
    }
  }
}
