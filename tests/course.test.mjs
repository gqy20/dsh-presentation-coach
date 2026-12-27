import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {renderPptx,compile,archive} from '../workspace-assets/studio.js'
import JSZip from 'jszip'

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:[
  "export * from './src/studio/model'",
  "export * from './src/studio/layout'",
  "export * from './src/studio/geometry'",
  "export * from './src/studio/actions'",
  "export * from './src/studio/pivot'",
  "export * from './src/studio/chart-options'",
  "export * from './src/studio/animations'",
  "export * from './src/studio/timing'",
  "export * from './src/studio/preview-animations'",
  "export * from './src/pptx/zip'",
].join('\n')},platform:'node',format:'esm',bundle:true,write:false,plugins:[{
  name:'without-database',setup(builder){
    builder.onResolve({filter:/^\.\/library$/},()=>({path:'library',namespace:'mock'}))
    builder.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export function storeProject(){throw Error()}'}))
  }
}]})
const {layout,drawables,parseBackup,markdown,parseMarkdown,fromCourse,assetPath,courseFolders,readProject,createPlanner,ZipArchive,pivotRows,checkPivot,checkChart,sortSeries,formatValue,checkAnimations,timingXml,runPreviewAnimations,timeline}=
  await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const page=(body,type='reference')=>'<!-- L2-P04 S0 '+type+' | 1min | 来源: 测试 -->\n## 1.1 演示\n'+body
const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGBbnRc7QAAAABJRU5ErkJggg=='
const xmlOf=async deck=>ZipArchive.open(await renderPptx(deck)).text('ppt/slides/slide1.xml')

test('媒体源稿带版本与独立素材，PPTX 嵌入而 PDF 不携带音视频',async()=>{
  const deck=parseMarkdown('# 演示\n## 结果\n<!-- media: assets/a.mp4 -->\n- 说明\n## 采访\n<!-- media: assets/b.mp3 -->')
  deck.assets={'assets/a.mp4':{data:'data:video/mp4;base64,'+Buffer.from('....ftypisomdemo').toString('base64'),ratio:1},
    'assets/b.mp3':{data:'data:audio/mpeg;base64,'+Buffer.from('ID3testaudio').toString('base64'),ratio:1}}
  const {sourceArchive}=await import('../workspace-assets/studio.js')
  const zip=await JSZip.loadAsync(await (await sourceArchive(deck)).arrayBuffer())
  const text=await zip.file('slides.md').async('string')
  assert.match(text,/^<!-- coach-project:1 .*"themeVersion":1/)
  assert.match(await zip.file('.gitignore').async('string'),/dist/)
  const restored=parseMarkdown(text)
  for(const slide of restored.pages)assert.ok(zip.file(slide.clip))
  const result=await compile({deck,sheets:deck.pages.map((_,index)=>layout(deck,index)),pdf:true})
  const ppt=await JSZip.loadAsync(result.buffer)
  assert.equal(ppt.file(/\.mp4$/).length,1)
  assert.equal(ppt.file(/\.mp3$/).length,1)
  assert.equal((await JSZip.loadAsync(result.pdfSource)).file(/\.mp[34]$/).length,0)
  assert.throws(()=>parseMarkdown(text.replace('assets/','../')),/音视频/)
})

test('科研图组、原生裁剪、独立图注和源稿包可往返',async()=>{
  const deck=parseMarkdown('# 导读\n<!-- theme academic -->\n## 实验\n<!-- layout: figure-pair -->\n![甲](assets/a.png)\n![乙](assets/b.png)\n- 结果\n> 讲稿')
  deck.assets={'assets/a.png':{data,ratio:1},'assets/b.png':{data,ratio:1}}
  const page=deck.pages[0]
  page.course.images[0].zoom=200
  page.course.images[0].x=20
  Object.assign(page.course.images[1],{zoomY:125,y:100})
  const sheet=layout(deck,0)
  assert.deepEqual(sheet.errors,[])
  const images=sheet.items.filter(item=>item.kind==='image')
  assert.equal(images.length,2)
  assert.equal(images[0].crop.x,.1)
  assert.equal(images[1].crop.size,1)
  assert.equal(images[1].crop.sizeY,.8)
  assert.ok(Math.abs(images[1].crop.y-.2)<1e-6)
  const xml=await xmlOf(deck)
  assert.match(xml,/<a:srcRect l="10000" r="40000" t="25000" b="25000"/)
  assert.match(xml,/<a:srcRect l="0" r="0" t="20000" b="0"/)
  assert.match(xml,/<a:t>甲<\/a:t>/)
  const {sourceArchive}=await import('../workspace-assets/studio.js')
  const zip=await JSZip.loadAsync(await (await sourceArchive(deck)).arrayBuffer())
  assert.equal(zip.file(/^assets\/.+png$/).length,1)
  const source=parseMarkdown(await zip.file('slides.md').async('string'))
  assert.equal(source.theme,'academic')
  assert.equal(source.pages[0].course.images[1].zoomY,125)
  assert.equal(source.pages[0].course.images[0].zoom,200)
  assert.equal(source.pages[0].notes,'讲稿')
  assert.equal(source.pages[0].course.images[1].ref,source.pages[0].course.images[0].ref)
  assert.match(layout(source,0).errors.join(),/缺失/)
})

test('科研纯图允许空标题，缺图、过密和漏显正文阻止导出',()=>{
  const deck=parseMarkdown('# 实验\n## \n<!-- layout: figure-only -->\n![](assets/a.png)')
  deck.assets={'assets/a.png':{data,ratio:2}}
  assert.deepEqual(layout(deck,0).errors,[])
  deck.pages[0].body='不丢内容'
  assert.match(layout(deck,0).errors.join(),/清空正文/)
  deck.pages[0].course.kind='figure-grid'
  deck.pages[0].body='内容'.repeat(500)
  assert.match(layout(deck,0).errors.join(),/空间不足/)
})

test('增量导出保留未改页、备注与图片关系，PDF 临时文件不包含讲稿',async()=>{
  const deck=fromCourse(page('![](a.png)','plate'),'')
  deck.assets={'a.png':{ratio:1,data}}
  deck.pages.push({...deck.pages[0],id:'second',link:'https://example.org/?a=1&b=2',effect:'fade'})
  const sheets=()=>deck.pages.map((_,i)=>layout(deck,i))
  const first=await renderPptx(deck)
  const orig=await JSZip.loadAsync(first)
  assert.equal(orig.file(/^ppt\/media\/image/).length,1)
  assert.match(await orig.file('ppt/slides/_rels/slide2.xml.rels').async('string'),/image-1-1.png/)
  deck.pages[0]={...deck.pages[0],title:'修改后',notes:'私有讲稿',effect:'appear'}
  const result=await compile({deck,sheets:sheets(),previous:new Blob([first]),changed:[0],pdf:true})
  const updated=await JSZip.loadAsync(result.buffer)
  const pdf=await JSZip.loadAsync(result.pdfSource)
  const text=(zip,path)=>zip.file('ppt/'+path+'.xml').async('string')
  assert.equal(await text(updated,'slides/slide2'),await text(orig,'slides/slide2'))
  assert.match(await text(updated,'slides/slide2'),/p:fade/)
  assert.match(await text(updated,'slides/slide2'),/a:hlinkClick/)
  assert.match(await text(updated,'slides/slide1'),/修改后/)
  assert.match(await text(updated,'slides/slide1'),/clickEffect/)
  assert.match(await text(updated,'notesSlides/notesSlide1'),/私有讲稿/)
  assert.doesNotMatch(await text(pdf,'notesSlides/notesSlide1'),/私有讲稿/)
  const files=[first,result.buffer].map(bytes=>new File([bytes],'same.pptx'))
  const packed=await JSZip.loadAsync(await (await archive(files)).arrayBuffer())
  assert.deepEqual(Object.keys(packed.files),['1-same.pptx','2-same.pptx'])
})

test('条形图保留原生数据表，拒绝负值，页面样式支持 Markdown 往返',async()=>{
  const deck=fromCourse(page('<!-- _class: chart -->\n|季度|人数|\n|---|---|\n|一|8|\n|二|10|'),'')
  const themed={...deck,design:{...deck.design,visual:{typography:{body:'PingFang SC'}}}}
  assert.equal(layout(themed,0).items.find(n=>n.kind==='chart').font,'PingFang SC')
  Object.assign(deck.pages[0],{font:'Georgia',textSize:19,textColor:'184342',link:'https://example.org',effect:'fade'})
  assert.deepEqual(parseMarkdown(markdown(deck)),deck)
  const {items,errors}=layout(deck,0)
  assert.deepEqual(errors,[])
  assert.ok(drawables(items).some(n=>n.value==='人数'&&n.font==='Georgia'))
  const zip=await JSZip.loadAsync(await renderPptx(deck))
  const chartXml=await zip.file('ppt/charts/chart1.xml').async('string')
  assert.match(chartXml,/c:barChart/)
  assert.match(chartXml,/typeface="Georgia"/)
  assert.doesNotMatch(chartXml,/Microsoft YaHei/)
  // Styled like the self-drawn preview: no gridlines, axis lines or plot frame; 16 pt labels.
  assert.doesNotMatch(chartXml,/<c:majorGridlines>/)
  assert.match(chartXml,/<c:catAx>[\s\S]*?<a:ln w="12700" cap="flat"><a:noFill\/>/)
  assert.match(chartXml,/<\/c:valAx>\s*<c:spPr><a:noFill\/><a:ln><a:noFill\/><\/a:ln>/)
  assert.match(chartXml,/<c:gapWidth val="60"\/>/)
  assert.match(chartXml,/<c:title>[\s\S]*?<a:defRPr[^>]*sz="1600"/)
  assert.match(chartXml,/<c:dLbls>[\s\S]*?<a:defRPr[^>]*sz="1600"/)
  assert.equal(zip.file(/\.xlsx$/).length,1)
  deck.pages[0].body=deck.pages[0].body.replace('10','-2')
  await assert.rejects(renderPptx(deck),/非负/)
})

test('课程封面按课次、主标题、中英副标题分别设色和选字',async()=>{
  const deck=fromCourse(page('## Harness 的设计原理\n## 执行与治理','cover').replace('1.1 演示','第七课　智能体运行架构'),'')
  const items=layout(deck,0).items
  assert.equal(items.find(node=>node.value==='第七课').color,'A54E23')
  assert.equal(items.find(node=>node.value==='执行与治理').font,'Noto Serif SC')
  const title=items.find(node=>node.value==='Harness 的设计原理')
  assert.deepEqual(title.runs.map(run=>run.font),['Georgia','思源黑体 CN'])
  const xml=await xmlOf(deck)
  for(const font of ['Noto Serif SC','Georgia','思源黑体 CN'])assert.ok(xml.includes(font))
  assert.match(xml,/val="A54E23"/)
  assert.match(xml,/<a:latin typeface="Georgia"[^>]*\/><a:ea typeface="思源黑体 CN"/)
  assert.doesNotMatch(xml,/<a:ea typeface="Georgia"/)
})

test('记录对照的字段与值分列，对应行居中对齐，强调字段留在面板中',async()=>{
  const deck=fromCourse(page('<!-- _class: comparison context -->\n### 会话记录\n记录甲<br>记录乙\n### 本轮上下文\n对象　段落<br>**可用依据　原文**','comparison'),'')
  assert.equal(deck.pages[0].course.kind,'context')
  const {items,errors}=layout(deck,0)
  assert.deepEqual(errors,[])
  const at=value=>items.find(node=>node.value===value)
  assert.equal(at('对象').x,at('可用依据').x)
  assert.ok(at('对象').x<at('段落').x)
  assert.equal(at('段落').y,at('记录甲').y)
  assert.equal(at('原文').bold,true)
  assert.doesNotMatch(await xmlOf(deck),/\*\*/)
})

test('Markdown 行内代码、围栏、缩进、空行及高亮行号保持原意',async()=>{
  const body='输入 \x60<br>\x60 和 \x60**.md\x60\n<!-- highlight: 3 -->\n\x60\x60\x60md\n---\n\n  - "analysis/**/*.py"\n\x60\x60\x60'
  for(const deck of [fromCourse(page(body),''),parseMarkdown('## 示例\n'+body)]){
    const {items,errors}=layout(deck,0)
    assert.deepEqual(errors,[])
    const at=value=>items.find(node=>node.value===value)
    assert.equal(at('输入 <br> 和 **.md').runs[1].font,'Consolas')
    assert.ok(at('Markdown'))
    assert.equal(at('  - "analysis/**/*.py"').bold,true)
    assert.equal(at('2').y-at('1').y,at('3').y-at('2').y)
    assert.equal(parseMarkdown(markdown(deck)).pages[0].course.highlight,3)
    assert.match(await xmlOf(deck),/  - &quot;analysis\/\*\*\/\*\.py&quot;|  - "analysis\/\*\*\/\*\.py"/)
  }
})

test('段距按磅保存，分组间距独立于组内换行，支持零段距',()=>{
  const deck=fromCourse(page('### 甲\n第一行<br>第二行\n### 乙\n第三行'),'')
  deck.pages[0].course.kind='text'
  const distance=gap=>{
    deck.pages[0].paragraphGap=gap
    const {items}=layout(deck,0)
    const y=value=>items.find(node=>node.value===value).y
    assert.deepEqual(parseMarkdown(markdown(deck)),deck)
    return [y('乙')-y('甲'),y('第二行')-y('第一行')]
  }
  const tight=distance(0),loose=distance(18)
  assert.equal(loose[0]-tight[0],24)
  assert.equal(loose[1],tight[1])
  deck.pages[0].paragraphGap=-1
  assert.throws(()=>parseBackup(JSON.stringify(deck)),/段距/)
})

test('图标、表头和内容共用列中心线，并在原生表格中居中',async()=>{
  const deck=fromCourse(page('![](a.png) ![](b.png)\n| 项目 | Git | Agent |\n|---|---|---|\n| 操作前 | pre-commit 检查待提交的改动 | 核查 |'),'')
  deck.assets={'a.png':{ratio:1,data},'b.png':{ratio:1.3,data}}
  const {items}=layout(deck,0)
  const icons=items.filter(node=>node.kind==='image')
  const center=node=>node.x+node.w/2
  for(const [i,label] of ['Git','Agent','pre-commit 检查待提交的改动','核查'].entries()){
    const cell=drawables(items).find(node=>node.value===label)
    assert.equal(cell.align,'center')
    assert.ok(Math.abs(center(cell)-center(icons[i%2]))<.01)
  }
  assert.equal((await xmlOf(deck)).match(/<a:pPr [^>]*algn="ctr"/g).length,4)
})

test('课程按小标题分栏，保留换行、行内加粗与独立结论，编辑后立即重排',async()=>{
  const deck=fromCourse(page('### 甲\n原文**重点**<br>新行\n### 乙\n**材料**\n**本页结论**'),'')
  const sheet=layout(deck,0)
  const text=value=>sheet.items.find(item=>item.value===value)
  assert.equal(deck.pages[0].course.kind,'columns')
  assert.ok(text('甲').x<text('乙').x)
  assert.ok(text('新行').y>text('原文重点').y)
  assert.equal(text('原文重点').runs[1].bold,true)
  assert.equal(text('本页结论').align,'center')
  assert.equal(text('材料').align,undefined)
  const xml=await xmlOf(deck)
  assert.doesNotMatch(xml,/\*\*|###|<br>/)
  deck.pages[0].body='### 甲\n改后\n### 乙\n内容'
  assert.doesNotMatch(await xmlOf(deck),/原文重点|本页结论/)
  assert.deepEqual(parseMarkdown(markdown(deck)),deck)
})

test('原生表格复用预览的行数和列数，拒绝错列与溢出',async()=>{
  const deck=fromCourse(page('| 项目 | 时间 | 结果 |\n|---|---|---|\n| 核查 | 1 | A & B |\n**结论**','matrix'),'')
  const table=layout(deck,0).items.find(node=>node.kind==='table')
  assert.equal(table.heights.length,2)
  assert.equal(table.widths.length,3)
  const cells=drawables([table]).filter(item=>item.kind==='text')
  assert.deepEqual(cells.map(item=>item.value),['项目','时间','结果','核查','1','A & B'])
  assert.equal(cells[0].x,cells[3].x)
  assert.ok(cells[3].y>cells[0].y)
  const xml=await xmlOf(deck)
  assert.match(xml,/<a:tbl>/)
  assert.equal(xml.match(/<a:tc>/g).length,6)
  assert.match(xml,/A &amp; B/)
  deck.pages[0].body+=' \n| 少一列 | 2 |'
  await assert.rejects(renderPptx(deck),/表格/)
  deck.pages[0].body='| 长文 | '+ '字'.repeat(500)+' |'
  await assert.rejects(renderPptx(deck),/表格/)
})

test('仅允许选定根目录中的素材，目录层级和同名文件不串课',async()=>{
  assert.equal(assetPath('alpha','../assets/logo.png'),'assets/logo.png')
  assert.equal(assetPath('alpha','../beta/assets/chart.svg'),'beta/assets/chart.svg')
  assert.equal(assetPath('alpha','assets/chart.svg'),'alpha/assets/chart.svg')
  assert.equal(assetPath('..','assets/chart.svg'),undefined)
  for(const ref of ['../../assets/private.png','/assets/test.png','https://site/logo.png','assets/../private/chart.svg',
    'assets/..\\private.png','assets/%2e%2e/private.png','assets/x.svg?x=1','assets/file.js'])assert.equal(assetPath('alpha',ref),undefined)
  assert.equal(assetPath('','../assets/logo.png'),undefined)
  const files=['alpha','beta'].map(folder=>Object.assign(new File([page(folder)],'slides.md'),{webkitRelativePath:'root/'+folder+'/slides.md'}))
  assert.deepEqual(courseFolders(files),['alpha','beta'])
  assert.equal((await readProject(files,'beta')).pages[0].body,'beta')
  assert.deepEqual(courseFolders([...files,new File([''],'slides.md')]),[])
})

test('三栏图文、循环与判断流程由结构决定，可换主题，不依赖特定片号',()=>{
  const content=Array.from({length:6},(_,index)=>'### 组'+index+'\n说明').join('\n')
  const cases=[
    ['stages','columns',[]],['feedback','flow',['→']],
    ['goalCycle','cycle',['→','↑','↓','←']],['judgement','branch',['→','↓']]
  ]
  for(const [name,kind,arrows] of cases){
    const deck=fromCourse(page('<!-- _class: teaching workshop-'+name+' -->\n'+content+'\n**要点**'),'')
    assert.equal(deck.pages[0].course.kind,kind)
    const sheet=layout({...deck,theme:'indigo'},0)
    assert.deepEqual(sheet.errors,[])
    assert.ok(sheet.items.some(item=>item.color==='354D95'))
    for(const arrow of arrows)assert.ok(sheet.items.some(item=>item.value===arrow))
    assert.ok(sheet.items.every(item=>item.x>=0&&item.y>=0&&item.x+item.w<=1280&&item.y+item.h<=720))
  }
})

test('课程图像按引用加载，缓存随素材变化，JSON 保存图片而 Markdown 只保存引用',async()=>{
  const deck=fromCourse(page('![](assets/a.png) ![](assets/b.svg)\n**图示**','plate'),'')
  const plan=createPlanner()
  assert.ok(plan(deck).errors.length)
  deck.assets={'assets/a.png':{ratio:1,data},'assets/b.svg':{ratio:1,data}}
  assert.deepEqual(plan(deck).errors,[])
  const images=plan(deck).sheets[0].items.filter(node=>node.kind==='image')
  assert.equal(images.length,2)
  assert.ok(images[0].x+images[0].w<=images[1].x)
  const restored=parseBackup(JSON.stringify(deck))
  assert.equal(restored.assets['assets/b.svg'].data,data)
  assert.equal((await xmlOf(restored)).match(/<p:pic>/g).length,2)
  assert.deepEqual(parseMarkdown(markdown(deck)).pages,deck.pages)
  assert.doesNotMatch(markdown(deck),/base64/)
  deck.assets['assets/b.svg'].data='data:image/svg+xml;base64,AA=='
  assert.throws(()=>parseBackup(JSON.stringify(deck)),/SVG/)
})

test('一般 Markdown 的围栏保留代码和分页符，代码字体与表格生效',async()=>{
  const deck=parseMarkdown('## 规则\n\x60\x60\x60text\n---\n## 代码\n  - test\n\x60\x60\x60\n## 表格\n| A | B |\n|---|---|\n| 1 | 2 |')
  assert.equal(deck.pages.length,2)
  assert.equal(deck.pages[0].course.kind,'code')
  assert.equal(deck.pages[1].course.kind,'table')
  assert.match(await xmlOf(deck),/Consolas/)
  assert.match(await xmlOf(deck),/  - test/)
})

test('页面转场写在 clrMapOvr 之后，点击出现保留 timing 且不带转场',async()=>{
  const deck=fromCourse(page('要点一\n要点二\n**结论**'),'')
  deck.pages[0].effect='push-u'
  deck.pages.push({...deck.pages[0],id:'second',title:'出现',effect:'appear'},{...deck.pages[0],id:'third',title:'淡出',effect:'fade'})
  const zip=await JSZip.loadAsync(await renderPptx(deck))
  const slide=n=>zip.file('ppt/slides/slide'+n+'.xml').async('string')
  for(const n of [1,3]){
    const xml=await slide(n)
    assert.ok(xml.indexOf('</p:cSld>')<xml.indexOf('</p:clrMapOvr>')&&xml.indexOf('</p:clrMapOvr>')<xml.indexOf('<p:transition')&&
      xml.indexOf('</p:transition>')<xml.indexOf('</p:sld>'),'第 '+n+' 页须为 cSld → clrMapOvr → transition')
  }
  assert.match(await slide(1),/<p:transition spd="med"><p:push dir="u"\/><\/p:transition>/)
  assert.match(await slide(3),/<p:transition spd="med"><p:fade\/><\/p:transition>/)
  const appear=await slide(2)
  assert.ok(appear.indexOf('</p:clrMapOvr>')<appear.indexOf('<p:timing>'))
  assert.match(appear,/nodeType="clickEffect"/)
  assert.doesNotMatch(appear,/<p:transition/)
  deck.pages[0].effect='morph'
  assert.throws(()=>parseBackup(JSON.stringify(deck)),/未知动画/)
})

const pivotDeck=body=>fromCourse(page('<!-- _class: pivot -->\n'+body),'')
const cells=sheet=>sheet.items.find(item=>item.kind==='table').cells.map(row=>row.map(cell=>cell.lines.join('')))

test('数据透视表按行列聚合，三端共用表格，pivot 随 Markdown 往返',async()=>{
  const deck=pivotDeck('|季度|地区|人数|\n|---|---|---|\n|一|东|8|\n|一|西|6|\n|二|东|10|\n|二|西|4|\n|三|东|5|\n**结论**')
  const p=deck.pages[0]
  assert.equal(p.course.kind,'pivot')
  assert.match(layout(deck,0).errors.join(),/透视参数/)
  p.pivot={rows:'季度',cols:'地区',value:'人数'}
  const sheet=layout(deck,0)
  assert.deepEqual(sheet.errors,[])
  assert.deepEqual(cells(sheet),[['季度','东','西','合计'],['一','8','6','14'],['二','10','4','14'],['三','5','0','5'],['合计','23','10','33']])
  assert.ok(sheet.items.some(item=>item.kind==='text'&&item.value==='结论'))
  assert.deepEqual(parseMarkdown(markdown(deck)).pages[0].pivot,p.pivot)
  const zip=await JSZip.loadAsync(await renderPptx(deck))
  const xml=await zip.file('ppt/slides/slide1.xml').async('string')
  assert.match(xml,/<a:tbl>/)
  assert.match(xml,/<a:t>合计<\/a:t>/)
  assert.doesNotMatch(xml,/<c:chart/)
  p.body='说明文字\n'+p.body
  assert.match(layout(deck,0).errors.join(),/只放原始数据表/)
})

test('透视 count 统计文本、avg 与 min/max 处理空格，非法字段、非数值与超宽结果报错',()=>{
  const raw=[['类别','备注','分值'],['甲','好',4],['甲','差',1],['乙','好',3]]
  assert.deepEqual(pivotRows(raw,{rows:'类别',value:'备注',agg:'count'}),[['类别','备注（计数）'],['甲','2'],['乙','1'],['计数','3']])
  assert.deepEqual(pivotRows(raw,{rows:'类别',value:3,agg:'avg',totals:false}),[['类别','分值（平均）'],['甲','2.5'],['乙','3']])
  assert.deepEqual(pivotRows(raw,{rows:'类别',cols:'备注',value:'分值',agg:'max'}),[['类别（最大）','好','差','最大'],['甲','4','1','4'],['乙','3','—','3'],['最大','4','1','4']])
  assert.deepEqual(pivotRows(raw,{rows:1,value:'分值'}),[['类别','分值（合计）'],['甲','5'],['乙','3'],['合计','8']])
  assert.throws(()=>pivotRows(raw,{rows:'类别',value:'备注'}),/不是数值/)
  assert.throws(()=>pivotRows(raw,{rows:'类别',cols:'类别',value:'分值'}),/不同的列/)
  assert.throws(()=>pivotRows(raw,{rows:'类别',value:'分'}),/找不到值字段/)
  assert.throws(()=>pivotRows([['a','b']],{rows:'a',value:'b'}),/至少一行数据/)
  assert.throws(()=>checkPivot({rows:'a',value:'a'}),/同一列/)
  assert.throws(()=>checkPivot({rows:'a',value:'b',agg:'median'}),/聚合方式/)
  assert.throws(()=>checkPivot({rows:'a',value:'b',extra:1}),/只接受/)
  assert.deepEqual(checkPivot({rows:' a ',value:'b',cols:'c',agg:'min',totals:false}),{rows:'a',cols:'c',value:'b',agg:'min',totals:false})
  const wide=pivotDeck('|行|列|值|\n|---|---|---|\n'+Array.from({length:11},(_,i)=>'|甲|k'+i+'|1|').join('\n'))
  wide.pages[0].pivot={rows:'行',cols:'列',value:'值'}
  assert.match(layout(wide,0).errors.join(),/3 行 × 13 列，超过 20 行、10 列/)
  const text=pivotDeck('|类别|备注|\n|---|---|\n|甲|好|\n|甲|差|\n')
  text.pages[0].pivot={rows:'类别',value:'备注'}
  assert.match(layout(text,0).errors.join(),/不是数值/)
  text.pages[0].pivot={rows:'类别',value:'备注',agg:'count'}
  assert.deepEqual(layout(text,0).errors,[])
  const ragged=pivotDeck('|a|b|\n|---|---|\n|1|\n')
  ragged.pages[0].pivot={rows:'a',value:'b'}
  assert.match(layout(ragged,0).errors.join(),/列数须与表头一致/)
})

test('透视表沿用科研表格参数：字号、列宽、对齐与线条样式作用于聚合结果',()=>{
  const deck=pivotDeck('|季度|地区|人数|\n|---|---|---|\n|一|东|8|\n|二|西|6|')
  const p=deck.pages[0]
  p.pivot={rows:'季度',cols:'地区',value:'人数'}
  p.textSize=20
  let table=layout(deck,0).items.find(item=>item.kind==='table')
  assert.equal(table.cells[0][0].size,20/.75)
  assert.equal(table.three,true)
  assert.equal(table.cells[1][2].align,'right')
  p.table={cellAlign:['left','center','center','center'],tableStyle:'rows',columns:[1,1,1,1]}
  table=layout(deck,0).items.find(item=>item.kind==='table')
  assert.equal(table.cells[1][2].align,'center')
  assert.equal(table.three,false)
  assert.ok(Math.max(...table.widths)-Math.min(...table.widths)<1)
  p.table={cellAlign:['left','center']}
  assert.match(layout(deck,0).errors.join(),/项数须与表格列数一致/)
})

test('透视按名称或合计排序、前 N 行并入其他、追加占比列、控制小数位与千分位',()=>{
  const raw=[['季度','地区','人数'],['一','东',8],['一','西',6],['二','东',10],['二','西',7],['三','东',5]]
  assert.deepEqual(pivotRows(raw,{rows:'季度',cols:'地区',value:'人数',sort:'value'}),
    [['季度','东','西','合计'],['二','10','7','17'],['一','8','6','14'],['三','5','0','5'],['合计','23','13','36']])
  assert.deepEqual(pivotRows(raw,{rows:'季度',cols:'地区',value:'人数',sort:'value',limit:2}),
    [['季度','东','西','合计'],['二','10','7','17'],['一','8','6','14'],['其他','5','0','5'],['合计','23','13','36']])
  assert.deepEqual(pivotRows(raw,{rows:'季度',cols:'地区',value:'人数',sort:'value',percent:true}),
    [['季度','东','西','合计','占比'],['二','10','7','17','47.2%'],['一','8','6','14','38.9%'],['三','5','0','5','13.9%'],['合计','23','13','36','100%']])
  const labels=[['阶段','数'],['第10',1],['第2',1],['第1',1]]
  assert.deepEqual(pivotRows(labels,{rows:'阶段',value:'数',sort:'key'}),[['阶段','数（合计）'],['第1','1'],['第2','1'],['第10','1'],['合计','3']])
  assert.deepEqual(pivotRows([['类别','分值'],['甲',1],['甲',2]],{rows:'类别',value:'分值',agg:'avg',decimals:2,totals:false}),[['类别','分值（平均）'],['甲','1.50']])
  assert.deepEqual(pivotRows([['类别','分值'],['甲',1],['甲',2]],{rows:'类别',value:'分值',agg:'avg',decimals:0,totals:false}),[['类别','分值（平均）'],['甲','2']])
  assert.deepEqual(pivotRows([['类别','分值'],['甲',1234],['甲',5678]],{rows:'类别',value:'分值'}),[['类别','分值（合计）'],['甲','6,912'],['合计','6,912']])
  assert.deepEqual(pivotRows(raw,{rows:'季度',value:'人数',percent:true}),
    [['季度','人数（合计）','占比'],['一','14','38.9%'],['二','17','47.2%'],['三','5','13.9%'],['合计','36','100%']])
  assert.deepEqual(pivotRows([['a','b'],['x',0]],{rows:'a',value:'b',percent:true}),[['a','b（合计）','占比'],['x','0','—'],['合计','0','—']])
  for(const bad of [{sort:'random'},{limit:0},{limit:21},{decimals:3},{percent:true,agg:'avg'},{percent:'yes'}])
    assert.throws(()=>checkPivot({rows:'季度',value:'人数',...bad}))
  assert.deepEqual(checkPivot({rows:'季度',value:'人数',sort:'value',limit:5,percent:true,decimals:1}),{rows:'季度',value:'人数',sort:'value',limit:5,percent:true,decimals:1})
})

const chartDeck=(body,chart)=>{const deck=fromCourse(page('<!-- _class: chart -->\n'+body),'');if(chart)deck.pages[0].chart=chart;return deck}
const multiTable='|季度|华东|华北|\n|---|---|---|\n|一|8|5|\n|二|10|7|\n|三|6|9|'

test('多系列柱状、折线、堆积导出对应原生图表类型，预览绘制各类型',async()=>{
  for(const [type,xmlTag] of [['column','c:barChart'],['line','c:lineChart'],['stacked','c:barChart']]){
    const deck=chartDeck(multiTable,{type})
    const {items,errors}=layout(deck,0)
    assert.deepEqual(errors,[],type)
    const chart=items.find(i=>i.kind==='chart')
    assert.equal(chart.series.length,2,type)
    assert.equal(chart.chartType,type)
    assert.ok(drawables(items).length>0,type)
    const zip=await JSZip.loadAsync(await renderPptx(deck))
    assert.match(await zip.file(/ppt\/charts\/chart\d+\.xml$/)[0].async('string'),new RegExp(xmlTag),type)
  }
  const stacked=chartDeck(multiTable,{type:'stacked'})
  const zip=await JSZip.loadAsync(await renderPptx(stacked))
  const stackedXml=await zip.file(/ppt\/charts\/chart\d+\.xml$/)[0].async('string')
  assert.match(stackedXml,/c:grouping val="stacked"/)
  // Stacked bars must not use outEnd labels (OOXML only allows ctr/inEnd/inBase), else PowerPoint rejects the file.
  assert.doesNotMatch(stackedXml,/<c:dLblPos val="outEnd"/)
})

test('饼图与环形图单系列、百分比标签，多列拒绝',async()=>{
  const single='|地区|销售额|\n|---|---|\n|华东|40|\n|华北|35|\n|华南|25|'
  for(const type of ['pie','donut']){
    const deck=chartDeck(single,{type})
    const {items,errors}=layout(deck,0)
    assert.deepEqual(errors,[],type)
    assert.ok(drawables(items).some(n=>n.kind==='rect'&&n.path),type+' 预览应有弧线路径')
    const zip=await JSZip.loadAsync(await renderPptx(deck))
    const xml=await zip.file(/ppt\/charts\/chart\d+\.xml$/)[0].async('string')
    assert.match(xml,type==='pie'?/c:pieChart/:/c:doughnutChart/,type)
  }
  const donut=chartDeck(single,{type:'donut'})
  const zip=await JSZip.loadAsync(await renderPptx(donut))
  const donutXml=await zip.file(/ppt\/charts\/chart\d+\.xml$/)[0].async('string')
  assert.match(donutXml,/c:holeSize val="55"/)
  // Pie/donut slices need distinct colors and category names (PptxGenJS maps showLabel to showCatName).
  assert.ok((donutXml.match(/<a:srgbClr val="[A-F\d]{6}"\/>/g)??[]).length>=3)
  assert.match(donutXml,/<c:showCatName val="1"/)
  assert.match(donutXml,/<c:showPercent val="1"/)
  const multi=chartDeck(multiTable,{type:'pie'})
  assert.match(layout(multi,0).errors.join(),/只用一个数值列/)
})

test('图表排序、千分位与百分比格式、非法参数拒绝',()=>{
  const labels=['甲','乙','丙'],series=[{name:'值',values:[3,9,5],color:'204A77'}]
  const desc=sortSeries(labels,series,'desc')
  assert.deepEqual(desc.labels,['乙','丙','甲'])
  assert.deepEqual(desc.series[0].values,[9,5,3])
  assert.deepEqual(sortSeries(labels,series,'asc').labels,['甲','丙','乙'])
  assert.deepEqual(sortSeries(labels,series,'none').labels,labels)
  assert.equal(formatValue(1234567,'comma'),'1,234,567')
  assert.equal(formatValue(0.256,'percent'),'25.6%')
  assert.equal(formatValue(42,'general'),'42')
  const sorted=chartDeck(multiTable,{type:'column',sort:'desc'})
  const chart=layout(sorted,0).items.find(i=>i.kind==='chart')
  assert.equal(chart.labels[0],'二')
  for(const bad of [{type:'radar'},{sort:'random'},{labelPos:'top'},{format:'sci'},{gap:201},{grid:'yes'},{colors:['zzzzzz']},{extra:1}])
    assert.throws(()=>checkChart(bad))
  assert.deepEqual(checkChart({type:'line',sort:'asc',gap:80,grid:true,colors:['204A77','3B7DD8']}),{type:'line',sort:'asc',gap:80,grid:true,colors:['204A77','3B7DD8']})
  const neg=chartDeck('|a|b|\n|---|---|\n|x|-2|')
  assert.match(layout(neg,0).errors.join(),/非负/)
})

const animPage=()=>fromCourse(page('要点一\n要点二\n要点三\n**结论**'),'')
const textIds=deck=>{const texts=layout(deck,0).items.filter(i=>i.kind==='text');return value=>texts.find(t=>t.value===value).id}

test('逐元素动画导出 timing 树：分组、触发、presetID 与 subtype，对象按元素命名',async()=>{
  const deck=animPage(),id=textIds(deck)
  deck.pages[0].animations=[
    {target:id('1.1　演示'),effect:'fly',trigger:'click',direction:'left'},
    {target:id('要点一'),effect:'wipe',trigger:'with',direction:'bottom'},
    {target:id('要点二'),effect:'fade',trigger:'after',duration:.75},
    {target:id('要点三'),effect:'zoom',trigger:'click',duration:.6},
    {target:id('结论'),effect:'appear',trigger:'with'},
  ]
  const zip=await JSZip.loadAsync(await renderPptx(deck))
  const xml=await zip.file('ppt/slides/slide1.xml').async('string')
  // Every drawn object carries its own element id as name.
  assert.equal((xml.match(/name="coach-/g)??[]).length,layout(deck,0).items.length)
  assert.ok(xml.includes('name="coach-'+id('要点一')+'"'))
  // Two click groups; with follows in the same sub-group; after opens a delayed sub-group.
  const groups=xml.match(/<p:par><p:cTn id="\d+" fill="hold"><p:stCondLst><p:cond delay="indefinite"\/>/g)??[]
  assert.equal(groups.length,2)
  assert.match(xml,/presetID="2" presetClass="entr" presetSubtype="8"[^>]*nodeType="clickEffect"/)
  assert.match(xml,/presetID="22" presetClass="entr" presetSubtype="1"[^>]*nodeType="withEffect"[\s\S]*?wipe\(up\)/)
  assert.match(xml,/presetID="10" presetClass="entr" presetSubtype="0"[^>]*nodeType="afterEffect"/)
  assert.ok(new RegExp('<p:cTn id="\\d+" fill="hold"><p:stCondLst><p:cond delay="500"/></p:stCondLst><p:'+'child'+'TnLst'+'>').test(xml))
  assert.match(xml,/presetID="23" presetClass="entr" presetSubtype="16"[^>]*nodeType="clickEffect"/)
  assert.match(xml,/presetID="1" presetClass="entr" presetSubtype="0"[^>]*nodeType="withEffect"/)
  assert.equal((xml.match(/<p:bldP spid="\d+" grpId="0"\/>/g)??[]).length,5)
  // Transition and timing are siblings in CT_Slide order.
  deck.pages[0].effect='fade'
  const withTransition=await JSZip.loadAsync(await renderPptx(deck))
  const slide=await withTransition.file('ppt/slides/slide1.xml').async('string')
  assert.ok(slide.indexOf('</p:clrMapOvr>')<slide.indexOf('<p:transition')&&slide.indexOf('</p:transition>')<slide.indexOf('<p:timing>'))
  // All cTn ids are unique.
  const ids=[...slide.matchAll(/<p:cTn id="(\d+)"/g)].map(m=>m[1])
  assert.equal(new Set(ids).size,ids.length)
})

test('动画校验、Markdown 往返、失效目标与 batch 提交',async()=>{
  assert.deepEqual(checkAnimations([{target:'text-a-0',effect:'fly',direction:'top'}]),[{target:'text-a-0',effect:'fly',trigger:'click',direction:'top'}])
  assert.deepEqual(checkAnimations([{target:'text-a-0',effect:'fade',trigger:'with'},{target:'text-b-0',effect:'fade',trigger:'after',duration:1}]),
    [{target:'text-a-0',effect:'fade',trigger:'click'},{target:'text-b-0',effect:'fade',trigger:'after',duration:1}])
  for(const bad of [[],[{target:'nope',effect:'fade'}],[{target:'text-a-0',effect:'unknown'}],[{target:'text-a-0',effect:'fade',direction:'left'}],
    [{target:'text-a-0',effect:'fly',direction:'up'}],[{target:'text-a-0',effect:'fade',duration:4}],[{target:'text-a-0',effect:'fade',extra:1}],
    [{target:'text-a-0',effect:'fade'},{target:'text-a-0',effect:'fade'}],'x'])
    assert.throws(()=>checkAnimations(bad))
  const deck=animPage(),id=textIds(deck)
  deck.pages[0].animations=[{target:id('要点一'),effect:'fly',trigger:'click',direction:'right',duration:.8}]
  const restored=parseMarkdown(markdown(deck))
  assert.deepEqual(restored.pages[0].animations,deck.pages[0].animations)
  deck.pages[0].body='别的正文'
  assert.match(layout(deck,0).errors.join(),/动画目标已不存在/)
  await assert.rejects(renderPptx(deck),/动画目标已变化|动画目标已不存在/)
  const table=fromCourse(page('<!-- _class: table -->\n|地区|销售额|\n|---|---|\n|华东|7450|\n'),'')
  const tableId=layout(table,0).items.find(i=>i.kind==='table').id
  table.pages[0].animations=[{target:tableId,effect:'wipe',direction:'left'}]
  const zip=await JSZip.loadAsync(await renderPptx(table))
  assert.match(await zip.file('ppt/slides/slide1.xml').async('string'),new RegExp('name="coach-'+tableId+'"'))
  // timingXml is deterministic and builds a two-group tree for click/click.
  const tree=timingXml([{spid:'2',effect:'appear',trigger:'click',duration:.5},{spid:'3',effect:'fade',trigger:'click',duration:.5}])
  assert.equal((tree.match(/delay="indefinite"/g)??[]).length,2)
  assert.equal((tree.match(/<p:bldP /g)??[]).length,2)
})

async function chartProbe(type,options={},table=multiTable){
  const deck=chartDeck(table,{type,...options})
  const {items,errors}=layout(deck,0)
  assert.deepEqual(errors,[])
  const chart=items.find(n=>n.kind==='chart')
  const zip=await JSZip.loadAsync(await renderPptx(deck))
  const xml=await zip.file(/^ppt\/charts\/chart\d+\.xml$/)[0].async('string')
  return {draw:drawables([chart]),xml}
}

test('饼图与环形图同步显示类别和一位小数占比，隐藏时不绘制标签',async()=>{
  const raw='|地区|人数|\n|---|---|\n|华东|1|\n|华南|2|'
  for(const type of ['pie','donut']){
    const {draw,xml}=await chartProbe(type,{colors:['000000','FFFFFF']},raw)
    for(const value of ['华东','华南','33.3%','66.7%'])assert.ok(draw.some(n=>n.value===value))
    assert.match(xml,/formatCode="0.0%"/)
    assert.match(xml,/firstSliceAng val="0"/)
    if(type==='donut'){
      for(const [i,value,color] of [[0,'33.3%','FFFFFF'],[1,'66.7%','000000']]){
        assert.equal(draw.find(n=>n.value===value).color,color)
        assert.ok(xml.match(/<c:dLbl>.*?<\/c:dLbl>/gs)[i].includes('a:srgbClr val="'+color+'"'))
      }
    }else assert.match(xml,/dLblPos val="outEnd"/)
    const hidden=await chartProbe(type,{labelPos:'none'},raw)
    assert.deepEqual(hidden.draw.filter(n=>n.kind==='text').map(n=>n.value),['人数'])
    assert.doesNotMatch(hidden.xml,/<c:show(?:Percent|CatName|Val) val="1"/)
  }
})

test('条形、柱状和堆积按系列宽度计算间距，原生图表保留零间距和深浅标签',async()=>{
  for(const type of ['column','bar','stacked']){
    const probe=gap=>chartProbe(type,{gap,labelPos:'ctr',colors:['000000','FFFFFF']})
    const a=await probe(0),b=await probe(200)
    const bar=draw=>draw.find(n=>n.kind==='rect'&&n.color==='000000'&&n.w!==14)
    const dim=type==='column'?'w':'h'
    assert.equal(Math.round(bar(a.draw)[dim]/bar(b.draw)[dim]),type==='stacked'?3:2)
    assert.match(a.xml,/<c:gapWidth val="0"/)
    assert.match(b.xml,/<c:gapWidth val="200"/)
    const series=a.xml.match(/<c:ser>.*?<\/c:ser>/gs)
    for(const [i,value,color] of [[0,'8','FFFFFF'],[1,'5','000000']]){
      const label=a.draw.find(n=>n.value===value)
      assert.equal(label.color,color)
      const shape=a.draw.filter(n=>n.kind==='rect'&&n.w!==14)[i]
      assert.ok(Math.abs(label.x+label.w/2-shape.x-shape.w/2)<.001)
      assert.ok(Math.abs(label.y+label.h/2-shape.y-shape.h/2)<.001)
      assert.ok(series[i].match(/<c:dLbls>.*?<\/c:dLbls>/s)[0].includes('a:srgbClr val="'+color+'"'))
    }
  }
})

test('四类直角坐标图同步切换网格线，折线路径与标记重合且不平滑',async()=>{
  for(const type of ['line','bar','column','stacked']){
    const {draw,xml}=await chartProbe(type,{grid:true})
    const off=await chartProbe(type,{grid:false})
    const grid=n=>n.kind==='rect'&&n.color==='D9D9D9'
    assert.ok(draw.filter(grid).length>2)
    assert.ok(!off.draw.some(grid))
    assert.match(xml,/<c:majorGridlines>/)
    assert.doesNotMatch(off.xml,/<c:majorGridlines>/)
    if(type!=='line')continue
    assert.match(xml,/<c:smooth val="0"/)
    assert.doesNotMatch(xml,/<c:smooth val="1"/)
    for(const line of draw.filter(n=>n.path)){
      const markers=draw.filter(n=>n.shape==='circle'&&n.color===line.color)
      line.path.forEach((p,i)=>{
        assert.equal(line.x+p.x,markers[i].x+markers[i].w/2)
        assert.equal(line.y+p.y,markers[i].y+markers[i].h/2)
      })
    }
  }
})

test('柱状图标签从外侧切换到条内和居中，导出与预览位置一致',async()=>{
  for(const labelPos of ['outEnd','inEnd','ctr','none']){
    const {draw,xml}=await chartProbe('column',{labelPos})
    const bar=draw.find(n=>n.kind==='rect'&&n.w!==14)
    const label=draw.find(n=>n.value==='8')
    if(labelPos==='none'){
      assert.equal(label,undefined)
      assert.doesNotMatch(xml,/<c:showVal val="1"/)
      continue
    }
    assert.ok(xml.includes('<c:dLblPos val="'+labelPos+'"'))
    const cy=label.y+label.h/2
    if(labelPos==='ctr')assert.ok(Math.abs(cy-bar.y-bar.h/2)<.001)
    else if(labelPos==='inEnd')assert.ok(cy>bar.y&&cy<bar.y+bar.h/2)
    else assert.ok(cy<bar.y)
  }
})

test('密集折线和小扇区自动避让，保留原生数值和隐藏设置',async()=>{
  const near='|季度|甲|乙|\n|---|---|---|\n|一|100|100|\n|二|88|89|\n|三|111|111|'
  const small='|类别|值|\n|---|---|\n|样本甲|95|\n|样本乙|2|\n|样本丙|2|\n|样本丁|1|'
  const overlaps=(table,options)=>layout(chartDeck(table,options),0).findings.some(f=>f.code==='CHART_LABEL_OVERLAP')
  for(const type of ['line','pie','donut']){
    const table=type==='line'?near:small
    assert.ok(!overlaps(table,{type}))
    const {xml,draw}=await chartProbe(type,{},table)
    const hidden=await chartProbe(type,{labelPos:'none'},table)
    assert.doesNotMatch(hidden.xml,/<c:manualLayout>|<c:showLeaderLines val="1"/)
    if(type==='line'){
      assert.equal(draw.filter(n=>n.value==='100').length,2)
      assert.equal((xml.match(/<c:dLblPos val="b"/g)??[]).length,3)
      for(const point of xml.match(/<c:dLbl>.*?<\/c:dLbl>/gs)){
        for(const flag of ['showLegendKey','showCatName','showSerName'])assert.ok(point.includes('<c:'+flag+' val="0"'))
      }
      assert.doesNotMatch(xml,/<c:dLbl><c:idx[^>]+><c:delete/)
    }else{
      assert.equal(draw.filter(n=>n.path&&!n.solid).length,4)
      assert.equal(draw.filter(n=>n.value==='2.0%').length,2)
      assert.equal((xml.match(/<c:manualLayout>/g)??[]).length,4)
      assert.match(xml,/<c:showLeaderLines val="1"/)
      assert.match(xml,/<c:v>95<\/c:v>/)
    }
    assert.ok(!overlaps(table,{type,labelPos:'none'}))
  }
  for(const type of ['bar','column','line','stacked'])assert.ok(!overlaps(multiTable,{type}))
})

test('折线同点过密时保留每个数据点，提示精简标签数量',async()=>{
  const raw='|时间|甲|乙|丙|丁|戊|\n|---|---|---|---|---|---|\n|初期|8|8|8|8|8|\n|中期|9|9|9|9|9|'
  const deck=chartDeck(raw,{type:'line'})
  const finding=layout(deck,0).findings.find(f=>f.code==='CHART_LABEL_DENSITY')
  assert.ok(finding?.actual>0)
  const {xml,draw}=await chartProbe('line',{},raw)
  assert.equal(draw.filter(n=>n.shape==='circle').length,10)
  assert.equal((xml.match(/<c:dLbl><c:idx[^>]+><c:delete val="1"/g)??[]).length,finding.actual)
  assert.equal((xml.match(/<c:ser>/g)??[]).length,5)
})

function stressTable(rows,count,long=false){
  const names=Array.from({length:count},(_,i)=>'长期干旱胁迫处理实验组第'+(i+1)+'组')
  const values=Array.from({length:rows},(_,r)=>[
    (long?r%2?'Carex pseudocyperus subsp. pseudocyperus ':'亚热带常绿阔叶林长期干旱胁迫实验样地编号':'组')+(r+1),
    ...names.map((_,j)=>10000+r*50+j)])
  return [['类别',...names],Array(count+1).fill('---'),...values].map(row=>'|'+row.join('|')+'|').join('\n')
}

test('长名称保留完整对照，六种图表的测试样例不低于 10.5 磅',async()=>{
  for(const [type,n] of [['bar',4],['column',8],['line',20],['pie',6],['donut',6],['stacked',10]]){
    const deck=chartDeck(stressTable(n,1,true),{type})
    const sh=layout(deck,0)
    const chart=sh.items.find(item=>item.kind==='chart')
    const text=drawables([chart]).filter(t=>t.kind==='text')
    assert.ok(text.every(t=>t.size>=14),type)
    assert.ok(chart.labels.every(v=>text.some(t=>t.value===v)),type)
    assert.ok(!sh.findings.some(f=>f.code==='CHART_LABEL_OVERLAP'),type)
    if(type==='line'){
      const xml=await xmlOf(deck)
      for(const label of chart.labels)assert.ok(xml.includes(label))
    }
  }
})

test('多系列精简标签仍覆盖每个系列，原生标签数量与预览一致',async()=>{
  for(const [type,n,k] of [['bar',10,8],['column',10,8],['stacked',10,8],['line',20,8],['line',8,4],['column',5,3]]){
    const raw=stressTable(n,k)
    const {draw,xml}=await chartProbe(type,{},raw)
    const findings=layout(chartDeck(raw,{type}),0).findings
    assert.ok(!findings.some(f=>['CHART_LABEL_OVERLAP','CHART_SERIES_UNLABELED','CHART_TEXT_SMALL'].includes(f.code)),type)
    const series=xml.match(/<c:ser>.*?<\/c:ser>/gs)
    assert.equal(series.length,k)
    const counts=series.map((s,j)=>{
      const count=n-(s.match(/<c:delete val="1"/g)??[]).length
      assert.ok(count>0,type+' series '+j)
      assert.equal(draw.filter(t=>t.kind==='text'&&Number(t.value)%50===j&&Number(t.value)>=10000).length,count)
      return count
    })
    if(type==='line')assert.ok(Math.max(...counts)-Math.min(...counts)<=1)
    if(k===8){
      assert.ok(new Set(draw.filter(t=>t.kind==='text'&&t.value.startsWith('长期')).map(t=>t.y)).size>1)
      assert.ok(!draw.some(t=>t.value?.includes(' / ')))
    }
  }
})

test('超长类别对照按单词和汉字换行，保留末尾的样地编号',()=>{
  const label='高山湿地不同水分梯度下长期连续监测的群落物种组成与土壤微生物多样性试验区样地编号-Z99'
  const deck=chartDeck('|类别|个数|\n|---|---|\n|'+label+'|1|\n|对照|2|',{type:'column'})
  const sheet=layout(deck,0)
  const text=drawables(sheet.items.filter(i=>i.kind==='chart')).filter(i=>i.kind==='text'&&!i.align)
  assert.ok(text.length>2)
  assert.ok(text.map(t=>t.value).join('').includes(label))
  assert.ok(text.every(t=>t.size>=14))
  assert.ok(!sheet.findings.some(f=>f.code==='CHART_LABEL_OVERLAP'))
})

test('小数精度与原生格式同步，手动舍入丢失数据时提醒',async()=>{
  const raw='|类型|数值|\n|---|---|\n|甲|0.00034|\n|乙|0.00049|'
  const {draw,xml}=await chartProbe('column',{},raw)
  for(const value of ['0.00034','0.00049'])assert.ok(draw.some(n=>n.value===value))
  assert.ok(xml.includes('formatCode="0.#####"'))
  assert.ok(xml.includes('<c:v>0.00034</c:v>'))
  assert.equal(formatValue(.00034,'scientific',2),'3.40E-04')
  assert.equal(formatValue(.00034,'percent',3),'0.034%')
  assert.throws(()=>checkChart({digits:11}))
  assert.ok(layout(chartDeck(raw,{type:'column',digits:2}),0).findings.some(f=>f.code==='CHART_PRECISION'))
  for(const type of ['pie','donut']){
    const deck=chartDeck(raw.replace(/0\.000\d+/g,'0'),{type})
    assert.match(layout(deck,0).errors.join(),/合计为零/)
    await assert.rejects(renderPptx(deck))
  }
})

test('原生图表分步与编号说明同步',async()=>{
  for(const [build,count] of [['series',2],['category',8]]){
    const deck=chartDeck(stressTable(8,2,true),{type:'column'})
    const target=layout(deck,0).items.find(n=>n.kind==='chart').id
    deck.pages[0].animations=[{target,effect:'fade',trigger:'click',build}]
    const xml=await xmlOf(deck)
    assert.ok(xml.includes('<a:bldChart bld="'+build+'"'))
    for(let i=0;i<count;i++)assert.ok(xml.includes(build+'Idx="'+i+'"'))
    assert.equal(xml.match(/nodeType="clickEffect"/g)?.length,count)
    assert.equal(xml.match(/nodeType="withEffect"/g)?.length,16)
  }
})

test('强调动画支持延迟与重复，超出范围拒绝',()=>{
  for(const effect of ['spin','pulse','blink']){
    const [a]=checkAnimations([{target:'text-a-0',effect,repeat:3,delay:.2}])
    const xml=timingXml([{...a,spid:'4',duration:.6}])
    if(effect!=='spin'){
      assert.match(xml,/<p:cBhvr><p:cTn [^>]*dur="300" autoRev="1" fill="remove"/)
      assert.doesNotMatch(xml,/presetClass="emph"[^>]*autoRev/)
    }
    for(const part of ['presetClass="emph"','repeatCount="3000"','delay="200"'])assert.ok(xml.includes(part))
  }
  for(const bad of [{delay:-1},{repeat:21},{repeat:1.5},{build:'bad'}])
    assert.throws(()=>checkAnimations([{target:'text-a-0',effect:'fade',...bad}]))
})

test('手动预览每次只推进一个系列，取消时清理所有动画',async()=>{
  const log=[]
  const nodes=[0,1].map(i=>({style:{},getAttribute:()=>String(i),animate:()=>({
    pause(){},set currentTime(t){assert.ok(t<0)},play(){log.push(i)},finish(){log.push('finish'+i)},cancel(){log.push('cancel'+i)},finished:Promise.resolve()
  })}))
  const run=runPreviewAnimations({querySelectorAll:()=>nodes},[{target:'chart-a',effect:'fade',build:'series'}],true)
  assert.deepEqual(log,[])
  run.next()
  assert.deepEqual(log,[0])
  run.next()
  await run.finished
  run.cancel()
  assert.deepEqual(log,[0,'finish0',1,'cancel0','cancel1'])
})

test('透明双帧 GIF 原样写入 PPTX，复用同一媒体文件',async()=>{
  const sharp=(await import('sharp')).default
  const bytes=await sharp(Buffer.from([255,0,0,255,0,0,0,0,0,0,0,0,0,255,0,255]),
    {raw:{width:2,height:2,channels:4,pageHeight:1}}).gif({delay:[100,200],loop:0}).toBuffer()
  const meta=await sharp(bytes,{animated:true}).metadata()
  assert.equal(meta.pages,2)
  assert.ok(meta.hasAlpha)
  const deck=fromCourse(page('![](assets/icon.gif)','plate'),'')
  deck.assets={'assets/icon.gif':{ratio:2,data:'data:image/gif;base64,'+bytes.toString('base64')}}
  deck.pages.push({...deck.pages[0],id:'gif-copy'})
  const saved=parseBackup(JSON.stringify(deck))
  const zip=await JSZip.loadAsync(await renderPptx(saved))
  const files=zip.file(/^ppt\/media\/.*\.gif$/)
  assert.equal(files.length,1)
  assert.deepEqual(await files[0].async('nodebuffer'),bytes)
  assert.ok((await zip.file('ppt/slides/_rels/slide2.xml.rels').async('string')).includes(files[0].name.split('/').pop()))
  deck.assets['assets/icon.gif'].data='data:image/gif;base64,AAAA'
  assert.throws(()=>parseBackup(JSON.stringify(deck)))
})

test('组合动画按入场、强调、退出往返，同步导出累积等待时间',async()=>{
  const deck=animPage(),target=textIds(deck)('要点一')
  const list=checkAnimations([{target,effect:'fade',delay:.2},{target,effect:'spin',trigger:'after',repeat:2},
    {target,effect:'fadeOut',trigger:'after'}])
  deck.pages[0].animations=list
  assert.deepEqual(parseMarkdown(markdown(deck)).pages[0].animations,list)
  assert.deepEqual(timeline(list).map(t=>t.start),[200,700,1700])
  const xml=await xmlOf(deck)
  assert.deepEqual([...xml.matchAll(/presetClass="(entr|emph|exit)"/g)].map(m=>m[1]),['entr','emph','exit'])
  assert.equal(xml.match(/<p:cTn [^>]*presetID=[^>]*grpId=/g)?.length,1)
  assert.ok(xml.includes('delay="1700"')&&xml.includes('val="hidden"'))
  assert.throws(()=>checkAnimations(list.slice().reverse()))
  const times=timeline([{...list[0],build:'series'}, {...list[1],trigger:'with'}, list[2]],()=>2)
  assert.deepEqual(times.map(t=>[t.group,t.start]),[[1,200],[2,200],[2,0],[2,1000]])
})

test('同一元素可连续强调，退出后不可追加效果，方向只对定向效果开放',()=>{
  const make=(...effects)=>effects.map(effect=>({target:'image-icon',effect,trigger:'after'}))
  const sequence=checkAnimations(make('fly','pulse','spin','pulse','wipeOut'))
  assert.deepEqual(timeline(sequence).map(a=>a.start),[0,500,1000,1500,2000])
  for(const effects of [['fade','fly'],['fadeOut','spin'],['flyOut','disappear']])
    assert.throws(()=>checkAnimations(make(...effects)))
  for(const effect of ['flyOut','wipeOut'])assert.equal(checkAnimations([{...make(effect)[0],direction:'right'}])[0].direction,'right')
  assert.throws(()=>checkAnimations([{...make('zoomOut')[0],direction:'left'}]))
})
