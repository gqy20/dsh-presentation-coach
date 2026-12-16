import {typography,type Run} from './geometry'

export const westernFonts=['Times New Roman','Arial','Georgia','Microsoft YaHei','Consolas']
export const codeFonts=['Consolas','Courier New']
export type FontOptions={latinFont?:string;codeFont?:string;latinScale?:number}
export function checkFonts(options:FontOptions){
  const {latinFont,latinScale,codeFont}=options
  if(latinFont!==undefined&&!westernFonts.includes(latinFont))throw Error('未知西文字体')
  if(codeFont!==undefined&&!codeFonts.includes(codeFont))throw Error('未知代码字体')
  if(latinScale!==undefined&&(!Number.isInteger(latinScale)||latinScale<90||latinScale>110))throw Error('西文字号比例须为 90–110 的整数')
}
export function mixedRuns(text:string,runs:Run[]|undefined,size:number,options:FontOptions){
  const result:Run[]=[]
  for(const run of runs??[{text,bold:false}]){
    if(run.font){
      result.push(run.font===typography.code?{...run,font:options.codeFont??typography.code}:run)
      continue
    }
    // Keep full-width punctuation with the Chinese face. Preserve emphasis and links.
    for(const part of run.text.split(/([\x20-\x7e\p{Script=Latin}\p{Script=Greek}µ°±×÷−–≤≥⁰-₉²³]+)/u)){
      if(!part)continue
      if(/^[\x20-\x7e\p{Script=Latin}\p{Script=Greek}µ°±×÷−–≤≥⁰-₉²³]/u.test(part)){
        result.push({...run,text:part,font:options.latinFont??westernFonts[0],
          ...(options.latinScale&&options.latinScale!==100&&{size:(run.size??size)*options.latinScale/100})})
      }else result.push({...run,text:part})
    }
  }
  return result
}
