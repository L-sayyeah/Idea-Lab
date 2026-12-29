import {intensityNames} from '../scenes/settings.ts'
import {isWeatherCommand} from '../scenes/weatherIntent.ts'
import {isSceneCommand} from '../scenes/intent.ts'
import {areaFor,type Area,type Filter,type LocalPlan,type ModelContext,type Ordinal,type Page,type Section} from './plan.ts'

export type Hints=Pick<ModelContext,'page'|'selected'|'mode'|'transparency'|'results'|'scene'|'rain'|'snow'>&{
 last?:{op:string;reply:string};query?:string;labels?:string[]
}
const tool=(name:Extract<LocalPlan,{op:'tool'}>['name']):LocalPlan=>({op:'tool',name})
const reply=(text:string):LocalPlan=>({op:'reply',text})
const unquote=(text:string)=>text.trim().replace(/^[「“《"](.+)[」”》"]$/s,'$1').trim()
const lead=/^(?:(?:你好|麻烦你?|请你?|可否|可以|能否|能不能|劳驾|帮忙|帮我|给我|替我|我想要?|我需要|我希望|现在|那就|再帮我|精灵)[,，\s]*)+/
const removeLead=(s:string)=>s.trim().replace(lead,'').trim()
const end=/[吧啊啦哦呀吗呢.,，。!！?？\s]+$/
const personal=/个人日志|日记|日志/
const vault=/知识库|笔记|文档|资料库|文件/
const ideas=/创意|项目|点子|想法/
const card=/知识卡片|知识卡|卡片墙|卡片/
const graph=/知识图谱|关系图谱|关系图|图谱/
const pageOf=(s:string):Page|undefined=>graph.test(s)?'graph':card.test(s)?'cards':personal.test(s)?'journal':vault.test(s)?'notes':ideas.test(s)?'library':undefined
const tabOf=(s:string):Section|undefined=>/开发日志/.test(s)?'journal':/任务/.test(s)?'tasks':/项目精灵|项目agent/i.test(s)?'agent':/readme|自述/i.test(s)?'readme':/开发进度|开发页/.test(s)?'development':undefined
const current=/这[篇份张个条本]|本[篇条文]|当前|正在看|刚才那篇|它的|和它|跟它|与它|它有|这份|该笔记|刚刚打开/
const ordinary=/^(?:打开|去|回到|进入|带我去|跳到|前往|返回|切换?到|换到|看看|看一下|查看|显示|看|打开一下|调出|展开|带我看|浏览|切换为|切换成|换成|回|到|转到){0,2}(?:我的|个人的?)?(?:创意库|项目库|创意列表|全部创意|首页|主页|日志|日记|知识库|笔记|笔记列表|知识卡片|知识卡|卡片墙|卡片|关系图|关系图谱|知识图谱|图谱)(?:页面|视图|页)?$/
const sectionEnd=/(?:这个|那个)?(?:项目|创意)?的?(?:开发日志|任务(?:列表)?|项目精灵|项目agent|readme|开发进度|开发页)$/i

function numberOf(raw:string){
 if(/^\d+$/.test(raw))return Number(raw)
 const digits='零一二三四五六七八九'
 const n=raw.replace(/两/g,'二')
 const parts=n.split('十')
 return parts.length===1?digits.indexOf(n):parts.length===2?(digits.indexOf(parts[0])||1)*10+digits.indexOf(parts[1]):0
}
const position=/(?:第\s*([0-9一二两三四五六七八九十]+)|最后一?|倒数第一|下(?:面)?一|上(?:面)?一|前一|头一)(?:个|项|条|篇|份|张|本|行|款|种|幅|名)?/
function ordinal(s:string):Ordinal|undefined{
 const m=s.match(position)
 if(!m)return
 if(m[1])return numberOf(m[1])
 if(/末|最后|倒数/.test(m[0]))return 'last'
 if(/^下/.test(m[0]))return 'next'
 if(/^头/.test(m[0]))return 1
 return 'previous'
}
function scope(s:string):Filter|undefined {
 if(/未归档|全部(?:创意|项目)?$|所有(?:创意|项目)?$|取消筛选|清除筛选|不限状态/.test(s))return 'all'
 if(/已?归档|档案库/.test(s))return 'archive'
 if(/待验证|没(?:有)?验证|未验证|还没验证|尚未验证/.test(s))return 'pending'
 if(/已(?:经)?验证|验证过|完成验证|验证通过/.test(s))return 'verified'
 if(/实践中|进行中|在做的|正在做|还在做|开发中|正在开发|在推进|正在实践|进行的/.test(s))return 'active'
 if(/分配给我|我的(?:待办|任务)|待办(?:任务)?|我负责的任务/.test(s))return 'tasks'
 if(/参与|共创|协作|加入的|一起做的/.test(s))return 'joined'
 if(/我(?:自己)?(?:创建|建立|建|发起|新建|做|提出)的|自己(?:创建|建|发起)的|我自己的|我的(?:创意|项目)$/.test(s))return 'mine'
}
function draft(text:string,ctx:Hints):LocalPlan|undefined{
 const reuse=text.match(/^(?:把|将|拿|用)?(?:刚才|上面|上一条|上次|之前|你的|这段|这条|这个|上一个|同样)(?:你)?(?:说的|的)?(?:回答|回复|内容|结果|总结|建议|话|那段话)?(?:给我|帮我)?(?:记成|变成|整理成|写成|写进|记进|放进|存进|保存为|存为|存成|记到|记入|写到|写入|加到|放到|存到|存入|做成|记录到|写|记)(?:一[条篇个份])?(?:新的?)?(创意|想法|点子|笔记|知识库|个人日志|日志|日记)(?:里|中)?$/)
 if(reuse){
  if(!ctx.last?.reply)return reply('还没有可引用的回答。先告诉我想记录的内容。')
  return {op:'draft',area:areaFor(pageOf(reuse[1])!),text:ctx.last.reply}
 }
 const match=text.match(/^(?:先)?(?:新建|加一?[个条篇份]?|增加|添加|建|创建|新增|新开|开|记|写|记录|记下|帮我记下|起草|草拟)(?:一下|下)?(?:一|两)?[个条篇份本]?(?:新的?)?(创意|想法|点子|项目|知识库笔记|笔记|个人日志|日志|日记)(?:草稿)?(?:[，,:：\s]*(?:名叫|名字叫|标题(?:是|叫|为)|取名为?|叫做?|内容(?:为|是)|关于|为)?[，,:：\s]*)(.*)$/s)
 if(match)return {op:'draft',area:areaFor(pageOf(match[1])!),text:unquote(match[2])}
 const quick=text.match(/^(?:在|往)(?:我的)?(知识库|创意库|个人日志|日志|笔记)(?:里|中)?(?:帮我)?(?:写下|记下|记录一下|记录|记一[笔条]|写一[条篇]|新建|添加)[，,:：\s]*(.+)$/s)
 if(quick)return {op:'draft',area:areaFor(pageOf(quick[1])!),text:unquote(quick[2])}
 const here=text.match(/^(?:记一下|记下来|记下|记录一下|新建一[个条篇]|写一[篇条])[\s,:：，]*(.+)$/s)
 if(here)return {op:'draft',area:areaFor(ctx.page),text:unquote(here[1])}
}

function lookup(s:string,ctx:Hints):LocalPlan|undefined {
 const suffix=s.match(/(?:[,，。\s]*(?:再|然后|并且|并|接着|之后|顺便|直接|接下来|给我|帮我)*)(?:打开|点开|进入|查看|展开|选中|选|看)(?:其中的?)?(?:第[0-9一二两三四五六七八九十]+|头一)(?:个|条|篇|项|张|份)?(?:的(?:任务|开发日志|项目精灵|README))?$/i)
 const index=suffix?ordinal(suffix[0]):undefined
 const before=(suffix?s.slice(0,s.length-suffix[0].length):s).trim()
 const enter=before.replace(/^(?:先)?(?:打开|进入|切换到|去)(知识库|笔记|创意库|个人日志|图谱|知识卡片)[,，]?(?:然后|并|再|接着|帮我)(?=搜|查|找)/,'$1')
 const front=enter.match(/^(?:到|去|在|从|帮我在|去我的|在我的)?(我的)?(个人日志|日记|日志|知识库|笔记|创意库|项目库|知识卡片|卡片|图谱|知识图谱)(?:里面|里|中|内)?(?:帮我|给我|再)?/)
 const body=front?enter.slice(front[0].length):enter
 const verb=body.match(/^(?:再|去|先|试试|继续|重新|改为|换成|给我|帮我|替我)*(?:搜索一下|搜索|搜一下|搜一搜|搜搜|搜下|搜|找一下|查找|找找看|找一找|找找|找下|找出|找|查询|查一下|查查|查|筛选出|打开一下|打开|点开|进入|展开|调出|带我去|看看|看一下|查看|看)(?:所有|全部)?/)
 if(!verb&&!/^(?:有没有|有无|有多少|有哪些)/.test(body))return
 let term=body.slice(verb?.[0].length||0).replace(/^(?:有没有|有无|有多少|有哪些|一下|所有|全部|那个|这个|一篇|一条|一个|一份|关于|和|与|跟|包含|名字叫|叫做?|名为|有关|[,:：，\s])+/,'').trim()
 const container=term.match(/^(?:我的)?(个人日志|日记|日志|知识库|笔记|创意库|项目库|知识卡片|卡片|知识图谱|图谱)(?:里面|里|中|内)(?:的|和|跟|与|关于)?/)
 if(container)term=term.slice(container[0].length).replace(/^(?:跟|与|和|关于)/,'').replace(/(?:有关|相关)的?(?:内容|记录|笔记|资料)$/,'')
 const section=front&&pageOf(front[0])!=='library'?undefined:tabOf(suffix?.[0]||'')||(/.的(?:开发日志|任务|项目精灵|README|开发进度)$/i.test(term)?tabOf(term):undefined)
 if(section)term=term.replace(sectionEnd,'')
 const tail=term.match(/(个人日志|日记|日志|笔记|文档|资料|文件|创意|项目|点子|想法|知识卡片|卡片|图谱)(?:都有哪些|有哪些|有吗|相关的?|里面|中的?|里的?)?$/)
 const area=section?'library':(container&&pageOf(container[1]))||(front&&pageOf(front[0]))|| (tail&&(tail[1]==='资料'?'notes':pageOf(tail[1])))||ctx.page
 const prefix=term.match(/^(?:我的)?(个人日志|日志|笔记|文档|创意|项目|知识卡片|卡片)[「“《"\s:：]+/)
 if(tail&&term.length>tail[0].length)term=term.slice(0,term.length-tail[0].length)
 if(prefix)term=term.slice(prefix[0].length-1).replace(/^[\s:：]+/,'')
 term=unquote(term.replace(/(?:的|相关的?|有关的?|这个|那个|这篇|这条|这个叫|相关内容|相关资料|相关信息|有哪些|有吗|一下|[,，\s])+$/,''))
 if(area==='journal')term=term.replace(/^最近的/,'')
 if(!term||term.length>120||/^(?:这|那|某|其|我|我的|现在|最近|今天|全部|所有|刚才|当前|相似|相关|最新|最近的|它)$/.test(term))return
 if(!verb&&!tail&&!front)return
 if(!front&&!tail&&!prefix&&!suffix&&!section&&/^(看|看看|看一下|查看|找)$/.test(verb?.[0]||'')&&/(怎么|什么|如何|哪里|能|哪些|正在|现在|最近|为什么|情况|有没有|还有多少|有什么|吗|呢|是谁)/.test(term))return
 if(/^(?:可以|说明|原因|天气|怎么|如何|能不能|为什么|谁|是否|一下|第)/.test(term))return
 const open=!!suffix||!!section||/打开|点开|进入|展开|调出|带我去/.test(verb?.[0]||'')
 return {op:'find',area:prefix?pageOf(prefix[1])!:area,query:term,open,...(typeof index==='number'?{index}:{}),...(section?{section}:{})}
}

function followUp(word:string,ctx:Hints):LocalPlan|undefined{
 // Reuse the user's previous keyword locally, including when the next
 // search belongs to a different page. Do not send result names to a model.
 const page=pageOf(word)
 if(ctx.results&&/^(?:就|选|要|打开|选第)?[0-9一二两三四五六七八九十]{1,4}$/.test(word)){
  const index=numberOf(word.replace(/^(?:就|选第|选|要|打开)/,''))
  if(index>0&&index<=1000)return {op:'select',index}
 }
 if(page&&/^(?:也|再|去|到|在|换到|换成|那|我|我的|刚才的|同样的|用同样的关键词|用刚才的关键词|这个词|帮我|试试|查一下|找一下|搜一下|搜索|搜搜|查查|找找){0,5}(?:知识库|笔记|日志|个人日志|创意库|项目库|知识卡片|图谱)(?:里面|里|中|再|也|还|帮我|搜|搜搜|找|找找|查|搜索|查查|看看|有没有|一样的|相同的|这个|它|一下|一遍|一次|试试|有|吗){0,5}$/.test(word)&&
   /也|再|同样|刚才|这个词|搜|查|找|有没有|^那/.test(word)){
  if(!ctx.query)return reply('要查哪个关键词？例如「在知识库找会议助手」。')
  return {op:'find',area:page,query:ctx.query}
 }
 if(ctx.results&&/^(?:刚才|上次|方才|之前)(?:找到|查到|搜到|搜索|搜|找|查|列出|返回|显示|给我|的|结果|候选|里面|中|里|那些|那个){1,5}(?:第|上|下|最后)/.test(word)){
  const index=ordinal(word)
  if(index)return {op:'select',index,section:tabOf(word)}
 }
 const named=word.match(/^(?:打开|看看|要|选择|选|就选|就要|看)?(?:有|包含|写着|带|标题里有|名字里有)?(.{1,60}?)(?:的)?(?:那|这)(?:个|一篇|篇|条|一项|一条|个项目|个创意|一个|份)(?:打开|就行)?$/)
 if(named&&ctx.labels?.length){
  const keyword=unquote(named[1]).toLowerCase()
  const matches=ctx.labels.map((s,i)=>s.toLowerCase().replace(/\s/g,'').includes(keyword)?i+1:0).filter(Boolean)
  if(matches.length===1)return {op:'select',index:matches[0]}
  if(matches.length>1)return reply('有好几项都带「'+keyword+'」。请选一个序号。')
 }
}

// Keep clear, reversible requests local. Unclear or conversational turns
// can be delegated by the user, never treated as an implicit wiki command.
export function localIntent(raw:string,ctx:Hints):LocalPlan|null{
 const original=removeLead(raw.replace(/^好(?:的)?[，,]\s*/, '')).replace(/^那(?:么)?[，,\s]*(?=(?:第|最后|上一个|下一个|打开|换成|再看|继续))/, '')
 const question=original.normalize('NFKC').trim()
 const s=question.replace(end,'').trim(),word=s.replace(/\s/g,'')
 if(!word)return null
 if(/^(?:还能|还可以|能|你能|可以|你还可以|你还能|你可以)(?:帮我)?(?:做|干|操作|处理|帮我做)(?:些|点)?(?:什么|啥|哪些事情|哪些事)$/.test(word))return tool('help')
 if(/^(?:你|这儿|这里)?(?:能否|可以|能|是否支持|能不能|支持)(?:帮我)?(?:定时|自动|每天|每日)?整理(?:笔记|知识库|文档|文件)?(?:吗|呢)?[?？。]*$/.test(raw.trim()))return reply('可以。说「每天晚上 9 点整理新文件」后，首次需要确认模型、目录和每日额度。没有待处理的新文件时会跳过。')
 if(/^(?:在)?(?:这个页面|这个界面|这页|当前页面|这里|这儿|当前页)(?:里|上)?(?:我|你|我们)?(?:能|可以|能帮我|可以帮我|能帮|能够|能不能|到底能)(?:干|做|操作|干点|做点)?(?:什么|啥|哪些事|些什么|些啥|哪些操作)$/.test(word))return tool('help')
 if(/^(?:我)?(?:现在|目前)?(?:正在|在)?(?:编辑|浏览|看)(?:的)?(?:是什么|什么|哪篇|哪一篇)$/.test(word))return tool('overview')
 if(/^(?:看一下|看看|查看|当前|现在|告诉我|显示一下|这里|背景|的|是)*(?:天气效果|雨雪强度|雨雪档位|雨量|雪量|什么雨|什么雪|下的什么雨|下的什么雪|下的多大雨|下的多大雪|下多大雨|下多大雪)(?:是多少|有多大|多大|几档|是什么|怎么样)?$/.test(word)){
  const levels=[ctx.rain&&intensityNames.rain[ctx.rain-1],ctx.snow&&intensityNames.snow[ctx.snow-1]].filter(Boolean)
  return reply((levels.length?'当前背景是'+levels.join('和')+'。':'当前背景没有开启雨雪。')+(ctx.mode==='focus'?'专注模式下背景已隐藏。':''))
 }
 if(/^(?:告诉我|教我|我想知道)?(?:怎么|如何|怎样)(?:让|调节?|设置|打开|开启|实现|切换|换成|调大|调小)?(?:背景|场景|画面|天气)?(?:下[大小中暴]?雨|下[大小中暴]?雪|雨[夹加]雪|雨雪|雨量|雪量|同时下雨)/.test(word))
  return reply('直接说「下大雨」「换成小雨」或「大雨加小雪」。还可以说「雨小点，雪大点」「只停雨」。动态背景面板里也能分开选雨量和雪量。')
 if(/^(?:告诉我|教我|我想知道)?(?:怎么|如何|怎样)(?:切换?到|切换?成|换成|设置|打开|调整|更换)?(?:动态)?(?:背景|星空|锦鲤|萤火|下雪|下雨|场景)/.test(word))return reply('点精灵右上角的背景图标可选场景和显示方式，也可以直接说「换成星空」或「让池塘下小雨」。')
 if(/^(?:清空|清除|删除|忘掉|重置)(?:本次|这次|刚才的|我们的|聊天|当前|所有)*(?:对话|上下文|聊天记录|对话记录|历史消息)$/.test(word))return {op:'clearChat'}
 if(/^(?:打开|查看|看看|进入|配置|设置|切换|更改)?(?:模型设置|模型配置|AI模型|大模型设置|模型管理|配置模型|模型)$/i.test(word))return tool('models')
 if(/^(?:帮助|使用说明|打个招呼|你好|嗨|hi|hello|在吗|你是谁|你会做什么|能做什么|你能干啥|可以干什么|有哪些功能|(?:我|你|这里|这页|这个页面|当前页面|全局精灵|全局agent|在这里|在这页)*(?:能|会|可以|能够|都|帮我|帮忙|帮我做|做|干|操作|用来){0,5}(?:什么|什么事|哪些事|哪些操作|哪些功能|啥)|怎么用(?:精灵)?)$/i.test(word))return tool('help')
 if(/^(?:回到|返回|打开)(?:上次|刚才|之前)(?:看的|看过的|的)?那?一?[条篇页个](?:笔记|页面)?$/.test(word))return {op:'back'}
 if(word==='上一步'&&ctx.last?.op!=='scene')return {op:'back'}
 if(/^(?:返回|回去|回到刚才|回到刚才那页|回到上一页|上一页|返回上一页|回上一页|回到之前的页面)$/.test(word))return {op:'back'}
 if(/^(?:清空|清除|取消|重置|去掉|退出|关掉)(?:当前|所有|这次|全部|的)*(?:搜索|搜索条件|搜索结果|搜索框|筛选|筛选条件|过滤|过滤条件)|^(?:显示全部|全部显示|看全部|恢复全部|全部显示出来)$/.test(word))return tool('clearSearch')
 if(/^(?:把|将)?(?:当前|这次|全部|所有)?(?:搜索|筛选|过滤|关键词)(?:条件|结果)?(?:都)?(?:清空|清掉|清除|取消|重置|去掉)$/.test(word))return tool('clearSearch')
 const seed=draft(original.replace(/^在这里(?=新建|记|写|创建)/,''),ctx)
 if(seed&&!/^(?:如何|怎么|为什么)/.test(word))return seed
 if(/^(?:暂停|停止|关闭|停用|取消|不要再|先暂停)(?:每天|每日|定时|自动|知识库|后台|本次|当前|所有|全部|的)*(?:整理|整理任务|整理计划)(?:了)?$/.test(word))return {op:'wiki',command:raw}
 if(isWeatherCommand(question,ctx.last?.op==='scene'))return {op:'scene',command:s}
 if(/^(?:不想|别|先别|不要|不必|无需|不用|暂不|不需要|先不要|别再|暂时不要|禁止|取消这次|算了|停一下)/.test(word))return reply('好的，保持当前页面和设置。')
 if(/^(?:有哪些|看看|找出|找一下|查看|列出|列一下|搜索|显示|哪些|还有哪些|当前|我的|知识库)(?:知识库|里|中|有|还有|哪些|那些|文件|笔记|是){0,5}(?:尚未|还没|没有|待|未)(?:整理|精读)(?:过|的|笔记|文件|资料|文档|列表){0,4}$/.test(word))return tool('unread')
 if(/^(?:删除|删掉|清空|覆盖|发布|上传|推送|提交|分享|发送|保存|修改权限|更改密码|把.+(?:删掉|删除|发布|归档|提交|发给|清空)|将.+(?:删掉|删除|发布|归档|提交|清空))/.test(word)&&!/^清空(?:全局|特效|页面)$/.test(word)&&!/保存后.*整理/.test(word))return reply('这项操作需要你在对应页面确认。我可以帮你先查找并打开目标。')
 if(/^(?:怎么|如何|怎样|能不能|可以|能否|为什么|什么是|是否|教我|告诉我怎么|解释|如果|能帮我解释)/.test(word)||/(?:怎么|如何|为什么|会不会|能不能|是什么|有何区别|有什么用|怎么回事|怎么做|的原理)/.test(word))return null
 const info=ordinal(word)
 if(info&&!/写成|记成|做成|写入|写进|存为|保存|记录|写到/.test(word)&&/介绍|读一下|概括|讲什么|说什么|内容|简介|讲了什么|写了什么|写的什么|说了什么|总结|详情是什么|详细说|关于什么|主要是/.test(word)&&!/^(?:找|搜|打开|查看|查找|删除|提交|新建)/.test(word))return {op:'describe',index:info}
 if(info&&/^(?:把|将).+(?:写成|记成|做成|写入|写进|存为|保存|记录|写到)/.test(word))return reply('可以先说「第几项讲了什么」，再说「把刚才的回答记成笔记」。')
 const latest=word.match(/^(?:打开|看看|查看|点开)?(?:我|我的)?(?:最新|最近|最近更新)(?:的)?(?:第([一二三四五六七八九十0-9]+))?一?[篇条个]?(笔记|个人日志|日志|日记)$/)
 if(latest)return {op:'find',area:pageOf(latest[2])!,query:'',...(latest[1]||/打开|一篇|一条|点开/.test(word)?{index:latest[1]?numberOf(latest[1]):1}:{})}
 const follow=followUp(word,ctx)
 if(follow)return follow
 if(/^(?:帮我)?(?:看看|查查|看一下|总结(?:一下)?|回顾(?:一下)?|说说|告诉我)?(?:我|我们|自己)?(?:最近|这两天|这几天|近期|这段时间)(?:都|主要|在|忙|忙着|做|干|了|有|还|做过)*(?:啥|什么|哪些事|哪些项目|什么项目|什么进展|更新|进展|动态|的创意|更新的创意)$/.test(word))return tool('recent')
 if(/^(?:看看|看一下|读一?下|说说|概括一下|盘点(?:一下)?|总结(?:一下)?|介绍一下|列出|列一下|告诉我|浏览|查看|打开|回顾|显示)?(?:这里|当前页面|当前页|这个页面|这一页|这页|本页|眼前|当前|这些|刚才的结果|搜索结果|有哪些创意|我的创意|最近的笔记|最近的日志|最近的创意)(?:里|上|的|共|一共|都|还|有|是|什么|哪些|几个|多少|内容|结果|情况|创意|项目|笔记|页面|日志|卡片|文件|东西|了|啥)*$/.test(word))return tool('overview')
 if(/^(?:查看|看看|看一下|打开|设置|配置|进入)?(?:知识库|知识|自动|全文精读|定时)?整理(?:设置|配置|选项)$/.test(word))return tool('wikiSettings')
 if(/^(?:查看|查查|看看|看一下|告诉我|知道|查一下)?(?:知识库|现在|目前|还有)*(?:多少|几)篇?(?:笔记|文件)?(?:还没|没|未|没有|待)(?:整理|精读)$/.test(word))return tool('progress')
 if(/^(?:查看|查询|看看|看一下|显示|检查|告诉我)?(?:知识库|自动|当前|我的|整理|精读|后台|还有)*(?:进度|状态|计划|待整理|还有多少篇|整理到哪了|进行到哪了|还有多少没整理|多少篇没整理|多少篇没有整理|整理完了|整理得怎么样|整理的怎么样)$/.test(word))return tool('progress')
 if(/^(?:暂停|停止|继续|停下来)$/.test(word)){
  if(ctx.last?.op==='scene')return {op:'scene',command:word==='继续'?'继续播放动效':'暂停动效'}
  if(ctx.last?.op==='wiki'&&word!=='继续')return {op:'wiki',command:'暂停自动整理'}
  return reply('要调整背景动效，还是知识库整理？可以说「暂停动效」或「暂停自动整理」。')
 }
 if(/(?:整理|精读|梳理|归纳)/.test(word)&&current.test(word)&&/这[篇份]|本篇|当前笔记|当前这篇|正在看|刚才那篇/.test(word)&&!/每天|自动|定时|全部/.test(word))return {op:'wikiOne'}
 if(/^(?!(?:搜|找|查找|查询|看看|打开|看一下|看|找一下))/.test(word)&&/(?:整理|精读|归纳|梳理|处理文件|处理知识库)/.test(word)&&!/[?？吗呢]/.test(question)&&!/(?:建议|方案|教程|方法|原理|出错|失败|不对|没反应|不够)/.test(word))return {op:'wiki',command:raw}
 if(current.test(word)&&/图谱|关系图/.test(word))return {op:'visit',page:'graph',current:true}
 if(/(?:相关|相似|关联|双链|链接到|引用|反向链接|连着|有联系)/.test(word)&&(current.test(word)||/^(?:查找|找找|找|看看|查看|打开|有哪些|看)?(?:关联|相似|相关|双链|反向链接)(?:的)?(?:笔记|文档|文件|内容|资料|文章)?$/.test(word)))return tool('related')
 if(current.test(word)&&/卡片|知识卡/.test(word))return {op:'visit',page:'cards',current:true}
 if((current.test(word)||/本篇|这篇|当前笔记|选中的笔记/.test(word))&&/总结|概括|说说|讲了|看看|读一下|内容|概览|说了|摘要|要点|介绍|讲什么|讲的什么|说的什么|关于什么|观点|主要意思|核心|大意|讲的是|大概说/.test(word))return tool('current')
 const style=word.match(/^(?:把|给|用|预览|试一下|试试|换个|来个|换|使用|切换|切换到|切换成|换成|改成|调成|调为|设置为|变成|设为|页面|全局|网站|的|风格|主题|样式){0,7}(黑白|原色|青瓷|蓝图)(?:风格|主题|模式|样式|页面|风)?$/)
 if(style)return {op:'style',value:style[1]==='黑白'?'mono':style[1]==='青瓷'?'forest':style[1]==='蓝图'?'blue':'studio'}
 if(/^(?:打开|设置|配置|查看|改变|更换|换个|调整|切换|选个|挑选)?(?:页面风格|页面样式|外观|外观设置|主题设置|换肤|主题风格)$/.test(word))return tool('appearance')
 if(/^(?:打开|调整|设置|配置|查看|更换|换个|换|切换|进入)?(?:背景设置|场景设置|动态背景设置|背景面板|背景|动态背景)$/.test(word))return tool('background')
 if(/^(?:显示桌面|桌面模式|进入桌面|进入桌面模式|清空全局|隐藏所有页面|只看背景|隐藏页面|收起所有窗口)$/.test(word))return tool('desktop')
 if(ordinary.test(word))return {op:'visit',page:pageOf(word)||'library'}
 if(/^(?:让它|让背景|背景|再|更|稍微){0,4}透明(?:一点|点|一些|些)$/.test(word))return {op:'scene',command:'底色透明度'+Math.min(100,ctx.transparency+10)+'%'}
 if(/^(?:再|更|让它|将它|把它|稍微|稍稍|背景|把背景|调得|调|再调){0,4}(?:淡|浅|低调|弱|不明显|浓|明显|清楚|清晰|显眼)(?:一?点|一?些|点儿|一点点)$/.test(word)&&(ctx.mode==='background'||ctx.last?.op==='scene'||word.includes('背景'))){
  const sign=/浓|明显|清楚|清晰|显眼/.test(word)&&!word.includes('不明显')?1:-1
  return {op:'scene',command:'底色透明度'+Math.max(0,Math.min(100,ctx.transparency+10*sign))+'%'}
 }
 if(/^(?:撤销|撤回|改回去|恢复刚才的|还原|上一步)$/.test(word)&&ctx.last?.op==='scene')return {op:'scene',command:'撤销背景'}
 if(/^(?:再|给它|给我|加|多|补|增加|添|来|几|放|多放|多加|减|少|去掉|减少){1,5}几条(?:鱼)?$/.test(word)&&(ctx.last?.op==='scene'||ctx.scene==='pond'))return {op:'scene',command:/少|减|去掉/.test(word)?'减少3条鱼':'增加3条鱼'}
 if(!/创意|项目|搜|找|查|资料/.test(word)&&isSceneCommand(/[雨雪]/.test(word)?question:s,ctx.last?.op==='scene'))return {op:'scene',command:s}
 const selection=ordinal(word)
 if(selection!==undefined&&!/^(?:搜|查|找|查询)|然后|接着|再打开|[,，]|关于/.test(word)&&
    /^(?:打开|选|选中|选择|还是|就|我要|看|看看|再看|点开|进入|展开|换|换成|去|去看|读|继续|带我去|切到|跳到|是|帮我打开|看看其中的|其中的|这里的|刚才的|列表里|里面的|倒数|结果里|给我看|排在|那我看){0,4}(?:第|倒数|最后|头一|上一|下一|上面一|下面一|前一)/.test(word)){
  if(typeof selection==='number'&&(selection<1||selection>1000))return reply('请从第 1 项开始选。')
  const section=tabOf(word)
  return {op:'select',index:selection,...(section?{section}:{})}
 }
 const filter=scope(word)
 const display=/列表(?:视图|模式|形式|显示)?|一行一个|一行一条|一排一个/.test(word)?'list':/网格|画廊|宫格|卡片视图|平铺/.test(word)?'grid':undefined
 const refine=filter||display
 if(refine&&!/(?:笔记|知识|日志|文件|图谱|文档|场景|代码|原理|任务列表|主题)/.test(word)&&!/(?:搜|查找|查一下|名为|叫做|标题|关于|「|“)/.test(word)){
  if(!ideas.test(word)&&ctx.page!=='library'&&!filter)return null
  return {op:'find',area:'library',...(filter?{filter}:{}),...(display?{display}:{}),...(typeof selection==='number'?{index:selection}:{})}
 }
 if(/^(?:换成|改搜|改查|换个关键词|换为|换成搜|再试试|再搜搜|试试).+/.test(s)&&ctx.last?.op==='find'&&!isSceneCommand(s,true)){
  return {op:'find',area:ctx.page,query:unquote(s.replace(/^(?:换成搜|换成|改搜|改查|换个关键词|换为|再试试|再搜搜|试试)\s*/,''))}
 }
 if(/^(?:打开|去|看看|查看|点开|带我去)?(?:刚才的|它|那个|这个)(?:的)?(?:任务|开发日志|项目精灵|README)?$/i.test(word)){
  if(ctx.results===1)return {op:'select',index:1,section:tabOf(word)}
  if(ctx.results>1)return reply('有多个候选。请告诉我要打开第几个，或直接点下面的结果。')
 }
 if(ctx.last?.op==='scene'&&/^(?:它|这个|让它|让它们|再|把它|稍微|稍稍|更){0,3}(快|慢|暗|亮|少|多|大|小|密|稀)(?:些|点|一点|一点点|一些)$/.test(word)){
  const change=word.match(/(快|慢|暗|亮|少|多|大|小|密|稀)(?:些|点|一点|一点点|一些)$/)!
  return {op:'scene',command:change[1]+'一点'}
 }
 if(/^(?:你|我|我们|大家|他|他们)?(?:有|还|能|应该|想|觉得|知道|要|做|接下来|今天|明天|为什么|如果|是不是|有没有什么|会不会|请问)/.test(word)&&!(/^(有没有|有哪些|有多少)/.test(word)&&pageOf(word)))return null
 return lookup(s,ctx)||null
}
