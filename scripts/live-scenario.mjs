import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {parse} from 'yaml'

const idPattern=/^[a-z0-9][a-z0-9-]{1,39}$/
const expectKeys=new Set(['saved','pages','notes','title','seconds','layout','export'])
const pageKeys=['title','seconds','layout']

function fail(message){throw Error('测试场景无效：'+message)}

function pageExpect(value,label){
  if(!value||typeof value!=='object'||Array.isArray(value))fail(label+' 应为 {page, equals}')
  if(!Number.isInteger(value.page)||value.page<1||value.page>100)fail(label+'.page 应为 1–100 的整数')
  if(!['string','number'].includes(typeof value.equals))fail(label+'.equals 应为字符串或数字')
}

export function validateScenario(value){
  if(!value||typeof value!=='object')fail('缺少场景内容')
  if(!idPattern.test(value.id??''))fail('id 需为 2–40 位小写字母、数字或连字符')
  if(!Number.isInteger(value.version)||value.version<1)fail('version 需为正整数')
  if(!Array.isArray(value.steps)||!value.steps.length||value.steps.length>12)fail('steps 需为 1–12 项')
  const ids=new Set()
  for(const [index,step] of value.steps.entries()){
    const label='第 '+(index+1)+' 步'
    if(!step||typeof step!=='object')fail(label+'不是对象')
    if(!idPattern.test(step.id??''))fail(label+' id 无效')
    if(ids.has(step.id))fail('步骤 id 重复：'+step.id)
    ids.add(step.id)
    if(typeof step.prompt!=='string'||!step.prompt.trim()||step.prompt.length>8000)fail(label+' prompt 需为 1–8000 字符')
    if(step.expect===undefined)continue
    if(!step.expect||typeof step.expect!=='object'||Array.isArray(step.expect))fail(label+' expect 应为对象')
    for(const key of Object.keys(step.expect))if(!expectKeys.has(key))fail(label+' 含未知断言 '+key)
    for(const key of ['saved','pages','notes']){
      const item=step.expect[key]
      if(item===undefined)continue
      if(key==='saved'){if(typeof item!=='boolean')fail(label+' saved 应为布尔值')}
      else if(!Number.isInteger(item)||item<0||item>100)fail(label+' '+key+' 应为 0–100 的整数')
    }
    for(const key of pageKeys)if(step.expect[key]!==undefined)pageExpect(step.expect[key],label+'.'+key)
    const file=step.expect.export
    if(file!==undefined){
      if(!file||typeof file!=='object'||Array.isArray(file))fail(label+'.export 应为对象')
      if(!['pptx','pdf','both'].includes(file.format))fail(label+'.export.format 需为 pptx、pdf 或 both')
      for(const key of ['slides','notes'])if(file[key]!==undefined&&(!Number.isInteger(file[key])||file[key]<0))fail(label+'.export.'+key+' 应为非负整数')
    }
  }
  return value
}

export function loadScenario(file){
  const value=validateScenario(parse(readFileSync(file,'utf8')))
  const hash=createHash('sha256').update(JSON.stringify({id:value.id,version:value.version,steps:value.steps})).digest('hex').slice(0,12)
  return {...value,file,hash}
}
