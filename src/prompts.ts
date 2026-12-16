import definitions from '../definitions.json'

export type PromptName = 'question' | 'research' | 'review' | 'studio'
export type PromptText = {
  role?: string
  rules?: string[]
  instruction?: string
  procedure?: string
  toolDescription: string
  help?: Record<string,string>
  materialBoundary?: string
  dataIntro?: string
  linked?: string
  autoApplyOn?: string
  autoApplyOff?: string
  pageScope?: string
  batchScope?: string
  emphasisOn?: string
  emphasisOff?: string
  toolGate?: string
  safety?: string
}

export const promptVersion = definitions.promptVersion
export const promptHash = definitions.promptHash
export const promptText = definitions.prompts as Record<PromptName, PromptText>
export const analysisRules = definitions.analysisRules as {
  question: string[]
  research: string[]
  review: string[]
}
export const questionLimit = Number(definitions.rules.find(rule => rule.key === 'maxQuestionChars')!.value)
