import {spawn,execFileSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync,mkdirSync,copyFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import {chromium} from 'playwright-core'

export function dshPaths(){
  const root=join(process.env.LOCALAPPDATA,'Programs','DeepSeek Harness')
  return {exe:join(root,'DeepSeek Harness.exe'),
    cli:join(root,'resources','app.asar','dsh','node_modules','@deepseek-ai','dsh-desktop-host','lib','cli.js')}
}

function runDsh(args,{home}={}){
  const {exe,cli}=dshPaths()
  return execFileSync(exe,['--expose-internals',cli,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true,
    env:{...process.env,ELECTRON_RUN_AS_NODE:'1',DSH_HOME:home??join(process.env.USERPROFILE,'.dsh')}})
}

export function packProject(destination){
  mkdirSync(destination,{recursive:true})
  const pnpm=process.env.npm_execpath
  if(pnpm&&/\.[cm]?js$/i.test(pnpm))
    execFileSync(process.execPath,[pnpm,'pack','--pack-destination',destination],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true})
  else if(process.platform==='win32')
    execFileSync('cmd.exe',['/d','/c','pnpm','pack','--pack-destination',destination],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true})
  else execFileSync('pnpm',['pack','--pack-destination',destination],{encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true})
  const file=readdirSync(destination).find(name=>name.endsWith('.tgz'))
  if(!file)throw Error('未找到打包产物')
  return join(destination,file)
}

export function ensureProfileBase({home,profile}){
  const dir=join(home,'profiles',profile),pkgPath=join(dir,'package.json')
  if(!existsSync(pkgPath)||!readFileSync(pkgPath,'utf8').includes('@deepseek-ai/dsh-web-app'))
    runDsh(['--profile',profile,'--from-default-profile','web','--dump-config'],{home})
  const patch=join(home,'profiles','desktop','cordis.patch.yml')
  if(existsSync(patch))copyFileSync(patch,join(dir,'cordis.patch.yml'))
  return dir
}

export function installPlugin({home,profile,tgz}){
  const dir=join(home,'profiles',profile),pkgPath=join(dir,'package.json')
  const pkg=JSON.parse(readFileSync(pkgPath,'utf8'))
  const spec='file:'+tgz.replaceAll('\\','/')
  if(pkg.dependencies?.['@gqy20/dsh-presentation-coach']!==spec)
    runDsh(['plugin','--profile',profile,'add',spec],{home})
  return dir
}

export function ensureProfile({home,profile,tgz}){
  ensureProfileBase({home,profile})
  return installPlugin({home,profile,tgz})
}

export async function startWeb({home,profile,timeout=60000}){
  const {exe,cli}=dshPaths()
  const child=spawn(exe,['--expose-internals',cli,'--profile',profile,'--no-open','--port','0','--host','127.0.0.1'],{
    env:{...process.env,ELECTRON_RUN_AS_NODE:'1',DSH_HOME:home},stdio:['ignore','pipe','pipe'],windowsHide:true})
  let output='',errors=''
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8')
  child.stdout.on('data',chunk=>{output+=chunk})
  child.stderr.on('data',chunk=>{errors+=chunk})
  const url=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{clearInterval(poll);reject(Error('DSH Web 启动超时：'+errors.slice(-400)))},timeout)
    const poll=setInterval(()=>{
      const found=output.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s]+/)?.[0]
      if(found){clearTimeout(timer);clearInterval(poll);resolve(found)}
    },250)
    child.once('exit',code=>{clearTimeout(timer);clearInterval(poll);reject(Error('DSH Web 提前退出（'+code+'）：'+errors.slice(-400)))})
  })
  return {url,output:()=>output,errors:()=>errors,stop(){
    child.kill()
    if(process.platform==='win32'&&child.pid)try{execFileSync('taskkill',['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true})}catch{}
  }}
}

export async function openWorkspace(url,{headless=true,viewport={width:1600,height:1000}}={}){
  let browser
  try{browser=await chromium.launch({channel:'chrome',headless})}
  catch{browser=await chromium.launch({headless})}
  const context=await browser.newContext({viewport,acceptDownloads:true})
  const page=await context.newPage()
  page.setDefaultTimeout(30000)
  try{
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000})
    await page.waitForFunction(()=>{
      const el=document.querySelector('[data-composer-input][contenteditable="true"]')
      const modal=[...document.querySelectorAll('button')].some(button=>button.innerText.trim()==='继续')
      return modal||!!(el&&el.isContentEditable)
    },null,{timeout:60000})
    const preview=page.getByRole('button',{name:'继续',exact:true}).last()
    if(await preview.isVisible().catch(()=>false))await preview.click()
    await page.waitForFunction(()=>document.querySelector('[data-composer-input][contenteditable="true"]')?.isContentEditable,null,{timeout:30000})
  }catch(error){await context.close();await browser.close();throw error}
  return {browser,context,page,
    composer:()=>page.locator('[data-composer-input][contenteditable="true"]:visible').first(),
    close:async()=>{await context.close();await browser.close()}}
}

export async function newSession(page){
  const button=page.getByRole('button',{name:/新会话/}).first()
  if(await button.isVisible().catch(()=>false))await button.click()
  await page.locator('[data-native-studio]:visible').waitFor({state:'hidden',timeout:5000}).catch(()=>{})
  await page.locator('[data-composer-input][contenteditable="true"]:visible').first().waitFor()
}

export async function ensurePanel(page){
  let panel=page.locator('[data-native-studio]:visible').last()
  if(await panel.isVisible().catch(()=>false))return panel
  const open=page.getByRole('button',{name:'打开右侧边栏'}).first()
  if(await open.isVisible().catch(()=>false))await open.click()
  await page.waitForTimeout(300)
  const tool=page.getByText('PPT 制作').last()
  if(await tool.isVisible().catch(()=>false))await tool.click()
  await page.locator('[data-native-studio]:visible').last().waitFor({timeout:10000}).catch(()=>{})
  return page.locator('[data-native-studio]:visible').last()
}
