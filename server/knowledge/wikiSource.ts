import {mask} from '../agentContext.ts'
import {frontOf} from './format.ts'

// Remove secrets before chunking: otherwise the second half of a long
// credential or code fence might be interpreted as a separate paragraph.
export const hidden=/\[(?:代码块已省略|凭据已省略|地址|已隐去|长标识|附件)\]/
export const segmentLimit=5400
export function sourceText(body:string){
 const raw=body.slice(frontOf(body).length)
 return mask(raw.replace(/!\[\[[^\]\r\n]*(?:\]\]|(?=\r?$))|!\[[^\]\r\n]*\]\([^)\n]*(?:\)|(?=\r?$))/gm,'[附件]')
  .replace(/[\w.+-]{500,}/g,'[长标识]')).replace(/\s{256,}/g,'\n\n').trim()
}
export const normalized=(s:string)=>s.normalize('NFC').replace(/\s+/g,' ').trim()
// Redactions and whitespace have no evidentiary value. The same partitions
// guide the reader and verify that quotes come from distinct parts of a span.
export function coverage(text:string){
 const body=normalized(text.split(hidden).join(' '))
 const bands=body.length>3000?3:body.length>1200?2:1
 const anchors=Array.from({length:bands},(_,i)=>body.slice(Math.floor(body.length*i/bands)).slice(0,24))
 return {body,bands,anchors}
}
export function hasWords(text:string){
 return text.split(hidden).some(part=>{
  const words=normalized(part)
  return words.length>=4&&/[\p{L}\p{N}]/u.test(words)
 })
}
export function usable(body:string){return hasWords(sourceText(body))}

// Sequential spans with no gaps. Prefer a heading or a paragraph, then a
// sentence, then a hard boundary. Keep the final few lines with the last span.
export function splitText(text:string){
 if(!hasWords(text))return []
 const spans:string[]=[]
 let start=0
 while(text.length-start>segmentLimit){
  let end=start+segmentLimit
  if(text.length-end<480)end=text.length-480
  const window=text.slice(start,end)
  for(const pattern of [/\n(?=#{1,6}\s)/g,/\n\s*\n/g,/\n/g,/[。！？!?；]|\.\s/g,/[\s,，]/g]){
   let cut=0
   for(const m of window.matchAll(pattern))cut=m.index!+m[0].length
   if(cut>=segmentLimit*.62){end=start+cut;break}
  }
  if(/[\udc00-\udfff]/.test(text[end]))end--
  const section=text.slice(start,end)
  if(hasWords(section))spans.push(section)
  else if(section.split(hidden).join('').trim()&&spans.length)spans[spans.length-1]+=section.trim()
  start=end
 }
 const tail=text.slice(start)
 if(hasWords(tail))spans.push(tail)
 else if(spans.length&&tail.split(hidden).join('').trim())spans[spans.length-1]+=tail.trim()
 return spans.length?spans:[text]
}
export function lineOf(raw:string,quote:string,preceding=''){
 const body=raw.normalize('NFC'),needle=normalized(quote)
 if(!needle)return 1
 // The model sees collapsed spaces, while the editor uses the original line
 // breaks. Match the entire literal quote, including punctuation and spaces.
 const literal=needle.split(' ').map(s=>s.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&')).join('\\s+')
 const re=new RegExp(literal,'gu')
 re.lastIndex=frontOf(body).length
 let skip=preceding?normalized(preceding).split(needle).length-1:0
 let first=-1
 for(const m of body.matchAll(re)){
  if(first<0)first=m.index
  if(skip--<=0)return body.slice(0,m.index).split('\n').length
 }
 return first>=0?body.slice(0,first).split('\n').length:1
}
