import { analysisRules, promptHash, promptText, promptVersion, questionLimit } from '../prompts'

export type DefinitionId = 'session' | 'question' | 'research' | 'hooks' | 'evidence' | 'project'

export const defaultRule = '文献导读：优先追问结论与证据之间缺少的推理。'

export { analysisRules, questionLimit }

const materialBoundary = promptText.question.materialBoundary!
export const instructions = {
  review: analysisRules.review.join('\n'),
  question: [promptText.question.role!, ...analysisRules.question, promptText.question.instruction!, materialBoundary].join('\n'),
  research: [promptText.research.role!, ...analysisRules.research, promptText.research.instruction!, materialBoundary].join('\n'),
}

export const promptMeta = { version: promptVersion, hash: promptHash }
