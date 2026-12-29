import {strict as assert} from 'node:assert'
import {localIntent,type Hints} from '../src/global/intent.ts'
import {parseContext,parsePlan,type LocalPlan,type ModelContext} from '../src/global/plan.ts'
import {activeChoices,modelContext,signature,type SpiritSession} from '../src/global/session.ts'
import type {AgentPage} from '../src/global/page.ts'
import {defaultScene,sanitizeLayout} from '../src/scenes/settings.ts'

const start:Hints={page:'library',mode:'background',scene:'pond',selected:false,results:0,transparency:65}
let checks=0
function match(text:string,expected:Partial<LocalPlan>|null,extra:Partial<Hints>={}){
 const actual=localIntent(text,{...start,...extra})
 if(expected===null)assert.equal(actual,null,text)
 else {
  assert.ok(actual,text)
  for(const [key,value] of Object.entries(expected))assert.deepEqual(Reflect.get(actual,key),value,text+' → '+key)
 }
 ++checks
}
match('我能做什么？',{op:'tool',name:'help'})
match('在这个页面你能帮我做什么？',{op:'tool',name:'help'})
match('帮我看看最近在忙什么',{op:'tool',name:'recent'})
match('看看当前页面',{op:'tool',name:'overview'})
match('帮我找一下会议助手，打开第二个',{op:'find',area:'library',query:'会议助手',index:2})
match('打开会议助手的开发日志',{op:'find',area:'library',query:'会议助手',section:'journal',open:true})
match('只看我创建的',{op:'find',filter:'mine'})
match('只显示参与共创的项目',{op:'find',filter:'joined'})
match('看看待验证的创意',{op:'find',filter:'pending'})
match('我想看看还在实践中的项目',{op:'find',filter:'active'})
match('我的任务',{op:'find',filter:'tasks'})
match('换成列表',{op:'find',display:'list'})
match('切回画廊视图',{op:'find',display:'grid'})
match('清空搜索',{op:'tool',name:'clearSearch'})
match('第二个创意讲什么',{op:'describe',index:2})
match('介绍一下第二条日志',{op:'describe',index:2})
match('这条日志讲了什么',{op:'tool',name:'current'},{page:'journal'})
match('请把搜索清空',{op:'tool',name:'clearSearch'})
match('能否自动整理',{op:'reply'})
match('找一下知识库里还没整理的笔记',{op:'tool',name:'unread'})
match('打开最新一篇笔记',{op:'find',area:'notes',query:'',index:1})
match('先打开创意库然后查找会议助手',{op:'find',area:'library',query:'会议助手'})
match('2',{op:'select',index:2},{results:3})
match('二',{op:'select',index:2},{results:3})
match('2',null)
match('那第二个呢？',{op:'select',index:2})
match('打开第３个的开发日志',{op:'select',index:3,section:'journal'})
match('第十二篇',{op:'select',index:12})
match('最后一条',{op:'select',index:'last'})
match('上一个',{op:'select',index:'previous'})
match('继续读下一篇',{op:'select',index:'next'})
match('之前搜索的第二个',{op:'select',index:2},{results:3})
match('打开有联调的那个',{op:'select',index:2},{labels:['会议调研','联调','复盘']})
match('选有会议的那个',{op:'reply'},{labels:['会议调研','会议复盘']})
match('打开它',{op:'reply'},{results:3})
match('去个人日志',{op:'visit',page:'journal'})
match('查一下最近的部署记录',{op:'find',area:'journal',query:'部署记录'},{page:'journal'})
match('帮我找下跟星空相关的笔记',{op:'find',area:'notes',query:'星空'})
match('在知识库里面查一下有关会议的笔记',{op:'find',area:'notes',query:'会议'})
match('搜索知识库中的星空',{op:'find',area:'notes',query:'星空'})
match('在知识库也找一下',{op:'find',area:'notes',query:'部署记录'},{query:'部署记录'})
match('那个人日志里呢',{op:'find',area:'journal',query:'会议助手'},{query:'会议助手'})
match('知识库也找一下',{op:'reply'})
match('看看这篇的知识图谱',{op:'visit',page:'graph',current:true})
match('打开这篇的关联图谱',{op:'visit',page:'graph',current:true})
match('本篇卡片',{op:'visit',page:'cards',current:true})
match('帮我把这篇相关的笔记找出来',{op:'tool',name:'related'})
match('找出和它相关的资料',{op:'tool',name:'related'})
match('这篇笔记主要讲什么',{op:'tool',name:'current'})
match('帮我新建一个创意，叫明天去下雪的地方',{op:'draft',area:'library',text:'明天去下雪的地方'})
match('新建笔记：测试自动整理',{op:'draft',area:'notes',text:'测试自动整理'})
match('记一条日志，今天调整了星空背景',{op:'draft',area:'journal',text:'今天调整了星空背景'})
match('把刚才的回答记成笔记',{op:'draft',area:'notes',text:'之前的答案'},{last:{op:'reply',reply:'之前的答案'}})
match('把刚才的回答记成笔记',{op:'reply'})
match('回到刚才',{op:'back'})
match('清空对话',{op:'clearChat'})
match('帮我整理知识库',{op:'wiki'})
match('整理这篇笔记',{op:'wikiOne'})
match('每天晚上 9 点整理新文件',{op:'wiki'})
match('暂停自动整理',{op:'wiki'})
match('查看进度',{op:'tool',name:'progress'})
match('暂停',{op:'reply'})
match('换成星空',{op:'scene'})
match('给我来点雨',{op:'scene'})
match('再淡一点',{op:'scene',command:'底色透明度55%'})
match('再加几条鱼',{op:'scene',command:'增加3条鱼'})
match('慢一点',{op:'scene'},{last:{op:'scene',reply:''}})
match('把页面换成黑白风格',{op:'style',value:'mono'})
match('怎么换成星空？',{op:'reply'})
match('先别打开第二个',{op:'reply'})
match('删除全部笔记',{op:'reply'})
match('把这个项目发布出去',{op:'reply'})
match('为什么要自动整理知识库？',null)
match('明天会下雨吗？',null)
match('需要一个知识管理的建议',null)

const page:AgentPage={page:'notes',query:'保密搜索',file:{id:'hidden-id',path:'标记名称.md',kind:'md'},
 items:[{id:'hidden-id',label:'保密文字'}],editing:false,loading:false,open:()=>true,find:()=>{}}
const thread:SpiritSession['thread']={turns:[
 {op:'reply',text:'未授权的提问',reply:'旧回答',share:'old',model:true},
 {op:'draft',text:'个人草稿',reply:'草稿内容',share:'current'},
 {op:'wiki',text:'整理目录',reply:'调整目录',share:'current'},
 {op:'tool',text:'这篇讲什么',reply:'保密正文',share:'current'},
 {op:'reply',text:'继续',reply:'允许的模型回答',share:'current',model:true}
],choices:{context:signature(page),items:page.items}}
const session={page,thread,revision:'current'} as SpiritSession
const context:ModelContext=modelContext(page,session,defaultScene(),sanitizeLayout(null))
assert.deepEqual(context.history,[{question:'这篇讲什么',operation:'tool'},{question:'继续',operation:'reply',answer:'允许的模型回答'}])
assert.doesNotMatch(JSON.stringify(context),/hidden|未授权|保密|标记名称|旧回答|目录|草稿/)
assert.equal(context.results,1)
assert.equal(activeChoices({...session,page:{...page,query:'new'}}),undefined)
assert.equal(activeChoices({...session,page:{...page,items:[{id:'other',label:'other'}]}}),undefined)
assert.equal(activeChoices({...session,page:{...page,editing:true}}),undefined)
assert.ok(parseContext(context))
assert.equal(context.rain,0)
assert.equal(context.snow,0)
const wet=defaultScene()
wet.weather=[{kind:'rain',amount:1.62,size:1.15,flow:1,tint:'#00bbcc'},{kind:'snow',amount:.56,size:.83,flow:.4,tint:''}]
const climate=modelContext(page,session,wet,sanitizeLayout(null))
assert.equal(climate.rain,4)
assert.equal(climate.snow,2)
assert.deepEqual(parseContext(climate),climate)
assert.doesNotMatch(JSON.stringify(climate),/flow|size|tint|00bbcc/)
for(const unknown of [-1,.2,6,'3',{},null,true]){
 assert.equal(parseContext({...context,rain:unknown}),null)
 assert.equal(parseContext({...context,snow:unknown}),null)
}
for(const invalid of [null,{...context,page:'admin'},{...context,body:'text'},{...context,history:[{question:'q',operation:'delete'}]},
 {...context,history:Array(5).fill({question:'q',operation:'reply'})},{...context,count:-1},{...context,transparency:120}])assert.equal(parseContext(invalid),null)
for(const valid of [{op:'find',area:'library',display:'list',query:'会议'},{op:'select',index:2,section:'journal'},{op:'describe',index:2},
 {op:'visit',page:'cards',current:true},{op:'tool',name:'related'},{op:'draft',area:'notes',text:'想法'},{op:'reply',text:'好'}]){
 assert.deepEqual(parsePlan(valid),valid)
}
for(const invalid of [null,'',[],{op:'wiki',command:'帮我整理知识库'},{op:'delete',id:42},{op:'visit',page:'admin'},
 {op:'visit',page:'notes',url:'https://example.test'},{op:'visit',page:'journal',current:true},
 {op:'find',area:'notes',filter:'all'},{op:'find',area:'library',query:'a'.repeat(121)},
 {op:'describe',index:2,section:'tasks'},{op:'select',index:'2'},{op:'select',index:0},{op:'select',index:1,section:'delete'},
 {op:'scene',command:'',code:'irrelevant'},{op:'draft',area:'notes',text:'body',save:true},
 {op:'style',value:'other'},{op:'reply',text:'\0'},{op:'reply',text:'x'.repeat(4001)}])assert.equal(parsePlan(invalid),null)
console.log('Global Agent ✓ '+checks+' local utterances, scoped references, consent, context minimization and model action validation')
