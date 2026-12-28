import {Icon} from './Tools'

const views={gallery:'缩略图',pages:'列表',consistency:'排版',search:'查找替换',help:'快捷键'} as const
type View=keyof typeof views
export type ViewProps={openView:(view:View)=>void}
export function DeckViews({active,openView,close,label}:ViewProps&{active:View;close:()=>void;label:string}){
  return <header className="deck-views">
    {(Object.keys(views) as View[]).map(view=><button type="button" key={view} title={views[view]} aria-label={views[view]}
      aria-pressed={view===active} onClick={()=>openView(view)}>
      {view==='search'?<Icon name="search"/>:view==='help'?'?':views[view]}</button>)}
    <button type="button" aria-label={'关闭'+label} title="关闭 (Esc)" onClick={close}><Icon name="close"/></button>
  </header>
}
