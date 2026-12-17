// Ignore only transparent or near-white outer pixels. Retain a safety margin
// and round zoom down so that the visible interval contains the sampled ink.
export function marginFrame(pixels:Uint8ClampedArray,width:number,height:number){
  let left=width,right=0,top=height,bottom=0
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4
    if(!pixels[i+3]||Math.min(pixels[i],pixels[i+1],pixels[i+2])>=250)continue
    left=Math.min(left,x);right=Math.max(right,x+1)
    top=Math.min(top,y);bottom=Math.max(bottom,y+1)
  }
  if(left>=right)return
  function axis(start:number,end:number,n:number){
    const low=Math.max(0,start/n-.035),high=Math.min(1,end/n+.035)
    const zoom=Math.min(500,Math.floor(100/(high-low+.01)))
    if(zoom<=103)return {zoom:100,offset:50}
    const gap=1-100/zoom
    const offset=Math.max(0,Math.min(100,Math.round(50*(low+high-1+gap)/gap)))
    return {zoom,offset}
  }
  const x=axis(left,right,width),y=axis(top,bottom,height)
  if(x.zoom===100&&y.zoom===100)return
  return {zoom:x.zoom,zoomY:y.zoom,x:x.offset,y:y.offset}
}
export function trimFigure(img:HTMLImageElement){
  const canvas=document.createElement('canvas')
  const scale=Math.min(1,2048/Math.max(img.naturalWidth,img.naturalHeight))
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale))
  canvas.height=Math.max(1,Math.round(img.naturalHeight*scale))
  const ctx=canvas.getContext('2d')
  if(!ctx||!img.naturalWidth)return
  ctx.drawImage(img,0,0,canvas.width,canvas.height)
  return marginFrame(ctx.getImageData(0,0,canvas.width,canvas.height).data,canvas.width,canvas.height)
}
