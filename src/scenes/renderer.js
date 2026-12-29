import {fallRate, particleCount} from "./weatherDrawing.ts"

// Procedural Canvas 2D scenes. Each mount owns its buffers, observers, handlers
// and animation frame. Static scenery is cached until its inputs change.
export function mountScene(world, canvas, initial) {
  const pen = canvas.getContext("2d", {alpha:false});
  if (!pen) throw new Error("Canvas unavailable");
  const lifecycle = new AbortController();
  const {signal} = lifecycle;
  const listen = (target, event, listener) => target.addEventListener(event, listener, {signal});
  const theme = matchMedia("(prefers-color-scheme: dark)");
  let state=initial;
  const back=document.createElement("canvas"), wash=back.getContext("2d");
  const front=document.createElement("canvas"), leaves=front.getContext("2d");
  const tau=Math.PI*2,cos=Math.cos,sin=Math.sin,sqrt=Math.sqrt,pow=Math.pow;
  const clamp=(a,m,n)=>Math.min(n,Math.max(m,a));
  let w=1,h=1,dpr=1,scale=1,night=false,t=0,redraw=0,last=0,ticket=0,onscreen=true,cacheKey="";
  let school=[],specks=[],shooting=[],circles=[],sparkles=[],aim=null,nextComet=1.4;
  let pointer=null,scatter=null,lastRing=-10,feedingPointer=null;
  const approach=(value,want,rate,dt)=>value+(want-value)*(1-Math.exp(-rate*dt));
  const angleBetween=(a,b)=>Math.atan2(sin(a-b),cos(a-b));
  const seed=function(n){return ()=>{n=Math.imul(n,1664525)+1013904223|0;return (n>>>0)/4294967296}};
  function ellipse(c,x,y,rx,ry,a,fill){
    c.fillStyle=fill;c.beginPath();c.ellipse(x,y,rx,ry,a,0,tau);c.fill();
  }
  function ramp(c,x,y,x2,y2,colors){
    const g=c.createLinearGradient(x,y,x2,y2);
    colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col));return g;
  }
  function halo(c,x,y,r,col,alpha=1){
    const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+"00");
    const savedAlpha=c.globalAlpha;c.globalAlpha*=alpha;
    c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);c.globalAlpha=savedAlpha;
  }
  // The water bed and the sky are drawn once per scene, independently of animation.
  const random=seed(70312),grid=Float32Array.from({length:65536},()=>random());
  function noise(x,y){
    let i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j;
    a*=a*(3-2*a);b*=b*(3-2*b);
    let k=(i+256*j)&65535;
    return (grid[k]*(1-a)+grid[(k+1)&65535]*a)*(1-b)+(grid[(k+256)&65535]*(1-a)+grid[(k+257)&65535]*a)*b;
  }
  function cloud(x,y){
    let z=0,amp=.52;
    for(let k=0;k<5;k++){z+=noise(x,y)*amp;let xx=x*1.71-y*1.09;y=x*1.09+y*1.71+17;x=xx+43;amp*=.5}
    return z;
  }
  function vein(x,y){
    let a=5,b=6,xx=Math.floor(x),yy=Math.floor(y);
    for(let px=xx-1;px<=xx+1;px++)for(let py=yy-1;py<=yy+1;py++){
      const key=(px+py*41)&65535;
      const dx=px+grid[key]*.84+.08-x,dy=py+grid[(key+5930)&65535]*.84+.08-y;
      const d=dx*dx+dy*dy;
      if(d<a){b=a;a=d}else if(d<b)b=d;
    }
    const width=(sqrt(b)-sqrt(a));
    return Math.exp(-width*width*530)*.65+Math.exp(-width*width*27)*.35;
  }
  function atmosphere(){
    const landscape=state.scene,pond=landscape==="pond",sky=landscape==="sky";
    const texture=document.createElement("canvas"),g=texture.getContext("2d");
    texture.width=Math.min(800,Math.ceil(w*1.12));texture.height=Math.round(texture.width*h/w);
    const W=texture.width,H=texture.height,im=g.createImageData(W,H),data=im.data;
    const aspect=w/h,grain=seed(28033);
    let off=0;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      let u=x/W,v=y/H,m=u*aspect,n=v;
      const f=cloud(2.95*m+8,3.2*n+2),s=cloud(5*m+2*f+21,4*n+1.4*f+5),dust=(grain()-.5)*5;
      let r=0,gc=0,b=0;
      if(pond){
        const ray=.5+.5*cos(17*(m+v*.45)+6*f);
        const spread=clamp(.99-.47*u-.37*v+.37*(f-.5)+.24*(s-.5)+ray*.036,0,1);
        const bed=vein(10*m+2.3*s+1.2*f,10.7*n+2.8*f+.9*s);
        const light=(14+21*s)*bed*clamp(1.1-1.5*Math.abs(.36-u),.24,1);
        if(night){r=5+30*spread+light*.27;gc=54+93*spread+light*.66;b=65+84*spread+light*.65}
        else{r=24+203*pow(spread,1.3)+light;gc=135+116*spread+light*.76;b=151+84*spread+light*.75+(s-.5)*22}
      }else if(sky){
        const distance=(v-.97+u*.96)+.36*(s-.5)+.055*sin(m*6);
        const wide=Math.exp(-distance*distance*6.4);
        const band=Math.exp(-distance*distance*54)*(.15+2.3*pow(f,3));
        const nebula=wide*(.13+s*.79)*(.6+f);
        const gap=1-.8*Math.exp(-pow(distance+.047+f*.07,2)*1800)*s;
        const mag=clamp(.88-.95*u+(s-.5)*1.45,0,1);
        r=(7+v*21+nebula*(16+mag*85)+band*(68+mag*62))*gap;
        gc=(15+v*24+nebula*(54-mag*46)+band*(93-mag*34))*gap;
        b=(42+v*43+nebula*(93-mag*27)+band*83)*gap;
        if(night){r*=.84;gc*=.9;b*=.89}
      }else{
        const center=Math.exp(-pow(u-.56,2)*5-pow(v-.43,2)*7.1),canopy=clamp(1-v*2.7,0,1);
        const lightRay=cloud(23*m+v*9.6,3+v*.1);
        const a=center*(.67+f*.36+s*.36+lightRay*.4)*(1-.62*canopy);
        r=5+a*47;gc=29+a*116;b=39+a*79;
        if(night){r*=.84;gc*=.88;b*=.97}
      }
      data[off++]=r+dust;data[off++]=gc+dust;data[off++]=b+dust;data[off++]=255;
    }
    g.putImageData(im,0,0);wash.drawImage(texture,0,0,w,h);
  }
  function lily(x,y,r,angle,tone){
    const c=leaves;c.save();c.translate(x,y);c.rotate(angle);c.scale(1,.86);
    const rnd=seed(Math.round(r*313)),start=.22,end=tau-.23;
    const outline=new Path2D();outline.moveTo(r*.06,0);
    for(let i=0;i<=126;i++){
      const a=start+(end-start)*i/126,rr=r*(.98+.018*cos(11*a)+.025*sin(5*a+2)+rnd()*.017);
      outline.lineTo(rr*cos(a),rr*sin(a));
    }
    outline.closePath();
    c.save();c.translate(3,7);c.shadowBlur=10;c.shadowColor="#032f3580";c.fillStyle="#0b414657";c.fill(outline);c.restore();
    const palette=night?[["#659771","#2b6f58","#0b4844"],["#508b71","#156257","#0f4543"],["#86a85e","#3e7d52","#205e4c"]]:
      [["#bad989","#58a778","#278775"],["#92c694","#3d997a","#186c64"],["#d3e887","#7bbd72","#489975"]];
    const fill=c.createRadialGradient(-r*.5,-r*.47,0,0,0,r*1.27);
    palette[tone].forEach((col,j)=>fill.addColorStop(j/2,col));c.fillStyle=fill;c.fill(outline);
    c.strokeStyle="#eaf9bd70";c.lineWidth=.9;c.stroke(outline);c.clip(outline);
    for(let k=0;k<22;k++){
      const a=.1+k*tau/22,dx=cos(a),dy=sin(a);
      c.strokeStyle=k%2?"#ddffcc55":"#f8ffc663";c.lineWidth=k%2?.46:.84;
      c.beginPath();c.moveTo(r*.05,0);c.quadraticCurveTo(r*.45*dx,r*.42*dy+r*.07,r*dx,r*dy);c.stroke();
      for(let j=0;j<4;j++){
        const d=.27+j*.13;c.strokeStyle="#f3ffd62d";c.lineWidth=.55;c.beginPath();
        c.moveTo(dx*d*r,dy*d*r+.03*r);c.lineTo(cos(a+.13)*r*(d+.13),sin(a+.13)*r*(d+.13));c.stroke();
      }
    }
    halo(c,0,0,r*.26,"#c8ea96b0");
    for(let k=0;k<4;k++){
      const dx=r*(rnd()-.5)*1.1,dy=r*(rnd()-.6)*1.1,s=r*(.018+.043*rnd());
      ellipse(c,dx+.7,dy+1,s*1.12,s,0,"#0b5f5460");ellipse(c,dx,dy,s,s*.82,0,"#e9ffe45c");
      ellipse(c,dx-.27*s,dy-.25*s,s*.52,s*.35,0,"#ffffffbe");
    }
    c.restore();
  }
  function lotus(x,y,s){
    const c=leaves;c.save();c.translate(x,y);c.scale(s,s*.91);
    halo(c,2,5,33,"#092738b0");
    for(let j=0;j<3;j++)for(let k=0;k<10;k++){
      c.save();c.rotate(k*tau/10+j*.32);
      const l=27-j*6+sin(k*5)*1.8,half=8-j*1.1;
      c.beginPath();c.moveTo(0,3);c.bezierCurveTo(-half,-3,-half,-l*.53,0,-l);c.bezierCurveTo(half,-l*.48,half,-1,0,3);
      c.fillStyle=ramp(c,0,0,0,-l,["#f3ad93","#fff8de","#ffe6ec",j===0?"#fd9aaf":"#ffc0d5"]);c.fill();
      c.strokeStyle="#bf586845";c.lineWidth=.6;c.stroke();c.restore();
    }
    ellipse(c,0,0,5,5,0,"#e78b30");for(let i=0;i<16;i++)ellipse(c,cos(i*.9)*sqrt(i)*1.1,sin(i*.9)*sqrt(i)*1.1,1,1,0,"#ffe788");
    c.restore();
  }
  function waterGarden(){
    const f=scale;
    lily(11*f,h-29*f,60*f,-.62,1);
    lily(93*f,h+8*f,44*f,-1.96,0);
    lily(12*f,h-111*f,32*f,-.18,2);
    lily(84*f,h-54*f,26*f,-.87,1);
    lotus(48*f,h-59*f,1.03*f);
    lily(w+13*f,106*f,48*f,2.46,1);
    lily(w-52*f,132*f,28*f,2.87,0);
    lily(w-7*f,173*f,19*f,3.5,2);
    if(w>540)lotus(w-27*f,124*f,.71*f);
    const rnd=seed(133);
    for(let i=0;i<56;i++){
      const x=rnd()*w,y=rnd()*h;
      if((x<w*.55&&y>h*.62)||(x>w*.7&&y<h*.46)){
        const r=(1+rnd()*3)*scale;ellipse(leaves,x,y,r,r*.44,rnd()*tau,i%3?"#fff5d9cb":"#ffc3bfb3");
      }
    }
  }
  function jewel(c,x,y,s,a){
    c.save();c.translate(x,y);c.globalAlpha=a;
    halo(c,0,0,s*6,"#95cfffaa");
    c.beginPath();c.moveTo(0,-s*3);c.quadraticCurveTo(.1*s,-.1*s,s*2.4,0);c.quadraticCurveTo(.1*s,.1*s,0,s*3);c.quadraticCurveTo(-.1*s,.1*s,-s*2.4,0);c.quadraticCurveTo(-.1*s,-.1*s,0,-s*3);
    c.fillStyle="#f0faff";c.fill();c.restore();
  }
  function mountains(c,altitude,amplitude,color,n){
    c.fillStyle=color;c.beginPath();c.moveTo(-1,h+1);
    for(let x=0;x<w+5;x+=2){
      const y=h*(altitude+amplitude*(cloud(x/w*4,n+21)-.5));
      c.lineTo(x,y);
    }
    c.lineTo(w+2,h+2);c.closePath();c.fill();
  }
  function heavens(){
    let rnd=seed(94701);
    const c=wash;
    for(let i=0;i<Math.floor(w*h*.007);i++){
      const x=rnd()*w,y=i%3?rnd()*h:(.98-x/w*.97+(rnd()+rnd()-1)*.34)*h;
      const r=.21+pow(rnd(),4)*.66;
      c.globalAlpha=.15+rnd()*.7;ellipse(c,x,y,r,r,0,i%7===0?"#ffdfa1":i%5===0?"#a1dcff":"#f3f7ff");
    }
    c.globalAlpha=1;
    const x=w*(w<540?.835:.808),y=h*(w<540?.37:.323),r=40*scale;
    halo(c,x,y,r*3.25,"#8fcaff54");
    const moon=document.createElement('canvas');moon.width=moon.height=220;const m=moon.getContext("2d");
    ellipse(m,110,110,102,102,0,ramp(m,30,10,110,206,["#fffbdb","#dbedff","#88b9ff"]));
    for(let i=0;i<490;i++){
      const a=rnd()*tau,d=99*sqrt(rnd());ellipse(m,110+cos(a)*d,110+sin(a)*d,1+3*rnd(),1+3*rnd(),a,"#4579a718");
    }
    m.globalCompositeOperation="destination-out";ellipse(m,145,79,104,104,0,"#010101");
    c.drawImage(moon,x-r,y-r,r*2,r*2);
    mountains(c,.876,.29,"#172747",67);mountains(c,.917,.24,"#101d39",4);mountains(c,.975,.2,"#0c1429",10);
  }
  // Original forest retained as an independent viewing choice.
  function forest(){
    const c=wash,rnd=seed(3331);
    function fir(x,y,l,wide,col){
      c.save();c.translate(x,y);c.scale(wide,l);c.fillStyle=col;
      c.beginPath();c.moveTo(-.055,0);c.lineTo(0,-1);c.lineTo(.055,0);c.fill();
      for(const side of [-1,1]){
        c.beginPath();c.moveTo(0,-1);
        for(let k=0;k<38;k++){
          const u=k/38,dx=side*(.08+u*.84)*(.65+.37*rnd());
          c.lineTo(dx,u*.84-.97+rnd()*.06);c.lineTo(dx*.61,u*.84-.983+rnd()*.04);
        }
        c.lineTo(0,-.1);c.fill();
      }
      c.restore();
    }
    for(let layer=0;layer<4;layer++){
      const color=["#326b64","#21544f","#143f40","#0b3035"][layer];
      c.globalAlpha=.42+layer*.14;
      for(let i=0;i<70;i++){
        const x=rnd()*w,d=Math.abs(x/w-.57);
        const base=h*(.58+.065*layer+.08*sin(x/w*7+.4*layer));
        const tall=h*(.115+(.2+d*1.27)*rnd())*(.4+.15*layer);
        fir(x,base,tall,tall*.17,color);
      }
    }
    c.globalAlpha=1;
    halo(c,.59*w,.51*h,h*.47,"#cbffd56b");
    c.fillStyle=ramp(c,0,.59*h,0,h,["#3e8277","#145154","#082d39","#04242f"]);
    c.fillRect(0,h*.63,w,h*.37);
    for(let i=0;i<720;i++){
      const x=rnd()*w,y=h*(.63+.37*rnd()),a=Math.exp(-pow((x/w-.55)*4,2));
      c.globalAlpha=.08+a*rnd()*.32;
      c.fillStyle=i%4?"#a5dfc0":"#97c7d7";c.fillRect(x,y,rnd()*42*scale,.4+rnd());
    }
    c.globalAlpha=1;
    for(const edge of [0,1]){
      for(let i=0;i<11;i++){
        const x=edge?w*(.81+.25*rnd()):w*(-.04+.26*rnd());
        const foot=(.72+rnd()*.3)*h,angle=(rnd()-.5)*.18;
        const r=scale*(4+(i%4)*5),col=i%3?"#0b3535":"#06272b";
        c.fillStyle=col;c.beginPath();c.moveTo(x-r*1.25,foot);c.lineTo(x+angle*h-r*.42,-1);
        c.lineTo(x+angle*h+r*.44,-1);c.lineTo(x+r,foot);c.fill();
        for(let k=0;k<7;k++){
          const x1=x+angle*h*.64,y1=h*rnd()*.53;
          const x2=x1+(rnd()-.5)*w*.38,y2=y1-h*(.06+rnd()*.25);
          c.strokeStyle=col;c.lineWidth=1+r*.18;c.beginPath();c.moveTo(x1,y1);c.quadraticCurveTo((x1+x2)/2,y1-13,x2,y2);c.stroke();
          for(let z=0;z<35;z++){
            const a=rnd()*tau,d=rnd()*48*scale;c.globalAlpha=.48+rnd()*.4;
            ellipse(c,x2+d*cos(a),y2+d*sin(a)*.55,(6+rnd()*14)*scale,(4+rnd()*11)*scale,-.2,col);
          }
          c.globalAlpha=1;
        }
      }
    }
    for(let i=0;i<98;i++){
      const x=i*w/97,lr=(8+14*rnd())*scale,th=Math.abs(.54-x/w);
      const y=h*.632+scale*(.28+th)*6;
      ellipse(c,x,y,lr,lr*(.19+th*.55),0,i%3?"#174845":"#1b524d");
      c.fillStyle="#97ebbc53";c.fillRect(x-lr*.44,y+lr*(.18+th*.5),lr*.88,.78);
    }
    for(let side of [0,1]){
      const edge=side?w:0,dir=side?-1:1;
      c.fillStyle="#0b302e";c.beginPath();c.moveTo(edge,h*.61);c.bezierCurveTo(edge+dir*w*.16,h*.68,edge+dir*w*.59,h*.81,edge+dir*w*.37,h);c.lineTo(edge,h);c.fill();
      for(let i=0;i<115;i++){
        const u=rnd()*.7,a=1-u,b=a*a;
        const x=edge+dir*w*(3*b*u*.16+3*a*u*u*.59+u*u*u*.37),y=h*(a*b*.61+3*b*u*.68+3*a*u*u*.81+u*u*u);
        const height=(.19+.86*rnd())*(1-u)*46*scale,lean=(rnd()-.47)*18;
        c.fillStyle=i%4?"#0c3330":"#124038";c.beginPath();c.moveTo(x-2,y+4);c.quadraticCurveTo(x+lean*.4,y-height*.6,x+lean,y-height);c.quadraticCurveTo(x+lean*.6+4,y-height*.46,x+3,y+5);c.fill();
      }
    }
    for(let i=0;i<310;i++){
      const x=rnd()*w,y=h+9-sin(i*3)*8-sqrt(Math.abs(x/w-.53))*46,dx=(rnd()-.5)*58;
      const d=(.15+Math.abs(x/w-.5))*h*(.09+rnd()*.33);
      c.fillStyle=i%3?"#082726":"#0b3932";c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+dx*.36,y-d*.67,x+dx,y-d);
      c.quadraticCurveTo(x+dx*.34+5,y-d*.59,x+5,y+4);c.fill();
    }
    mountains(c,.999,.11,"#062322",23);
  }
  // Moonlit creek. Build only the still scenery here. The river reflections
  // sample the tree line above them at the same horizontal coordinate.
  function glade(){
    const c=wash,r=seed(377621),z=scale,mobile=w<480&&w<h;
    const horizon=h*(mobile?.59:.621),focus=w*(mobile?.607:.548),moonX=w*(mobile?.586:.529),moonY=h*(mobile?.274:.225);
    c.fillStyle=ramp(c,0,0,0,horizon,night?["#04172e","#0f4661","#297e86","#77b9a5"]:["#08203a","#16556d","#469997","#b1d69e"]);
    c.fillRect(0,0,w,h);
    halo(c,focus,horizon*.9,h*.6,"#8be9cb8b");
    halo(c,moonX,moonY,155*z,"#7dd5ffa2");halo(c,moonX,moonY,65*z,"#bffffdbc");
    const moon=20*z;
    ellipse(c,moonX,moonY,moon,moon,0,ramp(c,moonX,moonY-moon,moonX,moonY+moon,["#fffce2","#c5fffd"]));
    for(let k=0;k<54;k++){
      const a=r()*tau,d=r()*.85*moon,s=r()*2.3;
      ellipse(c,moonX+d*cos(a),moonY+d*sin(a),s,s*.67,a,"#6cbddd32");
    }
    for(let k=0;k<360;k++){
      const x=r()*w,y=r()*horizon*.84;
      c.globalAlpha=.09+.64*r();ellipse(c,x,y,.24+.59*r(),.23+.38*r(),0,"#d7faff");
    }
    c.globalAlpha=1;
    // Layered silhouettes with feathered boughs and valley mist.
    function pine(x,y,l,width,col){
      c.fillStyle=col;c.beginPath();c.moveTo(x,y-l);
      for(let k=0;k<28;k++){
        const u=k/28,ex=x-u*width*(.66+.63*r()),by=y-l+u*l;
        c.lineTo(ex,by);c.lineTo(ex+u*width*(.23+.39*r()),by-l*.038);
      }
      c.lineTo(x,y);
      for(let k=27;k>=0;k--){
        const u=k/28,ex=x+u*width*(.59+.61*r()),by=y-l+u*l;
        c.lineTo(ex+u*width*(.14-.39*r()),by);c.lineTo(ex-u*width*.57,by-l*.096);
      }
      c.closePath();c.fill();
    }
    const colors=["#47888da1","#2a6d78c6","#155864db","#0e4450f5","#0b3441"];
    for(let j=0;j<5;j++){
      const base=horizon*(.68+.073*j);
      const ridge=x=>base-horizon*(.65*Math.abs(x-focus)/w+.14*(cloud(x/w*5,17.87*j)-.54)+.045*sin(x*7/w+j*4.9));
      const col=colors[j];
      c.fillStyle=col;c.beginPath();c.moveTo(0,horizon+2);
      for(let x=0;x<w+5;x+=4)c.lineTo(x,ridge(x));c.lineTo(w,horizon+2);c.fill();
      for(let k=0;k<175;k++){
        const x=w*r(),y=ridge(x)+z*3,d=Math.abs(x-focus)/w;
        const height=(5+(13+j*8)*(1+d*8)*r()**1.7)*z;
        pine(x,y,height,height*(.089+r()*.13),col);
      }
      if(j<4){
        const fogY=base-horizon*.32;
        c.fillStyle=ramp(c,0,fogY,0,base,["#98ece600","#6ad3d822","#8be6c960"]);
        c.fillRect(0,fogY,w,horizon-fogY+1);
      }
    }
    halo(c,focus,horizon*.88,z*176,"#a8fbc565");
    // Broken moonbeams through the canopy.
    c.save();c.globalCompositeOperation="screen";
    for(let i=0;i<33;i++){
      const edge=(r()-.5)*w*.27,start=moonX+edge,base=start-horizon*(.43-edge/w*.62);
      const width=z*(.24+pow(r(),2.6)*33);
      c.globalAlpha=.14+r()*.38;c.fillStyle=ramp(c,start,0,base,horizon,["#a6ffe200","#a6ffe228","#b5ffd536","#e7ffc400"]);
      c.beginPath();c.moveTo(start,0);c.lineTo(start+width*.33,0);c.lineTo(base+width*2,horizon);c.lineTo(base-width*.5,horizon);c.closePath();c.fill();
    }
    c.restore();
    // Overhanging alder boughs: narrow branches, leaf sprays and vines.
    function spray(x,y,l,size,tone,lit,leaves){
      for(let k=0;k<leaves;k++){
        const a=r()*tau,d=l*sqrt(r()),dx=x+cos(a)*d,dy=y+sin(a)*d*.46;
        const len=(.28+r()*.9)*size;
        ellipse(c,dx,dy,len,len*(.27+.21*r()),a+.4,r()<.14?lit:tone);
      }
    }
    function branch(x,y,angle,len,base,level,dir){
      const bend=(r()-.54)*.4,tipX=x+dir*len*cos(angle+bend),tipY=y+len*sin(angle+bend);
      const mx=x+dir*len*.57*cos(angle-bend),my=y+len*.57*sin(angle-bend);
      const tone=level>1?"#051e2b":"#082939";
      c.fillStyle=tone;c.beginPath();c.moveTo(x,y+base);
      c.quadraticCurveTo(mx,my+base*.65,tipX,tipY+base*.37);c.lineTo(tipX,tipY-base*.4);
      c.quadraticCurveTo(mx,my-base,x,y-base);c.closePath();c.fill();
      if(level>0){
        branch(tipX,tipY,angle+.45*r(),len*(.46+.3*r()),base*.51,level-1,dir);
        branch(mx,my,angle-.63*r(),len*(.53+.36*r()),base*.56,level-1,dir);
      }else{
        spray(tipX,tipY,z*32,11*z,"#062b31","#135254",42);
        spray(tipX,tipY-z*11,z*48,16*z,"#061e2b","#0b3d48",32);
        if(r()<.39){
          let px=tipX,py=tipY;const n=5+Math.floor(9*r());
          for(let i=0;i<n;i++){
            const xx=px+sin(.68*i+x)*2*z,yy=py+6.1*z;
            c.strokeStyle="#0d4148";c.lineWidth=.85;c.beginPath();c.moveTo(px,py);c.lineTo(xx,yy);c.stroke();
            if(i%2===0)ellipse(c,xx+2.7*z,yy,4.6*z,1.82*z,.72,"#12555a");
            else ellipse(c,xx-1.9*z,yy,4*z,1.7*z,-.85,"#0a373c");
            px=xx;py=yy;
          }
        }
      }
    }
    for(const side of [0,1]){
      const d=side?-1:1,p=side?w:0;
      for(let j=0;j<11;j++){
        const u=r()*(mobile?.124:.225),x=p+d*u*w,reach=(.05+r()*.13)*Math.min(h,w*.68),foot=horizon*(.95+.05*r());
        const width=(.007+r()*.009)*w;
        c.fillStyle=j%2?"#092e3cc9":"#073544dc";
        c.beginPath();c.moveTo(x-width,foot);c.bezierCurveTo(x,foot*.68,x+d*reach,foot*.32,x+d*reach-width*.3,0);
        c.lineTo(x+d*reach+width*.24,0);c.bezierCurveTo(x+d*reach+width,foot*.42,x+width*.73,foot*.84,x+width,foot);c.closePath();c.fill();
      }
      const x=p+d*w*(side?.056:.075),foot=horizon*1.02,sz=Math.min(h*.085,w*.067);
      c.fillStyle=ramp(c,x-sz*d,0,x+sz*d,0,["#021422","#041a25","#073440"]);
      c.beginPath();c.moveTo(x-2*sz*d,foot);
      c.bezierCurveTo(x,foot*.83,x-2.4*sz*d,foot*.37,x+sz*d*.34,-18);
      c.lineTo(x+sz*1.72*d,-18);c.bezierCurveTo(x+sz*d*.24,foot*.31,x+sz*d*.33,foot*.83,x+1.79*sz*d,foot);c.closePath();c.fill();
      for(let j=0;j<18;j++){
        const a=x+(r()-.5)*sz*d;
        c.lineWidth=.67+r()*1.54;c.strokeStyle=j%5?"#20585655":"#07212f89";
        c.beginPath();c.moveTo(a+r()*sz*d,foot);c.bezierCurveTo(a,foot*.84,a-sz*.71*d,foot*.31,a+sz*d,0);c.stroke();
      }
      const canopy=w*(w>h*1.24?.684:.875);
      branch(x,foot*.58,-.71,canopy*(mobile?.075:.169),sz*.47,3,d);
      branch(x,foot*.31,-.52,canopy*(mobile?.147:.181),sz*.38,3,d);
      branch(x+sz*d,foot*.16,-.24,canopy*(side?.143:.193),sz*.39,3,d);
      for(let j=0;j<41;j++){
        const pos=r()*(side?.32:.46);
        spray(p+d*w*pos,h*(.18-1.3*pos)*r(),39*z,13*z,"#051f2a","#0e4346",23);
      }
    }
    for(let j=0;j<620;j++){
      const x=r()*w,a=Math.abs(x-focus)/w,d=1+a*6,len=(1+9*r())*d*z;
      const y=horizon-len*.23*(.15+r());
      ellipse(c,x,y,len,len*.35,-.062,r()<.5?"#103e42":"#114a4c");
      ellipse(c,x,y-len*.18,len*.82,len*.16,-.05,r()<.42?"#2f6d56":"#18584b");
    }
    // Mirror the forest once, scattering the image into narrow ribbons.
    const lakeDepth=h-horizon;
    c.fillStyle=ramp(c,0,horizon,0,h,["#0a625f","#104458","#061c2c"]);c.fillRect(0,horizon,w,lakeDepth);
    const mirror=document.createElement("canvas");mirror.width=back.width;mirror.height=Math.ceil(horizon*dpr);
    mirror.getContext("2d").drawImage(back,0,0);
    for(let i=0;i<lakeDepth;i++){
      const u=i/lakeDepth,dx=z*(r()-.5)*(4+38*u);
      c.globalAlpha=.72-.49*u;
      const row=Math.round((horizon-3-i*1.23-r()*10*u)*dpr);
      c.drawImage(mirror,0,Math.max(0,row),mirror.width,Math.ceil(dpr),dx-9,horizon+i,w+18,1.2);
    }
    c.globalAlpha=1;
    for(let j=0;j<1250;j++){
      const y=r()**1.56,x=r()*w,l=z*(.4+r()*(6+32*y));
      const light=Math.exp(-pow((x-focus)/(w*.16),2));
      c.globalAlpha=(.29+.65*light)*Math.pow(r(),1.41);
      c.fillStyle=j%4?"#90fff164":"#ecffd689";c.fillRect(x,horizon+y*lakeDepth,l,.3+.81*r());
    }
    c.globalAlpha=1;
    // Irregular mossy banks and ferns in the immediate foreground.
    function fern(x,y,angle,l,tone){
      const dir=cos(angle),high=sin(angle);
      let lastX=x,lastY=y;
      c.strokeStyle=tone;c.lineWidth=1.28*z;
      for(let k=1;k<=14;k++){
        const u=k/14,xx=x+u*dir*l,yy=y-l*(high*u+.23*sin(u*Math.PI));
        c.beginPath();c.moveTo(lastX,lastY);c.lineTo(xx,yy);c.stroke();
        const a=Math.atan2(yy-lastY,xx-lastX);
        for(const s of [-1,1]){
          const sz=l*.116*(.46+.57*sin(u*3.74))*r()*.45+l*.076*(1-u*.75);
          const turn=a+s*(1.2-.64*u);
          ellipse(c,xx+sz*.83*cos(turn),yy+sz*.83*sin(turn),sz,sz*.268,turn,tone);
        }
        lastX=xx;lastY=yy;
      }
    }
    for(const side of [0,1]){
      const d=side?-1:1,p=side?w:0;
      const edge=u=>horizon+lakeDepth*(.065+.48*u+.59*u*u+.026*sin(23*u+side));
      const wide=w*(side?.44:.37);
      c.beginPath();c.moveTo(p,h);
      for(let j=0;j<=60;j++)c.lineTo(p+d*wide*j/60,edge(j/60));
      c.closePath();c.fillStyle=ramp(c,0,horizon,0,h,["#125052","#052f39","#021625"]);c.fill();
      for(let j=0;j<118;j++){
        const u=r(),x=p+d*wide*u,y=edge(u),rad=z*(3+r()*18);
        ellipse(c,x,y,rad,.54*rad,u*d*.36,"#092832");
        ellipse(c,x,y-.19*rad,rad*.94,.36*rad,u*d*.36,j%3?"#185453":"#226b59");
        ellipse(c,x,y-.32*rad,rad*.68,.18*rad,u*d*.36,"#6eaf6972");
      }
      for(let j=0;j<330;j++){
        const u=r(),x=p+d*wide*u,y=edge(u)+r()*h*.2;
        const length=z*(3+58*r()*r()),reach=d*(r()-.34)*length;
        c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x,y-length*.6,x+reach,y-length);
        c.quadraticCurveTo(x+1,y-length*.33,x+3*z,y);c.closePath();
        c.fillStyle=j%4?"#104644":"#317051";c.fill();
      }
      for(let j=0;j<26;j++){
        const u=r()*.94;
        fern(p+d*wide*u,h+z*(12+r()*31),.43+2.28*r(),z*(35+94*r()),j%4?"#062831":"#0b413d");
      }
    }
    const vign=c.createRadialGradient(focus,.49*h,0,focus,.49*h,Math.max(w*.64,h*.69));
    vign.addColorStop(0,"#07162b00");vign.addColorStop(.49,"#0312260c");vign.addColorStop(1,"#020b20a4");
    c.fillStyle=vign;c.fillRect(0,0,w,h);
  }
  // A separate, generated terrain. Ridgelines, firs and light cast on the
  // lake share the same horizon. Snow and dusk can be used independently.
  function shoreline(){
    return {bank:h*(w<815?.597:.642),cabin:w*(w<=420?.548:w<580?.685:.714),z:scale*(w<=420?1.13:1)};
  }
  function lake(){
    const c=wash,rnd=seed(5716),cold=state.winter,dusk=state.sunset;
    const {bank,cabin,z}=shoreline(),sun=w*(w<=420?.866:w<580?.69:.547);
    const twilight=dusk?["#382e66","#975775","#f9a677","#ffdc94"]:cold?
      ["#192f53","#426389","#8bafcc","#d2dbe7"]:["#112941","#304c66","#627c8c","#a5b8b7"];
    c.fillStyle=ramp(c,0,0,0,bank,twilight);c.fillRect(0,0,w,h);
    for(let i=0;i<220;i++){
      const x=rnd()*w,y=rnd()*bank*.85;
      c.globalAlpha=.065+rnd()*.11;ellipse(c,x,y,.3+rnd()*.7,.68,0,"#fffede");
    }
    c.globalAlpha=1;
    const ym=h*(w<=420?.288:dusk?.327:.245),rm=(dusk?38:24)*z;
    halo(c,sun,ym,z*158,dusk?"#ffbf7e99":"#bbdcff65");
    halo(c,sun,ym,z*66,dusk?"#ffce83be":"#d9eaff70");
    ellipse(c,sun,ym,rm,rm,0,dusk?"#fff1c5":cold?"#ecf7ff":"#cadbe1c4");
    for(let l=0;l<8;l++){
      const y0=bank*(.13+rnd()*.63);
      c.beginPath();c.moveTo(0,y0);
      for(let x=0;x<=w+3;x+=3)c.lineTo(x,y0+cloud(x/(85*z),13+l)*37*z);
      c.lineTo(w,y0+61*z);c.lineTo(0,y0+61*z);c.closePath();
      c.fillStyle=ramp(c,0,y0+11*z,0,y0+60*z,[dusk?"#ffd2b546":cold?"#c5daf339":"#223b5468","#a1b7c100"]);c.fill();
    }
    function fir(x,y,height,tone,snow){
      const width=height*(.108+rnd()*.105);
      c.fillStyle=tone;c.fillRect(x-width*.066,y-height,width*.123,height);
      if(height>46*z){
        const lean=width*.19*(rnd()-.5);
        c.beginPath();c.moveTo(x+lean,y-height);c.lineTo(x+width*.62,y-.13*height);
        c.lineTo(x-width*.6,y-.13*height);c.closePath();c.fill();
        const n=height>120?31:21;
        for(let j=1;j<=n;j++)for(let side of [-1,1]){
          const u=(j-.42*rnd())/n,bx=x+lean*(1-u),by=y+height*(u*.89-1);
          const reach=width*side*(.03+pow(u,.84))*(.61+.57*rnd());
          const length=height*(.053+.076*u)*(.65+rnd()*.65);
          const ex=bx+reach,ey=by+length;
          c.fillStyle=tone;c.beginPath();c.moveTo(bx,by);
          c.quadraticCurveTo(bx+.39*reach,ey-length*.27,ex,ey);
          for(let k=0;k<8;k++){
            const s=1-k*.119;
            c.lineTo(bx+reach*(s-.13),ey-length*(1-s)*.57);
            c.lineTo(bx+reach*(s-.07+.11*rnd()),ey+length*(.47*rnd()-.55*(1-s)));
          }
          c.lineTo(bx,by+length*.52);c.closePath();c.fill();
          if(snow&&j%3!==1){
            c.fillStyle=snow;
            c.beginPath();c.moveTo(bx,by);
            for(let k=1;k<9;k++){
              const s=k/8;
              c.lineTo(bx+reach*s,by+length*(s*(1.51-.54*s)-rnd()*.13));
            }
            c.quadraticCurveTo(bx+.39*reach,ey+length*.11,bx,by);c.fill();
          }
        }
        return;
      }
      for(let side of [-1,1]){
        const n=height>45?19:8;
        for(let j=1;j<=n;j++){
          const u=j/n,ex=x+side*(.035+.965*u)*width*(.6+.65*rnd()),by=y+height*(u*.91-1),dy=height*(.11+.14*u)*(.54+.4*rnd());
          c.fillStyle=tone;c.beginPath();c.moveTo(x,by-dy);
          c.lineTo(ex,by);c.lineTo(x+(ex-x)*.44,by-.04*height);c.lineTo(x+(ex-x)*.77,by+.023*height);
          c.lineTo(x,by-.02*height);c.fill();
          if(snow&&j%2){
            c.fillStyle=snow;c.beginPath();c.moveTo(x,by-dy);
            c.lineTo(ex,by);c.lineTo(x+.43*(ex-x),by-dy*.34);c.lineTo(x,by-dy*.65);c.fill();
          }
        }
      }
    }
    const ridges=dusk?["#aa7383","#89617f","#5b5171","#383956"]:cold?
      ["#8fa7c2","#617e9e","#405d7e","#26455f"]:["#627888","#4a6478","#304962","#21394e"];
    for(let j=0;j<4;j++){
      const altitude=u=>bank*(.49+.13*j+.15*Math.sin(u*5.3+2*j)+.29*(cloud(4.2*u,65+j*11)-.5)+.16*(1-4*(u-.55)**2));
      c.beginPath();c.moveTo(0,bank);
      for(let x=0;x<w+2;x+=1.5)c.lineTo(x,altitude(x/w));
      c.lineTo(w,bank);c.closePath();c.fillStyle=ridges[j];c.fill();
      if(j>0){
        for(let i=0;i<w*.36;i++){
          const x=rnd()*w,y=altitude(x/w);
          fir(x,y+2,(1+j*j*2*rnd())*z+3,ridges[j],null);
        }
      }
      c.fillStyle=ramp(c,0,bank*(.46+j*.102),0,bank,["#bfcedf00",dusk?"#ffc4a146":"#d9edf154"]);c.fillRect(0,bank*.35,w,bank*.65);
    }
    const shore=x=>bank-(.19*Math.exp(-pow((x/w-.04)/.27,2))+.071*Math.exp(-pow((x-cabin)/(.22*w),2))+.024*noise(x/30,2))*h;
    c.fillStyle="#102b41";c.beginPath();c.moveTo(0,bank);
    for(let x=0;x<=w+2;x+=2)c.lineTo(x,shore(x));
    c.lineTo(w,bank);c.closePath();c.fill();
    for(let i=0;i<310;i++){
      const x=rnd()*w,u=x/w,high=pow(Math.abs(u-.51)*1.9,1.4);
      const size=z*(7+(22+190*high)*rnd());
      fir(x,shore(x)+4,size,i%3?"#1b354a":"#25465b",cold?"#9eb8cf73":null);
    }
    c.save();c.translate(cabin,bank-17*z);c.scale(z,z);
    const snow=cold?"#e0ecf7":"#485660";
    c.fillStyle=ramp(c,0,-10,0,21,cold?["#b8cadc","#7795b9","#244661"]:["#264554","#173840","#0a212c"]);
    c.beginPath();c.moveTo(-169,16);c.bezierCurveTo(-128,7,-103,5,-74,3);
    c.bezierCurveTo(-43,0,26,-4,64,-3);c.quadraticCurveTo(130,0,177,17);c.fill();
    for(let j=0;j<145;j++){
      const x=(rnd()-.5)*246;
      c.fillStyle=rnd()<.5?"#f2fbff32":"#0c1a3d26";
      c.fillRect(x,4+(.27+.73*rnd())*(11-.064*Math.abs(x))+.044*Math.abs(x),1+rnd()*6,.45+rnd());
    }
    c.fillStyle="#1b293a";c.fillRect(-41,-34,83,36);
    c.fillStyle="#553a34";c.fillRect(-41,-34,39,36);
    c.fillStyle="#352d36";c.fillRect(23,-60,8,31);
    c.fillStyle="#302533";c.beginPath();c.moveTo(-49,-31);c.lineTo(-21,-59);c.lineTo(27,-59);
    c.lineTo(52,-31);c.closePath();c.fill();
    c.fillStyle=snow;c.beginPath();c.moveTo(-52,-30);c.lineTo(-22,-64);c.lineTo(28,-64);c.lineTo(54,-33);
    c.lineTo(4,-33);c.lineTo(-21,-56);c.closePath();c.fill();
    c.fillStyle="#623c31";c.beginPath();c.moveTo(-42,-30);c.lineTo(-21,-54);c.lineTo(-1,-30);c.closePath();c.fill();
    c.fillStyle="#332d37";
    for(let j=0;j<8;j++)c.fillRect(-41,-31+j*4,83,1);
    for(const x of [-31,-14,10,27]){
      const y=-19+(x>0?1:0);
      halo(c,x,y,27,"#ff903657");c.fillStyle="#ffaf50";c.fillRect(x-5,y-7,10,15);
      c.fillStyle="#fff2a3";c.fillRect(x-4,y-5,8,11);c.fillStyle="#6a3726";c.fillRect(x-.6,y-7,1.2,15);c.fillRect(x-5,y,10,1.2);
    }
    c.fillStyle="#ffe39a";c.fillRect(-24,-42,6,8);halo(c,-21,-37,19,"#ffc04b73");
    c.fillStyle="#774430";c.fillRect(-7.5,-25,11,26);
    c.fillStyle="#e99249";c.fillRect(-6,-24,8,13);
    c.fillStyle="#ffe29b";c.fillRect(-4,-22,4,9);
    c.fillStyle="#292738";c.fillRect(-9,0,14,2);c.fillRect(-10,3,16,1);
    for(let i=0;i<19;i++){
      const x=-87+i*8;
      const y=10+2*sin(x*.052);
      if(x>-19&&x<5)continue;
      c.fillStyle="#393339";c.fillRect(x,y-7,1.56,7.5);
      c.fillRect(x,y-5,9,1.12);c.fillRect(x,y-3,9,.9);
      if(cold){c.fillStyle=snow;c.fillRect(x,y-8,1.56,.82);c.fillRect(x,y-5.6,9,.68)}
    }
    for(const x of [-92,75]){
      c.fillStyle="#412e2a";c.fillRect(x,0,1.7,11);c.fillRect(x-1,-2,4,4);
      halo(c,x+1,1,13,"#ff964a97");ellipse(c,x+1,.1,1.55,1.88,0,"#ffe0a1");
    }
    halo(c,-2,1,73,"#ffbb673b");c.restore();
    // Draw small horizontal strips of the actual landscape to keep reflections aligned.
    c.fillStyle=ramp(c,0,bank,0,h,[dusk?"#7e5466":"#466786","#152c48","#081827"]);
    c.fillRect(0,bank,w,h-bank);
    for(let y=0;y<h-bank;y++){
      const a=y/(h-bank);
      c.globalAlpha=.65-.47*a;
      const offset=(2+21*a)*(rnd()-.5)*z;
      c.drawImage(back,0,Math.max(0,(bank-3-y*.83-rnd()*(1+a*6))*dpr),back.width,dpr,offset-6,bank+y,w+12,1.1);
    }
    c.globalAlpha=1;
    for(let j=0;j<1100;j++){
      const focus=j<240?cabin:j<440?sun:rnd()*w,depth=pow(rnd(),1.4);
      const x=focus+(rnd()+rnd()-1)*(26+depth*91)*z,y=bank+2+(h-bank)*depth;
      const wide=(.8+pow(rnd(),2)*25)*z;
      c.globalAlpha=(j<240?.73*pow(1-depth,2):.36)*(rnd()*.77+.23);
      c.fillStyle=j<240?"#ffb467":j<440?(dusk?"#ffd696":"#c1dfff"):"#7196b6";
      c.fillRect(x,y,wide,.5+rnd()*.9);
    }
    c.globalAlpha=1;
    for(let side of [0,1]){
      for(let i=0;i<32;i++){
        const frac=rnd()*.19,x=side?w*(1-frac*.8):w*frac;
        if(Math.abs(x-cabin)<62*z)continue;
        const height=(45+186*rnd())*(1.6-5.8*frac)*z;
        fir(x,bank+3*z+45*z*(.19-frac),height,"#0d2436",cold?"#a7c2da99":null);
      }
      const rocks=side?12:22;
      for(let j=0;j<rocks;j++){
        const u=rnd()*.29,x=side?w-w*u:w*u,y=h-9+u*202-rnd()*65*z;
        const r=(12+31*rnd())*z;
        c.save();c.translate(x,y);c.scale(r,r*(.76+.46*rnd()));c.rotate((rnd()-.5)*.5);
        c.beginPath();c.moveTo(-1,.2);c.lineTo(-.72,-.24);c.lineTo(.12,-.45);
        c.lineTo(.68,-.28);c.lineTo(1,.19);c.lineTo(.53,.46);c.lineTo(-.52,.44);c.closePath();
        c.fillStyle=ramp(c,0,-.45,0,.44,["#2e495f","#081e2c"]);c.fill();
        if(cold){
          c.beginPath();c.moveTo(-1,.19);c.quadraticCurveTo(-.85,-.43,-.28,-.45);
          c.bezierCurveTo(.38,-.61,.66,-.46,1,.13);c.quadraticCurveTo(.59,-.07,.28,.08);
          c.quadraticCurveTo(-.04,-.15,-.39,.12);c.quadraticCurveTo(-.57,.02,-1,.19);c.fillStyle=ramp(c,0,-.46,0,.14,["#bed3ea","#6c91b6"]);c.fill();
        }
        c.restore();
      }
      for(let j=0;j<115;j++){
        const u=rnd()*.18,x=side?w-w*u:w*u,y=h+16+u*70;
        const a=z*(rnd()-.5)*74;
        c.strokeStyle=j%3?"#0c253bf0":"#283d50";c.lineWidth=.8+rnd()*1.45;c.beginPath();
        c.moveTo(x,y);c.quadraticCurveTo(x+.16*a,y-24*z,x+a,y-(31+rnd()*83)*z);c.stroke();
      }
    }
    if(night){c.fillStyle="#07142d2b";c.fillRect(0,0,w,h)}
  }
  function paintBase(){
    const key=[w,h,dpr,state.scene,night,state.winter,state.sunset,state.classic].join("|");
    if(cacheKey===key)return;
    cacheKey=key;
    for(const layer of [back,front,canvas]){
      layer.width=Math.max(1,Math.round(w*dpr));layer.height=Math.max(1,Math.round(h*dpr));
      layer.getContext("2d").setTransform(layer.width/w,0,0,layer.height/h,0,0);
    }
    if(state.scene==="glow"&&!state.classic){
      glade();
    }else if(state.scene==="lake"){
      lake();
    }else{
      atmosphere();
      if(state.scene==="pond")waterGarden();
      if(state.scene==="sky")heavens();
      if(state.scene==="glow")forest();
    }
    const rnd=seed(746);specks=[];
    for(let i=0;i<222;i++){
      specks.push({x:rnd(),y:rnd(),a:rnd()*tau,r:rnd(),v:.45+rnd()*.85});
    }
  }
  const shoal=[
    [1.24,0],[.84,1],[1.12,4],[1.06,3],[.79,0],[.61,2],[.77,1],[.58,3],
    [.55,4],[.63,0],[.53,2],[.62,1],[.51,4],[.53,0],[.49,2],[.5,4]
  ];
  const mobileShoal=[
    [1.1,0],[.77,1],[1.06,3],[.87,4],[.72,0],[.6,3],[.64,0],[.66,2],
    [.63,4],[.71,1],[.54,0],[.51,2]
  ];
  // Independent starting points in laps. Offset the passages through the
  // visible water for each aspect ratio, without querying nearby animals.
  const startsWide=[1.1989,1.5236,0.4846,1.871,1.634,2.4035,2.7281,0.2379,2.1989,2.7087,1.5398,0.0561,0.2509,2.082,0.3515,1.7379];
  const startsMedium=[0.2671,0.5918,1.5463,2.0009,2.8256,1.8418,2.9132,2.4359,2.3158,0.5853,2.9165,1.5496,2.634,0.1437,2.5366,1.7379];
  const startsNarrow=[0.1372,2.647,0.7996,1.1243,2.3256,0.595,2.858,1.7444,1.2541,2.9554,1.3548,0.9879,2.0041,0.3905,0.0366,0.0463];
  // Closed, smooth paths in pond coordinates. Reversing direction, changing
  // the bend and displacing control points produce independent routes. One
  // lap leads continuously into a variation, without choosing random turns.
  const reaches=[
    [[12,72],[33,54],[49,16],[71,10],[92,32],[80,56],[56,56],[37,86],[12,94],[3,82]],
    [[42,8],[68,31],[83,65],[96,54],[97,27],[74,14],[49,54],[28,92],[4,75],[23,54],[45,4]],
    [[5,63],[27,78],[45,54],[73,23],[97,23],[92,56],[62,61],[43,97],[17,88],[2,79]],
    [[8,92],[3,66],[33,57],[57,21],[84,3],[98,32],[79,54],[57,38],[49,8],[32,23],[36,69],[29,90]],
    [[23,58],[34,12],[58,2],[68,19],[48,49],[59,77],[43,97],[19,87],[6,54]],
    [[34,28],[60,47],[87,69],[98,47],[88,20],[68,28],[49,72],[27,70],[17,39],[24,10]],
    [[16,82],[34,45],[56,30],[73,56],[93,57],[91,17],[68,18],[39,56],[50,83],[31,98],[9,91]],
    [[7,16],[37,28],[52,57],[85,61],[96,44],[77,24],[53,49],[33,88],[8,77],[2,47]],
    [[41,4],[60,14],[51,44],[43,74],[65,69],[86,26],[97,52],[82,81],[57,63],[33,47],[22,20]],
    [[4,64],[25,46],[43,7],[62,17],[58,48],[33,55],[54,82],[44,96],[14,90]]
  ];
  const narrowReaches=[
    [[8,53],[33,52],[69,59],[95,44],[93,18],[60,21],[81,45],[69,62],[22,69],[3,60]],
    [[9,34],[21,55],[54,64],[95,50],[83,18],[60,8],[41,23],[75,47],[70,71],[16,72]],
    [[13,62],[51,58],[83,42],[93,22],[67,16],[35,28],[22,48],[48,63],[83,68],[51,80],[12,75]],
    [[5,55],[28,47],[76,52],[96,36],[82,12],[68,23],[70,46],[41,64],[6,68]],
    [[11,69],[9,42],[32,5],[87,24],[91,44],[68,58],[24,55],[18,67],[56,83],[91,74],[93,54]],
    [[39,59],[47,34],[74,18],[97,34],[90,50],[46,55],[11,42],[4,65],[36,72],[90,62]],
    [[7,54],[43,56],[79,39],[95,51],[83,71],[33,60],[14,34],[20,7],[71,19],[90,47],[46,62],[6,73]]
  ];
  const depthOrder=[0,2,1,0,2,3,1,2,3,1,2,1,3,2,3,2];
  const currentSpeed=[1.06,.91,.86,1.17,.96,1.13,.87,1.23,1.02,.94,1.22,.89,1.12,.78,1.2,1.14];
  const sat=x=>clamp(x,0,1);
  function ease(x){x=sat(x);return x*x*(3-2*x)}
  function routeFor(i){
    const rand=seed(388741+i*37139);
    const narrow=w<560,flat=w/h>1.4;
    const course=narrow&&i%5!==4?narrowReaches[(i+Math.floor(i/7)*3)%narrowReaches.length]:
        reaches[(i+Math.floor(i/10)*3)%reaches.length];
    const reverse=(i%4===1||i%4===2)!==(Math.floor(i/10)%2===1);
    const lean=(rand()-.5)*.26,offset=(rand()-.5)*.074,bank=(rand()-.5)*.068;
    const count=course.length,pts=[],loop=[],n=count*3,steps=18;
    for(let k=0;k<n;k++){
      const [u,v]=course[reverse?(n-k)%count:k%count];
      let x=.5+(u*.01-.5)*(.91+.117*rand())+offset+.042*(rand()-.5);
      let y=.5+(v*.01-.5)*(.91+.12*rand())+bank+lean*(x-.5)+.057*(rand()-.5);
      if(narrow&&i%5===4){
        const across=1-y,long=x;
        x=.038+.925*across+(i%3===0?.108:0)*ease((.58-long)*3);
        y=(i%4===0?.235:.087)+long*(i%4===0?.563:.776);
      }else if(narrow){
        y=v*.01+bank*.29+.032*(rand()-.5)+lean*(x-.5)*.4;
        x+=.025*(rand()-.44);
      }else if(!flat)y=.039+y*.92;
      pts.push({x:clamp(x,.011,.989)*w,y:clamp(y,.018,.982)*h});
    }
    // Uniform cubic B-spline. Store arc length so fish don't speed up on
    // long stretches or stall at tight knots. Only rebuilt on resize.
    let total=0;
    for(let k=0;k<n;k++){
      const p=pts[(k+n-1)%n],q=pts[k],r=pts[(k+1)%n],s=pts[(k+2)%n];
      for(let j=0;j<steps;j++){
        const u=j/steps,v=1-u,u2=u*u,u3=u2*u;
        const a=v*v*v/6,b=(4-6*u2+3*u3)/6,c=(1+3*u+3*u2-3*u3)/6,d=u3/6;
        const x=a*p.x+b*q.x+c*r.x+d*s.x,y=a*p.y+b*q.y+c*r.y+d*s.y;
        const last=loop.at(-1);
        if(last)total+=Math.hypot(x-last.x,y-last.y);
        const dx=-v*v*p.x+(3*u2-4*u)*q.x+(1+2*u-3*u2)*r.x+u2*s.x;
        const dy=-v*v*p.y+(3*u2-4*u)*q.y+(1+2*u-3*u2)*r.y+u2*s.y;
        const mag=Math.hypot(dx,dy)||1;
        loop.push({x,y,dx:dx/mag,dy:dy/mag,s:total});
      }
    }
    total+=Math.hypot(loop[0].x-loop.at(-1).x,loop[0].y-loop.at(-1).y);
    return {loop,total,lap:steps*count};
  }
  function at(route,s){
    const line=route.loop;
    s-=Math.floor(s/route.total)*route.total;
    let lo=0,hi=line.length;
    while(hi-lo>1){
      const k=(lo+hi)>>1;
      if(line[k].s<s)lo=k;else hi=k;
    }
    const a=line[lo],b=line[hi%line.length];
    const u=(s-a.s)/((hi===line.length?route.total:b.s)-a.s||1);
    return {x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,dx:a.dx+(b.dx-a.dx)*u,dy:a.dy+(b.dy-a.dy)*u};
  }
  function populate(reset){
    if(reset)school=[];
    const count=state.fish?state.count:0;
    school.length=Math.min(school.length,count);
    if(w<2||h<2)return;
    for(let i=school.length;i<count;i++){
      const rnd=seed(9583+i*54891);
      const profile=(w<560?mobileShoal:shoal)[i];
      const starts=w<560?startsNarrow:w<820?startsMedium:startsWide;
      const extra=profile?0:rnd()+rnd()+rnd();
      const [s,breed]=profile||[.46+rnd()*.34,i%5];
      const plane=i<16?depthOrder[i]:(i*3+1)%4;
      const homeDepth=.079+plane*.264+.052*rnd(),depth=homeDepth;
      const length=s*scale*(w<480?103:107);
      const l=length*(1.035-.224*depth),route=routeFor(i);
      const p=route.loop[Math.round((starts[i]??extra)*route.lap)%route.loop.length];
      const a=Math.atan2(p.dy,p.dx);
      const cruise=(40+12*rnd()+s*8)*scale*(1.06-.29*depth)*currentSpeed[i%16];
      school.push({x:p.x,y:p.y,a,l,length,plane,depth,homeDepth,route,along:p.s,breed,phase:rnd()*tau,
        k:0,cruise,speed:cruise*(.86+rnd()*.27),wander:rnd()*tau,drive:.62,cycle:rnd()*1.6,
        rhythm:.66+rnd()*.48,depthPhase:rnd()*tau,stagger:rnd(),skittish:0,
        interest:0,ring:0,side:i%2?1:-1,delay:0,retire:0,lift:0,excursion:false,brake:0,bankSide:0,morsel:null,
        trail:new Float64Array(12).fill(a),spine:new Float32Array(3*36),size:s,index:i,
        fin:.86+.22*rnd(),shade:rnd(),hue:rnd(),track:[],sampleAt:-1});
    }
  }
  // A tap starts the nearest fish straight away. Depth affects the later
  // arrivals and the ascent, without holding up the first tail stroke.
  function feed(x,y,drag=false){
    const bits=Array.from({length:12},(_,i)=>{
      const a=i*2.39996+t*.73,r=5+Math.sqrt(i)*6.8;
      return {a,ox:r*cos(a),oy:r*sin(a),claimed:false,taken:null};
    });
    aim={x,y,fromX:x,fromY:y,start:t,end:t+5.65,bits};
    scatter=null;
    const order=school.map(f=>{
      const mx=x-f.x,my=y-f.y,d=Math.hypot(mx,my);
      const facing=(mx*cos(f.a)+my*sin(f.a))/(d||1);
      return {f,rank:d+scale*(18*f.depth-19*facing),bearing:Math.atan2(-my,-mx)};
    }).sort((a,b)=>a.rank-b.rank);
    order.forEach(({f,bearing},i)=>{
      f.morsel=null;
      f.skittish=0;
      f.interest=i<6?1:i<9?.76:i<12?.43:0;
      f.delay=i<3?0:i<6?.045+.084*(i-3)+f.stagger*.042:.22+.046*(i-6)+.16*f.depth+.15*f.stagger;
      f.retire=i<6?0:.38+f.stagger*1.29;
      f.ring=(52+Math.max(0,i-6)*14)*scale+f.l*.14;
      const cross=cos(f.a)*(y-f.y)-sin(f.a)*(x-f.x);
      f.side=cross<0?1:-1;
      if(i<6){
        let best=Infinity;
        for(const b of bits){
          if(b.claimed)continue;
          const q=grain(b,t),mx=f.x+.2*f.l*cos(f.a),my=f.y+.2*f.l*sin(f.a);
          const nearby=ease(1-Math.hypot(mx-x,my-y)/(.45*f.l+19*scale));
          const flank=1-cos(b.a-bearing)+Math.abs(Math.hypot(b.ox,b.oy)-12-2*i)*.016;
          const cost=flank*(1-nearby)+nearby*Math.hypot(q.x-mx,q.y-my)/(5*scale);
          if(cost<best){best=cost;f.morsel=b}
        }
        f.morsel.claimed=true;
        f.morsel.entry=f.a;
      }
    });
    if(!drag||t-lastRing>.18){ripple(x,y);lastRing=t}
  }
  function dragFood(x,y){
    if(!aim||t>=aim.end||Math.hypot(aim.fromX-x,aim.fromY-y)>85*scale||
       (t-aim.start>1.3&&Math.hypot(aim.fromX-x,aim.fromY-y)>17*scale)){
      feed(x,y,true);
    }else{
      aim.x=x;aim.y=y;
      if(t-lastRing>.36){ripple(x,y);lastRing=t}
    }
  }
  function grain(b,time){
    const r=scale*(.48+.52*ease((time-aim.start)/.32));
    return {x:clamp(aim.x+b.ox*r,4,w-4),y:clamp(aim.y+b.oy*r+.8*sin(b.a+time*3),4,h-4)};
  }
  function bite(f,time){
    const b=f.morsel;
    if(!b||time-aim.start<f.delay||time-(b.taken??b.passed??time)>.42)return;
    // The drawing origin is five spine segments behind the mouth.
    const px=f.x+.20*f.l*cos(f.a),py=f.y+.20*f.l*sin(f.a);
    if(Math.hypot(px-aim.x,py-aim.y)>43*scale+.055*f.l)return;
    if(b.taken===null&&b.claimed){
      const q=grain(b,time);
      if(Math.hypot(px-q.x,py-q.y)<5.5*scale+.05*f.l){
        b.taken=time;b.x=q.x;b.y=q.y;
      }
    }
    for(const other of aim.bits){
      if(other.claimed||other.taken!==null)continue;
      const p=grain(other,time);
      if(Math.hypot(px-p.x,py-p.y)<8.5*scale+.045*f.l){other.taken=time;other.x=p.x;other.y=p.y}
    }
  }
  // After a visit to the surface, rejoin a compatible, forward-facing section
  // of this fish's own path. No teleporting back to a saved position.
  function rejoin(f){
    const dx=cos(f.a),dy=sin(f.a),reach=scale*88+.46*f.l;
    let min=Infinity,closest=f.along;
    for(const node of f.route.loop){
      const rx=node.x-f.x,ry=node.y-f.y,forward=rx*dx+ry*dy;
      const cost=rx*rx+ry*ry+Math.max(0,-forward)*reach*1.15+
        reach*reach*(1-dx*node.dx-dy*node.dy)*.52;
      if(cost<min){min=cost;closest=node.s}
    }
    f.along=closest;f.excursion=false;
  }
  // Projection overlap is normal. Only a slower fish directly ahead at a
  // matching depth can affect pace; heading never reads a neighbour's pose.
  function paceAhead(f){
    const dx=cos(f.a),dy=sin(f.a);
    let trim=0;
    for(const g of school){
      if(f===g||f.plane!==g.plane||g.speed>=f.speed)continue;
      const dz=Math.abs(f.depth-g.depth);
      if(dz>.065)continue;
      const along=dx*(g.x-f.x)+dy*(g.y-f.y);
      const ahead=.85*g.l+.29*f.l;
      if(along<=0||along>=ahead)continue;
      const across=Math.abs(dx*(g.y-f.y)-dy*(g.x-f.x));
      const width=(f.l+g.l)*.132;
      if(across>=width)continue;
      const same=cos(f.a-g.a);
      if(same<.89)continue;
      const close=1-ease(dz/.065),line=1-ease(across/width);
      trim=Math.max(trim,.13*close*line*ease((same-.89)/.11)*ease((ahead-along)/(.51*ahead)));
    }
    return trim;
  }
  function advance(dt){
    if(!school.length||dt<=0)return;
    const steps=Math.ceil(dt*70);
    for(const f of school)f.brake=approach(f.brake,paceAhead(f),1.67,dt);
    for(let n=0;n<steps;n++)swim(dt/steps,t-dt+(n+1)*dt/steps);
    for(const f of school){
      if(t>=f.sampleAt){
        f.track.push({x:f.x,y:f.y,t});f.sampleAt=t+.088;
        while(f.track.length>1&&f.track[0].t<t-6.4)f.track.shift();
      }
    }
  }
  function swim(dt,time){
    const active=aim&&time<aim.end,hover=!active&&pointer&&pointer.end>time;
    const mouse=active?aim:hover?pointer:null;
    const ag=state.agility;
    for(const f of school){
      const dx=cos(f.a),dy=sin(f.a),s=f.size;
      const age=active?time-aim.start-f.delay:-1;
      const morsel=active?f.morsel:null;
      const finished=morsel?.passed??morsel?.taken;
      const after=finished!=null?time-finished:-1;
      const lift=active&&f.interest>0?f.interest*ease(age/(morsel?.38:1.18))*ease((aim.end-time)/1.87)*(1-ease(after/1.28)):0;
      f.lift=approach(f.lift,lift,morsel&&lift>f.lift?4.8:1.67,dt);
      f.depth=clamp(f.homeDepth+.051*sin(f.depthPhase+time*(.21+.083*f.rhythm))-.062*f.lift,.014,.98);
      f.l=f.length*(1.035-.224*f.depth);
      let influence=0,approachAngle=0,rush=0,hunt=0,kick=0,braking=0;
      if(morsel&&age>=0){
        const fade=ease((aim.end-time)/1.24);
        if(after>=0){
          // Coast through the bite before gently returning to open water.
          influence=fade*(1-ease((after-.22)/.83));
          approachAngle=f.a+f.side*.16;
          rush=.25*influence;
        }else{
          const food=grain(morsel,time),mx=food.x-f.x,my=food.y-f.y;
          const d=Math.hypot(mx,my),gap=d-.20*f.l;
          const facing=(dx*mx+dy*my)/(d||1);
          // If food has slipped under the gills, finish the pass. Steering
          // the centre of the body back onto that point would spin in place.
          if((d<.214*f.l&&facing<.34)||d<.103*f.l||Math.abs(f.a-morsel.entry)>4.24){
            morsel.passed=time;morsel.claimed=false;
          }
          const range=ease((gap-3*scale)/(.46*f.l+28*scale));
          const aligned=ease((facing+.29)/1.17);
          hunt=fade*(f.delay===0?1:ease(age/.092));
          kick=hunt*(1-ease(age/(.62+.12*f.rhythm)));
          influence=hunt;
          approachAngle=Math.atan2(my,mx);
          // A strong tail beat turns a fish facing away. Apply the full
          // forward impulse only as it lines up with its own pellet.
          rush=hunt*range*(.42+2.24*aligned+kick*.86);
          braking=hunt*Math.max(.78*(1-aligned),.72*(1-range));
        }
      }else if(mouse&&!morsel&&(!active||f.interest>0)){
        const pad=(active?.248:.34)*f.l;
        const mx=clamp(mouse.x,pad,w-pad)-f.x,my=clamp(mouse.y,pad,h-pad)-f.y,d=Math.hypot(mx,my);
        const desired=active?f.ring+Math.max(0,age-1.82)*f.l*.25:f.l*.26+41*scale;
        const fade=active?ease(age/.38)*ease((aim.end-time-f.retire)/1.48):
          ease((pointer.end-time)/.84)*ease((280*scale-d)/(205*scale));
        influence=fade*(active?f.interest:(.67-.4*f.depth));
        // Turn onto a tangential pass before reaching the bait, then glide on.
        const side=active?f.side:dx*my-dy*mx<0?1:-1;
        const arc=clamp(1+(desired-d)/(.61*f.l+31*scale),.015,1.72)*Math.PI*.5;
        approachAngle=Math.atan2(my,mx)+side*arc;
        rush=influence*clamp((d-desired)/(.92*f.l+43*scale),-.33,1)*(active?1.98:.48);
      }
      if(scatter&&time<scatter.end&&hunt<.3){
        const gap=Math.hypot(f.x-scatter.x,f.y-scatter.y);
        const flight=ease(1-gap/(168*scale))*(1-f.depth*.74);
        if(flight>.14){
          f.skittish=Math.max(f.skittish,flight);
          approachAngle=Math.atan2(f.y-scatter.y,f.x-scatter.x);
          influence=Math.max(influence,Math.min(1,flight*1.9));
        }
      }
      f.skittish=approach(f.skittish,0,2.35,dt);
      const front=at(f.route,f.along);
      const tangential=front.dx*dx+front.dy*dy;
      const slip=(f.x-front.x)*front.dx+(f.y-front.y)*front.dy;
      const pace=f.speed*sat(tangential)+clamp(3.6*slip,-f.speed*.82,1.7*f.speed);
      f.along=mod(f.along+Math.max(0,pace)*dt,f.route.total);
      if(influence>.23)f.excursion=true;
      else if(f.excursion&&influence<.16)rejoin(f);
      const lead=.29*f.l+f.speed*.27+10*scale;
      const waypoint=at(f.route,f.along+lead);
      const ax=waypoint.x-f.x,ay=waypoint.y-f.y;
      const pathAngle=Math.atan2(ay,ax);
      const drift=.046*sin(time*(.84+.25*f.rhythm)+f.wander)+.025*sin(f.phase*.47);
      let course=pathAngle+drift;
      if(influence>0)course+=influence*angleBetween(approachAngle,course);
      // The banks are the only solid boundary. Slow down and arc through
      // a broad turn well before reaching one, including during pointer input.
      const margin=clamp(f.l*.32+f.speed*.46,25*scale,Math.min(w,h)*.23)*(1-.61*hunt);
      const wx=ease(1-f.x/margin)-ease(1-(w-f.x)/margin);
      const wy=ease(1-f.y/margin)-ease(1-(h-f.y)/margin);
      const wall=Math.min(1,Math.abs(wx)+Math.abs(wy));
      let diff=angleBetween(course,f.a);
      if(wall>.006){
        const side=dx*wy-dy*wx;
        if(!f.bankSide)f.bankSide=Math.abs(side)>.15*wall?Math.sign(side):Math.sign(f.k||f.side);
        const dir=f.bankSide;
        // Commit to one bank tangent. Recomputing the sign each step can
        // alternate left/right when a fish faces a bank exactly head-on.
        const avoid=Math.atan2(wy-dir*.54*wx,wx+dir*.54*wy);
        let bankTurn=angleBetween(avoid,f.a);
        if(dir*bankTurn<0&&Math.abs(bankTurn)>2.15&&dx*wx+dy*wy<0)bankTurn+=dir*tau;
        const useBank=ease(wall*1.83);
        diff+=useBank*(bankTurn-diff);
      }else f.bankSide=0;
      const tight=Math.abs(diff);
      const activeSpeed=ag+Math.max(0,.93-ag)*hunt;
      const turnCap=(.72+.42/(.25+s)+influence*.93+wall*1.1+f.skittish*.86+hunt*(1.65+.54/s)+kick*1.22)*Math.sqrt(activeSpeed);
      const gain=clamp(1.89*f.speed/lead,1.48,3.72)+influence*.65+4.92*hunt;
      const turn=clamp(diff*gain,-turnCap,turnCap);
      f.k=approach(f.k,turn,5.15+influence*1.9+wall*2.47+9.85*hunt,dt);
      f.a+=f.k*dt;
      // Each animal has its own burst, coast and diving cycle.
      f.cycle+=dt*(f.rhythm*.62+.12*influence+.045*sin(f.wander+time*.54));
      const stroke=pow(.5+.5*sin(tau*f.cycle),2.7);
      const longWave=sin(.53*time+f.wander)*.113+.106*cos((.35+.11*f.rhythm)*time+f.depthPhase);
      const dart=pow(.5+.5*cos(f.depthPhase+.82*time),11)*.39;
      const effort=clamp(.14+.69*stroke+.45*dart+.21*Math.abs(f.k)+rush*.49+.77*f.skittish+.78*kick,.13,1.6);
      f.drive=approach(f.drive,effort,6.2+11*kick,dt);
      const brake=(1-f.brake)*(1-.32*ease(tight/1.42))*(1-.58*sat(-wx*dx-wy*dy));
      const target=f.cruise*activeSpeed*clamp(.72+.48*stroke+dart+longWave+rush+f.skittish*1.75,.31,3.42+hunt*1.12)*brake*(1-braking);
      f.speed=approach(f.speed,target,(target<f.speed?2.55+wall*4.6:3.64)+hunt*6.6+braking*4,dt);
      const stepX=cos(f.a)*f.speed*dt,stepY=sin(f.a)*f.speed*dt,limit=scale*14;
      f.x+=stepX*sat((stepX<0?f.x:w-f.x)/limit);
      f.y+=stepY*sat((stepY<0?f.y:h-f.y)/limit);
      if(morsel&&after<.42)bite(f,time);
      f.phase+=dt*(2.23+.83/f.size+2.87*f.drive+.012*f.speed+kick*3.16);
      const lag=(16+12*f.speed/f.l+3.1*Math.abs(f.k)),blend=1-Math.exp(-lag*dt);
      for(let j=f.trail.length-1;j>=0;j--){
        const ahead=j?f.trail[j-1]:f.a;
        f.trail[j]+=angleBetween(ahead,f.trail[j])*blend;
      }
    }
  }
  function smooth(c,pts,loop=false){
    c.beginPath();c.moveTo(pts[0][0],pts[0][1]);
    const n=pts.length,get=i=>pts[loop?(i+n)%n:clamp(i,0,n-1)];
    for(let i=0;i<(loop?n:n-1);i++){
      const a=get(i-1),b=get(i),d=get(i+1),e=get(i+2);
      c.bezierCurveTo(b[0]+(d[0]-a[0])/6,b[1]+(d[1]-a[1])/6,d[0]-(e[0]-b[0])/6,d[1]-(e[1]-b[1])/6,d[0],d[1]);
    }
    if(loop)c.closePath();
  }
  // A travelling bend follows the head. The trailing fin retains the previous
  // heading longer than the muscular part of the spine and flexes independently.
  function pose(f){
    const bones=f.spine;
    let x=44,y=0,a=0;
    const force=.18+.31*f.drive;
    for(let j=0;j<36;j++){
      const u=j/26,k=clamp((j-3)*.4,0,11),i=Math.floor(k);
      const lag=angleBetween(f.trail[i]+(f.trail[Math.min(i+1,11)]-f.trail[i])*(k-i),f.a);
      const muscle=force*pow(Math.min(1,u),1.72)*sin(f.phase-4.78*u);
      const flex=.32*clamp(u-.62,0,.59)*sin(f.phase*.73-5.8*u);
      const tangent=clamp(lag*clamp((u-.09)*2.35,0,1),-1.68,1.68)+muscle+flex+.028*cos(f.phase)*Math.max(0,1-3*u);
      if(j){const mid=(tangent+a)*.5;x-=4*cos(mid);y-=4*sin(mid)}
      bones[j*3]=x;bones[j*3+1]=y;bones[j*3+2]=tangent;
      a=tangent;
    }
  }
  // Long-finned koi. Fins and colour markings are drawn in body coordinates;
  // the membrane and each ray follow the same local tangent as the muscle.
  function koi(f,c=pen){
    pose(f);
    const b=f.spine,s=f.l/100,kind=state.gold?1:f.breed;
    const gold=kind===1,carmine=kind===3,pearl=kind===4,ink=kind===2;
    const detail=f.length*(1.035-.224*f.homeDepth);
    const nightWater=state.scene!=="pond"||night,leader=detail>78;
    const orange=gold&&f.index%3===1,cream=gold&&f.index%4===2;
    const dye=gold?(orange?"#ff8b1d":cream?"#ffc267":"#ffad25"):carmine?"#fb471f":ink?"#233348":"#ed3b1f";
    const rootColor=gold?(orange?"#ff8110":"#ffb31e"):carmine?"#ff4827":ink?"#394467":pearl?"#ffc1a4":"#fd7654";
    const silk=gold?(cream?"#fff4be":"#ffdc78"):carmine?"#ff9f69":ink?"#dae9ff":pearl?"#ffebec":"#fff5de";
    const rim=gold?"#fff4c3":"#fffdf0";
    function point(x,y=0){
      const n=clamp((44-x)*.25,0,34.999),j=Math.floor(n)*3,d=n%1;
      const a=b[j+2]+d*(b[j+5]-b[j+2]);
      return [b[j]+d*(b[j+3]-b[j])-sin(a)*y,b[j+1]+d*(b[j+4]-b[j+1])+cos(a)*y,a];
    }
    function xy(x,y=0){const p=point(x,y);return [p[0],p[1]]}
    const prof=[[44,0],[43.2,3.28],[40.5,5.61],[36,7.48],[30,9.34],[22,10.82],[14,11.25],[5,10.76],[-4,8.81],[-14,6.09],[-23,3.96],[-30,3.08],[-35,2.9]];
    const curve=(q=1)=>prof.map(([x,y])=>xy(x,y*q));
    const hull=curve().concat(curve(-1).reverse().slice(0,-1));
    c.save();c.globalAlpha=.94+.06*f.shade;c.translate(f.x,f.y);
    if(nightWater){
      const pos=xy(-2),dx=pos[0]-b[15],dy=pos[1]-b[16];
      halo(c,s*(dx*cos(f.a)-dy*sin(f.a)),s*(dx*sin(f.a)+dy*cos(f.a)),f.l*.61,gold?"#ffae3832":"#ffeddb24",1-.65*f.depth);
    }else{
      const drop=5+17*(1-f.depth);c.save();c.globalAlpha*=.89-f.depth*.49;c.translate(.62*s*drop,s*drop);
      c.rotate(f.a);c.scale(s,s);c.translate(-b[15],-b[16]);
      smooth(c,hull,true);c.fillStyle="#023a4640";c.fill();
      c.lineJoin="round";c.lineWidth=6;c.strokeStyle="#043e4911";c.stroke();
      c.lineWidth=11;c.strokeStyle="#154d5909";c.stroke();
      for(const sign of [-1,1]){
        smooth(c,[xy(-29),xy(-48,sign*8),xy(-71,sign*13),xy(-50,sign*2)],true);
        c.fillStyle="#04435121";c.fill();
      }
      c.restore();
    }
    c.rotate(f.a);c.scale(s,s);c.translate(-b[15],-b[16]);c.lineJoin="round";c.lineCap="round";
    // Caudal ribbons: a shared translucent centre and two flowing lobes.
    const tailWave=sin(f.phase-5.2),flourish=clamp(1.09-.082*f.drive+.12*cos(.65*f.phase),.76,1.17);
    const fork=13.2*f.fin*flourish;
    smooth(c,[xy(-30,-2.3),xy(-44,-6),xy(-61,-6.2),xy(-54,0),xy(-62,7),xy(-42,6),xy(-30,2.3)],true);
    c.fillStyle=ramp(c,...xy(-31),...xy(-62),[rootColor+"dd",silk+"ad",rim+"38"]);c.fill();
    for(const sign of [-1,1]){
      const tip=-32-(39+6.4*f.shade+sign*4.15*tailWave)*f.fin;
      const edge=sign*fork*(1+.17*sign*tailWave);
      const pt=(x,y)=>xy(x,y*edge);
      const start=pt(-30,.13),tend=pt(tip,1.13);
      const outside=pt(tip+14,1.34),inside=pt(tip+17,.39);
      c.beginPath();c.moveTo(...start);
      c.bezierCurveTo(...pt(-41,.15),...pt(-44,.84),...pt(-53,1.03));
      c.bezierCurveTo(...pt(-61,1.23),...outside,...tend);
      c.bezierCurveTo(...pt(tip+5,1.01),...pt(tip+8,.72),...pt(tip+12,.57));
      c.bezierCurveTo(...inside,...pt(-53,.28),...pt(-49,.08));
      c.quadraticCurveTo(...pt(-41,-.1),...pt(-30,-.13));
      c.closePath();
      c.fillStyle=ramp(c,...start,...tend,[rootColor+"f8",silk+"ed",silk+"a7",rim+"74"]);c.fill();
      c.lineWidth=.51;c.strokeStyle=rim+"b9";c.stroke();
      c.save();c.clip();
      const rayCount=leader?11:5;
      for(let j=0;j<=rayCount;j++){
        const u=j/rayCount;
        c.beginPath();c.moveTo(...pt(-30,.14*u));
        c.bezierCurveTo(...pt(-42,.1*u),...pt(-47,.24+u*.91),...pt(-51+(tip+51)*u,.08+1.19*u));
        c.lineWidth=j%3===0?.82:.39;c.strokeStyle=j%4===2?rootColor+"7a":rim+(j%3===0?"c6":"81");c.stroke();
      }
      c.restore();
      // Leading streamer and a second, more delicate embroidered edge.
      c.beginPath();c.moveTo(...pt(-36,.24));c.bezierCurveTo(...pt(-55,1.44),...pt(tip+10,1.45),...pt(tip-7,1.03+.23*tailWave));
      c.strokeStyle=rim+"af";c.lineWidth=.62;c.stroke();
      c.beginPath();c.moveTo(...pt(-45,.2));c.quadraticCurveTo(...pt(-60,.58),...pt(tip+8,.36));c.strokeStyle=silk+"b6";c.lineWidth=.59;c.stroke();
      // Pectoral and pelvic fins pivot separately when braking or banking.
      for(const rear of detail<62?[false]:[true,false]){
        const root=point(rear?-9:25,sign*(rear?5:7.8));
        const flap=sin(f.phase*.58+.46*sign+(rear?.6:0));
        const lift=clamp(1.12-.17*f.drive+.16*flap+.061*f.k*sign,.56,1.34);
        const k=rear?.54:.98;
        c.save();c.translate(root[0],root[1]);c.rotate(root[2]);c.scale(k,k*sign*lift);
        c.rotate(.14*flap+.14*f.drive+.03*sign*f.k);
        const ext=-(25+8*f.hue)*f.fin,fy=12+3*flap;
        c.beginPath();c.moveTo(0,-2);
        c.bezierCurveTo(-1.5,7,-8,14.5,-17,15.3);
        c.quadraticCurveTo(-25,16.7,ext-4,fy);
        c.bezierCurveTo(ext+3,fy+.9,ext+1,7,ext+5,6);
        c.bezierCurveTo(-19,3,-17,1,-11,-3);c.closePath();
        c.fillStyle=ramp(c,0,-2,ext,fy,[rootColor+"e6",silk+"d8",silk+"a1",rim+"4e"]);c.fill();
        c.lineWidth=.64;c.strokeStyle=rim+"c0";c.stroke();
        c.save();c.clip();c.lineWidth=.47;
        for(let n=0;n<(leader?9:5);n++){
          const u=n/(leader?8:4);
          c.beginPath();c.moveTo(-2-8*u,-1);
          c.bezierCurveTo(-8-6*u,12-12*u,-19+4*u,16-13*u,ext-2+11*u,fy+3-10*u);
          c.strokeStyle=n%3?rim+"bf":rootColor+"95";c.stroke();
        }
        c.restore();c.restore();
      }
    }
    // Pigment sits inside the moving flank; independently lit edges give the
    // body volume on tight turns as well as when it swims in a straight line.
    smooth(c,hull,true);
    const base=gold?(orange?["#ffda74","#ff751a","#ffa625","#ffe39a"]:cream?["#fffbe0","#ffb948","#ffe6a2","#f99537"]:["#fff29a","#ffa21a","#f77a0c","#ffdd69"]):carmine?
      ["#ffb046","#f23918","#ff5d23","#f69a3e"]:["#ffe3bf","#fff9ee","#f7fafb","#f9ebe1"];
    c.fillStyle=ramp(c,42,0,-36,1,base);c.fill();
    c.save();c.clip();
    function mark(points,col){smooth(c,points.map(([x,y])=>xy(x,y)),true);c.fillStyle=col;c.fill()}
    if(!gold&&!carmine&&!pearl){
      mark([[44,-1],[39,-6],[32,-4],[27,-8],[23,-5],[24,-1],[21,1],[26,4],[31,3],[35,6],[41,4]],ink?"#ef4618":"#ff5521");
      mark([[20,-10],[16,-5],[18,-1],[13,3],[11,10],[4,8],[3,3],[-2,.6],[1,-5],[-2,-8],[6,-12]],dye);
      mark([[-4,11],[-8,4],[-6,1],[-10,-6],[-15,-8],[-20,-4],[-18,1],[-13,2],[-10,6]],ink?"#ea4c1e":"#fb5121");
      mark([[-22,-4],[-23,1],[-27,4],[-31,1],[-30,-4]],dye);
      if(ink){
        mark([[30,8],[23,0],[20,3],[17,6],[18,12]],"#142639");
        mark([[-10,-3],[-16,-4],[-19,0],[-24,.6],[-21,5],[-12,4]],"#162735");
        for(const [x,y,r] of [[32,-5,1.3],[28,4,1.4],[12,-3,2.2],[9,-5,3.4],[7,.6,1.9],[-3,2,1.63],[-2,-3,1.1]]){
          ellipse(c,...xy(x,y),r,r*.8,0,x>4&&x<20?"#ec5721":"#112032");
        }
      }
    }else if(pearl){
      const [x,y]=xy(32,.12);
      const red=c.createRadialGradient(x-2,y-2,0,x,y,7.3);red.addColorStop(0,"#ff7541");red.addColorStop(.6,"#f8482a");red.addColorStop(1,"#c32616");
      ellipse(c,x,y,6.6,6.4,0,red);
      mark([[-15,-7],[-20,-2],[-23,-4],[-26,-6]],"#ff9f77");
    }else if(carmine){
      mark([[43,0],[38,-7],[35,-4],[32,-3],[28,2],[22,3],[21,7],[15,9],[14,14],[33,13],[36,6],[39,3]],"#fff6d9");
      mark([[6,-11],[0,-4],[-2,-1],[-6,-2],[-8,-9]],"#fff7e2");
      mark([[-9,9],[-14,0],[-22,-1],[-24,1],[-26,5]],"#ffedd7");
    }else{
      mark([[42,-5],[35,-3],[29,-5],[19,1],[9,-2],[6,-6],[7,-11],[24,-11]],cream?"#fff5cc":"#ffe06c");
      mark([[-3,8],[-7,0],[-13,-1],[-21,3],[-14,7]],"#ffca55");
    }
    const band=(a,hue)=>{smooth(c,curve(a).concat(curve().reverse()),true);c.fillStyle=hue;c.fill()};
    band(.21,"#5823460c");band(.47,"#731d3115");band(.69,"#58213226");band(.87,"#3d223d25");
    smooth(c,curve(-.41).concat(curve(-.72).reverse()),true);c.fillStyle="#fffcdc3a";c.fill();
    if(detail>68){
      const rnd=seed(10611+f.index*7933);
      for(let row=0;row<3;row++){
        c.beginPath();
        for(let j=0;j<13;j++){
          const [x,y,a]=point(22-j*3.87);
          const tx=cos(a),ty=sin(a);
          for(let k=-2;k<=2;k++){
            if(Math.floor(rnd()*3)!==row)continue;
            const off=k*3.62+(j%2?-1.8:0),px=x-ty*off,py=y+tx*off;
            c.moveTo(px+1.83*ty,py-1.83*tx);c.quadraticCurveTo(px-3.6*tx,py-3.6*ty,px-1.83*ty,py+1.83*tx);
          }
        }
        c.lineWidth=row===2?.8:.57;c.strokeStyle=["#7133271c","#fffbe169","#fff9bf9a"][row];c.stroke();
      }
      for(let j=0;j<8;j++){
        const x=-24+rnd()*46,y=(rnd()-.63)*14,r=.24+.53*rnd();
        ellipse(c,...xy(x,y),r,r*.71,.1,"#fffaccba");
      }
    }
    const [hx,hy]=xy(34,-3.8);
    halo(c,hx,hy,9,gold?"#fff3a196":"#fffbee6c");
    // Soft contour highlights, gill folds and a fine central dorsal fin.
    c.beginPath();c.moveTo(...xy(42,-1.6));c.bezierCurveTo(...xy(39,-5.5),...xy(34,-6),...xy(29,-7));
    c.lineWidth=1.1;c.strokeStyle="#fff9ecd4";c.stroke();
    c.restore();
    smooth(c,[xy(19,0),xy(11,-2.25),xy(0,-2.8+sin(f.phase)*.82),xy(-12,-1.82),xy(-24,.48),xy(-12,.3),xy(1,.89),xy(14,.86)],true);
    c.fillStyle=ramp(c,...xy(15),...xy(-21),[silk+"ce",rim+"ab",rootColor+"79"]);c.fill();
    c.beginPath();c.moveTo(...xy(16,-.42));c.quadraticCurveTo(...xy(1,-2),...xy(-20,.04));c.strokeStyle="#fffce7c9";c.lineWidth=.56;c.stroke();
    for(const sgn of [-1,1]){
      c.beginPath();c.moveTo(...xy(25,sgn*2.9));c.quadraticCurveTo(...xy(20,sgn*7),...xy(24,sgn*10));c.strokeStyle="#61222254";c.lineWidth=.67;c.stroke();
      c.beginPath();c.moveTo(...xy(24,sgn*3));c.quadraticCurveTo(...xy(19,sgn*7),...xy(23,sgn*10));c.strokeStyle=rim+"b2";c.lineWidth=.64;c.stroke();
      const [x,y]=point(36.1,sgn*6.68);
      ellipse(c,x,y,2.35,1.48,.34*sgn,"#6e351e");ellipse(c,x+.2,y,1.86,1.23,.34*sgn,"#ffc655");
      ellipse(c,x+.4,y,1.38,1,.34*sgn,"#201c31");ellipse(c,x+.96,y-.34,.46,.4,0,"#fffee6");
      if(!gold||f.size>.7){
        c.beginPath();c.moveTo(...xy(42,sgn*2.58));c.quadraticCurveTo(45,sgn*4.8,39.7,sgn*8.38);c.strokeStyle=rim+"be";c.lineWidth=.54;c.stroke();
      }
    }
    c.restore();
  }
  function meteor(x,y,size=1,wait=0){
    if(shooting.length>=15)shooting.shift();
    const a=2.61+Math.random()*.18;
    shooting.push({x,y,dx:cos(a),dy:sin(a),start:t+wait,life:1.37+Math.random()*.45,len:(122+Math.random()*85)*scale*size});
  }
  function shower(x=w*.64,y=h*.42){
    for(let i=0;i<6;i++)meteor(x+(Math.random()-.5)*.66*w,y+(Math.random()-.5)*h*.56,.65+Math.random()*.75,i*.29);
    nextComet=t+5;
  }
  function burst(x,y){
    for(let i=0;i<15;i++){
      const a=Math.random()*tau,d=(12+Math.random()*57)*scale;
      sparkles.push({x,y,dx:cos(a)*d,dy:sin(a)*d,start:t,life:1.1+Math.random()*1.6});
    }
    if(sparkles.length>80)sparkles=sparkles.slice(-80);
  }
  const makeLight=seed(899343);
  let gathering=null;
  const flight=Array.from({length:292},(_,j)=>{
    const r=makeLight,zone=j%5,far=r()<.57;
    const u=zone===0?.3:zone===1?.68:zone===2?.5:r(),v=zone===0?.71:zone===1?.47:zone===2?.615:r();
    return {x:clamp(u+(r()+r()-1)*.31,.01,.99),y:clamp(v+(r()+r()-1)*.28,.06,.98),
      size:far?.39+r()*.62:1.21+1.28*r()**2,phase:r()*tau,pace:.62+1.21*r(),sway:11+r()*41,
      tone:r()<.21?1:r()<.34?2:0};
  });
  function fireflies(){
    const c=pen,z=scale,shore=h*(w<480&&w<h?.59:.621);
    const n=Math.min(flight.length,Math.round(148*state.density*clamp(w/846,.63,1.08)));
    c.save();
    for(let i=0;i<81;i++){
      const p=specks[i],d=p.y*.284,y=shore+h*(.009+d);
      const x=w*((w<480&&w<h?.607:.548)+(p.x-.5)*(.091+d*.6))+sin(p.a+t*p.v*.76)*w*.013;
      c.fillStyle=i%4?"#b3ffe3":"#fffccd";c.globalAlpha=(.22+.18*sin(p.a+t*p.v*2.42))*(1-d*2.37);
      c.fillRect(x,y,z*(3+24*p.r),.55+p.r*.72);
    }
    const group=gathering&&t-gathering.start<5.4?gathering:null;
    const near=pointer&&pointer.end>t?pointer:null;
    c.globalCompositeOperation="lighter";
    for(let j=0;j<n;j++){
      const p=flight[j],age=t*p.pace,phi=age+p.phase;
      const r=p.size*Math.max(.72,z),a=sin(phi*.71)+.39*cos(phi*1.78+p.phase);
      let x=w*p.x+z*p.sway*a,y=h*p.y+z*(p.sway*.58*cos(phi*.87)+11*sin(phi*1.39));
      if(group&&j%3===0){
        const u=(t-group.start)/5.4,weight=clamp(Math.min((u-.111*(j%4))*5.8,(1-u)*2.84),0,1);
        const smooth=weight*weight*(3-2*weight);
        const d=z*(20+3.3*(j%17)+11*sin(phi));
        x+=(group.x+d*cos(phi*1.42)-x)*smooth;
        y+=(group.y+.64*d*sin(phi*1.42)-y)*smooth;
      }else if(near){
        const d=Math.hypot(x-near.x,y-near.y),force=clamp(1-d/(178*z),0,1)*.65*clamp(near.end-t,0,1);
        x+=(near.x-x)*force;y+=(near.y-y)*force;
      }
      const flick=.5+.5*sin(phi*(1.78+.23*sin(p.phase))+1.2*sin(phi*.44));
      const glow=.18+.82*flick*flick,outer=p.tone===1?"#7df695":p.tone===2?"#ff9d24":"#ebee33";
      const core=p.tone===1?"#ceeec7":"#fff8bc";
      c.globalAlpha=glow;
      if(r>1.2){
        halo(c,x,y,r*12.2,outer+"39",glow*.92);
        const vx=cos(phi*.71)*.71-.692*sin(phi*1.78+p.phase),vy=-.6*sin(phi*.87)+.4*cos(phi*1.39);
        const ang=Math.atan2(vy,vx);
        const dx=r*5*cos(ang),dy=r*5*sin(ang);
        c.strokeStyle=ramp(c,x,y,x-dx,y-dy,[outer+"a6",outer+"00"]);
        c.lineWidth=r*.64;c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x-.62*dx,y-.5*dy+.63,x-dx,y-dy);c.stroke();
        if(r>1.72){
          const wing=r*(.51+.37*sin(15*phi));
          for(const sign of [-1,1]){
            const dir=ang+sign*1.12;
            ellipse(c,x+1.38*r*cos(dir),y+1.38*r*sin(dir),1.21*r,wing*.8,dir,core+"50");
          }
        }
      }
      halo(c,x,y,r*5.9,outer+"93",.81);
      ellipse(c,x,y,r*1.01,r*(.95+.16*sin(phi)),phi,core);
      if(y<shore&&y>shore-h*.22&&r>1.04){
        const ref=shore+(shore-y)*.52;
        c.globalAlpha=glow*.5;
        for(let k=0;k<5;k++){
          c.fillStyle=outer+"b2";c.fillRect(x+sin(k*9+t*.9+p.phase)*5*z-r*2,ref+k*2.96*z,(1+2*sin(phi+k)**2)*r*1.96,.57+.46*r);
        }
      }
    }
    c.restore();
  }
  function drawAtmosphere(){
    const sky=state.scene==="sky",pond=state.scene==="pond",glow=state.scene==="glow";
    if(glow&&!state.classic){fireflies();return}
    if(state.scene==="lake"){
      const c=pen,{bank,cabin,z}=shoreline();
      for(let j=0;j<25;j++){
        const y=((t*.19+.04*j)%1);
        const x=cabin+(27+y*(18+24*state.wind)+4*sin(5*y+t*1.4))*z;
        halo(c,x,bank-(77+y*70)*z,(7+19*y)*z,"#e1edf58a",.22*(1-y));
      }
      c.save();
      for(let i=0;i<84;i++){
        const p=specks[i],d=p.y*.35,x=cabin+(p.x-.5)*(48+132*d)*z+5*sin(t+p.a);
        c.globalAlpha=(.5+.5*sin(t*p.v*2.6+p.a))*pow(1-d*2.6,2)*.66;
        c.fillStyle=i%4?"#ffb35b":"#fff4a9";c.fillRect(x,bank+h*(.019+d),p.r*18*z+.4,.6+p.v*.56);
      }
      c.restore();return;
    }
    const n=Math.min(specks.length,Math.round((glow?80:sky?87:101)*state.density*clamp(w/780,.64,1.15)));
    const c=pen;
    if(pond){
      c.save();c.globalCompositeOperation="screen";
      for(let i=0;i<7;i++){
        const x=(.05+i*.18+.02*sin(t*.26+i))*w;
        c.fillStyle=ramp(c,x,0,x-.08*w,h,["#f5ffdf14","#ffffef03","#e7fcf100"]);
        c.beginPath();c.moveTo(x,0);c.lineTo(x+34+12*cos(i*13+t*.19),0);c.lineTo(x-h*.61,h);c.lineTo(x-h*.68,h);c.fill();
      }
      c.restore();
    }
    for(let j=0;j<n;j++){
      const p=specks[j],phase=p.a+t*p.v,blink=.5+.5*sin(phase*1.91);
      const x=p.x*w,y=p.y*h;
      if(sky){
        if(p.r>.88)jewel(c,x,y,(1.05+1.15*p.r)*scale,.23+.72*blink);
        else ellipse(c,x,y,.5+p.r*.9,.5+p.r*.9,0,"rgba(216,239,255,"+(.21+.77*blink)+")");
      }else if(glow){
        const px=x+22*scale*cos(phase*.47)+13*sin(phase*.27),
          py=y+20*scale*sin(phase*.65)+7*cos(phase*1.21);
        const radius=.44+2.1*p.r*p.r,lum=.14+.86*blink*blink;
        halo(c,px,py,14*radius*scale,j%4?"#daff5180":"#5dffc788",lum*.78);
        halo(c,px,py,4.3*radius*scale,"#fffdaabe",lum);
        c.globalAlpha=lum;ellipse(c,px,py,radius*scale,radius*scale,0,j%4?"#ffffb9":"#d2fff3");c.globalAlpha=1;
      }else{
        const px=x+9*sin(phase*.32),py=y+7*cos(phase*.39);
        c.globalAlpha=.12+.57*blink;
        if(p.r>.91)jewel(c,px,py,1.18*scale,.59*blink);
        else ellipse(c,px,py,1.4*p.r+.34,.67*p.r+.32,-.4,"#ffffed");
        c.globalAlpha=1;
      }
    }
    if(sky&&state.meteors){
      if(t>=nextComet){meteor(w*(.35+Math.random()*.56),h*(.12+Math.random()*.48));nextComet=t+4+Math.random()*3}
      shooting=shooting.filter(m=>t-m.start<m.life);
      for(let m of shooting){
        if(t<m.start)continue;
        const u=(t-m.start)/m.life,s=m.len*(2.65*u-.92),x=m.x+m.dx*s,y=m.y+m.dy*s,alpha=sin(Math.PI*u);
        const x2=x-m.dx*m.len,y2=y-m.dy*m.len;
        c.save();c.globalAlpha=alpha;c.strokeStyle=ramp(c,x,y,x2,y2,["#fffefd","#bce8ff89","#6cbaff00"]);
        c.lineWidth=1.68*scale;c.lineCap="round";c.beginPath();c.moveTo(x,y);c.lineTo(x2,y2);c.stroke();
        halo(c,x,y,10*scale,"#aadeffcc");ellipse(c,x,y,1.8*scale,1.8*scale,0,"#fffdf0");c.restore();
      }
    }
  }
  const shapes={
    hail:{name:"冰雹",color:"#bdedff",rate:69,speed:575,r:4.9},
    rain:{name:"雨",color:"#cdf4ff",rate:226,speed:475,r:1},
    snow:{name:"雪",color:"#f6fbff",rate:188,speed:55,r:2.3},
    petal:{name:"花瓣",color:"#ffadcf",rate:64,speed:58,r:5.7},
    leaf:{name:"落叶",color:"#ffad50",rate:50,speed:61,r:6.5},
    bubble:{name:"气泡",color:"#e3fcff",rate:53,speed:-47,r:6.9},
    star:{name:"星芒",color:"#ffde84",rate:75,speed:39,r:4.1},
    glow:{name:"光点",color:"#ffd780",rate:90,speed:-22,r:2.9}
  };
  const distribution=seed(72187);
  const flecks=Array.from({length:540},()=>{
    const n=distribution;
    return {u:n(),v:n(),z:pow(n(),1.3),phi:n()*tau,k:.72+n()*.55,sway:n()*1.5+.5};
  });
  const has=kind=>state.weather.some(p=>p.kind===kind);
  const mod=(v,d)=>v-d*Math.floor(v/d);
  const elapsed=Object.fromEntries(Object.keys(shapes).map(k=>[k,0]));
  let clock=0,breeze=0,gust=0;
  function cloudCover(){
    if(!state.weather.length)return;
    const c=pen;
    c.save();
    const rain=state.weather.find(p=>p.kind==="rain"),snow=has("snow");
    if(rain||snow){
      const day=state.scene==="pond"&&!night;
      const strength=rain?.amount||0;
      c.globalAlpha=day ? (rain ? .2+strength*.135+(snow?.07:0) : .29)
        : (state.scene==="lake"?.038:.06)+strength*.026;
      const cloud=snow&&!rain?["#7e9fbd","#446799","#3c5c88"]:["#3b5771","#234a6b","#10314e"];
      c.fillStyle=ramp(c,0,0,w*.32,h,cloud);c.fillRect(0,0,w,h);
      c.globalAlpha=1;
    }
    c.restore();
  }
  // Faceted ice, generated once at a larger size. Silhouette, inclusions and
  // highlights vary independently across the falling stones.
  const iceCache=new Map();
  function iceChip(index,color){
    const key=color+":"+index;
    if(iceCache.has(key))return iceCache.get(key);
    if(iceCache.size>=30)iceCache.clear();
    const tile=document.createElement("canvas");tile.width=tile.height=72;
    const c=tile.getContext("2d"),r=seed(index*78221+7881);
    c.translate(36,36);
    const n=6+Math.floor(4*r()),p=[];
    for(let j=0;j<n;j++){
      const a=tau*(j+r()*.35)/n,l=25+8*r();
      p.push([cos(a)*l,sin(a)*l*(index%2?.93:.85)]);
    }
    c.beginPath();for(const a of p)c.lineTo(...a);c.closePath();
    c.fillStyle=ramp(c,-19,-27,11,33,["#efffff",color+"f6","#7eade3d3","#c6f1ffbe"]);c.fill();
    c.lineJoin="round";c.lineWidth=2.94;c.strokeStyle="#edffffed";c.stroke();
    const core=[r()*9-10,r()*10-8];
    for(let j=0;j<n;j++){
      c.fillStyle=["#f1ffff92","#a4d4fb47","#296ac556","#e1f6ff63","#3695ed52","#ffffff96"][(index+j)%6];
      c.beginPath();c.moveTo(...p[j]);c.lineTo(...p[(j+1)%n]);c.lineTo(...core);c.closePath();c.fill();
    }
    c.beginPath();p.forEach(([x,y])=>c.lineTo(.57*x-3,.64*y-5));c.closePath();c.fillStyle="#e6fbff89";c.fill();
    ellipse(c,-10,-14,8,4,-.4,"#ffffffed");ellipse(c,7,11,3,2.7,0,"#e8fbffce");
    iceCache.set(key,tile);return tile;
  }
  function hailstone(c,j,p,layer,color,sec){
    const pond=state.scene==="pond",sky=state.scene==="sky",z=Math.max(.75,scale);
    const ground=h*(pond?.21+.76*p.v:sky?.85+.135*p.v:.655+.32*p.v);
    const gravity=(1360+980*p.z)*z,launch=140*z*p.k,drop=ground+32;
    const fall=(sqrt(launch*launch+2*gravity*drop)-launch)/gravity;
    const after=pond?.54:sky?.44:.48,period=fall+after+.07+p.v*.24;
    const time=sec+period*p.u,cycle=Math.floor(time/period),age=time-cycle*period;
    const v=age-fall,impactX=mod((p.phi+cycle*.34188)*w,w),r=(2.23+5.19*p.z*p.z)*z*layer.size;
    const lean=gust*.25-.09,touch=v>=0;
    if(v>after)return;
    const y=touch?ground:-32+launch*age+.5*gravity*age*age;
    const x=touch?impactX:mod(impactX+(y-ground)*lean+32,w+64)-32;
    const light=(.39+.61*p.z);
    c.globalAlpha=light;
    if(!touch){
      const len=clamp((launch+gravity*age)*.014,4,27)*z;
      c.lineWidth=r*.91;c.strokeStyle=ramp(c,x,y,x-len*lean,y-len,[color+"80",color+"00"]);
      c.beginPath();c.moveTo(x,y);c.lineTo(x-len*lean,y-len);c.stroke();
      c.save();c.translate(x,y);c.rotate(p.phi+sec*(1+1.94*p.k));
      c.drawImage(iceChip(j%6,color),-r,-r,r*2,r*2);c.restore();
      return;
    }
    const u=v/after,fade=(1-u)**1.51;
    if(!sky){
      const rx=(2+34*sqrt(u)*p.k)*z,ry=rx*(pond?.54:.23);
      c.globalAlpha=fade*.86;c.lineWidth=1.22;c.strokeStyle=color;
      c.beginPath();c.ellipse(x,ground,rx,ry,0,0,tau);c.stroke();
      if(u>.21){c.globalAlpha*=.5;c.beginPath();c.ellipse(x,ground,rx*.63,ry*.61,0,0,tau);c.stroke()}
    }
    if(sky||j%3===0){
      const arc=Math.max(0,4*u*(1-u));
      const xx=x+(p.k>.96?1:-1)*v*(23+41*p.z)*z,yy=ground-arc*z*(13+23*p.z);
      c.save();c.translate(xx,yy);c.rotate(p.phi+v*11);c.globalAlpha=light*(1-u*u);
      c.drawImage(iceChip(j%6,color),-r*.82,-r*.82,r*1.64,r*1.64);c.restore();
    }
    for(let i=0;i<5;i++){
      const e=2.4*i+p.phi,dist=z*v*(45+43*p.k),dy=z*((-56-50*p.z-29*sin(e))*v+152*v*v);
      if(dy>1)continue;
      c.globalAlpha=.93*fade;
      ellipse(c,x+cos(e)*dist,y+dy,r*.24,r*.42,e+v*8,i%2?color:"#eaffff");
    }
  }
  function fall(layer){
    const kind=layer.kind,c=pen,form=shapes[kind],color=layer.tint||form.color;
    const area=clamp(w*h/487000,.59,1.75);
    const count=particleCount(kind,form.rate,layer.amount,area,state.weather.length);
    const weight=kind==="rain"?sqrt(layer.amount):1;
    const mixed=kind==="rain"&&has("snow");
    const rainContrast=(mixed?1.18:1)*(state.scene==="pond"&&!night?1.12:1);
    const z=scale,span=w+54,offset=Object.keys(shapes).indexOf(kind)*51,seconds=elapsed[kind];
    c.save();c.lineCap="round";
    for(let j=0;j<count;j++){
      const p=flecks[(j+offset)%flecks.length];
      if(kind==="hail"){hailstone(c,j,p,layer,color,seconds);continue}
      const d=p.z,a=clock*p.k+p.phi,speed=(.53+.86*d)*p.k*form.speed*z;
      const drift=(.65+.47*d)*breeze*z;
      if(kind==="rain"){
        const wet=state.scene==="pond",water=wet||state.scene==="lake"||state.scene==="glow";
        const splashes=water&&j%4===0;
        const landing=splashes?(wet?.06+.94*p.v:.66+.34*p.v)*h:h+35;
        const leg=landing+27,period=leg/speed+(splashes?.69:0);
        const age=seconds+p.u*period,cycle=Math.floor(age/period),u=age-cycle*period,fallTime=leg/speed;
        const tilt=(gust*.34-.078+.018*sin(clock*.73)+.014*sin(p.phi));
        const hitX=mod((p.v*19.9+p.phi+cycle*.381966)*span+drift*.15,span)-27;
        if(u<fallTime){
          const y=u*speed-27,len=z*(7+20*d)*layer.size*p.k*((mixed?.84:.72)+.38*weight);
          const x=mod(hitX+tilt*(y-landing)+27,span)-27;
          c.globalAlpha=clamp((.18+.51*d)*(.7+.3*p.u)*(.76+.32*weight)*rainContrast,0,.92);
          c.strokeStyle=d>.62?ramp(c,x,y,x-tilt*len,y-len,[color,color+"10"]):color;
          c.lineWidth=(.53+d)*(.72+.34*weight);
          c.beginPath();c.moveTo(x,y);c.lineTo(x-tilt*len,y-len);c.stroke();
          if(d>.82)ellipse(c,x,y,.76*layer.size,1.25*layer.size,0,"#f3feff");
        }else if(splashes){
          const k=(u-fallTime)/.69,rx=z*(1+23*pow(k,.69))*(.57+d*.54)*layer.size,ratio=wet?.65:.24;
          c.globalAlpha=.9*pow(1-k,1.62);c.strokeStyle=color;c.lineWidth=.75+d*.7;
          c.beginPath();c.ellipse(hitX,landing,rx,rx*ratio,0,0,tau);c.stroke();
          if(k<.42){
            c.globalAlpha=.91*(1-k*2.1);ellipse(c,hitX-2.4*k,landing-z*6*sin(k*7),.74,1.55,-.27,color);
            ellipse(c,hitX+2,landing-z*4*sin(k*7),.62,.92,.5,color);
          }
        }
        continue;
      }
      const band=h+56,y=mod(p.v*band+speed*seconds,band)-28;
      const x=mod(p.u*span+drift+z*((kind==="bubble"?8:16)*sin(a*.87)+11*p.sway*sin(a*.51)),span)-27;
      const rad=(.39+1.04*d)*form.r*Math.max(z,.81)*layer.size;
      c.globalAlpha=clamp(.36+.62*d+.1*sin(a*2.7),.13,.99);
      if(kind==="snow"){
        if(d>.93&&j%3!==0){
          halo(c,x,y,rad*2.75,color+"93");ellipse(c,x,y,rad*.91,rad*.91,0,color+"a8");
        }else if(d>.79&&j%4===0){
          c.lineWidth=.85*z*layer.size;c.strokeStyle=color;c.beginPath();
          for(let k=0;k<6;k++){
            const th=a*.4+k*tau/6,dx=cos(th)*rad*1.43,dy=sin(th)*rad*1.43;
            c.moveTo(x,y);c.lineTo(x+dx,y+dy);
            for(let s of [-1,1]){c.moveTo(x+dx*.57,y+dy*.57);c.lineTo(x+dx*.8-s*dy*.22,y+dy*.8+s*dx*.22)}
          }
          c.stroke();
        }else ellipse(c,x,y,rad*(.92+.13*sin(a)),rad,0,color);
      }else if(kind==="bubble"){
        c.lineWidth=.67+.67*d;c.strokeStyle=color;
        c.beginPath();c.arc(x,y,rad,0,tau);c.stroke();
        ellipse(c,x,y,rad,rad,0,color+"25");ellipse(c,x-rad*.31,y-rad*.53,rad*.32,rad*.145,-.64,"#ffffffec");
        c.lineWidth=rad*.12;c.beginPath();c.arc(x,y,rad*.78,.6,1.58);c.stroke();
      }else if(kind==="star"||kind==="glow"){
        c.globalAlpha*=.58+.41*sin(a*2);
        halo(c,x,y,rad*4.6,color+"98");
        if(kind==="glow"){ellipse(c,x,y,rad,rad,0,color);continue}
        c.beginPath();
        for(let k=0;k<10;k++){
          const phi=a*.43+k*tau/10,r=k%2?rad*.44:rad*1.32;
          c.lineTo(x+cos(phi)*r,y+sin(phi)*r);
        }
        c.closePath();c.fillStyle=color;c.fill();
      }else{
        c.save();c.translate(x,y);c.rotate(a*.66+.63*sin(a));c.scale(rad,rad*(.19+.8*Math.abs(sin(a*.9))));
        c.fillStyle=color;c.beginPath();c.moveTo(-1.19,0);
        if(kind==="petal"){
          c.bezierCurveTo(-.42,-.34,.21,-1.29,1.13,-.39);c.lineTo(.87,-.07);c.lineTo(1.22,.03);
          c.bezierCurveTo(.61,1.04,-.18,.66,-1.19,0);
        }else{
          c.bezierCurveTo(-.67,-.61,.09,-.88,1.31,0);c.bezierCurveTo(.24,.82,-.41,.69,-1.19,0);
        }
        c.fill();c.lineWidth=.08;c.strokeStyle="#fff4cca6";c.beginPath();c.moveTo(-1.12,0);c.quadraticCurveTo(-.24,-.19,.84,-.11);c.stroke();
        c.fillStyle="#f9fbfe5c";c.fill();c.restore();
      }
    }
    c.restore();
  }
  // Text and regular polygons are data. The same paths can be used for any
  // new glyph or number of points without evaluating code supplied by users.
  let pivot=null,markTime=0;
  function drawMotif(){
    const m=state.motif,c=pen,dir=m.reverse?-1:1,radius=Math.min(w,h)*.26;
    const text=m.shape==="text",base=text?15.5:9.4,z=Math.max(.78,scale)*m.size;
    const n=w<480?Math.max(3,Math.round(.72*m.count)):m.count;
    c.save();c.textAlign="center";c.textBaseline="middle";
    c.font="600 18px 'Microsoft YaHei','PingFang SC','Segoe UI Emoji',sans-serif";
    for(let j=0;j<n;j++){
      const p=flecks[j+71],a=markTime*p.k+p.phi;
      let x,y,spin=0,dim=.74+p.z*.47;
      if(m.motion==="orbit"){
        const band=j%3,u=dir*markTime*(.57+.19*band)+j*2.4+p.phi*.27;
        const rad=radius*(.42+.29*band+.08*sin(a));
        const ex=rad*cos(u),ey=rad*sin(u)*.65;
        x=(pivot?.x??w*.56)+.96*ex+.28*ey;y=(pivot?.y??h*.47)-.28*ex+.96*ey;
        spin=text?.17*sin(u):u;dim*=.86+.21*sin(u);
      }else if(m.motion==="bounce"){
        const u=mod(p.v+markTime*.58*p.k,1);
        x=mod(p.u*(w+88)+markTime*dir*28*p.k,w+88)-44;
        y=h*(.72+.21*p.u)-4*u*(1-u)*h*(.27+.63*p.z);
        spin=text?.28*sin(a*1.82):a*1.69;
      }else if(m.motion==="sweep"){
        x=mod(p.u*(w+134)+dir*markTime*p.k*57,w+134)-67;
        y=h*p.v+26*cos(a);spin=text?.12*sin(a):a;
      }else{
        const u=m.motion==="rise"?-1:1;
        x=mod(p.u*(w+80)+breeze*.62+21*sin(a)+16*cos(a*.47),w+80)-40;
        y=mod(p.v*(h+70)+u*markTime*p.k*(34+41*p.z),h+70)-35;
        spin=text?.19*sin(a):a;
      }
      const r=base*dim*z,dark=night||state.scene!=="pond";
      c.save();c.translate(x,y);c.rotate(spin);c.globalAlpha=clamp(.48*dim+.27+.12*sin(a*1.4),.34,.97);
      if(dark)halo(c,0,0,r*2.5,m.tone+"46");
      if(text){
        c.scale(r/18,r/18);c.fillStyle=m.tone;
        if(!dark){c.lineWidth=1.7;c.strokeStyle="#09395286";c.strokeText(m.glyph,0,0)}
        c.fillText(m.glyph,0,0);
      }else{
        c.beginPath();
        const vertices=m.shape==="star"?m.tips*2:m.tips;
        for(let k=0;k<vertices;k++){
          const phi=tau*k/vertices,fac=m.shape==="star"&&k%2?.48:1;
          c.lineTo(cos(phi)*r*fac,sin(phi)*r*fac);
        }
        c.closePath();c.fillStyle=ramp(c,-r,-r,r,r,["#ffffff",m.tone,m.tone+"82"]);c.fill();
        c.strokeStyle=dark?"#efffffdb":"#11375567";c.lineWidth=.72;c.stroke();
      }
      c.restore();
    }
    c.restore();
  }
  function ripple(x,y){
    circles.push({x,y,start:t,life:3.3});
    if(circles.length>5)circles.shift();
  }
  function surface(){
    const c=pen;
    if(aim&&t<aim.end){
      c.save();
      for(const b of aim.bits){
        const elapsed=b.taken===null?-1:t-b.taken;
        if(elapsed>=0&&elapsed<.51&&b.claimed){
          const u=elapsed/.51;
          const r=(3+18*Math.sqrt(u))*scale;
          c.globalAlpha=.93*(1-u);c.lineWidth=1.45-u*.78;
          c.beginPath();c.ellipse(b.x,b.y,r,r*.76,0,0,tau);
          c.strokeStyle="#faffea";c.stroke();
          c.beginPath();c.ellipse(b.x,b.y+1,r+1,r*.76+1,0,.33,2.95);
          c.strokeStyle="#29494366";c.stroke();
        }
        if(elapsed>=.145)continue;
        const {x,y}=b.taken===null?grain(b,t):b,a=b.a;
        const size=1-ease(elapsed/.145);
        const opacity=sat((aim.end-t-(b.claimed?0:1.48))*1.55);
        if(!opacity||size<.01)continue;
        c.save();c.translate(x,y);c.scale(size,size);c.globalAlpha=opacity;
        ellipse(c,.5,.94,2.54,2.16,a,"#58371e9c");
        ellipse(c,0,0,2.19,1.97,a,"#bd6426");ellipse(c,0,-.35,1.91,1.69,a,"#ffb04b");
        ellipse(c,-.48,-.79,.92,.72,a,"#fff5b7");
        c.restore();
      }
      c.restore();
    }
    circles=circles.filter(r=>t<r.start+r.life);
    for(const r of circles)for(let j=0;j<3;j++){
      const u=(t-r.start-j*.26)/r.life;
      if(u<0||u>1)continue;
      const radius=(7+105*pow(u,.72))*scale;
      c.beginPath();c.ellipse(r.x,r.y,radius,radius*.81,0,0,tau);c.lineWidth=1.4*(1-u)+.26;
      c.strokeStyle="rgba(241,255,255,"+.88*pow(1-u,2)+")";c.stroke();
      c.beginPath();c.ellipse(r.x,r.y+2,radius+1,(radius+1)*.81,0,0,Math.PI);
      c.strokeStyle="rgba(7,82,94,"+.32*pow(1-u,2)+")";c.stroke();
    }
    sparkles=sparkles.filter(p=>t<p.start+p.life);
    for(let p of sparkles){
      let u=(t-p.start)/p.life;const f=1-pow(1-u,3),x=p.x+f*p.dx,y=p.y+f*p.dy-28*u;
      halo(c,x,y,10,"#fff086a8",(1-u)*.89);ellipse(c,x,y,1+1.7*(1-u),1+1.7*(1-u),0,"rgba(251,255,180,"+(1-u)+")");
    }
  }
  // Composite the more distant fish first. A lower sampling resolution and
  // softer contrast carry depth without making individual scales transparent.
  const deep=document.createElement("canvas"),water=deep.getContext("2d");
  function tracks(plane){
    const c=pen,bright=night||state.scene!=="pond";
    c.save();c.lineJoin="round";c.lineCap="round";
    c.strokeStyle=(bright?["#ffdf80","#8febd1","#9dcaff","#d4b4ff"]:["#994513","#0e6259","#315887","#673b83"])[plane];
    c.lineWidth=Math.max(1,(1.56-.16*plane)*scale);
    for(const f of school){
      if(f.plane!==plane||f.track.length<2)continue;
      const line=f.track;
      for(let i=0;i<line.length-1;i+=4){
        c.globalAlpha=.64*pow(sat(1-(t-line[i].t)/6.5),.81);
        c.beginPath();c.moveTo(line[i].x,line[i].y);
        for(let j=i+1;j<=Math.min(i+4,line.length-1);j++)c.lineTo(line[j].x,line[j].y);
        c.stroke();
      }
    }
    c.restore();
  }
  function swimLayers(){
    if(!school.length)return;
    const pw=Math.max(1,Math.round(w*Math.min(dpr,1.14))),ph=Math.max(1,Math.round(h*Math.min(dpr,1.14)));
    if(deep.width!==pw||deep.height!==ph){
      deep.width=pw;deep.height=ph;
      water.setTransform(pw/w,0,0,ph/h,0,0);
    }
    for(let layer=3;layer>=0;layer--){
      if(!school.some(f=>f.plane===layer))continue;
      if(state.paths)tracks(layer);
      const far=layer>=2;
      if(far)water.clearRect(0,0,w,h);
      const ordered=school.filter(f=>f.plane===layer).sort((a,b)=>b.homeDepth-a.homeDepth);
      for(const f of ordered)koi(f,far?water:pen);
      if(far){
        pen.save();pen.globalAlpha=(layer===3?.63:.818)+.055*ordered.reduce((a,f)=>a+f.lift,0)/ordered.length;
        pen.drawImage(deep,0,0,w,h);pen.restore();
      }
    }
  }
  function draw(){
    if(!w||!h)return;
    paintBase();
    pen.drawImage(back,0,0,w,h);
    drawAtmosphere();
    cloudCover();
    swimLayers();
    for(const f of school){
      if(state.scene==="pond"&&f.plane<2){
        const speed=clamp(f.speed/f.cruise-.82,0,2);
        if(speed>.06){
          pen.save();pen.translate(f.x,f.y);pen.rotate(f.a);pen.scale(f.l*.01,f.l*.01);
          pen.lineWidth=1.1;pen.lineCap="round";
          for(const side of [-1,1]){
            const r=f.drive*3+sin(f.phase)*side;
            pen.strokeStyle="rgba(237,255,255,"+(.07+speed*.24)+")";
            pen.beginPath();pen.moveTo(18,side*9);pen.quadraticCurveTo(9,side*16,-10,side*(17+r));pen.stroke();
            pen.strokeStyle="rgba(237,255,255,"+(.05+speed*.11)+")";
            pen.beginPath();pen.moveTo(8,side*17);pen.quadraticCurveTo(-10,side*24,-26,side*(24+r)+14*f.k*.3);pen.stroke();
          }
          pen.restore();
        }
      }
    }
    surface();
    if(state.scene==="pond")pen.drawImage(front,0,0,w,h);
    for(const layer of state.weather)fall(layer);
    if(state.motif)drawMotif();
    if(state.light!==1){
      pen.fillStyle=state.light<1?"rgba(6,20,40,"+(1-state.light)*.77+")":"rgba(245,255,249,"+(state.light-1)*.72+")";
      pen.fillRect(0,0,w,h);
    }
  }
  function awake(){return !signal.aborted&&!document.hidden&&onscreen&&world.isConnected&&!state.paused}
  function animate(now){
    ticket=0;
    if(!awake()){last=0;return}
    if(last===0||now-last>=(school.length&&(aim||feedingPointer!==null)?15.6:30)){
      const dt=last===0?0:clamp((now-last)*.001,0,.085)*state.pace;
      last=now;t+=dt;
      clock+=dt*state.drift;
      gust=approach(gust,state.wind,3.6,dt);
      breeze+=dt*state.drift*(gust*74+7*sin(clock*.69)+4*sin(clock*1.27));
      for(const layer of state.weather){
        elapsed[layer.kind]+=dt*state.drift*layer.flow*fallRate(layer.kind,layer.amount);
      }
      if(state.motif){
        markTime+=dt*state.motif.rate;
        const aimAt=pointer&&pointer.end>t?pointer:{x:w*(w<460?.57:.56),y:h*(w<460?.548:.47)};
        if(!pivot)pivot={x:aimAt.x,y:aimAt.y};
        pivot.x=approach(pivot.x,aimAt.x,6.4,dt);pivot.y=approach(pivot.y,aimAt.y,6.4,dt);
      }
      advance(dt);draw();
    }
    ticket=requestAnimationFrame(animate);
  }
  function play(){
    if(awake()){
      if(!ticket){last=0;ticket=requestAnimationFrame(animate)}
    }else{
      if(ticket)cancelAnimationFrame(ticket);
      last=0;ticket=0;
    }
  }
  function fit(){
    if(signal.aborted)return;
    const W=world.clientWidth,H=world.clientHeight;
    if(W<2||H<2){play();return}
    const ratio=Math.min(window.devicePixelRatio||1,1.8,Math.sqrt(3350000/(W*H)));
    night=getComputedStyle(world).getPropertyValue("color-scheme").trim()==="dark"||
      (getComputedStyle(world).getPropertyValue("color-scheme").trim()!=="light"&&theme.matches);
    if(w!==W||h!==H||dpr!==ratio){
      const sx=W/w,sy=H/h,prior=scale,reset=w<2||h<2,reflow=(W<560)!==(w<560);
      w=W;h=H;dpr=ratio;
      scale=clamp(Math.min(w/848,h/455),Math.min(.635,h/360),1.2);
      if(reset){
        populate(true);aim=null;pointer=null;scatter=null;circles=[];shooting=[];sparkles=[];
        if(state.scene==="pond")circles.push({x:w*(w<560?.46:.64),y:h*(w<560?.55:.27),start:t-.93,life:3.2});
      }else{
        for(const item of [...school,...circles,...shooting,...sparkles,aim,pointer,scatter,gathering,pivot]){
          if(item){item.x*=sx;item.y*=sy}
        }
        if(aim){
          aim.fromX*=sx;aim.fromY*=sy;
          for(const b of aim.bits)if(b.taken!==null){b.x*=sx;b.y*=sy}
        }
        for(const f of school){
          f.length*=scale/prior;f.l*=scale/prior;f.cruise*=scale/prior;f.speed*=scale/prior;
          const frac=f.along/f.route.total;f.route=routeFor(f.index);f.along=frac*f.route.total;
          if(reflow&&!f.excursion)rejoin(f);
          f.ring*=scale/prior;
          for(const p of f.track){p.x*=sx;p.y*=sy}
        }
      }
    }
    draw();play();
  }
  function position(event){
    const box=world.getBoundingClientRect();
    return {x:(event.clientX-box.left)*w/box.width,y:(event.clientY-box.top)*h/box.height};
  }
  // Feed on contact. Waiting for click adds the entire press duration on
  // touch screens and restarts a drag when the pointer is released.
  listen(world,"pointerdown",event=>{
    if(!state.fish||state.paused||event.target!==world||event.button!==0||!event.isPrimary)return;
    const {x,y}=position(event);
    feedingPointer=event.pointerId;
    if(event.isTrusted&&!world.hasPointerCapture(event.pointerId))world.setPointerCapture(event.pointerId);
    feed(x,y);
  });
  function finishFeed(event){
    if(event.pointerId===feedingPointer)feedingPointer=null;
  }
  for(const type of ["pointerup","pointercancel","lostpointercapture"])listen(world,type,finishFeed);
  listen(world,"pointermove",event=>{
    if(state.paused||(!state.fish&&state.scene!=="glow"&&!state.motif)||event.target!==world)return;
    const {x,y}=position(event),prev=pointer;
    pointer={x,y,at:event.timeStamp,end:t+1.8};
    if(!state.fish)return;
    if(event.pointerId===feedingPointer){
      dragFood(clamp(x,0,w),clamp(y,0,h));
    }else if((!aim||t-aim.start>.85)&&prev&&event.timeStamp-prev.at<120&&Math.hypot(x-prev.x,y-prev.y)>Math.max(11,(event.timeStamp-prev.at)*1.08)){
      scatter={x,y,end:t+.36};
      if(t-lastRing>.56){ripple(x,y);lastRing=t}
    }
  });
  listen(world,"pointerleave",()=>{pointer=null});
  listen(world,"click",event=>{
    if(event.target!==world||state.paused)return;
    const {x,y}=position(event);
    if(state.motif?.motion==="orbit")pointer={x,y,at:event.timeStamp,end:t+3.2};
    if(state.fish){if(event.detail===0)feed(x,y)}
    else if(state.scene==="pond")ripple(x,y);
    if(state.scene==="sky"){if(state.meteors)meteor(x,y,1.2);burst(x,y)}
    if(state.scene==="glow"){gathering={x,y,start:t};burst(x,y)}
  });
  listen(document,"visibilitychange",play);
  const visibility=new IntersectionObserver(records=>{onscreen=records[0].isIntersecting;play()});
  visibility.observe(world);
  const sizing=new ResizeObserver(()=>{cancelAnimationFrame(redraw);redraw=requestAnimationFrame(fit)});
  sizing.observe(world);
  listen(theme,"change",()=>{cacheKey="";fit()});
  function update(next) {
    if (signal.aborted) return;
    const old = state;
    state = next;
    if (state.paused) feedingPointer = null;
    if(!state.fish){aim=null;pointer=null;scatter=null;feedingPointer=null}
    if(old.scene!==state.scene||state.classic!==old.classic)gathering=null;
    if(old.scene!==state.scene||!state.motif)pivot=null;
    if(old.scene!==state.scene){
      aim=null;pointer=null;scatter=null;feedingPointer=null;circles=[];shooting=[];sparkles=[];nextComet=t+2.6;
      if(state.scene==="pond")circles.push({x:w*.58,y:h*.36,start:t-.8,life:3.2});
      if(state.scene==="sky"&&state.meteors)meteor(w*.55,h*.38,1.1,-.49);
    }
    populate(false);fit();
  }
  function interact(action) {
    if (!awake()) return;
    // Prefer exposed water. A dense page can cover the centre of a background.
    const bounds = world.getBoundingClientRect();
    const points = [[.53,.45],[.62,.85],[.9,.48],[.1,.6],[.96,.56],[.04,.58],[.5,.93],[.98,.64],[.02,.64]];
    const [u,v] = points.find(([x,y]) => document.elementFromPoint(bounds.left + w*x, bounds.top + h*y) === world) || points[0];
    const x=w*u,y=h*v;
    if(action==="feed" && state.fish) feed(x,y);
    if(action==="shower" && state.scene==="sky") shower(x,y);
    if(action==="gather" && state.scene==="glow"){
      gathering={x,y,start:t};burst(x,y);
    }
  }
  function destroy() {
    lifecycle.abort();
    visibility.disconnect();
    sizing.disconnect();
    cancelAnimationFrame(redraw);
    cancelAnimationFrame(ticket);
    for (const surface of [canvas,back,front,deep]) surface.width=surface.height=1;
    iceCache.clear();
  }
  fit();
  return {update, interact, destroy};
}
