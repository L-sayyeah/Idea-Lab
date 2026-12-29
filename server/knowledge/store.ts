import type {PoolClient} from 'pg'
import {pool,ensure} from '../store.ts'
import {defaultPlugins,type Plugins} from '../../src/knowledge/types.ts'

// The standard Docker database initializes its owner as a superuser. Never
// perform vault requests with that role. No login or password is created.
let runtime=''
const tables=['kb_settings','kb_files','kb_links','kb_wiki_runs','kb_wiki_cards','kb_wiki_edges','kb_wiki_steps']
export async function initKnowledge(){
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  const {rows:[role]}=await c.query(`SELECT rolsuper,rolbypassrls,
   (SELECT oid::text FROM pg_database WHERE datname=current_database()) AS db
   FROM pg_roles WHERE rolname=current_user`)
  if(role.rolsuper||role.rolbypassrls){
   runtime='idealab_kb_'+role.db
   const check=await c.query('SELECT rolcanlogin,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=$1',[runtime])
   if(!check.rowCount){
    ensure(role.rolsuper,'知识库需要无 BYPASSRLS 权限的运行角色。')
    await c.query(`CREATE ROLE ${runtime} NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS`)
   }else{
    const r=check.rows[0]
    ensure(!r.rolcanlogin&&!r.rolsuper&&!r.rolbypassrls,'知识库运行角色的权限不正确。')
   }
  }
  await c.query(`
   CREATE TABLE IF NOT EXISTS lab.kb_settings(
    account integer PRIMARY KEY REFERENCES public.users ON DELETE CASCADE,
    plugins jsonb NOT NULL DEFAULT '{}'
   );
   CREATE TABLE IF NOT EXISTS lab.kb_files(
    account integer NOT NULL REFERENCES public.users ON DELETE CASCADE,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    path text NOT NULL, key text NOT NULL,
    kind text NOT NULL CHECK(kind IN ('md','base','canvas','image')),
    body text NOT NULL DEFAULT '', bytes bytea, mime text,
    aliases text[] NOT NULL DEFAULT '{}', tags text[] NOT NULL DEFAULT '{}',
    properties jsonb NOT NULL DEFAULT '{}', refs text[] NOT NULL DEFAULT '{}',
    version integer NOT NULL DEFAULT 1, updated timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(account,id), UNIQUE(account,key),
    CHECK ((kind='image')=(bytes IS NOT NULL))
   );
   CREATE INDEX IF NOT EXISTS kb_recent ON lab.kb_files(account,updated DESC,id);
   CREATE TABLE IF NOT EXISTS lab.kb_links(
    account integer NOT NULL, src uuid NOT NULL, ref text NOT NULL, dst uuid NOT NULL,
    PRIMARY KEY(account,src,ref),
    FOREIGN KEY(account,src) REFERENCES lab.kb_files(account,id) ON DELETE CASCADE,
    FOREIGN KEY(account,dst) REFERENCES lab.kb_files(account,id) ON DELETE CASCADE
   );
   CREATE INDEX IF NOT EXISTS kb_incoming ON lab.kb_links(account,dst,src);
   ALTER TABLE lab.kb_settings ADD COLUMN IF NOT EXISTS curator jsonb NOT NULL DEFAULT '{}';
   ALTER TABLE lab.kb_files ADD COLUMN IF NOT EXISTS wiki_ready boolean;
   ALTER TABLE lab.kb_files ADD COLUMN IF NOT EXISTS wiki_read boolean NOT NULL DEFAULT false;
   ALTER TABLE lab.kb_files ADD COLUMN IF NOT EXISTS discovery jsonb;
   ALTER TABLE lab.kb_files ADD COLUMN IF NOT EXISTS ignored uuid[] NOT NULL DEFAULT '{}';
   CREATE INDEX IF NOT EXISTS kb_unindexed ON lab.kb_files(account) WHERE kind='md' AND discovery IS NULL;
   CREATE TABLE IF NOT EXISTS lab.kb_wiki_runs(
    account integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    id uuid NOT NULL DEFAULT gen_random_uuid(), at timestamptz NOT NULL DEFAULT clock_timestamp(),
    model text NOT NULL, automatic boolean NOT NULL, skills text[] NOT NULL,
    notes int NOT NULL, edges int NOT NULL DEFAULT 0, undone boolean NOT NULL DEFAULT false,
    PRIMARY KEY(account,id)
   );
   CREATE INDEX IF NOT EXISTS kb_wiki_recent ON lab.kb_wiki_runs(account,at DESC);
   ALTER TABLE lab.kb_wiki_runs ADD COLUMN IF NOT EXISTS origin text;
   CREATE TABLE IF NOT EXISTS lab.kb_wiki_cards(
    account integer NOT NULL, src uuid NOT NULL, version int NOT NULL, run uuid NOT NULL,
    category text NOT NULL, summary text NOT NULL, tags text[] NOT NULL, topics jsonb NOT NULL,
    evidence text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(account,src),
    FOREIGN KEY(account,src) REFERENCES lab.kb_files(account,id) ON DELETE CASCADE,
    FOREIGN KEY(account,run) REFERENCES lab.kb_wiki_runs(account,id) ON DELETE CASCADE
   );
   CREATE INDEX IF NOT EXISTS kb_wiki_origin ON lab.kb_wiki_cards(account,run);
   ALTER TABLE lab.kb_wiki_cards ADD COLUMN IF NOT EXISTS digest jsonb;
   CREATE TABLE IF NOT EXISTS lab.kb_wiki_steps(
    account integer NOT NULL,src uuid NOT NULL,version integer NOT NULL,
    signature text NOT NULL,done integer NOT NULL,total integer NOT NULL,
    pieces jsonb NOT NULL,updated timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(account,src),
    FOREIGN KEY(account,src) REFERENCES lab.kb_files(account,id) ON DELETE CASCADE
   );
   CREATE TABLE IF NOT EXISTS lab.kb_wiki_edges(
    account integer NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),src uuid NOT NULL,dst uuid NOT NULL,
    label text NOT NULL, reason text NOT NULL, src_quote text NOT NULL,dst_quote text NOT NULL,
    PRIMARY KEY(account,id), CHECK(src<>dst),
    FOREIGN KEY(account,src) REFERENCES lab.kb_wiki_cards(account,src) ON DELETE CASCADE,
    FOREIGN KEY(account,dst) REFERENCES lab.kb_files(account,id) ON DELETE CASCADE
   );
   CREATE UNIQUE INDEX IF NOT EXISTS kb_wiki_pair ON lab.kb_wiki_edges(account,least(src,dst),greatest(src,dst));
   CREATE INDEX IF NOT EXISTS kb_wiki_dst ON lab.kb_wiki_edges(account,dst);
   CREATE INDEX IF NOT EXISTS kb_wiki_src ON lab.kb_wiki_edges(account,src);
  `)
  for(const name of tables){
   await c.query(`ALTER TABLE lab.${name} ENABLE ROW LEVEL SECURITY;
    ALTER TABLE lab.${name} FORCE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS kb_account ON lab.${name};
    CREATE POLICY kb_account ON lab.${name}
    USING (account=nullif(current_setting('idea.kb_account',true),'')::int)
    WITH CHECK (account=nullif(current_setting('idea.kb_account',true),'')::int)`)
  }
  if(runtime)await c.query(`GRANT USAGE ON SCHEMA lab TO ${runtime};
    GRANT SELECT,INSERT,UPDATE,DELETE ON ${tables.map(t=>'lab.'+t).join(',')} TO ${runtime}`)
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}

// Scope the identity, role and any write lock to one transaction on one pool client.
export async function vault<T>(account:number,write:boolean,run:(c:PoolClient)=>Promise<T>){
 ensure(Number.isSafeInteger(account)&&account>0,'请先登录。',401)
 const c=await pool.connect()
 try{
  await c.query(write?'BEGIN':'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  if(runtime)await c.query('SET LOCAL ROLE '+runtime)
  const {rows:[r]}=await c.query(`SELECT set_config('idea.kb_account',$1,true),
    ${tables.map(t=>"row_security_active('lab."+t+"')").join(' AND ')} AS guarded`,[String(account)])
  ensure(r.guarded,'知识库访问保护未生效。',503)
  if(write)await c.query('SELECT pg_advisory_xact_lock(191674,$1::int)',[account])
  const result=await run(c)
  await c.query('COMMIT')
  return result
 }catch(e){
  await c.query('ROLLBACK')
  ensure((e as {code?:string}).code!=='23505','已有同名文件，请更换名称或路径。',409)
  throw e
 }finally{c.release()}
}
export async function settings(c:PoolClient,account:number):Promise<Plugins>{
 const {rows}=await c.query('SELECT plugins FROM lab.kb_settings WHERE account=$1',[account])
 return {...defaultPlugins,...rows[0]?.plugins}
}
export async function plugin(c:PoolClient,account:number,key:keyof Plugins){
 ensure((await settings(c,account))[key],'该插件已关闭，可在知识库的插件设置中开启。',403)
}
export function uuid(value:unknown):string{
 ensure(typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value),'文件编号无效。')
 return value
}
export function version(v:unknown){
 ensure(typeof v==='number'&&Number.isSafeInteger(v)&&v>0,'版本号无效。')
 return v
}
export function pageNumber(value:unknown){
 if(value===undefined)return 0
 ensure(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=100000,'页码无效。')
 return value
}
export function fields(data:unknown,keys:string){
 ensure(data&&typeof data==='object'&&!Array.isArray(data)&&Object.keys(data).every(k=>keys.split(' ').includes(k)),'请求包含不允许的字段。')
}
export const summary=`id,path,kind,updated`
