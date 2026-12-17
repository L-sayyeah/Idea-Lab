const two=(n:number)=>String(n).padStart(2,'0')

// Group entries using the reader's calendar day, including across DST changes.
export function localMinute(value:Date){
 return String(value.getFullYear()).padStart(4,'0')+'-'+two(value.getMonth()+1)+'-'+two(value.getDate())+
  'T'+two(value.getHours())+':'+two(value.getMinutes())
}
export function toInstant(input:string,original?:string){
 if(original&&localMinute(new Date(original))===input)return original
 const date=new Date(input)
 if(!Number.isFinite(date.getTime())||localMinute(date)!==input)throw new Error('请填写有效的本地日期和时间。')
 return date.toISOString()
}
export function byDay<T extends {at:string}>(entries:T[]){
 const days=new Map<string,T[]>()
 for(const entry of entries){
  const day=localMinute(new Date(entry.at)).slice(0,10)
  const group=days.get(day)
  if(group)group.push(entry)
  else days.set(day,[entry])
 }
 return Array.from(days.entries())
}
