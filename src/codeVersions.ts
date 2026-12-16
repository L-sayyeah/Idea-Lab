import type {Branch,CodeInfo,CodeMark,Feed,Iteration} from './integration.ts'

// Only an explicit version name signals intent. File counts and commit counts cannot tell us this.
export function branchMajor(branch:string){
 const match=/^(?:(?:next|refactor|rewrite|release|version|重构|版本)[/_.-]v?|v)([1-9]\d{0,5})(?:\.0(?:\.0)?)?(?:[-_/](?:rewrite|refactor|重构|dev))?$/i.exec(branch)
 return match?Number(match[1]):null
}
const categories:Record<string,string>={
 feat:'新功能',feature:'新功能',features:'新功能',fix:'问题修复',bug:'问题修复',bugfix:'问题修复',hotfix:'紧急修复',
 refactor:'架构重构',rewrite:'架构重构',rework:'架构重构',dev:'日常开发',develop:'日常开发',development:'日常开发',
 release:'发布准备',next:'新版本开发',docs:'文档更新',doc:'文档更新',test:'测试验证',tests:'测试验证',experiment:'探索实验',
 perf:'性能优化',style:'界面优化',ui:'界面设计',design:'设计探索',chore:'日常维护',ci:'自动化构建',build:'构建配置',
 staging:'预发布验证',dependabot:'依赖更新',renovate:'依赖更新',codex:'开发任务',copilot:'开发任务'
}
const topics:Record<string,string>={
 login:'登录',signup:'注册',register:'注册',auth:'身份验证',user:'用户',users:'用户',profile:'个人资料',page:'页面',form:'表单',
 search:'搜索',payment:'支付',checkout:'结算',order:'订单',chat:'聊天',message:'消息',notification:'通知',dashboard:'工作台',
 data:'数据',database:'数据库',db:'数据库',sync:'同步',export:'导出',import:'导入',upload:'上传',download:'下载',file:'文件',
 mobile:'移动端',web:'网页',app:'应用',api:'接口',server:'服务端',client:'客户端',fix:'修复',add:'添加',update:'更新',support:'支持',
 settings:'设置',dark:'深色',mode:'模式',theme:'主题',home:'首页',layout:'布局',timeout:'超时',error:'异常',readme:'项目说明',
 docs:'文档',history:'历史',version:'版本',list:'列表',model:'模型',image:'图片',preview:'预览',admin:'后台',config:'配置'
}
export function readableTitle(s:string){
 return s.replace(/^(?:feat|fix|refactor|perf|docs|style|chore|ci|test|build)(?:\([^)]+\))?!?[:：]\s*/i,'').trim()||s
}
export function branchTitle(b:Branch,main:string,stableMajor=0){
 const parts=b.branch.replace(/([a-z])([A-Z])/g,'$1-$2').split(/[\s/_.-]+/).filter(Boolean)
 const prefix=parts[0]?.toLowerCase()
 const isDefault=b.branch===main
 const kind=categories[prefix]
 const topic=parts.slice(kind?1:0).filter(x=>!/^\d+$|^[a-f\d]{7,}$/i.test(x))
 const translated=topic.map(v=>topics[v.toLowerCase()]||v).join(' ').replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'$1')
 const recent=readableTitle(b.review?.title||b.head?.title||'')
 const major=b.major>stableMajor
 const category=major?'第 '+b.major+' 代开发':isDefault?'项目主线':b.major?'第 '+b.major+' 代分支':kind||'项目分支'
 const title=isDefault||b.major||!topic.length||!kind||b.review||/[^\x00-\x7f]/.test(recent)&&!/[\u3400-\u9fff]/.test(translated)
  ?recent||(!isDefault&&!b.major&&translated)||'暂无提交说明':translated
 return {category,title,recent:readableTitle(b.head?.title||''),isDefault}
}
export function parseTag(tag:string){
 const m=/^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i.exec(tag)
 if(!m)return null
 const major=Number(m[1]),minor=Number(m[2]),patch=Number(m[3])
 return {major,minor,patch,preview:!!m[4],boundary:major>0&&!minor&&!patch&&!m[4]}
}
export function remoteVersions(code:CodeInfo){
 const tagged=new Map(code.tags.items.map(t=>[t.tag,t.sha]))
 const releases=code.releases.items.map(r=>{
  const version=parseTag(r.tag)
  return {...r,release:true,sha:tagged.get(r.tag),version,preview:r.preview||!!version?.preview}
 })
 const published=new Set(releases.map(r=>r.tag))
 const tags=code.tags.items.flatMap(t=>{
  const version=parseTag(t.tag)
  return version&&!published.has(t.tag)?[{...t,version,release:false,name:'',at:null,preview:version.preview}]:[]
 })
 return [...releases,...tags].sort((a,b)=>{
  const x=a.version,y=b.version
  if(!x||!y)return Number(!!y)-Number(!!x)
  return y.major-x.major||y.minor-x.minor||y.patch-x.patch||Number(a.preview)-Number(b.preview)||
    b.tag.localeCompare(a.tag,'en',{numeric:true})
 })
}
export function activeIterations(code:CodeInfo):Iteration[]{
 const stable=Math.max(0,...remoteVersions(code).filter(v=>!v.preview).map(v=>v.version?.major||0))
 return code.iterations.items.filter(b=>b.major>stable).sort((a,b)=>a.major-b.major)
}
export function codeSummary(f:Feed,marks:CodeMark[]){
 const versions=f.code?remoteVersions(f.code):[]
 const stable=versions.find(v=>!v.preview)
 const next=f.code?activeIterations(f.code):[]
 const highest=Math.max(0,...marks.map(m=>m.major),...versions.map(v=>v.preview?0:v.version?.major||0))
 const labels=[stable?.tag,marks[0]?'本地 v'+marks[0].major:'',next[0]?'v'+next[0].major+' 开发中':'']
 return {versions,stable,next,highest,label:labels.filter(Boolean).join(' · ')}
}
