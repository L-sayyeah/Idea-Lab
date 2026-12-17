import {unlink} from 'node:fs/promises'
import {pool} from './history.ts'
import {ensure} from './store.ts'

// The DB commit revokes access first. Keep a durable list of private files to
// unlink so a crash or locked file can't strand them after their rows are gone.
export async function cleanupDeletedFiles(names?:string[]){
 if(names?.length===0)return true
 try{
  const queued=await pool.query<{name:string}>(`
   SELECT disk_name::text AS name FROM lab.pending_file_deletions d
   WHERE ($1::uuid[] IS NULL OR disk_name=ANY($1))
   AND NOT EXISTS (SELECT 1 FROM public.assets a WHERE a.disk_name=d.disk_name::text)`,[names??null])
  const done:string[]=[]
  for(const {name} of queued.rows){
   try{await unlink('data/uploads/'+name)}
   catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')continue}
   done.push(name)
  }
  if(done.length)await pool.query('DELETE FROM lab.pending_file_deletions WHERE disk_name=ANY($1::uuid[])',[done])
  if(done.length===queued.rows.length)return true
 }catch{ /* Retry after a service restart. */ }
 console.warn('Some deleted attachments are pending cleanup.')
 return false
}

export async function deleteIdea(account:number,id:number,data:{confirmId?:unknown;expected?:unknown}){
 ensure(Number.isSafeInteger(id)&&id>0&&id<=2147483647&&data.confirmId===id&&typeof data.expected==='string',
  '请在创意详情中确认删除。')
 const c=await pool.connect()
 let names:string[]=[]
 try{
  await c.query('BEGIN')
  const row=(await c.query('SELECT updated_at,snapshot FROM public.ideas WHERE id=$1 AND account_id=$2 FOR UPDATE',[id,account])).rows[0]
  ensure(row,'创意已删除或不存在，请刷新创意库。',404)
  ensure(!row.snapshot,'作品仍在展示，请先在「管理作品」中撤下作品。',409)
  ensure(row.updated_at.toISOString()===data.expected,'这条创意已有更新，请刷新后重新确认。',409)
  const files=await c.query<{name:string}>(`
   WITH removed AS (DELETE FROM public.assets WHERE idea_id=$1 RETURNING disk_name)
   INSERT INTO lab.pending_file_deletions(disk_name)
   SELECT disk_name::uuid FROM removed ON CONFLICT DO NOTHING RETURNING disk_name::text AS name`,[id])
  names=files.rows.map(f=>f.name)
  await c.query('DELETE FROM public.experiments WHERE idea_id=$1',[id])
  // Foreign keys cascade to lab.revisions, lab.project and lab.code_marks.
  await c.query('DELETE FROM public.ideas WHERE id=$1',[id])
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 return {ok:true,cleanupPending:!await cleanupDeletedFiles(names)}
}
