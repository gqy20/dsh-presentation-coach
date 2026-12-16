export const directions={top:'上图下文',auto:'按比例自动',left:'左图右文',right:'左文右图'}
export type Design={direction?:keyof typeof directions;share?:number;bullets?:boolean;align?:'left'|'center'}
export function designOf(value:Design):Design{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['direction','share','bullets','align'].includes(k)))throw Error('未知科研排版设置')
  const {direction,share,bullets,align}=value
  if(direction!==undefined&&(typeof direction!=='string'||!Object.hasOwn(directions,direction))||
    share!==undefined&&(!Number.isInteger(share)||share<40||share>75)||
    bullets!==undefined&&typeof bullets!=='boolean'||align!==undefined&&!['left','center'].includes(align))throw Error('科研排版参数无效，图片宽度须为 40–75 的整数')
  return {...value}
}
