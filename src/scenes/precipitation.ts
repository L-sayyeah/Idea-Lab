import {intensity, intensityOf, type Precipitation, type Weather} from "./settings.ts"

export const isPrecipitation = (kind: string): kind is Precipitation => kind === "rain" || kind === "snow"
type Step = {kind: Precipitation, mods: string, off: boolean}
const stop = /关掉|移除|去掉|停|撤掉|不要|不想|别|不再|不下|不飘|关闭|清除|清空|取消|拿掉|没有|没了|去除|拿走|不用/
const only = /(?:只|仅)(?:想|需要)?(?:要|留(?:下)?|保留|下|飘|让[雨雪]下$|显示|看|有|开|保有)/
const swap = /换成|切成|改成|变成|换为|改为|转成|转为|变为|变作|换到|切换到|切换为|改下|换下|转(?=[大小中暴雨雪])/
const motion = /飘快|飘慢|下快|下慢|速度|[快慢](?:一?[点些]|了)|原速|半速|倍速/
const noun = /(?:特大暴|暴风|鹅毛大|瓢泼大|倾盆大|蒙蒙细|毛毛|零星小|零星飘|细|微|小|中|大|暴|强)?[雨雪](?:花|滴|水|势|量)?/g
const otherSubject = /鱼|鲤|风|萤火|流星|星空|花瓣|樱花|气泡|冰雹|光点|亮度|透明|落叶|图案|背景|动效/

function namedLevel(text: string) {
  if (/暴[雨雪]|暴风雪|倾盆|瓢泼|特大|狂风|最大|最猛|拉满|大到暴/.test(text)) return 4
  if (/毛毛雨|零星|最小|极小|微[雨雪]/.test(text)) return 0
  if (/中[雨雪]|中等|正常强度|正常大小|适中|默认强度/.test(text)) return 2
  if (/大[雨雪]|鹅毛|强降?[雨雪]|满天|漫天|满屏|纷飞|大一?点的|雪夜|为主/.test(text)) return 3
  if (/小[雨雪]|细[雨雪]|淅沥|淅淅沥沥|绵绵|蒙蒙|濛濛|少量|小小的|轻[雨雪]|为辅/.test(text)) return 1
  if (/一点点[雨雪]/.test(text)) return 0
  if (/(?:加上?|来|飘|下|添|掺|夹|带|混入)一?[点些][雨雪]/.test(text)) return 1
}

function changeBy(text: string) {
  if (/(?:太|有点|过于)[大强猛密多重]/.test(text)) return -1
  if (/(?:太|有点|过于)[小弱轻稀少]/.test(text)) return 1
  if (/[小弱轻少淡](?:一|点|些|$)|[再更变减调][小弱轻]|降低|减少|减半|稀|小半|降一/.test(text)) return -1
  if (/[大强猛重多浓](?:一|点|些|$)|[再更变增加调][大强猛重]|提高|增加|密|更多|多下|升一/.test(text)) return 1
  return 0
}

// Move in whole steps so down then up returns to exactly the same preset.
// A color, speed or direction change leaves the stored amount untouched.
export function adjustPrecipitation(layer: Weather, mods: string) {
  const level = namedLevel(mods)
  const delta = changeBy(mods)
  if (level !== undefined || delta) Object.assign(layer, intensity(level ?? intensityOf(layer.amount) + delta))
}

function canonical(text: string) {
  return text.replace(/(heavy|light|moderate)(rain|snow)/g, (_, size, type) =>
      (size==="heavy" ? "大" : size==="light" ? "小" : "中") + (type==="snow" ? "雪" : "雨"))
    .replace(/drizzle/g,"毛毛雨").replace(/rainstorm/g,"暴雨").replace(/snowstorm/g,"暴雪")
    .replace(/rain/g,"雨").replace(/snow/g,"雪").replace(/and|with/g,"和").replace(/stop/g,"停").replace(/add/g,"加")
    .replace(/(?:不要|别|不)停(?:止|掉)?/g, "继续")
    .replace(/(加大|调大|增大|调小|减小)([雨雪][量势])/g,"$2$1")
    .replace(/(调大|增大|调小|减小)([雨雪])/g,"$2$1")
    .replace(/([雨雪])([大小多少])([雨雪])(?=[大小多少](?:点|一|些|$))/g, "$1$2点$3")
}

// A compound with a shared modifier like 雨和雪都小点 applies that
// modifier to both types. Do not carry it across a comma to another clause.
function sharedModifiers(text: string) {
  return text
    .replace(/([雨雪])(?:、|和|跟|与|\+)?([雨雪])((?:都|一起|同时|全部|全)[^,，。;；]*)/g, "$1$3,$2$3")
    .replace(/([雨雪])([雨雪])((?:停|取消|关掉|关闭|不要|别下|变[大小]|调[大小]|再?[大小多少密稀]一?点)[^,，。;；]*)/g, "$1$3,$2$3")
    .replace(/(停(?:止|掉)?|关闭|关掉|不要|别|取消|去掉|移除|不下|清空)(?:下)?([雨雪])([雨雪])(?=$|[,，。;；]|了|吧|特效)/g, "$1$2,$1$3")
}

// For adjacent instructions, attach the verb to the next noun but keep
// modifiers on the previous noun. 雨再大点雪小点 and 大雨加小雪 both work.
const connector = /(?:只留|只要|只下|只保留|保留|留下|留|再加|叠加|加上|加|夹|掺|配|混合|混入|带|和|与|跟|同时|再来|再下|也下|不要|别下|去掉|关掉|停掉|关闭|移除|取消|不下|换成|改成|改为|变成|转为|转)(?:一点点|一?[点些场]|下|飘|再|稍微|的)*$/
function splitClauses(text: string) {
  const parts: string[] = []
  for (const clause of sharedModifiers(text).split(/[,，。!！;；、+]+/)) {
    const matches = Array.from(clause.matchAll(noun))
    let start = 0
    for (let i=1; i<matches.length; i++) {
      const last = matches[i-1], next = matches[i]
      const between = clause.slice(last.index + last[0].length, next.index)
      const end = next.index - (between.match(connector)?.[0].length || 0)
      parts.push(clause.slice(start, end))
      start = end
    }
    if (clause) parts.push(clause.slice(start))
  }
  return parts
}

function replacement(text: string, active: Precipitation[], targets: Precipitation[]) {
  const source = text.split(swap)
  const destination = source.at(-1)!
  const rain = destination.includes("雨"), snow = destination.includes("雪")
  // “换成大雨加小雪” requests both. “把雨改成小雨” only adjusts rain.
  if (rain !== snow && !/速度|颜色|风向/.test(destination)) {
    const target = rain ? "rain" : "snow"
    const same = source.length === 2 && source[0].includes(rain?"雨":"雪") && !source[0].includes(rain?"雪":"雨")
    if (only.test(destination) || (source.length > 1 && !same)) return target
  }
  // An unqualified new weather preset switches the type. An explicit
  // addition, or a request addressing an existing layer, keeps its peers.
  if (targets.length===1 && !active.includes(targets[0]) &&
      /^(?:请|帮我|给我|我想要?|现在|来|一|场|点|些|下|飘|起|让|看|中|小|大|暴|毛毛|细|微|倾盆|鹅毛|蒙蒙|风|雪|雨|吧|啊|。|!)+$/.test(text)) return targets[0]
}

// Return ordered edits. Only the selected types are kept as short-lived
// conversation context. No extra history or persisted field is needed.
export function precipitationPlan(raw: string, layers: Weather[], focus: Precipitation[] = []) {
  const text = canonical(raw)
  const active = layers.map(p=>p.kind).filter(isPrecipitation)
  const steps: Step[] = []
  const clear = /放晴|晴天|天晴|关闭天气|取消天气|清空天气|停掉天气|天气关掉/.test(text)
  if (clear) return {steps, clear, exclusive:undefined, focus:[]}
  let previous = focus.filter(k=>active.includes(k))
  for (const part of splitClauses(text)) {
    const kind = part.includes("雨") ? "rain" : part.includes("雪") ? "snow" : undefined
    if (kind) {
      if (/保持|不变/.test(part) && !changeBy(part) && namedLevel(part)===undefined) continue
      steps.push({kind, mods:part, off:stop.test(part)})
      previous = [kind]
      continue
    }
    if (otherSubject.test(part)) continue
    const off = /^(?:都|一起|全|两个都|两种都)?(?:停了?|停掉|关掉|去掉)(?:吧)?$/.test(part)
    if (!off && !changeBy(part) && namedLevel(part)===undefined && !(motion.test(part) && previous.length)) continue
    const both = /都|两个|两种|一起|同时|全/.test(part)
    const targets = both ? [...new Set([...active,...steps.map(p=>p.kind)])] :
      previous.length ? previous : active.length === layers.length ? active : []
    for (const target of targets) steps.push({kind:target, mods:part, off})
  }
  const targets = [...new Set(steps.filter(p=>!p.off).map(p=>p.kind))]
  const exclusive = targets.length ? replacement(text,active,targets) : undefined
  return {steps, clear, exclusive, focus:exclusive ? [exclusive] : targets}
}
