import {pool,clean,ensure} from './store.ts'
import {proofs,gitRules,methods,type Policy} from '../src/delivery.ts'

export function policyFor(data:{proof?:string;method?:string;git?:string;criteria?:string},previous:Policy|undefined,admin:boolean):Policy{
 const proof=data.proof??previous?.proof??'summary'
 const method=data.method??previous?.method??'manual'
 const git=data.git??previous?.git??'optional'
 const criteria=data.criteria===undefined?previous?.criteria||[]:clean(data.criteria,3000).split('\n').map(x=>x.trim()).filter(Boolean)
 ensure(Object.hasOwn(proofs,proof)&&Object.hasOwn(gitRules,git)&&Object.hasOwn(methods,method),'交付配置无效。')
 ensure(criteria.length<=12&&criteria.every(x=>x.length<=240)&&new Set(criteria).size===criteria.length,'验收条件最多 12 条，每条 240 字且不能重复。')
 if(!admin&&previous)ensure(proof===previous.proof&&git===previous.git&&method===previous.method&&JSON.stringify(criteria)===JSON.stringify(previous.criteria),'只有项目负责人可更改已发布的验收规则。',403)
 if(method==='receipt'){
  ensure(admin,'仅负责人可配置自动收件。',403)
  ensure(proof==='file'&&!criteria.length&&git==='optional','自动收件仅适用于无其他验收条件的文件收集任务。')
 }
 return {proof,method,git,criteria} as Policy
}

export async function initDeliveries(){
 await pool.query(`
 BEGIN;
 ALTER TABLE lab.idea_tasks ADD COLUMN IF NOT EXISTS policy jsonb NOT NULL DEFAULT '{"proof":"summary","method":"manual","git":"optional","criteria":[]}';
 CREATE TABLE IF NOT EXISTS lab.deliveries(
  id serial PRIMARY KEY, task int NOT NULL REFERENCES lab.idea_tasks ON DELETE CASCADE,
  author int NOT NULL REFERENCES public.users, round int NOT NULL DEFAULT 0, revision int NOT NULL DEFAULT 1,
  status text NOT NULL CHECK(status IN ('draft','pending','approved','supplement','returned','withdrawn')),
  body jsonb NOT NULL, policy jsonb NOT NULL, at timestamptz NOT NULL DEFAULT now(),
  report jsonb, reviewer int REFERENCES public.users, reviewed timestamptz, opinion text NOT NULL DEFAULT '',
  UNIQUE(task,round)
 );
 CREATE UNIQUE INDEX IF NOT EXISTS one_pending ON lab.deliveries(task) WHERE status='pending';
 CREATE TABLE IF NOT EXISTS lab.delivery_files(
  id serial PRIMARY KEY, delivery int NOT NULL REFERENCES lab.deliveries ON DELETE CASCADE,
  disk_name uuid UNIQUE NOT NULL, name text NOT NULL, mime text NOT NULL, size int NOT NULL
 );
 CREATE INDEX IF NOT EXISTS delivery_attachments ON lab.delivery_files(delivery);
 CREATE OR REPLACE FUNCTION lab.drop_delivery_file() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  INSERT INTO lab.pending_file_deletions(disk_name) VALUES(OLD.disk_name) ON CONFLICT DO NOTHING;
  RETURN NULL;
 END $$;
 CREATE OR REPLACE TRIGGER queue_delivery_file AFTER DELETE ON lab.delivery_files FOR EACH ROW EXECUTE FUNCTION lab.drop_delivery_file();
 CREATE OR REPLACE FUNCTION lab.release_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  DELETE FROM lab.deliveries WHERE task=OLD.id AND status='draft';
  UPDATE lab.deliveries SET status='withdrawn',reviewed=now(),opinion='执行人变更，交付已撤回。'
    WHERE task=OLD.id AND status='pending';
  RETURN NULL;
 END $$;
 CREATE OR REPLACE TRIGGER reset_delivery AFTER UPDATE OF assignee ON lab.idea_tasks
  FOR EACH ROW WHEN(OLD.assignee IS DISTINCT FROM NEW.assignee) EXECUTE FUNCTION lab.release_delivery();
 -- Earlier tasks only recorded a status, not an evidence package.
 INSERT INTO lab.deliveries(task,author,round,status,body,policy,at)
 SELECT t.id,t.assignee,1,'pending','{"summary":"旧版提交，未保存交付材料。请要求执行人补充。","outcome":"不适用","checks":[],"url":"","github":""}',
   t.policy || jsonb_build_object('title',t.title,'detail',t.detail,'legacy',true),t.changed
 FROM lab.idea_tasks t WHERE t.state='review' AND NOT EXISTS(SELECT 1 FROM lab.deliveries WHERE task=t.id);
 COMMIT;`)
}
