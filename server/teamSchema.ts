import {pool} from './store.ts'

export async function initTeams(){
 await pool.query(`
 BEGIN;
 CREATE TABLE IF NOT EXISTS lab.github_identities(
  account integer PRIMARY KEY REFERENCES public.users ON DELETE CASCADE,
  github bigint UNIQUE NOT NULL, login text NOT NULL, verified_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE IF NOT EXISTS lab.idea_members(
  idea int REFERENCES public.ideas ON DELETE CASCADE, account int REFERENCES public.users ON DELETE CASCADE,
  access text NOT NULL CHECK(access IN ('editor','viewer')), joined timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(idea,account)
 );
 CREATE INDEX IF NOT EXISTS member_projects ON lab.idea_members(account);
 CREATE TABLE IF NOT EXISTS lab.idea_invites(
  id serial PRIMARY KEY, idea int NOT NULL REFERENCES public.ideas ON DELETE CASCADE,
  digest text UNIQUE, github bigint, login text, repo bigint, send boolean NOT NULL DEFAULT false,
  access text NOT NULL CHECK(access IN ('editor','viewer')), expires timestamptz NOT NULL,
  remaining int NOT NULL CHECK(remaining BETWEEN 0 AND 20),
  CHECK((digest IS NULL)<>(github IS NULL)), CHECK(NOT send OR (github IS NOT NULL AND repo IS NOT NULL AND access='editor'))
 );
 CREATE INDEX IF NOT EXISTS invites_by_project ON lab.idea_invites(idea);
 CREATE TABLE IF NOT EXISTS lab.team_practices(
  experiment int PRIMARY KEY REFERENCES public.experiments ON DELETE CASCADE,
  author int NOT NULL REFERENCES public.users, shared boolean NOT NULL DEFAULT false
 );
 ALTER TABLE lab.journal ADD COLUMN IF NOT EXISTS team_idea int REFERENCES public.ideas ON DELETE SET NULL;
 CREATE INDEX IF NOT EXISTS project_journals ON lab.journal(team_idea) WHERE team_idea IS NOT NULL;
 ALTER TABLE lab.revisions ADD COLUMN IF NOT EXISTS author int REFERENCES public.users;
 CREATE TABLE IF NOT EXISTS lab.team_sync(
  idea int PRIMARY KEY REFERENCES lab.project ON DELETE CASCADE, repo bigint NOT NULL,
  members jsonb NOT NULL DEFAULT '[]', checked timestamptz, error text, enabled boolean NOT NULL DEFAULT true
 );
 CREATE TABLE IF NOT EXISTS lab.repo_invites(
  idea int REFERENCES lab.project ON DELETE CASCADE, repo bigint NOT NULL, account int NOT NULL,
  github bigint NOT NULL, status text NOT NULL DEFAULT 'queued', detail text,
  PRIMARY KEY(idea,repo,account),
  FOREIGN KEY(idea,account) REFERENCES lab.idea_members ON DELETE CASCADE
 );
 CREATE OR REPLACE FUNCTION lab.reset_team_sync() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
  IF TG_OP='DELETE' OR OLD.feed->>'id' IS DISTINCT FROM NEW.feed->>'id' THEN
   DELETE FROM lab.idea_invites WHERE idea=OLD.idea AND repo IS NOT NULL;
   DELETE FROM lab.team_sync WHERE idea=OLD.idea;
   DELETE FROM lab.repo_invites WHERE idea=OLD.idea;
  END IF;
  RETURN NULL;
 END $$;
 CREATE OR REPLACE TRIGGER reset_team_sync AFTER UPDATE OF feed OR DELETE ON lab.project
 FOR EACH ROW EXECUTE FUNCTION lab.reset_team_sync();
 COMMIT;`)
}
