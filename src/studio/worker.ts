import {compile,type Job} from './export'
export * from './compiler'

if(typeof document==='undefined'&&typeof self!=='undefined'){
  self.onmessage=async({data}:MessageEvent<Job>)=>{
    try{
      const result=await compile(data)
      self.postMessage(result,{transfer:result.pdfSource?[result.buffer,result.pdfSource]:[result.buffer]})
    }catch(e){self.postMessage({error:e instanceof Error?e.message:'无法生成演示文稿'})}
  }
}
