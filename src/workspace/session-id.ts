// DSH 0.3 publishes the id on Agent and Session; pre-0.3 tools exposed header.id.
// Never use a client-selected session if the host identities disagree.
export type AgentIdentity={id?:string;session?:{id?:string;header?:{id?:string}}}
export function sessionOf(agent?:AgentIdentity) {
  const ids=[agent?.id,agent?.session?.id,agent?.session?.header?.id].filter(id=>id!==undefined)
  const first=ids[0]
  return typeof first==='string' && first && ids.every(id=>id===first) ? first : undefined
}
