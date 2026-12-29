import {ensure, pool, projectAccess, recordId} from './store.ts'
import {
 isObject, placements, sceneNames, sanitizeLayout, sanitizeScene, type ScenePreferences
} from '../src/scenes/settings.ts'

export async function initScenes(){
 // A null idea is the user's workspace default. Nothing is written to the idea,
 // its history or the public gallery, even when several people share a project.
 await pool.query(`CREATE TABLE IF NOT EXISTS lab.scene_preferences (
  account integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  idea integer REFERENCES public.ideas(id) ON DELETE CASCADE,
  layout jsonb, settings jsonb,
  UNIQUE NULLS NOT DISTINCT (account,idea),
  CHECK (idea IS NULL OR (layout IS NULL AND settings IS NOT NULL))
 )`)
}

export async function scenePreferences(account:number):Promise<ScenePreferences>{
 const rows=await pool.query(`SELECT p.idea,p.layout,p.settings FROM lab.scene_preferences p
  LEFT JOIN public.ideas i ON p.idea=i.id
  WHERE p.account=$1 AND (p.idea IS NULL OR i.account_id=$1 OR EXISTS (
   SELECT 1 FROM lab.idea_members m WHERE m.idea=p.idea AND m.account=$1))`,[account])
 const defaults=rows.rows.find(row=>row.idea===null)
 const projects:ScenePreferences['projects']={}
 for(const row of rows.rows)if(row.idea!==null)projects[row.idea]=sanitizeScene(row.settings)
 return {layout:sanitizeLayout(defaults?.layout),global:sanitizeScene(defaults?.settings),projects}
}

export async function saveScenePreferences(account:number,data:Record<string,unknown>){
 const {idea,settings,layout}=data
 if(idea!==null){
  recordId(idea)
  ensure(layout===undefined,'页面布局只能在账号范围保存。')
  await projectAccess(account,idea)
  if(settings===null){
   await pool.query('DELETE FROM lab.scene_preferences WHERE account=$1 AND idea=$2',[account,idea])
   return {ok:true}
  }
 }
 ensure(settings!==undefined||layout!==undefined,'请选择场景或布局。')
 if(layout!==undefined)ensure(isObject(layout)&&typeof layout.mode==='string'&&Object.hasOwn(placements,layout.mode)
  &&Number.isFinite(layout.transparency)&&typeof layout.margins==='boolean','页面布局格式不正确。')
 if(settings!==undefined)ensure(isObject(settings)&&typeof settings.scene==='string'&&Object.hasOwn(sceneNames,settings.scene),'场景格式不正确。')
 await pool.query(`INSERT INTO lab.scene_preferences AS p (account,idea,layout,settings)
  VALUES ($1,$2,$3,$4) ON CONFLICT (account,idea) DO UPDATE SET
  layout=COALESCE(EXCLUDED.layout,p.layout),settings=COALESCE(EXCLUDED.settings,p.settings)`,
  [account,idea,layout===undefined?null:sanitizeLayout(layout),settings===undefined?null:sanitizeScene(settings)])
 return {ok:true}
}
