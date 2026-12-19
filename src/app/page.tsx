'use client'
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowRight,ArrowUpRight,LockKeyhole,X,LoaderCircle,Eye,EyeOff} from 'lucide-react'
import {EmailCode} from '../EmailCode'
import Workspace from '../Workspace'
import type {User} from '../types'
import {api,checkSession} from '../client'

type Session={version:string,user:User|null,setup:boolean,registration:'open'|'closed'|'invite',publicUrl:string}
function message(e:unknown){return e instanceof Error?e.message:'请求未完成。'}
function AccountFields({setup=false,initialEmail='',remember,verify=false,reset=false}:{verify?:boolean;reset?:boolean;setup?:boolean;initialEmail?:string;remember?:(email:string)=>void}){
 const [show,toggle]=useState(false)
 const [address,setAddress]=useState(initialEmail)
 return <>
 {setup&&<label>称呼<input name="name" autoComplete="nickname" placeholder="你的名字或昵称" required maxLength={40}/></label>}
 <label>邮箱<input name="email" type="email" defaultValue={initialEmail} onChange={e=>{remember?.(e.target.value);setAddress(e.target.value)}} autoComplete="username" placeholder="name@example.com" maxLength={180} required/></label>
 {verify&&<EmailCode key={address} reset={reset}/>}
 <label>{reset?'新密码':'密码'}<span className="gate-secret">
 <input name="password" type={show?'text':'password'} autoComplete={setup||reset?'new-password':'current-password'} minLength={10} maxLength={128} placeholder={setup||reset?'至少 10 位字符':'输入登录密码'} required/>
 <button type="button" aria-label={show?'隐藏密码':'显示密码'} onClick={()=>toggle(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button>
 </span></label>
 </>
}
function Access({session,onLogin}:{session:Session,onLogin:(u:User)=>void}){
 const [error,setError]=useState(''),[busy,setBusy]=useState(false)
 const setup=session.setup
 const closed=session.registration==='closed',invite=session.registration==='invite'
 const [register,setRegister]=useState(()=>!setup&&!closed&&location.hash==='#register')
 const [reset,setReset]=useState(()=>!setup&&location.hash==='#forgot')
 const [notice,say]=useState('')
 const email=useRef('')
 useEffect(()=>{
  function route(){
   setReset(!setup&&location.hash==='#forgot')
   setRegister(!setup&&!closed&&location.hash==='#register')
   if(/^#join\/[a-f0-9-]{29}$/i.test(location.hash))sessionStorage.setItem('team-invite',location.hash.slice(6))
   setError('')
  }
  route()
  window.addEventListener('hashchange',route)
  return ()=>window.removeEventListener('hashchange',route)
 },[setup,closed])
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault()
  if(busy)return
  const f=new FormData(e.currentTarget)
  if((register||reset)&&f.get('password')!==f.get('confirm')){setError('两次输入的密码不一致。');return}
  setBusy(true);setError('')
  try{
   if(reset){
    await api('/api/password/reset',{email:f.get('email'),code:f.get('code'),password:f.get('password')})
    say('密码已重置。请使用新密码重新登录。')
    location.hash='login'
    return
   }
   const account=await api<User>(setup?'/api/setup':register?'/api/register':'/api/login',{
    email:f.get('email'),password:f.get('password'),
    ...(setup||register?{name:f.get('name')}:{}),
    ...(register?{code:f.get('code'),...(invite?{invite:f.get('invite')}:{})}:{}),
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
   <section className={'gate-form'+(register||reset?' gate-register':'')}>
    <span className="gate-label"><LockKeyhole size={14}/> 本地私有工作区</span>
    <h2>{setup?'创建首个个人账号':register?'注册账号':reset?'找回密码':'欢迎回来'}</h2>
    {register&&<p className="gate-intro">{invite?'请先输入平台注册邀请码，再用自己的邮箱获取验证码。':'用自己的邮箱获取验证码，创建个人空间。'}</p>}
    {closed&&!reset&&!setup&&<p className="gate-intro">自助注册已关闭，已有账号可正常登录。</p>}
    {reset&&<p className="gate-intro">输入注册时使用的邮箱，验证后设置新密码。</p>}
    {!reset&&!register&&notice&&<p role="status" className="gate-intro">{notice}</p>}
    <form key={register?'register':reset?'reset':'login'} onSubmit={submit}>
     {register&&invite&&<label>平台注册邀请码<input name="invite" required maxLength={64} placeholder="与项目共创邀请码不同" autoComplete="off"/></label>}
     <AccountFields setup={setup||register} verify={register||reset} reset={reset} initialEmail={email.current} remember={value=>{email.current=value}}/>
     {(register||reset)&&<label>确认密码<input name="confirm" type="password" autoComplete="new-password" minLength={10} maxLength={128} placeholder="再次输入密码" required/></label>}
     {setup&&<label className="gate-check"><input type="checkbox" name="samples"/>添加 4 条示例创意</label>}
     {error&&<p role="alert">{error}</p>}
     <button className="gate-action" disabled={busy}>{busy?<LoaderCircle size={18}/>:<>{setup?'创建并进入':register?'注册并进入':reset?'重置密码':'登录'}<ArrowRight size={18}/></>}</button>
    </form>
    {!setup&&<p className="gate-switch">{!register&&!reset&&<><a href="#forgot" onClick={e=>{if(busy)e.preventDefault();say('')}}>忘记密码？</a>{!closed&&<span>·</span>}</>}
     {(!closed||reset)&&<a href={register||reset?'#login':'#register'} onClick={e=>{if(busy)e.preventDefault();say('')}}>{register||reset?'返回登录':'注册账号'}</a>}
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
 const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[error,setError]=useState('')
 useEffect(()=>{
  const el=modal.current!
  el.showModal()
  return ()=>el.close()
 },[user])
 async function save(e:FormEvent<HTMLFormElement>,kind:'password'|'examples'|'logout-others'){
  e.preventDefault();const form=e.currentTarget
  setBusy(true);setError('');setNote('')
  try{
   await api<User>('/api/'+kind,Object.fromEntries(new FormData(form)))
   if(kind==='logout-others')setNote('其他设备的登录会话已失效。')
   else if(kind==='password')setNote('密码已修改，其他会话已退出。')
   else {window.location.replace('/');window.location.reload()}
   form.reset()
  }catch(e){setError(message(e))}finally{setBusy(false)}
 }
 return <dialog ref={modal} className="gate gate-dialog" onCancel={close}>
  <header><h2>账号设置</h2><button aria-label="关闭" onClick={close}><X size={20}/></button></header>
  <p>{user.name} · {user.email} · 个人账号</p>
  <p>你是自己创建的创意的负责人。加入其他创意时，权限由该项目分配。</p>
  <p>公共作品集 · {user.publishing?'已开通发布权限':'可保存私人草稿'}</p>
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
  <details><summary>示例创意</summary>
    <form onSubmit={e=>save(e,'examples')}><p>仅在空白创意库中添加 4 条可编辑的示例，不会发布到作品集。</p>
    <button className="gate-action" disabled={busy}>添加示例</button></form>
   </details>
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

