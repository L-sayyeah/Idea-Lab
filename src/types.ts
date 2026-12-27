export interface User {id:number;email:string;name:string;publishing?:boolean;mustChange?:boolean;style?:import('./appearance').PageStyle}
export interface Asset {id:number;filename:string;mimeType:string;filesize:number}
export interface Experiment {author?:string;team?:boolean;id:number;method:string;result:string;next:string;attachments:Asset[];link:string;createdAt:string;origin?:{sources:import('./integration').Evidence[];automatic:boolean}}
export interface Showcase {title:string;intro:string;body:string;cover:number|null;demo:string;source:string;slug:string;live:boolean;publishedAt:string|null}
export interface Idea {agentHint?:string;tasks?:{total:number;done:number;mine:number};access?: "owner"|"editor"|"viewer";members?:number;id:number;title:string;description:string;notebook:string;tags:string[];stage:'pending'|'active'|'verified';archived:boolean;art:number;experiments:Experiment[];showcase:Showcase|null;createdAt:string;updatedAt:string}

