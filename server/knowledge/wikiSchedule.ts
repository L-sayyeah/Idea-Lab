import {randomUUID} from 'node:crypto'
import type {PoolClient} from 'pg'
import {ensure} from '../store.ts'
import {folderPath,prefix,hasWork,type Curator} from './wikiStore.ts'
import type {WikiIntent,WikiJob} from '../../src/knowledge/wikiTypes.ts'

const day=86400000,offset=8*3600000
export function checkedTime(value:unknown){
 ensure(typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value),'请用 24 小时制设置北京时间，例如 21:00。')
 return value
}
// Keep an absolute deadline in the vault. One restart catches up at most one
// missed pass. The first setup may still take effect in the current minute.
export function nextDaily(time:string,now=Date.now(),first=false){
 const [hours,minutes]=checkedTime(time).split(':').map(Number)
 const slot=Math.floor((now+offset)/day)*day-offset+(hours*60+minutes)*60000
 return new Date(slot+(now>=slot+(first?60000:0)?day:0)).toISOString()
}
export const tomorrow=(now=Date.now())=>nextDaily('00:00',now)
export const granted=(cfg:Curator)=>!!cfg.fullText&&!!cfg.revision
export function inScope(parent:string,folder:string){return prefix(folder).startsWith(prefix(parent))}
export function pause(cfg:Curator,notice=''):Curator{
 return {...cfg,auto:false,revision:'',fullText:false,stamp:randomUUID(),notice,
  job:undefined,nextAt:undefined,waitingUntil:undefined}
}
export async function snapshot(c:PoolClient,account:number,cfg:Curator,origin:WikiJob['origin'],folder=cfg.folder,newOnly=cfg.newOnly){
 ensure(granted(cfg)&&inScope(cfg.folder,folder),'目录超出了当前授权范围，请先修改整理设置。',403)
 const {rows:[{until}]}=await c.query('SELECT clock_timestamp()::text AS until')
 const job={id:randomUUID(),origin,folder,newOnly,until}
 return await hasWork(c,account,job)?job:undefined
}

function chineseNumber(text:string){
 if(/^\d{1,2}$/.test(text))return Number(text)
 const digits='零一二三四五六七八九'
 text=text.replaceAll('两','二').replaceAll('〇','零')
 if(text.length===1&&digits.includes(text))return digits.indexOf(text)
 if(/^零[一二三四五六七八九]$/.test(text))return digits.indexOf(text[1])
 if(!/^[一二三四五]?十[一二三四五六七八九]?$/.test(text))return NaN
 const [t,u]=text.split('十')
 return (t?digits.indexOf(t):1)*10+(u?digits.indexOf(u):0)
}
function clock(period:string,hour:string,minute?:string){
 let h=chineseNumber(hour)
 const m=minute==='半'?30:minute==='一刻'?15:minute==='三刻'?45:minute?chineseNumber(minute):0
 if(period){
  ensure(h>=0&&h<=12,'时段后请用 12 小时制，例如晚上 9 点。')
  if(period==='中午'&&h>=1&&h<11)h+=12
  if(['下午','晚上','晚间','傍晚','晚'].includes(period)&&h>0&&h<12)h+=12
  if(['凌晨','午夜','晚上','晚','晚间'].includes(period)&&h===12&&chineseNumber(hour)===12)h=0
 }
 return checkedTime(String(h).padStart(2,'0')+':'+String(m).padStart(2,'0'))
}

// Routing is deliberately local. No draft command, vault text or model quota
// is needed to inspect a schedule, stop it or discover an empty inbox.
export function interpret(command:string):WikiIntent{
 let input=command.trim()
 let folder:string|undefined
 input=input.replace(/「([^「」]+)」|“([^“”]+)”|"([^"]+)"/g,(_,a,b,c)=>{
  ensure(folder===undefined,'一次只能指定一个文件夹。')
  folder=folderPath(a||b||c)
  ensure(!!folder,'请明确指定目录，或不写目录以使用授权范围。')
  return '目录'
 })
 input=input.normalize('NFKC').replace(/\s+/g,'').replace(/[。,!、]+$/g,'')
  .replace(/^(?:请你|请|麻烦你|麻烦|让你|我想让你|我想|我需要|给我|帮我|帮忙|替我)+/,'')
  .replace(/自动化整理/g,'自动整理').replace(/每次保存(?:后|时)/g,'保存后').replace(/^以后/,'')
  .replace(/新上传|新建的|新添加|新保存/g,'新增')
  .replace(/\(?(?:只在|只有|只当|如果|当)?(?:(?:还没|没有|未|尚未)整理(?:过)?(?:且|并且|并))?(?:存在|有)(?:未整理的)?新(?:文件|资料|笔记)(?:时|才|的情况下)\)?/g,'新文件')
 if(!folder&&/^(?:查看|查询|看看|看一下|显示|检查|告诉我)?(?:知识库|自动|当前|我的|整理)*(?:进度|状态|计划|待整理|还有多少篇|整理到哪了|还有多少没整理)[?吗呢]*$/.test(input))return {action:'status'}
 if(!folder&&/^(暂停|停止|停一下|先暂停|停下来)$/.test(input))return {action:'pause'}
 if(!folder&&/^(?:暂停|停下|停止|关闭|取消|停用|不要再)(?:每天|每日|定时|自动|知识库|后台|本次|当前|所有|全部|的)*(?:整理|整理任务|整理计划|计划|任务)(?:了)?$/.test(input))return {action:'pause'}
 const daily=/每天|每日|每晚|每早|每夜/.test(input)||/^(开启|启用|设置)(?:定时|自动|定时自动)整理$/.test(input)
 const save=/保存后|保存时|每次保存|随存随|保存即/.test(input)
 ensure(!(daily&&save),'每天定时和保存后整理请选择一种。')
 let time:string|undefined
 if(daily){
  input=input.replace(/每晚/g,'每天晚上').replace(/每早/g,'每天早上').replace(/每夜/g,'每天晚上')
  input=input.replace(/(凌晨|午夜|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚间|晚)?([0-9零〇一二两三四五六七八九十]{1,3})(?:点钟?|时|:)(半|一刻|三刻|[0-9零〇一二两三四五六七八九十]{1,3}分?)?/g,
   (all,p,h,m)=>{
    ensure(!time&&(!all.endsWith(':')),'请只指定一个完整的每日时间。')
    time=clock(p||'',h,m?.replace(/分$/,''))
    return ''
   })
 }
 const newOnly=/(新文件|新资料|新文档|新笔记|新增|新加入|新建|从未整理|新导入|新的)/.test(input)
 const modified=/(修改|更新|变更)/.test(input)
 // Consume known words only. Unknown qualifiers (especially a named location
 // or a negative constraint) must never silently mean "process the whole vault".
 const clean=input.replace(/没有整理过|没有整理|还没整理过|还没整理|没整理过|尚未整理|未整理过|未整理|待整理|没整理|从未整理过|从未整理/g,'待办')
 const rest=clean.replace(/(?:每次保存|保存后|保存时|保存即|随存随|每天|每日|北京时间|定时|有新文件时|有新文件|然后|一次|一遍|一下|按时|自动|现在|立即|马上|开始|开启|启用|设置为|设置|改成|改为|执行|帮我|给我|为我|请|进行|持续|继续|全部|所有|个人|我的|当前|范围内|知识库|知识|文件夹|目录|里面|里|中|下|资料|文档|笔记|文件|内容|素材|文章|新增|新加入|新建|新导入|新|修改|更新|变更|待办|还|过|整理|归纳|梳理|精读|处理|在|的|都|只|就|把|和|或|及|并|也|吧|了|,)/g,'')
 ensure(!rest&&/(整理|梳理|精读|处理|归纳)/.test(clean)&&!/[?？]/.test(input),
  '我支持整理、查看进度、设置时间和暂停。可以说「帮我整理知识库」或「每天晚上 9 点整理新文件」。指定文件夹时请用「」括起来。')
 ensure(!folder||!daily&&!save,'定时整理使用已授权的目录。请在设置中更改目录。')
 return {action:daily?'daily':save?'save':'run',folder,time,newOnly:modified?false:newOnly?true:undefined}
}
