import {readFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
const env=Object.fromEntries((await readFile(new URL('../.env',import.meta.url),'utf8')).split(/\r?\n/).filter(s=>s.includes('=')).map(s=>s.split('=')))
const base='http://127.0.0.1:'+(env.APP_PORT||4310)
const site='http://127.0.0.1:'+(env.SITE_PORT||4321)
const get=(url:string)=>fetch(url,{signal:AbortSignal.timeout(15000)})
const session=await get(base+'/api/session')
assert.equal(session.status,200)
const state=await session.json()
assert.equal(state.user,null)
const manifest=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'))
assert.equal(state.version,manifest.version,'工作区运行版本和源码版本不一致，请重新构建并启动应用。')
console.log('IDEA LAB v'+state.version)
assert.equal(state.publicUrl,site)
for(const path of ['/','/art/mark.svg','/art/atlas/eclipse.webp','/art/atlas/4-1.webp']){
 for(const root of [base,site])assert.equal((await get(root+path)).status,200,root+path)
}
for(const path of ['/api/spirit/plan','/api/scenes','/api/ideas/1/activity','/api/ideas/1/tasks/1/deliveries','/api/delivery-files/1','/api/ideas/1/tasks','/api/ideas/1/member-progress','/api/team','/api/team?idea=1','/api/ideas','/api/ideas/1/covers/1','/api/appearance','/api/journal','/api/journal-images/'+'0'.repeat(32),'/api/models','/api/assets/1','/api/users','/api/github/status','/api/github/projects','/api/github/readme/1','/api/github/readme-image/1/'+'0'.repeat(64),'/api/ideas/1/versions','/api/ideas/1/timeline']){
 assert.equal((await get(base+path)).status,401,path)
 assert.equal((await get(site+path)).status,404,path)
}
for(const action of ['list','graph','atlas','cards','dismiss','retrieve','wiki-status','wiki-run','wiki-config','wiki-command','export','media/00000000-0000-0000-0000-000000000000']){
 const path='/api/knowledge/'+action
 const auth=action.startsWith('media/')?await get(base+path):await fetch(base+path,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:'{}'})
 assert.equal(auth.status,401,path)
 assert.equal(auth.headers.get('cache-control'),'no-store')
 assert.equal((await get(site+path)).status,404,path)
}
console.log('通过 · 个人知识库未登录拦截和公开站点隔离')
for(const path of ['/.env','/current','/data/uploads','/works.json']){
 for(const root of [base,site])assert.equal((await get(root+path)).status,404,path)
}
console.log('通过 · 工作区、静态展示站、未登录访问限制和文件隔离')
console.log(state.setup?'等待在本机创建首个个人账号。':'已有个人账号。')
