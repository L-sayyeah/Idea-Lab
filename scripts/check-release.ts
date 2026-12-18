import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {release} from './release.ts'

const root=mkdtempSync(join(tmpdir(),'idea-lab-release-'))
const git=(...args:string[])=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
const save=(file:string,text:string)=>writeFileSync(join(root,file),text+'\n')
const read=(file:string)=>readFileSync(join(root,file),'utf8')
function commit(subject:string,file='app.ts',body=''){
 save(file,subject)
 git('add','--',file)
 git('commit','-qm',subject,'-m',body)
}
try{
 git('init','-q','-b','main')
 git('config','user.name','Test')
 git('config','user.email','test@example.invalid')
 git('config','core.autocrlf','false')
 git('config','commit.gpgSign','false')
 git('config','tag.gpgSign','false')
 const version='1.9.0'
 save('package.json',JSON.stringify({version}))
 save('package-lock.json',JSON.stringify({version,packages:{'':{version}}}))
 save('compose.yaml','  image: idealab-app:'+version)
 save('CHANGELOG.md','# 版本记录')
 git('add','.')
 git('commit','-qm','initial')
 git('tag','v1.9.0')
 commit('feat: 只有文档','README.md')
 commit('test: 增加覆盖','app.test.ts')
 assert.equal(release(root,true).next,null)
 commit('修复日志搜索')
 assert.equal(release(root).next,'1.9.1')
 assert.equal(git('status','--porcelain'),'')
 assert.equal(release(root,true).next,'1.9.1')
 assert.equal(git('describe','--exact-match','HEAD'),'v1.9.1')
 assert.equal(release(root,true).next,null)
 commit('feat(journal): 支持导出')
 commit('fix: 修复搜索')
 assert.equal(release(root,true).next,'1.10.0')
 assert.equal(JSON.parse(read('package.json')).version,'1.10.0')
 assert.equal(JSON.parse(read('package-lock.json')).packages[''].version,'1.10.0')
 assert(read('compose.yaml').includes('idealab-app:1.10.0'))
 assert(read('CHANGELOG.md').includes('支持导出'))
 assert(release(root).current==='1.10.0')
 commit('refactor!: 更新凭据格式')
 assert.equal(release(root,true).next,'2.0.0')
 commit('fix: 调整接口','app.ts','BREAKING CHANGE: 删除旧接口')
 assert.equal(release(root).next,'3.0.0')
 save('dirty.txt','x')
 assert.throws(()=>release(root,true),/干净/)
 git('add','dirty.txt')
 git('commit','-qm','fix: 新增文件')
 git('tag','v3.0.0')
 assert.throws(()=>release(root,true),/不一致/)
 console.log('通过 · 文档与测试跳过、连续发版、合并多次改动、重复执行、版本冲突和脏工作区保护')
}finally{
 if(dirname(root)===resolve(tmpdir()))rmSync(root,{recursive:true,force:true})
}
