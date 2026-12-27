import assert from 'node:assert/strict'
import pg from 'pg'
import {journalExcerpt} from '../server/journalExcerpt.ts'

// Read-only checks against PostgreSQL expressions, no workspace tables required.
const client=new pg.Client({connectionString:process.env.DATABASE_URL})
const url='/api/journal-images/'+'abcdef12'.repeat(4)
await client.connect()
try{
 for(const n of [110,180,500,720]){
  const prefix='甲'.repeat(n-31)
  const text='普通日志 📷\n[说明](https://example.com)'
  const examples=[
   [null,null],[text,text],['乙'.repeat(n+1),'乙'.repeat(n)],
   ['文档 ![原型]('+url+')。![]('+url+')','文档 [图片]原型。[图片]'],
   ['<img src="'+url+'">','<img src="[图片]">'],['[id]: '+url,'[id]: [图片]'],
   [prefix+url,prefix+'[图片]']
  ]
  for(const [body,want] of examples){
   const result=await client.query(`SELECT ${journalExcerpt(n)} AS excerpt FROM (SELECT $1::text AS body) j`,[body])
   assert.equal(result.rows[0].excerpt,want)
  }
 }
 console.log('通过 · 日志摘要隐去图片地址、保留说明和普通文本、截断不暴露图片编号')
}finally{await client.end()}
