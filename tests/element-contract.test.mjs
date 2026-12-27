import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const {outputFiles}=await build({stdin:{contents:['element-contract','agent','design-help'].map(name=>`export * from './src/studio/${name}'`).join('\n'),resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false})
const {SlideBridge,studioHelp,elementFields,validate,validateTarget,diagramFrames}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))
test('编辑、能力声明、参数帮助共用类型和取值限制',async()=>{
  const bridge=new SlideBridge()
  const {elementStyles,consistency}=JSON.parse(await bridge.tool.execute({action:'capabilities'},{signal:AbortSignal.timeout(1000)}))
  assert.deepEqual(elementStyles,{fields:elementFields,diagramFrames,unit:'px'})
  assert.deepEqual(consistency.elementAlign,elementFields.align.values)
  const help=studioHelp('elements')
  for(const [key,f] of Object.entries(elementStyles.fields)){
    assert.ok(help.includes(`${key}（${f.label}）`))
    assert.ok(help.includes(f.kinds.join('/')))
    if(f.type==='number'){
      assert.ok(help.includes(`${f.min}–${f.max}`))
      for(const n of [f.min,f.max])validate({[key]:n},'field')
      for(const n of [f.min-1,f.max+1])assert.throws(()=>validate({[key]:n},'field'),error=>error.options.field==='field.'+key)
    }
    for(const kind of ['image','text','table','rect','chart']){
      const run=()=>validateTarget(kind,{[key]:true},'field')
      if(f.kinds.includes(kind))run()
      else assert.throws(run,error=>error.options.field==='field.'+key)
    }
  }
  for(const align of elementFields.align.values){validate({align},'field');assert.ok(help.includes(align))}
  assert.throws(()=>validateTarget('chart',{color:'aabbcc'},'field'),/chart\.colors/)
  for(const [key,value] of [['font','苹方 SC'],['color','Aa09Ff']]){
    const f=elementStyles.fields[key]
    assert.ok(new RegExp(f.pattern,f.flags).test(value));validate({[key]:value},'field')
  }
})
