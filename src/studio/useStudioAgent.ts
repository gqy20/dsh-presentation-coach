import {preflight} from './preflight'
import {reviewPixels} from './visual-review'
import {prepareFormulas} from './math-client'
import {useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react'
import type {Report} from '../workspace/storage'
import {useConversation,type Quotes,type Session} from './Conversation'
import {acknowledge} from './launch'
import {CoachError} from '../issues'
import {applyBatch,type Access} from './batch'
import {picture,type OutputFormat} from './actions'
import {clipData} from './clips'
import {elementReport,styleReport,imageReport} from './quality'
import {standardize} from './consistency'
import {operationLabels} from './design-operations'
import {choicePage} from './design-comparison'
import {useDesignPreferences} from '../workspace/design-preferences-client'
import {layout} from './layout'
import {reconcile} from './reconcile'
import {measured} from './performance'
import {feedback,suggestions} from './rehearsal'
import {rehearsalAudit} from './rehearsal-audit'
import {storyAudit} from './story-audit'
import {viewingReview} from './viewing'
import {textOf,uid,footerOf,sectionPattern,themes,footers,continuation,checkedPage,changePage,type Deck} from './model'
import type {Grant,LinkControl} from './Scope'
import {visualRevisions} from './visual-revision'
import {message,type DraftState} from './useProjectDraft'

export type Proposal={deck:Deck;index:number;count:number;reason:string;detail?:string;native?:boolean;batch?:number[];followId?:string;traceId?:string;taskId?:string;canWrite?:()=>boolean
  alternatives?:{label:string;png:string;deck:Deck}[];picking?:boolean}
type AgentOptions={
  cloud?:(action:'status'|'check'|'sync',canAccess:()=>boolean)=>Promise<string>
  quotes:Quotes
  linkControl:LinkControl
  session?:Session;report?:Report;autoApply?:string;feedbackEnabled?:boolean;busy:boolean;tab:string
  idx:number;sections:string[];grant:Grant;scopeNow:RefObject<Grant>;proposal?:Proposal
  preview:(proposal:Proposal)=>void;output:(format:OutputFormat,agent:boolean,traceId?:string)=>Promise<string>
  saveNative:(proposal:Proposal,automatic:boolean)=>Promise<number>
}
export function useStudioAgent(state:DraftState,options:AgentOptions){
  const {p,current,live,directory,incoming,syncError,pendingSave,fail}=state
  const {session,report,autoApply,feedbackEnabled,busy,tab,idx,sections,grant,scopeNow,proposal,preview,output,saveNative}=options
  const draft=p.draft,page=draft.pages[idx]
  const [compare,setCompare]=useState<'prior'|'next'|'both'>('next')
  const [generation,reset]=useState(0)
  const autoNow=useRef(autoApply)
  autoNow.current=autoApply
  const revision=useMemo(()=>uid(),[draft,generation,grant])
  const previousVisuals=useRef<ReturnType<typeof visualRevisions>|undefined>(undefined)
  const visuals=useMemo(()=>visualRevisions(draft,previousVisuals.current),[draft])
  useLayoutEffect(()=>{previousVisuals.current=visuals},[visuals])
  const snapshots=useMemo(()=>grant.scope==='page'?undefined:draft.pages.flatMap((item,index)=>
    grant.scope==='all'||grant.ids?.includes(item.id)?[{...textOf(item),number:index+1,section:sections[index],sectionName:item.sectionName,pageId:item.id,visualRevision:visuals.get(item.id)?.revision,
      clip:item.clip,course:item.course,canvas:item.canvas,source:item.source,hasPicture:!!item.canvas?.items.some(n=>n.kind==='image')||!!item.picture||!!item.course?.images.some(image=>image.role==='figure')}]:[]),[draft,grant,sections,visuals])
  const selectedIndex=proposal?.native?proposal.index:
    grant.scope==='selected'&&!grant.ids?.includes(page.id)&&snapshots?.length?snapshots[0].number-1:idx
  const active=draft.pages[selectedIndex]
  const visiblePage=useRef(page.id)
  visiblePage.current=page.id
  const access:Access={scope:grant.scope,numbers:snapshots?.map(row=>row.number)??[selectedIndex+1]}
  const personalDesign=useDesignPreferences()
  const binding=useConversation(session,{
    personalDesign,
    cloudEnabled:!!options.cloud,
    references:options.quotes.references,scope:grant.scope,snapshots,design:draft.design,theme:draft.theme,footer:footerOf(draft),sectionName:active.sectionName,
    project:p.id,revision,pageId:active.id,visualRevision:visuals.get(active.id)?.revision,readOnly:grant.readOnly,index:selectedIndex,total:draft.pages.length,section:sections[selectedIndex],
    name:draft.name,page:textOf(active),clip:active.clip,course:active.course,canvas:active.canvas,hasPicture:!!active.canvas?.items.some(n=>n.kind==='image')||!!active.picture||!!active.course?.images.some(item=>item.role==='figure'),source:active.source,autoApply:grant.readOnly?undefined:autoApply,feedback:feedbackEnabled,
    candidate:proposal?.native?proposal.deck.pages.slice(proposal.index,proposal.index+proposal.count).map(textOf):undefined,
    remarks:tab==='review'?feedback(report,p.id,active.id).slice(-6).map(l=>[l.text,l.question,...suggestions([l]).map(c=>c.text)].filter(Boolean).join(' · ')).join('\n'):undefined
  },busy||!!incoming||!!syncError||pendingSave||!!proposal?.batch||!!(proposal&&!proposal.native)||!access.numbers.length||!sectionPattern.test(sections[selectedIndex]),answer=>{
    const canRead=():boolean=>binding.allowed.current&&live.current&&scopeNow.current===grant&&current.current===p&&
      (grant.scope!=='page'||visiblePage.current===answer.pageId)
    const canWrite=():boolean=>canRead()&&!grant.readOnly
    if(answer.cloud){
      const action=answer.cloud
      if(!answer.receipt||!session)return
      void acknowledge(session.sessionId,answer.receipt,async()=>{
        const canAccess=()=>canRead()&&answer.project===p.id&&answer.revision===revision&&
          grant.scope==='all'&&answer.access?.scope==='all'&&!busy&&!pendingSave&&!proposal&&!incoming&&!syncError&&
          (action==='status'||action==='check'||action==='sync'&&canWrite()&&!!autoApply&&answer.autoApply===autoApply&&autoNow.current===autoApply)
        if(!canAccess()||!options.cloud)throw new CoachError('SCOPE_CHANGED','请核对整稿授权和保存状态',{next:'stop'})
        try{return await options.cloud(action,canAccess)}
        catch{throw new CoachError('CLOUD_FAILED','请在设置中检查坚果云连接和当前项目状态',{next:'check_status'})}
      }).catch(()=>fail('无法发送坚果云回执，请核对同步状态'))
      return
    }
    if(answer.batch&&answer.receipt&&session){
      void acknowledge(session.sessionId,answer.receipt,async()=>{
        if(!binding.allowed.current||grant.readOnly&&!answer.auditPages&&!answer.format&&answer.previewPage===undefined)
          throw new CoachError('SCOPE_CHANGED','项目关联已解除或当前只允许查看',{next:'stop'})
        if(answer.project!==p.id||answer.revision!==revision||!canRead()||busy||pendingSave||proposal||
           answer.access?.scope!==access.scope||answer.access.numbers.join()!==access.numbers.join()||
           !access.numbers.includes(answer.index+1)||draft.pages[answer.index]?.id!==answer.pageId)
          throw new CoachError('REVISION_CONFLICT','项目、版本或授权范围已变化，请读取最新版本',{next:'read'})
        if(answer.auditPages){
          const pages=answer.auditPages
          if(pages.some(n=>access.scope==='page'?n!==answer.index+1:!access.numbers.includes(n)))throw Error('页面未授权')
          if(answer.auditFormat){
            const numbers=[...pages].sort((a,b)=>a-b)
            if(answer.story||answer.rehearsal||answer.viewing){
              if(answer.story||answer.viewing)await prepareFormulas(draft)
              if(!canRead())throw Error('检查授权已改变')
              const sheets=answer.story||answer.viewing?numbers.map(n=>layout(draft,n-1,sections[n-1])):[]
              const story=answer.story?storyAudit(draft,sheets,numbers):undefined
              const config=answer.viewing
              const viewing=config?{config,note:'按 16:9 字框和线宽估算，截图内文字及实机效果需目检。',pages:sheets.flatMap((sheet,i)=>draft.pages[numbers[i]-1].hidden?[]:[{number:numbers[i],...viewingReview(sheet,config)}])}:undefined
              const original=answer.rehearsal&&report?.studio?.project===p.id?p.versions.find(v=>v.id===report.studio?.version)?.deck:undefined
              const rehearsal=answer.rehearsal?rehearsalAudit(draft,p.id,report,numbers,original):undefined
              if(!canRead())throw Error('检查授权已改变')
              return JSON.stringify({numbers,story,rehearsal,viewing})
            }
            await prepareFormulas(draft)
            if(!canRead())throw Error('检查授权已改变')
            const sheets=numbers.map(n=>layout(draft,n-1,sections[n-1]))
            for(const [i,sheet] of sheets.entries()){
              await reviewPixels(numbers[i],sheet)
              if(!canRead())throw Error('检查授权已改变')
            }
            const audit=preflight(draft,sheets,answer.auditFormat,undefined,numbers)
            const {issues,changed}=standardize(draft,{pages:numbers})
            return JSON.stringify({...audit,format:answer.auditFormat,numbers,totalIssues:audit.issues.length,
              consistency:{count:issues.length,fixablePages:changed,issues:issues.slice(0,40),truncated:issues.length>40},
              issues:audit.issues.slice(0,50),truncated:audit.issues.length>50,playbackVerified:false})
          }
          return JSON.stringify(styleReport(pages,i=>layout(draft,i,sections[i])))
        }
        if(answer.format){
          if(access.scope!=='all')throw Error('需要整份项目授权')
          return output(answer.format,true,answer.traceId)
        }
        if(answer.previewPage!==undefined&&(access.scope==='page'?answer.previewPage!==answer.index+1:!access.numbers.includes(answer.previewPage)))throw Error('页面未授权')
        const imported:NonNullable<Deck['assets']>=Object.create(null)
        if(answer.media)await measured('media',async()=>{for(const [ref,bytes] of Object.entries(answer.media!)){
          if(!canRead())throw Error('素材授权已改变')
          if(!bytes)throw Error('没有找到配图')
          if(/\.mp[34]$/i.test(ref)){imported[ref]=clipData(ref,bytes);continue}
          const type=/\.gif$/i.test(ref)?'image/gif':/\.png$/i.test(ref)?'image/png':/\.svg$/i.test(ref)?'image/svg+xml':'image/jpeg'
          imported[ref]=await picture(new File([Uint8Array.from(atob(bytes),char=>char.charCodeAt(0))],ref,{type}),1800)
        }},p.id,draft,answer.traceId)
        if(!canRead()||autoNow.current!==autoApply)throw new CoachError('REVISION_CONFLICT','项目或权限已变化，请读取最新版本',{next:'read'})
        const buildCandidate=(batch=answer.batch!)=>applyBatch(draft,batch,access.scope==='page'?{scope:'page',numbers:[answer.index+1]}:access,answer.media?imported:undefined)
        if(answer.choices){
          const number=choicePage(answer.choices[0]?.batch??{})
          if(!number||!access.numbers.includes(number)||![2,3].includes(answer.choices.length)||!canWrite())throw Error('请核对选稿范围')
          const {pagePreview}=await import('./agent-preview')
          const alternatives:NonNullable<Proposal['alternatives']>=[]
          for(const {label,batch} of answer.choices){
            if(!canWrite()||choicePage(batch)!==number)throw Error('选稿页面或权限已变化')
            const {deck}=buildCandidate(batch)
            await prepareFormulas(deck)
            const {sheet,png}=await pagePreview(deck,number,canWrite)
            if(sheet.errors.length||sheet.mathPending)throw Error('候选排版尚未通过检查，请重新预览')
            if(alternatives.some(item=>item.png===png))throw Error('方案画面相同，请调整构图后重新预览')
            alternatives.push({deck,label,png})
          }
          if(!canWrite())throw Error('选稿授权已变化')
          setCompare('both')
          preview({deck:draft,index:number-1,count:1,native:true,batch:[number-1],reason:'方案对比',alternatives,picking:true,
            followId:draft.pages[number-1].id,canWrite,traceId:answer.traceId,taskId:answer.taskId})
          return JSON.stringify({state:'pending',number,choices:alternatives.map(a=>a.label),next:'wait_user',message:'请在右栏选择方案并接受修改。尚未保存。'})
        }
        if(answer.previewPage!==undefined){
          const built=Object.keys(answer.batch!).length?buildCandidate():undefined
          const checked=built?.standardized??(built&&access.scope==='all'&&['design','theme','footer','template','renumber','name'].some(key=>Object.hasOwn(answer.batch!,key))?access.numbers:answer.batch?.updates?.map(row=>row.number))
          const candidate=built?.deck??draft
          await prepareFormulas(candidate)
          if(!canRead())throw Error('预览授权已改变')
          if(answer.elementOffset!==undefined)return JSON.stringify(elementReport(layout(candidate,answer.previewPage-1).items,candidate.pages[answer.previewPage-1].animations??[],answer.elementOffset))
          const {overview,pagePreview}=await import('./agent-preview')
          if(answer.grid){
            const {numbers,columns}=answer.grid
            if(!Array.isArray(numbers)||!numbers.length||new Set(numbers).size!==numbers.length||numbers.some(n=>!access.numbers.includes(n))||!Number.isInteger(columns)||columns<1||columns>8)throw Error('预览范围无效')
            const result=await measured('batch.layout',()=>overview(candidate,numbers,columns,canRead),p.id,candidate,answer.traceId)
            if(!canRead())throw Error('预览授权已改变')
            return JSON.stringify({...result,checked})
          }
          const n=answer.previewPage
          const {sheet,png,cacheHits,review}=await measured('batch.layout',()=>pagePreview(candidate,n,canRead,answer.review),p.id,candidate,answer.traceId)
          const counts=new Map<string,number>()
          const boxes=answer.compact?undefined:sheet.items.slice(0,60).map(({kind,role,x,y,w,h})=>{
            const n=role?(counts.get(role)??0)+1:0
            if(role)counts.set(role,n)
            return [kind,...[x,y,w,h].map(Math.round),...(role?[role,n]:[])]
          })
          if(!canRead())throw Error('预览授权已改变')
          const tables=sheet.items.flatMap(t=>t.kind==='table'?[{widthPercent:Math.round(t.w/12.8),columnsPx:t.widths.map(Math.round),rowsPt:t.heights.map(h=>Math.round(h*.75)),fontPt:t.cells[0][0].size*.75,score:t.score}]:[])
          const {aliases,stale,invalid}=sheet.adjustments
          const saved=candidate.pages[answer.previewPage-1].adjustments
          const manual=answer.compact?undefined:{ids:sheet.items.slice(0,60).map(item=>item.id),
            ...(saved&&{styles:Object.entries(saved).map(([id,s])=>[aliases.get(id)??id,s])}),stale,invalid}
          return JSON.stringify({png,review,cacheHits,boxes,manual,totalElements:sheet.items.length,totalFindings:sheet.findings.length,checked,figures:imageReport(sheet.items),findings:sheet.findings.slice(0,12),...(tables.length&&{tables}),errors:sheet.errors,warnings:sheet.warnings})
        }
        const {deck,followId,standardized}=await measured('batch',async()=>buildCandidate(),p.id,draft,answer.traceId)
        const allPages=JSON.stringify(draft.design)!==JSON.stringify(deck.design)||draft.name!==deck.name||draft.theme!==deck.theme||draft.footer!==deck.footer||draft.pages.length!==deck.pages.length
        const batch=Array.from({length:Math.max(deck.pages.length,draft.pages.length)},(_,index)=>index)
          .filter(index=>allPages||draft.pages[index]!==deck.pages[index])
        if(!batch.length)throw new CoachError('NO_CHANGE',standardized?'没有可安全统一的项目，请查看 audit 的 consistency 结果':'本次提交没有变化，请修正后重提',{next:'correct'})
        const op=answer.batch!
        const styleLabel=op.restyle?.reference?`参考第 ${op.restyle.reference} 页`:op.restyle?.operation?operationLabels[op.restyle.operation]:op.restyle?.palette?'调整配色':op.restyle?'调整文字样式':op.transform?'调整元素位置与大小':op.standardize?'统一排版':undefined
        const detail=[draft.name!==deck.name&&'项目名 · '+deck.name,draft.theme!==deck.theme&&'主题 · '+themes[deck.theme],
          JSON.stringify(draft.design)!==JSON.stringify(deck.design)&&'科研排版',draft.footer!==deck.footer&&'页脚 · '+footers[footerOf(deck)],answer.batch!.insert?.length&&'新增 '+answer.batch!.insert.length+' 页',
          answer.batch!.delete?.length&&'删除原第 '+answer.batch!.delete.join('、')+' 页',answer.batch!.order&&'调整顺序',
          standardized&&styleLabel&&styleLabel+' · 第 '+standardized.join('、')+' 页',answer.batch!.updates?.length&&'改写原第 '+answer.batch!.updates.map(item=>item.number).join('、')+' 页'].filter(Boolean).join('　')
        if(!canWrite())throw new CoachError('SCOPE_CHANGED','当前项目不可修改',{next:'stop'})
        const labels=[styleLabel,
          op.renumber&&'重排节号',op.order&&'调整页序',op.insert?.length&&'新增页面',op.delete?.length&&'删除页面',
          op.updates?.some(u=>u.section!==undefined||u.sectionName!==undefined)&&'调整分节',
          op.updates?.some(u=>u.images||u.imageFrom||u.clip!==undefined)&&'更新素材',
          op.updates?.some(u=>u.elements||u.canvas)&&'编辑画布',op.updates?.some(u=>u.notes!==undefined)&&'修改讲稿',
          op.theme&&'更换主题',op.template&&'切换模板',op.design&&'调整全稿设计'].filter(Boolean)
        const reason=labels.length?labels.slice(0,2).join('、')+' · '+batch.length+' 页':'批量改稿 · '+batch.length+' 页'
        const result:Proposal={deck,index:0,count:deck.pages.length,reason,native:true,batch,detail,followId,traceId:answer.traceId,taskId:answer.taskId,canWrite}
        if(autoApply&&answer.autoApply===autoApply){
          const undoSteps=await saveNative(result,true)
          if(directory.current&&directory.current.deck!==result.deck)return JSON.stringify({state:'saved',name:deck.name,total:deck.pages.length,sync:'paused',message:'仅已保存到本机，源稿目录同步暂停，请在右栏处理。'})
          return JSON.stringify({state:'saved',name:deck.name,total:deck.pages.length,updated:standardized??answer.batch!.updates?.filter(row=>batch.includes(row.number-1)).map(row=>row.number),
            changedPages:batch.map(i=>i+1).filter(n=>n<=deck.pages.length&&(access.scope==='all'||access.numbers.includes(n))),
            inserted:answer.batch!.insert?.length,removed:answer.batch!.delete,undo:true,undoSteps,
            message:undoSteps>1?`已保存，可一次撤销本任务连续的 ${undoSteps} 次修改，中间稿保留在版本中。`:'整批已保存，已保留修改前版本，可一次撤销。'})
        }
        setCompare('both');preview(result)
        return JSON.stringify({state:'pending',name:deck.name,total:deck.pages.length,next:'wait_user',message:'整批候选已送达，等待讲者确认，尚未写入。'})
      }).catch(()=>fail('无法发送保存回执，请核对当前版本'))
      return
    }
    if(!canWrite()||answer.project!==p.id || answer.revision!==revision || !access.numbers.includes(answer.index+1))return
    const original=draft.pages[answer.index]
    if(!original || original.id!==answer.pageId)return
    try{
      const pages=answer.pages.map((next,i)=>{
        const base=i?{...continuation(original),source:original.source}:original
        return {...checkedPage(next,base),seconds:next.seconds}
      })
      const result={deck:reconcile(draft,changePage(draft,original,pages),new Set([original.id])),index:answer.index,count:pages.length,
        reason:answer.reason,native:true,followId:pages.at(-1)!.id,traceId:answer.traceId,taskId:answer.taskId,canWrite}
      if(original.layout==='course'){
        const audit=layout(result.deck,answer.index)
        if(audit.errors.length)throw Error(audit.errors[0])
      }
      if(autoApply&&answer.autoApply===autoApply){
        void saveNative(result,true).catch(()=>{})
      }else{
        setCompare('next')
        preview(result)
      }
    }catch(e){fail(message(e))}
  },options.quotes,options.linkControl)
  return {binding,compare,setCompare,reset}
}
