import {createHash,createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {ensure,pool,Problem} from './store.ts'
import type {Connection} from '../src/integration.ts'

export type Account={kind:'app'|'token'|'public';login:string;token?:string;app?:number;pem?:string;slug?:string;installation?:number}
const context=(user:number)=>Buffer.from('idealab/github/account/'+user)
const key=()=>createHash('sha256').update('idealab/gh/'+process.env.PAYLOAD_SECRET).digest()
function seal(user:number,account:Account){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv)
 cipher.setAAD(context(user))
 const bytes=Buffer.concat([cipher.update(JSON.stringify(account),'utf8'),cipher.final()])
 return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64')
}
function open(secret:string,user?:number):Account{
 try{
  const bytes=Buffer.from(secret,'base64')
  const decipher=createDecipheriv('aes-256-gcm',key(),bytes.subarray(0,12))
  if(user!==undefined)decipher.setAAD(context(user))
  decipher.setAuthTag(bytes.subarray(12,28))
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8'))
 }catch{throw new Problem('无法读取授权，请恢复原 PAYLOAD_SECRET 或断开授权。',409)}
}
export const describe=(a:Account|null):Connection=>({
 login:a?.login||'',kind:a?.kind||'none',
 install:a?.slug?'https://github.com/apps/'+a.slug+'/installations/new':'',
 manage:a?.installation?'https://github.com/settings/installations/'+a.installation:''
})

export async function getAccount(user:number):Promise<Account|null>{
 const row=(await pool.query('SELECT secret FROM lab.github_accounts WHERE account=$1',[user])).rows[0]
 return row?open(row.secret,user):null
}
export async function storeAccount(user:number,account:Account){
 await pool.query(`INSERT INTO lab.github_accounts(account,secret) VALUES ($1,$2)
  ON CONFLICT(account) DO UPDATE SET secret=EXCLUDED.secret,changed=now()`,[user,seal(user,account)])
 return describe(account)
}

// Move the legacy singleton exactly once. Never let a new member inherit it,
// and never consume an undecryptable secret or overwrite a personal binding.
export async function initGitHub(){
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  await c.query(`CREATE TABLE IF NOT EXISTS lab.github_accounts(
   account int PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
   secret text NOT NULL, changed timestamptz NOT NULL DEFAULT now()
  )`)
  const legacy=(await c.query(`SELECT secret,changed,(SELECT id FROM public.users WHERE role='owner') AS owner
    FROM lab.account WHERE id=1 FOR UPDATE`)).rows[0]
  if(legacy){
   ensure(legacy.owner,'未找到旧 GitHub 授权的负责人，迁移已取消。')
   await c.query('INSERT INTO lab.github_accounts(account,secret,changed) VALUES($1,$2,$3)',
    [legacy.owner,seal(legacy.owner,open(legacy.secret)),legacy.changed])
   await c.query('DELETE FROM lab.account WHERE id=1')
  }
  await c.query('COMMIT')
 }catch(e){
  await c.query('ROLLBACK')
  throw e
 }finally{c.release()}
}
