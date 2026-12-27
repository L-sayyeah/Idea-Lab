import {createHash} from 'node:crypto'
import {pool,ensure} from './store.ts'
import {isPageStyle,type PageStyle} from '../src/appearance.ts'

export async function initPlatform(){
 await pool.query(`
 CREATE TABLE IF NOT EXISTS lab.account_policy(
  account int PRIMARY KEY REFERENCES public.users ON DELETE CASCADE,
  disabled boolean NOT NULL DEFAULT false, publishing boolean NOT NULL DEFAULT false,
  last_login timestamptz, last_active timestamptz
 );
 ALTER TABLE lab.account_policy ADD COLUMN IF NOT EXISTS page_style text NOT NULL DEFAULT 'studio';
 CREATE OR REPLACE FUNCTION lab.add_account_policy() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  INSERT INTO lab.account_policy(account,publishing) VALUES(NEW.id,NEW.role='owner') ON CONFLICT DO NOTHING;
  RETURN NEW;
 END $$;
 CREATE OR REPLACE TRIGGER add_account_policy AFTER INSERT ON public.users FOR EACH ROW EXECUTE FUNCTION lab.add_account_policy();
 INSERT INTO lab.account_policy(account,publishing) SELECT id,role='owner' FROM public.users ON CONFLICT DO NOTHING;
 `)
}
export async function policy(account:number):Promise<{publishing:boolean;style:PageStyle}>{
 const row=(await pool.query('SELECT publishing,disabled,page_style FROM lab.account_policy WHERE account=$1',[account])).rows[0]
 ensure(row&&!row.disabled,'账号已停用，请联系平台管理员。',403)
 return {publishing:!!row.publishing,style:isPageStyle(row.page_style)?row.page_style:'studio'}
}
export async function saveAppearance(account:number,style:unknown){
 ensure(isPageStyle(style),'请选择有效的页面风格。')
 const changed=await pool.query('UPDATE lab.account_policy SET page_style=$2 WHERE account=$1 AND NOT disabled',[account,style])
 ensure(changed.rowCount,'账号不可用。',403)
 return style
}
export async function registration():Promise<string>{
 if(!(await pool.query("SELECT to_regclass('lab.platform_settings') AS settings")).rows[0].settings)return 'open'
 return (await pool.query('SELECT registration FROM lab.platform_settings')).rows[0].registration
}
const digest=(s:string)=>createHash('sha256').update(s).digest()
export async function registrationGate(input:unknown,claim:boolean){
 const mode=await registration()
 ensure(mode!=='closed','自助注册已关闭。',403)
 if(mode==='open')return async()=>{}
 const message='请填写有效的平台注册邀请码。'
 ensure(typeof input==='string'&&/^[a-f0-9]{24}$/i.test(input.trim()),message,403)
 const valid=' WHERE digest=$1 AND NOT revoked AND used IS NULL AND expires>now()'
 const result=await pool.query(claim?'UPDATE lab.registration_invites SET used=now()'+valid+' RETURNING id':'SELECT id FROM lab.registration_invites'+valid,[digest(input.trim().toLowerCase())])
 ensure(result.rowCount,message,403)
 return async()=>{await pool.query('UPDATE lab.registration_invites SET used=NULL WHERE id=$1',[result.rows[0].id])}
}
