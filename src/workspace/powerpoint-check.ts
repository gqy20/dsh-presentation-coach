import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {lstat,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,join,posix} from 'node:path'
import {promisify} from 'node:util'
import {DOMParser} from '@xmldom/xmldom'
import JSZip from 'jszip'
import type {MediaCheck} from '../studio/powerpoint-check'

const invalid='仅可检查本次导出的标准 PPTX，请检查文件及素材是否完整'
const unsafe='文件含外部资源或非标准嵌入内容，未启动演示应用'
const mb=1024*1024
type Counts=Map<number,[number,number,number]>

// Inspect the original package without extracting any paths or decoding media into RAM.
export async function inspectPptx(bytes:Buffer,expected?:Counts):Promise<MediaCheck>{
  if(bytes.length<4||bytes.length>256*mb||bytes.readUInt32LE()!==0x04034b50)throw Error(invalid)
  const zip=await JSZip.loadAsync(bytes).catch(()=>{throw Error(invalid)})
  const entries=Object.values(zip.files)
  if(entries.length>12000||!zip.file('ppt/presentation.xml')||!zip.file('ppt/slides/slide1.xml')||!zip.file('[Content_Types].xml'))throw Error(invalid)
  const result:MediaCheck={videos:0,audios:0,issues:[]}
  const sizes=new Map<string,number>()
  let total=0,xmlBytes=0
  for(const file of entries){
    if(file.dir)continue
    if(file.unsafeOriginalName!==file.name||!/^[\w./[\]-]+$/.test(file.name)||
      !/\.(?:rels|xml|png|jpe?g|gif|svg|mp4|mp3|xlsx)$/i.test(file.name)||/activeX|vbaProject|oleObject/i.test(file.name))throw Error(unsafe)
    // JSZip 3.10 stores the original central-directory size on loaded entries.
    const n=(file as unknown as {_data?:{uncompressedSize:number}})._data?.uncompressedSize??0
    if(!Number.isSafeInteger(n)||n<0||(total+=n)>768*mb)throw Error(invalid)
    sizes.set(file.name,n)
  }
  const rels=new Map<number,Map<string,{type:string;part:string}>>()
  const embeds:{page:number;kind:string;id:string}[]=[]
  for(const file of entries){
    if(file.dir||!(/\.(?:rels|xml)$/i.test(file.name)))continue
    const n=sizes.get(file.name)!
    if(n>8*mb||(xmlBytes+=n)>64*mb)throw Error(invalid)
    const chunks:Buffer[]=[]
    let size=0
    await new Promise<void>((resolve,reject)=>{
      const stream=file.nodeStream()
      stream.on('data',(chunk:Buffer)=>{
        if((size+=chunk.length)>n){stream.pause();reject(Error(invalid));return}
        chunks.push(chunk)
      }).on('end',resolve).on('error',()=>reject(Error(invalid)))
    })
    const xml=Buffer.concat(chunks).toString('utf8')
    if(/<!DOCTYPE|<!ENTITY|\x00/i.test(xml)||((file.name.endsWith('.rels')||file.name==='[Content_Types].xml')&&/macroEnabled|vbaProject|oleObject|activeX/i.test(xml)))throw Error(unsafe)
    if(file.name==='[Content_Types].xml'&&!xml.includes('application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml'))throw Error(invalid)
    const page=Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(file.name)?.[1])
    if(!page&&!file.name.endsWith('.rels'))continue
    const doc=new DOMParser({onError:()=>{throw Error(invalid)}}).parseFromString(xml,'application/xml')
    if(page){
      const charts=doc.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/chart','chart').length
      if(charts)expected?.set(page,[charts,0,0])
      for(const kind of ['videoFile','audioFile','media'])for(const item of Array.from(doc.getElementsByTagNameNS('*',kind)))
        embeds.push({page,kind,id:item.getAttribute(kind==='media'?'r:embed':'r:link')||''})
      continue
    }
    const slide=Number(/^ppt\/slides\/_rels\/slide(\d+)\.xml\.rels$/.exec(file.name)?.[1])
    const relationships=new Map<string,{type:string;part:string}>()
    if(slide)rels.set(slide,relationships)
    for(const rel of Array.from(doc.getElementsByTagNameNS('*','Relationship'))){
      const type=rel.getAttribute('Type')?.split('/').at(-1),target=rel.getAttribute('Target')||'',id=rel.getAttribute('Id')
      if(!id||!type||!target||relationships.has(id))throw Error(invalid)
      if(type==='hyperlink'&&/^https?:\/\//i.test(target)&&rel.getAttribute('TargetMode')==='External')continue
      if(rel.getAttribute('TargetMode')==='External'||/[:\\%]|^\/\//.test(target))throw Error(unsafe)
      const part=posix.resolve('/',posix.dirname(file.name),'..',target).slice(1)
      relationships.set(id,{type,part})
    }
  }
  const bad=new Set<number>()
  for(const {page,kind,id} of embeds){
    const rel=rels.get(page)?.get(id)
    // PptxGenJS 4 emits a:videoFile for both formats. Require the audio
    // relationship and the MP3 target to agree before counting it as sound.
    const type=kind==='videoFile'&&rel?.type==='audio'?'audio':kind.replace('File','')
    if(!rel||rel.type!==type||!sizes.get(rel.part)||!/^ppt\/media\/.+\.(mp3|mp4)$/i.test(rel.part)||
      (type!=='media'&&!rel.part.endsWith(type==='video'?'.mp4':'.mp3'))){bad.add(page);continue}
    if(type==='video')result.videos++
    if(type==='audio')result.audios++
    if(expected&&(type==='video'||type==='audio')){
      const row=expected.get(page)??[0,0,0]
      row[type==='video'?1:2]++
      expected.set(page,row)
    }
  }
  if(bad.size)result.issues.push(`PPTX 第 ${[...bad].slice(0,20).join('、')}${bad.size>20?' 等':''} 页媒体引用或文件缺失`)
  return result
}

// A randomly named presentation is the only document we ever save or close.
// In particular, never use the active document or quit the user's PowerPoint.
const mac=`on run argv
  set sourceFile to (POSIX file (item 1 of argv)) as alias
  set destFile to POSIX file (item 2 of argv)
  set copyName to item 3 of argv
  tell application id "com.microsoft.Powerpoint"
    with timeout of 100 seconds
      set phase to "open"
      try
        open sourceFile
        set phase to "locate"
        repeat 100 times
          if exists presentation copyName then exit repeat
          delay 0.1
        end repeat
        set copyDoc to presentation copyName
        set phase to "save"
        save copyDoc in destFile as save as PDF
        set phase to "close"
        close copyDoc saving no
      on error msg number n
        try
          close presentation copyName saving no
        end try
        error ("coach-" & phase & " " & (n as text)) number n
      end try
    end timeout
  end tell
end run`
const keynote=`on run argv
  set src to (POSIX file (item 1 of argv)) as alias
  set dst to POSIX file (item 2 of argv)
  set copyStem to item 3 of argv
  set copyID to missing value
  set phase to "open"
  tell application id "com.apple.Keynote"
    with timeout of 100 seconds
      try
        set priorIDs to id of every document
        open src
        set phase to "locate"
        repeat 100 times
          set matchesFound to (every document whose name starts with copyStem)
          if (count of matchesFound) > 0 then exit repeat
          delay 0.1
        end repeat
        if (count of matchesFound) is not 1 then error number -1728
        set candidateID to id of item 1 of matchesFound
        if priorIDs contains candidateID then error number -1728
        if (name of document id candidateID) does not start with copyStem then error number -1728
        set copyID to candidateID
        set report to ""
        repeat with k from 4 to count of argv
          set pageIndex to (item k of argv) as integer
          try
            tell slide pageIndex of document id copyID
              set report to report & pageIndex & ":" & (count of charts) & ":" & (count of movies) & ":" & (count of audio clips) & linefeed
            end tell
          end try
        end repeat
        set phase to "save"
        -- Keynote's print-date key is Kxpd. AppleScript resolves bare date as its own type.
        export document id copyID to dst as PDF with properties {export style:IndividualSlides, all stages:false, skipped slides:false, borders:false, slide numbers:false, «class Kxpd»:false, include comments:false, PDF image quality:Best}
        set phase to "close"
        close document id copyID saving no
        return report
      on error msg number n
        if copyID is not missing value then
          try
            close document id copyID saving no
          end try
        end if
        error ("coach-" & phase & " " & (n as text)) number n
      end try
    end timeout
  end tell
end run`
const windows=`$ErrorActionPreference = 'Stop'
$app = New-Object -ComObject PowerPoint.Application
$doc = $null
try {
  $previous = $app.AutomationSecurity
  try {
    $app.AutomationSecurity = 3
    $doc = $app.Presentations.Open($env:COACH_COPY, -1, 0, 0)
  } finally { $app.AutomationSecurity = $previous }
  $doc.SaveAs($env:COACH_PDF, 32)
} finally {
  if ($null -ne $doc) { $doc.Close() }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}`
const run=promisify(execFile)
function macFailure(error:unknown,engine:string){
  const stderr=String((error as {stderr?:string})?.stderr??'')
  const code=stderr.match(/\((-\d+)\)\s*$/)?.[1]
  if(engine==='Keynote'&&code==='-600')return 'Keynote 进程不可用。请保存工作并重新打开 Keynote，或选择已导出的 PDF 核对。'
  if(engine==='Keynote'&&code==='-1700'&&stderr.includes('coach-save'))return 'Keynote 无法转换 PDF 导出参数（-1700），请改用手动选择 Keynote PDF 核对。'
  if(engine==='Keynote'&&code==='-609')return 'Keynote 连接中断，可能已退出。请改用手动选择 Keynote PDF 核对。'
  if(code==='-1743')return `macOS 未授权自动化，请在系统设置 → 隐私与安全性 → 自动化中检查对 ${engine} 的控制权限`
  if(code==='-1712')return `${engine} 响应超时，请检查是否有首次启动、登录或文件访问提示`
  if(code==='-128')return `已取消 ${engine} 核对`
  const phase=stderr.match(/coach-(open|locate|save|close) /)?.[1]
  const step=phase==='open'?'打开测试副本':phase==='locate'?'定位已打开的副本':phase==='save'?'生成 PDF':phase==='close'?'关闭测试副本':'转换测试副本'
  return `${engine} 未能${step}${code?`（${code}）`:''}。请检查桌面版是否已完成首次启动、是否有待处理的提示，以及文件访问权限。`
}
async function convert(source:string,dest:string,platform:'darwin'|'win32'){
  const options={timeout:120000,windowsHide:true,maxBuffer:65536}
  if(platform==='darwin')await run('/usr/bin/osascript',['-e',mac,source,dest,basename(source)],options)
  else await run(join(process.env.SystemRoot??'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-STA','-Command',windows],{...options,env:{...process.env,COACH_COPY:source,COACH_PDF:dest}})
}
let checking=false
type Renderer=(...args:Parameters<typeof convert>)=>Promise<void|string>
export function checkKeynote(bytes:Buffer,platform=process.platform,render?:Renderer){
  if(platform!=='darwin')throw Error('Keynote 核对仅支持 macOS')
  const expected:Counts=new Map()
  const native=async(source:string,dest:string)=>{
    const pages=[...expected.keys()]
    if(pages.length>100||pages.some(n=>!Number.isSafeInteger(n)||n<1||n>100))throw Error(invalid)
    const {stdout}=await run('/usr/bin/osascript',['-e',keynote,source,dest,basename(source,'.pptx'),...pages.map(String)],{timeout:120000,maxBuffer:65536})
    return stdout
  }
  return checkPowerPoint(bytes,platform,render??native,'Keynote',expected)
}
export async function checkPowerPoint(bytes:Buffer,platform=process.platform,render:Renderer=convert,engine='PowerPoint',expected?:Counts){
  if(platform!=='darwin'&&platform!=='win32')throw Error('本机 PowerPoint 静态检查仅支持 macOS 和 Windows')
  if(checking)throw Error('另一份静态检查正在进行中')
  checking=true
  try{
    const media=await inspectPptx(bytes,expected)
    const directory=await mkdtemp(join(await realpath(tmpdir()),'dsh-ppt-check-'))
    try{
      const source=join(directory,randomUUID()+'.pptx'),dest=join(directory,'render.pdf')
      await writeFile(source,bytes,{mode:0o600,flag:'wx'})
      let report
      try{report=await render(source,dest,platform)}catch(error){
        if((error as {killed?:boolean})?.killed)throw Error(`${engine} 检查超时，请核对是否有等待响应的窗口`)
        if(platform==='darwin')throw Error(macFailure(error,engine))
        throw Error('PowerPoint 未能转换临时副本，请检查桌面版安装、自动化授权和文件访问权限')
      }
      if(expected&&typeof report==='string'){
        const rows=new Map(report.trim().split(/\r?\n/).map(line=>{const [n,...values]=line.split(':').map(Number);return [n,values]}))
        const missing:string[]=[],unverified:number[]=[]
        for(const [n,want] of [...expected].sort(([a],[b])=>a-b)){
          const got=rows.get(n)
          if(!got||got.length!==3||!got.every(Number.isSafeInteger)){unverified.push(n);continue}
          const lost=['图表','视频','音频'].filter((_,i)=>got[i]<want[i])
          if(lost.length)missing.push(`第 ${n} 页${lost.join('、')}`)
        }
        if(missing.length)media.issues.push(`Keynote 导入后对象减少，请核对${missing.slice(0,15).join('，')}${missing.length>15?'等':''}。`)
        if(unverified.length)media.issues.push(`无法核实 Keynote 第 ${unverified.slice(0,15).join('、')} 页的对象数量。`)
      }
      const stat=await lstat(dest).catch(()=>null)
      if(!stat?.isFile()||stat.size>256*mb)throw Error(`${engine} 未返回可读取的 PDF 或文件超过 256 MB`)
      const pdf=await readFile(dest)
      if(pdf.toString('ascii',0,5)!=='%PDF-'||!pdf.subarray(-1024).includes('%%EOF'))throw Error(`${engine} 未生成完整 PDF`)
      return {pdf,media,platform}
    }finally{
      await rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{throw Error(`未能清理 ${engine} 检查副本，请关闭临时演示文稿并检查系统临时目录`)})
    }
  }finally{checking=false}
}
