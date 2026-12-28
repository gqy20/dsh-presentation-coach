import {useLayoutEffect,useMemo,useRef,useState,type KeyboardEvent,type PointerEvent} from 'react'
import {createPortal} from 'react-dom'
import {describe,type Box,type Reference,type ElementPatch} from './elements'
import {alignElements,alignLabels,type Alignment,capture,clamp,pick,snap,union} from './selection'
import {sourceOf,vector,vectorPrefix} from './vectors'
import type {Element} from './geometry'
import type {CanvasItem} from './canvas'
import {layerLabels,LayerIcon,type LayerChange} from './CanvasFields'
import {elementFields,alignmentNames,supports,validCanvasFont} from './element-contract'
import {Icon} from './Tools'
import {directional,phase,compatibleEffect,animationEffects,type Animation,type AnimationEffect} from './animations'

type Props={format?:(line:string,start:number,end:number,color?:string)=>void;items:Element[];number:number;linked:boolean;highlight?:Reference;quote:(ref:Reference,source?:SVGSVGElement)=>void;apply:(changes:ElementPatch[])=>void;fail:(text:string)=>void;imageTools:(item:Extract<Element,{kind:'image'}>)=>React.ReactNode;
  objects?:Map<string,CanvasItem>;inspect?:(id:string)=>void;inspected?:string
  diagram?:boolean;choose?:(id:string,more?:string[])=>void;changeLayer?:(change:LayerChange)=>void
  more?:string[];toolHost?:HTMLDivElement|null
  animations?:Animation[];animate:(animation:Animation|null,removeTarget?:string)=>void}
type Gesture={x:number;y:number;mode:'select'|'move'|'resize';initial?:Box;hit?:Element;toggle:boolean}
type Region={box:Box;ids:string[];horizontal?:number;vertical?:number}
const names={text:'文字',image:'图片',chart:'图表',rect:'色块',table:'表格'}
export function SelectionLayer({format,items,number,linked,highlight,quote,apply,fail,imageTools,animations,animate,objects,inspect,inspected,diagram,choose:sync,changeLayer,more,toolHost}:Props){
  const root=useRef<SVGSVGElement>(null),drag=useRef<Gesture|undefined>(undefined)
  const menu=useRef<HTMLDivElement>(null)
  const [typing,type]=useState<Element>()
  const [region,set]=useState<Region>(),[hover,over]=useState<Element>(),[moving,move]=useState(false)
  const [node,choose]=useState(0),[excerpt,select]=useState(''),[startOffset,offset]=useState(0),[textMode,edit]=useState(false)
  const [sending,send]=useState(false)
  const current=items.filter(item=>region?.ids.includes(item.id!)),single=current.length===1?current[0]:undefined
  const object=single?.id?objects?.get(single.id):undefined
  const locked=current.some(el=>objects?.get(el.id!)?.locked)
  const vectorData=!object&&single?.kind==='image'&&single.asset&&single.data.startsWith(vectorPrefix)?single.data:undefined
  const nodes=useMemo(()=>vectorData?vector(sourceOf(vectorData)).nodes:[],[vectorData])
  const selectedNode=nodes[node]
  const title=excerpt?'选文':node?'SVG · '+selectedNode?.tagName:single?single.tex?'公式':vectorData?'SVG':names[single.kind]:current.length?current.length+' 项':'区域'
  useLayoutEffect(()=>{
    const selected=inspected?items.filter(item=>item.id===inspected||more?.includes(item.id!)):[]
    set(old=>highlight?{box:highlight.box,ids:highlight.elements.map(item=>item.id)}:selected.length?{box:union(selected),ids:selected.map(item=>item.id!)}:old?.ids.length===0?old:undefined)
    choose(highlight?.node??0);select('');edit(false)
  },[items,highlight,inspected,more])
  function syncCanvas(list:Element[]){
    if(!objects?.size)return
    const ids=list.map(item=>item.id!).filter(id=>objects.has(id))
    sync?.(ids[0]??'',ids.length>1?ids.slice(1):undefined)
  }
  function clearSelection(){set(undefined);over(undefined);syncCanvas([])}
  const placeTools=(tools:React.ReactElement)=>toolHost?createPortal(tools,toolHost):tools
  function point(event:React.MouseEvent<SVGSVGElement>){
    const rect=event.currentTarget.getBoundingClientRect()
    return {x:clamp((event.clientX-rect.left)*1280/rect.width,1280),y:clamp((event.clientY-rect.top)*720/rect.height,720)}
  }
  function hitAt(x:number,y:number){
    const hits=pick(items,{x,y,w:1,h:1}).reverse()
    if(objects?.size)return hits.find(el=>!objects.get(el.id!)?.locked)??hits[0]
    return hits.find(item=>item.kind!=='rect')??hits[0]
  }
  function direct(hit:Element){
    const id=hit.id!,node=objects?.get(id)
    if(node?.locked)return inspect?.(id)
    if(hit.kind==='text'&&(node&&(!diagram||['title','subtitle','summary'].includes(node.id))||!node&&hit.origin))type(hit)
    else if(node)inspect?.(id)
  }
  function popup(hit:Element,x:number,y:number){
    const id=hit.id!,panel=menu.current
    if(!panel||!objects?.has(id))return
    set({box:union([hit]),ids:[id]});sync?.(id)
    panel.showPopover()
    requestAnimationFrame(()=>{
      if(!panel.isConnected||!panel.matches(':popover-open'))return
      panel.style.left=Math.max(4,Math.min(x,innerWidth-panel.offsetWidth-4))+'px'
      panel.style.top=Math.max(4,Math.min(y,innerHeight-panel.offsetHeight-4))+'px'
      panel.querySelector('button')?.focus({preventScroll:true})
    })
  }
  function start(event:PointerEvent<SVGSVGElement>){
    if(event.button!==0||drag.current)return
    event.preventDefault();event.currentTarget.focus({preventScroll:true});event.currentTarget.setPointerCapture(event.pointerId)
    const {x,y}=point(event),hit=hitAt(x,y),handle=(event.target as SVGElement).dataset.handle
    const toggle=event.shiftKey||event.ctrlKey||event.metaKey
    const mode=locked?'select':handle==='resize'?'resize':!toggle&&hit&&region?.ids.includes(hit.id!)?'move':'select'
    drag.current={x,y,mode,initial:mode==='move'?union(current):region?.box,hit,toggle};over(undefined);choose(0);select('');edit(false)
  }
  function track(event:PointerEvent<SVGSVGElement>){
    const {x,y}=point(event),gesture=drag.current
    if(!gesture){over(hitAt(x,y));return}
    const dx=x-gesture.x,dy=y-gesture.y,base=gesture.initial
    if(Math.hypot(dx,dy)<5&&!moving)return
    move(true)
    if(gesture.mode==='move'&&base&&region){
      set({...snap({...base,x:base.x+dx,y:base.y+dy},items.filter(item=>!current.includes(item)),event.altKey?0:7),ids:region.ids})
    }else if(gesture.mode==='resize'&&base&&region){
      const w=clamp(base.w+dx,1280-base.x,8),h=clamp(base.h+dy,720-base.y,8)
      set({box:{...base,w,h},ids:region.ids})
    }else{
      const box={x:Math.min(gesture.x,x),y:Math.min(gesture.y,y),w:Math.abs(dx),h:Math.abs(dy)}
      set({box,ids:pick(items,box).filter(item=>!objects?.get(item.id!)?.locked).map(item=>item.id!)})
    }
  }
  function finish(){
    const gesture=drag.current
    if(!gesture)return
    drag.current=undefined;move(false)
    const {hit,toggle,initial,mode,x,y}=gesture
    if(!moving){
      const list=hit?toggle?current.includes(hit)?current.filter(item=>item!==hit):[...current,hit]:[hit]:[]
      syncCanvas(list)
      set(list.length?{box:union(list),ids:list.map(item=>item.id!)}:hit?undefined:{box:{x:clamp(x-12,1256),y:clamp(y-12,696),w:24,h:24},ids:[]})
    }else if(region&&initial&&mode!=='select'){
      const {box}=region
      if(mode==='move')apply(current.map(item=>({id:item.id!,x:item.x+box.x-initial.x,y:item.y+box.y-initial.y})))
      else if(single)apply([{id:single.id!,w:box.w,h:box.h,...(single.kind==='text'&&{size:clamp(Math.round(single.size*box.h/initial.h),180,8)})}])
      set(undefined)
    }else if(region&&(region.box.w<2||region.box.h<2))clearSelection()
    else if(region)syncCanvas(current)
  }
  function quoteOnEnter(event:KeyboardEvent<SVGSVGElement|HTMLInputElement|HTMLButtonElement>){
    if(event.key!=='Enter'||event.defaultPrevented||event.nativeEvent.isComposing||event.ctrlKey||event.metaKey||event.altKey)return
    if(!region||!linked||drag.current||moving)return
    event.preventDefault();event.stopPropagation()
    if(event.repeat||sending)return
    const held=new AbortController()
    const release=()=>held.abort()
    window.addEventListener('keydown',key=>{
      if(key.key!=='Enter'||!key.repeat)return release()
      key.preventDefault();key.stopPropagation()
    },{capture:true,signal:held.signal})
    window.addEventListener('keyup',key=>{if(key.key==='Enter')release()},{capture:true,signal:held.signal})
    window.addEventListener('blur',release,{once:true,signal:held.signal})
    void reference(event.shiftKey)
  }
  async function reference(keepSelecting:boolean){
    const canvas=root.current?.parentElement?.querySelector<SVGSVGElement>('svg.draft-canvas')
    if(!region||!canvas||!linked||sending)return
    root.current?.focus({preventScroll:true})
    send(true)
    try{
      const shot=await capture(canvas,region.box).catch(()=>undefined)
      if(!canvas.isConnected||!root.current)return
      const elements=current.map(describe)
      quote({key:crypto.randomUUID(),number,box:region.box,elements,label:title,...(excerpt&&{excerpt,start:startOffset,end:startOffset+excerpt.length}),node:node||undefined,shot:shot&&shot.length<1800000?shot:undefined},keepSelecting?undefined:root.current)
      clearSelection()
    }catch(error){fail((error as Error).message)}finally{send(false)}
  }
  const mark=(color?:string)=>{
    if(excerpt&&single?.kind==='text')format?.(single.value,startOffset,startOffset+excerpt.length,color)
  }
  const outline=(box:Box,color:string,fill='none')=><rect x={box.x} y={box.y} width={box.w} height={box.h} fill={fill} stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" pointerEvents="none"/>
  return <>
    <svg ref={root} className="draft-select" viewBox="0 0 1280 720" tabIndex={0} aria-label="选择幻灯片元素" onPointerDown={start} onPointerMove={track} onPointerUp={finish}
      onPointerCancel={()=>{drag.current=undefined;move(false);set(undefined)}} onPointerLeave={()=>over(undefined)}
      onDoubleClick={event=>{const {x,y}=point(event),hit=hitAt(x,y);if(hit)direct(hit)}}
      onContextMenu={event=>{
        const {x,y}=point(event),hit=hitAt(x,y)
        if(!hit?.id||!objects?.has(hit.id))return
        event.preventDefault();popup(hit,event.clientX,event.clientY)
      }}
      onKeyDown={event=>{
        if(event.key==='Escape')clearSelection()
        else if(single&&event.key==='F2'){event.preventDefault();direct(single)}
        else if(single&&object&&event.key==='F10'&&event.shiftKey){
          const rect=event.currentTarget.getBoundingClientRect();event.preventDefault();popup(single,rect.x+single.x*rect.width/1280,rect.y+single.y*rect.height/720)
        }else quoteOnEnter(event)
      }}>
      {hover&&!moving&&outline(hover,'#2a886c')}
      {region&&<>{outline(region.box,'#146c54','#15836112')}
        {!moving&&current.length>1&&current.map(item=><g key={item.id}>{outline(item,'#308971')}</g>)}
        {region.vertical!==undefined&&<path d={'M'+region.vertical+' 0v720'} stroke="#d55283" strokeWidth={3}/>}
        {region.horizontal!==undefined&&<path d={'M0 '+region.horizontal+'h1280'} stroke="#d55283" strokeWidth={3}/>}
        {single&&!moving&&!locked&&<circle data-handle="resize" cx={region.box.x+region.box.w} cy={region.box.y+region.box.h} r={13} stroke="white" strokeWidth={3} fill="#146c54" style={{cursor:'nwse-resize'}}/>}
      </>}
    </svg>
    {typing?.kind==='text'&&items.includes(typing)&&<div className="canvas-inline">
      <textarea autoFocus aria-label="直接编辑文字" defaultValue={typing.value} title="Ctrl / ⌘ + Enter 保存 · Esc 取消"
        style={{left:Math.min(typing.x/12.8,70)+'%',top:Math.min(typing.y/7.2,75)+'%',width:Math.max(30,typing.w/12.8)+'%',height:Math.max(25,typing.h/7.2)+'%',fontSize:`max(14px,${typing.size/12.8}cqw)`,fontFamily:typing.font,fontWeight:typing.bold?'bold':'normal',textAlign:typing.align}}
        onFocus={e=>e.currentTarget.select()} onBlur={e=>{type(undefined);if(e.target.value!==typing.value)apply([{id:typing.id,replace:e.target.value}])}}
        onKeyDown={e=>{
          e.stopPropagation();if(e.nativeEvent.isComposing)return
          if(e.key==='Escape'||e.key==='Enter'&&(e.ctrlKey||e.metaKey)){
            e.preventDefault();if(e.key==='Escape')e.currentTarget.value=typing.value
            root.current?.focus({preventScroll:true})
          }
        }}/>
    </div>}
    <div popover="auto" className="canvas-menu" ref={menu} role="group" aria-label="图层操作" onClick={()=>menu.current?.hidePopover()} onKeyDown={e=>{
      if(e.key==='Escape'){e.preventDefault();menu.current?.hidePopover();root.current?.focus({preventScroll:true})}
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();const buttons=Array.from(e.currentTarget.querySelectorAll('button:enabled')) as HTMLButtonElement[]
        buttons[(buttons.indexOf(e.target as HTMLButtonElement)+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus()
      }
    }}>
      {single&&object&&<>
        <button onClick={()=>inspect?.(single.id!)}><Icon name="edit"/>编辑图层</button>
        {!diagram&&<button onClick={()=>apply([{id:single.id,locked:!locked}])}><LayerIcon name={locked?'unlock':'lock'}/>{locked?'解锁':'锁定'}</button>}
        {!locked&&<>
          {!diagram&&changeLayer&&<button onClick={()=>changeLayer({action:'copy',id:single.id!})}><Icon name="copy"/>复制图层</button>}
          {Object.entries(layerLabels).map(([key,title])=>{
            const layer=key as keyof typeof layerLabels
            return <button key={key} onClick={()=>apply([{id:single.id,layer}])}><LayerIcon name={layer}/>{title}</button>
          })}
          {!diagram&&changeLayer&&<button className="canvas-danger" disabled={objects?.size===1} onClick={()=>changeLayer({action:'delete',id:single.id!})}><Icon name="trash"/>删除图层</button>}
        </>}
      </>}
    </div>
    {region&&!moving&&placeTools(<div className="element-tools" role="group" aria-label="选区工具" onKeyDown={event=>{if(event.key==='Escape'){root.current?.focus({preventScroll:true});clearSelection()}}}>
      <div className="element-options">
      <button className="element-quote" aria-label={'引用'+title} aria-keyshortcuts="Enter Shift+Enter" disabled={!linked||sending} onKeyDown={quoteOnEnter} onClick={event=>void reference(event.shiftKey)} title="Enter 引用并输入 · 按住 Shift 继续选择">{excerpt?'引用选文':current.length>1?'引用 '+title:current.length?'引用':'引用区域'}</button>
      {object&&!toolHost&&<button onClick={()=>inspect?.(single!.id!)}>编辑图层</button>}
      {locked&&object&&!toolHost&&<button onClick={()=>apply([{id:single!.id,locked:false}])}>解锁</button>}
      {!locked&&<>
      {single?.kind==='image'&&!toolHost&&imageTools(single)}
      {single?.kind==='text'&&<>
        <button aria-pressed={textMode} onClick={()=>{select('');edit(!textMode)}}>选词</button>
        {textMode?<><input autoFocus className="excerpt" readOnly aria-label="选取引用文字" value={single.value} onKeyDown={event=>{
          if(!object&&format&&excerpt&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='b'){event.preventDefault();mark()}
          else quoteOnEnter(event)
        }} onSelect={event=>{const input=event.currentTarget;offset(input.selectionStart!);select(input.value.slice(input.selectionStart!,input.selectionEnd!))}}/>
        {!object&&format&&excerpt&&<>
          <button aria-label="选文加粗" title="加粗或取消加粗 · Ctrl+B" onMouseDown={e=>e.preventDefault()} onClick={()=>mark()}><b>B</b></button>
          <label className="element-color" title="选文颜色"><span>A</span><input type="color" aria-label="选文颜色" defaultValue={'#'+single.color} onChange={e=>{e.currentTarget.dataset.changed='true'}} onBlur={e=>{if(e.currentTarget.dataset.changed)mark(e.currentTarget.value.slice(1))}}/></label>
          <button onClick={()=>mark('')}>默认色</button>
        </>}</>:<>
        <span className="element-divider"/>
        <input type="number" aria-label={'元素'+elementFields.size.label} min={elementFields.size.min} max={elementFields.size.max} step="any" defaultValue={single.size} key={single.id+':'+single.size} onBlur={event=>{const size=event.target.valueAsNumber;if(size!==single.size)apply([{id:single.id!,size}])}} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur()}}/>
        <button aria-label={'元素'+elementFields.bold.label} title={elementFields.bold.label} aria-pressed={single.bold} onClick={()=>apply([{id:single.id!,bold:!single.bold}])}><b>B</b></button>
        <select aria-label={'元素'+elementFields.align.label} style={{flex:'none'}} value={single.align??'left'} onChange={event=>apply([{id:single.id,align:event.target.value as ElementPatch['align']}])}>
          {elementFields.align.values.map(key=><option key={key} value={key}>{alignmentNames[key]}</option>)}
        </select>
        <input aria-label={'元素'+elementFields.font.label} style={{flex:'none',width:108}} placeholder="默认字体" maxLength={elementFields.font.maxLength}
          key={single.id+':font:'+single.font} defaultValue={single.font} onKeyDown={event=>{if(event.key==='Enter'&&!event.nativeEvent.isComposing)event.currentTarget.blur()}}
          onBlur={event=>{
            const font=event.currentTarget.value.trim()
            if(font===(single.font??''))return
            if(!validCanvasFont(font)){event.currentTarget.value=single.font??'';fail('请输入有效的字体名称');return}
            apply([{id:single.id,font}])
          }}/>
        </>}
      </>}
      {single&&supports(single.kind,'color')&&'color' in single&&!textMode&&<label className="element-color" title="元素颜色"><span aria-hidden="true">A</span><input aria-label={'元素'+elementFields.color.label} type="color" defaultValue={'#'+single.color} key={'color'+single.id+single.color} onBlur={event=>{const color=event.target.value.slice(1);if(color.toLowerCase()!==single.color.toLowerCase())apply([{id:single.id!,color}])}}/></label>}
      {single&&!toolHost&&!textMode&&!node&&<select value="" aria-label="图层顺序" onChange={event=>apply([{id:single.id,layer:event.target.value as keyof typeof layerLabels}])}>
        <option value="" disabled>图层</option>
        {Object.entries(layerLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>}
      {single&&!textMode&&!node&&<select aria-label="元素动画" title="入场与强调动画" value={animations?.find(a=>a.target===single.id)?.effect??''} onChange={event=>{
        const value=event.target.value
        if(value==='remove'){animate(null,single.id);return}
        const effect=value as AnimationEffect,prior=animations?.find(a=>a.target===single.id)
        animate({...prior,target:single.id!,effect,build:prior?.build&&phase(effect)===0?prior.build:undefined,trigger:prior?.trigger??'click',direction:directional(effect)?prior?.direction:undefined})
      }}>
        <option value="" disabled>添加动画</option>
        {animations?.some(a=>a.target===single.id)&&<option value="remove">移除动画</option>}
        {Object.entries(animationEffects).filter(([key])=>{
          const index=animations?.findIndex(a=>a.target===single.id)??-1
          return index<0||compatibleEffect(animations!,index,key as AnimationEffect)
        }).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select>}
      {!!nodes.length&&<select aria-label="SVG 节点" value={node} onChange={event=>choose(+event.target.value)}>{nodes.map((item,index)=><option key={index} value={index}>{index?index+' '+item.tagName+' '+(item.getAttribute('id')??item.textContent?.slice(0,12)??''):'整张 SVG'}</option>)}</select>}
      {node>0&&selectedNode&&<>
        {['text','tspan'].includes(selectedNode.tagName)&&<input key={node} aria-label="节点文字" defaultValue={selectedNode.textContent??''} onKeyDown={event=>{if(event.key==='Enter')apply([{id:single!.id!,nodeEdit:{node,text:event.currentTarget.value}}])}}/>}
        <input type="color" aria-label="节点填色" defaultValue={selectedNode.getAttribute('fill')??'#000000'} key={'fill'+node} onBlur={event=>{if(event.target.value!==(selectedNode.getAttribute('fill')??'#000000'))apply([{id:single!.id!,nodeEdit:{node,fill:event.target.value}}])}}/>
      </>}
      {!!current.length&&!textMode&&!node&&<select value="" aria-label="对齐与分布" title="对齐与分布" onChange={event=>{
        try{
          const changes=alignElements(current,event.target.value as Alignment)
          if(changes.length)apply(changes)
        }catch(error){fail((error as Error).message)}
      }}>
        <option value="" disabled>对齐</option>
        {current.length>1&&<optgroup label="相对选区">
          {(['left','centerX','right','top','centerY','bottom','baseline','spaceX','spaceY'] as const).map(key=>{
            if(key==='baseline'&&!current.every(item=>item.kind==='text'))return null
            if(key.startsWith('space')&&current.length<3)return null
            return <option key={key} value={key}>{alignLabels[key]}</option>
          })}
        </optgroup>}
        <optgroup label="整体移动">
          {(['pageX','pageY','page'] as const).map(key=><option key={key} value={key}>{alignLabels[key]}</option>)}
        </optgroup>
      </select>}
      {current.length>1&&current.every(item=>objects?.has(item.id!))&&<button onClick={()=>{
        const group=crypto.randomUUID()
        apply(current.map(item=>({id:item.id,group})))
      }}>组合</button>}
      {!!current.length&&(!toolHost||!single)&&<button aria-label="还原" title="还原所选元素" onClick={()=>apply(current.map(item=>({id:item.id!,reset:true})))}><Icon name="reset"/></button>}
      </>}
      </div>
      {!toolHost&&<button aria-label="取消选区" title="取消选区 · Esc" onClick={()=>{root.current?.focus({preventScroll:true});clearSelection()}}><Icon name="close"/></button>}
    </div>)}
  </>
}
