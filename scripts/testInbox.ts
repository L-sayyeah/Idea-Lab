import {readFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'

export async function testCode(address:string,kind:'register'|'reset',count=1){
 if(process.env.MAIL_TEST!=='isolated'||!address.endsWith('@example.org'))throw Error('仅适用于独立测试邮箱。')
 for(let i=0;i<90;i++){
  const all=await readFile('/qa-inbox/messages.jsonl','utf8').catch(()=>'')
  const mail=all.trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)).filter(m=>m.address===address&&m.kind===kind)
  if(mail.length>=count)return mail[count-1].code as string
  await delay(120)
 }
 throw Error('隔离邮箱未在预期时间内收到测试邮件。')
}
