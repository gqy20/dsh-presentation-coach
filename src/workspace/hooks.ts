// 插件内的两个事件处理入口，回调由当前演讲会话提供。
export function onCaption<T extends { final: boolean }>(caption: T, enqueueAnalysis: (value: T) => void) {
  if (caption.final) enqueueAnalysis(caption)
}

export function onQuestion(question: string, startResearch: (question: string) => void) {
  if (question) startResearch(question)
}
