import {mkdir,readFile,realpath,stat,writeFile} from 'node:fs/promises'
import {basename,dirname,extname,isAbsolute,join,relative,resolve,sep} from 'node:path'
import {parseArgs} from 'node:util'
import sharp from 'sharp'
import {assetPath,clipData,createPlanner,prepareMath,withFallbacks,loadAssets,parseBackup,parseSource,renderPptx,validateSvg} from '../workspace-assets/studio.js'

const usage='ppt-coach check|build <目录|稿件.md|备份.json> [--root 素材根目录] [--json] [--out 文件.pptx]'

async function boundedFile(root,path,limit){
  const file=await realpath(path)
  const local=relative(root,file)
  if(isAbsolute(local)||local==='..'||local.startsWith('..'+sep))throw Error('文件越过素材根目录：'+path)
  const info=await stat(file)
  if(!info.isFile()||info.size>limit)throw Error('不是普通文件或超过大小限制：'+path)
  return readFile(file)
}

async function picture(bytes,ref,limit){
  const svg=/\.svg$/i.test(ref)
  if(svg){
    const text=bytes.toString('utf8')
    validateSvg(text)
    if(process.platform==='win32')bytes=Buffer.from(text.replace(
      /(font-family\s*=\s*["'])PingFang SC,\s*(?:Hiragino Sans GB,\s*)?Microsoft YaHei/gi,'$1Microsoft YaHei'))
  }
  const image=sharp(bytes,{limitInputPixels:48000000})
  const {width,height,format}=await image.metadata()
  if(!width||!height||format!==(svg?'svg':/\.png$/i.test(ref)?'png':'jpeg'))throw Error('图片内容与格式不符')
  const longest=Math.max(width,height)
  let data=bytes,type=format
  if(svg||longest>limit||bytes.length>4400000){
    const size=Math.min(svg?2*longest:longest,limit)
    image.resize(size,size,{fit:'inside'})
    type=svg||limit<=700?'png':'jpeg'
    data=await (type==='png'?image.png():image.flatten({background:'#fff'}).jpeg({quality:93})).toBuffer()
  }
  if(data.length>4499900)throw Error('图片过大，请先缩小')
  return {data:'data:image/'+type+';base64,'+data.toString('base64'),ratio:width/height}
}

async function load(input,rootOption){
  const file=(await stat(input)).isDirectory()?join(input,'slides.md'):input
  const base=await realpath(dirname(file)),root=rootOption?await realpath(rootOption):base
  const folder=relative(root,base)
  if(folder&&(folder==='..'||isAbsolute(folder)||folder.includes(sep)))throw Error('--root 应为源稿目录或其上一级')
  if(!/\.(md|json)$/i.test(file))throw Error(usage)
  const backup=/\.json$/i.test(file)
  const text=(await boundedFile(root,file,backup?40*1024*1024:2e6)).toString('utf8')
  if(backup)return parseBackup(text)
  let script=''
  if(basename(file)==='slides.md'){
    try{script=(await boundedFile(root,join(base,'script.md'),2e6)).toString('utf8')}
    catch(error){if(error.code!=='ENOENT')throw error}
  }
  const deck=parseSource(text,script,basename(file,extname(file)))
  return loadAssets(deck,ref=>{
    const path=assetPath(folder,ref)
    if(!path)throw Error('素材路径无效，跨目录引用请检查 --root：'+ref)
    return {ref,path:join(root,path)}
  },async({ref,path},limit)=>{
    const bytes=await boundedFile(root,path,limit?12*1024*1024:18e6)
    return limit?picture(bytes,ref,limit):clipData(ref,bytes.toString('base64'))
  })
}

async function run(){
  const {positionals,values}=parseArgs({allowPositionals:true,options:{
    json:{type:'boolean'},root:{type:'string'},out:{type:'string',short:'o'},help:{type:'boolean',short:'h'}
  }})
  if(values.help){console.log(usage);return}
  const [command,input]=positionals
  if(positionals.length!==2||!['check','build'].includes(command)||command==='check'&&values.out!==undefined)throw Error(usage)
  const deck=await load(input,values.root)
  const math=await prepareMath(deck,async(tex,display)=>(await import('../workspace-assets/math.js')).renderFormula(tex,display))
  const {sheets,errors}=createPlanner()(deck)
  const warnings=sheets.flatMap((sheet,index)=>sheet.warnings.map(text=>'第 '+(index+1)+' 页 · '+text))
  const result={pages:sheets.length,errors,warnings,...(math.formulas?{math}:{})}
  if(command==='build'&&!errors.length){
    const source=resolve(input)
    const target=resolve(values.out??join('dist',basename(source,extname(source))+'.pptx'))
    if(!/\.pptx$/i.test(target))throw Error('输出文件须为 .pptx')
    const prepared=await withFallbacks(sheets,async svg=>{
      const png=await sharp(Buffer.from(svg.split(',')[1],'base64')).png().toBuffer()
      return 'data:image/png;base64,'+png.toString('base64')
    })
    const bytes=await renderPptx(deck,prepared)
    await mkdir(dirname(target),{recursive:true})
    await writeFile(target,new Uint8Array(bytes),{flag:'wx'})
    result.output=target
  }
  return result
}

const result=await run().catch(error=>({errors:[error.message],warnings:[]}))
if(result){
  if(process.argv.includes('--json'))console.log(JSON.stringify(result))
  else{
    if(result.pages!==undefined)console.log(result.pages+' 页 · '+result.errors.length+' 错误 · '+result.warnings.length+' 提醒')
    for(const text of result.errors)console.error(text)
    for(const text of result.warnings)console.warn(text)
    if(result.output)console.log(result.output)
  }
  if(result.errors.length)process.exitCode=1
}
