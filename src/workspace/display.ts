export function compactDate(value:number,now=new Date()){
  const date=new Date(value)
  if(!Number.isFinite(date.getTime()))return '—'
  const yesterday=new Date(now)
  yesterday.setDate(now.getDate()-1)
  const time=date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false})
  if(date.toDateString()===now.toDateString())return '今天 '+time
  if(date.toDateString()===yesterday.toDateString())return '昨天 '+time
  return (date.getFullYear()===now.getFullYear()?'':date.getFullYear()+'/')+(date.getMonth()+1)+'/'+date.getDate()+' '+time
}
