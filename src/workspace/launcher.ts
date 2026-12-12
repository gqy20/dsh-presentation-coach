import { createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { App } from './client'

const panel = 'dsh-presentation-coach'
export const inject = ['slots']
type Slots = {
  inject(name: string, activate: () => () => void): () => void
  register(entry: { name: string; key?: string; id?: string; label?: string; order?: number }, view: () => React.ReactNode): () => void
}

function PanelIcon() {
  return createElement('svg', { width: 20, height: 20, viewBox: '0 0 24 24', 'aria-hidden': true,
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' },
    createElement('path', { d: 'M3 4h18M5 4v12h14V4M12 16v4m-4 1 4-2 4 2' }))
}

/** DSH owns navigation and the main panel. Keep the running report across panel switches. */
export function apply(ctx: { slots: Slots; effect(setup: () => () => void): void }) {
  const root = document.createElement('section')
  root.dataset.presentationCoach = ''
  root.setAttribute('aria-label', 'PPT 演讲搭子')
  root.style.cssText = 'display:block;flex:1;min-width:0;min-height:0;height:100%;width:100%;overflow:auto;background:white'
  const css = document.createElement('link')
  css.rel = 'stylesheet'
  css.href = '/dsh-presentation-coach/workspace/client.css'
  const body = document.createElement('div')
  root.append(css, body)
  let view: Root | undefined
  const attach = (node: HTMLElement | null) => {
    if (!node) return
    node.append(root)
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
  ctx.effect(() => () => { view?.unmount(); root.remove() })
}
