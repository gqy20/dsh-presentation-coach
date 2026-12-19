import {api} from './transport'
import {capabilities} from './capabilities'

// Ask the host: a remote browser may run on a different OS.
let pending:Promise<ReturnType<typeof capabilities>>|undefined
export function hostCapabilities(){
  return pending??=api('capabilities').then(result=>capabilities(result.platform)).catch(()=>{
    pending=undefined
    // Older hosts only expose the conversion endpoint.
    return {platform:'unknown',office:true}
  })
}
