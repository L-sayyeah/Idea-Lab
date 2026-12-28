import type {AtlasNode,AtlasEdge} from './atlasTypes'
export type Point={x:number;y:number}
export type Vertex=Point&{id:string;radius:number;degree:number;topic:boolean}
export const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v))

// A deterministic force layout. Stop after settling so an idle graph does
// not spend battery. A view has up to 220 documents, 48 concepts and 8 cards.
export function arrange(nodes:AtlasNode[],edges:AtlasEdge[],width:number,height:number){
 const degree=new Map<string,number>()
 for(const edge of edges)for(const k of [edge.a,edge.b])degree.set(k,(degree.get(k)||0)+1)
 const sorted=nodes.slice().sort((a,b)=>(degree.get(b.id)||0)-(degree.get(a.id)||0)||a.name.localeCompare(b.name)||a.id.localeCompare(b.id))
 const count=nodes.length
 const vertices=sorted.map((node,i)=>{
  const angle=i*2.399963229728653
  const orbit=46*Math.sqrt(i)
  const d=degree.get(node.id)||0,topic=node.type==='topic'
  return {id:node.id,x:Math.cos(angle)*orbit,y:Math.sin(angle)*orbit,
   radius:(topic?8:11)+Math.min(10,Math.sqrt(d)*2),degree:d,topic,dx:0,dy:0}
 })
 const byId=new Map(vertices.map(v=>[v.id,v]))
 const pairs=edges.map(e=>({a:byId.get(e.a)!,b:byId.get(e.b)!,topic:e.kind==='topic'})).filter(p=>p.a&&p.b)
 const ticks=count<100?160:85,ratio=clamp(width/height,.7,2.1)
 for(let t=0;t<ticks;t++){
  const cooling=1-t/ticks
  for(let i=0;i<count;i++){
   const a=vertices[i]
   a.dx-=a.x*.012/ratio
   a.dy-=a.y*.012*ratio
   for(let j=0;j<i;j++){
    const b=vertices[j]
    const dx=b.x-a.x,dy=b.y-a.y,r2=dx*dx+dy*dy+.1
    const r=Math.sqrt(r2)
    const repulsion=(count<24?1700:940)/r2+(r<85?(85-r)*.22:0)
    const f=repulsion/r
    a.dx-=dx*f;a.dy-=dy*f;b.dx+=dx*f;b.dy+=dy*f
   }
  }
  for(const {a,b,topic} of pairs){
   const dx=b.x-a.x,dy=b.y-a.y,r=Math.sqrt(dx*dx+dy*dy+.1)
   const f=(r-(topic?94:142))*.067/r
   a.dx+=dx*f;a.dy+=dy*f;b.dx-=dx*f;b.dy-=dy*f
  }
  for(const v of vertices){
   v.x+=clamp(v.dx,-13,13)*cooling
   v.y+=clamp(v.dy,-13,13)*cooling
   v.dx*=.57;v.dy*=.57
  }
 }
 const xs=vertices.map(v=>v.x),ys=vertices.map(v=>v.y)
 const x1=Math.min(...xs),x2=Math.max(...xs),y1=Math.min(...ys),y2=Math.max(...ys)
 const max=count<3?1.55:2.7
 const sx=Math.min((width-Math.min(148,width*.23))/Math.max(1,x2-x1),max)
 const sy=Math.min((height-136)/Math.max(1,y2-y1),max)
 const density=(count<25?1:count<70?.79:count<150?.6:.48)*(width<500&&count>9?.81:1)
 const fitted=vertices.map(({id,x,y,radius,degree,topic}):Vertex=>({
  id,degree,topic,radius:Math.round(radius*density),
  x:width/2+(x-(x1+x2)/2)*Math.min(sx,sy*2.15),y:height/2-23+(y-(y1+y2)/2)*Math.min(sy,sx*2.15)
 }))
 // Prevent hit targets merging on narrow viewports after fitting to the plot.
 if(count<=80)for(let pass=0;pass<15;pass++){
  for(let i=0;i<count;i++){
   const a=fitted[i]
   for(let j=0;j<i;j++){
    const b=fitted[j],dx=b.x-a.x,dy=b.y-a.y,r=Math.hypot(dx,dy)||.01
    const spare=Math.max(0,a.radius+b.radius+(count<25?32:15)-r)/2
    a.x-=dx/r*spare;a.y-=dy/r*spare;b.x+=dx/r*spare;b.y+=dy/r*spare
   }
   a.x=clamp(a.x,27,width-27);a.y=clamp(a.y,29,height-79)
  }
 }
 return fitted
}
export function labelWidth(label:string){return 15+Array.from(label).reduce((n,s)=>n+(/[^\x00-\xff]/.test(s)?12.2:6.9),0)}
export function labelFor(name:string,n:number){
 const a=Array.from(name)
 return a.length>n?a.slice(0,n).join('')+'…':name
}
