'use client'
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowRight,ArrowUpRight,LockKeyhole,X,LoaderCircle,Eye,EyeOff,UserPlus} from 'lucide-react'
import Workspace from '../Workspace'
import type {User} from '../types'
import {api,checkSession} from '../client'

type Session={version:string,user:User|null,setup:boolean,publicUrl:string}
function message(e:unknown){return e instanceof Error?e.message:'请求未完成。'}
function AccountFields({setup=false,member=false,initialEmail='',remember}:{setup?:boolean;member?:boolean;initialEmail?:string;remember?:(email:string)=>void}){
 const [show,toggle]=useState(false)
 return <>
 {(setup||member)&&<label>称呼<input name="name" autoComplete={member?'off':'nickname'} placeholder="你的名字或昵称" required maxLength={40}/></label>}
 <label>邮箱<input name="email" type="email" defaultValue={initialEmail} onChange={e=>remember?.(e.target.value)} autoComplete={member?'off':'username'} placeholder="name@example.com" maxLength={180} required/></label>
 <label>{member?'初始密码':'密码'}<span className="gate-secret">
 <input name="password" type={show?'text':'password'} autoComplete={member||setup?'new-password':'current-password'} minLength={10} maxLength={128} placeholder={member||setup?'至少 10 位字符':'输入登录密码'} required/>
 <button type="button" aria-label={show?'隐藏密码':'显示密码'} onClick={()=>toggle(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button>
 </span></label>
 </>
}
function Access({session,onLogin}:{session:Session,onLogin:(u:User)=>void}){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false)
 const setup=session.setup
 const [register,setRegister]=useState(()=>!setup&&location.hash==='#register')
 const email=useRef('')
 useEffect(()=>{
  function route(){
   setRegister(!setup&&location.hash==='#register')
   if(/^#join\/[a-f0-9-]{29}$/i.test(location.hash))sessionStorage.setItem('team-invite',location.hash.slice(6))
   setError('')
  }
  route()
  window.addEventListener('hashchange',route)
  return ()=>window.removeEventListener('hashchange',route)
 },[setup])
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(busy)return
  const f=new FormData(e.currentTarget)
  if(register&&f.get('password')!==f.get('confirm')){setError('两次输入的密码不一致。');return}
  setBusy(true);setError('')
  try{
   const account=await api<User>(setup?'/api/setup':register?'/api/register':'/api/login',{
    email:f.get('email'),password:f.get('password'),
    ...(setup||register?{name:f.get('name')}:{}),
    ...(setup?{samples:f.has('samples')}:{})
   })
   if(sessionStorage.getItem('team-invite'))history.replaceState(null,'','/#join/'+sessionStorage.getItem('team-invite'))
   else if(register||location.hash==='#login'||location.hash==='#register')history.replaceState(null,'','/#library')
   onLogin(account)
  }
  catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <main className="gate">
  <header className="gate-top"><span><img src="/art/mark.svg" width="38" height="38" alt=""/>Idea Lab<small className="lab-version">v{session.version}</small></span>{session.publicUrl&&<a href={session.publicUrl+'/'} target="_blank" rel="noreferrer">作品集 <ArrowUpRight size={16}/></a>}</header>
  <div className="gate-landing">
   <section className="gate-visual"><span className="gate-index">01　/　ORBIT</span>
    <div className="gate-copy"><h1>创意实验室</h1><p>从最初的想法，到可以分享的作品。</p></div>
   </section>
   <section className={'gate-form'+(register?' gate-register':'')}>
    <span className="gate-label"><LockKeyhole size={14}/> 本地私有工作区</span>
    <h2>{setup?'创建负责人账号':register?'注册账号':'欢迎回来'}</h2>
    {register&&<p className="gate-intro">创建独立的个人空间，无需邀请码。</p>}
    <form key={register?'register':'login'} onSubmit={submit}>
     <AccountFields setup={setup||register} initialEmail={email.current} remember={value=>{email.current=value}}/>
     {register&&<label>确认密码<input name="confirm" type="password" autoComplete="new-password" minLength={10} maxLength={128} placeholder="再次输入密码" required/></label>}
     {setup&&<label className="gate-check"><input type="checkbox" name="samples"/>添加 4 条示例创意</label>}
     {error&&<p role="alert">{error}</p>}
     <button className="gate-action" disabled={busy}>{busy?<LoaderCircle size={18}/>:<>{setup?'创建并进入':register?'注册并进入':'登录'}<ArrowRight size={18}/></>}</button>
    </form>
    {!setup&&<p className="gate-switch">{register?'已有账号？':'还没有账号？'}
     <a href={register?'#login':'#register'} onClick={e=>{if(busy)e.preventDefault()}}>{register?'返回登录':'注册账号'}</a>
    </p>}
   </section>
  </div>
 </main>
}
function FirstPassword({user,done,logout}:{user:User;done:(u:User)=>void;logout:()=>void}){
 const [error,warn]=useState(''),[busy,wait]=useState(false)
 async function change(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  const f=new FormData(e.currentTarget)
  if(f.get('password')!==f.get('confirm')){warn('两次输入的新密码不一致。');return}
  wait(true);warn('')
  try{done(await api<User>('/api/password',{current:f.get('current'),password:f.get('password')}))}
  catch(err){warn(message(err))}finally{wait(false)}
 }
 return <main className="gate"><section className="gate-landing">
  <section className="gate-visual"><span className="gate-index">IDEA LAB</span><div className="gate-copy"><h1>个人工作区</h1><p>创意、日志和附件只属于你的账号。</p></div></section>
  <section className="gate-form">
   <span className="gate-label"><LockKeyhole size={14}/>{user.email}</span>
   <h2>设置个人密码</h2>
   <form onSubmit={change}>
    <label>初始密码<input type="password" name="current" autoComplete="current-password" required maxLength={128}/></label>
    <label>新密码<input type="password" name="password" autoComplete="new-password" minLength={10} maxLength={128} placeholder="至少 10 位字符" required/></label>
    <label>确认新密码<input type="password" name="confirm" autoComplete="new-password" minLength={10} maxLength={128} required/></label>
    {error&&<p role="alert">{error}</p>}
    <button className="gate-action" disabled={busy}>保存并进入</button>
    <button type="button" onClick={logout} disabled={busy}>退出登录</button>
   </form>
  </section>
 </section></main>
}
function Settings({user,version,close}:{user:User,version:string,close:()=>void}){
 const modal=useRef<HTMLDialogElement>(null)
 const [users,setUsers]=useState<User[]>([]),[busy,setBusy]=useState(false),[note,setNote]=useState(''),[error,setError]=useState('')
 useEffect(()=>{
  const el=modal.current!
  el.showModal()
  if(user.role==='owner')api<User[]>('/api/users').then(setUsers).catch(err=>setError(message(err)))
  return ()=>el.close()
 },[user])
 async function save(e:FormEvent<HTMLFormElement>,kind:'users'|'password'|'examples'|'logout-others'){
  e.preventDefault();const form=e.currentTarget
  setBusy(true);setError('');setNote('')
  try{
   const r=await api<User>('/api/'+kind,Object.fromEntries(new FormData(form)))
   if(kind==='users'){setUsers(old=>[...old,r]);setNote('成员已添加。请私下告知初始密码。')}
   else if(kind==='logout-others')setNote('其他设备的登录会话已失效。')
   else if(kind==='password')setNote('密码已修改，其他会话已退出。')
   else {window.location.replace('/');window.location.reload()}
   form.reset()
  }catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <dialog ref={modal} className="gate gate-dialog" onCancel={close}>
  <header><h2>账号设置</h2><button aria-label="关闭" onClick={close}><X size={20}/></button></header>
  <p>{user.name} · {user.email} · {user.role==='owner'?'负责人':'成员'}</p>
  <p>个人空间仅自己可见。已发布的作品仍可公开访问。</p>
  <p>IDEA LAB · v{version}</p>

  <details><summary>修改密码</summary>
   <form onSubmit={e=>save(e,'password')}>
    <label>当前密码<input name="current" type="password" autoComplete="current-password" required/></label>
    <label>新密码<input name="password" type="password" placeholder="至少 10 位字符" minLength={10} maxLength={128} autoComplete="new-password" required/></label>
    <button className="gate-action" disabled={busy}>保存新密码</button>
   </form>
  </details>
  <details><summary>登录设备</summary>
   <form onSubmit={e=>save(e,'logout-others')}><p>保留当前浏览器，退出此账号在其他浏览器或设备上的登录。</p>
    <button className="gate-action" disabled={busy}>退出其他设备</button></form>
  </details>
  {user.role==='owner'&&<>
   <details><summary>工作区成员 · {users.length}</summary>
    {users.map(u=><div key={u.id} className="gate-member"><span>{u.name} · {u.email}</span>{u.role==='owner'?'负责人':'成员'}</div>)}
    <p>成员可以在登录页自行注册，也可以由你添加。由你添加的成员首次登录须更换初始密码。每个账号的创意和日志仅本人可见。</p>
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
 useEffect(()=>{
  refresh()
  const end=()=>{show(false);setSession(null);refresh()}
  const changed=(e:StorageEvent)=>{if(e.key==='idea-lab-session-update')end()}
  const check=()=>{if(!document.hidden)void checkSession()}
  const restored=(e:PageTransitionEvent)=>{if(e.persisted)end()}
  window.addEventListener('session-expired',end)
  window.addEventListener('storage',changed)
  window.addEventListener('pageshow',restored)
  document.addEventListener('visibilitychange',check)
  const timer=window.setInterval(check,30000)
  return ()=>{
   window.clearInterval(timer)
   window.removeEventListener('session-expired',end)
   window.removeEventListener('storage',changed)
   window.removeEventListener('pageshow',restored)
   document.removeEventListener('visibilitychange',check)
  }
 },[refresh])
 async function logout(){
  try{await api('/api/logout',{});window.location.replace('/')}catch(e){window.alert(message(e))}
 }
 if(!session)return <div className="gate gate-loading"><img src="/art/mark.svg" width="48" height="48" alt="IDEA LAB"/>{error?<><p>{error}</p><button className="gate-action" onClick={refresh}>重试</button></>:<span>正在连接创意实验室…</span>}</div>
 if(!session.user)return <Access session={session} onLogin={u=>setSession({...session,user:u,setup:false})}/>
 if(session.user.mustChange)return <FirstPassword user={session.user} done={u=>setSession({...session,user:u})} logout={logout}/>
 return <><Workspace key={session.user.id} version={session.version} user={session.user} onSettings={()=>show(true)} onLogout={logout} publicUrl={session.publicUrl}/>
 {settings&&<Settings user={session.user} version={session.version} close={()=>show(false)}/>}</>
}

