import {randomUUID} from 'node:crypto'
import {ensure,pool} from '../store.ts'
import {fields,vault,version} from './store.ts'
import {analyze,filePath,kindOf} from './format.ts'
import {insertFile,saveFile,type Imported} from './indexing.ts'
import {journalImagePath} from '../../src/journalImages.ts'
import {refKey} from '../../src/knowledge/types.ts'

// Take one consistent snapshot of the author's personal entry and its own
// attachments. The restricted vault role never needs access to journal tables.
export async function fromJournal(account:number,data:any,live:()=>boolean){
 fields(data,'id version path')
 ensure(Number.isSafeInteger(data.id)&&data.id>0&&data.id<=2147483647,'日志编号无效。')
 const path=filePath(data.path)
 ensure(kindOf(path)==='md','日志只能存为 Markdown 笔记。')
 const {rows}=await pool.query<{body:string;version:number;token:string|null;image:Buffer|null}>(`
  SELECT j.body,j.version,a.token,a.image FROM lab.journal j
  LEFT JOIN lab.journal_images a ON a.entry=j.id
  WHERE j.author=$1 AND j.id=$2 AND j.idea IS NULL AND j.team_idea IS NULL`,[account,data.id])
 ensure(rows.length,'找不到这篇个人日志。',404)
 ensure(rows[0].version===version(data.version),'原日志已变更，请刷新后重试。',409)
 let body=rows[0].body
 const images:Imported[]=[]
 const relative='../'.repeat(path.split('/').length-1)
 for(const {token,image} of rows){
  if(!token||!image)continue
  const attachment='附件/日志-'+randomUUID()+'.webp'
  images.push({kind:'image',path:attachment,bytes:image,mime:'image/webp'})
  body=body.replaceAll(journalImagePath(token),relative+attachment)
 }
 const note=analyze(path,body)
 ensure(images.every(i=>note.refs.includes(refKey(relative+i.path,false))),
  '部分图片没有使用标准 Markdown 图片语法。请在原日志中重新插入这些图片后再保存。')
 return vault(account,true,async c=>{
  for(const image of images)await insertFile(c,account,image)
  const saved=await saveFile(c,account,note)
  ensure(live(),'登录状态已更新。',401)
  return saved
 })
}
