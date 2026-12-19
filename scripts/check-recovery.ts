import {strict as assert} from 'node:assert'
import {randomUUID} from 'node:crypto'
import {pool} from '../server/store.ts'
import {testCode} from './testInbox.ts'
assert.equal(process.env.MAIL_TEST,'isolated')
assert.equal(new URL(process.env.DATABASE_URL!).hostname,'idealab-mail-db')
const origin='http://127.0.0.1:4310'
function client(){
 let cookie='',binding=''
 return async(path:string,data?:object,status=200)=>{
  const res=await fetch(origin+'/api/'+path,{method:data?'POST':'GET',
   headers:{cookie,'x-idea-session':binding,origin,'content-type':'application/json'},body:JSON.stringify(data)})
  if(res.headers.get('set-cookie')){
   cookie=res.headers.get('set-cookie')!.split(';')[0];binding=res.headers.get('x-idea-session')||''
  }
  const out=await res.json()
  assert.equal(res.status,status,path+' '+(out.error||res.status))
  return out
 }
}
const primary=client(),user=client(),anon=client(),device=client()
const email=randomUUID()+'@example.org',password=randomUUID(),newPassword=randomUUID()
const owner={email:'owner@example.org',password:'fixture-only-owner-test'}
if((await primary('session')).setup)await primary('setup',{...owner,name:'首个账号'})
else await primary('login',owner)
const account={email,password,name:'邮箱验证用户'}
await anon('register',account,400)
await anon('register/code',{email,role:'owner'},400)
await anon('register/code',{email})
await anon('register/code',{email})
const signup=await testCode(email,'register')
assert.ok(/^\d{6}$/.test(signup))
await anon('password/reset',{email,code:signup,password:newPassword},400)
await anon('register',{...account,code:signup,email:'other@example.org'},400)
const member=await user('register',{...account,code:signup})
assert.equal(member.publishing,false)
await anon('register',{...account,code:signup},400)
await device('login',{email,password})
console.log('PASS email verification, single-use registration, cross-address and role boundaries')
const reset=(code:string)=>({email,code,password:newPassword})
assert.deepEqual(await anon('password/code',{email:'unknown@example.org'}),await anon('password/code',{email}))
const first=await testCode(email,'reset')
assert.equal((await pool.query('SELECT count(*)::int AS n FROM lab.recovery_codes WHERE account=$1',[member.id])).rows[0].n,1)
await anon('password/reset',{...reset(first),password:'short'},400)
await anon('password/reset',{...reset(first),account:member.id},400)
await anon('password/reset',{...reset(first),email:'other@example.org'},400)
const wrong=first==='000000'?'111111':'000000'
for(let i=0;i<5;i++)await anon('password/reset',reset(wrong),400)
await anon('password/reset',reset(first),400)
async function resend(index:number){
 await pool.query("UPDATE lab.recovery_requests SET sent_at=sent_at-interval '61 seconds'")
 await anon('password/code',{email})
 return testCode(email,'reset',index)
}
const second=await resend(2)
await pool.query("UPDATE lab.recovery_codes SET expires=now()-interval '1 second' WHERE account=$1",[member.id])
await anon('password/reset',reset(second),400)
const third=await resend(3)
const fourth=await resend(4)
if(third!==fourth)await anon('password/reset',reset(third),400)
const attempts=await Promise.allSettled([anon('password/reset',reset(fourth)),anon('password/reset',reset(fourth))])
assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1)
await anon('password/reset',reset(fourth),400)
assert.equal((await user('session')).user,null)
assert.equal((await device('session')).user,null)
await anon('login',{email,password},401)
assert.equal((await anon('login',{email,password:newPassword})).id,member.id)
assert.equal((await primary('session')).user.publishing,true)
const project=await anon('ideas',{description:'private-'+randomUUID()})
assert.equal(project.access,'owner')
const api='ideas/'+project.id+'/showcase'
await anon(api,{action:'publish'},403)
console.log('PASS uniform response, expiry, resend replacement, retry cap, concurrent redemption, old sessions and password revoked')
await pool.end()
