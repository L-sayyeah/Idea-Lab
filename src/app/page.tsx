'use client'
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowRight,ArrowUpRight,LockKeyhole,X,LoaderCircle,Eye,EyeOff,UserPlus} from 'lucide-react'
import Workspace from '../Workspace'
import type {User} from '../types'
import {api} from '../client'

type Session={user:User|null,setup:boolean,publicUrl:string}
function message(e:unknown){return e instanceof Error?e.message:'请求未完成。'}
function AccountFields({setup=false,member=false}:{setup?:boolean,member?:boolean}){
 const [show,toggle]=useState(false)
 return <>
 {(setup||member)&&<label>称呼<input name="name" autoComplete={member?'off':'nickname'} placeholder="你的名字或昵称" required maxLength={40}/></label>}
 <label>邮箱<input name="email" type="email" autoComplete={member?'off':'username'} placeholder="name@example.com" maxLength={180} required/></label>
 <label>{member?'初始密码':'密码'}<span className="gate-secret">
 <input name="password" type={show?'text':'password'} autoComplete={member||setup?'new-password':'current-password'} minLength={10} maxLength={128} placeholder={member||setup?'至少 10 位字符':'输入登录密码'} required/>
 <button type="button" aria-label={show?'隐藏密码':'显示密码'} onClick={()=>toggle(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button>
 </span></label>
 </>
}
function Access({session,onLogin}:{session:Session,onLogin:(u:User)=>void}){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false)
 const setup=session.setup
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  setBusy(true);setError('')
  try{onLogin(await api<User>(setup?'/api/setup':'/api/login',{name:f.get('name'),email:f.get('email'),password:f.get('password'),samples:f.has('samples')}))}
  catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <main className="gate">
  <header className="gate-top"><span><img src="/art/mark.svg" width="38" height="38" alt=""/>Idea Lab</span><a href={session.publicUrl+'/'} target="_blank" rel="noreferrer">作品集 <ArrowUpRight size={16}/></a></header>
  <div className="gate-landing">
   <section className="gate-visual"><span className="gate-index">01　/　ORBIT</span>
    <div className="gate-copy"><h1>创意实验室</h1><p>从最初的想法，到可以分享的作品。</p></div>
   </section>
   <section className="gate-form">
    <span className="gate-label"><LockKeyhole size={14}/> 本地私有工作区</span>
    <h2>{setup?'创建负责人账号':'欢迎回来'}</h2>
    <form onSubmit={submit}>
     <AccountFields setup={setup}/>
     {setup&&<label className="gate-check"><input type="checkbox" name="samples"/>添加 4 条示例创意</label>}
     {error&&<p role="alert">{error}</p>}
     <button className="gate-action" disabled={busy}>{busy?<LoaderCircle size={18}/>:<>{setup?'创建并进入':'登录'}<ArrowRight size={18}/></>}</button>
    </form>
   </section>
  </div>
 </main>
}
function Settings({user,close}:{user:User,close:()=>void}){
 const modal=useRef<HTMLDialogElement>(null)
 const [users,setUsers]=useState<User[]>([]),[busy,setBusy]=useState(false),[note,setNote]=useState(''),[error,setError]=useState('')
 useEffect(()=>{
  const el=modal.current!
  el.showModal()
  if(user.role==='owner')api<User[]>('/api/users').then(setUsers).catch(err=>setError(message(err)))
  return ()=>el.close()
 },[user])
 async function save(e:FormEvent<HTMLFormElement>,kind:'users'|'password'|'examples'){
  e.preventDefault();const form=e.currentTarget
  setBusy(true);setError('');setNote('')
  try{
   const r=await api<User>('/api/'+kind,Object.fromEntries(new FormData(form)))
   if(kind==='users'){setUsers(old=>[...old,r]);setNote('成员已添加。请私下告知初始密码。')}
   else if(kind==='password')setNote('密码已修改，其他会话已退出。')
   else {window.location.replace('/');window.location.reload()}
   form.reset()
  }catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <dialog ref={modal} className="gate gate-dialog" onCancel={close}>
  <header><h2>账号设置</h2><button aria-label="关闭" onClick={close}><X size={20}/></button></header>
  <p>{user.name} · {user.email}</p>

  <details><summary>修改密码</summary>
   <form onSubmit={e=>save(e,'password')}>
    <label>当前密码<input name="current" type="password" autoComplete="current-password" required/></label>
    <label>新密码<input name="password" type="password" placeholder="至少 10 位字符" minLength={10} maxLength={128} autoComplete="new-password" required/></label>
    <button className="gate-action" disabled={busy}>保存新密码</button>
   </form>
  </details>
  {user.role==='owner'&&<>
   <details><summary>工作区成员 · {users.length}</summary>
    {users.map(u=><div key={u.id} className="gate-member"><span>{u.name} · {u.email}</span>{u.role==='owner'?'负责人':'成员'}</div>)}
    <p>成员可以编辑全部创意和作品草稿。只有负责人可以发布和撤下作品。</p>
    <form onSubmit={e=>save(e,'users')}>
     <AccountFields member/><button className="gate-action" disabled={busy}><UserPlus size={16}/>添加成员</button>
    </form>
   </details>
   <details><summary>示例创意</summary>
    <form onSubmit={e=>save(e,'examples')}><p>仅在空白创意库中添加 4 条可编辑的示例，不会发布到作品集。</p>
    <button className="gate-action" disabled={busy}>添加示例</button></form>
   </details>
  </>}
  {note&&<p role="status">{note}</p>}{error&&<p role="alert">{error}</p>}
 </dialog>
}
export default function Page(){
 const [session,setSession]=useState<Session|null>(null)
 const [error,setError]=useState(''),[settings,show]=useState(false)
 const refresh=useCallback(()=>{setError('');api<Session>('/api/session').then(setSession).catch(e=>setError(message(e)))},[])
 useEffect(()=>{refresh();const end=()=>{show(false);setSession(null);refresh()};window.addEventListener('session-expired',end);return()=>window.removeEventListener('session-expired',end)},[refresh])
 async function logout(){
  try{await api('/api/logout',{});window.location.replace('/')}catch(e){window.alert(message(e))}
 }
 if(!session)return <div className="gate gate-loading"><img src="/art/mark.svg" width="48" height="48" alt="IDEA LAB"/>{error?<><p>{error}</p><button className="gate-action" onClick={refresh}>重试</button></>:<span>正在连接创意实验室…</span>}</div>
 if(!session.user)return <Access session={session} onLogin={u=>setSession({...session,user:u,setup:false})}/>
 return <><Workspace user={session.user} onSettings={()=>show(true)} onLogout={logout} publicUrl={session.publicUrl}/>
 {settings&&<Settings user={session.user} close={()=>show(false)}/>}</>
}

