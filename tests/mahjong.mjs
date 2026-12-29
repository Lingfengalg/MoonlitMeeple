// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/mahjong.mjs 8766  ·  two browser sessions, two table companions
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {base,wsOrigin,until,stamp} from './local.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const proof=fileURLToPath(new URL('../proof/',import.meta.url));
await mkdir(proof,{recursive:true});
const report={...stamp(),pass:false,checks:[],screenshots:[],views:[0,0],actions:[0,0],errors:[]};
const peers=[];
const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--no-first-run','--disable-sync','--mute-audio']});
report.browser=browser.version();
const check=(value,label)=>{assert(value,label);report.checks.push(label);console.log('PASS',label);};
const sync=(test,desc)=>until(()=>{assert(!report.errors.length,report.errors.join(' / '));return test();},desc,10500,13);
const ui=(p,k)=>p.tab.getByTestId(k);
const click=(p,k)=>ui(p,k).click();
const both=fn=>peers.every(fn);
async function seat(index){
  const viewport=index?{width:390,height:844}:{width:1440,height:900};
  const ctx=await browser.newContext({viewport,locale:'zh-CN',hasTouch:!!index,isMobile:!!index,
    deviceScaleFactor:1,acceptDownloads:false,serviceWorkers:'block'});
  await ctx.route('**/*',route=>{
    const req=route.request();
    if(new URL(req.url()).origin!==base||req.resourceType()==='media'){report.errors.push('external resource');return route.abort();}
    return route.continue();
  });
  await ctx.routeWebSocket(url=>url.origin!==wsOrigin,ws=>{report.errors.push('external websocket');return ws.close();});
  const tab=await ctx.newPage();
  const peer={tab,index,tag:index?'mobile':'desktop',state:null};peers.push(peer);
  tab.setDefaultTimeout(6000);
  tab.on('pageerror',e=>report.errors.push(e.message.slice(0,140)));
  tab.on('response',r=>{if(r.status()>=400)report.errors.push('HTTP '+r.status());});
  tab.on('websocket',ws=>{
    if(ws.url()!==wsOrigin+'/tables'){report.errors.push('wrong websocket');return;}
    ws.on('framesent',({payload})=>{if(JSON.parse(payload).type==='act')report.actions[index]++;});
    ws.on('framereceived',({payload})=>{
      const packet=JSON.parse(payload);
      if(packet.type==='error'){report.errors.push('server rejected UI request');return;}
      if(packet.type!=='state')return;
      const s=packet.state,p=s.position;
      if(p){
        try{
          assert.equal(s.game,'mahjong');
          assert.equal(s.me,index+1);
          assert.equal(p.hand.length,p.seats[index].count);
          assert(!['hands','wall','deck','_todo','_claims','rng','pending'].some(k=>k in p));
          assert.equal(p.scores.reduce((x,y)=>x+y),0);
          for(const seat of p.seats){
            assert(!('hand' in seat||'drawn' in seat));
            if(seat.id!==s.me)for(const m of seat.melds)if(m.kind==='an')assert.deepEqual(m,{kind:'an'});
          }
          if(s.me!==p.turn){assert.deepEqual(p.legal,[]);assert.equal(p.drawn,null);assert.equal(p.suggested,null);}
          else assert(p.legal.some(a=>JSON.stringify(a)===JSON.stringify(p.suggested)));
        }catch{report.errors.push('seat visibility or score mismatch');}
        report.views[index]++;
      }
      peer.state=s;
    });
  });
  await tab.goto(base+'/');await tab.locator('.signal.live').waitFor();
  return peer;
}
async function shot(peer,kind){
  await peer.tab.evaluate(()=>document.fonts.ready);
  const geom=await peer.tab.evaluate(()=>{
    const root=document.querySelector('#mount>.mahjong'),r=root.getBoundingClientRect();
    const hand=document.querySelector('.mj-hand').getBoundingClientRect();
    const card=document.querySelector('.mj-card');
    const crowd=Array.from(document.querySelectorAll('.mj-inhand,.mj-commands button,.mj-badge')).filter(e=>{
      const b=e.getBoundingClientRect();return b.left<r.left-1||b.right>r.right+1;
    });
    return {width:innerWidth,height:innerHeight,dx:root.scrollWidth-root.clientWidth,
      dy:root.scrollHeight-root.clientHeight,handBottom:Math.round(hand.bottom),
      crowd:crowd.length,cardOverflow:card?card.scrollHeight-card.clientHeight:0};
  });
  const file='mahjong-'+kind+'-'+peer.tag+'.png';
  report.screenshots.push({file,...geom});
  await peer.tab.screenshot({path:join(proof,file),animations:'disabled',caret:'hide',
    mask:[peer.tab.locator('#room-code')],maskColor:'#122720'});
  assert(geom.dx<=1&&geom.crowd===0,file+' overflow '+JSON.stringify(geom));
  assert(geom.handBottom<=geom.height+3,file+' clipped '+JSON.stringify(geom));
}
async function rendered(peer){
  const revision=String(peer.state.revision);
  await peer.tab.locator('#mount>.mahjong[data-revision="'+revision+'"]').waitFor();
}
async function run(){
  const a=await seat(0),b=await seat(1);
  await click(a,'open-mahjong');await ui(a,'name').fill('松烟');
  assert.equal(await ui(a,'size').inputValue(),'4');
  await click(a,'submit');await ui(a,'start').waitFor();
  await click(b,'join-room');await ui(b,'name').fill('小满');
  await ui(b,'code').fill((await ui(a,'room-code').textContent()).trim());
  await click(b,'submit');
  await sync(()=>both(p=>p.state.stage==='waiting'&&p.state.players.length===2),'waiting');
  check(await ui(b,'start').isDisabled(),'The guest cannot start the room');
  await click(a,'start');
  await sync(()=>both(p=>p.state.stage==='play'&&p.state.position?.round===1),'initial hands');
  for(const p of peers){await rendered(p);await shot(p,'open');}
  check(both(p=>p.state.players.filter(q=>q.bot).length===2),'Two independent human seats and two companions');
  check(await ui(b,'mahjong-tile').first().isDisabled(),'A guest cannot discard on another seat’s turn');
  for(const [width,height,kind] of [[320,568,'narrow'],[844,390,'landscape']]){
    await b.tab.setViewportSize({width,height});
    await shot(b,kind);
  }
  await b.tab.setViewportSize({width:390,height:844});
  check(true,'Narrow portrait and landscape show all hand tiles and controls');
  await click(b,'mahjong-pools');await ui(b,'mahjong-dialog').waitFor();await click(b,'mahjong-open-ledger');await click(b,'mahjong-close');
  check(!await ui(b,'mahjong-dialog').count(),'Mobile public piles and score sheet open and close');
  const sampled=new Set();
  let original=false,claim=false,steps=0;
  while(steps++<1400){
    await sync(()=>a.state.revision===b.state.revision&&
      (a.state.stage==='over'||a.state.position.turn<=2),'human or final');
    const p=a.state.position;
    if(p.over)break;
    const actor=peers[p.turn-1],pos=actor.state.position;
    const before=actor.state.revision;
    await rendered(actor);
    if(pos.phase==='summary'){
      if(!sampled.has('summary')){await shot(a,'round');sampled.add('summary');}
      await click(actor,'mahjong-next');
    }else if(!original&&pos.phase==='discard'&&pos.suggested.op==='discard'){
      const t=pos.suggested.tile;
      await actor.tab.locator('.mj-inhand[data-tile="'+t+'"]:enabled').first().click();
      assert(await ui(actor,'mahjong-discard').isEnabled());
      await click(actor,'mahjong-discard');original=true;
    }else if(!claim&&pos.phase==='claim'&&['peng','gang','chi'].includes(pos.suggested.op)){
      const op=pos.suggested.op,ls=pos.legal.filter(x=>x.op===op);
      const n=ls.findIndex(x=>JSON.stringify(x)===JSON.stringify(pos.suggested));
      await shot(actor,'claim');await ui(actor,'mahjong-'+op).nth(n).click();claim=true;
    }else{
      if(!sampled.has('river')&&pos.wallLeft<=54&&pos.phase==='discard'){
        for(const p of peers)await shot(p,'play');
        sampled.add('river');
      }
      await click(actor,'mahjong-suggest');
    }
    await sync(()=>both(x=>x.state.revision>before),'command accepted');
  }
  check(both(x=>x.state.stage==='over'&&x.state.position.settlements.length===4),'All four dealers finished naturally');
  check(report.actions.every(x=>x>0)&&original,'Both clients played and a human selected and discarded a tile');
  check(sampled.has('summary'),'The first hand paused for the host before dealer rotation');
  report.claimSelected=claim;
  assert.deepEqual(a.state.position.settlements,b.state.position.settlements);
  assert.deepEqual(a.state.position.winners,b.state.position.winners);
  report.ply=a.state.position.ply;report.scores=a.state.position.scores;
  report.outcomes=a.state.position.settlements.map(x=>x.kind);
  check(report.scores.reduce((x,y)=>x+y)===0,'Final ledger and winner set agree, cumulative scores sum to zero');
  for(const p of peers){await ui(p,'mahjong-result').waitFor();await shot(p,'result');}
  await click(a,'rematch');
  await sync(()=>both(p=>p.state.stage==='play'&&p.state.match===2&&p.state.position.round===1),'rematch');
  check(both(p=>!p.state.position.settlements.length&&p.state.position.scores.every(x=>x===0)),'Rematch clears all prior points and rivers');
  for(const p of [b,a]){
    await click(p,'leave');
    await p.tab.locator('#sheet-body .wide').click();await p.tab.locator('#home').waitFor();
  }
  await sync(()=>both(p=>p.state.stage==='hall'),'both left');
  check(report.views.every(x=>x>=report.ply)&&!report.errors.length,'Every observed frame is seat-filtered and both sessions leave cleanly');
  report.pass=true;
}
try{await run();}
catch(e){report.failure=e.message.slice(0,250);throw e;}
finally{
  await browser.close();
  await writeFile(join(proof,'mahjong-test.json'),JSON.stringify(report,null,2)+'\n');
}
