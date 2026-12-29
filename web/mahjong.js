// SPDX-License-Identifier: GPL-3.0-or-later
// Four winds · original porcelain faces, engraved felt and a rotating brass dial.
// All scoring, waits and commands come from the local authoritative table.
const family='"STKaiti","KaiTi","Songti SC","SimSun",serif';
const titles=[...Array.from('万筒条').flatMap(s=>Array.from('一二三四五六七八九',x=>x+s)),...'东南西北中发白'];
const digits='一二三四五六七八九', windGlyph={'东':'東','南':'南','西':'西','北':'北'};
const words={hu:'和牌',self:'自摸',ron:'点和',rob:'抢杠和',discard:'打出',ting:'报听',chi:'吃',peng:'碰',gang:'明杠',an:'暗杠',add:'加杠',pass:'过',next:'下一局'};
const ink='#172f41', red='#ae2d23', jade='#006d53', blue='#194c7a', ivory='#fff3d8';
const signed=n=>n>0?'+'+n:String(n);
const topat=(p,d)=>(p-1+d+4)%4+1;
const slot=(pid,me)=>(pid-me+4)%4;
const test=(el,key)=>{el.dataset.testid='mahjong-'+key;return el;};
function el(tag,cls='',value){
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(value!==undefined)e.textContent=String(value);
  return e;
}
function group(cls,...children){
  const n=el('div',cls);
  n.append(...children.filter(x=>x!=null));
  return n;
}
function button(label,key,handler,cls=''){
  const b=test(el('button',cls,label),key);
  b.type='button';b.onclick=handler;return b;
}
function canvas(w,h){
  const c=el('canvas');c.width=w;c.height=h;c.setAttribute('aria-hidden','true');return c;
}
function stroke(c,points,color,width=1,close=false,fill=null){
  c.beginPath();c.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
  if(close)c.closePath();
  if(fill){c.fillStyle=fill;c.fill();}
  if(color){c.lineWidth=width;c.strokeStyle=color;c.stroke();}
}
function circle(c,x,y,r,fill,line=null,w=1){
  c.beginPath();c.arc(x,y,r,0,2*Math.PI);
  if(fill){c.fillStyle=fill;c.fill();}
  if(line){c.lineWidth=w;c.strokeStyle=line;c.stroke();}
}
function glyph(c,label,x,y,size,color,scale=1){
  c.save();c.translate(x,y);c.scale(1,scale);
  c.font='900 '+size+'px '+family;c.textAlign='center';c.textBaseline='middle';
  c.fillStyle='#fffef1';c.fillText(label,0,1.35);
  c.fillStyle=color;c.fillText(label,0,0);c.lineWidth=.8;c.strokeStyle=color;c.strokeText(label,0,0);
  c.restore();
}
function dot(c,x,y,r,tone){
  circle(c,x,y,r,tone);
  circle(c,x,y,r*.73,ivory);
  circle(c,x,y,r*.51,tone);
  circle(c,x,y,r*.18,ivory);
}
function bamboo(c,x,y,s,color){
  c.save();c.translate(x,y);c.scale(s,s);
  c.lineCap='round';c.lineJoin='round';
  stroke(c,[-4,-11,-3,-2,-4,11,4,11,3,1,4,-11],color,2,true,color);
  stroke(c,[-6,-11,6,-11],color,4);stroke(c,[-6,11,6,11],color,4);
  stroke(c,[-6,.5,6,.5],color,4);
  stroke(c,[-2,-8,-2,-3],ivory,1.55);stroke(c,[-2,3,-2,8],ivory,1.55);
  c.restore();
}
function kingfisher(c){
  // Curved wings, ink tail and vermilion crown on a bamboo perch.
  const feather=(ax,ay,bx,by,cx,cy,dx,dy,color)=>{
    c.beginPath();c.moveTo(ax,ay);c.quadraticCurveTo(bx,by,cx,cy);
    c.quadraticCurveTo(dx,dy,ax,ay);c.fillStyle=color;c.fill();
  };
  c.save();c.lineCap='round';
  stroke(c,[13,112,86,99],jade,5);stroke(c,[55,106,74,116],jade,2.5);
  feather(62,105,77,88,89,92,82,101,jade);
  feather(75,114,80,109,88,120,81,124,jade);
  stroke(c,[47,87,49,105,43,108],red,3);
  stroke(c,[57,88,61,103,56,105],red,3);
  feather(43,63,27,110,12,125,15,81,blue);
  feather(45,63,31,111,28,123,23,89,jade);
  c.beginPath();c.moveTo(32,51);c.bezierCurveTo(39,8,79,17,75,39);
  c.bezierCurveTo(69,66,89,82,55,95);c.bezierCurveTo(34,97,20,79,32,51);
  c.fillStyle=jade;c.fill();
  feather(68,45,82,85,55,92,74,76,red);
  feather(60,42,63,85,19,97,17,49,blue);
  for(let n=0;n<4;n++)feather(56-n*4,49+n*3,56-n*4,74+n*3,21+n*4,87-n*3,34,84-n*6,ivory);
  feather(39,33,55,11,70,27,57,26,red);
  stroke(c,[72,33,91,42,69,41],ink,1,true,red);
  circle(c,63,33,5,ivory);circle(c,64,33,2.8,ink);
  stroke(c,[49,38,59,43,68,43],ivory,2.4);c.restore();
}
function spots(n){
  const grid=(cols,rows)=>Array.from({length:rows},(_,j)=>cols.map(x=>[x,28+j*80/(rows-1)])).flat();
  return [
    [],[],[[50,42],[50,94]],[[28,28],[50,68],[72,108]],grid([28,72],2),
    [...grid([26,74],2),[50,68]],grid([28,72],3),
    [[25,22],[48,38],[72,53],[27,81],[73,81],[27,112],[73,112]],
    grid([28,72],4),grid([22,50,78],3)
  ][n];
}
const patterns=new Map();
function paint(t){
  if(patterns.has(t))return patterns.get(t);
  const out=canvas(150,204),c=out.getContext('2d');
  c.scale(1.5,1.5);c.lineCap='round';c.lineJoin='round';
  const n=t%9+1;
  if(t<9){
    glyph(c,digits[n-1],50,34,58,ink,.94);
    glyph(c,'萬',50,95,60,red,.96);
  }else if(t===9){
    circle(c,50,68,40,jade);circle(c,50,68,36,ivory);
    circle(c,50,68,33,blue);circle(c,50,68,29.5,ivory);
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      circle(c,50+Math.cos(a)*23,68+Math.sin(a)*23,5.1,jade);
    }
    dot(c,50,68,17,red);
  }else if(t===18)kingfisher(c);
  else if(t<27){
    const palette=[blue,jade,red];
    spots(n).forEach(([x,y],i)=>{
      const color=n===5&&i===4?red:n===7?(i<3?red:jade):n===9?palette[Math.floor(i/3)]:n===2||n===4||n===6?(i%2?jade:blue):palette[i%3];
      if(t<18)dot(c,x,y,n===2?22:n===8||n===9?12.8:n===7?13.7:n===3?17:17.9,color);
      else bamboo(c,x,y,n<5?1.42:n===7?.92:n===8?.85:1.12,color===blue?jade:color);
    });
  }else if(t===33){
    c.strokeStyle=blue;c.lineWidth=6;c.strokeRect(15,16,70,104);
    c.lineWidth=2.8;c.strokeRect(22,23,56,90);
    for(const x of [23,77])for(const y of [23,113]){
      const u=x===23?1:-1,v=y===23?1:-1;
      stroke(c,[x+u*14,y,x+u*14,y+v*7,x+u*7,y+v*7,x+u*7,y+v*14,x,y+v*14],blue,3);
    }
  }else glyph(c,'東南西北中發'[t-27],50,65,78,t===31?red:t===32?jade:ink,1.1);
  patterns.set(t,out);return out;
}
function tile(t,small=true){
  const node=el('span','mj-tile');
  if(t===null){node.classList.add('mj-back');node.title='背面';return node;}
  const glyph=small?canvas(60,82):canvas(124,169),ctx=glyph.getContext('2d');
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(paint(t),0,0,glyph.width,glyph.height);
  node.title=titles[t];node.dataset.face=String(t);node.append(glyph);return node;
}

function landscape(){
  const out=canvas(1500,700);out.className='mj-engraving';
  const c=out.getContext('2d');
  c.lineCap='round';c.lineJoin='round';
  let seed=7361;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  // A pair of distant ink ridges cut through bands of mist.
  for(const dir of [1,-1]){
    c.save();if(dir===-1){c.translate(1500,700);c.rotate(Math.PI);}
    for(let j=0;j<4;j++){
      const top=[],base=143+j*43;
      for(let x=0;x<=705;x+=5){
        const high=61*Math.exp(-(((x-167-31*j)/101)**2))+48*Math.exp(-(((x-395+j*13)/91)**2));
        const y=base-(high+9*Math.sin(x/33+j)+5*Math.sin(x/12+j)+rand()*7);
        top.push(x,y);
      }
      const gradient=c.createLinearGradient(0,base-81,0,base+16);
      gradient.addColorStop(0,'rgba(144,214,179,'+(.16-.019*j)+')');gradient.addColorStop(1,'rgba(119,203,170,0)');
      stroke(c,[...top,705,base+19,0,base+19],null,0,true,gradient);
      stroke(c,top,'rgba(188,228,181,.115)',1.4);
      for(let i=0;i<48;i++){
        const k=Math.floor(rand()*110)*2;
        stroke(c,[top[k],top[k+1],top[k]-rand()*16,top[k+1]+rand()*28],'#cee1a91b',1);
      }
    }
    for(let j=0;j<21;j++){
      const points=[];
      for(let x=0;x<586;x+=6)points.push(x,207+j*4+6*Math.sin(x/57+j*.13)+.002*(x-245)*.03*(x-245));
      stroke(c,points,'#d2d9a30b',1);
    }
    c.restore();
  }
  // Slender bamboo sprays in the corners of the felt.
  function branch(x,y,angle,n){
    c.save();c.translate(x,y);c.rotate(angle);
    const color=n>2?'#a7debb39':'#b1e3bf33';
    stroke(c,[0,0,0,-82],color,n*.93);
    c.translate(0,-82);stroke(c,[-3,0,3,0],color,n*1.2);
    for(const side of [-1,1]){
      c.save();c.rotate(side*(.56+rand()*.49));
      c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(-12,-30,6,-60);c.quadraticCurveTo(7,-34,0,0);
      c.fillStyle='#b1dfaf28';c.fill();c.restore();
    }
    if(n>1){branch(0,0,.18-rand()*.38,n-1);if(n===3)branch(0,0,-.75,2);}
    c.restore();
  }
  branch(0,626,.58,4);branch(1520,283,-.65,4);
  for(let i=0;i<16000;i++){
    c.fillStyle=i%2?'#fbffcf0b':'#001d1a16';c.fillRect(rand()*1500,rand()*700,1.25,1);
  }
  return out;
}
function seal(){
  const face=canvas(360,360),c=face.getContext('2d');
  c.translate(180,180);c.lineCap='round';
  for(const [r,width,tone] of [[174,3,'#d4b871'],[166,1.2,'#cdad61'],[145,1,'#e0c88f'],[107,1.6,'#bc975c'],[101,1,'#5e7155']]){
    circle(c,0,0,r,null,tone,width);
  }
  for(let i=0;i<80;i++){
    c.rotate(Math.PI/40);
    stroke(c,[0,-161,0,i%5?-156:-149],i%5?'#d5b97894':'#efd091',i%5?1.8:3);
  }
  for(let i=0;i<4;i++){
    c.rotate(Math.PI/2);
    stroke(c,[61,-107,84,-95,95,-84,107,-61,87,-69,69,-87],'#c8ac6c',2,true,'#b7914d49');
    circle(c,84,-84,3,'#f6d496');
  }
  return face;
}

function label(action){
  if(!action)return '';
  const op=action.op;
  if(op==='chi'){
    const start=action.start, n=start%9+1;
    return '吃 '+n+(n+1)+(n+2)+'万筒条'[Math.floor(start/9)];
  }
  return words[op]+(action.tile==null?'':' '+titles[action.tile]);
}
function makeMeld(groupData){
  const m=group('mj-meld');
  const {kind,source,tile:face,tiles=[]}=groupData;
  const hidden=kind==='an'&&!tiles.length;
  const body=hidden?[null,null,null,null]:tiles;
  const highlight=tiles.indexOf(face);
  for(const [index,t] of body.entries()){
    const item=tile(t);
    if(kind==='an'&&!hidden)item.classList.add('mj-closed');
    if(source&&index===highlight)item.classList.add('mj-taken');
    m.append(item);
  }
  m.title=words[kind]+(hidden?'':' · '+body.map(t=>titles[t]).join(' '))+(source?' · 来自 '+source+' 号':'');
  m.setAttribute('aria-label',m.title);
  return m;
}
function focusText(s,who){
  const p=s.position, own=p.turn===s.me;
  if(p.phase==='summary')return own?'本局结算 · 轮换庄家':'等待房主开启下一局';
  if(p.over)return '四局已毕 · 本圈结算';
  if(p.phase==='rob')return own?'可抢杠和':'等待抢杠应答';
  if(p.phase==='claim')return own?'请应答':'等待应答';
  if(!own)return '等 '+who(p.turn)+' 出牌';
  if(p.legal.some(x=>x.op==='hu'))return '可以自摸';
  if(p.seats[s.me-1].ready)return '已报听 · 摸切';
  return p.drawn==null?'请出一张牌':'轮到你出牌';
}

class FourWinds {
  constructor(root){
    this.root=root;
    this.felt=landscape();
    this.brass=seal();
    this.ledger='';
    this.focus=-1;
  }
  who(id){return this.s.players.find(p=>p.id===id)?.name||id+' 号';}
  update(s,send){
    const old=this.p;
    if(!old||this.s.code!==s.code||this.s.match!==s.match||old.round!==s.position.round){
      this.ledger='';this.focus=-1;
    }
    if(old&&old.ply!==s.position.ply)this.focus=-1;
    this.s=s;this.p=s.position;this.me=s.me;this.send=send;this.busy=false;
    this.own=this.p.seats[this.me-1];this.active=this.p.turn===this.me;
    this.root.dataset.revision=String(s.revision);
    const field=test(group('mj-field',this.felt),'board');
    const arena=group('mj-arena',this.dial());
    for(const seat of this.p.seats){
      const d=slot(seat.id,s.me);
      if(d)field.append(this.rival(seat,d));
      arena.append(this.river(seat,d));
    }
    field.append(arena);
    const fresh=this.p.last;
    if(fresh&&!['summary','over'].includes(this.p.phase)){
      const recent=group('mj-recent');
      recent.append(el('span','',this.who(fresh.by)),el('b','',words[fresh.kind]));
      if(fresh.tile!=null)recent.append(tile(fresh.tile));
      field.append(recent);
    }
    if(this.own.melds.length){
      const melds=group('mj-own-melds',...this.own.melds.map(makeMeld));
      const show=button('','my-melds',()=>this.show('pools'),'mj-own-row');
      show.setAttribute('aria-label','我的副露，查看全桌公开牌');
      show.append(melds);field.append(show);
    }
    if(this.p.phase==='summary'||this.p.over)field.append(this.summary());
    const rack=group('mj-rack');
    this.actionBar=group('mj-controls');
    this.handHolder=test(group('mj-hand'),'hand');
    rack.append(this.actionBar,this.handHolder);
    this.root.replaceChildren(this.heading(),field,rack);
    this.renderHand();
    if(this.ledger)this.show(this.ledger);
  }
  commit(a){
    if(!a||this.busy||!this.active)return;
    this.busy=!!this.send(a);
    const serial=this.s.revision;
    if(this.busy)setTimeout(()=>{if(serial===this.s.revision)this.busy=false;},1200);
  }
  heading(){
    const r=this.p.round,heading=el('header','mj-toolbar');
    const rounds=group('mj-rounds');
    for(let i=1;i<=4;i++)rounds.append(el('i',i===r?'now':i<r?'past':''));
    rounds.setAttribute('aria-label','第 '+r+' 局，共四局');
    const kind=el('span','mj-ruleset','推倒胡');
    heading.append(group('mj-progress',el('b','','东'+digits[r-1]+'局'),rounds,kind),
      group('mj-links',button('牌池','pools',()=>this.show('pools')),
        button('局录','ledger',()=>this.show('ledger'))));
    return heading;
  }
  dial(){
    const d=group('mj-dial',this.brass);
    const amount=group('mj-num',el('small','','余牌'),el('b','',this.p.wallLeft));
    amount.setAttribute('aria-label','还剩 '+this.p.wallLeft+' 张');
    d.append(amount);
    for(let i=0;i<4;i++){
      const seat=this.p.seats[topat(this.me,i)-1];
      const sign=el('strong','mj-w'+i+(this.p.turn===seat.id?' now':''),windGlyph[seat.wind]);
      d.append(sign);
    }
    return d;
  }
  badge(seat){
    const player=this.s.players.find(p=>p.id===seat.id);
    const wind=el('span','mj-token',windGlyph[seat.wind]);
    const body=group('mj-seat-name',el('b','',this.who(seat.id)));
    if(seat.id===this.p.dealer)body.append(el('i','mj-zhuang','庄'));
    if(seat.ready)body.append(el('i','mj-ready','听'));
    if(!player.online)body.append(el('i','mj-offline','离'));
    const pts=el('strong','mj-points',signed(seat.score));
    const row=test(group('mj-badge'+(seat.id===this.p.turn?' now':''),wind,body,pts),'seat-'+seat.id);
    row.title=this.who(seat.id)+' · '+seat.wind+'家 · '+seat.score+' 分 · 手牌 '+seat.count+' 张';
    row.setAttribute('aria-label',row.title);
    return row;
  }
  rival(seat,d){
    const hidden=group('mj-hidden');
    for(let j=0;j<seat.count;j++)hidden.append(tile(null));
    const mini=group('mj-mini',hidden,...seat.melds.map(makeMeld));
    const b=button('','inspect-'+seat.id,()=>this.show('pools'),'mj-rival mj-pos-'+d);
    b.setAttribute('aria-label','查看 '+this.who(seat.id)+' 的公开牌');
    b.append(this.badge(seat),mini);
    return b;
  }
  river(seat,d){
    const n=seat.river.length;
    const river=button('','river-'+seat.id,()=>this.show('pools'),'mj-river mj-r'+d);
    river.setAttribute('aria-label',this.who(seat.id)+' 已打出 '+n+' 张，打开牌池');
    const recent=this.p.last;
    const flow=group('mj-flow');
    for(let i=Math.max(0,n-21);i<n;i++){
      const piece=tile(seat.river[i]);
      if(recent?.kind==='discard'&&seat.id===recent.by&&i===n-1)piece.classList.add('mj-latest');
      flow.append(piece);
    }
    if(n>21)flow.append(el('small','mj-extra','+'+(n-21)));
    river.append(flow);
    return river;
  }
  renderHand(){
    const p=this.p, hand=p.hand.slice();
    this.draw=-1;
    if(p.drawn!=null){
      hand.splice(hand.lastIndexOf(p.drawn),1);this.draw=hand.length;hand.push(p.drawn);
    }
    this.cards=hand;
    const ownTurn=this.active&&p.phase==='discard';
    const keys=new Set(p.legal.filter(a=>a.op==='discard').map(a=>a.tile));
    const split=Math.ceil(hand.length/2);
    const rows=[group('mj-half'),group('mj-half')];
    const controls=hand.map((face,i)=>{
      const can=ownTurn&&keys.has(face);
      const b=button('','tile',()=>{
        if(!can)return;
        this.focus=this.focus===i?-1:i;this.highlight();
      },'mj-inhand'+(i===this.draw?' mj-drawn':''));
      b.setAttribute('aria-label',titles[face]+(i===this.draw?' · 摸入':''));
      b.dataset.tile=String(face);b.disabled=!can;b.append(tile(face,false));
      if(ownTurn&&!can)b.classList.add('locked');
      if(p.listen[String(face)])b.classList.add('can-ting');
      rows[i>=split?1:0].append(b);return b;
    });
    this.handButtons=controls;
    this.handHolder.classList.toggle('mj-short',hand.length<=7);
    this.handHolder.replaceChildren(...rows);
    this.highlight();
  }
  highlight(){
    this.handButtons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===this.focus)));
    const p=this.p, face=this.cards[this.focus],selected=this.focus>=0;
    const anchor=group('mj-turn');
    const main=el('strong','',focusText(this.s,id=>this.who(id)));
    anchor.append(main);anchor.setAttribute('aria-live','polite');
    const actions=group('mj-commands');
    const normal=this.active&&p.phase==='discard';
    let ready=null,wait=[];
    if(normal){
      wait=selected?p.listen[String(face)]||[]:p.waits;
      ready=p.legal.find(a=>a.op==='ting'&&a.tile===face);
      if(selected)main.textContent='已选 '+titles[face];
      if(!wait.length)anchor.append(el('small','',selected?'再点此牌可取消':'点选手牌，再确认打出'));
    }else if(['claim','rob'].includes(p.phase)){
      anchor.append(el('small','',this.who(p.last.by)+' '+(p.phase==='rob'?'加杠':'打出')+' '+titles[p.last.tile]));
    }else if(!p.over){
      wait=p.waits;
      if(!wait.length)anchor.append(el('small','',p.history.at(-1)));
    }
    if(wait.length){
      const text=(selected?'打后听 ':'听 ')+wait.map(t=>titles[t]).join('、');
      const details=button(text,'waits',()=>this.show('pools'),'mj-waits');
      details.title=text;anchor.append(details);
    }
    const command=(a,cls='')=>actions.append(button(label(a),a.op,()=>this.commit(a),'mj-act '+cls));
    if(this.active&&p.phase!=='summary'){
      for(const a of p.legal){
        if(['discard','ting'].includes(a.op))continue;
        command(a,a.op==='hu'?'mj-win':a.op==='pass'?'mj-quiet':'mj-special');
      }
      if(ready)command(ready,'mj-special');
      const suggestion=p.suggested;
      if(suggestion){
        const b=button('代打一步','suggest',()=>this.commit(suggestion),'mj-act mj-quiet');
        b.title='按建议行动 · '+label(suggestion);b.setAttribute('aria-label',b.title);actions.append(b);
      }
      if(normal){
        const item=p.legal.find(a=>a.op==='discard'&&a.tile===face);
        const b=button(selected?'打出 '+titles[face]:'打出','discard',()=>this.commit(item),'mj-act mj-main');
        b.disabled=!item;actions.append(b);
      }
    }
    if(!actions.children.length)actions.append(button('查看牌池','view-pools',()=>this.show('pools'),'mj-act mj-quiet'));
    this.actionBar.replaceChildren(this.badge(this.own),anchor,actions);
  }
  resultText(r){
    const who=id=>this.who(id);
    if(!r.winner)return r.title;
    return who(r.winner)+' '+r.title+' · '+r.shape+(r.source?' · '+who(r.source)+' 放铳':'');
  }
  summary(){
    const p=this.p,end=p.over,r=p.settlements.at(-1);
    const box=test(group('mj-card'),end?'result':'summary');
    const title=end?(p.winners.length===4?'四家平分':p.winners.length>1?'并列第一':this.who(p.winner)+' 夺魁'):'东'+digits[p.round-1]+'局 · '+r.title;
    box.append(el('div','mj-overline',end?'四 局 终 盘':'本 局 结 算'),el('h2','',title));
    const reason=group('mj-reason',r.tile==null?null:tile(r.tile),el('span','',this.resultText(r)));
    box.append(reason,this.scores());
    if(end)box.append(button('查看本圈局录','final-ledger',()=>this.show('ledger'),'mj-act mj-main'));
    else if(this.active)box.append(button('开始下一局','next',()=>this.commit(p.legal[0]),'mj-act mj-main'));
    else box.append(el('p','mj-paused','等待房主开启下一局'));
    return group('mj-summary',box);
  }
  scores(){
    const board=el('table','mj-scorecard');
    const head=el('tr');
    for(const text of ['席位',...this.p.settlements.map(r=>digits[r.round-1]+'局'),'总分'])head.append(el('th','',text));
    const thead=el('thead');thead.append(head);board.append(thead);
    const rows=el('tbody');
    for(const seat of this.p.seats){
      const row=el('tr',this.p.winners.includes(seat.id)?'mj-high':'');
      row.append(el('th','',this.who(seat.id)));
      for(const r of this.p.settlements){
        const points=r.delta[seat.id-1];
        row.append(el('td',points>0?'plus':points<0?'minus':'',signed(points)));
      }
      const sum=this.p.settlements.at(-1)?.scores[seat.id-1]||0;
      row.append(el('td','mj-total',signed(sum)));rows.append(row);
    }
    board.append(rows);return board;
  }
  publicTray(){
    const box=group('mj-tray');
    const wait=this.focus>=0?this.p.listen[String(this.cards[this.focus])]:this.p.waits;
    if(wait?.length){
      box.append(el('h3','',this.focus>=0?'打出 '+titles[this.cards[this.focus]]+' 后可听':'我的听口'),
        group('mj-tray-line',...wait.map(t=>tile(t))),
        el('p','mj-foot','听口按自己的手牌和副露计算。牌池中可能已出现全部剩余牌。'));
    }
    for(let d=0;d<4;d++){
      const seat=this.p.seats[topat(this.me,d)-1];
      const line=group('mj-tray-section');
      line.append(group('mj-tray-label',this.badge(seat),
        el('small','','手牌 '+seat.count+' · 弃牌 '+seat.river.length)));
      for(const m of seat.melds)line.append(group('mj-tray-line',el('span','',words[m.kind]),makeMeld(m)));
      line.append(seat.river.length?group('mj-tray-line',...seat.river.map(t=>tile(t))):
        el('small','mj-foot','尚无弃牌'));
      box.append(line);
    }
    return box;
  }
  diary(){
    const box=group('mj-tray');
    if(this.p.settlements.length){
      box.append(el('h3','','已结算局分'),this.scores());
      for(const r of this.p.settlements){
        box.append(el('p','mj-line','第'+digits[r.round-1]+'局 · '+this.resultText(r)));
        for(const k of r.kongs)box.append(el('small','mj-foot',this.who(k.by)+' '+words[k.kind]+' +'+k.amount+' 分'));
      }
    }
    box.append(el('h3','','本局近况'));
    for(const line of this.p.history.slice().reverse())box.append(el('p','mj-line',line));
    return box;
  }
  show(mode){
    this.ledger=mode;
    if(this.dialog?.open)this.dialog.close();
    this.dialog?.remove();
    const dialog=this.dialog=test(el('dialog','mj-dialog'),'dialog');
    const close=()=>{this.ledger='';dialog.close();dialog.remove();};
    dialog.oncancel=e=>{e.preventDefault();close();};
    const pool=button('公开牌池','open-pools',()=>this.show('pools'));
    const book=button('积分与局录','open-ledger',()=>this.show('ledger'));
    pool.setAttribute('aria-pressed',String(mode==='pools'));book.setAttribute('aria-pressed',String(mode==='ledger'));
    dialog.setAttribute('aria-label',mode==='pools'?'公开牌池':'积分与局录');
    const header=group('mj-dialog-head',pool,book,button('关闭','close',close));
    const area=mode==='pools'?this.publicTray():this.diary();
    dialog.append(header,area);
    const lastScroll=this.dialogArea?.scrollTop||0;
    this.dialogArea=area;this.root.append(dialog);dialog.showModal();area.scrollTop=lastScroll;
  }
}
const tables=new WeakMap();
export function render(root,state,send){
  if(!tables.has(root))tables.set(root,new FourWinds(root));
  root.classList.add('mahjong');
  tables.get(root).update(state,send);
}
