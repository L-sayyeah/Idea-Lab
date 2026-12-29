import type {PageStyle} from '../appearance.ts'

// A model can select one bounded workspace operation. Only the browser can
// resolve an ordinal to an actual account-owned record. No raw URLs or IDs.
export const pages = ['library','journal','notes','cards','graph'] as const
export type Page = typeof pages[number]
export const areas = ['library','journal','notes'] as const
export type Area = typeof areas[number]
export const filters = ['all','active','pending','verified','mine','joined','tasks','archive'] as const
export type Filter = typeof filters[number]
export const sections = ['note','journal','tasks','agent','readme','development'] as const
export type Section = typeof sections[number]
const tools = ['help','overview','recent','current','related','models','appearance','background','desktop','wikiSettings','progress','unread','clearSearch'] as const
export type Tool = typeof tools[number]
export type Ordinal = number | 'next' | 'previous' | 'last'
export type Plan =
 | {op:'visit';page:Page;current?:boolean}
 | {op:'find';area:Page;query?:string;filter?:Filter;display?:'list'|'grid';open?:boolean;index?:number;section?:Section}
 | {op:'select';index:Ordinal;section?:Section}
 | {op:'describe';index:Ordinal}
 | {op:'tool';name:Tool}
 | {op:'draft';area:Area;text:string}
 | {op:'scene';command:string}
 | {op:'style';value:PageStyle}
 | {op:'reply';text:string}

export type LocalPlan = Plan | {op:'wiki';command:string} | {op:'back'} | {op:'clearChat'} | {op:'wikiOne'}
export const pageNames: Record<Page,string> = {library:'创意库',journal:'个人日志',notes:'知识库',cards:'知识卡片',graph:'知识图谱'}
export const filterNames: Record<Filter,string> = {all:'全部',active:'实践中',pending:'待验证',verified:'已验证',mine:'我创建的',joined:'参与共创',tasks:'我的任务',archive:'归档'}
export const areaFor = (page:Page):Area => page==='cards'||page==='graph'?'notes':page

const member = <const T extends string>(values:readonly T[], v:unknown):v is T => typeof v==='string' && values.includes(v as T)
const string = (value:unknown,max:number) => typeof value==='string' && value.length<=max && value.isWellFormed() && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
const index = (value:unknown) => Number.isInteger(value) && Number(value)>=1 && Number(value)<=1000
export function parsePlan(value:unknown):Plan|null {
 if(!value || typeof value!=='object' || Array.isArray(value) || Object.getPrototypeOf(value)!==Object.prototype)return null
 const item=value as Record<string,unknown>
 const shape = (...keys:string[]) => Object.keys(item).every(key=>key==='op'||keys.includes(key))
 const opt = (key:string,test:(v:unknown)=>boolean)=>!Object.hasOwn(item,key)||test(item[key])
 switch(item.op){
  case 'visit':
   if(!shape('page','current')||!member(pages,item.page)||!opt('current',v=>typeof v==='boolean'))return null
   if(item.current && !['graph','cards'].includes(item.page))return null
   break
  case 'find':
   if(!shape('area','query','filter','display','open','index','section')||!member(pages,item.area))return null
   if(!opt('query',v=>string(v,120))||!opt('open',v=>typeof v==='boolean')||!opt('index',index))return null
   if(!opt('filter',v=>member(filters,v))||!opt('display',v=>member(['grid','list'],v))||!opt('section',v=>member(sections,v)))return null
   if(item.area!=='library' && (item.display||item.filter||item.section))return null
   if(!item.query&&!item.display&&!item.filter&&!item.open&&!item.index&&item.query!=='')return null
   break
  case 'describe':
  case 'select':
   if(!(item.op==='select'?shape('index','section'):shape('index'))||!(index(item.index)||member(['next','previous','last'],item.index))||!opt('section',v=>member(sections,v)))return null
   break
  case 'tool': if(!shape('name')||!member(tools,item.name))return null;break
  case 'draft': if(!shape('area','text')||!member(areas,item.area)||!string(item.text,800))return null;break
  case 'style': if(!shape('value')||!member(['studio','mono','forest','blue'],item.value))return null;break
  case 'scene': if(!shape('command')||!string(item.command,200)||!(item.command as string).trim())return null;break
  case 'reply': if(!shape('text')||!string(item.text,4000)||!(item.text as string).trim())return null;break
  default: return null
 }
 return item as Plan
}

// No note text, paths, task names, search result titles, or draft bodies in
// this context. Only direct user turns and previous model replies are shared.
export type ModelContext = {
 page: Page; selected: boolean; editing: boolean; count: number; results: number
 filter: Filter; display:'list'|'grid'; scene:'pond'|'lake'|'sky'|'glow'
 mode:'focus'|'background'|'rail'|'banner'; transparency:number
 rain?:number; snow?:number
 history: {question:string;operation:string;answer?:string}[]
}
export function parseContext(value:unknown): ModelContext|null {
 if (!value || typeof value!=='object' || Array.isArray(value))return null
 const o=value as Record<string,unknown>
 if(Object.keys(o).some(k=>!['page','selected','editing','count','results','filter','display','scene','mode','transparency','rain','snow','history'].includes(k)))return null
 const quantity=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0&&Number(n)<=1000000
 if(!member(pages,o.page)||!member(filters,o.filter)||!member(['list','grid'],o.display)||
    !member(['pond','lake','sky','glow'],o.scene)||!member(['focus','background','rail','banner'],o.mode)||
    typeof o.selected!=='boolean'||typeof o.editing!=='boolean'||!quantity(o.count)||!quantity(o.results)||
    !quantity(o.transparency)||Number(o.transparency)>100||!Array.isArray(o.history)||o.history.length>4)return null
 const weather:Pick<ModelContext,'rain'|'snow'>={}
 for(const kind of ['rain','snow'] as const){
  if(!Object.hasOwn(o,kind))continue
  if(!quantity(o[kind])||Number(o[kind])>5)return null
  weather[kind]=Number(o[kind])
 }
 const history:ModelContext['history']=[]
 for(const h of o.history){
  if(!h||Object.keys(h).some(k=>!['question','operation','answer'].includes(k))||!string(h.question,800)||!member(['find','select','describe','visit','draft','tool','scene','style','reply','wiki','wikiOne','back'],h.operation)
   ||(h.answer!==undefined&&!string(h.answer,1000)))return null
  history.push({question:h.question,operation:h.operation,...(h.answer!==undefined?{answer:h.answer}:{})})
 }
 return {page:o.page,selected:o.selected,editing:o.editing,count:Number(o.count),results:Number(o.results),filter:o.filter,
  display:o.display,scene:o.scene,mode:o.mode,transparency:Number(o.transparency),...weather,history}
}
