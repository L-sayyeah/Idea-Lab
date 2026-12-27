import {encodeWebP} from './media.ts'
import {ensure,pool,recordId} from './store.ts'

// Positive preset numbers remain stable. A negative art value references a
// private, immutable image, so restoring an idea revision also restores its cover.
export async function initCovers(){
 await pool.query(`
  CREATE TABLE IF NOT EXISTS lab.idea_covers(
   id serial PRIMARY KEY,
   idea int NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
   image bytea NOT NULL
  );
  CREATE INDEX IF NOT EXISTS covers_by_idea ON lab.idea_covers(idea);
 `)
}

export async function encodeCover(file:File){
 ensure(file.size>0&&file.size<=10*1024*1024,'封面不能为空，大小不能超过 10 MB。')
 return encodeWebP(file,1800,1440)
}

export async function readCover(account:number,idea:number,id:number):Promise<Buffer>{
 recordId(idea);recordId(id)
 // Members can see only the current image. History is owner-only.
 const result=await pool.query(`SELECT c.image FROM lab.idea_covers c JOIN public.ideas i ON i.id=c.idea
  WHERE c.id=$1 AND i.id=$2 AND (i.account_id=$3 OR (i.art=-c.id AND EXISTS(
   SELECT 1 FROM lab.idea_members m WHERE m.idea=i.id AND m.account=$3)))`,[id,idea,account])
 ensure(result.rowCount,'封面不存在。',404)
 return result.rows[0].image
}
