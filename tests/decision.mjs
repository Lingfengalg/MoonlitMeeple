// SPDX-License-Identifier: GPL-3.0-or-later
// Focused DOM contract, with the project's own FreeKill snapshots. No network or external modules.
import {spawnSync} from 'node:child_process';
import {strict as a} from 'node:assert';
import {readFileSync} from 'node:fs';
const src=Object.fromEntries(['web/ui.js','web/effects.js'].map(f=>[f,readFileSync(f,'utf8')]));
const python = process.env.JIANGYUE_PYTHON || (process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
const engineSnapshots=String.raw`
import json,sys
sys.path.insert(0,'tests')
from engine_test import opened,click,state,Engine
frames=[]
def take(game):
 s=state(game)
 s.update(mode="role",code="123456")
 req=s['request']
 req.update(durationMs=180000,remainingMs=90000,windowId=game.h.pending[s['me']].windowId)
 frames.append(s)
g=opened(2)
take(g)
for k,v in [('card',17),('target',2),('cancel',None),('card',17),('target',2),('ok',None),('card',148),('ok',None)]:
 click(g,k,v)
 take(g)
g=opened(1234,'ty_ex__gaoshun','liubei','tenyear')
for k,v in [('skill','ty_ex__xianzhen'),('target',2),('ok',None),('card',105),('ok',None),('card',111),('ok',None)]:
 click(g,k,v)
 take(g)
g=Engine([dict(id=i,name='n'+str(i),ai=False) for i in range(1,5)],seed=1234,mode='duo')
for i in range(30):
 s=state(g)
 if s['request']['command']=='PlayCard':break
 click(g,'auto')
take(g)
frames[-1]['mode']='duo'
from engine_test import new_game
g=new_game(15,4)
for hero in ('liubei','zhangfei','guanyu','machao'):
 click(g,'pick',hero);click(g,'ok')
click(g,'card',84);click(g,'ok')
for k,v in [('cancel',None),('choice','position_1'),('ok',None),('cancel',None)]:
 take(g);click(g,k,v)
take(g)
print(json.dumps(frames))
`;
const real=spawnSync(python,['-B','-E','-s','-X','utf8','-'],{encoding:'utf8',input:engineSnapshots});
a.equal(real.status,0,real.stderr);
const states=JSON.parse(real.stdout);
class Box {
  constructor(type){
    this.tag=type;this.className='';this.parts=[];this.attrs={};this.dataset={};this.style={};
    this.events={};this.disabled=false;this.open=false;
    const classes=()=>this.className.split(/\s+/);
    this.classList={
      contains:s=>classes().includes(s),
      add:(...xs)=>{this.className=[...new Set([...classes(),...xs])].join(' ');},
      remove:(...xs)=>{this.className=classes().filter(x=>!xs.includes(x)).join(' ');},
      toggle:(s,on)=>this.classList[on?'add':'remove'](s)
    };
  }
  addEventListener(t,f){(this.events[t]??=[]).push(f);}
  setAttribute(k,v){this.attrs[k]=String(v);if(k==='disabled')this.disabled=true;
    if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,x)=>x.toUpperCase())]=String(v);}
  hasAttribute(k){return k in this.attrs;}
  getAttribute(k){return this.attrs[k]??null;}
  removeAttribute(k){delete this.attrs[k];}
  append(...xs){for(const x of xs){this.parts.push(x);if(x instanceof Box)x.parent=this;}}
  remove(){if(this.parent)this.parent.parts=this.parent.parts.filter(x=>x!==this);this.parent=null;}
  replaceChildren(...xs){for(const child of this.parts)if(child instanceof Box)child.parent=null;this.parts=[];this.append(...xs);}
  set textContent(s){this.replaceChildren(s);}
  get textContent(){return this.parts.map(x=>x instanceof Box?x.textContent:x).join('');}
  *nodes(){for(const child of this.parts)if(child instanceof Box){yield child;yield* child.nodes();}}
  matches(sel){
    const m=/^\[([\w-]+)(?:="?([^"\]]+)"?)?\]$/.exec(sel);
    if(m)return this.hasAttribute(m[1])&&(m[2]===undefined||m[2]===this.attrs[m[1]]);
    return sel.startsWith('.')?sel.slice(1).split('.').every(s=>this.classList.contains(s)):this.tag===sel;
  }
  closest(sel){return this.matches(sel)?this:this.parent?.closest(sel);}
  querySelectorAll(sel){return [...this.nodes()].filter(x=>x.matches(sel));}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
  contains(x){return x===this||[...this.nodes()].includes(x);}
  getBoundingClientRect(){return{width:440,height:184,left:28,top:60};}
  animate(){return {cancel(){},finished:new Promise(()=>{})};}
}
const doc=new Box('document'), win=new Box('window');
doc.createElement=tag=>new Box(tag);doc.documentElement=new Box('html');
globalThis.window=win;globalThis.document=doc;globalThis.Node=Box;
globalThis.innerWidth=1280;globalThis.innerHeight=720;
const ignore=()=>null,empty=()=>[];
const libs={soundStatus:()=>"off",quickSound:async()=>"off",icon:ignore,emblem:ignore,insignia:ignore,illustration:ignore,portrait:ignore,cardPicture:ignore,
  asset:ignore,packStatus:()=>'',bitmap:ignore,magnify:ignore,openPacks:ignore,playCue:ignore,stopVoice:ignore,
  frames:empty,createMobileEffects:()=>({observe:empty}),renderMobileEffect:ignore};
function load(code,scope,names) {
  // Load only this repository's reviewed presentation modules with inert asset hooks.
  return Function(...Object.keys(scope),'"use strict";\n'+code.replace(/^import .*$/gm,'')
    .replace(/^export \{.*$/gm,'').replace(/^export /gm,'')+'\nreturn {'+names+'}')( ...Object.values(scope) );
}
const phone=load(readFileSync('web/phone.js','utf8'),libs,'orders,handOrder,gestureIntent,touchDetails,explicitTouchConfirm');
const fx=load(src['web/effects.js'],libs,'createEffects,beats');
const ui=load(src['web/ui.js'],{...libs,...fx,...phone},'mount,decision,gameScene');
function test(id){return root.querySelector('[data-testid='+id+']');}
const root=new Box('main'),out=[];
const view=ui.mount(root,obj=>out.push(obj));
view.connection('online');
function draw(i){view.render(states[i]);return test('prompt')?.textContent;}
const tap=(b,detail=1)=>root.events.click.forEach(f=>f({target:b,detail}));
const here=(what)=>root.querySelector('.'+what);

a.equal(states.length,22);
const untouched=JSON.stringify(states);
const action=(id,key)=>root.querySelectorAll('[data-testid='+id+']').find(b=>key==null||b.dataset.id===String(key));
a.match(draw(0),/出牌阶段/);
a.ok(test('end')&&!test('cancel')&&test('confirm').disabled);
a.match(test('time-left').style.transform,/scaleX\(0\.49/);
const staleEnd=test('end');
tap(action('hand-card',17));
a.deepEqual(out.pop(),{type:'act',kind:'card',requestId:states[0].request.id,value:17});
a.match(draw(1),/【杀】.*请选择目标/);
a.ok(!test('end')&&test('confirm').disabled&&action('target',1).disabled);
a.ok(here('actor.unavailable')&&here('actor.eligible'));
tap(staleEnd);
tap(test('confirm'));
a.equal(out.length,0);
tap(action('target',2));
a.equal(out.pop().kind,'target');
a.match(draw(2),/待确认.*【杀】.*2席·张飞/);
a.equal(test('confirm').disabled,false);
a.equal(test('cancel').textContent,'撤销选择');
a.equal(test('target-order').textContent,'1');
a.ok(!test('end'));
tap(test('cancel'));
a.equal(out.pop().kind,'cancel');
draw(3);
tap(test('end'),2);
a.equal(out.length,0);
tap(test('end'));
a.equal(out.pop().kind,'end');
draw(4);draw(5);
view.connection('offline');tap(test('confirm'));a.equal(out.length,0);
view.connection('online');tap(test('confirm'));tap(test('confirm'));
a.equal(out.length,1);a.equal(out.pop().kind,'ok');
a.match(draw(6),/等待你响应.*【闪】/);
a.equal(test('cancel').textContent,'放弃响应');
a.equal(test('confirm').disabled,true);
a.match(draw(7),/待确认.*【闪】/);
a.equal(test('confirm').textContent,'确认响应');
draw(8);a.deepEqual(root.querySelectorAll('[data-testid=play-source]').map(n=>n.textContent),['刘备','应 · 张飞']);
draw(9);a.equal(test('cancel').textContent,'退出技能');a.ok(!test('end'));
a.match(draw(10),/陷阵.*刘备/);
draw(11);a.ok(test('point-wait'));a.equal(test('cancel').disabled,true);
a.ok(!test('point-wait').querySelector('.paper'));
draw(12);a.match(test('point-wait').textContent,/仅自己可见/);
a.equal(test('confirm').textContent,'确认拼点');
a.ok(!here('fx-point'));
draw(15);
a.equal(root.dataset.motionError,undefined);
a.equal(root.querySelectorAll('.fx-point').length,1);
a.match(here('fx-point').textContent,/发起方赢/);
a.equal(here('fx-point').querySelectorAll('.paper').length,2);
tap(test('skip-motion'));a.ok(!here('fx-point'));
draw(15);a.ok(!here('fx-point'));
draw(16);a.equal(root.querySelectorAll('.ally-label').length,1);
a.equal(here('battlefield').dataset.mode,'duo');
a.match(draw(17),/无懈可击/);
a.equal(root.querySelectorAll('[data-testid=offer-face]').length,4);
a.equal(root.querySelectorAll('[data-testid=card-choice]').length,0);
a.equal(test('cancel').textContent,'放弃响应');
a.match(draw(18),/五谷丰登/);
a.equal(root.querySelectorAll('[data-testid=card-choice]').length,4);
a.equal(test('confirm').disabled,true);
tap(test('card-choice'));
a.deepEqual(out.pop(),{type:'act',kind:'choice',requestId:states[18].request.id,value:'position_1'});
draw(19);a.equal(test('confirm').disabled,false);
draw(20);a.equal(root.querySelectorAll('[data-testid=offer-taken]').length,1);
a.match(test('offer-taken').textContent,/刘备/);
a.equal(test('offer-gallery').querySelectorAll('button').length,0);
draw(21);a.equal(root.querySelectorAll('[data-testid=offer-taken]').length,1);
a.equal(root.querySelectorAll('[data-testid=card-choice]').length,3);
a.equal(test('card-choice').dataset.id,'position_1');
a.match(test('card-choice').textContent,/杀/);
a.equal(test('offer-taken').querySelectorAll('button').length,0);
a.equal(untouched,JSON.stringify(states));
const multi=structuredClone(states[2]);
multi.players.push({seat:3,id:3,general:{name:'王异'},selected:true,targetOrder:1});
multi.players[1].targetOrder=2;
a.match(ui.decision(multi).hint,/3席·王异 → 2席·张飞/);
const expired=structuredClone(states[0]);expired.request.remainingMs=0;view.render(expired);
a.equal(test('countdown').textContent,'等待引擎');
a.equal(test('time-left').style.transform,'scaleX(0)');
a.equal(out.length,0);
a.equal(root.dataset.motionError,undefined);
console.log('OK — 22 native snapshots incl. Amazing Grace and Nullification, required actions, pending guard, private picks, point fight, timers, team and seat order');
process.exit(0);
