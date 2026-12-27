import type {Idea} from './types'
export type Profile = Pick<Idea,'title'|'description'|'stage'|'art'|'tags'|'notebook'>
export interface Revision {author?:string;id:number;content:Profile;at:string;repo:string|null;sha:string|null;from:number|null}
export interface Repository {id:number;name:string;private:boolean;branch:string;description:string}
export interface Change {
 releaseRefs?:string[];badges?:string[];author?:string;authorId?:number;committer?:{id:number;login:string}
 breaking?:boolean;sha:string;title:string;at:string
}
export interface JournalCommits {
 repo:string;branch:string;at:string;stale:boolean;contributors:string[]
 commits:{sha:string;at:string;title:string;credit:string}[]
}
export interface JournalMember {name:string;owner:boolean;self:boolean;login?:string|null}
export interface Iteration {branch:string;major:number;sha:string;head?:Change}
export interface Branch extends Iteration {review?:{title:string;number:number;state:'open'|'merged'|'closed'}}
export interface Readme {sha:string;path:string;cut:boolean;body?:string;images?:Record<string,string>}
export interface CodeTag {tag:string;sha:string}
export interface Published {tag:string;name:string;preview:boolean;at:string|null}
export interface Page<T> {items:T[];more:boolean}
export interface CodeInfo {tags:Page<CodeTag>;releases:Page<Published>;iterations:Page<Iteration>}
export interface CodeMark {major:number;title:string;sha:string;at:string}
export interface Feed extends Repository {
 branches?:Page<Branch>;readme?:Readme|null
 commits:Change[];release:string|null;milestone:{title:string;done:number;total:number;number:number}|null;
 pull:{title:string;number:number;merged:boolean}|null; missing:string[]; code?:CodeInfo;intervalMinutes?:number
}
export interface Connection {login:string;kind:'app'|'token'|'public'|'none';install:string;manage:string}
export interface Project {agentDaily?:'personal'|'team'|'legacy';automation?:import('./automation').Manager;drafts?:number;idea:number;feed:Feed;at:string;error:string|null;marks:CodeMark[];nextAt?:string;syncing?:boolean;paused?:boolean;agent?:PracticeAgent}
export type PracticeMode='review'|'auto'|'off'
export interface Evidence {kind:'提交'|'合并'|'发行'|'大版本'|'分支'; title:string; url:string; at?:string}
export interface PracticeDraft {
 id:string; method:string; result:string; next:string; sources:Evidence[]; at:string
 model?:string; pending?:boolean; notice?:string
}
export interface PracticeAgent {
 version:string; mode:PracticeMode; draft?:PracticeDraft; lastSaved?:number
 modelRevision?:string; warning?:string
}

