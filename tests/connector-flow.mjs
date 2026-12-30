// SPDX-License-Identifier: GPL-3.0-or-later
// No third-party network, external model, browser or speaker required.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../web/'+name,import.meta.url),'utf8');
const campaign=read('campaign.js'),portal=read('portal.js');
const run=(code,opts)=>Function(...Object.keys(opts),code)(...Object.values(opts));
function node(tag,cls='',text=''){
  return {tag,cls,textContent:text,isConnected:true,children:[],dataset:{},attrs:{},
    classList:{add(){},toggle(){}},style:{setProperty(k,v){this[k]=v;}},
    setAttribute(k,v){this.attrs[k]=v;},focus(){},remove(){this.isConnected=false;},
    append(...args){this.children.push(...args);},replaceChildren(...args){this.children=args;}};
}
const bind={},sent=[],helper=[],links=[];
const act=(name,id,click)=>bind[id]={...node('button','',name),click};
const input=(id,value)=>bind[id]={...node('input'),value:String(value)};
const link=(mode,port,reply,fail)=>{
  const slot={mode,port,reply,fail,send(obj){helper.push(obj);},close(){this.closed=true;}};
  links.push(slot);return slot;
};
const gm={gm:true,p:{pieces:[],restores:0,scene:{text:'河口'},history:[
  {kind:'roll',roll:{formula:'1d6',total:5}},
  {kind:'check',whisper:true,roll:{formula:'私人',total:2}},
  {kind:'chat',text:'对话'}]},send:o=>sent.push(o),tabTo(){}};
const context={act,node,input,number:input,checkbox:(s,id,checked)=>[node('div'),bind[id]={checked}],
  group:()=>node('div'),field:()=>node('div'),caption:()=>node('small'),
  ref:(x,y)=>String.fromCharCode(65+x)+(1+y),connectLocal:link,helperCommand:()=>''};
const api=run(campaign.slice(campaign.indexOf('export function revealTokens('),campaign.indexOf('function chart('))
  .replaceAll('export ','')+'\nreturn {importTokens,dmPanel};',context);
const origin={grid:{columnWidth:32,columnHeight:25,offsetX:8,offsetY:-10},tokens:[
  {label:'守卫',id:'label-1',x:24,y:8,isVisibleForPlayers:true},
  {label:'黑影',id:'label-2',x:390,y:202,isVisibleForPlayers:false}]};
const panel=api.importTokens(gm);
const pull=()=>{bind['dr-pair'].click();const l=links.at(-1);assert.equal(l.mode,'map');assert.equal(l.port,'8792');
  l.reply({type:'paired'});assert.deepEqual(helper.at(-1),{type:'inspect'});return l;};
const deliver=(l,board=origin)=>l.reply({type:'map',board});
const first=pull();deliver(first);
assert.ok(first.closed);assert.equal(gm.mapLink,null);
assert.equal(sent.length,0);
bind['dr-add'].click();bind['dr-add'].click();
assert.deepEqual(sent,[{op:'import_tokens',tokens:[['守卫',0,0,false],['黑影',11,8,false]]}]);
const second=pull();deliver(second);bind['dr-public'].checked=true;bind['dr-add'].click();
assert.deepEqual(sent.at(-1).tokens,[['守卫',0,0,true],['黑影',11,8,false]]);
const stale=pull();gm.p.restores++;deliver(stale);bind['dr-add'].click();assert.ok(stale.closed);
gm.gm=false;bind['dr-pair'].click();assert.equal(links.length,3);gm.gm=true;
api.importTokens(gm);const invalid=pull();deliver(invalid,{...origin,tokens:[origin.tokens[0],origin.tokens[0]]});
assert.ok(bind['dr-add'].disabled);
const file=bind['dr-file'];file.files=[{size:4,text:async()=>JSON.stringify(origin)}];
await file.onchange();assert.ok(!bind['dr-add'].disabled);
file.files=[{size:262145,text:async()=>assert.fail()}];await file.onchange();
assert.ok(bind['dr-add'].disabled);assert.equal(sent.length,2);
api.dmPanel(gm);
bind['dm-pair'].click();const dm=links.at(-1);assert.equal(dm.mode,'dm');
dm.reply({type:'paired'});assert.match(helper.at(-1).summary,/河口.*\n.*1d6/);
assert.doesNotMatch(helper.at(-1).summary,/私人|对话|黑影/);
dm.reply({type:'draft',text:'水手招了招手。'});assert.equal(sent.length,2);
bind['dm-publish'].click();assert.deepEqual(sent.at(-1),{op:'chat',text:'【旁白】水手招了招手。'});
console.log('map inspection, preview, grid, visibility, invalid, restore and DM review OK');

const btn=(label,c,click)=>({...node('button',c,label),click});
let reduce=false;
const mem=new Map(),prefs={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
const doc={hidden:false};
const {arenaDesk}=run(portal.slice(portal.indexOf('function routeFrame('),portal.indexOf('function show(s){'))+
  '\nreturn {arenaDesk};',{btn,node,pairButton:()=>node('button'),localStorage:prefs,document:doc,
    globalThis:{matchMedia:()=>({matches:reduce})},setInterval:()=>1,clearInterval(){}});
const trace=[];
const module={render(root,s){
  const board=node('section');
  board.getBoundingClientRect=()=>({left:5,top:7,width:360,height:400});
  board.querySelector=sel=>sel.includes('*')?null:{getBoundingClientRect:()=>({
    left:sel.includes('e')?85:45,top:sel.includes('e')?52:17,width:40,height:40})};
  board.append=el=>trace.push(el);
  root.bar=node('nav');root.strip=node('div');
  root.querySelector=sel=>sel.includes('actions')?root.bar:sel.includes('grid')?board:root.strip;
}};
const root={};
function frame(ply,last,overrides={},game='xiangqi'){
  arenaDesk(root,{game,me:1,arena:{ready:[1,2],limitMs:5000},position:{
    ply,last,history:last?[last]:[],board:['p','p'],check:false,turn:1,over:false,...overrides}},module);
}
frame(0,'');assert.equal(trace.length,0);frame(1,'a0e0');assert.equal(trace.length,1);
assert.equal(trace[0].children[0].cls,'ai-ray');assert.equal(trace[0].attrs['aria-hidden'],'true');
frame(1,'a0e0');assert.equal(trace.length,1);
frame(2,'e0a0',{board:['p']});assert.equal(trace.at(-1).children.at(-1).textContent,'吃子');
root.bar.children[0].click();frame(3,'a0e0',{check:true});assert.equal(trace.length,2);
root.bar.children[2].click();assert.equal(trace.length,2);
root.arena.reconnecting=true;frame(4,'e0a0');assert.equal(trace.length,2);
frame(6,'e0a0');assert.equal(trace.length,2);
doc.hidden=true;frame(7,'e0a0');doc.hidden=false;
reduce=true;frame(8,'e0a0');assert.ok(root.bar.children[4].disabled);reduce=false;
frame(9,'P*4e',{},'shogi');assert.equal(trace.length,3);
assert.deepEqual(trace.at(-1).children.map(x=>x.cls),['ai-land','ai-seal']);
assert.equal(trace.at(-1).children.at(-1).textContent,'打入');
frame(10,'3a4e+',{},'shogi');assert.equal(trace.at(-1).children.at(-1).textContent,'成');
frame(11,'a0e0',{check:true});assert.equal(trace.at(-1).children.at(-1).textContent,'将军');
root.bar.children[4].click();assert.equal(mem.get('jy.arena.fx'),'off');
frame(12,'e0a0');assert.equal(trace.length,5);root.bar.children[4].click();
frame(13,'#badselector');assert.equal(trace.length,5);
frame(14,'a0e0',{over:true,winner:1});assert.equal(trace.length,6);
assert.equal(root.strip.children[0].textContent,'红方胜');
console.log('arena live frames, captures, check, drops, replay, reconnect, switch, reduced motion and result OK');
