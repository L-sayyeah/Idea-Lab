import {strict as assert} from 'node:assert'
import {randomBytes} from 'node:crypto'
import {mock} from 'node:test'
import {pool} from '../server/store.ts'
import {describe,getAccount,storeAccount} from '../server/githubAccounts.ts'
import {validateBody} from '../server/inputs.ts'

// Run without a database, real GitHub credentials or a network connection.
const records=new Map<number,string>()
const original=process.env.PAYLOAD_SECRET
process.env.PAYLOAD_SECRET=randomBytes(32).toString('hex')
mock.method(pool,'query',async(sql:string,[user,secret]:[number,string?])=>{
 assert.match(sql,/lab\.github_accounts/)
 if(secret)records.set(user,secret)
 return {rows:records.has(user)?[{secret:records.get(user)}]:[]}
})
try{
 for(const op of ['disconnect','connect','repos','link','sync','finish','installed']){
  assert.throws(()=>validateBody('/api/github/'+op,{account:17}))
 }
 const first={kind:'token',login:'alpha',token:'github_pat_fixture'} as const
 const second={kind:'app',login:'beta',app:7,pem:'dummy private key',installation:15} as const
 const status=await storeAccount(17,first)
 assert.equal(describe(await getAccount(18)).kind,'none')
 assert(!JSON.stringify(status).includes(first.token))
 assert(!records.get(17)!.includes(first.token))
 const other=await storeAccount(18,second)
 assert(!JSON.stringify(other).includes(second.pem))
 assert.deepEqual(await getAccount(17),first)
 assert.deepEqual(await getAccount(18),second)
 records.set(18,records.get(17)!)
 await assert.rejects(()=>getAccount(18),{status:409})
 console.log('通过 · 独立 GitHub 授权、敏感字段过滤、跨账号密文校验与请求限制')
}finally{
 mock.restoreAll()
 if(original===undefined)delete process.env.PAYLOAD_SECRET
 else process.env.PAYLOAD_SECRET=original
 await pool.end()
}
