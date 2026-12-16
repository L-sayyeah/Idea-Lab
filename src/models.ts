export const providers={
 qwen:{title:'通义千问',base:'https://dashscope.aliyuncs.com/compatible-mode/v1',model:'qwen-flash'},
 deepseek:{title:'DeepSeek',base:'https://api.deepseek.com',model:'deepseek-flash'},
 openai:{title:'OpenAI',base:'https://api.openai.com/v1',model:'gpt-4.1-mini'},
 ollama:{title:'Ollama',base:'http://host.docker.internal:11434/v1',model:''},
 studio:{title:'LM Studio',base:'http://host.docker.internal:1234/v1',model:''},
 custom:{title:'自定义接口',base:'',model:''}
}
export type Provider=keyof typeof providers
export const localProvider=(id:Provider)=>id==='ollama'||id==='studio'
export interface ProfileInfo{provider:Provider;model:string;base:string;hasKey:boolean}
export interface Preferences{items:ProfileInfo[];active:Provider|null;revision:string;limit:number;used:number;legacy:boolean}
export interface ModelInput{provider:Provider;model:string;base:string;key?:string;revision:string}
