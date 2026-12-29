import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'

const out=await build({stdin:{contents:`
 export * from './src/studio/reading-edition'
 export {canvasOf} from './src/studio/canvas'
 export {layout} from './src/studio/layout'
`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',define:{coachBuild:'"test"','process.env.NODE_ENV':'"production"'},jsx:'automatic',write:false})
const {readingStamps,readingEdition,sourceImages,emptyEdit,canvasOf,layout}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].contents).toString('base64'))
const page={id:'sample',title:'同一次停电，两种信息来源',body:'公开内容',notes:'私人讲稿',layout:'points',seconds:30,source:''}
const media={...page,id:'video',clip:'assets/test.mp4'}
const pic={data:'data:image/jpeg;base64,AA==',ratio:16/9}
const deck={name:'测试',theme:'jade',pages:[page,media,{...page,hidden:true,id:'secret',body:'隐藏页'}],
  assets:{[media.clip]:{data:'data:video/mp4;base64,AA==',ratio:1},'assets/unused.jpg':pic}}

test('阅读版沿用原片号，剔除私人内容和媒体文件，关键帧保留可编辑的时间',async()=>{
  const stamps=await readingStamps(deck),snapshot=structuredClone(deck)
  assert.equal(stamps.size,2)
  assert.equal(readingEdition(deck,new Map(),stamps).ready,false)
  for(let count=1;count<=3;count++){
    const edit={...emptyEdit(media,stamps.get(media.id)),text:'看两条个人记录。',frames:Array.from({length:count},(_,i)=>({...pic,seconds:i*5}))}
    const {edition,ready}=readingEdition(deck,new Map([[media.id,edit]]),stamps)
    assert.ok(ready);assert.equal(edition.pages.length,2)
    assert.deepEqual(edition.pages.map(p=>p.id),['sample','video'])
    assert.doesNotMatch(JSON.stringify(edition),/私人讲稿|隐藏页|video\/mp4|unused/)
    const {items}=canvasOf(edition.pages[1].canvas)
    assert.equal(items.filter(n=>n.role==='figure').length,count)
    assert.equal(items.filter(n=>n.role==='time').length,count)
    assert.ok(items.some(n=>n.text==='00:00.00'))
    assert.deepEqual(layout(edition,1).errors,[])
  }
  assert.deepEqual(deck,snapshot)
})

test('同路径替换视频后旧帧不能继续导出，重新确认文字也不会放行',async()=>{
  const base=await readingStamps(deck),edit={...emptyEdit(media,base.get(media.id)),frames:[{...pic,seconds:0}]}
  const next={...deck,assets:{[media.clip]:{data:'data:video/mp4;base64,AQ==',ratio:1}}}
  const stamps=await readingStamps(next)
  for(const entry of [edit,{...edit,base:stamps.get(media.id).base}]){
    const {ready,rows,edition}=readingEdition(next,new Map([[media.id,entry]]),stamps)
    assert.equal(ready,false);assert.match(rows[1].issue,/清除旧帧/)
    assert.ok(!JSON.stringify(edition).includes('image/jpeg'))
  }
})

test('共享原图支持无损引用和更新核对，说明页跟随重排，隐藏或删除的修改不进入导出',async()=>{
  const one={...page,layout:'figure',picture:pic},two={...page,id:'two'}
  const original={...deck,pages:[one,two]},stamps=await readingStamps(original)
  assert.equal(sourceImages(original,one).get('picture'),pic)
  const edits=new Map([[one.id,{...emptyEdit(one,stamps.get(one.id)),mode:'append',image:'picture',text:'手动修改'}]])
  const moved={...deck,pages:[two,one]},view=readingEdition(moved,edits,await readingStamps(moved))
  assert.ok(view.ready);assert.equal(view.rows[1].index,2)
  assert.equal(Object.values(view.edition.assets)[0],pic)
  assert.deepEqual(layout(view.edition,2).errors,[])
  for(const changed of [{...one,notes:'新内容'},{...one,picture:{...pic,data:pic.data+'A'}}]){
    const draft={...deck,pages:[changed]},check=readingEdition(draft,edits,await readingStamps(draft))
    assert.equal(check.ready,false);assert.ok(check.rows[0].stale)
    assert.equal(check.edition.pages[1].body,'手动修改')
  }
  for(const pages of [[two],[two,{...one,hidden:true}]]){
    const current={...deck,pages},check=readingEdition(current,edits,await readingStamps(current))
    assert.ok(check.ready);assert.doesNotMatch(JSON.stringify(check.edition),/手动修改/)
  }
})

test('长说明阻止导出，避免截字与丢弃内容；跨越一百页上限有明确提示',async()=>{
  const original={...deck,pages:Array.from({length:100},(_,i)=>({...page,id:'p'+i}))},stamps=await readingStamps(original)
  const edit={...emptyEdit(original.pages[0],stamps.get('p0')),mode:'append',text:'示例'}
  const check=readingEdition(original,new Map([['p0',edit]]),stamps)
  assert.equal(check.ready,false);assert.match(check.error,/100/)
  const long={...edit,mode:'replace',text:'不要截断我的文字。'.repeat(100)}
  const view=readingEdition(original,new Map([['p0',long]]),stamps)
  assert.equal(view.ready,false);assert.match(view.rows[0].issue,/超出/)
})
