import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import JSZip from 'jszip'

const bundle=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Editor} from './src/studio/Studio'
import {blank} from './src/studio/model'
import {createProject,getProject} from './src/studio/library'
createProject({name:'核对测试',theme:'jade',pages:[{...blank('标题'),body:'公开说明',notes:'私有讲稿'},
  {...blank('隐藏素材'),body:'内部内容',hidden:true}]}).then(project=>{
  window.saved=()=>getProject(project.id)
  createRoot(document.querySelector('.draft-studio')).render(<Editor p={project} initial={1} list={[]} feedbackProps={{}} blocked={{current:false}} settings={()=>null} busy={false} run={fn=>fn()} onSaved={()=>{}}/>)
})`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'entry',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:"export const Button='button',IconSettingsOutlineRegular=()=>null"}))
  b.onLoad({filter:/[\\/]Studio\.tsx$/},({path})=>({contents:readFileSync(path,'utf8')+'\nexport {Editor}',loader:'tsx'}))
}}],jsx:'automatic',bundle:true,write:false})
const browser=await chromium.launch({channel:'chrome'}).catch(()=>chromium.launch({channel:'msedge'}))
try{
  const p=await browser.newPage({viewport:{width:840,height:760}})
  const errors=[],downloads=[]
  p.setDefaultTimeout(8000)
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message.slice(0,150))})
  p.on('download',d=>downloads.push(d))
  let native=0,keynote=0
  await p.route('**/*',async r=>{
    const name=new URL(r.request().url()).pathname.split('/').pop()
    if(!name)return r.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"><div data-presentation-coach><div class="draft-studio"></div></div>'})
    if(['pdf-export.js','studio.js','worker.mjs','pdf.js','math.js'].includes(name))return r.fulfill({contentType:'application/javascript',path:'workspace-assets/'+name})
    if(name==='capabilities')return r.fulfill({json:{platform:'darwin'}})
    if(name==='verify-keynote'){
      keynote++
      assert.equal(r.request().headers()['x-coach-static-check'],'keynote')
      assert.equal(r.request().postDataBuffer().subarray(0,2).toString(),'PK')
      if(process.env.COACH_KEYNOTE_TEST==='1'){
        await build({entryPoints:['src/workspace/powerpoint-check.ts'],platform:'node',bundle:true,outfile:'.build-tmp/key-delivery.cjs'})
        const {checkKeynote}=await import('../.build-tmp/key-delivery.cjs')
        const {pdf,media}=await checkKeynote(r.request().postDataBuffer())
        return r.fulfill({contentType:'application/pdf',body:pdf,headers:{'x-coach-platform':'darwin','x-coach-media':encodeURIComponent(JSON.stringify(media))}})
      }
      return r.fulfill({contentType:'application/pdf',body:readFileSync(await downloads[0].path()),
        headers:{'x-coach-platform':'darwin','x-coach-media':encodeURIComponent(JSON.stringify({videos:0,audios:0,issues:[]}))}})
    }
    if(name==='verify-powerpoint'){
      native++
      if(native===2)return r.fulfill({contentType:'application/pdf',body:readFileSync(await downloads[0].path()),
        headers:{'x-coach-platform':'darwin','x-coach-media':encodeURIComponent(JSON.stringify({videos:0,audios:0,issues:[]}))}})
    }
    return r.fulfill({status:503,body:'unavailable'})
  })
  await p.goto('http://localhost/')
  await p.addStyleTag({content:readFileSync('workspace-assets/client.css','utf8')})
  await p.addScriptTag({content:bundle.outputFiles[0].text})
  const click=name=>p.getByRole('button',{name,exact:true}).click()
  await click('导出');await click('导出并核对排版')
  const modal=p.getByRole('dialog',{name:'导出并核对排版'})
  await modal.waitFor()
  if(process.env.COACH_SCREENSHOTS)await modal.screenshot({path:'.build-tmp/delivery.png'})
  await click('导出并核对 PDF')
  await p.getByText(/已对照 1 页，跳过 1 张隐藏页/).waitFor()
  await click('返回第 1 页')
  assert.equal(downloads.length,1);assert.equal(native,0)
  const before=await p.evaluate(()=>window.saved())
  await click('导出');await click('制作阅读版')
  await p.getByLabel('阅读版格式').selectOption('pptx')
  const [file]=await Promise.all([p.waitForEvent('download'),click('导出阅读版')])
  assert.equal(file.suggestedFilename(),'核对测试-阅读版.pptx')
  const zip=await JSZip.loadAsync(readFileSync(await file.path()))
  assert.equal(zip.file('ppt/slides/slide2.xml'),null)
  const xml=(await Promise.all(zip.file(/\.xml$/).map(f=>f.async('string')))).join('')
  assert.match(xml,/公开说明/);assert.doesNotMatch(xml,/私有讲稿|隐藏素材|内部内容/)
  await p.getByRole('dialog',{name:'阅读版'}).getByText('关闭',{exact:true}).click()
  assert.deepEqual(await p.evaluate(()=>window.saved()),before)
  await click('导出');await click('导出并核对排版');await click('导出并用 PowerPoint 核对')
  await modal.getByRole('alert').filter({hasText:'已发起导出'}).waitFor()
  assert.equal(native,1);assert.equal(downloads.length,3)
  await click('导出并用 PowerPoint 核对')
  await modal.getByText(/检测到 0 个视频/).waitFor()
  await click('查看 PowerPoint 排版')
  await p.getByText('PowerPoint 静态画面对照').waitFor()
  await p.getByText(/已对照 1 页，跳过 1 张隐藏页/).waitFor()
  await p.keyboard.press('Escape')
  await p.getByRole('dialog',{name:'导出画面对照'}).waitFor({state:'detached'})
  assert.equal(native,2)
  await click('导出');await click('导出并核对排版');await click('导出并用 Keynote 核对')
  await click('查看 Keynote 排版')
  await p.getByText('Keynote 静态画面对照').waitFor()
  await p.getByText(/已对照 1 页，跳过 1 张隐藏页/).waitFor()
  await p.keyboard.press('Escape')
  await p.getByRole('dialog',{name:'导出画面对照'}).waitFor({state:'detached'})
  assert.equal(keynote,1)
  {
    await click('导出');await click('导出并核对排版')
    await modal.locator('summary').click()
    const [input]=await Promise.all([p.waitForEvent('filechooser'),click('选择 Keynote PDF')])
    await input.setFiles({name:'坏文件.pdf',mimeType:'application/pdf',buffer:Buffer.from('bad')})
    await modal.getByRole('alert').filter({hasText:'256 MB'}).waitFor()
    await modal.locator('input[type=file]').setInputFiles({name:'手工.pdf',mimeType:'application/pdf',buffer:readFileSync(await downloads[0].path())})
    await p.getByText('Keynote 静态画面对照').waitFor()
    await p.getByText(/已对照 1 页，跳过 1 张隐藏页/).waitFor()
    await p.keyboard.press('Escape')
    await p.getByRole('dialog',{name:'导出画面对照'}).waitFor({state:'detached'})
    assert.equal(keynote,1);assert.equal(native,2)
  }
  assert.deepEqual(await p.evaluate(()=>window.saved()),before)
  assert.deepEqual(errors,[])
  console.log('编辑器导出文件与静态核对、隐藏页与讲稿隔离、PowerPoint 不可用保护通过')
}finally{await browser.close()}
