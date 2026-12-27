import type {CanvasItem} from './canvas'
import type {RectElement} from './geometry'
import type {PathPoint} from './diagram'

type Point=[number,number]
export type Route={points:Point[];width:number;dash?:boolean;curve?:'round'|'cubic';head?:'end'|'both'|'start'}
export function validateRoute(value:unknown):asserts value is Route{
  const r=value as Route
  if(!r||typeof r!=='object'||Object.keys(r).some(k=>!['points','width','dash','curve','head'].includes(k))||
    !Array.isArray(r.points)||r.points.length<2||r.points.length>256||r.points.some(p=>!Array.isArray(p)||p.length!==2||
      !Number.isFinite(p[0])||!Number.isFinite(p[1])||p[0]<0||p[0]>1280||p[1]<0||p[1]>720)||
    !Number.isFinite(r.width)||r.width<.25||r.width>48||r.dash!==undefined&&typeof r.dash!=='boolean'||
    r.curve!==undefined&&r.curve!=='round'&&r.curve!=='cubic'||r.curve==='cubic'&&(r.points.length-1)%3!==0||
    r.head!==undefined&&r.head!=='start'&&r.head!=='end'&&r.head!=='both'||
    r.points.every(([x,y])=>x===r.points[0][0]&&y===r.points[0][1]))throw Error('连线路径、线宽或箭头无效')
}
function bounds(points:Point[]){
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
  const x=Math.min(...xs),y=Math.min(...ys),w=Math.max(...xs)-x,h=Math.max(...ys)-y
  return {x:w<1?Math.min(1279,Math.max(0,x+(w-1)/2)):x,y:h<1?Math.min(719,Math.max(0,y+(h-1)/2)):y,w:Math.max(1,w),h:Math.max(1,h)}
}
export function routeRect(id:string,points:Point[],color:string,options:Partial<Omit<Route,'points'>>={}):Extract<CanvasItem,{kind:'rect'}>&{route:Route}{
  const route={width:3,...options,points}
  validateRoute(route)
  return {kind:'rect',id,...bounds(points),color,route}
}

// Map absolute input to the current box so manual moves and resizes survive export.
export function routePath(node:RectElement):PathPoint[]{
  if(!node.route)return []
  const {points,curve}=node.route,b=bounds(points)
  const p=points.map(([x,y])=>({x:node.x+(x-b.x)*node.w/b.w,y:node.y+(y-b.y)*node.h/b.h}))
  const out:PathPoint[]=[p[0]]
  if(curve==='cubic'){
    for(let i=3;i<p.length;i+=3)out.push({...p[i],controls:[p[i-2].x,p[i-2].y,p[i-1].x,p[i-1].y]})
    return out
  }
  if(!curve)return p
  for(let i=1;i<p.length-1;i++){
    const a=p[i-1],c=p[i],d=p[i+1]
    const l=Math.hypot(a.x-c.x,a.y-c.y),r=Math.hypot(d.x-c.x,d.y-c.y)
    const radius=Math.min(14,l/2,r/2)
    if(!radius){out.push(c);continue}
    const start={x:c.x+(a.x-c.x)*radius/l,y:c.y+(a.y-c.y)*radius/l}
    const end={x:c.x+(d.x-c.x)*radius/r,y:c.y+(d.y-c.y)*radius/r}
    const handle=(v:number,t:number)=>v+(t-v)*.55228475
    out.push(start,{...end,controls:[handle(start.x,c.x),handle(start.y,c.y),handle(end.x,c.x),handle(end.y,c.y)]})
  }
  out.push(p[p.length-1]);return out
}

// Same medium triangle and dash dimensions as DrawingML's triangle and dash presets.
export function routePaint(node:RectElement){
  const {width,head,dash}=node.route!,path=routePath(node)
  const tips:string[]=[]
  function tip(atStart:boolean){
    const order=atStart?path:[...path].reverse(),a=order[0]
    for(let i=1;i<order.length;i++){
      const b=order[i],c=(atStart?b:order[i-1]).controls
      const controls=c?[{x:c[0],y:c[1]},{x:c[2],y:c[3]}]:[]
      if(!atStart)controls.reverse()
      for(const p of [...controls,b]){
        const dx=p.x-a.x,dy=p.y-a.y,len=Math.hypot(dx,dy)
        if(!len)continue
        const scale=Math.min(3*width,len/(head==='both'?2:1))/len
        const u=dx*scale,v=dy*scale,x=a.x+u,y=a.y+v
        tips.push(`M${a.x} ${a.y} L${x-v/2} ${y+u/2} L${x+v/2} ${y-u/2} Z`)
        return
      }
    }
  }
  if(head==='start'||head==='both')tip(true)
  if(head==='end'||head==='both')tip(false)
  return {path,tips:tips.join(' '),dash:dash?[width*4,width*3]:undefined,width}
}
