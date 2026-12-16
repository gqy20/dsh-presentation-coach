// Compiles the human-authored prompt files into definitions.json.
//
// definitions.json remains the single runtime and settings-page source of
// truth; YAML is only the authoring layer. `--check` fails when the generated
// file is stale so CI never ships a prompt edit that was not compiled.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const promptDir = join(root, 'prompts')
const definitionPath = join(root, 'definitions.json')

const agents = {
  question: { tool: 'coach_question', rules: true, instruction: true, procedure: false },
  research: { tool: 'coach_sources', rules: true, instruction: true, procedure: true },
  review: { tool: 'coach_review', rules: true, instruction: true, procedure: false },
  studio: { tool: 'ppt_studio', rules: false, instruction: false, procedure: false },
}
const studioFields = ['linked', 'autoApplyOn', 'autoApplyOff', 'pageScope', 'batchScope', 'emphasisOn', 'emphasisOff', 'toolGate', 'safety']
const studioPlaceholders = { linked: ['{{page}}', '{{section}}'], batchScope:['{{range}}'], toolGate: ['{{ref}}'] }

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function text(value, name) {
  assert(typeof value === 'string' && value.trim(), `${name} 不能为空`)
  return value.trim()
}

async function yaml(name) {
  const source = await readFile(join(promptDir, name), 'utf8')
  return parse(source)
}

export async function buildPromptData() {
  const manifest = await yaml('manifest.yaml')
  assert(Number.isInteger(manifest.version) && manifest.version > 0, 'manifest.version 必须是正整数')
  const materialBoundary = text(manifest.shared?.materialBoundary, 'shared.materialBoundary')
  const dataIntro = text(manifest.shared?.dataIntro, 'shared.dataIntro')

  const loaded = {}
  for (const [name, expected] of Object.entries(agents)) {
    const data = await yaml(`${name}.yaml`)
    assert(data.agent === name, `${name}.yaml 的 agent 必须是 ${name}`)
    assert(data.tool?.name === expected.tool, `${name}.yaml 的 tool.name 必须是 ${expected.tool}`)
    const toolDescription = text(data.tool?.description, `${name}.tool.description`)
    if (expected.rules) {
      assert(Array.isArray(data.rules) && data.rules.length > 0, `${name}.rules 不能为空`)
      data.rules = data.rules.map((rule, index) => text(rule, `${name}.rules[${index}]`))
    }
    if (expected.instruction) data.instruction = text(data.instruction, `${name}.instruction`)
    if (expected.procedure) data.procedure = text(data.procedure, `${name}.procedure`)
    if (name === 'studio') {
      for (const topic of ['create','images','elements','style','layout','structure','footer','export','edit']) {
        text(data.tool.help?.[topic], `studio.tool.help.${topic}`)
      }
      for (const field of studioFields) {
        data[field] = text(data[field], `${name}.${field}`)
        for (const marker of studioPlaceholders[field] ?? []) {
          assert(data[field].includes(marker), `${name}.${field} 缺少占位符 ${marker}`)
        }
      }
    }
    loaded[name] = { ...data, tool: { ...data.tool, description: toolDescription } }
  }

  const analysisRules = {
    question: loaded.question.rules,
    research: loaded.research.rules,
    review: loaded.review.rules,
  }
  const prompts = {
    question: {
      role: loaded.question.role,
      instruction: loaded.question.instruction,
      toolDescription: loaded.question.tool.description,
      materialBoundary,
      dataIntro,
    },
    research: {
      role: loaded.research.role,
      instruction: loaded.research.instruction,
      procedure: loaded.research.procedure,
      toolDescription: loaded.research.tool.description,
      materialBoundary,
      dataIntro,
    },
    review: {
      instruction: loaded.review.instruction,
      toolDescription: loaded.review.tool.description,
    },
    studio: {
      linked: loaded.studio.linked,
      autoApplyOn: loaded.studio.autoApplyOn,
      autoApplyOff: loaded.studio.autoApplyOff,
      pageScope: loaded.studio.pageScope,
      batchScope: loaded.studio.batchScope,
      emphasisOn: loaded.studio.emphasisOn,
      emphasisOff: loaded.studio.emphasisOff,
      toolGate: loaded.studio.toolGate,
      safety: loaded.studio.safety,
      toolDescription: loaded.studio.tool.description,
      help: loaded.studio.tool.help,
    },
  }
  const templates=parse(await readFile(join(promptDir,'templates.yaml'),'utf8'),{merge:true})
  for(const [id,t] of Object.entries(templates)){
    for(const key of ['name','rules','title','example'])text(t[key],id+'.'+key)
    assert(!t.design?.brand&&!t.brandAssets&&!t.assets&&!JSON.stringify(t).includes('data:image/'),'内置模板不得携带品牌或素材 '+id)
    assert(['jade','academic','indigo'].includes(t.theme)&&t.footer==='page'&&t.design,'模板配置无效 '+id)
  }
  const canonical = JSON.stringify({ version: manifest.version, analysisRules, prompts, templates })
  return {
    templates,
    promptVersion: manifest.version,
    promptHash: createHash('sha256').update(canonical).digest('hex'),
    analysisRules,
    prompts,
  }
}

export async function generatedDefinitions() {
  const current = JSON.parse(await readFile(definitionPath, 'utf8'))
  const generated = await buildPromptData()
  const output = {
    version: current.version,
    promptVersion: generated.promptVersion,
    promptHash: generated.promptHash,
    rules: current.rules,
    hooks: current.hooks,
    citations: current.citations,
    analysisRules: generated.analysisRules,
    prompts: generated.prompts,
    templates: generated.templates,
  }
  return JSON.stringify(output, null, 2) + '\n'
}

async function main() {
  const check = process.argv.includes('--check')
  const next = await generatedDefinitions()
  if (check) {
    const current = await readFile(definitionPath, 'utf8')
    if (current !== next) {
      console.error('definitions.json 与 prompts/ 不同步，请运行 pnpm run build:prompts')
      process.exitCode = 1
    } else {
      console.log('prompts OK')
    }
    return
  }
  await writeFile(definitionPath, next, 'utf8')
  console.log('built definitions.json from prompts/')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
