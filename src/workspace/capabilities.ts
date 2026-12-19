export function capabilities(platform:string){
  return {platform,office:platform==='win32'}
}

export const legacyPptMessage='当前环境无法直接打开旧版 PPT。请先用 PowerPoint 另存为 PPTX，或导出为 PDF 后试讲。'
