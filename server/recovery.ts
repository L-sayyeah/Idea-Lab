import {createCipheriv,createDecipheriv,createHmac,randomBytes,randomInt,timingSafeEqual} from 'node:crypto'
import nodemailer from 'nodemailer'
import {clean,db,ensure,pool} from './store.ts'

const mac=(purpose:string,value:string)=>createHmac('sha256',process.env.PAYLOAD_SECRET!)
 .update('idea-lab/recovery/v1/'+purpose+'\0').update(value).digest()
export const normalize=(input:unknown)=>{
 const email=clean(input,180,true).toLowerCase()
 ensure(/^[^@\s<>(),;:"\\\[\]\x00-\x1f]+@[^@\s<>(),;:"\\\[\]\x00-\x1f]+\.[a-z0-9-]+$/i.test(email),'请填写正确的注册邮箱。')
 return email
}
function seal(email:string,secret:string){
 const iv=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',mac('mail',email),iv)
 const bytes=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()])
 return Buffer.concat([iv,cipher.getAuthTag(),bytes])
}
function open(email:string,bytes:Buffer){
 const cipher=createDecipheriv('aes-256-gcm',mac('mail',email),bytes.subarray(0,12))
 cipher.setAuthTag(bytes.subarray(12,28))
 return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8')
}
function transport(user:string,pass:string){
 return nodemailer.createTransport({
  host:'smtp.163.com',port:465,secure:true,auth:{user,pass},tls:{minVersion:'TLSv1.2',rejectUnauthorized:true},
  connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,
  disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false
 })
}

export async function initRecovery(){
 await pool.query(`
 CREATE TABLE IF NOT EXISTS lab.system_mail(
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  sender text NOT NULL,secret bytea NOT NULL,failed boolean NOT NULL DEFAULT false
 );
 CREATE TABLE IF NOT EXISTS lab.recovery_requests(
  recipient bytea NOT NULL, sent_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE INDEX IF NOT EXISTS recovery_window ON lab.recovery_requests(sent_at);
 CREATE TABLE IF NOT EXISTS lab.recovery_codes(
  recipient bytea PRIMARY KEY,account int REFERENCES public.users ON DELETE CASCADE,
  nonce bytea NOT NULL, digest bytea NOT NULL, attempts int NOT NULL DEFAULT 0,
  expires timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
 );
 CREATE OR REPLACE FUNCTION lab.cancel_recovery() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  DELETE FROM lab.recovery_codes WHERE account=OLD.id;
  RETURN NULL;
 END $$;
 CREATE OR REPLACE TRIGGER cancel_recovery AFTER UPDATE OF hash,email ON public.users
 FOR EACH ROW WHEN (OLD.hash IS DISTINCT FROM NEW.hash OR OLD.email IS DISTINCT FROM NEW.email)
 EXECUTE FUNCTION lab.cancel_recovery();`)
 const purge=()=>pool.query("DELETE FROM lab.recovery_codes WHERE expires<=now(); DELETE FROM lab.recovery_requests WHERE sent_at<=now()-interval '1 hour'").catch(()=>{})
 await purge()
 setInterval(purge,600000).unref()
}

const windowTimes:number[]=[]
export function recoveryRate(){
 const now=Date.now()
 while(windowTimes.length&&windowTimes[0]<=now-60000)windowTimes.shift()
 ensure(windowTimes.length<90,'验证请求较多，请稍后重试。',429)
 windowTimes.push(now)
}

type Mail={sender:string;secret:Buffer}
type Purpose='register'|'reset'
async function send(config:Mail,recipient:string,code:string,purpose:Purpose,nonce:Buffer){
 const action={register:'注册账号',reset:'重置密码'}[purpose]
 const client=transport(config.sender,open(config.sender,config.secret))
 let failed=false
 try{
  await client.sendMail({
   from:{name:'Idea Lab',address:config.sender},to:[{name:'',address:recipient}],
   envelope:{from:config.sender,to:[recipient]},
   subject:'Idea Lab · '+action+'验证码',
   text:['你正在申请使用此邮箱在 Idea Lab '+action+'。','','验证码　'+code,'','10 分钟内有效，仅可使用一次。请勿转发或向他人透露。','如果并非你本人操作，请忽略此邮件。'].join('\n')
  })
 }catch{
  failed=true
  await pool.query('DELETE FROM lab.recovery_codes WHERE recipient=$1 AND nonce=$2',[mac(purpose,recipient),nonce])
 }finally{client.close()}
 await pool.query('UPDATE lab.system_mail SET failed=$1 WHERE secret=$2',[failed,config.secret])
}

// Request and redemption run in the same write queue as login and password
// changes. SMTP delivery runs separately so it cannot expose account existence.
export async function requestCode(input:unknown,purpose:Purpose){
 const email=normalize(input)
 const sender=process.env.IDEALAB_MAIL_USER?.trim().toLowerCase(),auth=process.env.IDEALAB_MAIL_AUTH
 const config=(await pool.query<Mail>('SELECT sender,secret FROM lab.system_mail')).rows[0]
  || (sender&&/^[a-z0-9._-]+@163\.com$/.test(sender)&&auth?{sender,secret:seal(sender,auth)}:null)
 ensure(config,'发信邮箱尚未配置，请联系平台管理员。',503)
 const recipient=mac('quota:'+purpose,email)
 const accepted=await pool.query(`INSERT INTO lab.recovery_requests(recipient)
  SELECT $1 WHERE NOT EXISTS(SELECT 1 FROM lab.recovery_requests WHERE recipient=$1 AND sent_at>now()-interval '60 seconds')
  AND (SELECT count(*) FROM lab.recovery_requests WHERE recipient=$1 AND sent_at>now()-interval '1 hour')<5
  AND (SELECT count(*) FROM lab.recovery_requests WHERE sent_at>now()-interval '1 minute')<20`,[recipient])
 if(accepted.rowCount){
  const code=String(randomInt(1000000)).padStart(6,'0'),nonce=randomBytes(16)
  const digest=mac('code:'+purpose,nonce.toString('hex')+':'+email+':'+code)
  const row=(await pool.query(`INSERT INTO lab.recovery_codes(recipient,account,nonce,digest)
   SELECT $4,u.id,$2,$3 FROM (SELECT 1) seed LEFT JOIN public.users u ON u.email=$1
   WHERE (u.id IS NULL)=$5 AND NOT EXISTS(SELECT 1 FROM lab.account_policy WHERE account=u.id AND disabled)
   ON CONFLICT(recipient) DO UPDATE SET account=excluded.account,nonce=excluded.nonce,digest=excluded.digest,expires=excluded.expires,attempts=0
   RETURNING account`,[email,nonce,digest,mac(purpose,email),purpose==='register'])).rows[0]
  if(row)void send(config,email,code,purpose,nonce).catch(()=>console.warn('System mail delivery unavailable.'))
 }
 return {ok:true}
}

export async function consumeCode(input:unknown,code:unknown,purpose:Purpose){
 const email=normalize(input)
 const invalid='验证码无效或已过期，请检查邮箱或重新获取。'
 ensure(typeof code==='string'&&/^\d{6}$/.test(code),invalid)
 const result=await pool.query(`UPDATE lab.recovery_codes r SET attempts=r.attempts+1
  WHERE recipient=$1 AND r.expires>now() AND r.attempts<5
  RETURNING r.account,r.nonce,r.digest`,[mac(purpose,email)])
 const row=result.rows[0]
 const digest=mac('code:'+purpose,(row?.nonce||Buffer.alloc(16)).toString('hex')+':'+email+':'+code)
 ensure(timingSafeEqual(digest,row?.digest||Buffer.alloc(32))&&row,invalid)
 const consumed=await pool.query('DELETE FROM lab.recovery_codes WHERE recipient=$1 AND nonce=$2 AND expires>now() RETURNING account',[mac(purpose,email),row.nonce])
 ensure(consumed.rowCount,invalid)
 return row.account as number|null
}
export async function resetPassword(input:unknown,code:unknown,password:string){
 const account=await consumeCode(input,code,'reset')
 ensure(account&&!(await pool.query('SELECT 1 FROM lab.account_policy WHERE account=$1 AND disabled',[account])).rowCount,'请重新获取验证码。')
 await db.update({collection:'users',id:account,data:{password,mustChange:false,loginAttempts:0,lockUntil:null}})
 return account
}
