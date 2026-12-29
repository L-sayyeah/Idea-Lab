import {strict as assert} from 'node:assert'
import {localIntent, type Hints} from '../src/global/intent.ts'
import {isSceneCommand} from '../src/scenes/intent.ts'
import {parseScene} from '../src/scenes/commands.js'
import {defaultScene, describeLayer, intensity, intensityNames, sanitizeLayout, sanitizeScene,
 type Precipitation, type Scene} from '../src/scenes/settings.ts'
import {particleCount, fallRate} from '../src/scenes/weatherDrawing.ts'

const layout = sanitizeLayout({mode:'background'})
const start:Hints = {page:'library',selected:false,results:0,scene:'pond',...layout}
let checks=0
const amounts = [0,.24,.56,1,1.62,2.32]
type Example = [string,number,number]

// Exercise all three entry points. The global router may remove polite
// words, but it may never lose intensity, direction or the additive verb.
function sequence(examples:Example[], initial=defaultScene()) {
 let current=initial
 let focus:Precipitation[]=[]
 let last:Hints['last']
 for (const [text,rain,snow] of examples) {
  const before=JSON.stringify(current)
  const plan=localIntent(text,{...start,last,scene:current.scene})
  assert.ok(plan?.op==='scene','全局精灵未识别 '+text)
  assert.ok(isSceneCommand(text,!!last),'项目精灵未识别 '+text)
  const global=parseScene(plan.command,current,layout,false,focus)
  const next=global?.settings
  assert.ok(next,'没有生成场景 '+text)
  assert.deepEqual(parseScene(text,current,layout,true,focus)?.settings,next,'项目精灵与全局不一致 '+text)
  assert.deepEqual(parseScene(text,current,layout,false,focus)?.settings,next,'面板与全局不一致 '+text)
  assert.deepEqual(['rain','snow'].map(kind=>next.weather.find(p=>p.kind===kind)?.amount||0),[amounts[rain],amounts[snow]],text)
  assert.equal(JSON.stringify(current),before,'修改了撤销快照 '+text)
  assert.deepEqual(sanitizeScene(next),next)
  for(const key of ['scene','fish','count','pace','agility','paused','paths','gold'] as const)
   assert.equal(next[key],initial[key],text+' 不应改变 '+key)
  current=next
  focus=global.weatherFocus||[]
  last={op:'scene',reply:''}
  checks++
 }
 return current
}
for (let i=0;i<5;i++) {
 for (const kind of ['rain','snow'] as const){
  const label=intensityNames[kind][i]
  const result=sequence([['来一场'+label,kind==='rain'?i+1:0,kind==='snow'?i+1:0]])
  assert.equal(describeLayer(result.weather[0]),label)
 }
 for (let j=0;j<5;j++){
  const rain=intensityNames.rain[i], snow=intensityNames.snow[j]
  for(const text of [rain+'加'+snow,'换成'+rain+'夹'+snow,snow+'＋'+rain,rain+'，'+snow,rain+snow])
    sequence([[text,i+1,j+1]])
 }
}
sequence([
 ['来一场大雨',4,0],['来点小雨',2,0],['雨加雪',2,3],['雨大一点',3,3],['再加点雪',3,2],
 ['雨再大点，雪小一点',4,1],['下大雨',4,1],['换成小雨',2,0],['雨夹雪',2,3],
 ['只停雨，雪继续下',0,3],['雨和雪一起下',3,3],['雨大点雪小点',4,2],
 ['把雨改成小雨',2,2],['把雨调大',3,2],['再大一点',4,2],['再大点',5,2],['再大点',5,2],
 ['都小一点',4,1],['都小点',3,1],['雨雪都停',0,0]
])
sequence([
 ['可以帮我下一场大雨吗？',4,0],['加一点雪',4,2],['雨太大了',3,2],['再小点',2,2],
 ['雪再大些',2,3],['再小一点',2,2],['雨量开到最大',5,2],['雨小一档',4,2],['雨别停，雪停',4,0],
 ['来点小雪',0,2],['再加点雨',2,2],['雨停雪继续',0,2],['不要下雪了',0,0],
 ['下雨',3,0],['加大雨量',4,0],['减小雨量',3,0],['雨转雪',0,3],['只留雨',3,0],
 ['请下场毛毛雨',1,0],['再小点',1,0],['放晴',0,0]
])
sequence([
 ['换成雨夹雪',3,3],['只让雨大一点',4,3],['只让雪小一点',4,2],
 ['别改雨，雪大点',4,3],['雨小点，雪别动',3,3],['雨能再小点吗',2,3],
 ['雪别动，让雨大一点',3,3],['雨不要那么大',2,3],['雨再大一点，雪保持不变',3,3],
 ['再大一档',4,3],['只留下雪',0,3],['雨里加点小雪',3,2],['都停掉',0,0]
])
for (const text of ['雨+雪','雨夹雪','雨加雪','雪加雨','雨雪交加','雨雪混合','雨和雪同时下','一边下雨一边下雪','雨与雪一起下','换成雨加雪','让背景出现雨雪']) {
 sequence([[text,3,3],['雨小点雪大点',2,4],['只停雨雪继续下',0,4],['雨雪都停',0,0]])
}
for (const text of ['大雨伴着小雪','大雨配小雪','大雨中夹杂着小雪','大雨夹小雪','下大雨再加点小雪','heavy rain + light snow']) sequence([[text,4,2]])
for (const name of ['sky','pond','glow','lake'] as const) {
 const scene:Scene={...defaultScene(name),fish:true,count:9,gold:true,pace:.8,paths:true,wind:-.35,
   weather:[{kind:'petal',amount:.82,size:.87,flow:-1,tint:'#ff9cce'}]}
 const mixed=sequence([['大雨加小雪',4,2],['雪快一点，雨慢一点',4,2],['雨小一点',3,2]],scene)
 assert.equal(mixed.weather.find(p=>p.kind==='rain')?.flow,.66)
 assert.equal(mixed.weather.find(p=>p.kind==='snow')?.flow,1.46)
 assert.equal(mixed.wind,scene.wind)
 const restored=sequence([['暂停下雨',0,2],['把雪换成小雨',2,0],['关掉雨雪',0,0]],mixed)
 assert.deepEqual(restored.weather,scene.weather)
}
const crowded: Scene={...defaultScene('glow'),weather:(['rain','petal','bubble','leaf'] as const).map(kind=>({kind,amount:1,size:1,flow:1,tint:''}))}
const limited=sequence([['大雨加小雪',4,2]],crowded)
assert.equal(limited.weather.length,4)
assert.equal(new Set(limited.weather.map(v=>v.kind)).size,4)

for (const text of ['会下雨吗','明天会下大雨吗？','今天下雨了','下雨了','大雨？','要是下雪了怎么办','我觉得雨加雪不行',
 '讨论一下雨雪动画','搜索有关大雨的笔记','创建一条日志，今天下大雪','怎么实现雨加雪','小雨和大雨有什么区别',
 '现在雨量有多大','下一场雨是什么时候','先别把雨调大','不要改成雨夹雪','别动背景里的雪','雨加雪没有效果','下雨的原理','写一篇雨雪的文章']) {
 assert.notEqual(localIntent(text,{...start,last:{op:'scene',reply:''}})?.op,'scene','全局误触发 '+text)
 assert.equal(isSceneCommand(text,true),false,'项目误触发 '+text)
}
assert.equal(isSceneCommand('再大点'),false)
assert.equal(localIntent('再大点',start)?.op,undefined)
for(const text of ['来一场流星雨','星星雨','樱花雨','花瓣雨','樱吹雪']){
 const result=parseScene(text,defaultScene(),layout)
 assert.ok(result?.settings,text)
 assert.ok(!result.settings.weather.some(w=>w.kind==='rain'||w.kind==='snow'),text)
}

for(const kind of ['rain','snow'] as const) {
 const rate=kind==='rain'?226:188
 for(const area of [.59,1,1.75]){
  for(const layers of [1,2,3,4]){
   let previous=0, speed=0
   for(let i=0;i<5;i++){
    const {amount}=intensity(i)
    const count=particleCount(kind,rate,amount,area,layers)
    assert.ok(count>previous && count<=Math.floor(502/Math.sqrt(layers)))
    assert.ok(fallRate(kind,amount)>speed)
    previous=count
    speed=fallRate(kind,amount)
   }
  }
 }
}
console.log('Weather ✓ '+checks+' scene turns through global, project and panel routing, scope, undo safety, mixed drawing budgets and question handling')
