import JSZip from 'jszip'
import {chartDrawing} from './chart-drawing'
import {storyStats,type Chart} from './chart-story'

const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const tag=(key:string,value:string|number)=>'<c:'+key+' val="'+value+'"/>'
const idx=(i:number)=>tag('idx',i)+tag('order',i)
const fill=(color?:string)=>color?'<a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill>':'<a:noFill/>'
const style=(color?:string,line?:string,width=2.5)=>'<c:spPr>'+fill(color)+'<a:ln w="'+Math.round(width*9525)+'" cap="rnd">'+fill(line)+'<a:round/></a:ln></c:spPr>'
const marker=(color:string,bg:string,size=9)=>'<c:marker>'+tag('symbol','circle')+tag('size',size)+style(color,bg,1.5)+'</c:marker>'
const point=(i:number,body:string)=>'<c:dPt>'+tag('idx',i)+body+'</c:dPt>'
const axes=tag('axId',100)+tag('axId',200)
const chart=(type:string,body:string)=>'<c:'+type+'Chart>'+body+axes+'</c:'+type+'Chart>'
const xml='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const ns='http://schemas.openxmlformats.org/'
const column=(i:number)=>String.fromCharCode(65+i)
type Cell=number|string|{formula:string;value:number}

function reference(key:string,range:string,values:(string|number)[]){
  const str=typeof values[0]==='string',kind=str?'str':'num'
  const pts=values.map((v,i)=>'<c:pt idx="'+i+'"><c:v>'+escape(String(v))+'</c:v></c:pt>').join('')
  const cache=(str?'':'<c:formatCode>General</c:formatCode>')+tag('ptCount',values.length)+pts
  return '<c:'+key+'><c:'+kind+'Ref><c:f>Sheet1!'+range+'</c:f><c:'+kind+'Cache>'+cache+'</c:'+kind+'Cache></c:'+kind+'Ref></c:'+key+'>'
}
function axis(id:number,s?:{min:number;max:number;step:number},between=false,reverse=false){
  const type=s?'valAx':'catAx'
  const bounds=s?tag('max',s.max)+tag('min',s.min):''
  return '<c:'+type+'>'+tag('axId',id)+'<c:scaling>'+tag('orientation',reverse?'maxMin':'minMax')+bounds+'</c:scaling>'+
    tag('delete',0)+tag('axPos',id===100?'b':'l')+tag('majorTickMark','none')+tag('minorTickMark','none')+tag('tickLblPos','none')+style()+
    tag('crossAx',300-id)+tag('crosses','autoZero')+(s?tag('crossBetween',between?'between':'midCat')+tag('majorUnit',s.step):tag('auto',1)+tag('lblAlgn','ctr'))+'</c:'+type+'>'
}

// The same columns supply the chart cache, Excel formulas and their cached results.
// No user-provided string is interpreted as a formula.
export function nativeStory(n:Chart){
  const {labels,series,chartType:t}=n,p=n.story!.palette
  const d=chartDrawing(n),{focus}=d,[a,b]=series
  const rows:Cell[][]=[['类别',...series.map(s=>s.name)],...labels.map((v,i)=>[v,...series.map(s=>s.values[i])])]
  function helper(name:string,values:number[],formula?:(r:number)=>string){
    const col=rows[0].length
    rows[0].push(name)
    values.forEach((v,i)=>rows[i+1].push(formula?{value:v,formula:formula(i+2)}:v))
    return col
  }
  function ref(key:string,col:number,start=2,end=rows.length){
    const address=(r:number)=>'$'+column(col)+'$'+r
    const values=rows.slice(start-1,end).map(row=>row[col]).map(v=>typeof v==='object'?v.value:v)
    return reference(key,address(start)+(start===end?'':':'+address(end)),values)
  }
  const title=(col:number)=>ref('tx',col,1,1)
  const cat=ref('cat',0)
  const data=(col:number)=>cat+ref('val',col)
  const gap=tag('gapWidth',n.gap??65)
  const linkedValues=d.over.some(item=>item.role==='nativeValue')
    ?'<c:dLbls><c:numFmt formatCode="'+d.formatCode+'" sourceLinked="0"/><c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1500">'+
      fill(p.text)+'<a:latin typeface="'+escape(n.font??'Microsoft YaHei').replaceAll('"','&quot;')+'"/></a:defRPr></a:pPr></a:p></c:txPr>'+
      tag('dLblPos','outEnd')+tag('showLegendKey',0)+tag('showVal',1)+tag('showCatName',0)+tag('showSerName',0)+'</c:dLbls>':''

  const bar=(body:string,stack=false)=>chart('bar',tag('barDir','col')+tag('grouping',stack?'stacked':'clustered')+
    tag('varyColors',0)+body+gap+(stack?tag('overlap',100):''))
  let groups='',xAxis=axis(100,d.horizontal),yAxis=axis(200,d.axis,d.between,d.descending)
  if(t==='dumbbell'||t==='slope'){
    const dumb=t==='dumbbell'
    helper('位置 A',labels.map((_,i)=>dumb?labels.length-i:0))
    helper('位置 B',labels.map((_,i)=>dumb?labels.length-i:1))
    const position=dumb?{min:.5,max:labels.length+.5,step:1}:{min:0,max:1,step:1}
    if(dumb)yAxis=axis(200,position)
    else xAxis=axis(100,position)
    groups=chart('scatter',tag('scatterStyle','lineMarker')+labels.map((_,i)=>{
      const r=i+2
      const pair=(key:string,start:number)=>reference(key,'$'+column(start)+'$'+r+':$'+column(start+1)+'$'+r,rows[i+1].slice(start,start+2) as number[])
      return '<c:ser>'+idx(i)+ref('tx',0,r,r)+style(undefined,i===focus?p.text:p.secondary,3)+marker(a.color,p.background,14)+
        point(1,marker(b.color,p.background,14))+pair('xVal',dumb?1:3)+pair('yVal',dumb?3:1)+tag('smooth',0)+'</c:ser>'
    }).join(''))
  }else if(t==='scatter'||t==='bubble'){
    const bubble=t==='bubble'
    const color=(v:string)=>bubble?style(v,p.background):marker(v,p.background,12)
    groups=chart(t,(bubble?tag('varyColors',0):tag('scatterStyle','marker'))+'<c:ser>'+idx(0)+title(2)+
      (bubble?'':style())+color(a.color)+(focus>=0?point(focus,color(b.color)):'')+ref('xVal',1)+ref('yVal',2)+
      (bubble?ref('bubbleSize',3)+tag('bubble3D',0):tag('smooth',0))+'</c:ser>'+(bubble?tag('bubbleScale',42)+tag('sizeRepresents','area'):''))
  }else if(t==='waterfall'){
    const {cumulative}=storyStats(n)
    // Translate the hidden native axis to a positive baseline. Office and
    // Impress disagree on mixed-sign stacking when a range straddles zero.
    const total=helper('累计',cumulative,r=>'SUM(B$2:B'+r+')')
    const shift=-d.axis.min
    const base=helper('基线',cumulative.map((v,i)=>Math.min(v,i?cumulative[i-1]:0)+shift),r=>{
      const end=column(total)+r
      return 'MIN('+end+','+end+'-B'+r+')+'+shift
    })
    const extent=helper('变动幅度',a.values.map(Math.abs),r=>'ABS(B'+r+')')
    yAxis=axis(200,{...d.axis,min:0,max:d.axis.max+shift},true)
    const points=labels.map((_,i)=>point(i,style(d.pointColor(i,0)))).join('')
    groups=bar('<c:ser>'+idx(0)+title(base)+style()+data(base)+'</c:ser>'+
      '<c:ser>'+idx(1)+title(extent)+style(a.color)+points+data(extent)+'</c:ser>',true)
  }else{
    const lineCount=t==='confidence'||t==='error'?1:series.length
    if(d.nativeBand){
      const ci=t==='confidence'
      const base=helper('下沿',d.bandLow,r=>ci?'C'+r:'MIN(B'+r+',C'+r+')')
      const diff=helper('区间宽度',d.bandHigh.map((v,i)=>v-d.bandLow[i]),r=>ci?'D'+r+'-C'+r:'ABS(B'+r+'-C'+r+')')
      groups+=chart('area',tag('grouping','stacked')+[base,diff].map((col,i)=>'<c:ser>'+idx(lineCount+i)+title(col)+style(i?p.divider:undefined)+data(col)+'</c:ser>').join(''))
    }
    if(t==='column'||t==='combo'){
      groups+=bar(series.slice(0,t==='combo'?1:series.length).map((s,j)=>'<c:ser>'+idx(j)+title(j+1)+style(s.color)+
        labels.map((_,i)=>point(i,style(d.pointColor(i,j)))).join('')+linkedValues+data(j+1)+'</c:ser>').join(''))
    }
    if(t!=='column'){
      const error=t==='error'?'<c:errBars>'+tag('errDir','y')+tag('errBarType','both')+tag('errValType','cust')+tag('noEndCap',0)+ref('plus',2)+ref('minus',2)+style(undefined,a.color,2)+'</c:errBars>':''
      groups+=chart('line',tag('grouping','standard')+series.slice(0,lineCount).map((s,j)=>t==='combo'&&!j?'':'<c:ser>'+idx(j)+title(j+1)+
        style(undefined,error?undefined:s.color,3.3)+marker(s.color,p.background)+(focus>=0?point(focus,marker(s.color,p.background,14)):'')+error+data(j+1)+tag('smooth',0)+'</c:ser>').join('')+tag('marker',1)+tag('smooth',0))
    }
  }
  const manual='<c:layout><c:manualLayout>'+tag('layoutTarget','inner')+['x','y','w','h'].map(k=>tag(k+'Mode','factor')).join('')+tag('x',.02)+tag('y',.02)+tag('w',.96)+tag('h',.96)+'</c:manualLayout></c:layout>'
  const graph=xml+'<c:chartSpace xmlns:c="'+ns+'drawingml/2006/chart" xmlns:a="'+ns+'drawingml/2006/main" xmlns:r="'+ns+'officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart><c:autoTitleDeleted val="1"/><c:plotArea>'+
    manual+groups+xAxis+yAxis+style()+'</c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>'+style()+'<c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>'
  const cells=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
    const open='<c r="'+column(j)+(i+1)+'"'
    return open+(typeof v==='string'?' t="inlineStr"><is><t xml:space="preserve">'+escape(v)+'</t></is>':
      typeof v==='number'?'><v>'+v+'</v>':'><f>'+v.formula+'</f><v>'+v.value+'</v>')+'</c>'
  }).join('')+'</row>').join('')
  const sheet=xml+'<worksheet xmlns="'+ns+'spreadsheetml/2006/main"><dimension ref="A1:'+column(rows[0].length-1)+rows.length+'"/><cols><col min="1" max="'+rows[0].length+'" width="20" customWidth="1"/></cols><sheetData>'+cells+'</sheetData></worksheet>'
  return {graph,sheet}
}
export async function writeStory(zip:JSZip,path:string,n:Chart){
  const {graph,sheet}=nativeStory(n)
  const relPath=path.replace('charts/','charts/_rels/')+'.rels'
  const rels=await zip.file(relPath)!.async('string')
  const name=rels.match(/Target="\.\.\/embeddings\/([^"/]+\.xlsx)"/)?.[1]
  if(!name)throw Error('图表缺少内嵌工作簿')
  const target='ppt/embeddings/'+name
  const book=await JSZip.loadAsync(await zip.file(target)!.async('uint8array'))
  book.file('xl/worksheets/sheet1.xml',sheet)
  book.remove('xl/tables')
  book.remove('xl/worksheets/_rels/sheet1.xml.rels')
  const types='[Content_Types].xml'
  book.file(types,(await book.file(types)!.async('string')).replace(/<Override [^>]*\/xl\/tables\/[^>]*\/>/g,''))
  zip.file(target,await book.generateAsync({type:'uint8array',compression:'DEFLATE'}))
  zip.file(path,graph)
}
