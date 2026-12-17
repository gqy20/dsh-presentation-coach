export type PickerScope={
  effect(setup:()=>()=>void):void
  uiWorkspace:{pickDirectory():Promise<string|null>}
}
let service:PickerScope['uiWorkspace']|undefined
export function registerPicker(scope:PickerScope){
  scope.effect(()=>{
    const picker=scope.uiWorkspace
    service=picker
    return ()=>{if(service===picker)service=undefined}
  })
}
export async function pickDirectory(){
  // Match the desktop bridge used by DSH's own directory picker.
  const desktop=(globalThis as typeof globalThis & {__DSH_DIRECTORY_PICKER__?:{pick():Promise<string|null>}}).__DSH_DIRECTORY_PICKER__
  if(desktop)return desktop.pick()
  if(service)return service.pickDirectory()
  throw Error('当前环境无法打开文件夹，请手动输入路径')
}
