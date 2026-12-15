import {readFileSync,globSync,statSync} from 'node:fs'
import {readEvents} from './session-usage.mjs'

export class LiveError extends Error{
  constructor(code,message){super(message);this.code=code}
}

export function listSessions(home){
  return globSync(home.replaceAll('\\','/')+'/sessions/*/*/session.v4.jsonl.zstd')
}

export async function findSession(before,prompt,timeout,home,startedAt=Date.now()){
  const deadline=Date.now()+timeout
  while(Date.now()<deadline){
    for(const file of listSessions(home)){
      if(before.has(file)&&statSync(file).mtimeMs<startedAt)continue
      try{
        const rows=readEvents(readFileSync(file))
        if(rows.some(row=>row.type==='user/message'&&row.data.content?.[0]?.text===prompt))return file
      }catch{}
    }
    await new Promise(resolve=>setTimeout(resolve,500))
  }
  throw new LiveError('SESSION_NOT_FOUND','未找到本轮会话文件')
}

export async function waitTurn(file,turn,timeout){
  const deadline=Date.now()+timeout
  while(Date.now()<deadline){
    try{
      const rows=readEvents(readFileSync(file))
      if(rows.some(row=>row.type==='turn/end'&&row.data?.turn===turn))return rows
    }catch{}
    await new Promise(resolve=>setTimeout(resolve,500))
  }
  throw new LiveError('TURN_TIMEOUT','第 '+turn+' 轮等待超时')
}
