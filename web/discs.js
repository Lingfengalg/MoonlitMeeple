// SPDX-License-Identifier: GPL-3.0-or-later
// Inch-space rendering. The client interpolates the authoritative trace and never decides a hit.
const tau=Math.PI*2;
const side=['','#207eb4','#d55638'],shade=['','#123148','#662617'],shine=['','#6fd6ec','#ffa46a'];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const size=1080, scale=size/30;

function circle(g,x,y,r,color,edge,width=.04){
  g.beginPath();g.arc(x,y,r,0,tau);
  if(color){g.fillStyle=color;g.fill();}
  if(edge){g.strokeStyle=edge;g.lineWidth=width;g.stroke();}
}
function path(g,x,y,u,v,color,width=.05){
  g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.lineWidth=width;g.strokeStyle=color;g.stroke();
}
function radial(g,x,y,r,...colors){
  const a=g.createRadialGradient(x-r*.35,y-r*.45,.001,x,y,r);
  colors.forEach((c,i)=>a.addColorStop(i/(colors.length-1),c));return a;
}
let base;
function wood(){
  if(base)return base;
  const c=base=document.createElement('canvas');c.width=c.height=size;
  const g=c.getContext('2d');g.translate(size/2,size/2);g.scale(scale,scale);
  circle(g,0,0,14.82,'#452b21','#bd8453',.08);
  circle(g,0,0,14.52,'#291d1d','#9a6840',.12);
  circle(g,0,0,14.36,'#1a1917','#543624',.06);
  circle(g,0,.22,13.15,'#311c12','#06090b',.12);
  circle(g,0,0,13,radial(g,0,0,14,'#f6d69f','#ebbc76','#d09657','#bc7441'),'#f5c587',.1);
  let seed=12;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  g.save();g.beginPath();g.arc(0,0,13,0,tau);g.clip();
  for(let i=0;i<1080;i++){
    const y=random()*29-14.5;
    g.beginPath();g.moveTo(-14,y);
    g.bezierCurveTo(-5,y+random()*.45,5,y+random()*.9,14,y-random()*.6);
    g.strokeStyle=i%4?'#5d341014':'#fffce24d';g.lineWidth=.012+random()*.025;g.stroke();
  }
  g.restore();
  for(const r of [4,8,12]){
    circle(g,0,0,r,null,'#522718',.074);
    circle(g,0,0,r+.076,null,'#fff6bd66',.024);
  }
  for(let i=0;i<4;i++){
    const a=tau*i/4+Math.PI/4,x=Math.cos(a),y=Math.sin(a);
    path(g,x*12,y*12,x*13,y*13,'#562c1f',.082);
  }
  for(let i=0;i<120;i++){
    const a=tau*i/120,x=Math.cos(a),y=Math.sin(a),r=i%5===0?14.18:14;
    path(g,x*13.82,y*13.82,x*r,y*r,i%5?'#b38b4b90':'#f6d99b',.038);
  }
  g.font='600 .54px Georgia';g.fillStyle='#542916a6';g.textAlign='center';g.textBaseline='middle';
  for(let i=0;i<4;i++){
    g.rotate(Math.PI/2);
    for(const [r,txt] of [[2.85,'15'],[6.8,'10'],[10.8,'5']])g.fillText(txt,0,-r);
  }
  circle(g,0,0,.76,'#7e4821','#fbdd9b',.06);
  circle(g,0,0,.6875,'#26170d','#5d3622',.045);
  circle(g,0,.065,.57,'#120e0a');
  for(let i=0;i<8;i++){
    const a=(2*i+1)*Math.PI/8,x=4*Math.cos(a),y=4*Math.sin(a);
    circle(g,x+.043,y+.13,.225,'#2c170992');
    circle(g,x,y,.205,'#231917','#512714');
    circle(g,x,y-.077,.19,radial(g,x,y-.077,.21,'#f2c687','#8d5c32','#321e15'));
  }
  return c;
}
function disc(g,x,y,owner,ghost=false){
  const r=.625;
  if(ghost)g.globalAlpha=.83;
  circle(g,x+.06,y+.14,r+.03,'#2f1d1580');
  circle(g,x,y+.095,r,shade[owner]);
  circle(g,x,y,r,radial(g,x,y,r,shine[owner],side[owner],shade[owner]),'#f9deb3a8',.03);
  circle(g,x,y,r*.71,null,'#fff3ca70',.032);circle(g,x,y,r*.6,null,shade[owner],.025);
  g.globalAlpha=1;
}
function board(canvas,data,s,aim,trace){
  const g=canvas.getContext('2d');g.drawImage(wood(),0,0);g.save();g.translate(size/2,size/2);g.scale(scale,scale);
  if(!data.over){
    g.lineWidth=.29;g.strokeStyle=side[data.turn];g.beginPath();
    const a=data.turn===1?Math.PI/4:Math.PI*1.25;g.arc(0,0,14.6,a,a+Math.PI/2);g.stroke();
  }
  if(trace)for(const [,owner,x,y] of trace)disc(g,x,y,owner);
  else{
    for(const d of data.discs)disc(g,d.x,d.y,d.owner);
    if(aim){
      const [ax,ay]=origin(data.turn,s.offset);
      g.setLineDash([.27,.20]);path(g,ax,ay,s.x,s.y,'#ffedb6',.15);path(g,ax,ay,s.x,s.y,'#17383b',.07);g.setLineDash([]);
      disc(g,ax,ay,data.turn,true);
      circle(g,ax,ay,.77,null,'#ffffe4',.09);
      circle(g,s.x,s.y,.52,null,'#fff4ac',.08);
      path(g,s.x-.83,s.y,s.x+.83,s.y,'#fff4ac',.062);path(g,s.x,s.y-.83,s.x,s.y+.83,'#fff4ac',.062);
    }
  }
  g.restore();
}
function origin(pid,offset){
  const a=offset*Math.PI/180,r=pid===1?12:-12;
  return [r*Math.sin(a),r*Math.cos(a)];
}
function playTrace(canvas,p,s,own){
  if(!p.last||s.shown===p.last.id||matchMedia('(prefers-reduced-motion: reduce)').matches){
    board(canvas,p,s,own);return;
  }
  s.shown=p.last.id;
  const frames=p.last.frames;
  const t=performance.now(),ms=clamp(frames.length*24,260,1040),id=s.animation=Symbol();
  const draw=now=>{
    if(id!==s.animation||!canvas.isConnected)return;
    const i=Math.floor((now-t)/ms*frames.length);
    if(i<frames.length){board(canvas,p,s,false,frames[Math.max(0,i)]);requestAnimationFrame(draw);}
    else board(canvas,p,s,own);
  };
  draw(t);
}
export function discView(ui,state,p,s,send){
  const {left,center,right,controls,button,box,el,stat}=ui;
  const own=state.me===p.turn&&!p.over;
  const canvas=el('canvas','tb-disc');canvas.width=canvas.height=size;
  canvas.setAttribute('aria-label','加拿大弹棋盘。点盘面瞄准，或从棋子向后拉调节力度。');
  canvas.dataset.testid='disc-board';
  center.append(canvas);
  left.append(box('tb-stats',stat('轮次',p.round+' / 4'),stat('本轮击数',p.shot+' / 16')));
  const score=box('disc-score');
  score.append(box('disc-row',el('span','','本轮'),el('b','','分数'),el('b','','进洞')));
  for(const i of [0,1])score.append(box('disc-row',el('span','',i?'红方':'蓝方'),el('b','',p.score[i]),el('b','',p.holes[i])));
  left.append(score);
  if(p.history.length){
    const tally=box('tb-history disc-history',el('h3','','分轮记录'));
    for(const item of p.history)tally.append(box('disc-row',el('span','','第 '+item.round+' 轮'),el('b','',item.score.join(' : ')),el('span','',item.points.join(' / '))));
    left.append(tally);
  }
  const freeAt=a=>{
    const [x,y]=origin(state.me,a);return p.discs.every(d=>Math.hypot(d.x-x,d.y-y)>=1.25);
  };
  const offsets=Array.from({length:91},(_,i)=>i-45).sort((a,b)=>Math.abs(a)-Math.abs(b));
  s.offset=offsets.find(freeAt)??0;s.x=0;s.y=0;s.power=50;
  let drawing=false;
  const redraw=()=>{
    s.animation=null;
    board(canvas,p,s,own);
  };
  if(own){
    const shots=button('弹出棋子',()=>{redraw();send({op:'shoot',offset:s.offset,power:s.power,x:s.x,y:s.y});},'tb-btn main','shoot');
    const reset=button('瞄准中心',()=>{s.x=s.y=0;redraw();},'tb-quiet','center');
    const labels={};
    function slider(caption,k,min,max){
      const input=el('input'),value=el('b','',s[k]);
      input.type='range';input.min=min;input.max=max;input.value=s[k];input.dataset.testid=k;
      input.setAttribute('aria-label',caption);
      input.oninput=()=>{s[k]=+input.value;value.textContent=input.value;redraw();};
      labels[k]=v=>{s[k]=v;input.value=v;value.textContent=v;};
      const field=el('label','tb-range');field.append(el('span','',caption),input,value);return field;
    }
    controls.append(slider('起点','offset',-45,45),slider('力度','power',1,100),shots,reset);
    const point=e=>{const r=canvas.getBoundingClientRect();return [clamp((e.clientX-r.left)/r.width*30-15,-15,15),clamp((e.clientY-r.top)/r.height*30-15,-15,15)];};
    let mode,ax,ay;
    const aim=e=>{
      const [x,y]=point(e);
      if(mode==='pull'){
        const dist=Math.hypot(x-ax,y-ay);
        if(dist<.12)return;
        const f=12/dist;
        s.x=clamp(ax+(ax-x)*f,-20,20);s.y=clamp(ay+(ay-y)*f,-20,20);
        labels.power(clamp(Math.round(dist*20),1,100));
      }else if(mode==='arc'){
        const sign=state.me===1?1:-1;
        labels.offset(clamp(Math.round(Math.atan2(x*sign,y*sign)*180/Math.PI),-45,45));
      }else{s.x=x;s.y=y;}
      redraw();
    };
    canvas.onpointerdown=e=>{
      e.preventDefault();canvas.setPointerCapture(e.pointerId);drawing=true;
      const [x,y]=point(e);[ax,ay]=origin(state.me,s.offset);
      mode=Math.hypot(x-ax,y-ay)<1.1?'pull':(Math.hypot(x,y)>11.35&&Math.abs(x)<Math.abs(y)&&y*(state.me===1?1:-1)>0)?'arc':'aim';
      aim(e);
    };
    canvas.onpointermove=e=>{if(drawing)aim(e);};
    canvas.onpointerup=canvas.onpointercancel=()=>{drawing=false;};
    right.insertBefore(el('p','tb-note disc-hint','点盘面瞄准，沿底线换位。也可从棋子向后拉，确认后弹出。'),controls.nextSibling);
  }else if(!p.over){
    controls.append(el('p','tb-note','每轮各弹 8 枚。压线按较低分区计，进洞加 20 分。'));
  }
  if(p.last&&p.last.frames?.length){
    const replay=button('回看上一击',()=>{s.shown=null;playTrace(canvas,p,s,own);},'tb-quiet','replay');
    controls.append(replay);
  }
  playTrace(canvas,p,s,own);
}
