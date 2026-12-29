import {api} from '../client'
import {styles} from '../appearance'
import {titleOf,type Graph} from '../knowledge/types'
import type {WikiStatus} from '../knowledge/wikiTypes'
import type {CardPage,Unit} from '../knowledge/atlasTypes'
import type {useScenes} from '../scenes/SceneWorkspace'
import type {AgentPage,Target} from './page'
import {filterNames,pageNames,parsePlan,type LocalPlan,type Ordinal,type Page,type Section} from './plan'
import {activeChoices,modelContext,place,recognized,signature,type Choices,type Controls,type Place} from './session'
import {localIntent} from './intent'

const nouns={library:'条创意',notes:'份资料',journal:'条日志',cards:'张卡片',graph:'个节点'}
const examples={
 library:'试试「只看我创建的」「把结果换成列表」或「找一下会议助手，打开第二个」。',
 notes:'试试「这篇讲了什么」「找出和这篇相关的笔记」或「打开本篇图谱」。',
 journal:'试试「找一下部署记录」「展开第二条」或「记一条日志，今天完成了联调」。',
 cards:'试试「搜一下会议」「打开第一张」或「回到笔记」。',
 graph:'试试「搜索知识管理」「选中第二个」或「看看这个节点的关联笔记」。'
}
type Services={
 session:Controls;scenes:ReturnType<typeof useScenes>
 live:()=>boolean
 progress:(message:string)=>void
}
type Result={reply:string;choices?:Choices;close?:boolean;back?:Place}
const fail=(reason:string):never=>{throw new Error(reason)}
const same='页面或结果已经变化。请按现在看到的内容再说一次。'
const protect='你正在编辑内容。先保存或取消编辑，再让我切换页面或打开其他内容。'
const short=(s:string)=>s.length>50?s.slice(0,50)+'…':s
export const hint=(p:Page)=>examples[p]
const plain=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'')
export function position(index:Ordinal,items:Target[],cursor?:number,selected?:string){
 if(typeof index==='number')return index-1
 if(index==='last')return items.length-1
 const current=cursor??items.findIndex(i=>i.id===selected)
 return current+(index==='next'?1:-1)
}
function counts(p:AgentPage){
 return (p.more?'当前页 ':'')+p.items.length+' '+nouns[p.page]
}
// The card index already has section-aware extracts and precise source
// locations. Read both ends for a long document without another AI call.
async function current(s:Services,p:AgentPage){
 const file=p.file
 if(!file)return '请先打开一篇笔记，或在图谱中选中笔记节点。'
 const title='「'+titleOf(file.path)+'」'
 const n=p.note
 if(file.kind!=='md')return title+'是'+(file.kind==='image'?'图片':file.kind==='base'?'索引':'画板')+'。请选择一篇 Markdown 笔记查看要点。'
 const links=n?' · '+n.outgoing.length+' 条引用，'+n.incoming.length+' 条反向链接。':''
 const card=n?.wiki?.card
 let units:Unit[]=card?.digest?.units||[]
 let ai=!!card?.digest
 if(!units.length){
  const load=(page:number)=>api<CardPage>('/api/knowledge/cards',{id:file.id,query:'',origin:'',page})
  const first=await load(0)
  const key=signature(p)
  const valid=()=>s.live()&&!!s.session.slot.read()&&signature(s.session.slot.read()!)===key
  if(!valid())fail(same)
  units=first.items
  ai=first.ai>0
  if(first.more&&first.items.length){
   const last=await load(Math.ceil(first.total/first.items.length)-1)
   if(!valid()||last.total!==first.total)fail(same)
   units=units.concat(last.items)
  }
 }
 const parts=[title+links]
 if(ai&&card?.summary)parts.push('精读摘要 · '+card.summary)
 if(units.length){
  const picks=units.length<=3?units:[units[0],units[Math.floor(units.length/2)],units[units.length-1]]
  parts.push(ai?'已有精读卡片要点':'原文摘录')
  for(const u of picks){
   const section=u.section||u.title
   const point=u.point.length>144?u.point.slice(0,144).toWellFormed()+'…':u.point
   parts.push('• '+(section?short(section)+' · ':'')+(u.line>0?'第 '+u.line+' 行 · ':'')+point)
  }
 }else parts.push('暂无可用摘录。')
 return parts.join('\n')
}
function list(p:AgentPage,items=p.items,extra:Partial<Choices>={}):Choices{
 return {context:signature(p),items:items.slice(0,1000),more:p.more||items.length>1000,...extra}
}
async function settle(s:Services,page:Page,check?:(p:AgentPage)=>boolean){
 const until=Date.now()+9000
 // Wait for the newly mounted screen, including its normal debounced fetch.
 // Never perform a follow-up action on a previous page's DOM or old rows.
 while(Date.now()<until){
  await new Promise(resolve=>setTimeout(resolve,32))
  if(!s.live())fail(same)
  const p=s.session.slot.read()
  if(p?.page===page&&!p.loading&&(!check||check(p))){
   if(p.error)fail(p.error)
   return p
  }
 }
 return fail('页面还没有准备好。请稍后再试。')
}
function guard(p:AgentPage){
 if(p.editing)fail(protect)
 if(p.loading)fail('当前页面正在加载，请等内容显示后再试。')
}
async function visit(s:Services,p:AgentPage,page:Page,withFile=false,reset=false){
 guard(p)
 if(withFile&&!p.file)fail('请先打开一篇笔记，再说「查看这篇的卡片」或「这篇的图谱」。')
 if(p.page===page&&!reset&&!withFile)return p
 if(page==='journal'||page==='library'){
  location.hash=page
  return settle(s,page)
 }
 if(!p.knowledge){
  location.hash='knowledge'
  p=await settle(s,'notes')
 }
 guard(p)
 const tools=p.knowledge||fail(same)
 if(page==='graph'&&!tools.plugins.graph)fail('知识图谱插件已关闭。可以在知识库的插件设置里开启。')
 if(p.page!==page||reset||withFile){
  tools.visit(page,withFile?p.file||undefined:undefined)
  return settle(s,page)
 }
 return p
}
async function find(s:Services,p:AgentPage,query:string,filter?:AgentPage['filter'],grid?:boolean){
 guard(p)
 if(query.length>(p.page==='graph'?110:120))fail('关键词太长了，换个短一点的关键词吧。')
 p.find(query,filter,grid)
 const result=await settle(s,p.page,next=>next.query===query&&(filter===undefined||next.filter===filter)&&(grid===undefined||next.grid===grid))
 return result
}
async function open(s:Services,p:AgentPage,choices:Choices,index:Ordinal,section?:Section):Promise<Result>{
 guard(p)
 if(p.error)fail(p.error)
 if(choices.context!==signature(p))fail(same)
 if(section&&p.page!=='library')fail('项目的子页面需要先选一条创意。请告诉我项目名称。')
 const i=position(index,choices.items,choices.cursor,p.selected),item=choices.items[i]
 if(!item){
  const length=choices.items.length
  const reply=!length?'当前没有可以打开的结果。换个关键词试试。':
   index==='previous'||index==='next'?'已经到当前结果的'+(index==='previous'?'开头':'末尾')+'了。':
    '这里有 '+length+' 项。请从 1 到 '+length+' 之间选一项。'
  return {reply,choices}
 }
 const readNote=choices.related||p.page==='notes'
 const ok=choices.related?await p.knowledge?.open({id:item.id}):await p.open(item.id,section||choices.section)
 if(!ok)fail('没有打开这项内容。结果可能已变化，请刷新后重试。')
 const close=p.page==='library'||p.page==='cards'&&!choices.related
 const after=close?p:await settle(s,readNote?'notes':p.page,v=>v.selected===item.id)
 const verb=after.page==='graph'?'已选中':after.page==='journal'?'已定位到':'已打开'
 return {reply:verb+'「'+short(item.label)+'」。',choices:{...choices,cursor:i,context:signature(after)},close}
}
function overview(p:AgentPage):Result{
 const picked=p.file?'正在看「'+titleOf(p.file.path)+'」。':''
 const scope=p.filter&&p.filter!=='all'?' · '+filterNames[p.filter]:''
 const info=p.query?'与「'+p.query+'」匹配的':''
 const status=p.page==='library'?'，其中 '+p.items.filter(i=>i.hint==='实践中').length+' 条在实践中，'+p.items.filter(i=>i.hint==='待验证').length+' 条待验证':''
 const reply=pageNames[p.page]+scope+'有 '+info+counts(p)+status+'。'+picked
 return {reply,choices:list(p)}
}

export async function decide(text:string,s:Services,forceModel=false){
 const session=s.session
 const p=session.slot.read()||fail('页面正在切换，请稍后重试。')
 const context=modelContext(p,session,s.scenes.scene,s.scenes.layout)
 const local=forceModel?null:localIntent(text,{...context,last:session.thread.turns.at(-1),
  query:p.query||session.thread.turns.findLast(t=>t.query!==undefined)?.query,labels:activeChoices(session)?.items.map(i=>i.label)})
 const enabled=recognized(session,session.preferences)
 if(local)return {plan:local,p,enabled,model:false}
 if(!enabled)return {plan:null,p,enabled,model:false}
 const before=signature(p),route=location.hash
 s.progress('正在理解这句话…')
 const response=await api<{plan:unknown}>('/api/spirit/plan',{text,revision:session.revision,consent:true,context})
 if(!s.live()||location.hash!==route||!session.slot.read()||signature(session.slot.read()!)!==before)fail(same)
 const plan=parsePlan(response.plan)||fail('模型返回了无法识别的操作，本次没有执行。')
 return {plan,p:session.slot.read()!,enabled,model:true}
}

export async function execute(plan:LocalPlan,s:Services,p:AgentPage,model=false):Promise<Result>{
 const old=place(p),choices=activeChoices(s.session)
 const previous=(page:AgentPage)=>JSON.stringify(place(page))!==JSON.stringify(old)?old:undefined
 if(plan.op==='reply')return {reply:plan.text,choices}
 if(plan.op==='style'){
  s.session.appearance(plan.value)
  return {reply:'已打开'+styles[plan.value].name+'风格预览，请确认后保存。',close:true}
 }
 if(plan.op==='scene'){
  if(!s.scenes.command(model?'/场景 '+plan.command:plan.command)){
   if(!s.scenes.command('/场景 '+plan.command))fail('没有识别这个场景。')
  }
  return {reply:'已交给背景面板处理。',close:true}
 }
 if(plan.op==='back'){
  const target=s.session.thread.back||fail('本次对话还没有上一个页面。可以说「回创意库」。')
  p=await visit(s,p,target.page)
  if(target.query!==p.query||target.filter!==p.filter||target.grid!==p.grid)p=await find(s,p,target.query,target.filter,target.grid)
  if(target.page==='notes'&&target.file&&p.file?.id!==target.file){
   guard(p)
   if(!await p.open(target.file))fail('之前的笔记已无法打开。')
   p=await settle(s,'notes',x=>x.selected===target.file)
  }
  return {reply:'已回到'+pageNames[p.page]+'。',back:old}
 }
 if(plan.op==='visit'){
  const next=await visit(s,p,plan.page,plan.current,true)
  const subject=plan.current&&p.file?'「'+titleOf(p.file.path)+'」的':''
  return {reply:'已切换到'+subject+pageNames[plan.page]+'。',back:previous(next)}
 }
 if(plan.op==='draft'){
  const next=await visit(s,p,plan.area)
  guard(next)
  if(!next.draft)fail('当前页面不支持新建草稿。')
  next.draft!(plan.text)
  return {reply:'已打开编辑器，请检查内容后手动保存。',back:previous(next),close:true}
 }
 if(plan.op==='describe'||plan.op==='tool'&&plan.name==='current'){
  const options=choices||list(p)
  const index=plan.op==='describe'?position(plan.index,options.items,options.cursor,p.selected):
   options.cursor??(options.items.length===1?0:options.items.findIndex(t=>t.id===p.selected))
  if(!p.describe||options.related){
   if(plan.op==='describe'){
    const selected=await open(s,p,options,plan.index)
    if(selected.choices?.cursor!==index)return selected
    const active=s.session.slot.read()||fail(same)
    return {...selected,reply:await current(s,active),back:old}
   }
   return {reply:await current(s,p),choices}
  }
  const target=options.items[index]
  if(!target)return {reply:options.items.length?'请告诉我要看第几项。比如「第二个讲了什么」。':'当前没有可以查看的结果。',choices:options}
  const reply=p.describe(target.id)||fail(same)
  return {reply,choices:{...options,cursor:index}}
 }
 if(plan.op==='select'){
  const selected=await open(s,p,choices||list(p),plan.index,plan.section)
  return {...selected,back:p.page==='notes'||choices?.related?old:undefined}
 }
 if(plan.op==='tool'){
  switch(plan.name){
   case 'help':return {reply:'你在'+pageNames[p.page]+'。'+examples[p.page]+' 也可以让我调背景、查整理进度，或把刚才的回答记成笔记。',choices}
   case 'models':s.session.models();return {reply:'已打开模型设置。',close:true}
   case 'appearance':s.session.appearance();return {reply:'已打开页面风格预览。',close:true}
   case 'background':s.scenes.open();return {reply:'已打开动态背景。',close:true}
   case 'desktop':s.scenes.desktop();return {reply:'已进入桌面模式。',close:true}
   case 'overview':
    if(p.loading||p.error)fail(p.error||'当前页面正在加载，请稍后重试。')
    return overview(p)
   case 'recent':{
    const next=await visit(s,p,'library')
    const sorted=next.items.slice().sort((a,b)=>(b.updated||'').localeCompare(a.updated||''))
    const tasks=sorted.reduce((n,i)=>n+(i.mine||0),0)
    const items=sorted.slice(0,8).map(i=>({...i,hint:i.hint+' · '+new Date(i.updated!).toLocaleDateString('zh-CN')}))
    const scope=next.filter!=='all'||next.query?'按当前筛选，':''
    const reply=items.length?scope+'按更新时间列出最近的 '+items.length+' 条创意。'+(tasks?'当前列表有 '+tasks+' 个分配给你的未完成任务。':''):'当前列表还没有创意。'
    return {reply,choices:list(next,items),back:previous(next)}
   }
   case 'clearSearch':{
    const next=await find(s,p,'',p.page==='library'?'all':undefined)
    return {reply:'已清除搜索。现在有 '+counts(next)+'。',back:previous(next)}
   }
   case 'unread':{
    const next=await visit(s,p,'notes')
    const key=signature(next)
    const status=await api<WikiStatus>('/api/knowledge/wiki-status',{newOnly:false})
    if(!s.live()||!s.session.slot.read()||signature(s.session.slot.read()!)!==key)fail(same)
    const items=status.upcoming.map(f=>({id:f.id,label:titleOf(f.path),hint:f.path}))
    const reply=status.pending?'当前整理范围还有 '+status.pending+' 篇待处理，下面列出下一批。':'当前整理范围内没有待处理的笔记。'
    return {reply,choices:list(next,items,{related:true,more:status.pending>items.length}),back:previous(next)}
   }
   case 'related':{
    const file=p.file||fail('先打开一篇笔记，或在图谱中选中一篇。')
    if(!p.knowledge?.plugins.graph)fail('知识图谱插件已关闭，请先在知识库中开启。')
    const key=signature(p)
    const data=await api<Graph>('/api/knowledge/graph',{id:file.id,page:0})
    if(!s.live()||!s.session.slot.read()||signature(s.session.slot.read()!)!==key)fail(same)
    const items=data.items.map(n=>({id:n.id,label:titleOf(n.path),hint:n.semantic||n.automatic||(n.incoming&&n.outgoing?'互相引用':n.incoming?'引用了这篇':'这篇引用了它')}))
    const reply='「'+titleOf(file.path)+'」'+(items.length?'有 '+(data.more?'至少 ':'')+items.length+' 份关联资料。':'暂时没有已知关联。')
    return {reply,choices:list(p,items,{related:true,more:data.more})}
   }
  }
 }
 if(plan.op==='find'){
  p=await visit(s,p,plan.area)
  const query=plan.query??p.query
  const filter=p.page==='library'?(plan.filter??(plan.query!==undefined?'all':p.filter)):undefined
  p=await find(s,p,query,filter,plan.display===undefined?undefined:plan.display==='grid')
  const options=list(p,p.items,{section:plan.section})
  const total=p.items.length
  const exact=!!query&&p.items.map((item,i)=>plain(item.label)===plain(query)?i+1:0).filter(Boolean)
  const pick=plan.index||(plan.open&&!p.more?(total===1?1:exact&&exact.length===1?exact[0]:0):0)
  if(pick&&total)return {...await open(s,p,options,pick,plan.section),back:old}
  const title=p.filter&&p.filter!=='all'?filterNames[p.filter]+' · ':pageNames[p.page]+' · '
  const display=plan.display?(p.grid?'已切换到画廊。':'已切换到列表。'):''
  const phrase=query?'「'+query+'」':''
  const found=total?phrase+'找到 '+counts(p)+'。'+(plan.open?'要打开哪一项？':''):phrase+'没有匹配结果。可以换个关键词，或说「清空搜索」。'
  return {reply:display+title+found,choices:options,back:previous(p)}
 }
 return fail('这项操作需要在整理设置中确认。')
}
