import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

export function channel(version,tag) {
  const m=/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(preview|beta|rc)\.(?:0|[1-9]\d*))?$/.exec(version)
  if(!m || tag!=='v'+version)throw Error('标签与包版本不一致或版本格式无效')
  return m[1]==='rc'?'next':m[1]??'latest'
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const {version}=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
  console.log(channel(version,process.argv[2]))
}
