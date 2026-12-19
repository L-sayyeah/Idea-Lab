'use client'
import {useEffect,useState} from 'react'
import {LoaderCircle} from 'lucide-react'
import {api} from './client'

const message=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重试。'

export function EmailCode({reset}:{reset:boolean}){
 const [pending,busy]=useState(false),[remaining,count]=useState(0)
 const [note,hint]=useState(''),[error,warn]=useState('')
 useEffect(()=>{
  if(remaining<=0)return
  const t=setTimeout(()=>count(n=>n-1),1000)
  return ()=>clearTimeout(t)
 },[remaining])
 async function request(form:HTMLFormElement){
  const email=form.elements.namedItem('email') as HTMLInputElement
  const invite=form.elements.namedItem('invite') as HTMLInputElement|null
  if(!email.reportValidity()||(invite&&!invite.reportValidity())||pending||remaining)return
  busy(true);warn('');hint('')
  const target=email.value
  try{
   await api(reset?'/api/password/code':'/api/register/code',{email:target,...(invite?{invite:invite.value}:{})})
   if(email.value!==target)return
   count(60)
   hint((reset?'若该邮箱已注册':'若该邮箱可以注册')+'，请查收验证码，10 分钟内有效。请同时检查垃圾邮件。')
  }catch(e){warn(message(e))}finally{busy(false)}
 }
 return <div className="gate-code">
  <label htmlFor="email-code">邮箱验证码</label>
  <div><input id="email-code" name="code" required type="text" inputMode="numeric" autoComplete="one-time-code"
    pattern="[0-9]{6}" maxLength={6} placeholder="6 位数字" aria-describedby="code-status"/>
   <button type="button" disabled={pending||remaining>0} onClick={e=>void request(e.currentTarget.form!)}>
    {pending?<LoaderCircle size={16} className="il-spin"/>:remaining?remaining+' 秒后重发':note?'重新发送':'获取验证码'}
   </button>
  </div>
  <p id="code-status" role={error?'alert':'status'}>{error||note}</p>
 </div>
}
