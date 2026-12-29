export const operationLabels={quieter:'减轻视觉重量',bolder:'强化重点',distill:'精简装饰',polish:'精修对比度'} as const
export type DesignOperation=keyof typeof operationLabels
