import type {Change,CodeTag} from './integration.ts'

export const proofs={summary:'完成说明',evidence:'说明 + 证明材料',file:'说明 + 上传文件'}
export const methods={manual:'负责人审核',assist:'Agent 预审 · 负责人确认',receipt:'自动收件 · 仅核对文件到齐'}
export const gitRules={optional:'可选，不要求绑定',commit:'需要仓库提交或版本标签',pr:'需要指定仓库 PR',merged:'需要合入默认分支的 PR'}
export const outcomes=['不适用','达到预期','部分达到预期','未达到预期','发现新问题','暂无明确结论']
export const decisions={draft:'个人草稿',pending:'待审核',approved:'验收通过',supplement:'要求补充',returned:'退回修改',withdrawn:'已撤回'}
export type Policy={proof:keyof typeof proofs;method:keyof typeof methods;git:keyof typeof gitRules;criteria:string[]}
export type DeliveryFile={id:number;name:string;size:number;mime:string}
export type GitOptions={id:string;name:string;branch:string;commits:Change[];tags:CodeTag[];more:boolean}
export type GitProof={key:string;sha:string;title:string;tag?:string;author?:string;at?:string;badges:string[]}
// The browser only submits a selection key. Rebuild the evidence from the
// authorized repository feed on the server, never from client-supplied labels.
export function gitChoices(source:GitOptions,page:number,byTag:boolean):GitProof[]{
 const proof=(sha:string,c?:Change,tag?:string)=>({
  key:[source.id,page,sha,tag||''].join(':'),sha,tag,title:c?.title||tag||sha.slice(0,8),
  author:c?.author,at:c?.at,badges:tag?[tag]:c?.badges||[]
 })
 return byTag?source.tags.map(t=>proof(t.sha,source.commits.find(c=>c.sha===t.sha),t.tag)):
  source.commits.map(c=>proof(c.sha,c))
}
export type DeliveryBody={summary:string;outcome:string;checks:number[];url:string;github:string;practice?:number;journal?:number;
 gitProof?:GitProof;
 verified?:{sha:string;merged?:boolean;target?:string;matched:boolean;at:string}}
export type Report={model:string;summary:string;suggestion:string;findings:string[];at:string}
export type Delivery={id:number;round:number;status:keyof typeof decisions;author:string;at:string;opinion:string;reviewer?:string;reviewed?:string;
 body:DeliveryBody;files:DeliveryFile[];policy:Policy&{legacy?:boolean;title:string;detail:string};report?:Report;revision:number;
 record?:string;note?:string}
