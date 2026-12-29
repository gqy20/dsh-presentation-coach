import {registerPicker,type PickerScope} from './directory-picker'
import { Hint, type Session } from '../studio/Conversation'
import { createElement, useEffect, useLayoutEffect, useMemo } from 'react'
import {linkedProject} from '../studio/link-state'
import { createRoot, type Root } from 'react-dom/client'
import { App } from './client'
import { activityFeed, panelId, type PanelScope } from './session-activity'
import { useStudioLauncher } from '../studio/launch'

const panel = 'dsh-presentation-coach'
export const inject = ['slots','sidebarRightTabs','sidebarRight','sessions','conversation']
type Slots = {
  inject(name: string, activate: () => () => void): () => void
  register<P>(entry:Record<string,unknown>,view:React.ComponentType<P>):()=>void
}

function PanelIcon() {
  return createElement('svg', { width: 20, height: 20, viewBox: '0 0 24 24', 'aria-hidden': true,
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' },
    createElement('path', { d: 'M3 4h18M5 4v12h14V4M12 16v4m-4 1 4-2 4 2' }))
}

/** DSH owns navigation and the main panel. Keep the running report across panel switches. */
type Runtime={
  slots:Slots
  inject?(names:['uiWorkspace'],setup:(scope:PickerScope)=>void):unknown
  inject?(names:['sessionPanelActivities'],setup:(scope:PanelScope)=>void):unknown
  effect(setup:()=>()=>void):void
  sidebarRightTabs:{register(def:Record<string,unknown>):()=>void}
  sidebarRight:{openTabIn(sessionId:string,kind:string,options?:{paneId:string;openMode:'background-eager'}):void}
  sessions:{binding(sessionId:string):{session:{getSnapshot():{running:boolean};subscribe(fn:()=>void):()=>void}}|undefined}
}
const pluginId=panelId
// Older shells don't consume the module's stylesheet metadata. Only attach a
// legacy link when the active renderer has not applied the bundle stylesheet.
function watchStyles(node:HTMLElement) {
  let fallback:HTMLLinkElement|undefined
  const frame=requestAnimationFrame(()=>{
    if(node.isConnected && getComputedStyle(node).getPropertyValue('--coach-styles-loaded').trim()!=='1'){
      fallback=node.ownerDocument.createElement('link')
      fallback.rel='stylesheet'
      fallback.href='/dsh-presentation-coach/workspace/client.css'
      node.prepend(fallback)
    }
  })
  return ()=>{cancelAnimationFrame(frame);fallback?.remove()}
}
const mounted=new Set<Session>()
function DraftPanel(props:Session){
  const session=useMemo(()=>props,[props.sessionId])
  useLayoutEffect(()=>{mounted.add(session);return ()=>{mounted.delete(session)}},[session])
  const attach=useMemo(()=>((node:HTMLElement|null)=>node?watchStyles(node):undefined),[])
  return createElement('section',{ref:attach,'data-presentation-coach':'','data-native-studio':'',
    'aria-label':'PPT 制作',style:{display:'flex',flexDirection:'column',minWidth:0,minHeight:0,flex:1,
      height:'100%',width:'100%',overflow:'hidden',background:'white'}},

    createElement(App,{session}))
}
// keepMounted retains a visited body, but after a reload an inactive tab may
// have only its title. Reuse that exact pane without revealing or selecting it.
type TitleProps={sessionId:string;useTabInfo:()=>{panel:{id:string};tab:{title:string;signal:AbortSignal}};restore:(paneId:string)=>void}
function DraftTitle({sessionId,useTabInfo,restore}:TitleProps){
  const {panel,tab}=useTabInfo()
  useEffect(()=>{
    if(!tab.signal.aborted&&linkedProject(sessionId)&&![...mounted].some(item=>item.sessionId===sessionId))restore(panel.id)
  },[sessionId,tab.signal])
  return tab.title
}
function StudioAction({sessionId,open,running}:{sessionId:string;open:()=>void;running:()=>boolean}){
  useStudioLauncher(sessionId,open,running)
  return createElement('button',{type:'button',title:'PPT 制作','aria-label':'PPT 制作',onClick:open,
    style:{display:'grid',placeItems:'center',width:32,height:32,border:0,borderRadius:8,
      background:'transparent',color:'inherit',cursor:'pointer'}},createElement(PanelIcon))
}
export function apply(ctx:Runtime) {
  const add=<P,>(name:string,options:Record<string,unknown>,view:React.ComponentType<P>)=>{
    ctx.effect(()=>ctx.slots.inject(name,()=>ctx.slots.register({name,...options},view)))
  }
  ctx.inject?.(['uiWorkspace'],registerPicker)
  const title=()=> 'PPT 制作'
  const feed=activityFeed(id=>ctx.sidebarRight.openTabIn(id,panel))
  // The session panel may be absent or arrive after the main client has mounted.
  ctx.inject?.(['sessionPanelActivities'],scope=>{
    scope.effect(()=>scope.sessionPanelActivities.register(feed.registration))
  })
  add('conversation.session.panel.activity.icon',{key:pluginId},PanelIcon)
  ctx.effect(()=>ctx.sidebarRightTabs.register({id:pluginId,kind:panel,title,keepMounted:true,
    guide:[{id:'open',order:31,title,description:()=> '在对话里改稿，右栏对比并试讲',icon:PanelIcon}]}))
  add<Session>('sidebar.right.pane.tab',{key:pluginId,inject:(sessionId:string)=>({
    sessionId,open:()=>ctx.sidebarRight.openTabIn(sessionId,panel),
    publish:(key:string,status:'running'|'attention',text:string)=>feed.publish(sessionId,key,status,text),
    watch(listener:(running:boolean)=>void){
      const s=ctx.sessions.binding(sessionId)?.session
      if(!s)return
      const update=()=>listener(s.getSnapshot().running)
      update()
      return s.subscribe(update)
    }
  })},props=>createElement(DraftPanel,{...props,key:props.sessionId}))
  add<TitleProps>('sidebar.right.pane.tab.title',{key:pluginId,inject:(sessionId:string)=>({
    sessionId,restore:(paneId:string)=>ctx.sidebarRight.openTabIn(sessionId,panel,{paneId,openMode:'background-eager'})
  })},DraftTitle)
  add('conversation.input.left',{id:pluginId,inject:(sessionId:string)=>({sessionId})},Hint)
  add('conversation.session.header.actions',{id:pluginId,
    inject:(sessionId:string)=>({sessionId,open:()=>ctx.sidebarRight.openTabIn(sessionId,panel),
      running:()=>ctx.sessions.binding(sessionId)?.session.getSnapshot().running??true})},StudioAction)
  const root = document.createElement('section')
  root.dataset.presentationCoach = ''
  root.setAttribute('aria-label', 'PPT 演讲搭子')
  root.style.cssText = 'display:block;flex:1;min-width:0;min-height:0;height:100%;width:100%;overflow:hidden;background:white'
  let stopStyles:(()=>void)|undefined
  const body = document.createElement('div')
  root.append(body)
  let view: Root | undefined
  const attach = (node: HTMLElement | null) => {
    if (!node) return
    node.append(root)
    stopStyles?.()
    stopStyles=watchStyles(root)
    if (!view) {
      view = createRoot(body)
      view.render(createElement(App))
    }
  }
  const MainPanel = () => createElement('div', { ref: attach, style: { height:'100%', width:'100%', minHeight:0, minWidth:0, display:'flex' } })
  ctx.slots.inject('main', () => ctx.slots.register({name:'main',key:panel}, MainPanel))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name:'sidebar.panellist',id:panel,label:'PPT 演讲搭子',order:20,
  }, PanelIcon))
  ctx.effect(() => () => { stopStyles?.();view?.unmount(); root.remove() })
}
