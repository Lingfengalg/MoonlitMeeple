// SPDX-License-Identifier: GPL-3.0-or-later
// One input per stroke. Everything before confirmation is local to this view.
const H=36.9,R=1.55,S=2.02,W=82,TAU=2*Math.PI;
const prior=new WeakMap(),bits=new Map();
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const side=i=>i===1?'白':'黑';
const name=(s,i)=>s.players.find(x=>x.id===i)?.name??'';
const baseX=b=>Math.abs(b)===100?b*.235:b*.2;
const radians=a=>a*Math.PI/180;
function node(tag,cls,label=''){
  const n=document.createElement(tag);
  n.className='cr-'+cls;n.textContent=label;
  return n;
}
const block=(cls,label)=>node('div',cls,label);
const mark=(el,id)=>{el.dataset.testid='cr-'+id;return el;};
function button(id,text,fn){
  const b=mark(node('button',id,text),id);
  b.type='button';b.onclick=fn;return b;
}
function grad(g,...colors){
  colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));return g;
}
function circle(c,x,y,r,fill,line,w=.1){
  c.beginPath();c.arc(x,y,r,0,TAU);
  if(fill){c.fillStyle=fill;c.fill();}
  if(line){c.strokeStyle=line;c.lineWidth=w;c.stroke();}
}
function path(c,coords,stroke,w=.1,fill){
  c.beginPath();c.moveTo(...coords[0]);
  for(const pair of coords.slice(1))c.lineTo(...pair);
  if(fill){c.closePath();c.fillStyle=fill;c.fill();}
  c.lineWidth=w;c.strokeStyle=stroke;c.stroke();
}
function square(c,r,round,fill,line,w){
  c.beginPath();c.roundRect(-r,-r,2*r,2*r,round);
  if(fill){c.fillStyle=fill;c.fill();}
  if(line){c.strokeStyle=line;c.lineWidth=w;c.stroke();}
}
function wood(c,span,amount){
  let n=4129;
  const rand=()=>{n=(n*16807)%2147483647;return n/2147483647;};
  for(let k=0;k<amount;k++){
    const y=rand()*2*span-span,t=rand();
    c.lineWidth=.015+t*.069;
    c.strokeStyle=rand()>.5?'#88360915':'#fff3b825';
    c.beginPath();c.moveTo(-span,y);
    c.bezierCurveTo(-15,y+rand()*2-1,14,y+rand()*2-1,span,y+rand()-.5);
    c.stroke();
  }
}
function lacquer(size){
  if(bits.has(size))return bits.get(size);
  const board=document.createElement('canvas');
  board.width=board.height=size;
  const c=board.getContext('2d'),scale=size/W;
  c.setTransform(scale,0,0,scale,size/2,size/2);
  const ink='#4c2a1c',red='#a7302a';
  square(c,40.85,2.05,'#271510','#ce975e',.16);
  c.save();
  square(c,40.55,1.84,grad(c.createLinearGradient(-40,-40,36,36),
    '#693622','#ac6038','#4b2419','#804128','#462216','#8e4a2c'));
  c.clip();wood(c,41,490);c.restore();
  square(c,40,1.36,null,'#f5c68a91',.14);
  square(c,37.5,.54,'#341911','#d1a37290',.13);
  c.save();
  square(c,H,.34,grad(c.createLinearGradient(-26,-28,28,36),
    '#e1af77','#f4d59e','#f8dca9','#e9be86','#f5d59d'));
  c.clip();wood(c,H,520);
  square(c,H,.3,null,'#4817013d',.86);
  square(c,H,.3,null,'#4018037a',.27);c.restore();
  for(let j=0;j<4;j++){
    // Brass mitres and miniature inlaid diamonds.
    path(c,[[37.2,-37.2],[40.2,-40.2]],'#371b14',.17);
    for(const x of [-29,0,29]){
      path(c,[[x-1.28,-38.72],[x,-39.28],[x+1.28,-38.72],[x,-38.16]],
        '#f2c587',.08,'#dbaf70');
      circle(c,x,-38.72,.17,'#50332a');
    }
    for(const x of [-23.5,23.5]){
      circle(c,x,25.15,1.64,null,ink,.17);
      circle(c,x,25.15,1.28,red);
      circle(c,x,25.15,1.02,null,'#e8b97a',.06);
    }
    path(c,[[-23.5,23.51],[23.5,23.51]],ink,.13);
    path(c,[[-23.5,26.79],[23.5,26.79]],ink,.52);
    // Directional arrow and crescent at the diagonal.
    path(c,[[15.5,15.5],[31.82,31.82]],ink,.15);
    path(c,[[29.24,30.5],[31.82,31.82],[30.5,29.24],[30.61,30.61]],ink,.07,ink);
    c.beginPath();c.arc(15.5,15.5,3.22,1.15,TAU+.42);
    c.strokeStyle=ink;c.lineWidth=.145;c.stroke();
    circle(c,15.5,15.5,.31,red);
    circle(c,34.675,34.675,2.47,'#66381c','#f7d797',.12);
    circle(c,34.675,34.675,2.25,grad(c.createRadialGradient(34.9,35,.15,34.65,34.65,2.25),
      '#0d0909','#190f0c','#291710','#170c0a'),'#402317',.13);
    c.rotate(TAU/4);
  }
  circle(c,0,0,8.52,null,ink,.13);
  circle(c,0,0,8.17,null,red,.19);
  for(let j=0;j<16;j++){
    path(c,[[0,-7.87],[.87,-4.13],[0,-2.36],[-.87,-4.13]],ink,.075,j%2?ink:red);
    path(c,[[0,-7.52],[.57,-4.1],[0,-2.62]],'#e6b77e',.05,'#e6b77e');
    circle(c,1.47,-7.45,.15,red);c.rotate(TAU/16);
  }
  circle(c,0,0,2.16,null,ink,.15);
  circle(c,0,0,1.59,red,ink,.14);
  bits.clear();bits.set(size,board);return board;
}
function piece(c,i,x,y){
  const kind=i===0?0:i===19?3:i<10?1:2;
  const r=i===0?S:R;
  const [shine,main,dark,bevel,edge]=[
    ['#84e4cb','#217b78','#0b4245','#fae1ae','#153836'],
    ['#fffef1','#fceac6','#c8935e','#c9a271','#866646'],
    ['#6b5e55','#352c2d','#150f10','#7b6b59','#140e0c'],
    ['#ff8b72','#df392d','#902116','#ffc68f','#74241e']
  ][kind];
  circle(c,x+.14,y+.28,r+.16,'#49220d38');
  circle(c,x+.08,y+.16,r+.06,'#311a1066');
  circle(c,x,y+.09,r,dark,edge,.105);
  circle(c,x,y-.1,r-.05,grad(c.createLinearGradient(x-.65*r,y-r,x+r*.44,y+r),shine,main,dark));
  circle(c,x,y-.09,r*.79,null,bevel,.078);
  circle(c,x,y-.09,r*.63,grad(c.createLinearGradient(x,y-r,x,y+r),main,shine,main),edge,.048);
  if(kind===0||kind===3){
    c.save();c.translate(x,y-.09);
    for(let k=0;k<8;k++){
      path(c,[[0,-.62*r],[.15*r,-.29*r],[0,0],[-.15*r,-.29*r]],bevel,.045,bevel);
      c.rotate(TAU/8);
    }
    circle(c,0,0,.25*r,main,bevel,.06);c.restore();
  }
}
function preview(c,discs,x,y,a,power){
  const ux=Math.sin(a),uy=-Math.cos(a);
  let d=Math.min((H-S-Math.sign(ux)*x)/(Math.abs(ux)||1e-8),
                 (H-S-Math.sign(uy)*y)/(Math.abs(uy)||1e-8));
  let target=null;
  for(const [i,px,py] of discs){
    const vx=px-x,vy=py-y,proj=vx*ux+vy*uy;
    const rad=(R+S)**2-(vx*uy-vy*ux)**2;
    if(rad<=0||proj<=0)continue;
    const reach=proj-Math.sqrt(rad);
    if(reach<d){d=reach;target=[i,px,py];}
  }
  const distance=420*(power/100)**2;
  const short=distance<d;
  d=Math.min(d,distance);
  const end=[x+d*ux,y+d*uy],tone=short?'#9f291f':'#075e60';
  c.save();
  c.lineCap='round';
  path(c,[[x,y],end],'#fffceac9',.42);
  c.setLineDash([.88,.54]);path(c,[[x,y],end],tone,.21);c.setLineDash([]);
  circle(c,...end,S,'#fffdee2c',tone,.13);
  if(!short&&target){
    const [,px,py]=target;
    const dx=(px-end[0])/(R+S),dy=(py-end[1])/(R+S);
    const l=Math.min(10,(H-R-Math.sign(dx)*px)/(Math.abs(dx)||1e-7),
                        (H-R-Math.sign(dy)*py)/(Math.abs(dy)||1e-7));
    const tx=px+l*dx,ty=py+l*dy;
    path(c,[[px,py],[tx,ty]],'#fff8d9',.44);
    path(c,[[px,py],[tx,ty]],tone,.21);circle(c,tx,ty,.28,tone);
  }
  c.restore();piece(c,0,x,y);
  return short?'力度偏小，母子将在虚线末端停下':target?
    '首触 · '+(target[0]===19?'红后':target[0]<10?'白子':'黑子'):'首触 · 库边';
}
function frames(rows,sign){
  const m=new Map();
  return rows.map(row=>{
    for(let i=0;i<row.length;i+=3){
      if(row[i+1]===999)m.delete(row[i]);
      else m.set(row[i],[row[i],sign*row[i+1]/10,sign*row[i+2]/10]);
    }
    return new Map(m);
  });
}
function describe(hit){
  const parts=[side(hit.player)+'方'];
  for(const [what,n] of [['白',hit.sunk.filter(i=>i>=1&&i<=9).length],['黑',hit.sunk.filter(i=>i>=10&&i<=18).length]]){
    if(n)parts.push(what+'子 × '+n);
  }
  if(hit.sunk.includes(19))parts.push('红后');
  if(hit.returned.includes(19))parts.push('红后复位');
  return parts.concat(hit.events).join(' · ');
}
function player(s,id){
  const p=s.position,count=p.potted[id-1];
  const box=mark(block('player'),'seat-'+id);
  if(id===p.turn)box.classList.add('cr-active');
  const info=block('player-title');
  info.append(node('i','token cr-token-'+id),node('b','name',name(s,id)),
    node('small','me',s.me===id?'我执'+side(id):side(id)+'方'));
  const tally=node('strong','count',count+' / 9');
  const rack=block('rack');
  for(let i=0;i<9;i++)rack.append(node('span',i<count?'token cr-token-'+id:'empty'));
  if(p.due[id-1])rack.append(node('small','debt','欠 '+p.due[id-1]));
  box.append(info,tally,rack);return box;
}
function control(key,caption,min,max,step,fn){
  const wrap=node('label','field');
  const head=block('caption',caption);
  const read=node('output','read');
  const input=mark(node('input','slider'),key);
  input.type='range';input.min=min;input.max=max;input.step=step;
  input.setAttribute('aria-label',caption);
  input.oninput=()=>fn(Number(input.value));
  head.append(read);wrap.append(head,input);
  return {wrap,input,read};
}

export function render(root,s,send){
  const p=s.position,me=s.me,mine=p.turn===me,sign=me===1?1:-1;
  const prev=prior.get(root),play=prev?.shot===p.shot-1&&p.last?.frames?.length>1
    &&!matchMedia('(prefers-reduced-motion: reduce)').matches;
  prev?.stop();
  const local=p.discs.map(([i,x,y])=>[i,x*sign/100,y*sign/100]);
  const layout=block('layout'),table=block('table'),sidecar=block('side');
  const canvas=mark(node('canvas','board'),'board');
  canvas.width=canvas.height=innerWidth<=620?984:1312;
  canvas.setAttribute('aria-label','印度弹棋棋盘，点击瞄准，亦可使用滑杆调节底线、角度与力度');
  const c=canvas.getContext('2d'),wood= lacquer(canvas.width);
  const scale=canvas.width/W;
  c.setTransform(scale,0,0,scale,canvas.width/2,canvas.height/2);
  let anim=0,drag=null,sent=false;
  const skip=button('skip','跳过回放',()=>stop());
  skip.hidden=!play;
  table.append(canvas,skip);
  const band=block('band');
  band.append(node('span','word','CARROM'),node('span','number','第 '+p.shot+' 击'));
  const players=block('players');
  players.append(player(s,me),player(s,3-me));
  const queen=mark(block('queen'),'queen');
  const label=p.queen?side(p.queen)+'方已掩护':p.cover?side(p.cover)+'方下一击须进己子':'待掩护';
  queen.append(node('i','gem','✦'),node('b','queen-text','红后'),node('span','queen-value',label));
  const command=block('command');
  const title=mark(node('h2','title',p.over?name(s,p.winner)+' 获胜':mine?
    p.opening?'请开盘':p.cover?'请掩护红后':'轮到你发射':name(s,p.turn)+' 正在瞄准'),p.over?'result':'turn');
  title.setAttribute('role','status');
  const note=node('p','note');
  command.append(title,note);
  const history=block('history');
  const ribbon=block('ribbon');
  ribbon.append(node('b','label','击球记录'),node('span','total','最近四击'));
  history.append(ribbon);
  if(!p.history.length)history.append(node('p','emptylog','白方开盘。进己子可继续，母子落袋须还子。'));
  else p.history.slice().reverse().forEach((hit,k)=>{
    const item=block('entry');
    item.append(node('span','order',String(p.shot-k).padStart(2,'0')),node('span','log',describe(hit)));
    history.append(item);
  });
  const nearest=value=>{
    const valid=p.ranges.map(([lo,hi])=>clamp(value,lo,hi));
    return valid.sort((a,b)=>Math.abs(a-value)-Math.abs(b-value))[0]??0;
  };
  const aim=prev?.shot===p.shot&&prev.mine===mine?{...prev.aim}:
    {op:'shoot',base:nearest(0),angle:0,power:p.opening?78:37};
  const controls=block('controls');
  const spot=control('base','底线',-100,100,1,v=>{stop();aim.base=nearest(v);update();});
  const angle=control('angle','角度',-180,180,.1,v=>{stop();aim.angle=v;update();});
  const power=control('power','力度',1,100,.01,v=>{stop();aim.power=v;update();});
  const tools=block('tools');
  const hint=button('hint','建议球路',()=>{
    stop();Object.assign(aim,p.hint);update();
    hint.setAttribute('aria-pressed','true');
  });
  const fire=button('fire','发 射',()=>{
    stop();if(sent||!mine)return;
    if(send({...aim})!==false){
      sent=true;
      for(const b of controls.querySelectorAll('button,input'))b.disabled=true;
    }
  });
  tools.append(hint,fire);
  const target=mark(block('target'),'target');
  controls.append(spot.wrap,angle.wrap,power.wrap,target,tools);
  if(p.over){
    const {base,bonus,kind,points}=p.result;
    note.textContent=kind+' · 基础 '+base+' 分'+(bonus?' ＋ 红后 '+bonus+' 分':'');
    command.append(mark(block('score','本盘 '+points+' 分'),'points'));
  }else if(mine){
    note.textContent=p.row===25.15?'点击棋盘瞄准，调好力度后发射。':'底线被挡，已临时移至内侧。';
    command.append(controls);
  }else{
    note.textContent='你执'+side(me)+'子，等待对方发射。';
    const rules=block('rules');
    rules.append(node('b','rule-title','收子与计分'),node('p','guide',
      '己子落袋可连击。取红后后须同击或下一击再进己子。红后未收，先清掉己子会判负。'),
      node('p','guide','胜者按对方余子得分，若已亲自掩护红后再加三分。'));
    command.append(rules);
  }
  sidecar.append(band,players,queen,command,history);
  layout.append(table,sidecar);root.replaceChildren(layout);
  root.dataset.revision=String(s.revision);
  root.dataset.mine=String(mine);
  prior.set(root,{shot:p.shot,mine,aim,stop:()=>cancelAnimationFrame(anim)});

  function paint(discs,showAim){
    c.drawImage(wood,-W/2,-W/2,W,W);
    if(showAim){
      const y=p.row;
      c.lineCap='round';
      for(const [lo,hi] of p.ranges){
        path(c,[[baseX(lo),y],[baseX(hi),y]],'#14797060',.28);
      }
      target.textContent=preview(c,local,baseX(aim.base),y,radians(aim.angle),aim.power);
    }
    for(const [i,x,y] of discs)piece(c,i,x,y);
  }
  function update(){
    spot.input.value=aim.base;spot.read.textContent=aim.base===0?'居中':(aim.base>0?'右 ':'左 ')+Math.abs(aim.base);
    angle.input.value=aim.angle;angle.read.textContent=aim.angle.toFixed(1)+'°';
    power.input.value=aim.power;power.read.textContent=Math.round(aim.power)+'%';
    hint.setAttribute('aria-pressed','false');
    paint(local,mine);
  }
  function stop(){
    if(anim){cancelAnimationFrame(anim);anim=0;skip.hidden=true;update();}
  }
  function point(e){
    const box=canvas.getBoundingClientRect();
    return [(e.clientX-box.left)/box.width*W-W/2,(e.clientY-box.top)/box.height*W-W/2];
  }
  function aimAt(e){
    const [x,y]=point(e),dx=x-baseX(aim.base),dy=y-p.row;
    if(drag==='base'){
      aim.base=nearest(clamp(Math.round(x*5),-100,100));
    }else if(Math.hypot(dx,dy)>.6){
      aim.angle=Number((Math.atan2(dx,-dy)*180/Math.PI).toFixed(3));
    }
    update();
  }
  canvas.onpointerdown=e=>{
    stop();
    if(!mine||sent||!e.isPrimary||e.button!==0)return;
    const [x,y]=point(e);
    drag=Math.hypot(x-baseX(aim.base),y-p.row)<2.6?'base':'angle';
    canvas.setPointerCapture(e.pointerId);
    aimAt(e);
  };
  canvas.onpointermove=e=>{if(drag&&e.isPrimary)aimAt(e);};
  canvas.onlostpointercapture=canvas.onpointercancel=()=>{drag=null;};
  update();
  if(play){
    const film=frames(p.last.frames,sign),t0=performance.now();
    const duration=clamp(38*film.length,240,660);
    const tick=now=>{
      if(!layout.isConnected)return;
      const u=clamp((now-t0)/duration,0,1)*(film.length-1);
      const idx=Math.floor(u),gap=u-idx;
      if(idx+1>=film.length){stop();return;}
      const row=[];
      for(const [i,[,x,y]] of film[idx]){
        const next=film[idx+1].get(i);
        if(next)row.push([i,x+(next[1]-x)*gap,y+(next[2]-y)*gap]);
        else if(gap<.45)row.push([i,x,y]);
      }
      paint(row,false);anim=requestAnimationFrame(tick);
    };
    anim=requestAnimationFrame(tick);
  }
}
