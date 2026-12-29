// SPDX-License-Identifier: GPL-3.0-or-later
// Two actual UI clients. Only public projections are compared. Never store session credentials.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {base,wsOrigin,stamp,until} from './local.mjs';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const out=fileURLToPath(new URL('../proof/',import.meta.url));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-sync','--mute-audio','--no-first-run']});
const ids=['crokinole','go','chess','liarsdice'];
const selected=process.argv.slice(3);
const names=['江枫','晚汀'];
const errors=[];
const screenshots=[];
const result={...stamp(),browser:browser.version(),pass:false,modules:{},screenshots,errors};
async function client(mobile){
 const label=mobile?'mobile':'desktop';
 const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},locale:'zh-CN',
    isMobile:mobile,hasTouch:mobile,reducedMotion:mobile?'reduce':'no-preference',serviceWorkers:'block',acceptDownloads:false});
 await context.route('**/*',async route=>{
   const req=route.request();
   if(new URL(req.url()).origin!==base||req.resourceType()==='media'){
     errors.push(label+' blocked external request');return route.abort();
   }
   return route.continue();
 });
 await context.routeWebSocket(url=>url.origin!==wsOrigin,ws=>{errors.push('external socket');return ws.close();});
 const page=await context.newPage();page.setDefaultTimeout(6800);
 const current={page,context,label,state:null,resumes:0,rejected:[],mobile};
 page.on('websocket',sock=>{
   assert.equal(sock.url(),wsOrigin+'/tables');
   sock.on('framereceived',({payload})=>{
     const m=JSON.parse(payload);
     if(m.type==='state')current.state=m.state;
     if(m.type==='error')current.rejected.push(m.message);
   });
   sock.on('framesent',({payload})=>{if(JSON.parse(payload).type==='resume')current.resumes++;});
 });
 page.on('pageerror',e=>errors.push(label+' '+e.name+' '+e.message.slice(0,100)));
 page.on('console',m=>{if(m.type()==='error')errors.push(label+' '+m.text().slice(0,140));});
 page.on('response',r=>{if(r.status()>=400)errors.push(label+' '+r.status()+' '+new URL(r.url()).pathname);});
 const response=await page.goto(base+'/');assert.equal(response.status(),200);
 await page.locator('.signal.live').waitFor();await page.locator('[data-testid=open-go]').waitFor({state:'attached'});
 const tap=async loc=>mobile?loc.tap():loc.click();
 const click=id=>tap(page.getByTestId(id));
 return Object.assign(current,{tap,click});
}
async function shot(c,name,fullPage=false){
 const p=c.page;await p.waitForTimeout(110);
 const size=await p.evaluate(()=>({w:innerWidth,h:innerHeight,documentWidth:document.documentElement.scrollWidth,
   contentOverflow:[...document.querySelectorAll('.tb,.tb-center,.tb-right,.tb-left')].filter(el=>el.scrollWidth>el.clientWidth+2).map(x=>x.className),
   broken:[...document.images].filter(i=>i.complete&&i.naturalWidth<1).length}));
 const file=name+'-'+c.label+'.png';
 await p.screenshot({path:out+file,animations:'disabled',caret:'hide',fullPage});
 screenshots.push({file,...size});assert.equal(size.broken,0,file);assert.equal(size.documentWidth,size.w,file);
 if(size.contentOverflow.length)throw Error('horizontal overflow '+file+' '+size.contentOverflow);
}
let a,b;
const clients=()=>[a,b];
const actor=()=>clients().find(x=>x.state.me===a.state.position.turn);
const p=()=>a.state.position;
async function same(min=0){
 await until(()=>clients().every(c=>c.state?.position&&c.state.revision>=min)&&a.state.revision===b.state.revision,'paired state after '+min,8000);
 assert.notEqual(a.state.me,b.state.me);assert.equal(a.state.code,b.state.code);
 assert.equal(a.state.stage,b.state.stage);assert.equal(p().turn,b.state.position.turn);
 assert.equal(p().over,b.state.position.over);
 for(const k of ['pieces','board','last','counts','bid','history','remaining','points','score','winner'])
   if(p()[k]!==undefined)assert.deepEqual(p()[k],b.state.position[k],k);
 if(a.state.game==='liarsdice'){
  for(const c of clients()){
    const data=c.state.position;assert(!Object.hasOwn(data,'dice'));
    if(!data.over)assert.equal(data.cup.length,data.counts[c.state.me]);
  }
 }
 if(a.state.game==='chess'&&!p().over)assert.equal(clients().find(t=>t!==actor()).state.position.legal.length,0);
 if(errors.length)throw Error(errors.join(', '));
}
async function open(game){
 await a.click('open-'+game);
 await a.page.getByTestId('name').fill(names[0]);
 if(game==='liarsdice')await a.page.getByTestId('size').selectOption('2');
 await a.page.getByTestId('listed').check();
 await a.click('submit');await a.page.getByTestId('start').waitFor();
 const code=a.state.code;assert(/^J[A-Z2-9]{5}$/.test(code));
 if(game==='crokinole'){
   await b.tap(b.page.locator('[data-nav=rooms]'));await b.page.locator('.listed').filter({hasText:code}).getByRole('button').tap();
 }else{
   await b.click('join-room');await b.page.getByTestId('code').fill(code);
 }
 await b.page.getByTestId('name').fill(names[1]);await b.click('submit');
 await until(()=>a.state.players.length===2&&b.state.stage==='waiting','second seat');await b.page.getByTestId('start').waitFor();
 assert(await b.page.getByTestId('start').isDisabled());
 await a.click('start');await same();
 for(const c of clients())await c.page.locator('#mount .tb-center').waitFor();
}
const act=async operation=>{
 const rev=a.state.revision;
 await operation(actor());await same(rev+1);
};
async function reconnect(){
 const first=b.state.me,turn=p().turn,old=b.resumes;
 await b.page.goto('about:blank');
 await until(()=>a.state.players.find(x=>x.id===first)?.online===false,'disconnected seat');
 await b.page.goto(base);await b.page.locator('#mount .tb-center').waitFor();
 await until(()=>a.state.players.every(x=>x.online)&&b.resumes>old,'resumed seat');await same();
 assert.equal(b.state.me,first);assert.equal(p().turn,turn);
}
async function exercise(game){
 const recall=screenshots.length;const rejects=clients().map(c=>c.rejected.length);
 await open(game);
 let steps=0;const done=[];
 const move=async operation=>{await act(operation);steps++;};
 const both=async label=>{for(const c of clients())await shot(c,game+'-'+label);};
 if(game==='crokinole'){
  await both('aim');
  await a.page.getByTestId('power').fill('46');
  await move(c=>c.click('shoot'));
  assert.equal(p().score[0],15);assert(p().last.valid);assert(p().last.frames.length>3);
  await b.page.getByTestId('power').fill('63');await move(c=>c.click('shoot'));
  assert(p().last.frames.length>4);
  await a.page.waitForTimeout(1100);
  await both('collision');
  while(!p().over&&steps<65)await move(c=>c.click('shoot'));
  assert.equal(steps,64);assert.equal(p().history.length,4);assert.equal(p().points[0]+p().points[1],8);
  done.push('64 shots','collision trace','four round scores');
 }else if(game==='go'){
  for(const i of [1,10,9,70,11,69,19])await move(c=>c.tap(c.page.locator('[data-point="'+i+'"]')));
  assert.equal(p().board[10],0);assert.equal(p().captures[0],1);
  const invalid=actor();const old=p().ply;
  await invalid.tap(invalid.page.locator('[data-point="10"]'));await until(()=>invalid.rejected.length>0,'forbidden suicide');
  assert(invalid.rejected.at(-1).includes('自提'));assert.equal(p().ply,old);
  await both('capture');await reconnect();
  for(let i=0;i<2;i++)await move(c=>c.click('pass'));
  assert(p().review);
  await move(c=>c.tap(c.page.locator('[data-point="70"]')));
  assert.equal(p().dead.length,2);
  await move(c=>c.click('continue'));assert(!p().review);
  for(let i=0;i<2;i++)await move(c=>c.click('pass'));
  await both('review');
  await move(c=>c.click('score'));await move(c=>c.click('score'));assert.notEqual(p().score[0],p().score[1]);
  done.push('capture','suicide rejected','reload and resume','dead group','resume play','two confirmations');
 }else if(game==='chess'){
  await both('opening');
  for(const uci of ['f2f3','e7e5','g2g4','d8h4']){
    await move(async c=>{
      await c.tap(c.page.locator('[data-square="'+uci.slice(0,2)+'"]'));
      await c.tap(c.page.locator('.possible[data-square="'+uci.slice(2)+'"]'));
    });
    assert.equal(p().last,uci);
  }
  assert.equal(p().winner,2);assert.equal(p().message,'将死');
  done.push('white and black orientation','legal targets','checkmate');
 }else{
  await both('cups');
  while(!p().over&&steps<20){
   await move(c=>c.click('bid'));
   assert.equal(p().bid.face,1);
   if(!p().last)await both('challenge');
   await move(c=>c.click('call'));
   assert.equal(p().last.actual,Object.values(p().last.dice).flat().filter(d=>d===p().last.bid.face).length);
  }
  assert(Object.values(p().counts).includes(0));assert(p().winner);
  done.push('seat-specific cups','bids','reveal count','elimination');
 }
 assert(p().over);await same();await both('result');
 for(const c of clients())await c.page.getByTestId('game-result').waitFor();
 assert(await b.page.getByTestId('rematch').isHidden());
 const winner=p().winner;
 await act(()=>a.click('rematch'));assert.equal(a.state.match,2);assert(!p().over);
 if(game!=='liarsdice'){
   await move(async c=>{await c.click('forfeit');await c.click('forfeit-confirm');});
   assert(p().over);done.push('rematch and resignation');
 }
 for(const c of [b,a]){
   await c.click('leave');
   if(game==='liarsdice')await c.tap(c.page.locator('#sheet-body .wide'));
   await c.page.locator('#home').waitFor();await c.tap(c.page.locator('[data-nav=home]'));
 }
 const no=clients().reduce((n,c,i)=>n+c.rejected.length-rejects[i],0);
 assert.equal(no,game==='go'?1:0);
 result.modules[game]={winner,checks:done,firstGameActions:steps-Number(game!=='liarsdice'),captures:screenshots.length-recall,rejectedExpected:no};
 console.log(game,result.modules[game]);
}
try{
 const catalog=(await (await fetch(base+'/games.json')).json()).games;
 const entries=(await (await fetch(base+'/rankings.json')).json()).entries;
 const playable=Object.values(catalog).filter(item=>item.rank).map(item=>item.rank).sort((a,b)=>a-b);
 assert.deepEqual(entries.filter(row=>row.game).map(row=>row.rank),playable);
 assert(entries.length>=121&&playable.length>=15);
 a=await client(false);b=await client(true);
 for(const c of clients()){
  await shot(c,'hall',true);await c.tap(c.page.locator('[data-nav=ranking]'));
  await c.page.locator('#ranking li').nth(entries.length-1).waitFor({state:'attached'});
  assert.equal(await c.page.locator('#ranking li').count(),entries.length);
  await c.page.locator('#ready-only').check();
  assert.deepEqual((await c.page.locator('#ranking li .number').allTextContents()).map(n=>Number(n.slice(1))),playable);
  assert.equal(await c.page.locator('#ranking li button').count(),playable.length);
  await shot(c,'ranking-ready');await c.page.locator('#ready-only').uncheck();await c.tap(c.page.locator('[data-nav=home]'));
 }
 for(const game of selected.length?selected:ids){
  assert(ids.includes(game));await exercise(game);
 }
 assert.deepEqual(errors,[]);result.pass=true;
 if(!selected.length)await writeFile(out+'boards-test.json',JSON.stringify(result,null,2)+'\n');
} catch(e){
 for(const c of [a,b])if(c)await c.page.screenshot({path:out+'debug-'+c.label+'.png',animations:'disabled'}).catch(()=>{});
 console.log(errors,clients().map(x=>[x?.state?.game,x?.state?.stage,x?.state?.revision,x?.rejected?.slice(-2)]));throw e;
} finally{await browser.close();}
