import http from 'node:http'
import {readFile} from 'node:fs/promises'
const extensions:Record<string,string>={html:'text/html; charset=utf-8',svg:'image/svg+xml',webp:'image/webp',css:'text/css',js:'text/javascript'}
http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
 try{
  let path=new URL(req.url||'/','http://localhost').pathname
  if(!['GET','HEAD'].includes(req.method||'')||!/^\/(?:[a-zA-Z0-9_-]+\/)*(?:[a-zA-Z0-9_-]+(?:\.[a-z]+)?)?$/.test(path))throw 0
  if(!path.includes('.')&&!path.endsWith('/'))path+='/'
  if(path.endsWith('/'))path+='index.html'
  const mime=extensions[path.split('.').pop()||'']
  if(!mime)throw 0
  const id=(await readFile('data/site/current','utf8')).trim()
  if(!/^[a-f0-9-]{36}$/.test(id))throw 0
  const file=await readFile('data/site/'+id+path)
  res.writeHead(200,{'Content-Type':mime})
  res.end(file)
 }catch{
  res.writeHead(404,{'Content-Type':'text/html; charset=utf-8'})
  res.end('<html lang="zh"><meta name="viewport" content="width=device-width"><title>作品未找到</title><body style="background:#080f1a;color:#dcebf5;text-align:center;padding:20vh 1em;font:16px system-ui"><h1>作品未找到</h1><a style="color:#68e5e2" href="/">返回作品集</a></body></html>')
 }
}).listen(4321,'0.0.0.0')

