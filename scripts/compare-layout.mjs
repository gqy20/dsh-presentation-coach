import {chromium} from 'playwright-core'
import {readFile,writeFile,access} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
const root=process.argv[2]
if(!root)throw Error('请指定 check:powerpoint 输出的目录')
const report=[]
const browser=await chromium.launch({channel:'chrome'})
try{
const page=await browser.newPage({viewport:{width:960,height:2340}})
await page.setContent('<style>body{margin:0;display:grid;grid-template-columns:repeat(3,320px)}img{width:320px;height:180px}</style>')
for(const [name,pages] of Object.entries({paper:[4,5,7,8,9],lesson7:[8,13,17],'proposal-defense':[17,18,23,25,43]})){
if(name==='proposal-defense'&&!await access(join(root,name+'-sample.pdf')).then(()=>true,()=>false))continue
execFileSync('pdftoppm',['-png','-scale-to','1280',join(root,name+'-sample.pdf'),join(root,name+'-pdf')],{windowsHide:true})
for(const [i,n] of pages.entries()){
const images=await Promise.all([name+'-preview-'+n+'.png',name+'/'+n+'.png',name+'-pdf-'+(i+1)+'.png'].map(async file=>(await readFile(join(root,file))).toString('base64')))
const diffs=await page.evaluate(async images=>{
 const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90
 const ctx=canvas.getContext('2d',{willReadFrequently:true})
 const rows=[]
 for(const data of images){
 const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();document.body.append(img)
 ctx.fillStyle='white';ctx.fillRect(0,0,160,90);ctx.drawImage(img,0,0,160,90);rows.push(ctx.getImageData(0,0,160,90).data)
 }
 return rows.slice(1).map(r=>Math.round(r.reduce((s,v,i)=>s+Math.abs(v-rows[0][i]),0)/r.length/255*1000)/10)
},images)
report.push({name,page:n,pptx:diffs[0],pdf:diffs[1]})
console.log(name,n,diffs)
}}
await writeFile(join(root,'visual-diff.json'),JSON.stringify(report,null,2))
await page.setViewportSize({width:960,height:180*report.length})
await page.screenshot({path:join(root,'compare.png')})
}finally{await browser.close()}
