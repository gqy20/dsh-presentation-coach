import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { buildPromptData } from '../scripts/build-prompts.mjs'

const definitions = JSON.parse(await readFile(new URL('../definitions.json', import.meta.url), 'utf8'))
const generated = await buildPromptData()

test('definitions.json 由 prompts/ 生成且提示词版本一致', () => {
  assert.equal(definitions.promptVersion, generated.promptVersion)
  assert.equal(definitions.promptHash, generated.promptHash)
  assert.match(definitions.promptHash, /^[a-f0-9]{64}$/)
  assert.deepEqual(definitions.analysisRules, generated.analysisRules)
  assert.deepEqual(definitions.prompts, generated.prompts)
})

test('工具描述保留模型必须遵守的枚举和占位符', () => {
  const { prompts } = generated
  assert.match(prompts.question.toolDescription, /partial/)
  assert.match(prompts.question.toolDescription, /answered/)
  for (const relation of ['supports', 'partial', 'contradicts', 'unrelated', 'uncertain'])
    assert.ok(prompts.review.toolDescription.includes(relation), relation)
  assert.match(prompts.studio.linked, /\{\{page\}\}/)
  assert.match(prompts.studio.linked, /\{\{section\}\}/)
  assert.match(prompts.studio.toolGate, /\{\{ref\}\}/)
})
