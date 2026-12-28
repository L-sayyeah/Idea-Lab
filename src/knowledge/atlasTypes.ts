import type {FileRef} from './types'
export type Unit={
 title:string;point:string;evidence:string;line:number;section:string;part:number
}
export type Digest={format:2;parts:number;characters:number;units:Unit[];sections?:{part:number;summary:string;count:number}[]}
export type Outline={words:string[];titles:string[];picks:Unit[];parts:number;characters:number}
export type SourceRef=FileRef&{kind:'md'}
export type AtlasCard=Unit&{file:SourceRef;key:string;origin:'ai'|'local'|'legacy';category:string;tags:string[];parts:number}
export type CardPage={items:AtlasCard[];total:number;more:boolean;ai:number;local:number;legacy:number}
export type AutoRef=SourceRef&{label:string;words:string[];reason:string}
export type EdgeKind='manual'|'ai'|'local'|'topic'|'card'
export type AtlasEdge={a:string;b:string;kind:EdgeKind;label:string;reason:string}
export type AtlasNode={id:string;name:string;path:string;type:'note'|'topic'|'card';summary:string;tags:string[];read:boolean;cards:number;card?:AtlasCard}
export type Atlas={nodes:AtlasNode[];edges:AtlasEdge[];total:number;shown:number;more:boolean}
export type Checkpoint={done:number;total:number}
export type ReaderProgress=SourceRef&Checkpoint
export type RunResult={notes:number;edges:number;progress?:ReaderProgress&{version:number};units?:number}
