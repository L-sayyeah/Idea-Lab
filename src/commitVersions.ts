import type {Change,CodeTag} from './integration.ts'
import type {Batch,Manager} from './automation.ts'

// Match exact tags first. A release commit may also list the source commits
// included by the release script. Never map by date or by adjacency.
export function labelCommits(items:Change[],tags:CodeTag[],batches:Batch[],state?:Manager,known:Change[]=[]){
 const all=[...new Map([...known,...items].map(c=>[c.sha,c])).values()]
 const labels=new Map<string,Set<string>>()
 function mark(sha:string,label:string){
  if(!sha)return
  const list=labels.get(sha)||new Set<string>()
  list.add(label);labels.set(sha,list)
 }
 for(const {sha,tag} of tags){
  mark(sha,tag)
  const release=all.find(c=>c.sha===sha)
  if(!release?.releaseRefs||!release.title.startsWith('chore(release): '+tag+' '))continue
  for(const ref of release.releaseRefs){
   const hits=all.filter(c=>c.sha.startsWith(ref))
   if(hits.length===1&&hits[0].sha!==sha)mark(hits[0].sha,'归入 '+tag)
  }
 }
 for(const batch of batches){
  if(batch.reason.includes('GitHub'))continue
  for(const sha of new Set([batch.sha,...batch.notes.map(n=>n.sha)])){
   if(!tags.some(t=>t.sha===sha&&t.tag.replace(/^v/i,'')===batch.version))mark(sha,'本地 v'+batch.version)
  }
 }
 for(const c of state?.pending||[])mark(c.sha,'大版本待确认')
 if(state?.pendingRemote)mark(state.pendingRemote.sha,'大版本待确认')
 return items.map(c=>({...c,badges:[...(labels.get(c.sha)||[])]}))
}
