// Deterministic cover art. Run with node scripts/landscapes.ts after npm ci.
import sharp from 'sharp'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
const dir='public/art/atlas'
await mkdir(dir,{recursive:true})
const {abs,sin,cos,sqrt,pow,exp,floor,max,min,PI}=Math
type RGB=[number,number,number]
const rgb=(s:string)=>[0,2,4].map(i=>parseInt(s.slice(i,i+2),16)) as RGB
const sat=(x:number)=>min(1,max(0,x))
const mix=(a:number,b:number,t:number)=>a+t*(b-a)
const blend=(a:RGB,b:RGB,t:number):RGB=>[mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)]
const sm=(x:number)=>sat(x)**2*(3-2*sat(x))
function hash(x:number,y:number){
 let n=Math.imul(x,1597334677)^Math.imul(y,3812015801)
 n=Math.imul(n^n>>>15,2246822519)
 return ((n^n>>>13)>>>0)/4294967296
}
function noise(x:number,y:number){
 const i=floor(x),j=floor(y),u=sm(x-i),v=sm(y-j)
 return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v)-.5
}
function fb(x:number,y:number,n=6){
 let v=0,s=1
 for(let i=0;i<n;i++){v+=s*noise(x,y);s*=.54;const t=x*1.72+y*1.1;y=y*1.72-x*1.1;x=t}
 return v
}
// Sky, horizon, backlight, near rock, distant rock, reflected light.
const palettes=[
 '785547 ffd6ae fff6cd 291b23 d99174 ff9659',
 '111843 88ace3 dbf1ff 070f23 6373ab e1e7ff',
 '202b28 c6d4b2 fffddc 0e1816 658075 ddfedb',
 '422e66 f3c4dd fff1e6 180f28 be83aa fab7b8',
 '354e63 ece8dd fffefa 0f1d28 92adba ebf4ff',
 '110e17 f34c26 ffe2b1 120d14 e13c19 ff9763'
].map(s=>s.split(' ').map(rgb))
async function paint(k:number,alt:number,poster=false){
 const w=poster?1800:1248,h=poster?2040:756,pixels=Buffer.alloc(w*h*3)
 const [zen,haze,light,ink,mid,shine]=alt&&k===5?'100f26 497de8 ecf4ff 090b1e 2347ac a2d1ff'.split(' ').map(rgb):palettes[k]
 const seed=31+13*k+alt*234
 const cx=poster?.49:alt?.36:[.67,.61,.47,.68,.43,.55][k],cy=poster?.411:[.43,.34,.49,.4,.39,.48][k]
 const radius=poster?.3:[.105,.248,.143,.213,.187,.317][k]*(alt?.84:1)
 const moon=k===1||k===3||k===5,water=k===2||k===4||k===1&&alt
 const rough=k!==0&&k!==3&&k!==5||alt===1&&k===5
 const stars=Array.from({length:poster?740:240},(_,i)=>[hash(i,seed)*w,hash(i,seed+1)*h*.62,hash(i,seed+2)])
 const heights:number[][]=[]
 const n=water?6:8
 for(let i=0;i<n;i++){
  heights[i]=[]
  for(let j=0;j<w;j++){
   const x=j/w,far=i/(n-1),u=alt?1-x:x
   const slope=sin(u*5.7+i*2+seed)*.08+cos(12*u+seed-i*2.3)*.024
   const stone=fb(3*x+seed,i*5.25,10)
   const height=rough?.39+i*.071+slope*.86+stone*.167+sin(x*3.5+seed+i)*.04
     :.53+far*.44+slope*1.24+sin(u*2.1-2)*.039+stone*(k===5?.027:.009)
   heights[i][j]=height+(poster?.089:0)
  }
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=x/w,v=y/h,dx=(u-cx)*w/h,dy=v-cy,r=sqrt(dx*dx+dy*dy),d=r/radius
  const grain=(hash(x+seed,y)+hash(x,y+323)-1)
  const cloud=fb(u*4+seed,v*9,5)
  const mist=sat((v+.15)*1.14+(.17-r*.34)+cloud*.055)
  let color=blend(zen,haze,pow(mist,k===5?2.7:1.18))
  color=blend(color,light,sat((moon?.19:.33)*exp(-abs(d-1)*1.57)))
  if(d<1.2){
   const z=sqrt(max(0,1-d*d))
   const band=fb(dx*4+dy*11+seed,dy*31,6)
   const edge=exp(-abs(1-d)*90)
   const slope=(alt?-1:1)*dx/radius
   const sun=sat(slope*.69+dy/radius*.71-z*.5)
   let planet=blend(light,shine,.035*(1+band))
   if(moon){
    const t=k===5?.035+pow(sun,3)*.5:pow(sun,.79)*.94
    planet=blend(blend(ink,zen,k===5?.2:.68),shine,sat(t*(1+.14*band)+.09*(cloud+.5)))
    planet=blend(planet,haze,sat((dy/radius+.32)*.82))
    planet=blend(planet,light,sat(edge*(.46+.55*sun)))
   }
   color=blend(color,planet,sm((1-d)*h*radius+.5))
   color=blend(color,light,edge*(moon?.48:.14))
  }
  if(k===1||k===3){
   const t=alt?.42:-.29,xx=dx*cos(t)-dy*sin(t),yy=(dx*sin(t)+dy*cos(t))*(k===1?8:5.7)
   const orbit=sqrt(xx*xx+yy*yy)/radius
   if((yy>0||d>=1)&&orbit>1.17&&orbit<1.99){
    const stripe=sin(orbit*290)+cos(orbit*62)
    color=blend(color,light,sat(.18+.15*stripe+noise(orbit*119,4)*.34)*(orbit>1.73?.49:1))
   }
  }
  for(let i=0;i<n;i++){
   const height=heights[i][x],dep=v-height
   if(dep<0)continue
   const p=i/(n-1),s=heights[i][min(w-1,x+3)]-heights[i][max(0,x-3)]
   const face=fb((u+.23*v)*12+seed,i*4+v*8,5)
   const lumin=rough?sat(.26+s*18+.52*face):sat(.24+sin(9*u+i*2.2+seed)*.27+.14*face)
   const shade=blend(mid,ink,sat((p+.075)**.77))
   const veil=sm(dep*7)*(.49-p*.47)
   color=blend(shade,haze,veil)
   color=blend(color,shine,sat((rough?.19:.32)*lumin*(1-p*.67)*exp(-dep*6)+exp(-dep*280)*(.05+.21*lumin)))
  }
  if(water&&v>.715){
   const rip=fb(u*10+seed,v*490,4)
   const o=(v-.715)/.285,glint=exp(-abs(dx+o*.05*rip)*9)
   color=blend(mid,ink,sat(.24+.7*o-.12*rip))
   color=blend(color,light,sat(.22+.22*rip+.53*glint+.14*cloud-.3*o))
   if(rip>.24&&abs(dx)<radius*.9)color=blend(color,light,.69)
   if(v>.95+.082*sin(u*6+1)+.076*fb(u*3,seed,9))color=blend(ink,mid,sat(.12+.32*rip))
  }
  const vignette=1-.23*((u-.5)**2+(v-.48)**2)
  for(let i=0;i<3;i++)pixels[3*(y*w+x)+i]=max(0,min(255,color[i]*vignette+grain*(poster?14:18)))
 }
 if(moon)for(const [x,y,p] of stars){
  if(((x-w*cx)**2+(y-h*cy)**2)<(radius*h)**2||y>heights[0][floor(x)]*h)continue
  for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)for(let c=0;c<3;c++){
   const offset=((floor(y)+i)*w+floor(x)+j)*3+c
   pixels[offset]=min(255,pixels[offset]+p*213*exp(-(i*i+j*j)/(.19+.96*p**7)))
  }
 }
 const file=join(dir,(poster?'eclipse':k+'-'+alt)+'.webp')
 await sharp(pixels,{raw:{width:w,height:h,channels:3}}).webp({quality:91}).toFile(file)
 console.log(file)
}
await paint(5,0,true)
for(let alt=0;alt<2;alt++)for(let k=0;k<6;k++)await paint(k,alt)
