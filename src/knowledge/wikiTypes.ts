import type {FileRef} from './types'
import type {Preferences} from '../models'
import type {Digest,ReaderProgress} from './atlasTypes'

export const relations=['补充','应用','依赖','对比','可能重复','存在分歧'] as const
export type RelationKind=typeof relations[number]
export type Topic={key:string;name:string;point:string;evidence?:string}
export type WikiCard={category:string;summary:string;tags:string[];topics:Topic[];evidence:string;at:string;digest?:Digest|null}
export type Insight=FileRef&{kind:'md';label:RelationKind;reason:string;quote:string;sourceQuote:string;incoming:boolean;edge:string}
export type NoteWiki={card?:WikiCard;links:Insight[]}
export type Trigger='manual'|'save'|'daily'
export type WikiConfig={
 stamp:string;auto:boolean;folder:string;focus:string;cap:number;revision:string
 trigger:Trigger;time:string;newOnly:boolean;nextAt?:string
}
export type WikiJob={id:string;origin:'command'|'daily';until:string;folder:string;newOnly:boolean}
export type WikiIntent={action:'run'|'status'|'pause'|'daily'|'save';folder?:string;time?:string;newOnly?:boolean}
export type WikiReply={message:string;setup?:WikiIntent;state:WikiStatus}
export type WikiRun={id:string;at:string;model:string;automatic:boolean;origin?:Trigger|'command'|null;notes:number;edges:number;skills:string[];undone:boolean;remaining:number}
export type WikiStatus={
 config:WikiConfig;preferences:Preferences;busy:boolean;notice:string;used:number
 granted:boolean;job?:WikiJob;queued:boolean;waitingUntil?:string
 total:number;compiled:number;pending:number;unread:number;edges:number;topics:number;stored:number
 progress:ReaderProgress[];legacy:number
 runs:WikiRun[];skills:string[];upcoming:(FileRef&{parts:number})[]
}
export type TopicSource=FileRef&{category:string;point:string;evidence:string}
export type Topics={items:{name:string;key:string;n:number}[];more:boolean}
export type TopicPage={items:TopicSource[];more:boolean}
export type WikiHealth={missing:(FileRef&{issue:string})[];orphans:FileRef[];review:(FileRef&{other:string;label:string;reason:string})[];more:boolean}
