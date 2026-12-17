let binding=''
const expiry=()=>window.dispatchEvent(new Event('session-expired'))

// Each tab keeps its own session binding in memory only. A cookie change in a
// different tab must never send a pending editor to another user's workspace.
export async function checkSession(){
 const before=binding
 try{
  const r=await fetch('/api/session',{cache:'no-store'})
  if(r.ok&&binding===before&&(r.headers.get('X-Idea-Session')||'')!==before)expiry()
 }catch{ /* Normal requests report connection errors. */ }
}

export async function api<T>(path:string,body?:unknown):Promise<T>{
 const form=body instanceof FormData
 const before=binding
 const headers=new Headers()
 if(before)headers.set('X-Idea-Session',before)
 if(!form)headers.set('Content-Type','application/json')
 let response:Response
 try {
   response=await fetch(path,{method:body===undefined?'GET':'POST',cache:'no-store',headers,body:form?body:JSON.stringify(body)})
 } catch { throw new Error('无法连接本地服务，请检查服务状态。') }
 const content=await response.json().catch(()=>({error:'服务暂时不可用'}))
 if(before!==binding)throw new Error('登录状态已更新。')
 if(!response.ok) {
   if(response.status===401&&path!=='/api/login')expiry()
   throw new Error(content.error||'操作未完成，请稍后重试。')
 }
 if(path==='/api/session'||['/api/setup','/api/register','/api/login','/api/password','/api/logout'].includes(path)){
   binding=response.headers.get('X-Idea-Session')||''
   if(path!=='/api/session'){
    try{localStorage.setItem('idea-lab-session-update',crypto.getRandomValues(new Uint32Array(4)).join('-'))}catch{}
   }
 }
 return content as T
}
