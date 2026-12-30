// SPDX-License-Identifier: GPL-3.0-or-later
import {connectLocal,helperCommand} from './local-pair.js';
// Original Tidal Beacon map, controls and seat-scoped journal. All rolls and game
// outcomes originate from the server. The canvas only illustrates public tiles.
const terrain = {'~':'水面', '.':'草地', f:'林地', '^':'山崖', '+':'小道', '=':'桥梁', s:'沙洲'};
const symbols = {npc:'人物', place:'地点', hazard:'危险', item:'物品'};
const seals = {npc:'人', place:'驿', hazard:'险', item:'物'};
const col = x => 'ABCDEFGHIJKL'[x];
const ref = (x, y) => col(x) + (y + 1);
const seatRef = a => ref(a.x, a.y);
const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1;
const signed = n => (n >= 0 ? '+' : '') + n;
const coordinate = (x, y) => y * 12 + x;
const plane = node => node.getContext('2d');

// Dungeon Revealer server/maps.ts. Project positions locally without sending paths or notes.
export function revealTokens(data, roomLeft=32) {
  const g=data?.grid, rows=data?.tokens;
  if(!g||!Array.isArray(rows)||!rows.length||rows.length>roomLeft)
    throw Error('需要网格和棋子，当前还可追加 '+roomLeft+' 枚。');
  const w=g.columnWidth??g.sideLength,h=g.columnHeight??g.sideLength;
  const ox=g.offsetX??g.x??0,oy=g.offsetY??g.y??0,ids=new Set();
  const valid=v=>Number.isFinite(v)&&Math.abs(v)<=1e7;
  if(![w,h,ox,oy].every(valid)||w<=0||h<=0)throw Error('请检查网格尺寸和偏移。');
  return rows.map((t,i)=>{
    const bad=()=>{throw Error('请检查第 '+(i+1)+' 枚棋子的编号、名称和位置。');};
    if(typeof t?.id!=='string'||!t.id.trim()||ids.has(t.id)||!valid(t.x)||!valid(t.y))bad();
    ids.add(t.id);
    const x=Math.floor((t.x-ox)/w),y=Math.floor((t.y-oy)/h);
    if(x<0||x>=12||y<0||y>=9||typeof (t.label??'')!=='string')bad();
    const label=t.label?.normalize().trim()||'棋子'+(i+1);
    if([...label].length>16||/\p{C}/u.test(label))bad();
    return [label,x,y,t.isVisibleForPlayers===true];
  });
}
// No nicknames, room identifiers, notes, free-form chat, hidden map, private rolls or keys.
export function draftContext(p){
  const lines=['当前公开场景：'+(p.scene?.text||'自由冒险，请由主持人补充场景。')];
  const rolls=p.history.filter(x=>!x.whisper&&x.roll&&['roll','check'].includes(x.kind)).slice(-5);
  if(rolls.length)lines.push('近期公开骰点：'+rolls.map(({roll:r})=>r.formula+' → '+r.total+
    (typeof r.success==='boolean'?(r.success?'（通过）':'（未过）'):'')).join('，'));
  lines.push('请给出下一段可供玩家选择的场景旁白。');
  return lines.join('\n');
}
function dmPanel(game){
  const box=node('details','cp-form');
  const summary=input('dm-summary',draftContext(game.p),1400,'textarea');
  const draft=input('dm-draft','',240,'textarea');
  const port=number('dm-port',8791,8790,8799);
  const command=node('code','ai-command');
  port.oninput=()=>command.textContent=/^879[0-9]$/.test(port.value)?helperCommand('dm',port.value):'仅支持 8790 到 8799';
  port.oninput();
  const status=caption('核对公开场景和骰点，按需补充行动。模型只在本机窗口二次确认后收到上方文字。');
  status.setAttribute('role','status');
  const done=msg=>{game.dmLink?.close();game.dmLink=null;status.textContent=msg;};
  const ask=act('连接自己的模型','dm-pair',()=>{
    const text=summary.value.trim(),old=game.p.restores;
    if(!text){status.textContent='请填写公开场景。';return;}
    done('请在本机窗口配对并确认摘要。');
    try{
      const link=game.dmLink=connectLocal('dm',port.value,r=>{
        if(game.dmLink!==link)return;
        if(!box.isConnected||!game.gm||old!==game.p.restores||game.p.ending){done('进度已改变，请重新准备。');return;}
        if(r.type==='paired'){link.send({type:'draft',summary:text});return;}
        if(r.type==='draft'&&typeof r.text==='string'&&r.text.length<=240){
          draft.value=r.text;done('草稿已放入下方，请审阅后发布。');draft.focus();
        }
      },done);
    }catch(e){done(e.message);}
  });
  const publish=act('审核后向全团发布','dm-publish',()=>{
    const text=draft.value.trim();
    if(!text||!game.gm||game.p.ending||!box.isConnected)return;
    if(game.send({op:'chat',text:'【旁白】'+text})!==false){draft.value='';game.tabTo('log');}
  });
  const sync=act('重新取公开骰点','dm-refresh',()=>{summary.value=draftContext(game.p);});
  box.append(node('summary','','AI 主持助理 · 可选'),field('即将分享的摘要',summary),sync,status,
    field('本机工具端口',port),command,ask,field('旁白草稿 · 可手动粘贴',draft),publish);
  return box;
}

function importTokens(game) {
  const file=input('dr-file','',0,'file'), note=caption(''), box=node('details');
  file.accept='.json,application/json';
  note.setAttribute('role','status');
  const [row,share]=checkbox('允许玩家看见来源中标为公开的棋子','dr-public',false);
  const port=number('dr-port',8792,8790,8799);
  const command=node('code','ai-command');
  port.oninput=()=>command.textContent=/^879[0-9]$/.test(port.value)?helperCommand('map',port.value):'仅支持 8790 到 8799';
  port.oninput();
  const old=game.p.restores;
  const valid=()=>box.isConnected&&game.gm&&old===game.p.restores&&!game.p.ending;
  function stop(){game.mapLink?.close();game.mapLink=null;}
  function reset(){
    stop();pending=[];version++;add.disabled=true;share.checked=false;note.textContent='';
    add.textContent='确认追加';return version;
  }
  function preview(data){
    pending=revealTokens(data,32-game.p.pieces.length);
    note.textContent=pending.map(([l,x,y,p])=>ref(x,y)+' '+l+(p?'（原公开）':'（隐藏）')).join(' · ');
    add.textContent='确认追加 '+pending.length+' 枚';add.disabled=false;
  }
  const pull=act('连接本机 Dungeon Revealer','dr-pair',()=>{
    if(!valid())return;
    const v=reset();file.value='';note.textContent='请在本机窗口核对地图棋子并确认。';
    const failed=msg=>{if(v===version){stop();note.textContent=msg;}};
    try{
      const link=game.mapLink=connectLocal('map',port.value,r=>{
        if(game.mapLink!==link||v!==version)return;
        if(!valid())return failed('进度已改变，请重新连接。');
        if(r.type==='paired'){link.send({type:'inspect'});return;}
        if(r.type==='map'){
          stop();
          try{preview(r.board);}catch(e){note.textContent=e.message;}
        }
      },failed);
    }catch(e){failed(e.message);}
  });
  let pending=[],version=0;
  const add=act('确认追加','dr-add',()=>{
    if(!pending.length||!valid())return;
    game.send({op:'import_tokens',tokens:pending.map(([l,x,y,v])=>[l,x,y,v&&share.checked])});
    pending=[];add.disabled=true;file.value='';note.textContent='已提交，等待确认。';
  },'cp-main');
  add.disabled=true;
  file.onchange=async()=>{
    const f=file.files[0],v=reset();
    if(!f)return;
    if(f.size>262144){note.textContent='请选择 256 KiB 以内的 settings.json。';return;}
    try{
      const raw=await f.text();
      if(v!==version||!valid())return;
      preview(JSON.parse(raw));
    }catch(e){note.textContent=e instanceof SyntaxError?'JSON 格式错误。':e.message;}
  };
  box.append(node('summary','','导入 Dungeon Revealer 棋子'),group('cp-form',
    caption('按网格定位到 A1–L9，保留当前地图和迷雾。默认仅 GM 可见。不读取图片或笔记。'),
    field('选择 settings.json',file),caption('也可以连接同机服务。把 MAP_ID 换成该地图编号，口令只在本机工具配置。'),
    field('配对工具端口',port),command,pull,note,row,add));
  return box;
}

function chart(canvas, data, showGrid) {
  const c = plane(canvas);
  if (!c) return;
  const {board, fog = [], scene, stage} = data;
  let seed = 72451;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const line = (pts, color, w = 2, fill) => {
    c.beginPath();
    for (let i=0; i<pts.length; i+=2) c.lineTo(pts[i], pts[i+1]);
    if (fill) { c.closePath(); c.fillStyle=fill; c.fill(); }
    if (color) { c.strokeStyle=color; c.lineWidth=w; c.stroke(); }
  };
  const ellipse = (x,y,rx,ry,color,stroke,w=1) => {
    c.beginPath(); c.ellipse(x,y,rx,ry,0,0,Math.PI*2);
    if (color) { c.fillStyle = color; c.fill(); }
    if (stroke) { c.strokeStyle=stroke; c.lineWidth=w; c.stroke(); }
  };
  const gradient = (x, y, x2, y2, a, b) => {
    const g = c.createLinearGradient(x,y,x2,y2);
    g.addColorStop(0,a); g.addColorStop(1,b);
    return g;
  };
  const tile = (x,y) => board[y]?.[x] || '~';
  const land = (x,y) => !['~','?','='].includes(tile(x,y));
  const cross = (x, y) => ['+', '='].includes(tile(x,y));
  const dirs = [[0,-1],[1,0],[0,1],[-1,0]];
  const each = fn => {
    for (let y=0; y<9; y++) for (let x=0; x<12; x++) fn(x,y,tile(x,y),100*x+50,100*y+50);
  };
  c.save(); c.lineCap='round'; c.lineJoin='round';
  c.fillStyle = gradient(0,0,980,900,'#28535a','#417674');
  c.fillRect(0,0,1200,900);
  for (let i=0; i<1100; i++) {
    const x=rand()*1200, y=rand()*900, w=rand()*30;
    line([x-w,y,x,y-1.5,x+w*.65,y+1,x+w,y],i%2 ? '#e4edb72b' : '#0b3d4940',1.2);
  }
  for (let i=0; i<32; i++) {
    const r = (i/16)*Math.PI;
    line([145,123,145+Math.cos(r)*1450,123+Math.sin(r)*1450],'#c2c4a535',1.2);
  }
  const sand = gradient(160,0,890,880,'#ecd1a0','#cca86e');
  const corners = [[-50,-50],[50,-50],[50,50],[-50,50]];
  // One irregular coastline made from the shore-facing edges of each tile.
  each((x,y,t,cx,cy) => {
    if (!land(x,y)) return;
    c.beginPath();
    c.moveTo(cx-50,cy-50);
    for (let i=0;i<4;i++) {
      const [dx,dy] = dirs[i], [a,b] = corners[(i+1)%4];
      if (land(x+dx,y+dy)) c.lineTo(cx+a,cy+b);
      else {
        const delta = () => rand()*28-8;
        for (let j=1;j<6;j++) {
          const step = 100*j/6-50;
          const off = 50+delta();
          c.lineTo(cx+dx*off-dy*step,cy+dy*off+dx*step);
        }
        c.lineTo(cx+a,cy+b);
      }
    }
    c.closePath();
    c.fillStyle = sand;
    c.fill();
    c.strokeStyle = '#dfc28b'; c.lineWidth=1.2; c.stroke();
    if (t !== 's') {
      const g = c.createRadialGradient(cx,cy,8,cx,cy,74);
      g.addColorStop(0,t === 'f' ? '#8c9a61ef' : '#b5b77fb5'); g.addColorStop(1,'#aa9d5900');
      c.fillStyle=g; c.fill();
    }
  });
  each((x,y,t,cx,cy) => {
    if (!land(x,y)) return;
    seed = 871*x+197*y+37;
    for (let i=0; i<4; i++) {
      const [dx,dy] = dirs[i];
      if (land(x+dx,y+dy)) continue;
      c.save(); c.translate(cx,cy); c.rotate(i*Math.PI/2);
      for (let j=0;j<3;j++) {
        const p = j*8;
        c.beginPath(); c.moveTo(-50,-50-p);
        c.bezierCurveTo(-34,-43-p,-14,-65-p,0,-58-p);
        c.bezierCurveTo(16,-52-p,30,-64-p,50,-50-p);
        c.strokeStyle = ['#906734a6','#f7eaccb0','#d6d7ab85'][j]; c.lineWidth=[2.4,2.7,1.3][j]; c.stroke();
      }
      c.restore();
    }
    for (let i=0;i<23;i++) {
      const px=cx+rand()*85-42, py=cy+rand()*85-42;
      line([px,py,px+2+rand()*4,py-1.2], '#71502953',1+rand());
    }
    if (t === '.') {
      for (let i=0;i<9;i++) {
        const px=cx+rand()*80-40, py=cy+rand()*80-40;
        line([px-4,py-7,px,py,px+2,py-10],'#697b47b2',1.6);
      }
    }
  });
  each((x,y,t,cx,cy) => {
    if (!cross(x,y)) return;
    for (const [dx,dy] of dirs) {
      if (!cross(x+dx,y+dy)) continue;
      const road = [cx,cy,cx+dx*50,cy+dy*50];
      line(road,'#86653c',19); line(road,'#f0cd89',15);
      c.setLineDash([3,5]); line(road,'#b4874d',2.2); c.setLineDash([]);
    }
    if (t === '=') {
      c.save(); c.translate(cx,cy);
      if (cross(x,y+1)||cross(x,y-1)) c.rotate(Math.PI/2);
      line([-54,0,54,0],'#3e392d',33);
      for (let j=-50;j<=50;j+=10) line([j,-14,j,14],'#c6935c',8);
      for (const dy of [-16,16]) line([-53,dy,53,dy],'#634326',4);
      c.restore();
    }
  });
  function pine(x,y,size) {
    c.save(); c.translate(x,y); c.scale(size,size);
    ellipse(0,1,16,4,'#51432254');
    line([0,0,0,-37],'#5e492a',4);
    line([-18,-8,-9,-21,-13,-20,-3,-36,-8,-35,0,-49,10,-33,6,-34,15,-19,10,-20,17,-8],
      '#2b533e',2,'#416948');
    line([-17,-9,-1,-34,0,-10],null,0,'#85a060');
    line([-4,-11,-1,-18,-2,-11],'#d8d17f',1.5);
    c.restore();
  }
  function peak(x,y,size) {
    c.save(); c.translate(x,y); c.scale(size,size);
    line([-39,0,-24,-21,-18,-28,-10,-38,0,-56,9,-42,14,-30,22,-21,39,0],
      '#665130',2.6,'#d7c18d');
    line([0,-55,5,-26,-2,-27,8,-10,34,-1,38,-1,21,-22],null,0,'#8b7957');
    for(let i=0;i<6;i++) line([-32+i*4,-2,-18+i*3,-22],'#987d51',1.4);
    line([-10,-39,-1,-56,11,-37,4,-40,0,-36,-3,-42],null,0,'#fff3c5');
    c.restore();
  }
  each((x,y,t,cx,cy) => {
    seed = 821*x+19*y+13;
    if (t === 'f') {
      for (let b=0;b<3;b++) for(let a=0;a<3;a++)
        pine(cx-31+31*a+rand()*9,cy-16+24*b+rand()*7,.65+rand()*.37);
    }
    if (t === '^') {
      peak(cx-13,cy+7,1); peak(cx+19,cy+20,.8); peak(cx-9,cy+36,.7);
    }
  });
  // Etched north rose. Kept below fog and controls so it cannot disclose a cell.
  c.save(); c.translate(145,123);
  for(const radius of [44,49,64]) ellipse(0,0,radius,radius,null,'#ffdf98ba',1.8);
  for(let i=0;i<16;i++) {
    c.rotate(Math.PI/8);
    const length = i%2 ? 80 : 40;
    line([0,0,-6,-14,0,-length],'#f5d58b',1.5,'#e5c680');
    line([0,0,6,-14,0,-length],'#f5d58b',1.5,'#153e42');
  }
  ellipse(0,0,7,7,'#efe1a5','#142a30',1.4);
  c.fillStyle='#ffebc2'; c.font='bold 19px Georgia'; c.textAlign='center'; c.fillText('N',0,-88); c.restore();
  // Fine paper grain. Deterministic on every redraw.
  seed=3409;
  for(let i=0;i<13500;i++){
    c.fillStyle=i%2?'#2c24171f':'#fff8ad24';
    c.fillRect(rand()*1200,rand()*900,1+3*rand(),1+rand());
  }
  if (scene) {
    const x=scene.x*100+50, y=scene.y*100+50;
    c.save(); c.translate(x,y);
    ellipse(0,18,40,12,'#46381966');
    if (stage===0) {
      for(const k of [-23,23]) {
        line([k,19,k,-29],'#613b23',12); line([k-2,16,k-2,-25],'#be8954',4);
        ellipse(k,-29,6,3,'#e4be7c','#6a492d');
      }
      c.beginPath(); c.moveTo(-23,-17); c.bezierCurveTo(-7,0,10,-6,23,-17);
      c.strokeStyle='#554421'; c.lineWidth=7; c.stroke(); c.strokeStyle='#efca87'; c.lineWidth=3; c.stroke();
    } else if (stage===1) {
      for(const px of [-20,20]) line([px,17,px,-23],'#673b25',8);
      line([-30,-20,0,-44,30,-20],'#783f22',3,'#aa4c32');
      line([0,-21,0,-8],'#58391b',3);
      line([-10,4,-5,-10,5,-10,10,4],'#614729',2,'#e7ad56');
      ellipse(0,7,3,3,'#78411c');
    } else {
      line([-19,24,-11,-28,11,-28,19,24],'#65402c',3,'#f5db9d');
      line([-11,-12,14,-5,15,9,-14,3],null,0,'#aa4a32');
      line([-17,-27,17,-27,17,-39,-17,-39],'#634536',3,'#fff1a5');
      line([-20,-40,0,-54,20,-40],'#714122',3,'#a84931');
    }
    c.restore();
  }
  each((x,y,t,cx,cy) => {
    if(t!=='?' && !fog.includes(coordinate(x,y))) return;
    c.save();
    c.fillStyle=t==='?'?'#173940':'#18333179';
    c.fillRect(cx-50,cy-50,100,100);
    c.beginPath(); c.rect(cx-50,cy-50,100,100); c.clip();
    for(let n=-100;n<100;n+=13) line([cx+n-50,cy+50,cx+n+50,cy-50],'#e9dfbc39',1.6);
    c.restore();
  });
  if (showGrid) {
    for (let i=1;i<12;i++) line([i*100,0,i*100,900],'#132f3380',1.4);
    for (let i=1;i<9;i++) line([0,i*100,1200,i*100],'#132f3380',1.4);
    c.textAlign='left'; c.font='bold 17px Georgia'; c.fillStyle='#fde9bc';
    c.shadowColor='#061b1b'; c.shadowBlur=4;
    for (let i=0;i<12;i++) c.fillText(col(i),i*100+43,19);
    for (let i=0;i<9;i++) c.fillText(String(i+1),8,i*100+51);
  }
  c.restore();
}

function node(tag, cls='', text) {
  const el = document.createElement(tag);
  if (cls) el.className=cls;
  if (text!==undefined) el.textContent=text;
  return el;
}
function group(cls, ...children) {
  const box=node('div',cls);
  box.append(...children);
  return box;
}
function act(label, id, handler, cls='') {
  const b=node('button',cls,label);
  b.type='button';
  b.dataset.cp=id;
  b.addEventListener('click', handler);
  return b;
}
function input(id, value, limit, type='text') {
  const i=node(type==='textarea'?'textarea':'input');
  if (type!=='textarea') i.type=type;
  i.dataset.cp=id;
  i.value=String(value??'');
  if (limit) i.maxLength=limit;
  i.autocomplete='off';
  return i;
}
function number(id, value, min, max) {
  const i=input(id,value,0,'number');
  i.min=min; i.max=max; i.required=true;
  return i;
}
function choice(id, options, current) {
  const s=node('select');
  s.dataset.cp=id;
  for (const [value, label] of options) {
    const o=node('option','',label);
    o.value=value; o.selected=String(value)===String(current);
    s.add(o);
  }
  return s;
}
function field(name, control, cls='') {
  const f=node('label','cp-field '+cls);
  f.append(node('span','',name),control);
  return f;
}
function checkbox(label, id, checked, onChange) {
  const i=input(id,'',0,'checkbox'); i.checked=!!checked;
  const box=node('label','cp-switch');
  box.append(i,node('span','',label));
  if (onChange) i.addEventListener('change',()=>onChange(i.checked));
  return [box,i];
}
function form(label, id, submit, ...content) {
  const f=node('form','cp-form');
  const b=node('button','cp-main',label);
  b.type='submit'; b.dataset.cp=id;
  f.append(...content,b);
  f.addEventListener('submit',e=>{e.preventDefault();submit();});
  return f;
}
const caption = text => node('p','cp-small',text);
const section = text => node('h3','cp-subhead',text);
const block = text => node('p','cp-text',text);
const navTabs = {log:'团记',sheet:'角色',map:'地图',rules:'规则',save:'存档'};

class Expedition {
  constructor(state) {
    this.identity=[state.code,state.match,state.me,state.host].join('-');
    this.el=node('section','cp-expedition');
    this.header=node('header','cp-heading');
    this.party=node('aside','cp-party');
    this.story=node('section','cp-story');
    this.canvas=node('canvas');
    this.canvas.width=1200; this.canvas.height=900;
    this.canvas.setAttribute('aria-hidden','true');
    this.board=node('div','cp-grid');
    this.board.setAttribute('role','group');
    this.board.setAttribute('aria-label','海图，方向键可选格，回车执行所选操作');
    this.mapLabel=node('div','cp-maplabel');
    this.mapLabel.setAttribute('aria-live','polite');
    this.atlas=group('cp-atlas',this.canvas,this.board);
    this.cells=Array.from({length:108},(_,index)=>{
      const x=index%12, y=Math.floor(index/12);
      const button=act('', 'cell', ()=>this.pick(x,y), 'cp-cell');
      button.dataset.x=x; button.dataset.y=y;
      button.addEventListener('keydown',e=>{
        const step={ArrowLeft:-1, ArrowRight:1, ArrowUp:-12, ArrowDown:12}[e.key];
        if (!step) return;
        e.preventDefault();
        if ((step===-1&&!x)||(step===1&&x===11)) return;
        this.focusCell(index+step);
      });
      this.board.append(button);
      return button;
    });
    this.focusCell(85, false);
    this.mapButton=act('图层', 'map-tools', ()=>this.tabTo(this.tool==='move'?'map':'log'), 'cp-fold');
    this.mapButton.title='查看图层与地图工具';
    this.viewport=group('cp-view',this.atlas);
    const zoom=act('放大','zoom',()=>{
      const enabled=this.viewport.classList.toggle('cp-zoom');
      zoom.textContent=enabled?'还原':'放大';
      zoom.setAttribute('aria-pressed',String(enabled));
      if(enabled)this.recenter(this.current);
    },'cp-fold');
    zoom.setAttribute('aria-pressed','false');
    zoom.title='放大后可在海图中滚动';
    this.mapWell=group('cp-mapwell',this.viewport,group('cp-mapbar',this.mapLabel,zoom,this.mapButton));
    this.left=group('cp-fieldbook',this.header,group('cp-deck',this.mapWell,this.party),this.story);
    this.tabs=node('nav','cp-tabs'); this.tabs.setAttribute('aria-label','跑团工具');
    this.panel=node('div','cp-panel');
    this.side=node('aside','cp-sidebar'); this.side.append(this.tabs,this.panel);
    this.el.append(this.left,this.side);
    this.tab='log'; this.actor=state.me; this.sheetId=state.me;
    this.showGrid=true; this.showCrew=true; this.showMarks=true;
    this.tool='move'; this.paint='f'; this.selected=null;
    this.location={x:4,y:4};
    this.gm=state.host===state.me;
    for(const [id,label] of Object.entries(navTabs)) {
      if (id==='save'&&!this.gm) continue;
      const b=act(label,'tab-'+id,()=>this.tabTo(id));
      b.dataset.tab=id;
      this.tabs.append(b);
    }
  }
  sync(root,state,send) {
    this.state=state; this.send=send;
    const next=state.position;
    if (this.p && this.p.restores!==next.restores) {
      this.location={x:4,y:4}; this.selected=null; this.actor=state.me;
      this.tool='move'; this.sheetId=state.me; this.privacy='all'; this.trialPrivate=true; this.chat=''; this.dice='';
      this.lastPanel=''; this.tab='log';
    }
    if (!next.crew.some(p=>p.id===this.actor)) this.actor=state.me;
    if (!next.crew.some(p=>p.id===this.sheetId)) this.sheetId=state.me;
    if (next.ending) this.tool='move';
    this.p=next;
    if (this.el.parentNode!==root) root.replaceChildren(this.el);
    this.refresh();
  }
  get current() {return this.p.crew.find(r=>r.id===this.actor);}
  seatName(id) {return this.state.players.find(s=>s.id===id)?.name || String(id);}
  focusCell(index, focus=true) {
    if (!this.cells[index]) return;
    this.cells.forEach((b,i)=>{b.tabIndex=i===index?0:-1;});
    if(focus) {
      this.cells[index].focus({preventScroll:true});
      if(this.viewport?.classList.contains('cp-zoom'))
        this.cells[index].scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
  recenter(location) {
    const view=this.viewport;
    view.scrollLeft=(location.x+.5)*this.atlas.clientWidth/12-view.clientWidth/2;
    view.scrollTop=(location.y+.5)*this.atlas.clientHeight/9-view.clientHeight/2;
  }
  showChart() {
    if(matchMedia('(max-width: 820px)').matches) this.mapWell.scrollIntoView({block:'nearest'});
  }
  refresh() {
    this.banner();
    this.roster();
    this.map();
    this.chapter();
    this.tabView();
  }
  tabTo(name) {
    this.tab=name;
    if (name!=='map') this.tool='move';
    this.tabView(true);
    this.map();
    if(matchMedia('(max-width: 820px)').matches)
      this.side.scrollIntoView({block:'nearest'});
  }
  banner() {
    const {rules,tide,stage,ending}=this.p;
    const label=ending?'结团':rules.free?'自由团':('第'+['一','二','三'][stage]+'幕');
    const title=node('h2','cp-title',rules.title);
    title.title=rules.title;
    const mark=node('span','cp-seal',this.gm?'主':'客');
    mark.setAttribute('aria-hidden','true');
    const text=group('cp-titleline',node('span','cp-eyebrow',(this.gm?'GM 主持人':'玩家')+'   /   '+label),title);
    const right=group('cp-tide');
    if (rules.free) {
      right.append(node('span','cp-eyebrow','通用检定'),node('strong','',rules.dice+' ≥ '+rules.difficulty));
    } else {
      right.append(group('cp-tide-legend',node('span','','潮位'),node('b','',tide+' / '+rules.limit)));
      const bar=group('cp-gauge');
      for(let i=0;i<rules.limit;i++)bar.append(node('i',i<tide?'flood':''));
      right.append(bar);
    }
    this.header.replaceChildren(mark,text,right);
  }
  roster() {
    const list=group('cp-seats');
    this.p.crew.forEach((r,i)=>{
      const own=this.state.me===r.id;
      const online=this.state.players.find(p=>p.id===r.id)?.online!==false;
      const b=act('', 'crew', ()=>{
        this.sheetId=r.id;
        if (this.gm||own) this.actor=r.id;
        this.tabTo('sheet');
        this.roster(); this.chapter();
      },'cp-seat'+(this.actor===r.id?' cp-selected':''));
      b.dataset.pid=r.id;
      b.setAttribute('aria-pressed',String(this.actor===r.id));
      b.title=[this.seatName(r.id),r.role,'体力 '+r.hp+'/'+r.maxHp,'位置 '+seatRef(r)].join(' · ');
      const count=group('cp-seatmeta',node('span','',own?'我'+(!i?' · GM':''):i?r.role:'GM'),
        node('em','',online?'♥ '+r.hp:'离线'));
      b.append(node('span','cp-pawn cp-tint'+i,Array.from(r.name)[0]),
        group('cp-idtext',node('strong','',r.name),count));
      list.append(b);
    });
    const top=group('cp-partytop',node('span','','同行者'),node('span','',String(this.p.crew.length)));
    const scroll=this.party.querySelector('.cp-seats');
    const [left,sy]=[scroll?.scrollLeft||0,scroll?.scrollTop||0];
    this.party.replaceChildren(top,list);
    list.scrollLeft=left; list.scrollTop=sy;
  }
  pick(x,y) {
    this.focusCell(coordinate(x,y),false);
    const hidden=this.p.fog?.includes(coordinate(x,y))||this.p.board[y][x]==='?';
    if (this.p.ending||this.tool==='inspect') {
      const labels=this.p.pieces.filter(p=>p.x===x&&p.y===y).map(p=>p.label);
      const names=this.p.crew.filter(p=>p.x===x&&p.y===y).map(p=>p.name);
      this.mapLabel.textContent=[ref(x,y),terrain[this.p.board[y][x]]||'迷雾',...labels,...names].join(' · ');
      return;
    }
    switch(this.tool) {
      case 'paint':
        this.send({op:'paint',paint:this.paint,x,y});
        return;
      case 'fog':
        this.send({op:'paint',paint:hidden?'reveal':'fog',x,y});
        return;
      case 'piece': {
        this.location={x,y};
        const position=this.panel.querySelector('[data-cp="piece-position"]');
        if(position) position.textContent='位置 '+ref(x,y);
        this.map(); return;
      }
      default:
        this.send({op:'move',id:this.actor,x,y});
    }
  }
  map() {
    const p=this.p;
    const chartKey = JSON.stringify([p.board,p.fog,p.scene?.name,this.showGrid]);
    if (chartKey!==this.chartKey) {
      chart(this.canvas,p,this.showGrid); this.chartKey=chartKey;
    }
    const marks=Array.from({length:108},()=>[]);
    if(this.showCrew)p.crew.forEach((r,i)=>{
      marks[coordinate(r.x,r.y)].push({name:r.name,tag:Array.from(r.name)[0],cls:'cp-pawn cp-tint'+i+
        (r.id===this.actor?' cp-leading':'')});
    });
    if(this.showMarks)p.pieces.forEach(r=>{
      marks[coordinate(r.x,r.y)].push({name:r.label,tag:seals[r.kind],
        cls:'cp-figurine cp-'+r.kind+(r.hidden?' cp-hidden':'')});
    });
    this.cells.forEach((b,i)=>{
      const x=i%12, y=Math.floor(i/12), items=marks[i];
      const scene=p.scene?.x===x&&p.scene.y===y;
      const selected=this.tool==='piece'&&x===this.location.x&&y===this.location.y;
      const hidden=p.fog?.includes(i)||p.board[y][x]==='?';
      const title=[ref(x,y), terrain[p.board[y][x]]||'迷雾'];
      if(hidden&&this.gm)title.push('已遮盖');
      if(scene)title.push(p.scene.name);
      title.push(...items.map(a=>a.name));
      b.title=title.join(' · ');
      b.setAttribute('aria-label',b.title);
      const cls='cp-cell'+(scene?' cp-goal':'')+(selected?' cp-cursor':'')+(hidden?' cp-cloud':'');
      b.className=cls;
      const key=JSON.stringify(items);
      if (b._marks===key) return;
      b._marks=key;
      const visible=items.find(i=>i.cls.includes('cp-leading'))||items[0];
      b.replaceChildren();
      if (visible) b.append(node('span',visible.cls,visible.tag));
      if (items.length>1)b.append(node('span','cp-count','+'+(items.length-1)));
    });
    const who=this.current;
    const message={
      move:'移动 '+who.name+' · '+seatRef(who)+'　点选目的格',
      inspect:'点选格子查看地形与棋子', paint:'绘制'+terrain[this.paint]+' · 点选格子落笔',
      fog:'点选格子切换迷雾',piece:'棋子位置 '+seatRef(this.location)+' · 点选后保存'
    };
    this.mapLabel.textContent=p.ending?'团记已封存 · 点选格子查看':message[this.tool];
    this.mapButton.textContent=this.tool==='move'?'图层':'返回移动';
    this.atlas.dataset.tool=this.tool;
    const anchor=who.id+'-'+seatRef(who);
    if(this.anchor!==anchor && this.viewport.classList.contains('cp-zoom'))this.recenter(who);
    this.anchor=anchor;
  }
  chapter() {
    const {ending,scene,rules}=this.p;
    const body=group('cp-chapter');
    const controls=group('cp-mission');
    if (ending) {
      body.append(node('h3','',ending.success?'归航 · 成功':'落幕 · 未竟'),block(ending.text));
      controls.append(act('回顾团记','recap',()=>this.tabTo('log'),'cp-main'));
    } else if (scene) {
      const heading=node('h3','',scene.name);
      heading.append(node('small','',seatRef(scene)+' · '+rules.stats[scene.stat]+' ≥ '+rules.difficulty));
      body.append(heading,block(scene.text));
      const who=this.current;
      const close=near(who,scene);
      if(!close) {
        const go=act('前往 '+seatRef(scene),'advance',()=>this.send({op:'move',id:this.actor,x:scene.x,y:scene.y}),'cp-main');
        go.title='移动 '+who.name+' 到剧情目标';
        controls.append(go);
      } else {
        const challenge=act('检定 · '+rules.stats[scene.stat],'challenge',
          ()=>this.send({op:'check',challenge:true,id:this.actor}),'cp-main');
        challenge.disabled=who.hp===0;
        controls.append(challenge);
      }
      controls.append(caption(who.hp===0?'请先恢复体力':close?
          [rules.dice,signed(who.stats[scene.stat])].join(' '):'移动后可检定'));
    } else {
      body.append(node('h3','','自由场景'),block(rules.brief||'主持人可在规则页设定本次冒险的目标。'));
      controls.append(act('能力检定','open-sheet',()=>this.tabTo('sheet'),'cp-main'));
    }
    this.story.replaceChildren(body,controls);
  }
  tabView(force=false) {
    for (const b of this.tabs.children) {
      b.setAttribute('aria-pressed',String(b.dataset.tab===this.tab));
    }
    const p=this.p;
    const parts={
      log:[p.crew.map(r=>r.id),p.rules.dice,p.rules.trial,p.ending],
      sheet:[p.crew.find(r=>r.id===this.sheetId),p.crew.map(r=>r.id),p.rules,p.ending],
      map:[p.pieces,p.ending,this.tool,this.selected],
      rules:[p.rules,p.ending,p.stage,this.actor],
      save:[p.saveKey,p.gmNotes,p.ending,p.crew.map(r=>[r.id,this.seatName(r.id)])]
    };
    const key=JSON.stringify([this.tab,parts[this.tab]]);
    if(force||this.lastPanel!==key){
      this.dmLink?.close();this.dmLink=null;
      this.mapLink?.close();this.mapLink=null;
      const last=this.lastTab===this.tab&&!force?this.panel.scrollTop:0;
      this.lastPanel=key; this.lastTab=this.tab;
      this.panel.className='cp-panel cp-panel-'+this.tab;
      this.panel.replaceChildren();
      ({log:this.journal,sheet:this.sheet,map:this.layers,rules:this.rules,save:this.archive})[this.tab].call(this);
      this.panel.scrollTop=last;
    }
    if(this.tab==='log') this.updateFeed();
    if(this.tab==='save') {
      const status=this.panel.querySelector('[data-cp="save-status"]');
      const recent=p.history.at(-1);
      if(status&&recent?.kind==='system'&&recent.whisper)status.textContent=recent.text;
    }
  }

  journal() {
    this.feed=node('div','cp-feed');
    this.feed.setAttribute('role','log');
    this.feed.setAttribute('aria-label','团记与掷骰结果');
    this.feed.tabIndex=0;
    this.feed.dataset.cp='feed';
    this.feedKey='';
    const options=[['all','全团可见'],['private',this.gm?'仅自己':'仅自己与 GM']];
    if(this.gm)for(const member of this.p.crew.slice(1))options.push([member.id,'密语 · '+this.seatName(member.id)]);
    const privacy=choice('privacy',options,this.privacy||'all');
    privacy.setAttribute('aria-label','消息和骰子可见范围');
    privacy.addEventListener('change',()=>{this.privacy=privacy.value;});
    const target=()=>{
      if (privacy.value==='all')return {};
      return privacy.value==='private'?{private:true}:{to:Number(privacy.value)};
    };
    const chat=input('message',this.chat||'',256);
    chat.placeholder='写下行动或对白…'; chat.required=true;
    chat.setAttribute('aria-label','聊天内容');
    chat.addEventListener('input',()=>{this.chat=chat.value;});
    const compose=form('发送','send',()=>{
      if(!chat.value.trim())return;
      this.send({op:'chat',text:chat.value.trim(),...target()});
      chat.value=''; this.chat='';
    }, chat);
    compose.classList.add('cp-compose');
    const dice=input('dice',this.dice||this.p.rules.dice,24);
    dice.required=true; dice.placeholder='2d6+1';
    dice.setAttribute('aria-label','骰子表达式');
    dice.addEventListener('input',()=>{this.dice=dice.value;});
    const tray=form('掷骰','roll',()=>{
      this.send({op:'roll',dice:dice.value.trim(),...target()});
    },dice);
    tray.classList.add('cp-compose');
    const quick=group('cp-quick');
    for(const expression of ['d4','d6','d8','d10','d12','d20','d100']) {
      const b=act(expression,'use-'+expression,()=>{
        this.dice=dice.value=expression;
        dice.focus(); dice.setSelectionRange(dice.value.length,dice.value.length);
      });
      b.title='填入 '+expression;
      quick.append(b);
    }
    const active=this.p.rules.trial&&this.p.rules.trial!=='off';
    const jump=(this.gm||active)&&!this.p.ending?act(active?(this.p.rules.trial==='1d20'?'d20 检定':'百分检定'):'d20 / 百分骰','trial-open',()=>{
      this.sheetId=this.state.me;this.tabTo(active?'sheet':'rules');
    }):section('骰盘与对白');
    const controls=group('cp-rollbox',group('cp-row',jump,privacy),quick,tray,compose);
    this.panel.append(this.feed,controls);
  }
  updateFeed() {
    const feed=this.feed;
    const key=JSON.stringify(this.p.history);
    if(key===this.feedKey)return;
    const lastScroll=feed.scrollTop;
    const follow=!this.feedKey||feed.scrollHeight-feed.scrollTop-feed.clientHeight<48;
    this.feedKey=key;
    const rows=this.p.history.map(event=>{
      const row=node('article','cp-entry cp-entry-'+event.kind+(event.whisper?' cp-private':''));
      const title=node('strong','',event.by);
      if (event.whisper)
        title.append(node('small','',this.gm?'私密 · '+event.whisper:'私密 · GM'));
      row.append(title);
      const body=block(event.text);
      if (!event.roll)row.append(body);
      else {
        const r=event.roll;
        const detail=group('cp-total',node('strong','',String(r.score??r.total)));
        if (r.target!==undefined) {
          detail.append(node('span',r.success?'cp-pass':'cp-fail',r.success?'通过':'未过'));
        }
        const extra=r.trial==='1d100'?' ≤ '+r.target:r.bonus===undefined?'':' '+signed(r.bonus)+' ≥ '+r.target;
        const words=group('cp-resultbody',body,caption(r.formula+extra));
        const faces=group('cp-faces');
        r.faces.forEach(n=>faces.append(node('b','',n)));
        words.append(faces);
        row.append(group('cp-result',words,detail));
      }
      return row;
    });
    feed.replaceChildren(...rows);
    feed.scrollTop=follow?feed.scrollHeight:lastScroll;
  }
  trialPanel(person,permitted) {
    const r=this.p.rules,trial=r.trial;
    if(!trial||trial==='off')return;
    const under=trial==='1d100',key=under?'percent':'abilities';
    const names=under?r.stats:['力量','敏捷','体质','智力','感知','魅力'];
    const values=person[key];
    const title=under?'百分骰 · 点数不高于目标':'d20 属性检定 · DC '+r.dc;
    this.panel.append(section(title));
    if(!permitted||this.p.ending){
      this.panel.append(caption(names.map((n,i)=>n+' '+values[i]).join(' · ')));return;
    }
    const [holder,secret]=checkbox(this.gm?'私骰 · 仅主持人':'私骰 · 仅本人和主持人','trial-private',this.trialPrivate??true,v=>this.trialPrivate=v);
    const boxes=values.map((v,i)=>number('trial-value-'+i,v,1,under?100:30));
    const buttons=values.map((v,i)=>{
      const label=names[i]+(under?' ≤ '+v:' '+signed(Math.floor((v-10)/2)));
      return act(label,'trial-'+i,()=>{
        this.send({op:'trial',id:person.id,stat:i,notation:trial,private:secret.checked});
        this.tabTo('log');
      });
    });
    const notice=caption('点击能力立即检定。');
    boxes.forEach(b=>b.oninput=()=>{
      const edited=boxes.some((n,j)=>n.valueAsNumber!==values[j]);
      buttons.forEach(t=>t.disabled=edited);
      notice.textContent=edited?'请先保存新数值。':'点击能力立即检定。';
    });
    this.panel.append(holder,group('cp-tools',...buttons),notice,
      form('保存检定数值','trial-save',()=>this.send({op:'sheet',id:person.id,sheet:{[key]:boxes.map(b=>b.valueAsNumber)}}),
        group('cp-triple',...boxes.map((b,i)=>field(names[i],b)))),section('通用角色资料'));
  }
  sheet() {
    const p=this.p;
    const person=p.crew.find(r=>r.id===this.sheetId);
    const list=choice('character',p.crew.map(r=>[r.id,r.name+' · '+this.seatName(r.id)]),person.id);
    list.addEventListener('change',()=>{
      this.sheetId=Number(list.value);
      if(this.gm)this.actor=this.sheetId;
      this.refresh();
    });
    this.panel.append(field('选择角色',list));
    const permitted=person.id===this.state.me||this.gm;
    this.trialPanel(person,permitted);
    const checks=group('cp-stats');
    p.rules.stats.forEach((key,i)=>{
      const b=act('', 'check-'+i,()=>this.send({op:'check',stat:i,id:person.id}));
      b.append(node('span','',key),node('strong','',signed(person.stats[i])));
      b.disabled=!permitted||!!p.ending;
      b.title='检定 '+key+'，难度 '+p.rules.difficulty;
      checks.append(b);
    });
    this.panel.append(checks,caption((permitted&&!p.ending?'点选能力进行自由检定。':'')+'当前体力 '+person.hp+' / '+person.maxHp));
    if (!permitted||p.ending) {
      this.panel.append(section(person.name+' · '+person.role),block(person.gear||'无装备'),block(person.notes||'没有公开笔记'));
      if(permitted&&person.private)this.panel.append(section('私记'),block(person.private));
      return;
    }
    const name=input('role-name',person.name,16);
    const role=input('role-job',person.role,20);
    const hp=number('role-hp',person.hp,0,99);
    const max=number('role-max',person.maxHp,1,99);
    const stats=person.stats.map((s,i)=>number('role-stat-'+i,s,-5,10));
    const gear=input('role-gear',person.gear,160,'textarea');
    const notes=input('role-notes',person.notes,320,'textarea');
    const privateNote=input('role-private',person.private,320,'textarea');
    name.required=role.required=true;
    const record=form('保存角色卡','sheet-save',()=>{
      this.send({op:'sheet',id:person.id,sheet:{
        name:name.value,role:role.value,hp:hp.valueAsNumber,maxHp:max.valueAsNumber,
        stats:stats.map(i=>i.valueAsNumber),gear:gear.value,notes:notes.value,private:privateNote.value
      }});
    },group('cp-pair',field('姓名',name),field('身份',role)),
      group('cp-pair',field('体力',hp),field('体力上限',max)),
      group('cp-triple',...stats.map((s,i)=>field(p.rules.stats[i],s))),
      field('装备与物品',gear),field('公开笔记',notes),field('私记 · 仅本人及 GM',privateNote));
    this.panel.append(record);
  }
  layers() {
    const p=this.p;
    const toggle=(label,key)=>checkbox(label,'layer-'+key,this[key],value=>{
      this[key]=value; this.map();
    })[0];
    this.panel.append(section('本机图层'),group('cp-checklist',toggle('网格','showGrid'),toggle('角色','showCrew'),toggle('棋子','showMarks')));
    const active=group('cp-tools');
    const actions=[['move','移动角色'],['inspect','查看格子']];
    if(this.gm&&!p.ending)actions.push(['paint','绘制地形'],['fog','切换迷雾'],['piece','摆放棋子']);
    for(const [value,name] of actions){
      if(value==='move'&&p.ending)continue;
      const tool=act(name,'tool-'+value,()=>{
        this.tool=value;
        this.tabView(true); this.map();
        if(['move','inspect','fog'].includes(value))this.showChart();
      });
      tool.setAttribute('aria-pressed',String(value===this.tool));
      active.append(tool);
    }
    this.panel.append(section('点选地图时'),active);
    if(this.gm&&!p.ending){
      this.panel.append(importTokens(this));
      const last=p.history.at(-1);
      if(last?.kind==='system'&&last.whisper&&last.text.startsWith('已追加 '))this.panel.append(block(last.text));
    }
    if(this.tool==='paint') {
      const palette=group('cp-tools');
      for(const [symbol,label] of Object.entries(terrain)){
        const b=act(label,'terrain',()=>{
          this.paint=symbol;
          for (const btn of palette.children)btn.setAttribute('aria-pressed',String(btn===b));
          this.map(); this.showChart();
        });
        b.dataset.terrain=symbol;
        b.setAttribute('aria-pressed',String(this.paint===symbol));
        palette.append(b);
      }
      this.panel.append(caption('选择地形后直接点格绘制。所有玩家将看到未被迷雾覆盖的地形。'),palette);
    } else if(this.tool==='fog'){
      this.panel.append(block('斜线格已遮盖。点选空地可隐藏或揭开该格，玩家收不到雾中地形和棋子。请保留角色'+(p.rules.free?'。':'与剧情地点。')));
    } else if(this.tool==='piece') {
      this.pieceEditor();
    } else {
      this.panel.append(caption('可自由跨格移动，距离和地形通行由主持人裁定。点按角色可打开角色卡。'),
        section('场景棋子'));
      if(!p.pieces.length)this.panel.append(block('目前没有可见棋子。'));
      for (const item of p.pieces) {
        const marker=act('', 'inspect-piece',()=>{
          if(this.gm&&!p.ending) {
            this.selected=item.id;
            this.tool='piece'; this.tabView(true); this.map();
          } else {
            this.focusCell(coordinate(item.x,item.y));
            this.mapLabel.textContent=item.label+' · '+seatRef(item);
          }
        },'cp-itemline');
        marker.append(node('span','cp-figurine cp-'+item.kind,seals[item.kind]),
          node('strong','',item.label),node('small','',(item.hidden?'隐藏 · ':'')+seatRef(item)));
        this.panel.append(marker);
      }
    }
  }
  pieceEditor(){
    const data=this.p.pieces.find(p=>p.id===this.selected);
    if(data)this.location={x:data.x,y:data.y};
    const select=choice('piece-pick',[['','新建棋子'],...this.p.pieces.map(p=>[p.id,p.label+' · '+seatRef(p)])],data?.id||'');
    select.addEventListener('change',()=>{
      this.selected=select.value||null;
      this.tabView(true); this.map();
    });
    const label=input('piece-name',data?.label||'',16);
    label.required=true; label.placeholder='例如，铜铃';
    const kind=choice('piece-kind',Object.entries(symbols),data?.kind||'npc');
    const [holder,hidden]=checkbox('只有 GM 可见','piece-hidden',data?.hidden);
    const pos=node('b','cp-position','位置 '+seatRef(this.location));
    pos.dataset.cp='piece-position';
    const locate=act('在海图选择位置','piece-locate',()=>this.mapWell.scrollIntoView({block:'nearest'}));
    const editor=form(data?'更新棋子':'添加棋子','piece-save',()=>{
      this.send({op:'piece',piece:data?.id??null,kind:kind.value,label:label.value,
        hidden:hidden.checked,...this.location});
    },field('编辑对象',select),group('cp-pair',field('名称',label),field('类型',kind)),
      group('cp-row',holder,pos),locate,caption('点选海图格子确定位置，再保存。'));
    this.panel.append(editor);
    if(data) {
      const remove=act('移除棋子','piece-remove',()=>{
        if(remove.dataset.confirm){
          this.send({op:'remove',piece:data.id}); this.selected=null;
        } else {remove.dataset.confirm='1'; remove.textContent='确认移除此棋子';}
      },'cp-danger');
      this.panel.append(remove);
    }
  }

  rules() {
    const p=this.p, r=p.rules;
    this.panel.append(section(r.free?'自由团':'潮汐灯塔 · 三幕冒险'),
      block(r.brief||'由主持人描述冒险目标。'),block(r.notes),
      caption('检定 '+r.dice+' + 能力，难度 '+r.difficulty+'。普通掷骰支持 2d6+1 等写法。'));
    if(!this.gm||p.ending)return;
    this.panel.append(dmPanel(this));
    const mode=choice('trial-mode',[['off','关闭附加检定'],['1d20','D&D 团 · d20 属性'],['1d100','COC 团 · 百分骰']],r.trial||'off');
    const dc=number('trial-dc',r.dc??15,1,99);
    const target=field('难度 DC',dc);
    const sync=()=>{target.hidden=dc.disabled=mode.value!=='1d20';dc.required=!dc.disabled;};
    mode.onchange=sync;sync();
    this.panel.append(section('附加检定'),form('应用检定方式','trial-apply',()=>{
      this.send({op:'rules',rules:{trial:mode.value,dc:dc.disabled?r.dc:dc.valueAsNumber}});
    },group('cp-pair',field('检定方式',mode),target),
      caption('在角色页编辑并掷骰。百分骰沿用下方三项能力名。不会自动推进剧情。')));
    const box=node('details','cp-form');
    const exportRows=()=>JSON.stringify({v:1,crew:this.p.crew.map(s=>[this.seatName(s.id),s.abilities,s.percent])});
    const before=exportRows(),data=input('trial-json',before,1800,'textarea');
    data.rows=5;
    const notice=caption('按现有座次填写昵称、六项属性、三项目标。仅更新公开数值。');
    notice.setAttribute('role','status');
    const apply=act('应用全团数值','trial-import',()=>{
      if(before!==exportRows()){notice.textContent='数值或座次已变更，请重开规则页。';return;}
      try{
        const {v,crew}=JSON.parse(data.value);
        const ok=(a,n,m)=>Array.isArray(a)&&a.length===n&&a.every(x=>Number.isInteger(x)&&x>=1&&x<=m);
        if(v!==1||!Array.isArray(crew)||crew.length!==p.crew.length||!crew.every((r,i)=>
          Array.isArray(r)&&r.length===3&&r[0]===this.seatName(p.crew[i].id)&&ok(r[1],6,30)&&ok(r[2],3,100)))throw Error();
        this.send({op:'trial_group',v,crew});
        notice.textContent='已提交，请查看团记。';
      }catch{notice.textContent='请核对 JSON、座次及数值范围（1–30、1–100）。';}
    });
    box.append(node('summary','','全团检定数值 · JSON'),field('复制模板或粘贴 JSON',data),notice,apply);
    this.panel.append(box);
    if(p.scene) {
      this.panel.append(section('主持人提示'),block(p.scene.hint),
        caption('主持人可根据演绎直接裁定当前幕。未通过将扣除 '+this.current.name+' 的一点体力并抬升潮位。'));
      const judge=(label,success)=>{
        const button=act(label,'judge-'+String(success),()=>{
          if(button.dataset.confirm)this.send({op:'resolve',success,id:this.actor});
          else {button.dataset.confirm='1'; button.textContent='确认'+label;}
        });
        return button;
      };
      this.panel.append(group('cp-pair',judge('通过',true),judge('未通过',false)));
    }
    const [switchFree,free]=checkbox('自由团 · 由 GM 推进剧情','rules-free',r.free);
    const title=input('rules-title',r.title,24);
    const brief=input('rules-brief',r.brief,240,'textarea');
    const notes=input('rules-notes',r.notes,480,'textarea');
    const stats=r.stats.map((s,i)=>input('rules-stat-'+i,s,8));
    const dice=input('rules-dice',r.dice,24);
    const challenge=number('difficulty',r.difficulty,-1000,21010);
    const limit=number('rules-limit',r.limit,1,20);
    for(const el of [title,...stats,dice])el.required=true;
    const save=form('保存规则','rules-save',()=>{
      this.send({op:'rules',rules:{title:title.value,free:free.checked,
        stats:stats.map(s=>s.value),dice:dice.value,difficulty:challenge.valueAsNumber,
        limit:limit.valueAsNumber,brief:brief.value,notes:notes.value}});
    },switchFree,field('团名',title),
      group('cp-triple',field('骰式',dice),field('难度',challenge),field('潮位上限',limit)),
      group('cp-triple',...stats.map((s,i)=>field('能力 '+(i+1),s))),
      field('冒险目标',brief),field('规则说明',notes));
    this.panel.append(section('编辑规则'),save);
    const text=input('final-text','',240,'textarea');
    text.required=true;
    text.placeholder='在此写下冒险结局…';
    const outcome=choice('final-success',[['pass','冒险成功'],['fail','未完成目标']],'pass');
    const finish=form('确认结团','finish',()=>{
      this.send({op:'finish',success:outcome.value==='pass',text:text.value});
    },field('裁定结果',outcome),field('结局',text),caption('结团后保留团记、掷骰和存读档，地图和角色将锁定。'));
    this.panel.append(section('手动结团'),finish);
  }
  archive() {
    const p=this.p;
    const hint=caption('存档仅在本机。持码者可另开房间担任 GM，读取团内私密资料。请勿分享恢复码。');
    const status=caption('');
    status.dataset.cp='save-status'; status.setAttribute('role','status');
    const save=act(p.saveKey?'更新存档':'立即存档','save',()=>this.send({op:'save'}),'cp-main');
    this.panel.append(section('本地存档'),hint,save,status);
    if(p.saveKey){
      const reveal=act('显示恢复码','reveal-key',()=>{
        const opening=key.hidden;
        key.hidden=!opening; key.value=opening?p.saveKey:'';
        reveal.textContent=opening?'隐藏恢复码':'显示恢复码';
        reveal.setAttribute('aria-expanded',String(opening));
        if(opening){ key.focus(); key.select(); }
      });
      reveal.setAttribute('aria-expanded','false');
      const key=input('save-key','',32);
      key.hidden=true; key.readOnly=true; key.spellcheck=false;
      key.setAttribute('aria-label','本机恢复码');
      key.addEventListener('click',()=>key.select());
      const fresh=act('另存一份','save-fresh',()=>{
        if(fresh.dataset.confirm)this.send({op:'save',fresh:true});
        else{fresh.textContent='确认另存';fresh.dataset.confirm='1';}
      });
      this.panel.append(group('cp-pair',reveal,fresh),key,
        caption('更新会覆盖当前存档。另存前请先记下本份恢复码。'));
    }
    const enter=input('restore-key','',32,'password');
    enter.required=true; enter.minLength=32; enter.spellcheck=false; enter.pattern='[a-f0-9]{32}';
    enter.autocomplete='new-password'; enter.placeholder='粘贴 32 位恢复码';
    const [allow,confirmed]=checkbox('我确认用存档替换当前进度','load-confirm',false);
    confirmed.required=true;
    const release=node('fieldset','cp-restore-seats');
    release.append(node('legend','','跨房交还私密资料 · 可选'),
      caption('昵称不能证明身份。请先向本人核实，再勾选原座同名玩家。勾选后，该席将收到原私记、双向密语和私骰。'));
    const choices=p.crew.slice(1).map((member,index)=>{
      const [row,box]=checkbox('第 '+(index+2)+' 席 · '+this.seatName(member.id),'restore-private-'+member.id,false);
      release.append(row);
      return {id:member.id,box};
    });
    const reset=()=>{
      confirmed.checked=false;
      for(const {box} of choices)box.checked=false;
    };
    enter.addEventListener('input',reset);
    const load=form('恢复存档','load',()=>{
      const restorePrivate=choices.filter(c=>c.box.checked).map(c=>c.id);
      const command={op:'load',key:enter.value.trim()};
      if(restorePrivate.length)command.restorePrivate=restorePrivate;
      this.send(command);
      enter.value=''; reset();
    },field('恢复码',enter),...(choices.length?[release]:[]),allow);
    this.panel.append(section('接续存档'),
      caption('按原人数和顺序加入。本团自己的存档完整恢复。换房、重开或服务重启后，默认只给玩家恢复公开资料。GM 手记仍由 GM 查看。'),
      caption('恢复会替换当前进度。接续后另存新码，原档保留。'),load);
    const memo=input('gm-notes',p.gmNotes,760,'textarea');
    const notebook=form('更新手记','gm-save',()=>this.send({op:'gm',notes:memo.value}),
      field('私密笔记 · 仅 GM 可见',memo),caption('更新后请再存档，将进度写到本机。'));
    this.panel.append(section('主持人手记'),notebook);
  }
}

let instance;
export function dispose(){
  instance?.dmLink?.close();instance?.mapLink?.close();
  instance=null;
}
export function render(root, state, send) {
  const key=[state.code,state.match,state.me,state.host].join('-');
  if (!instance || key!==instance.identity){dispose();instance=new Expedition(state);}
  root.classList.add('campaign');
  instance.sync(root,state,send);
}
