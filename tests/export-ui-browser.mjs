import {chromium} from 'playwright-core'
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const bundle=await build({stdin:{contents:`
import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ExportMenu} from './src/studio/Tools'
import {ExportReview} from './src/studio/ExportReview'
const draft={pages:[{clip:{}},{clip:{},hidden:true},{clip:{}}]}
const sheets=draft.pages.map(()=>({items:[{kind:'text',value:'Example',font:'Arial'}],errors:[],warnings:[],findings:[]}))
function Test(){
  const [initial,inspect]=useState()
  return <><div className="draft-toolbar" style={{justifyContent:'end'}}>
    <ExportMenu inspect={inspect} onExport={async format=>{if(format==='both')throw Error('failed')}} batch={<button>批量导出</button>}>
      <button>项目备份</button>
    </ExportMenu>
  </div>
  {initial&&<ExportReview {...{initial,draft,sheets}} close={()=>inspect()} jump={n=>{window.jumped=n;inspect()}}/>}</>
}
createRoot(document.querySelector('.draft-studio')).render(<Test/>)
`,loader:'tsx',resolveDir:process.cwd()},plugins:[{name:'ui',setup(b){
  b.onResolve({filter:/dsh-client-ui-primitives/},()=>({path:'ui',namespace:'host'}))
  b.onLoad({filter:/.*/,namespace:'host'},()=>({contents:'export const IconSettingsOutlineRegular=()=>null'}))
}}],jsx:'automatic',bundle:true,write:false})
const browser=await chromium.launch({channel:'chrome'}).catch(()=>chromium.launch({channel:'msedge'}))
try{
  const p=await browser.newPage({viewport:{width:360,height:600}})
  p.setDefaultTimeout(3000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><body style="margin:0"><div data-presentation-coach><div class="draft-studio"></div></div>'}))
  async function load(){
    await p.goto('http://localhost/')
    for(const file of ['studio','export-ui'])await p.addStyleTag({content:readFileSync(`src/studio/${file}.css`,'utf8')})
    await p.addScriptTag({content:bundle.outputFiles[0].text})
  }
  const click=name=>p.getByRole('button',{name,exact:true}).click()
  const review=p.getByRole('dialog')
  await load()
  await click('导出')
  assert.equal(await p.getByText('项目备份').isVisible(),true)
  assert.equal(await p.locator('.draft-pop details').count(),0)
  await p.keyboard.press('ArrowUp')
  assert.equal(await p.evaluate(()=>document.activeElement.textContent),'项目备份')
  await p.keyboard.press('ArrowDown')
  assert.match(await p.evaluate(()=>document.activeElement.textContent),/^PowerPoint/)
  await click('导出前检查')
  await review.waitFor()
  assert.equal(await review.getByText(/PDF 只保留/).count(),0)
  assert.equal(await review.locator('details').count(),0)
  await review.getByText(/请在目标播放软件/).waitFor()
  await review.getByRole('button',{name:/^字体 /}).click()
  assert.equal(await review.locator('.draft-export-links button').count(),3)
  await click('检查结果')
  if(process.env.COACH_SCREENSHOTS)await review.screenshot({path:'.build-tmp/export-flat.png'})
  await click('PDF')
  const risk=review.locator('.draft-export-issue').filter({hasText:'PDF 只保留'})
  assert.equal(await risk.count(),1)
  assert.deepEqual(await risk.getByRole('button').allTextContents(),['1','3'])
  assert.equal(await review.evaluate(el=>el.scrollWidth-el.clientWidth),0)
  await risk.getByRole('button',{name:'第 3 页'}).click()
  assert.equal(await p.evaluate(()=>window.jumped),3)
  await click('导出')
  await p.getByRole('button',{name:/^PDF/}).click()
  await load()
  await click('导出')
  await p.getByRole('button',{name:/同时导出/}).click()
  await click('导出')
  await click('导出前检查')
  assert.equal(await review.getByRole('group',{name:'检查格式'}).locator('[aria-pressed=true]').textContent(),'PDF')
  await click('两种')
  assert.equal(await risk.count(),1)
  await p.keyboard.press('Escape')
  await review.waitFor({state:'detached'})
  assert.deepEqual(errors,[])
  console.log('导出菜单键盘、格式偏好与失败保护、字体视图、隐藏页过滤、提醒聚合和跳页通过')
}finally{await browser.close()}
