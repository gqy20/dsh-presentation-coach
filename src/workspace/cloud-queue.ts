type Clock={
  now:()=>number
  setTimeout:(callback:()=>void,ms:number)=>ReturnType<typeof setTimeout>
  clearTimeout:(handle:ReturnType<typeof setTimeout>)=>void
}
type Options={
  clock?:Clock
  manualMs?:number
  immediateMs?:number
  retryMs?:readonly number[]
  onError?:(error:unknown,project:string|undefined,retryAt:number|undefined)=>void
}
type Job={project?:string;due:number;attempt:number;retryAfter:number;cancelled?:boolean}

// The caller checks current permissions and sync settings at dispatch time.
// Only periodic work has an undefined project. A save never widens its scope.
export function createCloudQueue(run:(project?:string)=>Promise<void>,options:Options={}){
  const {clock={now:Date.now,setTimeout:(callback,ms)=>setTimeout(callback,ms),clearTimeout:handle=>clearTimeout(handle)},manualMs=10000,immediateMs=500,
    retryMs=[15000,60000,180000],onError}=options
  const pending=new Map<string|undefined,Job>()
  let timer:ReturnType<typeof setTimeout>|undefined,active:Job|undefined
  let disposed=false,serverRetryAt=0

  function schedule(){
    if(timer!==undefined){clock.clearTimeout(timer);timer=undefined}
    if(disposed||active)return
    let next:Job|undefined
    for(const job of pending.values())if(!next||job.due<next.due)next=job
    if(!next)return
    const job=next
    const delay=Math.max(job.due,serverRetryAt)-clock.now()
    timer=clock.setTimeout(()=>{
      timer=undefined
      if(disposed||active||pending.get(job.project)!==job)return
      if(clock.now()<Math.max(job.due,serverRetryAt)){schedule();return}
      pending.delete(job.project)
      active=job
      void execute(job)
    },Math.min(2147483647,Math.max(0,delay)))
  }

  async function execute(job:Job){
    const {project,attempt}=job
    try{await run(project)}catch(error){
      if(disposed||job.cancelled)return
      const hint=error as {retryAt?:number;retryable?:boolean}|null
      if(typeof hint?.retryAt==='number'&&Number.isFinite(hint.retryAt))serverRetryAt=Math.max(serverRetryAt,hint.retryAt)
      let retryAt:number|undefined
      if(hint?.retryable!==false&&attempt<retryMs.length){
        const floor=Math.max(clock.now()+retryMs[attempt],serverRetryAt)
        // A newer save made in flight must survive both success and failure.
        const next=pending.get(project)??job
        next.retryAfter=floor
        next.due=retryAt=Math.max(next.due,floor)
        next.attempt=attempt+1
        pending.set(project,next)
      }
      onError?.(error,project,retryAt)
    }finally{
      active=undefined
      schedule()
    }
  }

  function cancel(project?:string){
    if(project===undefined)pending.clear()
    else pending.delete(project)
    if(active&&(project===undefined||project===active.project))active.cancelled=true
    schedule()
  }
  return {
    saved(project:string,immediate:boolean){
      if(disposed||typeof project!=='string'||!project.trim())return
      const job=pending.get(project)??{project,due:0,attempt:0,retryAfter:0}
      job.due=Math.max(job.retryAfter,clock.now()+(immediate?immediateMs:manualMs))
      pending.set(project,job)
      schedule()
    },
    periodic(){
      if(disposed||pending.has(undefined)||(active&&!active.cancelled&&active.project===undefined))return
      pending.set(undefined,{due:clock.now(),attempt:0,retryAfter:0})
      schedule()
    },
    cancel,
    dispose(){disposed=true;cancel()}
  }
}
