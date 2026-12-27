import type {PoolClient} from 'pg'
import {imageCountLimit,journalImageTokens} from '../src/journalImages.ts'
import {ensure,pool,Problem} from './store.ts'
import {encodeWebP} from './media.ts'

// Read permissions follow the *current* journal entry, including changes to
// sharing, project membership and the unlinking of a deleted project.
export async function readJournalImage(account:number,token:string):Promise<Buffer>{
 const result=await pool.query(`SELECT a.image FROM lab.journal_images a
  JOIN lab.journal j ON j.id=a.entry
  WHERE a.token=$1 AND (j.author=$2 OR EXISTS(
   SELECT 1 FROM public.ideas i WHERE i.id=j.team_idea AND
    (i.account_id=$2 OR EXISTS(SELECT 1 FROM lab.idea_members m WHERE m.idea=i.id AND m.account=$2))
  ))`,[token,account])
 ensure(result.rowCount,'日志图片不存在。',404)
 return result.rows[0].image
}

export async function saveWithImages(body:string,uploads:unknown,write:(c:PoolClient)=>Promise<number>){
 const files=uploads??[]
 ensure(Array.isArray(files)&&files.every(f=>f instanceof File),'请选择有效的日志图片。')
 let tokens:string[]
 try{tokens=journalImageTokens(body)}
 catch{throw new Problem('无法解析日志图片，请检查 Markdown 格式。')}
 ensure(tokens.length<=imageCountLimit,'每条日志最多插入 6 张图片。')
 ensure(files.every(f=>tokens.includes(f.name)),'上传的图片未在正文中使用，请检查图片位置。')
 const existing=tokens.filter(token=>!files.some(f=>f.name===token))
 // Decode sequentially and before opening the transaction so large images
 // neither hold database locks nor allocate six full-size bitmaps at once.
 const images:{token:string;image:Buffer}[]=[]
 for(const f of files)images.push({token:f.name,image:await encodeWebP(f,2560,2560)})
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  const id=await write(c)
  if(existing.length){
   const found=await c.query('SELECT token FROM lab.journal_images WHERE entry=$1 AND token=ANY($2::text[])',[id,existing])
   ensure(found.rowCount===existing.length,'正文中的图片已失效或属于其他日志，请重新插入。')
  }
  await c.query('DELETE FROM lab.journal_images WHERE entry=$1 AND NOT (token=ANY($2::text[]))',[id,tokens])
  for(const {token,image} of images){
   const added=await c.query('INSERT INTO lab.journal_images(token,entry,image) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[token,id,image])
   ensure(added.rowCount,'图片标识重复，请重新插入。')
  }
  await c.query('COMMIT')
  return id
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
