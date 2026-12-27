import {isIPv4} from 'node:net'

// LAN traffic has separate listeners inside Docker. A Host header alone
// never grants the privileges of a loopback connection.
export function lanConfig(ip?:string,workspace='4310',site='4321'){
 if(!ip)return undefined
 if(!isIPv4(ip)||!(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)))
  throw Error('IDEALAB_LAN_IP 必须是主机的私有 IPv4 地址。')
 for(const port of [workspace,site]){
  if(!/^[1-9]\d{0,4}$/.test(port)||Number(port)>65535)throw Error('局域网服务端口无效。')
 }
 if(workspace===site)throw Error('局域网端口不能重复。')
 return {workspace:ip+':'+workspace,gallery:'http://'+ip+':'+site}
}
export const lan=lanConfig(process.env.IDEALAB_LAN_IP,process.env.WORKSPACE_PORT,process.env.SITE_PORT)
