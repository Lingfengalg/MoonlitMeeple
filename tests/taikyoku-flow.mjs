// SPDX-License-Identifier: GPL-3.0-or-later
// Public-state snapshots from the real adapter. This does not test browser layout.
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
const read=name=>readFileSync(new URL('../web/'+name,import.meta.url),'utf8');
const adapter=read('taikyoku.js'),names=read('taikyoku-names.js');
const engine=String.raw`
from server.taikyoku import Taikyoku, FORMS, _all_choices
from tests.test_taikyoku import SEATS, empty_game
import json
g=Taikyoku(SEATS,1,{})
views=[g.view(1),g.view(2)]
costs={}
for k,m in g.choices.items():
    saved=g.board.copy()
    g._apply(m)
    costs[k]=[402-sum(c>0 for c in g.board),402-sum(c<0 for c in g.board)]
    g.board=saved
g=Taikyoku(SEATS,1,{})
g.act(1,dict(op='move',m='x5xtr'))
views.extend([g.view(1),g.view(2)])
g=empty_game([(10,10,'K',1),(30,20,'LN',1),(29,20,'P',2),(0,0,'K',2)])
views.append(g.view(1))
igui=next(k for k,v in g.choices.items() if v[3]==3)
g.act(1,dict(op='move',m=igui))
views.append(g.view(1))
g=empty_game([(19,8,'K',1),(11,0,'P',1),(0,0,'K',2)])
views.append(g.view(1))
# Render every authorized position for both seats from the real initial board.
for line in (['wh1hr','bpcp','1h1jr','cpbp','xh0h','bpcp','0h0i'], ['oana','bpcp','naoa','cpbp']*2):
    g=Taikyoku(SEATS,1,{})
    views.extend([g.view(1),g.view(2)])
    for token in line:
        g.act(g.turn,dict(op='move',m=token))
        views.extend([g.view(1),g.view(2)])
print(json.dumps([views,costs,[[f.kanji,f.name,FORMS[f.promo].kanji if f.promo else ""] for f in FORMS[1:]]]))
`;
const exe=process.env.JIANGYUE_PYTHON||(process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python');
const run=spawnSync(exe,['-B','-c',engine],{encoding:'utf8'});
assert.equal(run.status,0,run.error?.message||run.stderr);
const [views,costs,pieces]=JSON.parse(run.stdout);
const doc={hidden:false,activeElement:null};
let allocations=0;
class Element {
  constructor(tag){
    this.tag=tag; this.dataset={};this.style={setProperty:(k,v)=>{this.style[k]=v;}};
    this.attrs={};this.listeners={};this.children=[];this.isConnected=true;
    this.scrollTop=0;this.scrollLeft=0;this.clientWidth=350;this.clientHeight=480;
    this.classes=new Set();this.classList={
      add:(...arr)=>arr.forEach(k=>this.classes.add(k)),remove:(...arr)=>arr.forEach(k=>this.classes.delete(k)),
      toggle:(k,v)=>v?this.classes.add(k):this.classes.delete(k)};
    allocations++;
  }
  set className(s){this.classes=new Set(s.split(' '));}
  get offsetWidth(){return parseInt(this.style['--pitch']||24)*36||350;}
  get offsetHeight(){return this.offsetWidth;}
  setAttribute(k,v){this.attrs[k]=String(v);}
  removeAttribute(k){delete this.attrs[k];}
  addEventListener(k,f){this.listeners[k]=f;}
  append(...args){this.children.push(...args);}
  replaceChildren(...args){this.children=args;}
  contains(el){return this===el||this.children.some(x=>x.contains?.(el));}
  closest(q){return q==='[data-idx]'&&this.dataset.idx!==undefined?this:null;}
  find(fn){if(!this.isConnected)return; if(fn(this))return this;for(const c of this.children){const x=c.find?.(fn);if(x)return x;}}
  querySelector(q){return this.find(x=>q==='button'?x.tag==='button':x.tag==='dialog'&&x.open);}
  click(){assert.ok(!this.disabled&&!this.hidden);this.listeners.click?.({target:this});}
  focus(){doc.activeElement=this;}
  scrollIntoView(){}
  remove(){this.isConnected=false;}
  showModal(){this.open=true;}
  close(){this.open=false;this.listeners.close?.();}
}
doc.createElement=name=>new Element(name);
const program=names.replace('export const','const')+'\n'+adapter.replace(/import \{CATALOG\}.*\n/,'')
  .replace('export function render','function render')+'\nreturn {render,parseToken,losses,CATALOG};';
const api=Function('document','window',program)(doc,{matchMedia:q=>({matches:q.includes('coarse')})});
assert.deepEqual(api.CATALOG.slice(1).map(x=>[x[0],x[1],x[3]]),pieces);
for(const [k,pair] of Object.entries(costs)){
  const value=api.losses(api.parseToken(k),views[0].board);
  assert.deepEqual([value.friends.length,value.opponents],pair,k);
}
assert.equal(Object.values(costs).filter(v=>v[0]).length,454);
const root=new Element('div'), sent=[];
let revision=0;
const render=(v,me=1,match=1)=>api.render(root,{position:views[v],me,code:'J12345',match,revision:++revision,
  players:[1,2].map(id=>({id,name:'席'+id,online:true}))},o=>sent.push(o));
const ui=id=>{const f=root.find(b=>b.dataset.testid===id);assert(f,id);return f;};
const cell=i=>root.tyView.cells.get(i);
const tap=i=>root.tyView.grid.onclick({target:cell(i)});
render(0);assert.equal(root.tyView.cells.size,1296);
assert.equal(root.tyView.level,2);
assert.equal(Array.from(root.tyView.cells.values()).filter(x=>x.tabIndex===0).length,1);
// Letterboxing in the fit view must not push a zoomed board down and right.
ui('ty-zoom-0').click();
root.tyView.scroll.scrollLeft=0;root.tyView.scroll.scrollTop=0;
ui('ty-zoom-2').click();
assert.equal(root.tyView.scroll.scrollTop,(34*36-480)/2);
assert.equal(root.tyView.scroll.scrollLeft,(34*36-350)/2);
ui('ty-zoom-3').click();assert.equal(root.tyView.level,3);
ui('ty-inspect').click();tap(1193);
assert.match(ui('ty-detail').textContent,/飛将/);ui('ty-inspect').click();
tap(1193);assert.ok(cell(1217).classes.has('risk'));
root.tyView.scroll.scrollTop=640;root.tyView.scroll.scrollLeft=820;
const kept=cell(1217);const before=allocations;render(0);
assert.ok(allocations-before<90);assert.equal(root.tyView.selected,1193);
assert.equal(cell(1217),kept);assert.equal(root.tyView.scroll.scrollLeft,820);
tap(1217);assert.equal(sent.length,0);
ui('ty-option-0').click();assert.match(ui('ty-accept-cost').textContent,/24/);
ui('ty-cancel-cost').click();assert.equal(sent.length,0);assert.equal(root.tyView.selected,1193);
tap(1217);ui('ty-option-0').click();ui('ty-accept-cost').click();
assert.deepEqual(sent,[{op:'move',m:'x5xtr'}]);
root.onActionRejected();ui('ty-clear').click();tap(900);tap(864);
assert.deepEqual(sent.at(-1),{op:'move',m:'p0o0'});
render(2);assert.equal(root.tyView.selected,-1);assert.equal(root.tyView.level,3);
assert.equal(root.tyView.scroll.scrollTop,640);assert.equal(root.tyView.scroll.scrollLeft,820);
assert.equal(cell(1217),kept);assert.ok(cell(1217).classes.has('last'));
render(3,2);assert.equal(root.tyView.grid.children[0],cell(1295));
tap(395);assert.equal(root.tyView.point,395);
root.tyView.grid.onkeydown({key:'ArrowLeft',preventDefault(){}});assert.equal(root.tyView.point,395);
root.tyView.grid.onkeydown({key:'ArrowRight',preventDefault(){}});assert.equal(root.tyView.point,394);
render(4,1,2);tap(1100);tap(1100);assert.equal(sent.length,2);
ui('ty-option-0').click();assert.equal(api.parseToken(sent.at(-1).m).kind,'igui');
render(5,1,2);assert.ok(cell(1064).classes.has('via'));
render(6,1,3);tap(396);tap(360);assert.match(ui('ty-option-1').textContent,/升变/);
ui('ty-option-1').click();assert.ok(sent.at(-1).m.endsWith('+'));
const boards=[new Element('div'),new Element('div')];
let cursor=7;
for(const [match,line,winner] of [[4,['wh1hr','bpcp','1h1jr','cpbp','xh0h','bpcp','0h0i'],1],
                                 [5,['oana','bpcp','naoa','cpbp','oana','bpcp','naoa','cpbp'],0]]){
  const moves=[];
  for(let ply=0;ply<=line.length;ply++){
    for(const [index,r] of boards.entries()){
      const position=views[cursor++],me=index+1;
      api.render(r,{position,me,code:'J12345',match,revision:100*match+ply,
        players:[1,2].map(id=>({id,name:'席'+id,online:true}))},o=>moves.push([me,o.m]));
      assert.equal(position.ply,ply);
      assert.equal(r.tyView.grid.children[0],r.tyView.cells.get(index?1295:0));
      const find=id=>r.find(b=>b.dataset.testid===id);
      if(ply===line.length){
        assert(position.over);assert.equal(position.winner,winner);
        assert(find('ty-result'));assert(find('ty-resign').hidden);
        find('ty-history').click();
        assert.equal(find('ty-log').children.at(-1).children.length,ply);
        find('ty-log-close').click();continue;
      }
      const token=line[ply],{from,to}=api.parseToken(token);
      const click=i=>r.tyView.grid.onclick({target:r.tyView.cells.get(i)});
      if(position.turn!==me){
        const count=moves.length;click(from);click(to);assert.equal(moves.length,count);
        continue;
      }
      const variants=position.legal.filter(t=>t.slice(0,4)===token.slice(0,4));
      assert(variants.includes(token));
      click(from);click(to);
      find('ty-option-'+variants.indexOf(token))?.click();
      find('ty-accept-cost')?.click();
      assert.deepEqual(moves.at(-1),[me,token]);
      assert.equal(moves.length,ply+1);
    }
  }
}
assert.equal(cursor,views.length);
console.log('301 names; 512 move costs; 454 friendly-loss previews; confirmation, cancel, grid reuse, zoom, rotation, keyboard, rejection, igui, promotion and two-seat 7/8 ply UI replays OK');
