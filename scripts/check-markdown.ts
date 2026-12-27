import {strict as assert} from 'node:assert'
import {docLink,fileURL,imageSources,markdownTree,repoImage,safeURL} from '../src/markdownTree.ts'
import {journalImagePath,journalImageTokens,journalImageRefs,journalImageToken} from '../src/journalImages.ts'

const repo={name:'sample/ideas',path:'docs/zh/README.md',branch:'main',head:'a'.repeat(40)}
const images=imageSources(markdownTree([
 '![图](../shots/pic.jpg?raw=1)',
 '![引用][id]',
 '',
 '[id]: ./photo.png',
 '',
 '<p align="center"><a href="/"><img width="360" src="/cover.svg"></a></p>',
 '',
 '<script>const url = "<img src=bad.jpg>"</script>',
 '',
 '```md','![示例](no.png)','```'
].join('\n')))
assert.deepEqual([...images],['../shots/pic.jpg?raw=1','./photo.png','/cover.svg'])
assert.deepEqual([...images].map(x=>repoImage(x,repo)?.path),['docs/shots/pic.jpg','docs/zh/photo.png','cover.svg'])
for(const src of ['../shots/图%201.png#v1','/docs/shots/图%201.png',
 'https://github.com/sample/ideas/blob/main/docs/shots/图%201.png?raw=1',
 'https://raw.githubusercontent.com/sample/ideas/refs/heads/main/docs/shots/图%201.png']){
 assert.deepEqual(repoImage(src,repo),{path:'docs/shots/图 1.png',ref:repo.head})
}
assert.deepEqual(repoImage('https://github.com/sample/ideas/raw/'+'e'.repeat(40)+'/logo.webp',repo),{path:'logo.webp',ref:'e'.repeat(40)})
assert.equal(repoImage('https://raw.githubusercontent.com/sample/ideas/feat/web/demo.jpg',{...repo,branch:'feat/web'})?.path,'demo.jpg')
for(const src of ['../../../escape.png','/%2e%2e/escape.png','/%2Ffoo.svg','../private.md','data:image/svg+xml,a.svg',
 'javascript:alert(1)','https://github.com/sample/other/blob/main/img.gif','//example.com/banner.png',
 'https://example.com/example.png','https://github.com@elsewhere.invalid/sample/ideas/blob/main/cover.png']){
 assert.equal(repoImage(src,repo),undefined,src)
}
assert.equal(fileURL(repo),'https://github.com/sample/ideas/blob/main/docs/zh/README.md')
assert.equal(docLink('../guide.md#install',repo),'https://github.com/sample/ideas/blob/main/docs/guide.md#install')
assert.equal(docLink('/docs/',repo),'https://github.com/sample/ideas/tree/main/docs')
assert.equal(docLink('javascript:alert(1)',repo),undefined)
assert.equal(safeURL('https://a:b@private.invalid'),undefined)
console.log('通过 · Markdown 与 HTML 图片、引用式图片、仓库路径和链接边界')

const key='abcd0123'.repeat(4),local=journalImagePath(key)
const inline='![构图]('+local+')',reference='![缩略图][图一]'
const log=['📷 记录',inline,reference,'[图一]: '+local,'~~~md\n'+inline+'\n~~~','[普通链接]('+local+')'].join('\n\n')
assert.deepEqual(journalImageTokens(log),[key])
assert.deepEqual(journalImageRefs(log).map(ref=>log.slice(ref.start,ref.end)),[inline,reference])
assert.deepEqual(journalImageTokens('<img src="'+local+'">'),[key])
assert.deepEqual(journalImageTokens(['[链接]('+local+')','~~~md\n'+inline+'\n~~~','<script>'+inline+'</script>'].join('\n\n')),[])
for(const url of [local+'?x',local.slice(0,-1),local+'0','https://example.com'+local])assert.equal(journalImageToken(url),undefined)
console.log('通过 · 日志图片去重、源码定位、普通链接和代码块隔离')
