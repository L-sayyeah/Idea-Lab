import {pool} from './store.ts'

export async function initProjectAgents(){
 await pool.query(`
 BEGIN;
 CREATE TABLE IF NOT EXISTS lab.project_agents(
   idea int REFERENCES public.ideas ON DELETE CASCADE,
   account int REFERENCES public.users ON DELETE CASCADE,
   config jsonb NOT NULL DEFAULT '{}',revision text NOT NULL DEFAULT 'initial',
   brief jsonb,previous jsonb,fingerprint text,model_key text,
   checked timestamptz, warning text, retry_at timestamptz,
   lease text,lease_until timestamptz,PRIMARY KEY(idea,account)
 );
 CREATE TABLE IF NOT EXISTS lab.agent_dialog(
   id serial PRIMARY KEY,idea int,account int,question text NOT NULL,reply jsonb NOT NULL,
   revision text NOT NULL,at timestamptz NOT NULL DEFAULT now(),
   FOREIGN KEY(idea,account) REFERENCES lab.project_agents ON DELETE CASCADE
 );
 ALTER TABLE lab.project_agents ADD COLUMN IF NOT EXISTS auto_brief jsonb;
 ALTER TABLE lab.project_agents ADD COLUMN IF NOT EXISTS calendar_at timestamptz;
 CREATE INDEX IF NOT EXISTS agent_history ON lab.agent_dialog(idea,account,id DESC);
 -- An accepted question belongs to exactly one private project conversation.
 -- Once answered, retain only the receipt. Trimming history also trims receipts.
 CREATE TABLE IF NOT EXISTS lab.agent_questions(
   idea int NOT NULL,account int NOT NULL,request text NOT NULL,revision text NOT NULL,
   question text,use_model boolean NOT NULL,at timestamptz NOT NULL DEFAULT now(),
   started timestamptz,state text NOT NULL CHECK(state IN ('queued','running','failed','ready','read')),
   turn int UNIQUE REFERENCES lab.agent_dialog(id) ON DELETE CASCADE,
   PRIMARY KEY(idea,account,request),
   FOREIGN KEY(idea,account) REFERENCES lab.project_agents ON DELETE CASCADE,
   CHECK ((state IN ('read','ready'))=(turn IS NOT NULL)),
   CHECK ((turn IS NULL)=(question IS NOT NULL))
 );
 CREATE UNIQUE INDEX IF NOT EXISTS agent_open_question ON lab.agent_questions(idea,account) WHERE turn IS NULL;
 CREATE INDEX IF NOT EXISTS agent_question_work ON lab.agent_questions(at) WHERE turn IS NULL AND state<>'failed';
 CREATE INDEX IF NOT EXISTS agent_notifications ON lab.agent_questions(account,idea) WHERE state<>'read';
 CREATE TABLE IF NOT EXISTS lab.agent_usage(
   idea int REFERENCES public.ideas ON DELETE CASCADE,account int REFERENCES public.users ON DELETE CASCADE,
   day date,count int NOT NULL,PRIMARY KEY(idea,account)
 );
 CREATE TABLE IF NOT EXISTS lab.agent_days(
   idea int REFERENCES public.ideas ON DELETE CASCADE,account int REFERENCES public.users ON DELETE CASCADE,
   day text,entry int REFERENCES lab.journal ON DELETE SET NULL,entry_version int NOT NULL,
   team boolean NOT NULL,at timestamptz NOT NULL DEFAULT now(),fingerprint text NOT NULL,
   PRIMARY KEY(idea,account,day)
 );
 CREATE UNIQUE INDEX IF NOT EXISTS agent_entry ON lab.agent_days(entry) WHERE entry IS NOT NULL;
 CREATE TABLE IF NOT EXISTS lab.agent_repository(
   idea int PRIMARY KEY REFERENCES lab.project ON DELETE CASCADE,
   repo_id bigint NOT NULL,head text NOT NULL,snapshot jsonb NOT NULL,at timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE IF NOT EXISTS lab.agent_commits(
   idea int REFERENCES lab.project ON DELETE CASCADE,repo_id bigint,sha text,
   at timestamptz NOT NULL,info jsonb NOT NULL,PRIMARY KEY(idea,repo_id,sha)
 );
 CREATE INDEX IF NOT EXISTS agent_commit_day ON lab.agent_commits(idea,repo_id,at DESC);
 -- Dialogues and permissions must never follow a repository reassignment.
 CREATE OR REPLACE FUNCTION lab.agent_reset_link() RETURNS trigger LANGUAGE plpgsql AS $$
 DECLARE target int;
 BEGIN
  IF TG_OP='UPDATE' AND OLD.feed->>'id'=NEW.feed->>'id' AND OLD.feed->>'private' IS NOT DISTINCT FROM NEW.feed->>'private' THEN RETURN NULL; END IF;
  target:=CASE WHEN TG_OP='DELETE' THEN OLD.idea ELSE NEW.idea END;
  DELETE FROM lab.agent_repository WHERE idea=target;
  DELETE FROM lab.agent_commits WHERE idea=target;
  DELETE FROM lab.agent_questions WHERE idea=target;
  DELETE FROM lab.agent_dialog WHERE idea=target;
  UPDATE lab.project_agents SET revision=gen_random_uuid()::text,config=(config-'modelRevision'-'repo'-'visibility')||
    '{"scope":"none","autoModel":false}'::jsonb,brief=NULL,previous=NULL,auto_brief=NULL,fingerprint=NULL,model_key=NULL,
    lease=NULL,lease_until=NULL,retry_at=NULL,warning='仓库关联或可见性已变化，请重新确认模型授权。'
    WHERE idea=target;
  RETURN NULL;
 END $$;
 CREATE OR REPLACE TRIGGER reset_project_agent AFTER INSERT OR DELETE OR UPDATE OF feed ON lab.project
 FOR EACH ROW EXECUTE FUNCTION lab.agent_reset_link();
 CREATE OR REPLACE FUNCTION lab.agent_revoke_member() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  IF TG_OP='DELETE' OR NEW.access='viewer' THEN
   DELETE FROM lab.project_agents WHERE idea=OLD.idea AND account=OLD.account;
  END IF;
  RETURN NULL;
 END $$;
 CREATE OR REPLACE TRIGGER revoke_agent_member AFTER DELETE OR UPDATE OF access ON lab.idea_members
 FOR EACH ROW EXECUTE FUNCTION lab.agent_revoke_member();
 COMMIT;`)
}
