import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {homedir} from 'node:os'
const code=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client'
import {Examples} from './src/workspace/Examples'
createRoot(document.getElementById('root')).render(<Examples loading={false} edit={id=>window.created=id}/>)
`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,jsx:'automatic',define:{coachBuild:'"test"'}})
const browser=await chromium.launch({channel:'chrome'})
try{
 const page=await browser.newPage()
 page.on('pageerror',e=>console.log(e.message))
 page.setDefaultTimeout(8000)
 await page.route('**/*',async route=>{
   if(route.request().isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div data-presentation-coach><div id="root" class="coach-home"></div></div>'})
   const {action,id}=route.request().postDataJSON()
   if(action==='example'&&process.argv.includes('--local')){
     assert.ok(!id||/^[a-z0-9-]+$/.test(id))
     const text=readFileSync(homedir()+'/.dsh/talk-lab/examples/'+(id?id+'.studio.json':'index.json'),'utf8')
     return route.fulfill({json:{text}})
   }
   return route.fulfill({json:action==='locate'?{path:'demo'}:{}})
 })
 async function open(){
   await page.goto('http://localhost/')
   await page.addStyleTag({path:'src/workspace/client.css'})
   await page.addScriptTag({content:code.outputFiles[0].text})
 }
 await open()
 const cards=page.locator('article')
 const n=process.argv.includes('--local')?6:2
 await cards.nth(n-1).waitFor()
 for(let i=0;i<n;i++){
   await cards.nth(i).scrollIntoViewIfNeeded()
   await cards.nth(i).locator('svg.draft-canvas').waitFor()
 }
 assert.equal(await cards.locator('svg.draft-canvas').count(),n)
 for(let i=0;i<n;i++){
   await cards.nth(i).locator('.example-cover').click()
   await page.locator('dialog svg').waitFor()
   await page.keyboard.press('ArrowRight')
   await page.locator('dialog').getByText(/^2 \/ /).waitFor()
   await page.keyboard.press('Escape')
 }
 await page.getByText('管理案例').click()
 const title=await cards.last().locator('strong').textContent()
 await cards.last().getByText('置顶',{exact:true}).click()
 assert.equal(await cards.first().locator('strong').textContent(),title)
 await cards.first().getByText('隐藏',{exact:true}).click()
 await open()
 await cards.nth(n-2).waitFor()
 assert.equal(await cards.count(),n-1)
 await page.getByText('管理案例').click()
 await page.getByText('显示',{exact:true}).click()
 await cards.last().getByText('从原稿恢复副本').click()
 await page.waitForFunction(()=>window.created)
 console.log(n,'案例演示、置顶、隐藏、恢复副本通过')
}finally{await browser.close()}
