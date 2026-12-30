import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,stat} from 'node:fs/promises'
import sharp from 'sharp'
import {isAllowed} from '../scripts/package-files.mjs'

const json=async path=>JSON.parse(await readFile(path,'utf8'))
test('市场标题、语言、关键词和图标在源码和安装包中可用',async()=>{
  const pkg=await json('package.json')
  assert.equal(pkg.license,'MIT')
  for(const keyword of ['dsh-plugin','deepseek-harness'])assert.ok(pkg.keywords.includes(keyword))
  for(const lang of ['zh','en']){
    const {meta}=await json('locale/'+lang+'.json')
    assert.equal(pkg.dsh.catalog.summary[lang],meta.description)
    assert.match(meta.description,/^[^\r\n]{1,200}$/u)
    assert.ok(isAllowed(meta.detail)&&pkg.files.includes(meta.detail))
  }
  assert.equal(pkg.exports['./package.json'],'./package.json')
  assert.ok(isAllowed('LICENSE')&&isAllowed('icon.png'))
  const {width,height,format}=await sharp(pkg.icon).metadata()
  assert.equal(width,height)
  assert.equal(format,'png')
  assert.ok((await stat(pkg.icon)).size<=32768)
  const capabilities=pkg.dsh.catalog.capabilities
  assert.ok(capabilities.length<=20&&capabilities.every(s=>s.length>=1&&s.length<=64))
})
test('市场截图指向仓库内的真实图片，且不进入插件安装包',async()=>{
  const images=await json('screenshots.json')
  assert.ok(images.length>=1&&images.length<=8)
  assert.equal(new Set(images).size,images.length)
  for(const file of images){
    assert.match(file,/^docs\/media\/[\w-]+\.png$/)
    assert.equal((await sharp(file).metadata()).format,'png')
    assert.ok(!isAllowed(file))
  }
})
