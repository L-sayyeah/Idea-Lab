// Redact before LEFT so the excerpt cannot end halfway through an image ID.
// The second alternative also covers HTML, reference definitions and bare URLs.
export function journalExcerpt(limit:number){
 return String.raw`left(regexp_replace(j.body,
  '!\[([^\]/\r\n]*)\]\(/api/journal-images/[0-9a-f]{32}\)|/api/journal-images/[0-9a-f]{32}',
  '[图片]\1','g'),${limit})`
}
