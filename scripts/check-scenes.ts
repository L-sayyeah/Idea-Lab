import {strict as assert} from 'node:assert'
import {isSceneCommand} from '../src/scenes/intent.ts'
import {parseScene} from '../src/scenes/commands.js'
import {defaultScene, sanitizeLayout, sanitizeScene} from '../src/scenes/settings.ts'
import {validateBody} from '../server/inputs.ts'

const initial = defaultScene()
const layout = sanitizeLayout(null)
const read = (text:string, scene=initial, project=false) => {
 assert.ok(isSceneCommand(text),'未识别场景命令 '+text)
 const result=parseScene(text,scene,layout,project)
 assert.ok(result,'未生成场景 '+text)
 return result
}

assert.equal(layout.mode,'focus')
assert.equal(read('把背景换成星空').settings?.scene,'sky')
assert.equal(read('来一场流星雨').action,'shower')
assert.equal(read('给锦鲤喂食').action,'feed')
assert.equal(read('换成经典萤火').settings?.classic,true)
assert.equal(read('聚拢萤火',defaultScene('glow')).action,'gather')
assert.equal(read('换成二十条锦鲤').settings?.count,20)
assert.equal(read('换成一条金鱼').settings?.count,1)
assert.equal(read('显示桌面').desktop,true)
assert.equal(read('切换到专注模式').layout?.mode,'focus')
assert.equal(read('切换到页首模式').layout?.mode,'banner')
assert.equal(read('切换到侧窗模式').layout?.mode,'rail')
assert.equal(read('背景模式').layout?.mode,'background')
assert.equal(read('只在留白处显示').layout?.margins,true)
assert.equal(read('底色透明度调到 40%').layout?.transparency,40)
assert.equal(read('跟随全局',initial,true).settings,null)
assert.equal(read('让「灵感」围着鼠标转').settings?.motif?.motion,'orbit')
const lake=read('生成一个雪夜小屋的背景，风向右吹').settings!
assert.equal(lake.scene,'lake')
assert.ok(lake.wind>0 && lake.winter)
assert.deepEqual(lake.weather.map(e=>e.kind),['snow'])
const petals=read('再加点粉色花瓣',lake).settings!
assert.equal(petals.weather.length,2)
assert.equal(lake.weather.length,1)
assert.equal(petals.weather[1].tint,'#ff9cce')
assert.equal(read('把雪换成小雨',petals).settings?.weather[0].kind,'rain')
assert.equal(read('让池塘下小雨').settings?.scene,'pond')
assert.equal(read('/场景 暂停').settings?.paused,true)
assert.equal(isSceneCommand('慢一点'),false)
assert.equal(isSceneCommand('慢一点',true),true)
assert.equal(isSceneCommand('暂停自动整理',true),false)
assert.equal(parseScene('慢一点',initial,layout)?.settings?.pace,.65)
assert.deepEqual(read('让背景出现雨雪').settings?.weather.map(layer=>layer.kind),['rain','snow'])
assert.equal(read('生成雪夜小木屋').settings?.scene,'lake')
for (const text of ['帮我整理知识库','搜索有关星空的笔记','暂停自动整理','查看进度','如何实现下雪背景？',
 '列出所有文件','新建任务，给小鱼加入新的背景','修复星空页面的问题','帮我分析项目背景',
 '讨论雨雪动画的实现','整理小鱼游动轨迹','暂停','撤销','写一篇关于流星的文章','今天会下雨吗','我想查看进度']) {
 assert.equal(isSceneCommand(text),false,'非场景请求不应被截获 '+text)
}
assert.equal(parseScene('显示不存在的效果',initial,layout),null)
const invalid=sanitizeScene({scene:'constructor',count:1e9,fish:'no',light:NaN,wind:-100,
  weather:[{kind:'snow',amount:100,tint:'url()'},{kind:'snow'},{kind:'__proto__'},{kind:'rain',flow:-1}],
  motif:{motion:'orbit',shape:'text',glyph:'<x>\0\ud83d群星',tone:'javascript:',count:300},script:'abc'})
assert.equal(invalid.scene,'pond')
assert.equal(invalid.count,40)
assert.equal(invalid.wind,-2)
assert.equal(invalid.light,1)
assert.equal(invalid.motif?.count,70)
assert.equal(invalid.motif?.glyph,'x群星')
assert.equal(invalid.motif?.tone,'#ffe99c')
assert.equal(invalid.weather.length,2)
assert.equal(invalid.weather[0].amount,2.4)
assert.equal(invalid.weather[0].tint,'')
assert.equal(invalid.weather[1].flow,1)
assert.ok(!Object.hasOwn(invalid,'script'))
assert.deepEqual(sanitizeScene(invalid),invalid)
assert.deepEqual(sanitizeLayout({mode:'toString',transparency:-1,margins:'yes'}),{mode:'focus',transparency:0,margins:false})
validateBody('/api/scenes',{idea:null,settings:initial,layout})
validateBody('/api/scenes',{idea:17,settings:null})
for(const bad of [{account:2},{idea:'17'},{layout:[]},{settings:'<script>'},{settings:[],unknown:1}]){
 assert.throws(()=>validateBody('/api/scenes',bad))
}
console.log('通过 · 场景指令、项目跟随、动效组合、偏好校验和普通提问分流')
