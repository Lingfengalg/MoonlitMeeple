// SPDX-License-Identifier: GPL-3.0-or-later
// Real gestures on the local FreeKill page, with the two visible seat projections.
import {createRequire} from 'node:module';
import {writeFile,mkdir} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {base,wsOrigin,until,stamp,checkView,compareViews} from './local.mjs';
import {handOrder,gestureIntent} from '../web/phone.js';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const dir=fileURLToPath(new URL('../proof/',import.meta.url));await mkdir(dir,{recursive:true});
const result={...stamp(),pass:false,seed:1234,shots:[],checks:[],matches:[],errors:[]};
const browser=await chromium.launch({headless:true,args:['--disable-sync','--disable-background-networking','--no-first-run','--mute-audio']});
result.browser=browser.version();
const pass=t=>{result.checks.push(t);console.log('PASS',t);};
const people=[];
function healthy(){
  assert.deepEqual(result.errors,[]);
  for(const p of people)if(p.failure)throw p.failure;
  return true;
}
async function client(mobile){
  const viewport=mobile?{width:390,height:844}:{width:1366,height:768};
  const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,locale:'zh-CN',serviceWorkers:'block',acceptDownloads:false});
  await ctx.route('**/*',route=>{
    if(new URL(route.request().url()).origin===base)return route.continue();
    result.errors.push('Foreign URL');return route.abort();
  });
  await ctx.routeWebSocket(url=>url.origin!==wsOrigin,ws=>{result.errors.push('Foreign WebSocket');return ws.close();});
  const page=await ctx.newPage();page.setDefaultTimeout(6500);
  const p={page,ctx,sent:[],mobile,id:mobile?'mobile':'desktop',ui:key=>page.getByTestId(key),
    item:(action,key)=>page.locator('[data-testid="'+action+'"][data-id="'+key+'"]'),
    tap:control=>mobile?control.tap():control.click()};
  page.on('pageerror',e=>result.errors.push(e.message.slice(0,100)));
  page.on('response',r=>{if(r.status()>=400)result.errors.push('local status '+r.status());});
  page.on('websocket',ws=>{
    if(new URL(ws.url()).pathname!=='/ws')return;
    ws.on('framesent',({payload})=>{const frame=JSON.parse(payload);p.sent.push(frame.kind||frame.type);});
    ws.on('framereceived',({payload})=>{
      try{
        const frame=JSON.parse(payload);
        if(frame.type==='error')throw Error(frame.message);
        if(frame.type==='state'){checkView(frame.state);p.state=frame.state;}
      }catch(e){p.failure=e;}
    });
  });
  people.push(p);
  await page.goto(base+'/');
  await p.tap(p.ui('open-freekill'));
  await p.ui('lobby').waitFor();
  await until(()=>p.state?.stage==='lobby','FreeKill lobby');
  return p;
}
async function shot(p,label){
  const name='handheld-'+label+'-'+p.id+'.png';
  const dims=await p.page.evaluate(()=>({w:innerWidth,h:innerHeight,right:document.documentElement.scrollWidth,
    broken:[...document.images].filter(x=>x.complete&&!x.naturalWidth).length,
    spill:[...document.querySelectorAll('.operation .actions button,.kite-controls button,.fan-tools button')].filter(x=>{
      const b=x.getBoundingClientRect();return b.width&&(b.left<-.2||b.right>innerWidth+.2||b.bottom>innerHeight+.2);
    }).length}));
  assert(dims.right<=dims.w&&!dims.broken&&!dims.spill,JSON.stringify(dims));
  await p.page.screenshot({path:join(dir,name),caret:'hide',mask:[p.ui('room-code')],maskColor:'#102a2f'});
  result.shots.push({name,...dims});
}
const waitForRequest=async p=>p.page.locator('[data-request="'+p.state.request.id+'"]').waitFor();
async function act(p,button,key=null){
  const before=p.state.request?.id;assert(before,button+' requires a prompt');
  await waitForRequest(p);
  await p.tap(key===null?p.ui(button):p.item(button,key));
  await until(()=>healthy()&&p.state.request?.id!==before,button,5000,12);
}
async function pick(p,hero){
  await p.tap(p.ui('pick-general'));
  await p.ui('catalog-dialog').waitFor();
  assert.equal(parseInt(await p.page.locator('.index-count').innerText()),152);
  await p.ui('catalog-search').fill(hero);
  const entry=p.page.locator('[data-testid=catalog-item][data-key="'+hero+'"]');
  await p.tap(entry);await p.ui('catalog-pick').waitFor();
  if(hero==='nanhualaoxian')await shot(p,'catalog');
  await act(p,'catalog-pick');await p.ui('catalog-dialog').waitFor({state:'hidden'});
  assert(p.state.request.choices.some(c=>c.key===hero&&c.selected));
  await act(p,'confirm');
}
async function prompt(){
  const p=await until(()=>{
    healthy();
    if(people.every(x=>x.state?.stage==='over'))return 'done';
    return people.find(x=>x.state?.stage==='game'&&x.state.request);
  },'next visible request',20000,15);
  if(p!=='done')await waitForRequest(p);
  return p;
}
async function setup(hero){
  const a=people[0],b=people[1];
  await a.ui('nickname').fill('青岚');
  await a.ui('size').selectOption('2');
  await a.ui('pack').selectOption('mobile');
  await a.ui('selection').selectOption('free');
  await a.tap(a.ui('create'));await a.ui('room-code').waitFor();
  await b.tap(b.ui('join-tab'));await b.ui('nickname').fill('长风');
  await b.ui('room-input').fill(a.state.code);
  await b.tap(b.ui('join'));await b.ui('room-code').waitFor();
  await a.tap(a.ui('start'));const actor=await prompt();
  await pick(actor,hero);const guest=await prompt();await pick(guest,'liubei');
  assert(actor.mobile,'Fixed-seed hero must be on small touchscreen');
  await until(()=>people.every(p=>p.state.hand?.length),'two hands',10000);
  compareViews(actor.state,guest.state);
  return actor;
}
async function complete(hero){
  let n=0;
  while(n<430){
    const p=await prompt();if(p==='done')break;
    await act(p,'trust');n++;
  }
  healthy();const [a,b]=people;
  for(const p of people){assert.equal(p.state.stage,'over');await p.ui('result').waitFor();}
  assert.deepEqual(a.state.winners,b.state.winners);assert(a.state.winners.length);
  result.matches.push({hero,stepsViaAI:n,round:a.state.round,winnerCount:a.state.winners.length});
  if(hero==='nanhualaoxian')await shot(b,'settlement');
  for(const p of [b,a]){
    await p.tap(p.ui('result').getByTestId('leave'));
    await p.ui('lobby').waitFor();await until(()=>healthy()&&p.state.stage==='lobby','return to lobby');
  }
  pass(hero+' full match with matching winners and clean exit');
}
function bestCourse(zones){
  function go(i,y,route){
    if(i===6)return route;
    for(const [dir,d] of [['level',0],['rise',-1],['dive',1]]){
      const h=y+d,z=zones[i];
      if(h<1||h>7||h===z.storm||z.star&&z.star!==h)continue;
      const newRoute=go(i+1,h,[...route,dir]);if(newRoute)return newRoute;
    }
  }
  return go(0,4,[]);
}
async function kite(){
  const hero='nanhualaoxian',owner=await setup(hero);
  for(let i=0;i<20;i++){
    const p=await prompt();
    if(p===owner&&p.state.request.command==='PlayCard')break;
    await act(p,'trust');
  }
  await act(owner,'skill','mobile__yufeng');await act(owner,'confirm');
  await owner.ui('kite-route').waitFor();
  const other=people.find(p=>p!==owner);
  assert(!other.state.request?.flight);
  const route=bestCourse(owner.state.request.flight.zones);
  assert.equal(route.length,6);
  for(const [n,dir] of route.entries()){
    assert(!owner.state.request.ok);await act(owner,'choice',dir);
    if(n===2) {
      await shot(owner,'kite');
      const prior=owner.state.request.flight;
      await owner.page.reload();
      await owner.ui('kite-route').waitFor();
      await until(()=>owner.sent.includes('resume')&&owner.state.request?.flight,'kite resume');
      assert.deepEqual(owner.state.request.flight,prior);
      await owner.page.setViewportSize({width:844,height:390});await shot(owner,'kite-landscape');
      await owner.page.setViewportSize({width:390,height:844});
    }
  }
  assert.equal(owner.state.request.flight.score,3);assert(owner.state.request.ok);
  await act(owner,'confirm');
  assert.match(owner.state.request.prompt,/御风.*3/);
  await act(owner,'target',other.state.me);await act(owner,'confirm');
  pass('Kite challenge persisted across reload and returned three stars to the original skill');
  await complete(hero);
}
async function attendant(){
  const hero='shichangshi',owner=await setup(hero),r=owner.state.request;
  assert.equal(r.command,'CustomDialog');assert.equal(r.choices.length,4);
  assert(!r.free);const opt=r.choices.find(c=>c.enabled);
  assert.equal(await owner.ui('pick-general').count(),0);
  for(const c of r.choices)assert.equal(await owner.item('general',c.key).isEnabled(),c.enabled);
  await act(owner,'general',opt.key);await shot(owner,'attendant');
  await act(owner,'confirm');
  await until(()=>owner.state.players.find(x=>x.id===owner.state.me).general?.key?.startsWith('changshi__'),'party transformation');
  pass('Danggu accepts only the enabled candidates and transforms the seat');
  await complete(hero);
}
async function gesture(){
  const hero='mobile__simazhao',p=await setup(hero);assert.equal((await prompt()).state.me,p.state.me);
  const card=p.state.hand.find(c=>c.key==='slash'&&c.enabled);assert(card);
  const old=p.sent.length, orig=[...p.state.hand];
  await p.tap(p.ui('fan'));await p.page.locator('dialog[data-pane=fan]').waitFor();
  for(const order of ['type','suit','pip','deal']){
    await p.tap(p.item('fan-order',order));
    const ids=await p.ui('fan-card').evaluateAll(a=>a.map(x=>Number(x.dataset.id)));
    assert.deepEqual(ids,handOrder(orig,order).map(c=>c.id));
    if(order==='suit')await shot(p,'sort');
  }
  await p.tap(p.ui('close'));assert.equal(p.sent.length,old);
  const session=await p.ctx.newCDPSession(p.page);
  const touch=(type,point)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
  const center=box=>({x:Math.round(box.x+box.width*.47),y:Math.round(box.y+box.height*.53)});
  const current=p.item('hand-card',card.id);await current.scrollIntoViewIfNeeded();
  let origin=center(await current.boundingBox());
  await touch('touchStart',origin);await wait(590);await touch('touchEnd');
  await p.page.locator('dialog[data-pane=card-info]').waitFor();assert.equal(p.sent.length,old);
  await p.tap(p.ui('close'));
  pass('Four in-browser orderings and long-press inspect a card without a game message');
  const target=p.state.players.find(x=>x.id!==p.state.me);
  const dest=center(await p.item('target',target.id).boundingBox());
  origin=center(await current.boundingBox());
  await touch('touchStart',origin);
  for(let j=1;j<=11;j++)await touch('touchMove',{x:origin.x+(dest.x-origin.x)*j/11,y:origin.y+(dest.y-origin.y)*j/11});
  await p.page.locator('.actor.aimed').waitFor();await shot(p,'aim');
  await touch('touchEnd');
  await until(()=>healthy()&&p.state.players.some(x=>x.selected&&x.id===target.id),'drag acknowledges target');
  assert.deepEqual(p.sent.slice(old),['card','target']);assert(p.state.request.ok);
  await shot(p,'target');
  await p.page.evaluate(()=>{
    const events=window.testConfirm=[];
    for(const kind of ['pointerdown','pointerup','pointercancel','click']){
      window.addEventListener(kind,e=>{
        const b=e.target.closest('button');
        const record={kind,target:b?.dataset.testid,disabled:b?.disabled,primary:e.isPrimary,pt:e.pointerType};
        events.push(record);
        queueMicrotask(()=>{record.cancelled=e.defaultPrevented;record.connected=b?.isConnected;});
      },true);
    }
  });
  try{await act(p,'confirm');}catch(e){
    console.error('Confirm gesture',await p.page.evaluate(()=>window.testConfirm),p.sent.slice(old));
    throw e;
  }
  assert.equal(p.sent[old+2],'ok');await session.detach();
  pass('Native touch selects a card and an engine-authorized target with separate confirmation');
  await complete(hero);
}
try{
  assert.equal(gestureIntent({x:0,y:0,touch:true},{clientX:38,clientY:-3}),'scroll');
  await client(false);await client(true);
  await gesture();await kite();await attendant();healthy();result.pass=true;
}finally{
  await browser.close();
  await writeFile(join(dir,'handheld-test.json'),JSON.stringify(result,null,2)+'\n');
}
