import assert from 'node:assert/strict'
import {lookup} from 'node:dns/promises'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

type Source={id:string;title:string;text:string;partial:boolean;themes:string[];part:number;total:number;anchors?:string[]}
type Input={sources:Source[];neighbors:Source[];focus:string;prior?:{overview:string;sections:{part:number;summary:string}[]}}
export async function wikiModel(){
 assert.equal(process.env.KNOWLEDGE_TEST,'isolated')
 assert.equal(new URL(process.env.DATABASE_URL!).pathname,'/kb_qa')
 assert.deepEqual([...new Set((await lookup('host.docker.internal',{all:true})).map(x=>x.address))],['127.0.0.1'])
 const requests:{input:Input;system:string}[]=[]
 const mode={bad:false,wait:0,shallow:false}
 const server=createServer(async(req,res)=>{
  let body=''
  req.setEncoding('utf8')
  for await(const part of req)body+=part
  const payload=JSON.parse(body)
  const input=JSON.parse(payload.messages.find((f:any)=>f.role==='user').content) as Input
  const system=payload.messages.find((f:any)=>f.role==='system').content
  requests.push({input,system})
  if(mode.wait)await delay(mode.wait)
  const cards=input.sources.map(f=>{
   if(f.total>1||f.text.length>1200){
    const final=f.text.includes('末尾校准结论为蓝鲸协议')
    const rows=f.text.trim().split('\n')
    const start=(rows.find(line=>line.startsWith('采样试验'))||rows[0]).slice(0,80).trim(),end=rows.at(-1)!.slice(-80).trim()
    const firstTrial=start.match(/采样试验 (\d+)/)?.[1]||String(f.part)
    const lastTrial=rows.filter(line=>line.startsWith('采样试验')).at(-1)?.match(/采样试验 (\d+)/)?.[1]||firstTrial
    const middle=f.text.indexOf('\n',Math.floor(f.text.length*.48))+1||Math.floor(f.text.length*.48)
    const mid=f.text.slice(middle,middle+47).split('\n')[0].trim()
    const sample=mid.match(/采样试验 (\d+)/)?.[1]||''
    const proof=mode.bad?'不存在的证据':start
    return {id:f.id,category:'实验复盘',summary:'第 '+firstTrial+' 至 '+lastTrial+' 次采样试验追踪电池电量和耗电速度。'+(final?end:'调整频率后依次复核温度和时长。'),
     overview:f.part===f.total?'系列试验记录了电池电量和耗电速度的变化。调整采样频率后，先核对温度，再复核时长。'+end:'目前已经核对了 '+f.part+' 段。',
     tags:['采样频率','电池续航'],evidence:proof,
     topics:[{name:'实验条件',title:'第 '+firstTrial+' 次采样的观测指标',point:'第 '+firstTrial+' 次试验同时记录电池电量和耗电速度，便于对照采样频率变化前后的表现。',evidence:proof},
      ...mode.shallow||f.anchors?.length!==3?[]:[{name:'采样间隔',title:'第 '+sample+' 次采样的检查次序',
       point:'第 '+sample+' 次试验改变采样频率后，先检查温度，再复核耗电时长。',evidence:mid}],
      {name:'续航评估',title:final?'复测后的续航结论':'第 '+lastTrial+' 次耗电复核',
       point:final?'在蓝鲸协议的复测条件下，实测续航为 37 天。':'第 '+lastTrial+' 次采样仍需核对温度和时长，单个采样点无法推导最终续航。',evidence:mode.bad?'不存在的依据':end}]}
   }
   const interview=/访谈|客户|需求|行动项/.test(f.text)
   const method=/向量距离/.test(f.text)
   const point=interview?'将口头承诺落实到可追踪的行动项。':method?'通过向量距离检索语义相近的片段，为回答提供上下文。':'在生成答案前检索原始材料，让读者能核实结论。'
   return {id:f.id,category:interview?'产品研究':'技术实践',summary:point,tags:interview?['访谈','验收']:['语义索引','知识工程'],
    topics:[{name:interview?'行动项追踪':'检索增强生成',point}],evidence:mode.bad?'不存在的证据':snippet(f)}
  })
  const [first,other]=[...input.sources,...input.neighbors]
  const links=other&&first.total<=1?[
   {from:first.id,to:other.id,label:'应用',reason:'问答时可以用向量距离找到相关段落，再展示出处供读者核实。',fromQuote:snippet(first),toQuote:snippet(other)},
   {from:first.id,to:'INVALID',label:'补充',reason:'无效资料',fromQuote:first.text.slice(0,14),toQuote:other.text.slice(0,14)},
   {from:first.id,to:first.id,label:'补充',reason:'自引用',fromQuote:first.text.slice(0,14),toQuote:first.text.slice(0,14)}
  ]:[]
  const chunk=(delta:object,done=false)=>'data: '+JSON.stringify({id:'test',object:'chat.completion.chunk',
   created:Math.floor(Date.now()/1000),model:payload.model,choices:[{index:0,delta,finish_reason:done?'stop':null}]})+'\n\n'
  res.writeHead(200,{'Content-Type':'text/event-stream'})
  res.end(chunk({role:'assistant',content:JSON.stringify({cards,links})})+chunk({},true)+'data: [DONE]\n\n')
 })
 server.listen(11434,'127.0.0.1')
 await once(server,'listening')
 return {requests,mode,server}
}
function snippet(f:Source){
 return /^[^。]{3,80}。/.exec(f.text)?.[0]||f.text.slice(0,14)
}
