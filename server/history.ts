import {ensure,ideas,pool} from './store.ts'
import type {Revision} from '../src/integration.ts'
export {pool}

// A separate schema avoids altering the Payload schema. The trigger runs within
// each original write transaction, including changes made by practice records.
export async function initHistory(){
 await pool.query(`
 BEGIN;
 CREATE SCHEMA IF NOT EXISTS lab;
 CREATE TABLE IF NOT EXISTS lab.pending_file_deletions(
  disk_name uuid PRIMARY KEY
 );
 CREATE TABLE IF NOT EXISTS lab.model_settings(
  account int PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  revision text NOT NULL, encrypted text NOT NULL
 );
 CREATE TABLE IF NOT EXISTS lab.model_usage(
  account int PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  day date NOT NULL, count int NOT NULL
 );
 CREATE TABLE IF NOT EXISTS lab.account (
  id int PRIMARY KEY CHECK(id=1), secret text NOT NULL, changed timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE IF NOT EXISTS lab.project (
  idea int PRIMARY KEY REFERENCES public.ideas(id) ON DELETE CASCADE,
  feed jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now(), error text, etags jsonb NOT NULL DEFAULT '{}'
 );
 CREATE TABLE IF NOT EXISTS lab.code_marks (
  idea int NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  repo_id bigint NOT NULL, major int NOT NULL CHECK (major BETWEEN 1 AND 999999),
  sha text NOT NULL, title text NOT NULL, at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (idea,repo_id,major), UNIQUE (idea,repo_id,sha)
 );
 CREATE TABLE IF NOT EXISTS lab.practice_agents (
  idea int PRIMARY KEY REFERENCES lab.project(idea) ON DELETE CASCADE,
  repo_id bigint NOT NULL, state jsonb NOT NULL
 );
 CREATE TABLE IF NOT EXISTS lab.practice_seen (
  idea int NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  repo_id bigint NOT NULL, fingerprint text NOT NULL,
  PRIMARY KEY(idea,repo_id,fingerprint)
 );
 CREATE TABLE IF NOT EXISTS lab.practice_sources (
  experiment int PRIMARY KEY REFERENCES public.experiments(id) ON DELETE CASCADE,
  sources jsonb NOT NULL, automatic boolean NOT NULL
 );
 CREATE TABLE IF NOT EXISTS lab.revisions (
  id serial PRIMARY KEY, idea int NOT NULL REFERENCES public.ideas(id) ON DELETE CASCADE,
  content jsonb NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp(),
  repo text, sha text, restored_from int
 );
 ALTER TABLE lab.revisions ADD COLUMN IF NOT EXISTS author int REFERENCES public.users;
 CREATE INDEX IF NOT EXISTS rev_by_idea ON lab.revisions(idea,id DESC);
 CREATE OR REPLACE FUNCTION lab.core(i public.ideas) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
   SELECT jsonb_build_object('title',i.title,'description',i.description,'notebook',COALESCE(i.notebook,''),'stage',i.stage,'art',i.art,'tags',COALESCE(i.tags,'[]'::jsonb))
 $$;
 CREATE OR REPLACE FUNCTION lab.snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE source_id int; linked jsonb;
 BEGIN
  source_id:=NULLIF(current_setting('idealab.restore_id',true),'')::int;
  IF TG_OP='UPDATE' AND lab.core(OLD)=lab.core(NEW) AND source_id IS NULL THEN RETURN NEW; END IF;
  SELECT feed INTO linked FROM lab.project WHERE idea=NEW.id;
  INSERT INTO lab.revisions(idea,content,repo,sha,restored_from,author)
   VALUES(NEW.id,lab.core(NEW),linked->>'name',linked#>>'{commits,0,sha}',source_id,coalesce(nullif(current_setting('idealab.author',true),'')::int,NEW.account_id));
  RETURN NEW;
 END $$;
 CREATE OR REPLACE TRIGGER lab_record AFTER INSERT OR UPDATE OF title,description,notebook,stage,art,tags
 ON public.ideas FOR EACH ROW EXECUTE FUNCTION lab.snapshot();
 INSERT INTO lab.revisions(idea,content)
 SELECT id,lab.core(i) FROM public.ideas i WHERE NOT EXISTS (SELECT 1 FROM lab.revisions r WHERE r.idea=i.id);
 COMMIT;`)
}
export async function versions(account:number,id:number):Promise<Revision[]>{
 return (await pool.query(`SELECT id,(SELECT name FROM public.users WHERE id=lab.revisions.author) AS author,'{"notebook":""}'::jsonb || content AS content,at,repo,sha,restored_from AS "from" FROM lab.revisions WHERE idea=$1 AND EXISTS(SELECT 1 FROM public.ideas WHERE id=$1 AND account_id=$2) ORDER BY id DESC`,[id,account])).rows
}
export async function restore(account:number,id:number,version:number,expected:number){
 ensure(Number.isSafeInteger(version)&&Number.isSafeInteger(expected),'请重新选择版本。')
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  ensure((await c.query('SELECT id FROM public.ideas WHERE id=$1 AND account_id=$2 FOR UPDATE',[id,account])).rowCount,'记录不存在。',404)
  const top=(await c.query('SELECT id FROM lab.revisions WHERE idea=$1 ORDER BY id DESC LIMIT 1',[id])).rows[0]
  ensure(top?.id===expected&&version!==expected,'当前版本已变化，请刷新页面后再比较。',409)
  await c.query("SELECT set_config('idealab.restore_id',$1,true)",[String(version)])
  const r=await c.query(`UPDATE public.ideas i SET title=r.content->>'title',description=r.content->>'description',
    notebook=COALESCE(r.content->>'notebook',''),stage=r.content->>'stage',art=(r.content->>'art')::numeric,tags=r.content->'tags',updated_at=now()
    FROM lab.revisions r WHERE r.id=$2 AND r.idea=i.id AND i.id=$1`,[id,version])
  ensure(r.rowCount===1,'找不到这条创意的指定版本。',404)
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
 return (await ideas(account,id))[0]
}

