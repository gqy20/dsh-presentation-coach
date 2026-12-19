import {blank,fromCourse,type Deck,type Page} from '../studio/model'
import {layout} from '../studio/layout'
import type {AnimationEffect} from '../studio/animations'

export function demos():Deck[]{
  const charts:Deck={name:'图书馆的四季 · 动态图表',theme:'jade',footer:'page',pages:[]}
  const motion:Deck={name:'一粒种子的旅程 · 组合动画',theme:'indigo',footer:'page',pages:[]}
  const cover=(title:string,body:string)=>({...blank(title,'cover'),body})
  charts.pages.push(cover('图书馆的四季','季度借阅与活动观察 · 模拟数据'))
  const topics=[
    ['谁借走了最多的书？','借阅量（册）','文学|830|960','科学|620|810','历史|510|560'],
    ['暑期借阅迎来高峰','月借阅量（册）','六月|480|530','七月|650|790','八月|720|900','九月|540|630'],
    ['社区分馆的读者增长更快','新增读者（人）','中心馆|212|230','社区分馆|126|195','流动书车|92|113'],
    ['晚间读者更偏爱电子书','夜间借阅（册）','电子书|320|520','纸质书|270|295'],
    ['周末到馆人数翻倍了吗？','日均到馆（人）','工作日|285|310','周末|522|660'],
    ['亲子阅读活动最受欢迎','活动报名（人）','亲子阅读|105|140','读书会|76|83','科普讲堂|64|97'],
    ['秋季延时开放后还有多少读者？','晚间到馆（人）','九月|62|130','十月|70|151','十一月|56|113'],
    ['下一季，该给哪一类书增加预算？','预约等待（天）','文学|7|9','科学|8|15','历史|5|4']
  ]
  topics.forEach(([title,unit,...rows],i)=>{
    const source='<!-- L2-P04 S0 reference | 1min | 来源: 模拟数据 -->\n## '+(i+1)+'.1 '+title+
      '\n<!-- _class: chart -->\n|'+unit+'|去年|今年|\n|---|---|---|\n'+rows.map(row=>'|'+row+'|').join('\n')
    const page=fromCourse(source,'').pages[0]
    page.id=crypto.randomUUID()
    page.chart={type:i===1||i===6?'line':i%2?'column':'bar'}
    page.notes='先展示去年，再对比今年。请观众指出变化最大的类别。'
    charts.pages.push(page)
  })
  charts.pages.push({...blank('下一季的三个试点'),body:'科学类图书增加复本\n暑期延长开放时间\n周末加开亲子阅读场次'})
  charts.pages.slice(1,-1).forEach((page,i)=>{
    const target=layout(charts,i+1).items.find(item=>item.kind==='chart')!.id!
    page.animations=[{target,effect:i%2?'wipe':'fade',build:i%3===2?'category':'series',trigger:'click',duration:.65}]
  })
  motion.pages.push(cover('一粒种子的旅程','从萌发到传播 · 点击逐步演示'))
  const stages:[string,string,AnimationEffect,AnimationEffect,AnimationEffect,Page['effect']][]=[
    ['休眠','种皮保护胚|储备养分|等待适宜的环境','appear','pulse','disappear','fade'],
    ['吸水','种子吸水膨胀|种皮开裂|代谢逐渐活跃','fade','blink','fadeOut','push-l'],
    ['萌发','胚根先突破种皮|向下扎根|吸收水分','fly','pulse','flyOut','wipe-r'],
    ['出土','幼芽向上伸展|子叶展开|第一片真叶出现','wipe','blink','wipeOut','fade'],
    ['生长','叶片截获光能|根系吸收水分|茎连接根和叶','zoom','pulse','zoomOut','push-l'],
    ['开花','花粉传到柱头|完成受精|胚珠发育成种子','fade','spin','fadeOut','cut'],
    ['传播','风带走轻巧的种子|动物搬运果实|新的旅程开始','fly','pulse','flyOut','fade']
  ]
  for(const [title,lines,enter,emphasis,exit,effect] of stages){
    const page:Page={...blank(title),body:lines.split('|').join('\n'),effect,notes:'单击呈现过程，再次单击强调重点，最后单击退出。'}
    motion.pages.push(page)
    const items=layout(motion,motion.pages.length-1).items
    const targets=page.body.split('\n').map(line=>items.find(item=>item.kind==='text'&&item.value===line)!.id!)
    page.animations=[
      ...targets.map((target,i)=>({target,effect:enter,trigger:(['click','with','after'] as const)[i],duration:.7})),
      {target:targets[1],effect:emphasis,trigger:'click',duration:1},
      ...targets.map((target,i)=>({target,effect:exit,trigger:i?'with' as const:'click' as const,duration:.6}))
    ]
  }
  return [charts,motion]
}
