'use client'
import {useState,useEffect,useRef} from 'react'
import {Check,ChevronDown,KeyRound,LoaderCircle,RefreshCw,SlidersHorizontal,X,PlugZap,Trash2,Power} from 'lucide-react'
import {providers,localProvider,type Preferences,type Provider} from './models'
import {api} from './client'

const choices=Object.keys(providers) as Provider[]
const errorText=(e:unknown)=>e instanceof Error?e.message:'暂时无法读取设置。'
export default function Models({close}:{close:()=>void}){
 const modal=useRef<HTMLDialogElement>(null)
 const [prefs,set]=useState<Preferences|null>(null)
 const [id,pick]=useState<Provider>('qwen')
 const [model,choose]=useState(''),[base,endpoint]=useState(''),[key,secret]=useState('')
 const [available,options]=useState<string[]>([])
 const [busy,wait]=useState('load'),[notice,notify]=useState(''),[error,warn]=useState('')
 const stored=prefs?.items.find(p=>p.provider===id)
 const saved=!!stored?.hasKey&&stored.base===base.trim()&&!prefs?.legacy
 const local=localProvider(id),active=prefs?.items.find(p=>p.provider===prefs.active)
 const dirty=!!key||model!==(stored||providers[id]).model||base!==(stored||providers[id]).base
 const canConnect=!!base.trim()&&(local||saved||!!key.trim()||id==='custom')
 const clear=()=>{notify('');warn('')}
 function switchTo(id:Provider,data:Preferences|null=prefs){
  const item=data?.items.find(p=>p.provider===id)||providers[id]
  pick(id);choose(item.model);endpoint(item.base);secret('');options([]);clear()
 }
 function dismiss(){
  if(!busy&&(!dirty||confirm('放弃未保存的模型设置？')))close()
 }
 async function load(){
  wait('load');clear()
  try{const data=await api<Preferences>('/api/models');set(data);switchTo(data.active||data.items[0]?.provider||'qwen',data)}
  catch(e){warn(errorText(e))}finally{wait('')}
 }
 useEffect(()=>{
  const el=modal.current!
  el.showModal();document.documentElement.classList.add('il-open')
  void load()
  return ()=>{el.close();document.documentElement.classList.remove('il-open')}
 },[])
 async function run(action:'list'|'test'|'save'|'delete'|'disable'){
  if(!prefs||busy)return
  if(action==='delete'&&!confirm('删除 '+providers[id].title+' 的本机配置和密钥？'))return
  if(action==='disable'&&dirty&&!confirm('停用当前模型并放弃未保存的更改？'))return
  const payload={provider:id,model:model.trim(),base:base.trim(),key:key.trim(),revision:prefs.revision}
  clear();wait(action)
  try{
   const url='/api/models/'+action
   if(action==='list'){
    const {models}=await api<{models:string[]}>(url,payload)
    options(models);notify('已获取 '+models.length+' 个模型。请选择支持文本对话的模型。')
   }else if(action==='test'){
    await api(url,payload)
    notify('已收到测试回复。'+(dirty||id!==prefs.active?'保存并启用后即可用于整理。':''))
   }else{
    const data=await api<Preferences>(url,{...payload,...(action==='delete'||action==='disable'?{key:''}:{})})
    set(data);switchTo(action==='delete'?data.active||'qwen':id,data)
    notify(action==='save'?'已启用 '+payload.model+'，下次整理时生效。':action==='disable'?'已停用，原配置仍然保留。':'已删除此配置。')
   }
  }catch(e){warn(errorText(e))}
  finally{
   if(action==='test')await api<Preferences>('/api/models').then(next=>{if(next.revision===prefs.revision)set(next)}).catch(()=>{})
   wait('')
  }
 }
 return <dialog ref={modal} className="models" aria-labelledby="model-heading" onCancel={e=>{e.preventDefault();dismiss()}}>
  <header><div><SlidersHorizontal size={19}/><h2 id="model-heading">AI 模型</h2></div>
   <button aria-label="关闭模型设置" disabled={!!busy} onClick={dismiss}><X size={20}/></button></header>
  {!prefs?<div className="model-wait">{error?<><p role="alert">{error}</p><button className="il-link" onClick={load}>重试</button></>:<LoaderCircle className="il-spin"/>}</div>:
   <form onSubmit={e=>{e.preventDefault();void run('save')}} autoComplete="off">
    <fieldset disabled={!!busy}>
     <section className="current-model">
      <span className={active?'on':''}/><div><strong>{active?providers[active.provider].title+' · '+active.model:'尚未启用模型'}</strong>
       <p>{prefs.legacy?'使用工作区的环境变量。保存个人配置需要单独填写密钥。':'仅对当前账号生效'}　今日已用 {prefs.used} / {prefs.limit}</p></div>
      {active&&<button type="button" onClick={()=>run('disable')}><Power size={14}/>停用</button>}
     </section>
     <div className="model-field"><span>服务提供商</span>
      <div className="providers">{choices.map(p=><button key={p} type="button" aria-pressed={p===id}
       onClick={()=>{if(id!==p&&(!dirty||confirm('切换服务会放弃本次未保存的输入。继续？')))switchTo(p)}}>
       {providers[p].title}{prefs.items.some(v=>v.provider===p)&&<Check size={12}/>}</button>)}</div>
     </div>
     <label className="model-field">接口地址 <span className="model-input">
      <input aria-label="接口地址" type="url" value={base} maxLength={400} placeholder="https://api.example.com/v1" required
       readOnly={id!=='custom'} onChange={e=>{endpoint(e.target.value);secret('');options([]);clear()}}/>
     </span></label>
     {local&&<p className="model-help">通过 Docker 连接本机服务。请先启动 {providers[id].title} 并加载模型。</p>}
     <label className="model-field">{local||id==='custom'?'API Key（可选）':'API Key'}<span className="model-input">
      <KeyRound size={15}/><input aria-label="API Key" type="password" autoComplete="new-password" maxLength={1024} value={key}
       placeholder={saved?'已有加密密钥，留空则保留':'仅在本机加密保存'} onChange={e=>{secret(e.target.value);options([]);clear()}}/>
     </span></label>
     <div className="model-field">
      <div className="model-title"><label htmlFor="model-id">模型名称</label>
      <button disabled={!canConnect} type="button" onClick={()=>run('list')}><RefreshCw size={13} className={busy==='list'?'il-spin':''}/>获取模型列表</button></div>
      <div className="model-input">
       <input id="model-id" required maxLength={180} placeholder="填写模型 ID 或从列表选择" value={model} onChange={e=>{choose(e.target.value);clear()}}/>
       {!!available.length&&<div className="model-picker">选择 <ChevronDown size={13}/><select aria-label="可用模型" value="" onChange={e=>{choose(e.target.value);clear()}}>
        <option disabled value="">选择模型</option>{available.map(v=><option key={v} value={v}>{v}</option>)}</select></div>}
      </div>
     </div>
     <p className="model-help">支持 OpenAI 兼容的 Chat Completions 接口。测试只发送固定短句，会占用一次调用，云端服务可能收费。</p>
     {error?<p className="model-error" role="alert">{error}</p>:notice?<p className="model-ok" role="status">{notice}</p>:null}
     <footer>
      {stored&&!prefs.legacy&&<button type="button" className="remove-model" aria-label="删除此配置" title="删除此配置" onClick={()=>run('delete')}><Trash2 size={16}/></button>}
      <button className="il-btn test-model" type="button" disabled={!model.trim()||!canConnect} onClick={()=>run('test')}>
       {busy==='test'?<LoaderCircle className="il-spin" size={16}/>:<PlugZap size={16}/>}测试连接</button>
      <button className="il-btn il-primary" disabled={!model.trim()||!canConnect}>{busy==='save'?'保存中…':'保存并启用'}</button>
     </footer>
    </fieldset>
   </form>}
 </dialog>
}
