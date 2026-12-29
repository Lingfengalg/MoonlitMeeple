// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/bridge.mjs 8766. One Chromium process, two private contexts, loopback only.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {base,wsOrigin,until,stamp} from './local.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const out=fileURLToPath(new URL('../proof/',import.meta.url));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run','--mute-audio']});
const errors=[],shots=[],runs=[];
const report={...stamp(),pass:false,browser:browser.version(),contexts:2,runs,shots,errors};
const clients=[];
let clicks=0, controls=0;
const checked=new Set();
function passed(name){checked.add(name);}
const host=()=>clients[0],guest=()=>clients[1],p=()=>host().state.position;
const get=(c,id)=>c.page.getByTestId(id);
const tap=(c,id)=>c.mobile?get(c,id).tap():get(c,id).click();
const nextActor=()=>clients.find(c=>c.state.me===p().turn);
const status=()=>{if(errors.length)throw Error('Browser or room failures: '+errors.join(', '));};
async function client(mobile){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},
    isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1,locale:'zh-CN',acceptDownloads:false,
    reducedMotion:mobile?'reduce':'no-preference',serviceWorkers:'block'});
  await context.route('**/*',r=>{
    if(new URL(r.request().url()).origin!==base||r.request().resourceType()==='media'){
      errors.push('Blocked nonlocal request or media');return r.abort();
    }
    return r.continue();
  });
  await context.routeWebSocket(url=>url.origin!==wsOrigin,ws=>{
    errors.push('Blocked external socket');return ws.close();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(6500);
  const c={page,context,mobile,state:null,resumes:0};
  page.on('pageerror',e=>errors.push(e.name+' in '+(mobile?'mobile':'desktop')));
  page.on('response',r=>{if(r.status()>=400)errors.push('HTTP '+r.status()+' '+new URL(r.url()).pathname);});
  page.on('console',m=>{if(m.type()==='error')errors.push('Console error');});
  page.on('websocket',ws=>{
    if(ws.url()!==wsOrigin+'/tables')errors.push('Unexpected local socket');
    ws.on('framereceived',({payload})=>{
      const m=JSON.parse(payload);
      if(m.type==='state')c.state=m.state;
      if(m.type==='error')errors.push('Server rejected legal action');
    });
    ws.on('framesent',({payload})=>{if(JSON.parse(payload).type==='resume')c.resumes++;});
  });
  const response=await page.goto(base+'/');
  assert.equal(response.status(),200);
  await page.locator('.signal.live').waitFor({state:'attached'});
  await page.getByTestId('open-bridge').waitFor({state:'attached'});
  status();
  return c;
}
async function paired(min=0){
  await until(()=>{
    status();
    return clients.every(c=>c.state?.position&&c.state.revision>=min)&&
      host().state.revision===guest().state.revision&&(!p().turn||nextActor());
  },'WS peers at a human decision',24000,20);
  const rev=host().state.revision;
  await Promise.all(clients.map(c=>c.page.locator('.bridge[data-revision="'+rev+'"]').waitFor()));
  const a=host().state,b=guest().state;
  assert.equal(a.game,'bridge');
  assert.equal(a.code,b.code);
  assert.notEqual(a.me,b.me);
  assert.equal(a.stage,b.stage);
  for(const key of ['board','phase','turn','nextSeat','contract','declarer','dummy','exposed','auction','trick','log','tricks','scores','result','history'])
    assert.deepEqual(a.position[key],b.position[key],key);
  for(const c of clients){
    const v=c.state.position;
    for(const forbidden of ['deck','hands','seed','rng'])assert(!Object.hasOwn(v,forbidden));
    if(v.turn!==c.state.me)assert.deepEqual(v.legal,{});
    for(const row of v.players){
      const visible=row.id===c.state.me||Boolean(v.exposed&&row.id===v.dummy);
      assert.equal(row.cards.length,visible?row.count:0);
    }
    const played=v.log.flatMap(t=>t.cards).concat(v.trick);
    assert.equal(played.length+v.players.reduce((n,r)=>n+r.count,0),52);
    assert.equal(new Set(played.map(m=>m.card)).size,played.length);
    assert.equal(v.log.length,v.tricks.NS+v.tricks.EW);
    const dom=await c.page.locator('.bridge').evaluate(root=>({
      own:root.querySelectorAll('.br-own .br-pick').length,
      dummy:root.querySelectorAll('.br-public .br-pick').length,
      play:[...root.querySelectorAll('[data-play]')].map(n=>n.dataset.play)
    }));
    const count=id=>v.players.find(r=>r.id===id).count;
    assert.equal(dom.own,v.result?0:count(c.state.me));
    assert.equal(dom.dummy,v.exposed&&v.phase==='play'&&v.dummy!==c.state.me?count(v.dummy):0);
    assert.deepEqual(dom.play,v.legal.cards||[]);
    if(v.phase==='play'&&v.nextSeat===v.dummy)assert.equal(v.turn,v.declarer);
  }
  passed('Two independent projections matched and withheld all private cards');
  passed('Only legal cards in the acting hand were enabled');
  status();
}

async function capture(c,tag){
  const file='bridge-'+tag+'.png';
  const size=await c.page.evaluate(()=>{
    const table=document.querySelector('.bridge');
    const row=el=>el.getBoundingClientRect();
    const overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&
      Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2;
    const seats=[...table.querySelectorAll('.br-seat')].map(row);
    const board=row(table.querySelector('.br-auction,.br-play,.br-result'));
    const field=row(table.querySelector('.br-stage'));
    const overlapsBoard=seats.filter(s=>overlaps(s,board)).length;
    const collision=seats.some((s,i)=>seats.slice(i+1).some(t=>overlaps(s,t)));
    const overflow=[...table.querySelectorAll('.br-layout,.br-strip,.br-stage,.br-hand-list,.br-auction,.br-calls,.br-top')]
      .filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className);
    return {width:innerWidth,height:innerHeight,overflow,overlapsBoard,collision,
      outside:seats.filter(s=>s.left<field.left-1||s.right>field.right+1||s.top<field.top-1||s.bottom>field.bottom+1).length,
      horizontal:document.documentElement.scrollWidth-innerWidth,vertical:table.scrollHeight-table.clientHeight};
  });
  await c.page.screenshot({path:out+file,animations:'disabled',caret:'hide',mask:[get(c,'room-code')],maskColor:'#102432'});
  shots.push({file,...size});
  assert.equal(size.horizontal,0,file);
  assert.equal(size.vertical,0,file);
  assert.deepEqual(size.overflow,[],file);
  assert.equal(size.outside,0,file);
  assert.equal(size.overlapsBoard,0,file);
  assert.equal(size.collision,false,file);
}
async function enter(){
  const a=host(),b=guest();
  await tap(a,'open-bridge');
  await get(a,'name').fill('江北');
  assert.equal(await get(a,'size').inputValue(),'4');
  assert(await get(a,'size').isDisabled());
  assert.equal(await get(a,'listed').isChecked(),false);
  await tap(a,'submit');
  await get(a,'start').waitFor();
  const code=a.state.code;
  assert(/^J[A-Z2-9]{5}$/.test(code));
  await tap(b,'join-room');await get(b,'code').fill(code);
  await get(b,'name').fill('东篱');await tap(b,'submit');
  await until(()=>a.state.players?.length===2&&b.state.stage==='waiting','second participant seated');
  assert(await get(b,'start').isDisabled());
  await tap(a,'start');
  await paired();
  assert.equal(a.state.players.filter(m=>m.bot).length,2);
  assert.equal(p().players.length,4);
  assert.equal(p().board,1);
  passed('Private lobby entry with North/East human and South/West bot seats');
}
async function leave(){
  for(const c of [guest(),host()]){
    if(c.state.stage==='hall')continue;
    await tap(c,'leave');
    await until(()=>c.state.stage==='hall','leave bridge room');
  }
}
async function move(id){
  const actor=nextActor(),rev=host().state.revision;
  assert(actor);
  await tap(actor,'br-'+id);
  clicks++;
  await paired(rev+1);
}
async function call(value){
  const actor=nextActor();
  assert(actor.state.position.legal.bids.includes(value));
  await tap(actor,'br-level-'+value[0]);
  await tap(actor,'br-suit-'+value[1]);
  await move('bid');
}

async function match(){
  await enter();
  const a=host(),b=guest();
  await capture(a,'auction');
  await call('3N');
  assert(await get(b,'br-level-3').isDisabled());
  assert(!(await get(b,'br-double').isDisabled()));
  await capture(b,'auction-mobile');
  await b.page.setViewportSize({width:360,height:740});
  await capture(b,'auction-compact');
  await b.page.setViewportSize({width:390,height:844});
  await move('pass');
  assert.equal(p().phase,'play');
  assert.equal(p().declarer,1);
  assert.equal(p().dummy,3);
  assert.equal(p().turn,2);
  assert.equal(p().exposed,false);
  assert.equal(p().players[2].cards.length,0);
  await move('own-'+b.state.position.legal.cards[0]);
  assert.equal(p().turn,1);
  assert.equal(p().nextSeat,3);
  assert.equal(p().players[2].cards.length,13);
  await capture(a,'dummy');
  await capture(b,'mobile');
  await b.page.setViewportSize({width:360,height:740});
  await capture(b,'compact');
  await b.page.setViewportSize({width:390,height:844});
  passed('Opening lead exposed dummy, now controlled by declarer');
  await tap(b,'br-ledger');
  await b.page.locator('.br-dialog[open]').waitFor();
  await tap(b,'br-close');
  const rev=a.state.revision,own=p().players[0].cards;
  await a.page.reload();
  await paired(rev+1);
  assert.equal(a.resumes,1);
  assert.deepEqual(p().players[0].cards,own);
  assert.equal(p().nextSeat,3);
  passed('Desktop refresh retained the acting dummy hand');
  let trickShot=false,mobileDummy=false;
  for(let i=0;i<245;i++){
    const v=p(), actor=nextActor();
    if(v.result){
      assert(!v.result.passed);
      assert.equal(v.log.length,13);
      runs.push({board:v.board,strain:v.contract.strain,level:v.contract.level,
        declarer:v.declarer,tricks:v.tricks,points:v.result.points,side:v.result.side});
      if(v.board===1){
        await capture(b,'settlement-mobile');
        await tap(b,'br-details');
        await b.page.locator('.br-dialog[open] .br-award-line').first().waitFor();
        await tap(b,'br-close');
      }
      if(v.over)break;
      await move('next');
      continue;
    }
    if(v.phase==='auction'){
      if(!v.contract)await call(v.board===2?'4H':v.board===3?'4S':'3N');
      else await move('pass');
    }else{
      if(v.trick.length===3&&!trickShot){
        await capture(a,'trick');
        trickShot=true;
      }
      const dummy=v.nextSeat===v.dummy;
      if(dummy){
        controls++;
        if(actor.mobile&&!mobileDummy){
          await capture(b,'dummy-mobile');
          mobileDummy=true;
        }
      }
      await move((dummy?'public-':'own-')+actor.state.position.legal.cards[0]);
    }
  }
  assert(mobileDummy&&controls>=26);
  assert.equal(runs.length,4);
  assert.equal(runs.reduce((n,r)=>n+r.tricks.NS+r.tricks.EW,0),52);
  assert.equal(p().scores.NS+p().scores.EW,runs.reduce((n,r)=>n+r.points,0));
  assert(p().over&&p().winners.length);
  assert(await get(a,'rematch').isVisible());
  assert(!(await get(b,'rematch').isVisible()));
  await capture(a,'final');
  report.scores=p().scores;
  passed('Four contracts and 52 complete tricks with final score agreement');
  passed('Mobile ledger, settlement details and dummy control');
  await leave();
}
try{
  clients.push(await client(false),await client(true));
  await match();
  status();
  report.pass=true;
}finally{
  await browser.close();
  Object.assign(report,{actions:clicks,dummyCardsPlayed:controls,checks:[...checked]});
  await writeFile(out+'bridge-test.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}
