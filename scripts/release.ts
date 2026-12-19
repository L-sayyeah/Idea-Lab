import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

// Before tags were introduced, this was the last published build.
const legacy={version:'1.9.0',commit:'2ad81d059ce0218274d176377f4c88ddc3ecd50f'}
const stable=/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const files=['package.json','package-lock.json','compose.yaml','CHANGELOG.md']
const reasons=['修复或常规代码改动','新增功能','不兼容变更']

function level(subject:string,body:string){
 if(/^[a-z]+(?:\([^)]+\))?![:：]/i.test(subject)||/^BREAKING[ -]CHANGE:\s*\S/im.test(body))return 2
 if(/^(?:feat(?:\([^)]+\))?[:：]|新增功能[:：])/i.test(subject))return 1
 return 0
}

export function release(root:string,write=false,confirmation=''){
 const git=(...args:string[])=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024}).trimEnd()
 const read=(file:string)=>readFileSync(join(root,file),'utf8').replaceAll('\r\n','\n')
 if(git('rev-parse','--is-shallow-repository')!=='false')throw Error('请先获取完整 Git 历史和标签。')
 if(write&&(git('branch','--show-current')!=='main'||git('status','--porcelain')))throw Error('发版需要干净的 main 分支。')
 const tags=git('tag','--merged','HEAD','--sort=-version:refname','--list','v*').split('\n')
 const tag=tags.find(t=>stable.test(t))
 const base=tag||legacy.commit
 const current=tag?tag.slice(1):legacy.version
 git('merge-base','--is-ancestor',base,'HEAD')
 const [pkg,lock,compose,log]=files.map(read)
 const metadata=JSON.parse(pkg),locked=JSON.parse(lock)
 const image='image: idealab-app:'+current
 if(metadata.version!==current||locked.version!==current||locked.packages[''].version!==current||
    compose.split('\n').filter(line=>line.trim()===image).length!==1){
  throw Error('版本与上次发布不一致，请核对 Git 标签、package.json、锁文件和镜像标签。')
 }

 // Filter by paths, so a mislabeled documentation-only commit cannot bump a version.
 const history=git('log','--reverse','--no-merges','-z','--format=%H%x00%s%x00%b',base+'..HEAD','--','.',
  ':(exclude)docs/**',':(exclude)*.md',':(exclude)scripts/check-*.ts',':(exclude)scripts/check.ts',
  ':(exclude)*.test.*',':(exclude)*.spec.*',':(exclude)tests/**',':(exclude).github/**')
 if(!history)return {current,next:null,message:'没有待发布的代码变更。'}
 const fields=history.split('\0')
 const changes=[]
 for(let i=0;i+2<fields.length;i+=3){
  const [sha,subject,body]=fields.slice(i,i+3)
  changes.push({sha,subject,level:level(subject,body)})
 }
 const highest=Math.max(...changes.map(c=>c.level))
 const parts=current.split('.').map(Number)
 const index=2-highest
 parts[index]++
 parts.fill(0,index+1)
 const next=parts.join('.'),target='v'+next
 if(git('tag','--list',target))throw Error(target+' 已存在，请核对历史，禁止覆盖标签。')
 const title=`chore(release): ${target} · ${reasons[highest]}`
 const summary=changes.map(c=>'- '+c.sha.slice(0,8)+' '+c.subject).join('\n')
 const message=title+'\n\nv'+current+' → '+target+'\n'+summary
 const approval=target+'@'+git('rev-parse','HEAD')
 if(highest===2&&confirmation!==approval){
  if(confirmation)throw Error('确认的版本或提交已变化，请重新预览。')
  return {current,next,message:message+'\n大版本待人工确认，未创建版本提交或标签。确认值 '+approval,pending:approval}
 }
 if(confirmation&&highest!==2)throw Error('本批次无需大版本确认，请重新预览。')
 if(write){
  const date=git('show','-s','--format=%as','HEAD')
  const heading='# 版本记录\n'
  if(!log.startsWith(heading))throw Error('版本记录缺少标题。')
  const entries=changes.map(({sha,subject})=>'- `'+sha.slice(0,8)+'` '+subject.replace(/[\\`*_[\]<>!~&]/g,'\\$&')).join('\n')
  const note=`\n## ${target} · ${date}\n\nv${current} → ${target} · ${reasons[highest]}\n\n${entries}\n`
  metadata.version=locked.version=locked.packages[''].version=next
  const json=(value:unknown)=>JSON.stringify(value,null,2)+'\n'
  const updated=[json(metadata),json(locked),compose.replace(image,'image: idealab-app:'+next),heading+note+log.slice(heading.length)]
  files.forEach((file,i)=>writeFileSync(join(root,file),updated[i]))
  git('add','--',...files)
  git('commit','-m',message,'--',...files)
  git('tag','-a',target,'-m',message)
 }
 return {current,next,message}
}

if(import.meta.main){
 const args=process.argv.slice(2)
 if(args.length&&!(args.length===1&&args[0]==='--write'))throw Error('仅支持 --write，不接受手填版本号。')
 const result=release(process.cwd(),args.length===1,args.length===1?process.env.IDEALAB_CONFIRM_MAJOR:'')
 console.log('当前版本 v'+result.current+'\n'+result.message)
 if(result.pending&&process.env.GITHUB_STEP_SUMMARY){
  writeFileSync(process.env.GITHUB_STEP_SUMMARY,'## 大版本待确认\n\n审核 main 的提交后，手动运行「自动管理版本」，在确认框填入 `'+result.pending+'`。提交变化后需重新确认。\n',{flag:'a'})
 }
 if(process.env.GITHUB_OUTPUT&&args.length===1&&result.next&&!result.pending){
  writeFileSync(process.env.GITHUB_OUTPUT,'tag=v'+result.next+'\n',{flag:'a'})
 }
}
