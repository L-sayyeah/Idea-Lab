import { defaultScene, sanitizeScene as valid, sanitizeMotif as validateMotif } from './settings.ts'
import { weatherText } from './weatherIntent.ts'
import { adjustPrecipitation, isPrecipitation as wet, precipitationPlan } from './precipitation.ts'

// This parser outputs bounded drawing data. It has no access to the DOM,
// the network, project files or model tools. Parsing failure changes nothing.
export function parseScene(raw, state, layout, project = false, focus = []) {
  const result = {}
  const change = value => { result.settings = value === null ? null : valid(value) }
  const setScene = name => ({...defaultScene(name), paused:state.paused, count:state.count})
  const placement = mode => { result.layout = {...layout, mode} }
  const input = raw.normalize("NFKC").trim().replace(/^\/(?:场景|背景|scene)\s*/i,"").replace(/^[“「"]([^”」"]+)[”」"]$/u,"$1")
  if (!input || input.length > 240) return null
  const text = numbers(input.replace(/\s/g,"").toLowerCase())
  function numbers(raw){
    return raw.replace(/[一二两三四五六七八九十]+(?=条|尾|只)/g,word=>{
      if(word.length>3)return word;
      const digit=s=>"零一二三四五六七八九".indexOf(s.replace("两","二"));
      if(!word.includes("十"))return ""+digit(word);
      const [a,b]=word.split("十");return ""+((a?digit(a):1)*10+(b?digit(b):0));
    });
  }
  const words={
    hail:/冰雹|雹子|冰粒|冰砾|冰珠|冰丸|下雹|hail/i,
    rain:/雨|rain/i,snow:/雪|snow/i,petal:/花瓣|樱花|桃花|落花|花雨|花儿|樱吹雪|petals?/i,
    leaf:/枫叶|树叶|落叶|秋叶|银杏|leaves/i,bubble:/气泡|泡泡|水泡|bubbles?/i,
    star:/星芒|星屑|五角星|小星星|星星雨|星尘|星星飘|星星落/i,
    glow:/光点|光粒|光斑|光尘|发光粒子|荧光点|光球|萤光球|金粉|金色粒子|星光粒子/i
  };
  function hue(text){
    const hex=text.match(/#[a-f0-9]{6}\b/i);
    if(hex)return hex[0];
    const colors=[
      [/粉紫/,"#e3acff"],[/粉红|粉色|粉的|粉粉嫩|樱粉/,"#ff9cce"],[/淡紫|薰衣草/,"#d5bbff"],
      [/淡蓝|浅蓝|天蓝|冰蓝/,"#99e0ff"],[/薄荷|青绿/,"#92ffdf"],[/橘|橙/,"#ff974d"],
      [/金色|金黄|金粉|金闪|金光/,"#ffda77"],[/银色|银白/,"#e0efff"],[/白色|纯白的/,"#ffffff"],
      [/紫/,"#bd91ff"],[/红色|火红|红的/,"#ff625e"],[/蓝/,"#6bbdff"],[/青色/,"#6af5ef"],
      [/绿/,"#81e994"],[/黄(?!昏)/,"#ffea73"]
    ];
    return colors.find(([re])=>re.test(text))?.[1]||"";
  }
  function compose(v,raw){
    const text=weatherText(raw);
    const clauses=text.split(/[,，。!！;；、]+/);
    const swap=text.match(/([^,，。]{1,14})(?:换成|改成|变成|换为|改为|转成|转为|变为|变作)(.+)/);
    const plan=precipitationPlan(text,v.weather,focus);
    const kinds=Object.keys(words).filter(k=>!wet(k)&&words[k].test(text)&&!(swap&&words[k].test(swap[1])&&!words[k].test(swap[2])&&Object.values(words).some(re=>re.test(swap[2]))));
    for(const {kind} of plan.steps)if(!kinds.includes(kind))kinds.push(kind);
    const sunset=/落日|夕阳|晚霞|傍晚|黄昏|日落|暮色|橙红色的天空/.test(text);
    const lake=/山谷|小木屋|雪湖|雪景|雪山|雪夜|雪乡|雪村|雨夜|雪林|山湖|山间|湖面|湖边|湖中|湖畔|木屋|小屋|小木房|房子|松林|山林|山水|冬日|冬天/.test(text);
    const other=/池塘|鱼池|荷塘|池水|星空|夜空|森林|萤火|锦鲤池|水池|星河|银河/.test(text);
    const replace=/切成|换成|换为|改成|改为|切换到|变成|变为|转为|转成|变作|只留|只要|只下|换个/.test(text);
    const createScene=/生成|做一?个|设计|新场景|场景|画面|背景|主题|整片|整个页面|来一幅|雨天|雪天/.test(text);
    const keep=/保留|留下|基础上|不变|上面|这里|叠加|不换|不要改|当前|原来/.test(text);
    const dropAll=/清空特效|去掉所有特效|特效全关/.test(text);
    let changed=false;
    if(!other&&!keep&&(lake||sunset||(/夜晚|白天/.test(text)&&v.scene==="lake")||
       (kinds.includes("hail")&&(createScene||!v.weather.length&&replace)&&!(/别|不要|关闭|移除/.test(text))))){
      if(v.scene!=="lake"){
        const prev=v;v=setScene("lake");
        if(/鱼|锦鲤/.test(text)){v.fish=prev.fish;v.count=prev.count;v.gold=prev.gold}
      }
      if(lake&&/冬|雪/.test(text))v.winter=true;
      if(/雨夜|夏天|夏日|雨天/.test(text)&&!/雪|冬/.test(text))v.winter=false;
      if(/夜晚|雪夜|雨夜|白天|深夜/.test(text))v.sunset=false;
      if(sunset)v.sunset=true;
      changed=true;
    }
    if(dropAll){
      v.weather=[];v.wind=0;v.drift=1;
      return {v,changed:true,kinds};
    }
    if(plan.clear){
      v.weather=v.weather.filter(p=>!wet(p.kind)&&p.kind!=="hail");changed=true;
    }
    if(/无风|风停|别吹|不要风|风关|取消风|没有风|不刮风|垂直/.test(text)){v.wind=0;changed=true}
    else if(/向左|往左|朝左|右往左|自右向左|从右边|向右|往右|朝右|左往右|自左向右|从左边|有风|微风|刮风|斜着|风大|风再大|风小|风再小|强风|大风|狂风|暴风|飘斜/.test(text)){
      const left=/向左|往左|朝左|从右边/.test(text),right=/向右|往右|朝右|从左边/.test(text);
      const n=/微风|轻轻|小风/.test(text)?.39:/风再?小/.test(text)?Math.abs(v.wind)*.55:/强风|大风|狂风|暴风|风再?大/.test(text)?1.69:.92;
      v.wind=(left?-1:right?1:Math.sign(v.wind)||1)*n;changed=true;
    }
    if(!plan.clear&&!kinds.length&&v.weather.length&&!wet(v.weather.at(-1).kind)&&!/鱼|鲤|星空|萤火|风|流星|亮度/.test(text)){
      if(/密|稀|多一点|少一点|大一点|小一点|大些|小些|飘快|飘慢|升起|升上|向上|向下|下落|落下|去掉|停了吧|大点|小点/.test(text)||hue(text)){
        kinds.push(v.weather.at(-1).kind);
      }
    }
    if(replace&&kinds.length&&!plan.steps.length&&!keep&&!/金鱼|锦鲤|速度|颜色|鱼变/.test(text)&&!hue(text)){
      v.weather=v.weather.filter(p=>kinds.includes(p.kind));
    }
    if(plan.exclusive){
      // Replace the precipitation in its own slot, preserving other overlays.
      const target=plan.exclusive,old=v.weather.find(p=>wet(p.kind)&&p.kind!==target);
      if(old&&!v.weather.some(p=>p.kind===target)){
        Object.assign(old,{kind:target,amount:1,size:1,flow:1,tint:""});
      }
      v.weather=v.weather.filter(p=>!wet(p.kind)||p.kind===target);
    }
    const edits=[...kinds.filter(k=>!wet(k)).map(kind=>({kind})),...plan.steps];
    for(const {kind,mods:scoped,off:stop} of edits){
      if(wet(kind)&&plan.exclusive&&kind!==plan.exclusive)continue;
      const token=words[kind],re=token.source;
      const command=clauses.find(str=>token.test(str))||text;
      const off=new RegExp("(停掉|不要|不想要|去掉|撤掉|关掉|取消|关闭|去除|拿掉|别再|不再|别|没有|停|停止|移除|不下|不飘)(再|继续|下|飘|有|这些|所有|一点|全部|掉|的|小|大|点|了|落){0,4}("+re+")|("+re+")(花|滴|水|点|都|先|可以|也|快|给我|就|先把|特效){0,3}(停|关掉|去掉|不要|关闭|取消|移除|没了|别下|别飘)","i");
      if(wet(kind)?stop:off.test(command)||(!token.test(text)&&/去掉|停了吧/.test(text))){
        v.weather=v.weather.filter(p=>p.kind!==kind);changed=true;continue;
      }
      let layer=v.weather.find(p=>p.kind===kind);
      if(!layer){
        if(v.weather.length===4){
          const index=v.weather.findIndex(p=>!kinds.includes(p.kind));
          v.weather.splice(Math.max(0,index),1);
        }
        layer={kind,amount:1,size:1,flow:1,tint:""};v.weather.push(layer);
      }
      let mods=kinds.length>1?command:clauses.filter(s=>!(/鱼|鲤/.test(s)&&!token.test(s))&&!(/风/.test(s)&&!token.test(s))).join("");
      if(scoped)mods=scoped;
      if(!mods)mods=command;
      if(kind==="snow"&&v.scene==="lake")v.winter=true;
      if(wet(kind)){
        adjustPrecipitation(layer,mods);
      }else if(/大点的|大一点的|纷飞|满天|漫天|满屏|很多|浓密/.test(mods)){
        layer.amount=1.62;layer.size=1.15;
      }else if(/零星|星星点点|稀稀|一点点|少量|飘一点|小小的/.test(mods)){
        layer.amount=.56;layer.size=.83;
      }else if(/稀|少些|少一点|少点|少一半|小一点|小点|小些|小一半|小一档|小一些|变小|减小|调小|减弱|轻一些/.test(mods)){
        layer.amount*=.53;layer.size*=.92;
      }else if(/密|多些|多点|多一点|更多|多下|大些|大点|大一点|大一些|再大|变大|调大|强一些|加大|再猛|猛点/.test(mods)){
        layer.amount*=1.73;layer.size*=1.09;
      }
      if(!wet(kind)&&/大颗|大号|大朵|更大|大的|放大|大气泡/.test(mods))layer.size*=1.63;
      if(!wet(kind)&&/细小|小颗|小号|小气泡|细碎|缩小/.test(mods))layer.size*=.67;
      const factor=mods.match(/(\d+(?:\.\d+)?)倍(?:速)?/);
      if(/正常速度|原速/.test(mods))layer.flow=Math.sign(layer.flow);
      else if(factor)layer.flow=Math.sign(layer.flow)*Number(factor[1]);
      else if(/缓缓|慢|减速|轻柔|慢速|半速|轻轻|缓慢/.test(mods))layer.flow*=mods.includes("半")?.5:.66;
      else if(/快|加速|迅速/.test(mods))layer.flow*=1.46;
      if(kind==="hail"){
        if(/大冰雹|大颗|大粒|更大|变大|调大|大一点|大一些|大点/.test(mods))layer.size=1.64;
        if(/小冰雹|小颗|小粒|更小|变小|调小|小一点|小一些|小点/.test(mods))layer.size=.67;
        if(/稀一点|稀疏|少一点/.test(mods))layer.amount=.51;
        if(/密一点|密集|更多/.test(mods))layer.amount=1.65;
      }else if(kind!=="rain"){
        if(/自下而上|下往上|往上|向上|上升|升腾|升起|飘起|升空|从底部|从下面|冒出/.test(mods))layer.flow=(kind==="bubble"||kind==="glow"?1:-1)*Math.abs(layer.flow);
        else if(/落下|向下|下落|往下|从上面|从上往下|从空中/.test(mods))layer.flow=(kind==="bubble"||kind==="glow"?-1:1)*Math.abs(layer.flow);
      }
      const tint=hue(mods.replace(/金色的?(小鱼|鱼群|锦鲤|金鱼)|金鱼|红白锦鲤/g,""));
      if(tint)layer.tint=tint;
      else if(/原色|默认色/.test(mods))layer.tint="";
      changed=true;
    }
    if(plan.clear||plan.steps.length)result.weatherFocus=plan.focus.filter(k=>v.weather.some(p=>p.kind===k));
    return {v,changed,kinds};
  }
  function tryMotif(input){
    const quoted=input.match(/[「“《"『]([^」”》"』]{1,12})[」”》"』]/u);
    const icon=quoted||input.match(/(\p{Extended_Pictographic}\uFE0F?)/u);
    const str=icon?input.replace(icon[0],""):input;
    const sides=str.match(/([三四五六七八九十]|\d{1,2})(角星|芒星|边形|角形)/);
    const clearMotif=/(清除|取消|移除|关掉|关闭|不要|去掉|清空)(所有|这些|全部)?(文字|图案|字形|图形|符号|自定义|特效|星芒|小星星|多边形|圆形|形状)/.test(str);
    if(clearMotif&&state.motif){
      const v=valid(state);v.motif=null;
      if(str.includes("特效"))v.weather=[];
      change(v);return true;
    }
    const action=/环绕|围着|绕着|转圈|环游|环形|旋涡|漩涡|围绕|跟着鼠标/.test(str)?"orbit":
        /跳动|弹跳|弹起|弹起来|弹着|反弹|蹦/.test(str)?"bounce":
        /横移|横穿|水平|左右飞|左往右|右往左|平移/.test(str)?"sweep":
        /漂起|飘起|升起|升腾|往上|上升|自下而上|升空|上浮|向上|冒出/.test(str)?"rise":
        /飘落|飘下|往下|下落|落下|掉落|下降|落雨|坠落|向下|下起|飘满/.test(str)?"fall":null;
    const follow=state.motif&&(/图案|图形|文字|字形|符号|形状/.test(str)||/^(改成|改为|变成|换为|让它们|让它)?(围着鼠标转|飘落|上升|弹跳|环绕|下落|横移|旋转|上浮)$/.test(str));
    if(!sides&&!icon&&!follow)return false;
    if(icon&&!action&&!/字|图案|符号|飘|漂|雨|飞|旋转/.test(str))return false;
    const v=valid(state);
    const old=v.motif;
    const tips=sides?Number(sides[1])||"零一二三四五六七八九十".indexOf(sides[1]):old?.tips;
    const shape=icon?"text":sides?(sides[2].endsWith("星")?"star":"polygon"):old?.shape;
    const glyph=icon?icon[1]:old?.glyph;
    const motion=action||old?.motion||"fall";
    const target=Number(str.match(/(\d{1,2})(?:个|枚|颗|片|组)/)?.[1]);
    const count=target||(!icon&&!sides?old?.count:0)||(shape==="text"?motion==="orbit"?10:19:31);
    const tone=hue(str)||old?.tone||(v.scene==="pond"?"#ff965b":"#ffe99c");
    let rate=old?.rate||1,size=old?.size||1;
    if(/慢|缓|悠闲/.test(str))rate*=.65;
    if(/快|加速/.test(str))rate*=1.34;
    if(/大一点|更大|加大|放大/.test(str))size*=1.26;
    if(/小一点|更小|调小|缩小/.test(str))size*=.76;
    if(/不要冰雹|停冰雹|冰雹停|去掉冰雹|只留|只要|清空天气/.test(str))v.weather=v.weather.filter(p=>p.kind!=="hail");
    v.motif=validateMotif({glyph,shape,tips,motion,tone,count,rate,size,reverse:/逆时针|向左|右往左/.test(str)});
    if(!v.motif)return false;
    change(v);return true;
  }
  function interpret() {
    if (/^(?:动态背景|背景设置|场景设置|打开背景设置|打开场景设置|打开动态背景设置|设置动态背景)$/.test(text)) {
      result.panel = true
      return true
    }
    if (/^(?:撤销|撤回|上一步|退回上一步|改回去)(?:背景|场景|背景设置|动效)?$/.test(text)) {
      result.undo = true
      return true
    }
    if (/跟随全局|和全局一样|恢复全局/.test(text) && project) {change(null);return true}
    if (/^(?:不要|关掉|关闭|取消|隐藏)(?:所有)?(?:冰雹|花瓣|落叶|气泡)(?:效果|特效)?$/.test(text)) {
      const next=valid(state)
      next.weather=next.weather.filter(layer=>!words[layer.kind].test(text))
      change(next);return true
    }
    if (/恢复默认|回到最初|重置画面|重置效果|重置背景/.test(text)) {change(setScene("pond"));return true}
    if (/显示桌面|桌面模式|清空(?:全局|页面|桌面)|隐藏(?:所有|全部)?(?:界面|页面|窗口)|收起(?:所有|全部)?(?:窗口|页面)|场景空间|沉浸|只(?:看|留|显示)(?:下)?(?:场景|背景|壁纸)/.test(text)) result.desktop = true
    if (/专注模式|^专注$|收起场景|隐藏场景|静态背景|^纯白$|^白底$|(?:关闭|取消|关掉|去掉|不要)(?:动态)?(?:背景|壁纸|场景|动效|动画)$/.test(text)) {
      placement("focus")
      return true
    }
    if (/侧窗|小窗|侧边窗口/.test(text)) placement("rail")
    else if (/横幅|页首|页头/.test(text)) placement("banner")
    else if (/背景(?:模式|渲染|布局)|作为(?:全局|页面)?背景|当(?:成|作)背景|铺满(?:整个)?(?:背景|页面|全屏)|放(?:到|在)(?:网页|页面)?背景|设(?:置)?为(?:全局|页面)?背景|全屏背景|^壁纸$|^背景$|开启(?:动态)?背景|打开(?:动态)?背景/.test(text)) placement("background")
    const transparency = layout.transparency
    const sides=/(?:只|仅)(?:在|让)?(?:露出|显示|保留)?(?:两侧|侧边|左右|留白|空白|边缘)|(?:底色|底板|卡片|内容|页面)(?:完全)?不透明/.test(text);
    const ordinary=/恢复透明|恢复透出|显示完整背景|(?:关闭|取消|退出)(?:仅|只)在(?:留白|空白|两侧)|让背景透出来/.test(text);
    const alpha=text.match(/(?:底色|底板|内容|页面|背景|卡片)?透明度(?:调到|调成|调为|设为|设成|设置为|改为|改成|为|到|是)?(\d{1,3})%?/);
    if(sides||ordinary||alpha||/透明一点|再透明些|更透明|更不透明|不透明一点|完全透明|降低透明度|增加透明度/.test(text)){
      const amount = alpha ? Number(alpha[1]) : sides || ordinary ? transparency : text.includes("完全透明") ? 100 : transparency + (/不透明|降低/.test(text) ? -10 : 10)
      result.layout = {mode:"background", margins:sides&&!ordinary, transparency:Math.max(0,Math.min(100,amount))}
    }
    if(/轨迹|游线|游动路线/.test(text)){
      const paths=!/隐藏|关掉|关闭|收起|去掉|取消|不要|不看/.test(text);
      const v=state;
      change({...v,paths,fish:paths||v.fish});return true;
    }
    if(tryMotif(input))return true;
    let applied=false;
    let v=valid(state),fish=/鱼|锦鲤|鲤/.test(text),sky=/星空|夜空|繁星|星海|银河|星河|星星|宇宙|星辰/.test(text.replace(/小星星|星星雨|星星飘|星星落/g,"")),
        glow=/萤火|萤光|荧火|森林|林间|萤虫|流萤/.test(text),pond=/池塘|鱼池|锦鲤池|荷塘|水面|水池|池水|清池/.test(text);
    const dropFish=/(去掉|移除|关掉|取消|不要|隐藏|不想要|没有)(所有|这些|那些|全部|金色|水里|游动的)?(小鱼|鱼群|鱼|金鱼|锦鲤)/.test(text)||/只留星|只要星|只留萤火|只要萤火/.test(text);
    const meteorOff=/(不要|去掉|关闭|取消|关掉|别来)(有|再有)?流星/.test(text);
    const starFall=/流星/.test(text)&&!meteorOff;
    const changing=/切换|换成|切成|变成|换为|改成|改为|换个|只想看|只要|只留|我要看/.test(text);
    const explicit=sky||pond||glow||starFall;
    let dest=sky||starFall?"sky":glow?"glow":pond?"pond":null;
    if(!dest&&fish&&!dropFish&&(changing&&!/变成金色|换成金色|变成金鱼|变成红白/.test(text)||(!state.fish&&!/加|添|再来|保留|叠|放|也|这里|出现|养/.test(text))))dest="pond";
    if(dest){
      if(dest!==state.scene||changing){
        v=setScene(dest);
        if((fish&&!dropFish)||(/保留|留下|带上|不变/.test(text)&&state.fish)){
          v.fish=true;v.gold=state.gold;
        }
      }
      applied=true;
    }
    if(fish&&!dropFish){
      v.fish=true;applied=true;
    }
    if(dropFish){
      v.fish=false;applied=true;
    }
    const fx=compose(v,text);
    v=fx.v;applied=applied||fx.changed;
    if(glow&&/初版|经典|原版|第一版|旧版/.test(text))v.classic=true;
    if(glow&&/新版|新款|新场景|月下|月光/.test(text))v.classic=false;
    const layerOnly=!!fx.kinds.length&&!text.split(/[,，。!！;；、]+/).some(s=>/鱼|鲤/.test(s)&&/快|慢|速度|缓|倍/.test(s)&&!/花瓣|雨|雪|樱花|泡泡|气泡/.test(s));
    if(/金鱼|金色的?(小鱼|鱼|锦鲤)|鱼.{0,5}金色/.test(text)||(!fx.kinds.length&&/金色|金黄|黄金|橙黄/.test(text))){
      v.gold=true;v.fish=true;applied=true;
    }else if(/花色|彩色|斑纹|红白|锦鲤/.test(text)){v.gold=false;applied=true}
    if(dropFish)v.fish=false;
    if(starFall||meteorOff){v.meteors=!meteorOff;applied=true}
    const absolute=text.match(/(\d{1,3})(条|尾|只)/);
    const add=/(多|密|增加|再来|加点|来点|成群|更满|多些|满天|一大群|一群萤火)/.test(text);
    const less=/(少|稀疏|减少|减掉|稀一点|清淡|疏一点)/.test(text);
    if(absolute&&(fish||v.fish)){
      const count=Number(absolute[1]);
      const prefix=text.slice(0,absolute.index).split(/[,，。!！;；、]+/).at(-1);
      const more=/(?:再来|再养|多养|再放|加|增加|多|添加|添|补)(?:上|点|大约|了|额外)?$/.test(prefix);
      const fewer=/(?:减去|减掉|减少|去掉|少|移除|拿掉|移走)(?:了)?$/.test(prefix);
      v.count=more&&state.fish&&v.scene===state.scene?state.count+count:fewer?state.count-count:count;
      if(v.count<1)v.fish=false;
      applied=true;
    }else if((add||less)&&!dropFish&&!/一半/.test(text)&&!fx.kinds.length&&(fish||explicit||/^(再|稍微|更|再来|有点)?(密|少|多|稀疏|稀)(一点|一些|点|几条|些)?$/.test(text))){
      const sign=less?-1:1;
      if(v.fish&&(fish||!explicit))v.count+=sign*(/很多|成群|一大群|满屏|好多/.test(text)?12:5);
      else v.density+=sign*.48;
      applied=true;
    }
    const rate=text.match(/(\d+(?:\.\d+)?)倍(?:速)?/);
    if(/灵活|灵动|活跃|活泼|欢快|敏捷|敏锐|机灵|不够灵|呆板|别那么僵/.test(text)&&(fish||v.fish)){
      v.agility=1.55;v.fish=true;applied=true;
    }else if(/悠闲|慵懒|懒洋洋|安静一点|安静点/.test(text)&&v.fish){v.agility=.65;applied=true}
    else if(rate&&!layerOnly){v.pace=Number(rate[1]);applied=true}
    else if(!layerOnly&&/正常速度|原速|正常游/.test(text)){v.pace=1;v.agility=1;v.weather.forEach(p=>p.flow=Math.sign(p.flow));applied=true}
    else if(!layerOnly&&/慢|缓|安静|轻柔|减速|放松|半速|慢悠悠|速度降低/.test(text)){v.pace*=text.includes("半")?.5:.65;applied=true}
    else if(!layerOnly&&/快|加速/.test(text)){v.pace*=1.4;applied=true}
    if(/亮一点|更亮|亮些|亮度提高|调亮|浅一点|明亮|淡一点|亮点/.test(text)){v.light+=.18;applied=true}
    if(/暗|深一点|深蓝|低调|夜色|深色/.test(text)){v.light-=.2;applied=true}
    if(!layerOnly&&/暂停|别动|静止|不要动|定格|停下|停一下|停止/.test(text)){v.paused=true;applied=true}
    else if(!layerOnly&&/继续|动起来|播放|动一动|恢复动效|开始动|再动/.test(text)){v.paused=false;applied=true}
    const groupLights=v.scene==="glow"&&!fish&&/聚过来|集合|聚拢|飞过来|聚集/.test(text);
    if(groupLights){applied=true;v.classic=false}
    const lure=!groupLights&&/投喂|喂鱼|喂食|聚过来|集合|聚拢|鱼食|撒饵|喂一下|投食|来吃饭/.test(text);
    if(lure){v.fish=true;applied=true}
    if (!applied) return !!result.layout || !!result.desktop
    if (groupLights) result.action = "gather"
    else if (lure) result.action = "feed"
    else if (starFall && /雨|一场|来一|一群|好几/.test(text)) result.action = "shower"
    change(v)
    return true
  }
  if (!interpret()) return null
  return result
}
