// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/poker.mjs 8766. One Chromium process, two private contexts, loopback only.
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
  await page.getByTestId('open-poker').waitFor({state:'attached'});
  status();
  return c;
}
async function paired(min=0){
  await until(()=>{
    status();
    return clients.every(c=>c.state?.position&&c.state.revision>=min)&&
      host().state.revision===guest().state.revision&&(!p().turn||nextActor());
  },'two paired local seats and a human decision',30000,22);
  const rev=host().state.revision;
  await Promise.all(clients.map(c=>c.page.locator('.poker[data-revision="'+rev+'"]').waitFor()));
  const a=host().state,b=guest().state;
  assert.equal(a.game,'poker');
  assert.equal(a.code,b.code);
  assert.notEqual(a.me,b.me);
  assert.equal(a.stage,b.stage);
  for(const key of ['board','street','phase','hand','turn','pot','result','actions','history','winners'])
    assert.deepEqual(a.position[key],b.position[key],key);
  for(const c of clients){
    const v=c.state.position;
    for(const forbidden of ['deck','hole','seed','rng','bot_rng','burned'])assert(!Object.hasOwn(v,forbidden));
    if(v.turn!==c.state.me)assert.deepEqual(v.legal,{});
    assert.equal(v.players.reduce((n,row)=>n+row.stack+row.committed,0),200*v.players.length);
    for(const row of v.players){
      const visible=row.inHand&&(row.id===c.state.me||Boolean(v.result?.showdown&&!row.folded));
      assert.equal(row.cards.length,visible?2:0);
      if(!visible)assert.equal(row.rank,'');
      if(row.shown)assert(v.result?.showdown&&!row.folded);
      const own=clients.find(t=>t.state.me===row.id);
      if(visible&&own)assert.deepEqual(row.cards,own.state.position.players.find(q=>q.id===row.id).cards);
    }
    const shown=await c.page.locator('.pk-seat').evaluateAll(seats=>seats.map(n=>[
      Number(n.dataset.testid.split('-').at(-1)),n.querySelectorAll('.pk-face').length,n.querySelectorAll('.pk-back').length]));
    assert.equal(shown.length,v.players.length);
    for(const [id,faces,backs] of shown){
      const row=v.players.find(q=>q.id===id);
      assert.equal(faces,row.cards.length);
      assert.equal(backs,row.inHand&&!row.folded&&!faces?2:0);
    }
  }
  status();
}
async function capture(c,tag){
  const file='poker-'+tag+'.png';
  const size=await c.page.evaluate(()=>{
    const table=document.querySelector('.poker');
    const row=el=>el.getBoundingClientRect();
    const overlaps=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&
      Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2;
    const seats=[...table.querySelectorAll('.pk-seat')].map(row);
    const board=row(table.querySelector('.pk-board'));
    const controls=row(table.querySelector('.pk-controls'));
    const overlapsBoard=seats.filter(s=>overlaps(s,board)).length;
    const collision=seats.some((s,i)=>seats.slice(i+1).some(t=>overlaps(s,t)));
    const overflow=[...table.querySelectorAll('.pk-layout,.pk-controls,.pk-editor,.pk-arena,.pk-buttons')]
      .filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className);
    return {width:innerWidth,height:innerHeight,overflow,overlapsBoard,collision,
      outside:seats.filter(s=>s.left<-1||s.right>innerWidth+1||s.bottom>controls.top+1).length,
      horizontal:document.documentElement.scrollWidth-innerWidth,vertical:table.scrollHeight-table.clientHeight};
  });
  await c.page.screenshot({path:out+file,animations:'disabled',caret:'hide',mask:[get(c,'room-code')],maskColor:'#122b2d'});
  shots.push({file,...size});
  assert.equal(size.horizontal,0,file);
  assert.equal(size.vertical,0,file);
  assert.deepEqual(size.overflow,[],file);
  assert.equal(size.outside,0,file);
  assert.equal(size.overlapsBoard,0,file);
  assert.equal(size.collision,false,file);
}
async function enter(size){
  const a=host(),b=guest();
  await tap(a,'open-poker');
  await get(a,'name').fill('听潮');
  await get(a,'size').selectOption(String(size));
  assert.equal(await get(a,'listed').isChecked(),false);
  await tap(a,'submit');
  await get(a,'start').waitFor();
  const code=a.state.code;
  assert(/^J[A-Z2-9]{5}$/.test(code));
  await tap(b,'join-room');
  await get(b,'code').fill(code);
  await get(b,'name').fill('南枝');
  await tap(b,'submit');
  await until(()=>a.state.players?.length===2&&b.state.stage==='waiting','second participant seated');
  assert(await get(b,'start').isDisabled());
  await tap(a,'start');
  await paired();
  assert.equal(a.state.players.filter(m=>m.bot).length,size-2);
  assert.equal(p().players.length,size);
  assert.equal(p().hand,1);
}
async function leave(){
  for(const c of [guest(),host()]){
    if(c.state.stage==='hall')continue;
    await tap(c,'leave');
    await until(()=>c.state.stage==='hall','leave poker room');
  }
}
async function move(op){
  const actor=nextActor(),rev=host().state.revision;
  assert(actor);
  await tap(actor,'pk-'+op);
  await paired(rev+1);
}

async function match(size){
  const a=host(),b=guest();
  await enter(size);
  const run={players:size,bots:size-2,decisions:0,hands:[],assertions:['private room','different seats',
    'both views in sync','no hidden opponents in DOM or frames','point total conserved']};
  runs.push(run);
  if(size===2){
    await tap(a,'pk-raise');
    await get(a,'pk-amount').fill('7');
    assert(await get(a,'pk-confirm-raise').isDisabled());
    await tap(a,'pk-max');
    await tap(a,'pk-confirm-raise');
    await get(a,'pk-confirm-allin').waitFor();
    await tap(a,'pk-cancel');
    assert.equal(p().pot,6);
    await tap(a,'pk-raise');
    await get(a,'pk-amount').fill('12');
    await move('confirm-raise');run.decisions++;
    assert.equal(p().target,12);
    await move('call');run.decisions++;
    assert.equal(p().board.length,3);
    await capture(a,'desktop');
    await tap(b,'pk-raise');
    await tap(b,'pk-half');
    assert.equal(await get(b,'pk-amount').inputValue(),'12');
    await capture(b,'mobile-raise');
    await tap(b,'pk-cancel');
    await capture(b,'mobile');
    await tap(b,'pk-ledger');
    await b.page.locator('.pk-dialog[open]').waitFor();
    await tap(b,'pk-close');
    run.assertions.push('under-minimum disabled','all-in confirmation cancelled','raise to 12','mobile half-pot','mobile ledger');
    const hand=b.state.position.players.find(r=>r.id===b.state.me).cards;
    const rev=b.state.revision;
    await b.page.reload();
    await paired(rev+1);
    assert.equal(b.resumes,1);
    assert.deepEqual(hand,b.state.position.players.find(r=>r.id===b.state.me).cards);
    run.assertions.push('reloaded mobile seat retained its hand');
  }else{
    await capture(a,'six');
    await capture(b,'six-mobile');
    await b.page.setViewportSize({width:360,height:740});
    await capture(b,'six-compact');
    await b.page.setViewportSize({width:390,height:844});
  }
  for(let count=0;count<170;count++){
    const v=p();
    if(v.result){
      const r=v.result;
      assert.equal(Object.values(r.delta).reduce((x,y)=>x+y,0),0);
      assert.equal(r.total,r.pots.reduce((sum,q)=>sum+Object.values(q.awards).reduce((x,y)=>x+y,0),0));
      run.hands.push({number:v.hand,showdown:r.showdown,pools:r.pots.length,total:r.total});
      if(size===2&&v.hand===1){
        assert(r.showdown);
        await capture(a,'showdown');
        await tap(b,'pk-details');
        assert(await b.page.locator('.pk-dialog[open] .pk-settlement').isVisible());
        await tap(b,'pk-close');
      }
      if(size===2&&v.hand===2)assert(!r.showdown);
      if(v.over)break;
      await move('next');
      run.decisions++;
      continue;
    }
    const active=nextActor(),allowed=active.state.position.legal;
    if(size===2&&v.hand===2)await move('fold');
    else if(allowed.check)await move('check');
    else if(allowed.call===v.players.find(row=>row.id===v.turn).stack){
      await tap(active,'pk-call');
      await move('confirm-allin');
    }else await move('call');
    run.decisions++;
  }
  assert(p().over&&p().winners.length);
  assert.equal(run.hands.length,p().hand);
  if(size===2)assert.equal(p().hand,6);
  assert(p().hand===6||p().players.filter(row=>row.stack>0).length===1);
  assert(await get(a,'rematch').isVisible());
  assert(!(await get(b,'rematch').isVisible()));
  run.points=p().players.map(row=>row.stack);
  run.winnerCount=p().winners.length;
  if(size===2)await capture(a,'final');
  await leave();
}
try{
  clients.push(await client(false),await client(true));
  await match(2);
  await match(6);
  status();
  report.pass=true;
}finally{
  await browser.close();
  await writeFile(out+'poker-test.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}
