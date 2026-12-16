export async function api<T>(path:string,body?:unknown):Promise<T>{
 const form=body instanceof FormData
 let response:Response
 try {
   response=await fetch(path,{method:body===undefined?'GET':'POST',cache:'no-store',headers:form?{}:{'Content-Type':'application/json'},body:form?body:JSON.stringify(body)})
 } catch { throw new Error('无法连接本地服务，请检查服务状态。') }
 const content=await response.json().catch(()=>({error:'服务暂时不可用'}))
 if(!response.ok) {
   if(response.status===401&&path!=='/api/login') window.dispatchEvent(new Event('session-expired'))
   throw new Error(content.error||'操作未完成，请稍后重试。')
 }
 return content as T
}

