// Run against an isolated DSH Web profile with this plugin enabled.
// node scripts/bench-studio.mjs <DSH log> <report.json> <project.json or course folder> ...
import {chromium} from 'playwright-core'
import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import assert from 'node:assert/strict'
const [log,out,...fixtures]=process.argv.slice(2)
if(!fixtures.length) throw Error('Provide at least one project or course folder')
const url=readFileSync(log,'utf8').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+/)?.[0]
if(!url)throw Error('Expected an isolated local DSH web log')
const browser=await chromium.launch({channel:'chrome',headless:true})
const results=[]
try{
for(const fixture of fixtures){
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 page.setDefaultTimeout(30000)
 const ui=page.locator('[data-presentation-coach]:not([data-native-studio])').last()
 const btn=(label,scope=ui)=>scope.getByRole('button',{name:label,exact:true}).last()
 const click=label=>btn(label).click()
 await page.goto(url)
 await page.waitForTimeout(1600)
 await btn('继续',page).click({timeout:1400}).catch(()=>{})
 for(let attempt=0;attempt<5;attempt++){
   await page.waitForTimeout(550)
   await page.keyboard.press('Escape')
   const dismiss=page.getByRole('dialog').getByRole('button',{name:'关闭'}).first()
   if(await dismiss.isVisible())await dismiss.click()
   try{await btn('PPT 演讲搭子',page).click({timeout:1800});break}
   catch(e){if(attempt===4)throw e}
 }
 await click('制作 PPT')
 await click('空白项目')
 await ui.locator('.draft-name').waitFor()
 await click('文件')
 const folder=statSync(fixture).isDirectory()
 await ui.getByLabel(folder?'导入课程目录文件':'导入文件',{exact:true}).setInputFiles(resolve(fixture))
 await ui.locator('.draft-pages button').nth(1).waitFor()
 const count=await ui.locator('.draft-pages button').count()
 const index=Math.floor(count/2)
 await ui.locator('.draft-pages button').nth(index).click()
 const saved=async()=>ui.locator('.draft-state[aria-label="已保存"]').waitFor()
 await saved()
 await page.waitForTimeout(400)
 const sample=await ui.evaluate(async r=>{
   const frame=()=>new Promise(done=>requestAnimationFrame(done))
   const q=s=>r.querySelector(s)
   const main=q('.draft-paper svg'),input=q('input[aria-label="页面标题"]')
   const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
   const dom=[],paint=[]
   let last
   for(let i=0;i<33;i++){
     await frame()
     const title='预览更新测试'+i
     last=performance.now()
     setter.call(input,title)
     input.dispatchEvent(new Event('input',{bubbles:true}))
     while(!main.textContent.includes(title)){
       if(performance.now()-last>2000)throw Error('标题未同步')
       await frame()
     }
     if(i>=3)dom.push(performance.now()-last)
     await frame()
     if(i>=3)paint.push(performance.now()-last)
   }
   while(!q('.draft-state[aria-label="已保存"]')){
     if(performance.now()-last>8000)throw Error('保存超时')
     await frame()
   }
   return {dom,paint,save:performance.now()-last}
 })
 const exports=[]
 let imports=0
 page.on('request',r=>{if(r.url().includes('/workspace/import?'))imports++})
 for(let i=0;i<3;i++){
   if(i===1){
     await ui.getByLabel('页面标题',{exact:true}).fill('修改后的汇报标题')
     await saved()
   }
   const start=performance.now()
   await click('导出')
   const [dl]=await Promise.all([page.waitForEvent('download'),click('PPT')])
   exports.push(performance.now()-start)
   if(i===1)await dl.saveAs(join(dirname(out),count+'.pptx'))
   assert.equal(await dl.failure(),null)
 }
 await ui.getByLabel('页面标题',{exact:true}).fill('进入试讲前的修改')
 await saved()
 const start=performance.now()
 await click('进入试讲')
 await btn('返回制作').waitFor({timeout:120000})
 await ui.locator('.slide').first().waitFor()
 await ui.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
 const rehearsal=performance.now()-start
 const quant=(a,p)=>Math.round(100*[...a].sort((a,b)=>a-b)[Math.ceil(p*a.length)-1])/100
 const summary={count,dom50:quant(sample.dom,.5),dom95:quant(sample.dom,.95),frame95:quant(sample.paint,.95),savedMs:Math.round(sample.save),exportsMs:exports.map(Math.round),rehearsalMs:Math.round(rehearsal),imports}
 console.log(summary)
 results.push({summary,sample,exports,rehearsal})
 writeFileSync(out,JSON.stringify(results,null,2))
 await page.close()
}
}finally{await browser.close()}
