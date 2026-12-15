import {useEffect,useState} from 'react'
import {mathPages,prepareMath} from './formula'
import type {Deck} from './model'
import {startMetric} from './performance'

type Result=ReturnType<typeof import('./math-engine').renderFormula>|{error:string}
let worker:Worker|undefined
let queue=Promise.resolve()
const active=new WeakMap<Deck,Promise<void>>()
function render(tex:string,display:boolean){
  const task=queue.then(()=>new Promise<Result>((resolve,reject)=>{
    worker??=new Worker('/dsh-presentation-coach/workspace/math.js',{type:'module'})
    function stop(){
      clearTimeout(timer);worker?.terminate();worker=undefined
      reject(Error('公式引擎加载失败或渲染超时'))
    }
    const timer=setTimeout(stop,8000)
    worker.onerror=stop
    worker.onmessage=event=>{clearTimeout(timer);resolve(event.data)}
    worker.postMessage({tex,display})
  }))
  queue=task.then(()=>{},()=>{})
  return task
}
export function prepareFormulas(deck:Deck){
  const current=active.get(deck)
  if(current)return current
  if(!mathPages(deck).some(page=>page.pending))return Promise.resolve()
  const finish=startMetric('formula',undefined,deck)
  const task=prepareMath(deck,render).then(stats=>finish(!stats.failed,{...stats,worker:true})).finally(()=>active.delete(deck))
  active.set(deck,task)
  return task
}
export function useFormulas(deck:Deck){
  const [ready,setReady]=useState<Deck>()
  const pending=mathPages(deck).some(page=>page.pending)
  useEffect(()=>{
    if(!pending)return
    let live=true
    void prepareFormulas(deck).then(()=>{if(live)setReady(deck)})
    return ()=>{live=false}
  },[deck,pending])
  return ready===deck
}
