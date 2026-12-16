import {mkdirSync,existsSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
for (const folder of ['uploads','site','releases']) mkdirSync('data/'+folder,{recursive:true})
if(!existsSync('.env')){
 const key=()=>randomBytes(32).toString('hex')
 writeFileSync('.env',['POSTGRES_PASSWORD='+key(),'PAYLOAD_SECRET='+key(),'APP_PORT=4310','SITE_PORT=4321','QWEN_API_KEY=','AI_DAILY_LIMIT=10',''].join('\n'),{flag:'wx',mode:0o600})
 console.log('Created local .env. Keep this file private.')
}

