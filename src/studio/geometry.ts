export type Element =
  | {kind:'text';x:number;y:number;w:number;h:number;value:string;size:number;color:string;bold:boolean;align?:'center'|'right';font?:string;tracking?:number;runs?:Run[]}
  | {kind:'rect';x:number;y:number;w:number;h:number;color:string}
  | {kind:'image';x:number;y:number;w:number;h:number;data:string;crop?:{x:number;y:number;size:number;sizeY:number}}
  | {kind:'chart';x:number;y:number;w:number;h:number;name:string;values:number[];labels:string[];color:string}
  | {kind:'table';x:number;y:number;w:number;h:number;widths:number[];heights:number[];cells:Cell[][];line:string}
export type Cell={lines:string[];size:number;bold:boolean;color:string;align?:'center'}
export type Run={text:string;bold:boolean;font?:string;color?:string;size?:number;tracking?:number}
export type Drawable=Exclude<Element,{kind:'table'|'chart'}>
export function drawables(items:Element[]):Drawable[]{
  const result:Drawable[]=[]
  for(const node of items){
    if(node.kind==='chart'){
      const {x,y,w,h,labels,values,color}=node
      const pitch=(h-48)/labels.length,max=Math.max(...values)||1
      const text=(value:string,left:number,top:number,width:number)=>{
        const size=Math.min(24,width/Math.max(units(value),1))
        result.push({kind:'text',x:left,y:top,w:width,h:34,value,size,color:typography.ink,bold:false})
      }
      text(node.name,x,y,w)
      labels.forEach((label,i)=>{
        const top=y+48+pitch*(i+.5),length=(w-380)*values[i]/max
        text(label,x,top-16,245)
        result.push({kind:'rect',x:x+265,y:top-14,w:length,h:28,color})
        text(String(values[i]),x+280+length,top-16,98)
      })
      continue
    }
    if(node.kind!=='table'){result.push(node);continue}
    let top=node.y
    for(const [index,row] of node.cells.entries()){
      const height=node.heights[index]
      if(index>0)result.push({kind:'rect',x:node.x,y:top-.75,w:node.w,h:1.5,color:node.line})
      let left=node.x
      for(const [column,cell] of row.entries()){
        const pitch=cell.size*1.4
        const start=top+(height-cell.lines.length*pitch)/2
        for(const [line,value] of cell.lines.entries()){
          result.push({kind:'text',x:left+10,y:start+line*pitch,w:node.widths[column]-20,h:pitch,
            size:cell.size,value,color:cell.color,bold:cell.bold,align:cell.align})
        }
        left+=node.widths[column]
      }
      top+=height
    }
  }
  return result
}
export const palettes={
  academic:['204A77','DDE6EF','17273B','6D87A0'],
  jade:['006A70','E1EBEA','173D41','479FA1'],
  indigo:['354D95','E9EDFA','182752','6379B5']
}
export const typography={
  font:'Microsoft YaHei', code:'Consolas', title:41, heading:31, body:27, conclusion:29,
  table:26, small:22, cover:102, divider:56, discussion:43, page:18,
  serif:'Noto Serif SC', sans:'思源黑体 CN', latin:'Georgia', lesson:'A54E23', bodyInk:'263C40',
  editor:{background:'172731',bar:'243944',highlight:'21444C',ink:'EDF4F7',accent:'76E2CE',muted:'9DB3C1'},
  margin:84, top:130, bottom:640, ink:'192E33', muted:'50666A'
}
export function fontFamily(face=typography.font){
  const fallback=face===typography.serif?'"Source Han Serif SC","华文中宋",serif':
    '"思源黑体","Source Han Sans CN","Microsoft YaHei",sans-serif'
  return '"'+face+'",'+fallback
}
export function units(s:string) {
  return Array.from(s).reduce((sum,c)=>sum+(/[^\x00-\x7f]/u.test(c)?1.04:/[MW@%]/.test(c)?.94:/[il.,' ]/.test(c)?.36:.64),0)
}
export function wrap(s:string, width:number, size:number) {
  const result:string[]=[]
  let buffer=''
  for(const token of s.match(/\d+(?:\.\d+)?\s?(?:次|个|组|例|页|种|人|年|月|天|秒|%|％)|[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*|./gu)??[]){
    if(buffer && units(buffer+token)*size>width && !/^[，。；：、？！）》]/.test(token)){
      result.push(buffer.trim())
      buffer=''
    }
    buffer+=token
  }
  if(buffer.trim()) result.push(buffer.trim())
  return result
}
