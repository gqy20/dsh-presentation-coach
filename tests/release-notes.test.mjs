import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {entry, releaseNotes} from '../scripts/release-notes.mjs'

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const fixture = [
  '## [Unreleased]', '- 未来功能',
  '## [1.0.1-rc.2]', '### 修复', '- 修复录音', '~~~', '## [示例]', '~~~',
  '## [1.0.1] - 2026-12-14', '- 正式版内容',
  '## [1.0.0]', '- 旧版内容'
].join('\r\n')

test('当前版本必须有独立说明且随包分发',()=>{
  const pkg = JSON.parse(read('package.json'))
  assert.ok(pkg.files.includes('CHANGELOG.md'))
  const body = releaseNotes(read('CHANGELOG.md'),pkg,'v'+pkg.version)
  assert.ok(body.includes(pkg.name+'@'+pkg.version))
  assert.match(body,/SHA256SUMS/)
  assert.doesNotMatch(body,/^## \[/m)
})

test('提取完整版本，区分候选与正式渠道，兼容 Windows 换行和代码块',()=>{
  const pkg = {name:'@test/coach',version:'1.0.1-rc.2'}
  const body = releaseNotes(fixture,pkg,'v'+pkg.version)
  assert.match(body,/修复录音/)
  assert.match(body,/## \[示例\]/)
  assert.match(body,/预发布版本/)
  assert.match(body,/next/)
  assert.doesNotMatch(body,/未来功能|正式版内容|旧版内容/)
  const stable = releaseNotes(fixture,{...pkg,version:'1.0.1'},'v1.0.1')
  assert.match(stable,/正式版内容/)
  assert.match(stable,/latest/)
  assert.doesNotMatch(stable,/预发布版本|修复录音/)
})

test('缺失、重复、空节、注释占位、未闭合代码块或标签错配时拒绝',()=>{
  const h='## [1.0.1]'
  for(const text of ['## [Unreleased]\n- 草稿',fixture+'\n'+h,h+'\n### 变更',
    h+'\n<!--\n- 草稿\n-->',h+'\n- 变更\n~~~',h+'\n-   ']){
    assert.throws(()=>entry(text,'1.0.1'))
  }
  assert.throws(()=>releaseNotes(fixture,{name:'test',version:'1.0.1'},'v1.0.0'))
})
