import {strict as assert} from 'node:assert'
import {validateBody,readJson} from '../server/inputs.ts'

const body={title:"O'Brien 的实验",tags:['界面'],description:'**输入保留为普通文本**'}
validateBody('/api/ideas',body)
validateBody('/api/spirit/plan',{revision:'model',text:'打开第二个',context:{page:'library'},consent:true})
validateBody('/api/register',{name:'新成员',email:'member@example.invalid',password:'example-only-1234',code:'012345'})
assert.deepEqual(readJson(Buffer.from(JSON.stringify(body))),body)
for(const [route,input] of [
 ['/api/ideas',{...body,accountId:3}],
 ['/api/spirit/plan',{context:null}],['/api/spirit/plan',{context:[]}],
 ['/api/spirit/plan',{accountId:3}],['/api/spirit/plan',{consent:'true'}],
 ['/api/users',{name:'成员',role:'owner'}],
 ['/api/register',{role:'owner'}],
 ['/api/register/code',{email:'name@example.org',sender:'fake'}],
 ['/api/password/reset',{email:'name@example.org',code:123456}],
 ['/api/password/code',{email:'name@example.org',account:3}],
 ['/api/register',{accountId:1}],
 ['/api/register',{mustChange:false}],
 ['/api/register',{samples:true}],
 ['/api/register',{email:['无效']}],
 ['/api/ideas/8',{snapshot:{}}],
 ['/api/ideas/8',{tags:[{name:'类型错误'}]}],
 ['/api/journal',{author:2}],
 ['/api/journal',{body:{text:'类型错误'}}],
 ['/api/ideas/8/agent',{edit:{source:'自定义来源'}}],
 ['/api/models/save',{provider:['类型错误']}],
 ['/api/github/link',{id:'8'}],
 ['/api/journal/8/delete',{confirmId:3.5}],
 ['/api/ideas/8',{title:'\0'}],
 ['/api/ideas',[]],
 ['/api/unknown',{}]
] as const)assert.throws(()=>validateBody(route,input),route)
const practice=new FormData()
practice.append('method','记录实验')
validateBody('/api/ideas/1/experiments',practice)
practice.append('method','重复字段')
assert.throws(()=>validateBody('/api/ideas/1/experiments',practice))
console.log('通过 · 请求字段、类型、嵌套结构、表单与账号归属限制')
