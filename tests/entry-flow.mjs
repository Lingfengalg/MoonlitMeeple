// SPDX-License-Identifier: GPL-3.0-or-later
// Exercise the actual entry points and form handlers without any browser profile.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../web/'+name,import.meta.url),'utf8');
const ui=read('ui.js'),portal=read('portal.js'),games=JSON.parse(read('games.json')).games;
class Part{
  constructor(tag,c='',s=''){this.tag=tag;this.c=c;this.textContent=s;this.children=[];this.dataset={};this.value='';this.classList={toggle(){}};}
  append(...items){for(const x of items){this.children.push(x);if(typeof x==='object')x.parentNode=this;}}
  prepend(x){this.children.unshift(x);}
  replaceChildren(){this.children=[];}
  get childElementCount(){return this.children.length;}
  select(){} focus(){}
  find(f){if(f(this))return this;for(const x of this.children){const m=x.find?.(f);if(m)return m;}}
}
const cut=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>=0,a);return s.slice(i,j);};
const node=(...a)=>new Part(...a);
const pool={shelf:node('div'),'party-size':node('select')};
const body=node('div'),messages=[],notices=[],urls=[],stash=new Map();
const env={
  games,el:id=>pool[id],node,btn:(s,c,fn)=>Object.assign(node('button',c,s),{onclick:fn}),
  gamesOnline:Object.keys(games),cover(){},seatCount:([a,b])=>a+'-'+b,
  pop(){body.replaceChildren();},body,player:'jy.alias',selected:'全部',
  write:x=>messages.push(x),notify:s=>notices.push(s),optionValue:x=>String(x),
  sessionStorage:{getItem:k=>stash.get(k),setItem:(k,v)=>stash.set(k,v),removeItem:k=>stash.delete(k)},
  location:{assign:u=>urls.push(u)}
};
const src=cut(portal,'const use=',"const auth=")+cut(portal,'function openForm(','function renderRooms(')
  +cut(portal,"const party=el('party-size')",'function listRanks(')+'return {party,renderShelf,openForm}';
const h=Function(...Object.keys(env),'"use strict";\n'+src)(...Object.values(env));
const get=id=>body.find(x=>x.dataset.testid===id);
const submit=()=>body.find(x=>x.tag==='form').onsubmit({preventDefault(){}});
const counts=[];
for(let n=2;n<=8;n++){
  h.party.value=String(n);h.renderShelf();
  counts.push(pool.shelf.childElementCount);
  const fk=pool.shelf.children.find(s=>s.dataset.game==='freekill');
  assert.equal(fk.href,'/freekill#seats-'+n);
}
assert.deepEqual(counts,[16,6,11,4,4,2,2]); // Taikyoku is also a two-seat table.
h.party.value='4';h.openForm('harbor');assert.equal(get('size').value,'4');
h.openForm();let code=get('code');code.value='１２３-４５６';code.oninput();get('name').value=' 阿月 ';
submit();assert.equal(urls.pop(),'/freekill#join');assert.equal(messages.length,0);
const restore=Function('globalThis','sessionStorage','history','location',
  cut(ui,'  const draft = {','  // A private,')+'return draft;');
const readRoute=hash=>restore({location:{hash}},env.sessionStorage,{replaceState(){}},{pathname:'/freekill',search:''});
let draft=readRoute('#join');assert.equal(draft.name,'阿月');assert.equal(draft.code,'123456');assert.equal(draft.join,true);
assert.equal(readRoute('#join').code,'');assert.equal(readRoute('#seats-4').size,4);assert.equal(readRoute('#seats-9').size,5);
code.value='J-2abcd';code.oninput();submit();assert.equal(messages.pop().code,'J2ABCD');
code.value='1234567';code.oninput();submit();assert.equal(messages.length,0);assert.equal(urls.length,0);assert(notices.length);
const label=Function('plain','list',cut(ui,'function discardAction','function operation')+'return discardAction;')(String,v=>v||[]);
const request={command:'AskForUseActiveSkill',prompt:'请弃置 2 张牌',min:1,max:1,ok:false};
const snap={phase:'弃牌',request,hand:[{selected:true},{selected:false}]};
assert.equal(label(snap),'已选 1 张');snap.hand[1].selected=true;
assert.equal(label(snap),'已选 2 张');request.ok=true;assert.equal(label(snap),'弃置 2 张');
request.cancel=true;assert.equal(label(snap),'');
console.log('seat filters, handoff without auto-join, input normalization, one-use room code, Lua discard authority OK');
