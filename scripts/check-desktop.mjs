import {launchDesktop,waitForMain,assertWelcomeHidden} from './desktop-harness.mjs'
import {resolve,join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,writeFile,readdir} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import JSZip from 'jszip'

// Use a clean profile, loopback model and synthetic content. Never modify the daily profile.
const pnpm=process.env.npm_execpath
if(!pnpm)throw Error('请用 pnpm run check:desktop 启动')
await mkdir('.build-tmp',{recursive:true})
const dir=await mkdtemp(resolve('.build-tmp/desktop-'))
const home=join(dir,'home')
const profile=join(home,'profiles/desktop')
await mkdir(profile,{recursive:true})
const run=(...args)=>execFileSync(process.execPath,args,{stdio:'inherit'})
run(pnpm,'pack','--pack-destination',dir)
const file=(await readdir(dir)).find(name=>name.endsWith('.tgz'))
assert.ok(file)
await writeFile(join(profile,'package.json'),JSON.stringify({
  name:'dsh-profile-desktop',private:true,dsh:{profile:{bundles:[
    '@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app','@deepseek-ai/dsh-desktop-host','@gqy20/dsh-presentation-coach'
  ]}}
}))
await writeFile(join(profile,'cordis.yml'),'[]\n')
await writeFile(join(profile,'pnpm-workspace.yaml'),'packages: ["."]\nnodeLinker: hoisted\nautoInstallPeers: false\n')
run(pnpm,'--dir',profile,'add',join(dir,file),'--offline','--ignore-scripts')
run('scripts/check-install.mjs',profile)

let sequence=0
let turns=[]
const stub=createServer(async (request,response)=>{
  let raw=''
  for await(const chunk of request)raw+=chunk
  if(!raw){response.end('{"data":[]}');return}
  let payload
  try{payload=JSON.parse(raw)}catch{response.writeHead(400);response.end();return}
  const messages=payload.messages??[]
  const text=JSON.stringify(messages)
  const ref=[...text.matchAll(/ref=([a-f0-9-]{36})/g)].at(-1)?.[1]
  const hasTool=payload.tools?.some(tool=>tool.name==='ppt_studio')
  const args=hasTool&&turns.shift()
  if(args&&!['create','open'].includes(args.action))args.ref=ref
  const call=!!args
  const id=++sequence
  response.writeHead(200,{'content-type':'text/event-stream'})
  const event=value=>response.write('event: '+value.type+'\ndata: '+JSON.stringify(value)+'\n\n')
  event({type:'message_start',message:{id:'m'+id,role:'assistant',type:'message',model:payload.model,content:[],
    usage:{input_tokens:30,output_tokens:1},stop_reason:null}})
  if(call){
    event({type:'content_block_start',index:0,content_block:{type:'tool_use',id:'tool'+id,name:'ppt_studio',input:{}}})
    event({type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json:JSON.stringify(args)}})
  }else{
    event({type:'content_block_start',index:0,content_block:{type:'text',text:''}})
    event({type:'content_block_delta',index:0,delta:{type:'text_delta',text:'改稿请求已处理'}})
  }
  event({type:'content_block_stop',index:0})
  event({type:'message_delta',delta:{stop_reason:call?'tool_use':'end_turn',stop_sequence:null},usage:{output_tokens:8}})
  event({type:'message_stop'})
  response.end()
})
stub.listen(0,'127.0.0.1')
await once(stub,'listening')

let app
try{
  await writeFile(join(profile,'cordis.patch.yml'),JSON.stringify([
    {id:'llm-deepseek',config:{baseURL:'http://127.0.0.1:'+stub.address().port+'/anthropic',apiKeyEnv:'COACH_TEST_STUB_KEY'}},
    {id:'agent-default-model',config:{provider:'deepseek-official',model:'deepseek-flash'}},
    {id:'ui-settings-account',name:'@deepseek-ai/dsh-client-ui-settings-account',
      config:{version:1,step:'done',usage:'detailed',purpose:null,process:'standard',completion:'api-key'}}
  ]))
  app=await launchDesktop({home,userData:join(dir,'ui'),cwd:dir,env:{COACH_TEST_STUB_KEY:'1'}})
  await assertWelcomeHidden(app)
  console.log('DSH',await app.evaluate(({app})=>app.getVersion()))
  const page=await waitForMain(app)
  page.on('pageerror',error=>console.log('page error',error.message))
  page.setDefaultTimeout(17000)
  const composer=page.locator('[data-composer-input][contenteditable="true"]:visible').first()
  // A new desktop profile briefly renders an inert composer before its default workspace loads.
  if(!await composer.waitFor({timeout:4000}).then(()=>true,()=>false)){
    await page.locator('[data-composer-input][data-phase="inert"]:visible').first().click()
    await page.getByText('默认工作区',{exact:true}).last().click()
    await composer.waitFor()
  }
  const ui=page.locator('[data-native-studio]:visible').last()
  const hint=page.getByRole('button',{name:/解除关联 · PPT/})
  const online=async()=>{await hint.waitFor();await composer.waitFor()}
  async function send(command,steps){
    const model=page.getByText('请选择模型',{exact:true}).first()
    if(await model.isVisible()){
      await model.click()
      await page.getByText('DeepSeek-V4.1-Flash',{exact:true}).first().click({timeout:3500}).catch(()=>page.keyboard.press('Escape'))
    }
    turns=steps.map(([action,data])=>({action,payload:action==='export'?data:JSON.stringify(data)}))
    await composer.fill('验收指令-'+command)
    await composer.press('Enter')
  }
  assert.equal(await ui.count(),0)
  const pages=Array.from({length:20},(_,index)=>({title:'示例'+(index+1),body:'测试正文',notes:'讲稿'}))
  await send('直接新建二十页',[['create',{directory:'.',name:'批量测试',pages}]])
  await online()
  assert.equal(await ui.getByLabel('选择幻灯片',{exact:true}).locator('option').count(),20)
  const scope=ui.getByLabel('关联范围',{exact:true})
  console.log('initial',await scope.inputValue())
  assert.equal(await scope.inputValue(),'all')
  const updates=Array.from({length:8},(_,index)=>({number:index+5,title:'批改'+(index+5)}))
  await send('修改第五至十二页',[['outline'],['read',[5,12]],['batch',{updates,theme:'indigo',footer:'none'}]])
  await ui.locator('.draft-paper svg.draft-canvas:visible').filter({hasText:'批改12'}).first().waitFor()
  assert.equal(await ui.getByLabel('选择幻灯片',{exact:true}).evaluate(el=>el.selectedIndex),11)
  await online()
  assert.equal(await ui.getByLabel('主题',{exact:true}).inputValue(),'indigo')
  console.log('batch OK')
  await page.evaluate(()=>{
    const orig=HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click=function(){
      if(this.download.endsWith('.pptx')){window.testDownload=this.href;return}
      orig.call(this)
    }
  })
  await send('导出为PPT',[['outline'],['export','pptx']])
  await page.waitForFunction(()=>window.testDownload,null,{timeout:30000})
  const bytes=await page.evaluate(async()=>Array.from(new Uint8Array(await (await fetch(window.testDownload)).arrayBuffer())))
  const zip=await JSZip.loadAsync(Uint8Array.from(bytes))
  assert.equal(zip.file(/^ppt\/slides\/slide\d+\.xml$/).length,20)
  for(let n=1;n<=20;n++){
    const xml=await zip.file('ppt/slides/slide'+n+'.xml').async('string')
    const title=(n>=5&&n<=12?'批改':'示例')+n
    assert.ok(xml.includes(title+'</a:t>'),'第 '+n+' 页标题不匹配')
  }
  await assertWelcomeHidden(app)
  console.log('DSH OK · 创建 20 页，批改 5–12 页，定位与 PPTX 内容已核对')
}finally{stub.close();await app?.close()}
