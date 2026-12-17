import {pool} from './store.ts'

// v1.7 had one shared workspace and one owner. Never assign unowned records
// again after migration. The user's identity only comes from the login session.
export async function isolateAccounts(){
 const c=await pool.connect()
 try{
  await c.query('BEGIN')
  await c.query(`
   LOCK TABLE public.ideas,lab.journal IN SHARE ROW EXCLUSIVE MODE;
   ALTER TABLE public.users ADD COLUMN IF NOT EXISTS must_change boolean DEFAULT false;
   CREATE UNIQUE INDEX IF NOT EXISTS single_workspace_owner ON public.users(role) WHERE role='owner';
   ALTER TABLE public.ideas ADD COLUMN IF NOT EXISTS account_id integer;
   DO $$
   BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.ideas'::regclass AND conname='ideas_account_fk') THEN
     ALTER TABLE public.ideas ALTER COLUMN account_id TYPE integer USING account_id::integer;
     UPDATE public.ideas SET account_id=(SELECT id FROM public.users WHERE role='owner') WHERE account_id IS NULL;
     ALTER TABLE public.ideas ALTER COLUMN account_id SET NOT NULL;
     ALTER TABLE public.ideas ADD CONSTRAINT ideas_account_fk FOREIGN KEY (account_id) REFERENCES public.users(id);
     ALTER TABLE public.ideas ADD CONSTRAINT ideas_account_pair UNIQUE (account_id,id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='lab.journal'::regclass AND conname='journal_account_fk') THEN
     UPDATE lab.journal j SET idea=NULL WHERE idea IS NOT NULL AND NOT EXISTS
       (SELECT 1 FROM public.ideas i WHERE i.id=j.idea AND i.account_id=j.author);
     ALTER TABLE lab.journal ADD CONSTRAINT journal_account_fk FOREIGN KEY (author,idea)
       REFERENCES public.ideas(account_id,id) ON DELETE SET NULL (idea);
    END IF;
   END $$;
   CREATE INDEX IF NOT EXISTS journal_account_recent ON lab.journal(author,happened_at DESC,id DESC);
   CREATE INDEX IF NOT EXISTS ideas_account_recent ON public.ideas(account_id,updated_at DESC);
   CREATE OR REPLACE FUNCTION lab.lock_account() RETURNS trigger LANGUAGE plpgsql AS $$
   BEGIN
    IF NEW.account_id IS DISTINCT FROM OLD.account_id THEN RAISE EXCEPTION 'Idea ownership is immutable'; END IF;
    RETURN NEW;
   END $$;
   CREATE OR REPLACE TRIGGER keep_account BEFORE UPDATE OF account_id ON public.ideas
    FOR EACH ROW EXECUTE FUNCTION lab.lock_account();
  `)
  await c.query('COMMIT')
 }catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
