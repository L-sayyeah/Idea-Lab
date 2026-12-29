export type FileKind='md'|'base'|'canvas'|'image'
export type Plugins={graph:boolean;bases:boolean;canvas:boolean;assistant:boolean;agent:boolean}
export const defaultPlugins:Plugins={graph:true,bases:true,canvas:true,assistant:true,agent:true}
export type FileRef={id:string;path:string;kind:FileKind}
export type Summary=FileRef&{updated:string}
export type Page={items:Summary[];more:boolean;total:number;settings:Plugins;autoFolder:string|null;cardCount:number;needReading:number;notice:string;
 scheduled?:string;nextAt?:string;organizing:boolean}
export type Reference=FileRef&{ref:string;preview?:string}
export type Relations={incoming:FileRef[];outgoing:Reference[];more:boolean}
export type Note=Summary&Relations&{body:string;front:string;tags:string[];version:number;size:number;views?:string[];canOrganize?:boolean;wiki?:import('./wikiTypes').NoteWiki;
 suggestions?:import('./atlasTypes').AutoRef[];parts?:number;progress?:import('./atlasTypes').Checkpoint}
export type Graph={center:FileRef;items:(FileRef&{incoming:boolean;outgoing:boolean;semantic?:string;automatic?:string})[];more:boolean}
export type TableRow=FileRef&{cells:string[]}
export type TableView={name:string;columns:string[];items:TableRow[];more:boolean;unsupported?:boolean}
export type Snippet=Pick<FileRef,'id'|'path'>&{excerpt:string;version:number}
export type ImportSummary={files:string[];skipped:string[];conflicts:string[];written:number}
export const titleOf=(path:string)=>path.split('/').pop()!.replace(/\.(md|base|canvas)$/i,'')
export const mediaURL=(id:string)=>'/api/knowledge/media/'+id
export const wikiName=(path:string)=>path.replace(/\.md$/i,'')
export const wikiPattern=/(!?)\[\[([^\[\]\n\r|]{1,480})(?:\|([^\]\n\r]{0,300}))?\]\]/g
export function refKey(target:string,wiki:boolean){
 let name=target.split('#',1)[0].trim()
 if(!wiki){
  if(/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(name))return ''
  try{name=decodeURIComponent(name)}catch{return ''}
 }
 return name?(wiki?'w:':'m:')+name.normalize('NFC'):''
}
