import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'

const bundle=await build({stdin:{contents:`
export * from './src/studio/journal'
export * from './src/studio/library'
export * from './src/studio/layout'
export * from './src/workspace/storage'
export * from './src/workspace/formats'
export * from './src/studio/preview-animations'
`,resolveDir:process.cwd()},bundle:true,format:'iife',globalName:'api',write:false})
const browser=await chromium.launch({channel:'chrome'}).catch(()=>chromium.launch({channel:'msedge'}))
try{
  const context=await browser.newContext()
  const page=await context.newPage()
  await context.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}))
  async function start(p){
    await p.goto('http://localhost/')
    await p.addScriptTag({content:bundle.outputFiles[0].text})
  }
  await start(page)
  const result=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=160
    const ctx=canvas.getContext('2d'),img=ctx.createImageData(160,160)
    const pages=Array.from({length:80},(_,i)=>{
      let seed=12345+i
      for(let j=0;j<img.data.length;j++){
        seed=(Math.imul(seed,1664525)+1013904223)>>>0
        img.data[j]=j%4===3?255:seed>>>24
      }
      ctx.putImageData(img,0,0)
      return {id:'page-'+i,title:'研究结果 '+i,layout:'figure',notes:'',seconds:60,source:'',body:'观测结果',picture:{data:canvas.toDataURL(),ratio:1}}
    })
    const draft={name:'压力测试',theme:'jade',pages}
    const initial=await api.createProject(draft)
    const load=await api.getCover(initial.id)
    if(load.pages.filter(p=>p.picture).length!==1)throw Error('封面加载了其他页面图片')
    const journal=new api.EditJournal(initial.id)
    const raw=api.packPending(initial.revision,draft)
    const measure=async fn=>{
      const times=[]
      for(let i=0;i<9;i++){
        const start=performance.now()
        await fn(i)
        times.push(performance.now()-start)
      }
      return +times.sort((a,b)=>a-b)[4].toFixed(2)
    }
    const legacy=await measure(()=>api.save('bench',raw))
    await api.remove('bench')
    const compact=await measure(i=>journal.write(initial.revision,{...draft,name:'编辑 '+i}))
    const queued=[]
    for(let i=0;i<120;i++)queued.push(journal.write(initial.revision,{...draft,name:'修改 '+i}))
    await Promise.all(queued)
    const key=(await api.recoveryKeys(initial.id))[0]
    const stored=await api.read(key)
    if(JSON.stringify(stored).includes('base64'))throw Error('草稿重复存储图片')
    const old=(await api.recoveries(initial))[0]
    if(old.pending.draft.name!=='修改 119')throw Error('丢失最后一次编辑')
    await journal.write(initial.revision,{...draft,name:'新内容'})
    await api.discard(old)
    const another=new api.EditJournal(initial.id)
    await another.write(initial.revision,{...draft,name:'其他窗口'})
    if((await api.recoveries(initial)).length!==2)throw Error('窗口草稿相互覆盖')
    const clearing=another.clear()
    const later=another.write(initial.revision,{...draft,name:'清理时继续编辑'})
    await Promise.all([clearing,later])
    if(!(await api.recoveries(initial)).some(e=>e.pending.draft.name==='清理时继续编辑'))throw Error('清理误删新记录')
    await another.clear()
    const unique={...pages[0].picture,data:pages[0].picture.data+'AA'}
    await journal.write(initial.revision,{...draft,name:'崩溃前',pages:[{...pages[0],picture:unique},...pages.slice(1)]})
    await api.cleanAssets()
    const saved=await api.storeProject({...initial,draft:{...draft,name:'另一窗口提交'}})
    const plan=api.draftPlanner()
    const begin=performance.now()
    for(let i=0;i<400;i++)plan(draft,i%80,false,new Set([i%80,(i+1)%80]))
    const turns=performance.now()-begin
    const host=document.querySelector('main')
    host.innerHTML='<svg><text data-coach-id="text-a">文本</text></svg>'
    for(let i=0;i<300;i++){
      const run=api.runPreviewAnimations(host,[{target:'text-a',effect:'fade'},{target:'text-a',effect:'pulse',trigger:'after'}],true)
      run.next()
      run.cancel()
    }
    return {id:saved.id,pages:pages.length,legacy,compact,oldSize:JSON.stringify(raw).length,newSize:JSON.stringify(stored).length,
      turns:Math.round(turns),active:document.getAnimations().length}
  })
  console.log(result)
  assert.equal(result.active,0)
  assert.ok(result.newSize<result.oldSize/10)
  await page.close()
  const reopened=await context.newPage()
  await start(reopened)
  const recovered=await reopened.evaluate(async id=>{
    const saved=await api.getProject(id)
    const rows=await api.recoveries(saved)
    const pending=rows[0].pending
    await api.discard(rows[0])
    const cleaned=await api.cleanAssets()
    await api.save(api.pendingKey(id),api.packPending(saved.revision,{...saved.draft,name:'旧版恢复稿'}))
    const legacy=(await api.recoveries(saved))[0]
    await api.discard(legacy)
    return [saved.draft.name,pending.draft.name,pending.base!==saved.revision,pending.draft.pages[0].picture.data.endsWith('AA'),cleaned,legacy.pending.draft.name,(await api.recoveries(saved)).length]
  },result.id)
  assert.deepEqual(recovered,['另一窗口提交','崩溃前',true,true,1,'旧版恢复稿',0])
  console.log('跨窗口隔离、连续写入、重开恢复、旧格式兼容及素材清理通过')
}finally{await browser.close()}
