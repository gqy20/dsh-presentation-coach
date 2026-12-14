// Usage: node tests/outline.mjs <isolated DSH Web log> <project.json> <screenshot directory>
import {chromium} from 'playwright-core'
import {readFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const [log,project,out]=process.argv.slice(2)
if(!out)throw Error('需要独立 DSH Web 日志、含至少两页的项目 JSON 和输出目录')
const url=readFileSync(log,'utf8').match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+/)?.[0]
if(!url)throw Error('请提供本机独立测试日志')
mkdirSync(out,{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 const p=await browser.newPage({viewport:{width:1440,height:900}})
 p.setDefaultTimeout(10000)
 const ui=p.locator('[data-presentation-coach]:not([data-native-studio])').last()
 const btn=(label,scope=ui)=>scope.getByRole('button',{name:label,exact:true}).last()
 const shot=async name=>{await p.waitForTimeout(500);await p.screenshot({path:join(out,name+'.png')})}
 await p.goto(url)
 await btn('继续',p).click({timeout:2200}).catch(()=>{})
 await p.waitForTimeout(1200)
 await p.keyboard.press('Escape')
 await btn('PPT 演讲搭子',p).click()
 await btn('项目与导入').click()
 await ui.getByLabel('导入文件',{exact:true}).setInputFiles(project)
 const pages=ui.locator('.draft-pages button')
 await pages.nth(1).waitFor()
 const count=await pages.count()
 await pages.nth(Math.floor(count/2)).click()
 await btn('重新排版').click()
 const stale=ui.locator('[data-page-state=stale]')
 const theme=ui.getByLabel('主题',{exact:true})
 await theme.selectOption(await theme.inputValue()==='jade'?'indigo':'jade')
 await stale.first().waitFor()
 assert.equal(await stale.count(),count-1)
 assert.ok(!(await ui.innerText()).includes('待刷新'))
 assert.match(await stale.first().locator('.draft-canvas').evaluate(n=>getComputedStyle(n).boxShadow),/226, 172, 36/)
 await p.mouse.move(50,500)
 await shot('outline')
 await stale.first().focus()
 await p.getByText(/缩略图已过期/).first().waitFor()
 await shot('outline-hint')
 await p.keyboard.press('Enter')
 await p.waitForTimeout(300)
 assert.equal(await stale.count(),count-2)
 await btn('重新排版').click()
 assert.equal(await stale.count(),0)
 console.log('Outline status, tooltip, keyboard activation and manual reflow OK')
} finally {await browser.close()}
