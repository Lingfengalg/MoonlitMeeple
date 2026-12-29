// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/fullrooms.mjs 8766 [campaign cribbage harbor wetland]
// Two independent contexts. Actions use the UI. Only public summary figures are persisted.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {base,wsOrigin,until,stamp} from './local.mjs';
const require=createRequire(import.meta.url), {chromium}=require('playwright');
const output=fileURLToPath(new URL('../proof/',import.meta.url));
const runners={campaign,harbor,wetland,cribbage};
const args=process.argv.slice(3);
const picked=args.length?[...new Set(args)]:Object.keys(runners);
assert(picked.every(k=>Object.hasOwn(runners,k)));
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run','--mute-audio']});
let game,stats,peers,departing=false;
const check=(ok,desc)=>{assert(ok,desc);stats.checks.push(desc);};
const at=(p,test)=>p.page.getByTestId(test);
const click=(p,test)=>at(p,test).click();
const cp=(p,id)=>p.page.locator('[data-cp="'+id+'"]');
const cpClick=(p,id)=>cp(p,id).click();
const current=p=>p.state.position;
const host=()=>peers[0], visitor=()=>peers[1];
const bothMatch=f=>peers.every(f);
async function sync(test,desc,ms=7500){
  await until(()=>{
    assert.equal(stats.errors.length,0,'Unexpected browser/server error in '+desc+' '+stats.errors.join(' / '));
    return test();
  },desc,ms,15);
}
async function seat(index){
  const mobile=index===1;
  const viewport=mobile?{width:390,height:844}:{width:1440,height:900};
  const context=await browser.newContext({viewport,locale:'zh-CN',hasTouch:mobile,isMobile:mobile,
    deviceScaleFactor:1,acceptDownloads:false,serviceWorkers:'block'});
  await context.route('**/*',route=>{
    const req=route.request();
    if(new URL(req.url()).origin!==base||req.resourceType()==='media'){
      stats.errors.push('non-local resource or media');return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket(url=>url.origin!==wsOrigin,ws=>{
    stats.errors.push('non-local websocket');return ws.close();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(6000);
  const p={context,page,index,viewport,tag:mobile?'mobile':'desktop',state:null,
    name:mobile?'听澜':'松江',expectReject:false,rejections:0};
  page.on('response',r=>{if(r.status()>=400)stats.errors.push('HTTP '+r.status());});
  page.on('pageerror',e=>stats.errors.push(p.tag+' '+e.name));
  page.on('console',m=>{if(m.type()==='error')stats.errors.push(p.tag+' console error');});
  page.on('websocket',ws=>{
    if(ws.url()!==wsOrigin+'/tables'){stats.errors.push('wrong websocket');return;}
    ws.on('framereceived',({payload})=>{
      let m;
      try{m=JSON.parse(payload);}catch{stats.errors.push('bad message');return;}
      if(m.type==='error'){
        if(p.expectReject){p.rejections++;p.expectReject=false;return;}
        stats.errors.push(p.tag+' server rejected UI action');return;
      }
      if(m.type!=='state')return;
      const s=m.state;
      if(s.stage!=='hall'){
        if(s.game!==game||s.me!==index+1||!s.players.some(q=>q.id===s.me)||(!departing&&s.players.some(q=>q.bot)))
          stats.errors.push('seat mismatch');
        if(game==='campaign'&&index&&s.position){
          if(['saveKey','gmNotes','fog'].some(k=>Object.hasOwn(s.position,k))||
            s.position.scene?.hint||s.position.pieces.some(x=>x.hidden)||'private' in s.position.crew[0])
            stats.errors.push('host information leak');
        }
      }
      stats.stateFrames[index]++;
      p.state=s;
    });
    ws.on('framesent',({payload})=>{
      if(JSON.parse(payload).type==='act')stats.actions[index]++;
    });
  });
  assert.equal((await page.goto(base+'/')).status(),200);
  await page.locator('.signal.live').waitFor();
  return p;
}
async function shot(p,label){
  const filename='full-'+game+'-'+label+'-'+p.tag+'.png';
  await p.page.locator('#toast').waitFor({state:'hidden'});
  await p.page.evaluate(()=>document.fonts.ready);
  await pause(180);
  const geom=await p.page.evaluate(()=>({
    width:innerWidth,height:innerHeight,docWidth:document.documentElement.scrollWidth,
    broken:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length,
    exposed:[...document.querySelectorAll('[data-cp="save-key"],[data-cp="restore-key"]')].some(n=>n.offsetWidth&&n.value)
  }));
  assert(!geom.exposed,'Refusing to capture recovery information');
  assert(!geom.broken&&geom.docWidth<=geom.width+1,'Unexpected page overflow or missing image');
  await p.page.screenshot({path:join(output,filename),animations:'disabled',caret:'hide',
    mask:[p.page.locator('#room-code:visible,.copy-code:visible')],maskColor:'#112528'});
  stats.screenshots.push({file:filename,width:geom.width,height:geom.height,docWidth:geom.docWidth});
}
async function shots(label){for(const p of peers)await shot(p,label);}
async function table(reopening=false){
  const a=host(),b=visitor();
  await click(a,'open-'+game);
  await at(a,'name').fill(a.name);
  if(await at(a,'size').isEnabled())await at(a,'size').selectOption(game==='campaign'?'3':'2');
  await click(a,'submit');
  await at(a,'start').waitFor();
  const code=(await at(a,'room-code').textContent()).trim();
  assert(/^J[A-Z2-9]{5}$/.test(code));
  await click(b,'join-room');
  await at(b,'code').fill(code);
  if(!reopening){
    b.expectReject=true;
    await at(b,'name').fill(a.name);await click(b,'submit');
    await sync(()=>b.rejections===1,'duplicate name rejection');
    check(a.state.players.length===1&&b.state.stage==='hall'&&(await b.page.locator('.form-error').textContent()).includes('昵称'),'Duplicate alias rejected without adding a seat');
  }
  await at(b,'name').fill(b.name);
  await click(b,'submit');
  await sync(()=>bothMatch(p=>p.state?.stage==='waiting'&&p.state.players.length===2),'two human seats');
  check(await at(b,'start').isDisabled()&&await at(a,'start').isEnabled(),'Only the host can start');
  await click(a,'start');
  await sync(()=>bothMatch(p=>p.state.stage==='play'&&p.state.code===code),'opening');
  for(const p of peers)await p.page.locator('#mount>.'+game+'>:first-child').first().waitFor();
  check(bothMatch(p=>p.state.players.every(q=>q.online&&!q.bot))&&a.state.revision===b.state.revision,'Two synchronized independent local browsers');
  if(!reopening)await shots('open');
  return code;
}
async function step(f,desc){
  const rev=host().state.revision;
  assert.equal(visitor().state.revision,rev);
  await f();
  await sync(()=>bothMatch(p=>p.state.revision>rev),desc);
  assert.equal(host().state.revision,visitor().state.revision);
  assert.equal(host().state.stage,visitor().state.stage);
}
async function leave(){departing=true;
  if(game==='campaign'){
    await click(host(),'leave');await host().page.locator('#sheet-body .wide').click();
  }else{
    for(const p of [visitor(),host()]){
      await click(p,'leave');
      await p.page.locator('#home').waitFor();
    }
  }
  await sync(()=>bothMatch(p=>p.state?.stage==='hall'),'return to home');
  check(bothMatch(p=>p.state.stage==='hall'),'Both clients returned to the lobby');departing=false;
}
const turn=()=>{
  const s=current(host());
  assert.equal(s.turn,current(visitor()).turn);
  return peers[s.turn-1];
};
function finished(){
  check(bothMatch(p=>p.state.stage==='over'&&current(p).over)&&current(host()).winner===current(visitor()).winner,'Natural resolution and identical winner');
  stats.winner=current(host()).winner;
  stats.moves=stats.actions[0]+stats.actions[1];
}
async function harbor(){
  for(let i=0;i<24;i++){
    const p=turn();
    assert.equal(current(p).round,Math.floor(i/2)+1);
    const other=peers[1-p.index];
    await at(other,'harbor-suggest').waitFor({state:'detached'});
    assert.equal(current(other).choices.length,0,'Inactive player received choices');
    await step(()=>click(p,'harbor-suggest'),'shipping move '+i);
    if(i===11)await shots('trade');
  }
  finished();
  check(stats.moves===24&&stats.actions.every(x=>x===12),'Each trader completed all twelve seasonal commands');
  for(const p of peers)await at(p,'harbor-result').waitFor();
  await shots('result');
}
async function wetland(){
  for(let i=0;i<16;i++){
    const p=turn(),other=peers[1-p.index];
    assert.equal(current(p).ply,i);
    assert(current(p).legal.length&&!current(other).legal.length,'Only the acting seat has legal cells');
    await p.page.locator('[data-wl-tile]:enabled').first().click();
    await p.page.locator('[data-wl-cell]:enabled').first().click();
    if(i===0&&await p.page.locator('[data-wl-lock]:enabled').count())await p.page.locator('[data-wl-lock]').click();
    if(i===9)await shot(p,'selection');
    await step(()=>p.page.locator('[data-wl-confirm]:enabled').click(),'habitat move '+i);
  }
  finished();check(stats.moves===16&&stats.actions.every(x=>x===8),'Each player planted in all eight rounds');
  for(const p of peers)await p.page.locator('[data-wl-result]').waitFor();
  await shots('result');
}
async function cribbage(){
  const seen=new Set();
  for(let i=0;i<520&&!current(host()).over;i++){
    const p=turn(),other=peers[1-p.index],me=current(p),them=current(other);
    assert(me.hand.every(c=>!them.hand.includes(c)),'Hands must be disjoint');
    assert(!('hands' in me)&&!('stock' in me)&&!('crib' in me),'Hidden cards must not be transmitted');
    assert.equal(me.hand.length,them.counts[p.index]);
    const action=op=>p.page.locator('[data-do="'+op+'"]:enabled').click();
    if(me.phase==='discard'){
      const options=p.page.locator('[data-card]:enabled');
      await options.nth(0).click();
      assert(await p.page.locator('[data-do=discard]').isDisabled(),'Single-card discard must be disabled');
      await options.nth(1).click();
      await step(()=>action('discard'),'send to crib');
    }else if(me.phase==='cut'){
      await step(()=>action('cut'),'turn starter');
    }else if(me.phase==='peg'){
      assert(me.legal.length>0);
      if(!seen.has('peg'))await shot(p,'pegging');
      await step(()=>p.page.locator('[data-card="'+me.legal[0]+'"]:enabled').click(),'peg one');
    }else if(me.phase==='show'){
      if(!seen.has('show'))await shots('count');
      await step(()=>action('next'),'confirm show');
    }else throw Error('Unexpected cribbage phase');
    seen.add(me.phase);
  }
  finished();check(seen.size===4,'Discard, cut, pegging, show, guard against one-card discard');
  const end=current(host());stats.scores=end.scores;stats.deals=end.handNo;
  check(Math.max(...end.scores)>=121&&end.scores.every((n,i)=>n===current(visitor()).scores[i]),'121-point game and scores agree');
  await shots('result');
}


async function campaign(code) {
  const a=host(),b=visitor(),gm=()=>current(a),player=()=>current(b);
  const cell=(p,x,y)=>p.page.locator('[data-cp=cell][data-x="'+x+'"][data-y="'+y+'"]');
  check(!await cp(b,'tab-save').count()&&!!gm().gmNotes===false&&!('gmNotes' in player()),'Player cannot see GM archive or notes');
  check(!!gm().scene.hint&&!player().scene.hint&&gm().pieces.length>player().pieces.length,'Hidden markers and scenario hints filtered');
  await cpClick(a,'tab-map');await cpClick(a,'tool-fog');
  await step(()=>cell(a,1,1).click(),'host applies fog');
  check(player().board[1][1]==='?'&&gm().board[1][1]!=='?','Fog suppresses actual terrain on the player socket');
  await cpClick(a,'tab-rules');
  await cp(a,'rules-brief').fill('在潮水淹没灯塔前找回火光，让渡船平安进港。');
  await step(()=>cpClick(a,'rules-save'),'GM edits the adventure objective');
  check(gm().rules.difficulty===7&&player().rules.difficulty===7&&player().rules.brief.endsWith('平安进港。'),'GM edits objective with default 2d6 difficulty 7');
  await cpClick(b,'tab-sheet');
  await cp(b,'role-job').fill('引航员');
  await cp(b,'role-gear').fill('船桨、风灯');
  await step(()=>cpClick(b,'sheet-save'),'player modifies character');
  check(gm().crew[1].role==='引航员'&&player().crew[1].gear.includes('船桨'),'Character sheet and inventory update on both clients');
  await cpClick(b,'tab-log');await cpClick(a,'tab-log');
  await cp(b,'message').fill('我去拉紧桥上的缆绳。');
  await step(()=>cpClick(b,'send'),'public chat');
  check(gm().history.at(-1).text===player().history.at(-1).text&&gm().history.at(-1).kind==='chat','Shared narration reaches both logs');
  await step(()=>cell(b,3,6).click(),'move guest to the bridge');
  check(gm().crew[1].x===3&&gm().crew[1].y===6,'Player moved via map to D7');
  await shot(b,'map');
  const roll=async(p,expression)=>{
    await cp(p,'privacy').selectOption('private');
    await cp(p,'dice').fill(expression);
    await step(()=>cpClick(p,'roll'),'private dice roll');
  };
  const before=player().history.length;
  await roll(a,'2d8+1');
  check(gm().history.at(-1).roll?.faces.length===2&&gm().history.at(-1).whisper&&player().history.length===before&&!player().history.some(row=>row.whisper),'Private GM roll excluded from player transport');
  await roll(b,'3d6-2');
  check(gm().history.at(-1).whisper&&player().history.at(-1).whisper&&player().history.at(-1).roll?.mod===-2&&gm().history.at(-1).roll?.total===player().history.at(-1).roll?.total,'Player private roll and modifier delivered to the GM');
  const first=player().history.at(-1).roll?.total;
  const challenge=async(p,k)=>{
    const initialTide=current(p).tide;
    while(current(p).stage===k&&!current(p).over){
      const hp=current(p).crew[p.index].hp,tide=current(p).tide;
      await step(()=>cpClick(p,'challenge'),'resolve scene '+(k+1));
      if(current(p).stage===k){
        assert.equal(current(p).crew[p.index].hp,hp-1);
        assert.equal(current(p).tide,tide+1);
      }
    }
    check(bothMatch(q=>current(q).stage===k+1),'Scene '+(k+1)+' completed by dice on default difficulty');
    stats.failedChecks+=current(p).tide-initialTide;
  };
  stats.failedChecks=0;
  await challenge(b,0);
  await cpClick(a,'tab-save');
  await cp(a,'gm-notes').fill('验收标记');
  await step(()=>cpClick(a,'gm-save'),'GM personal notes');
  check(gm().gmNotes.length>0&&!JSON.stringify(player()).includes(gm().gmNotes),'Private GM notes are absent from guest view');
  await step(()=>cpClick(a,'save'),'save to local disk');
  check(!!gm().saveKey&&!('saveKey' in player()),'Archive credential available only to the GM');
  await cpClick(a,'reveal-key');
  const key=await cp(a,'save-key').inputValue();
  assert(/^[a-f0-9]{32}$/.test(key),'Unexpected archive format');
  await cpClick(a,'reveal-key');
  await leave();
  const second=await table(true);
  assert(second!==code&&gm().stage===0&&gm().restores===0,'Expected a new campaign');
  await cpClick(a,'tab-save');
  await cp(a,'restore-key').fill(key);
  await cp(a,'load-confirm').check();
  await step(()=>cpClick(a,'load'),'restore into a separate room');
  check(gm().restores===1&&player().restores===1&&player().stage===1&&player().crew[1].role==='引航员'&&player().crew[1].x===3&&player().crew[1].y===6&&player().board[1][1]==='?'&&!player().history.some(e=>e.whisper),'Fresh room restores public scene, character and fog without old private events');
  await cpClick(a,'tab-save');
  await cp(a,'restore-key').fill(key);
  await cp(a,'restore-private-'+b.state.me).check();
  await cp(a,'load-confirm').check();
  await step(()=>cpClick(a,'load'),'explicitly grant one verified seat access');
  check(gm().restores===2&&player().restores===2&&player().history.some(e=>e.whisper&&e.roll?.total===first),'A host-approved returning seat can recover its private roll');
  check(!gm().saveKey&&!('saveKey' in player())&&!('gmNotes' in player()),'New save required after restore; guest still cannot access private archive data');
  for(const p of peers)await cpClick(p,'tab-rules');
  await shot(b,'restored');
  for(let k=1;k<3;k++){
    const p=k===1?a:b;
    const scene=current(p).scene;
    await step(()=>cpClick(p,'advance'),'approach scenario location');
    check(current(p).crew[p.index].x===scene.x&&current(p).crew[p.index].y===scene.y,'Moved to scene '+(k+1));
    await challenge(p,k);
  }
  check(bothMatch(p=>p.state.stage==='over'&&current(p).ending?.success)&&gm().ending.text===player().ending.text,'Natural three-episode success and matching ending text');
  stats.episodes=3;stats.roomCount=2;
  await shots('result');
}

async function rejectProbe(){
  // Isolate the transport probes from the UI and avoid racing a bot action.
  const clients=[1,2].map(id=>{
    const ws=new WebSocket(wsOrigin+'/tables',{headers:{Origin:base}});
    const client={ws,id,state:null,errors:[],send:m=>ws.send(JSON.stringify(m))};
    ws.addEventListener('message',e=>{
      const m=JSON.parse(e.data);
      if(m.type==='state')client.state=m.state;
      if(m.type==='error')client.errors.push(m.message);
    });
    return client;
  });
  const [a,b]=clients;
  const atStage=stage=>clients.every(c=>c.state?.stage===stage);
  const reject=async(c,m,expected,label)=>{
    const n=c.errors.length,rev=a.state.revision;
    c.send(m);
    await until(()=>c.errors.length===n+1,label);
    check(expected.test(c.errors.at(-1))&&clients.every(v=>v.state.revision===rev),label);
  };
  try{
    await until(()=>atStage('hall'),'protocol handshake');
    a.send({type:'create',name:'守席',game,size:2});
    await until(()=>a.state.stage==='waiting','test room');
    b.send({type:'join',name:'访客',code:a.state.code});
    await until(()=>atStage('waiting')&&clients.every(c=>c.state.players.length===2),'protocol guest');
    await reject(b,{type:'start',revision:b.state.revision},/房主/,'Server rejected non-owner start');
    a.send({type:'start',revision:a.state.revision});
    await until(()=>atStage('play'),'protocol opening');
    const rev=a.state.revision;
    const active=game==='campaign'?a:clients[a.state.position.turn-1];
    const inactive=active===a?b:a;
    const bogus={
      campaign:{op:'roll',dice:'0d1'},
      harbor:{op:'buy',ship:0,to:99,qty:1},
      wetland:{op:'plant',tile:'none',cell:-1,lock:false},
      cribbage:{op:'discard',cards:['XX','XX']}
    }[game];
    const command={type:'act',revision:rev,action:bogus};
    if(game==='campaign'){
      await reject(b,{...command,action:{op:'save'}},/仅主持人/,'Player cannot save a GM snapshot');
      await reject(b,{...command,action:{op:'move',id:1,x:0,y:1}},/操作自己的角色/,'Player cannot move GM');
    }else{
      await reject(inactive,command,/轮到你/,'Server rejected out-of-turn action');
    }
    await reject(active,command,/^(?!.*(?:更新|轮到你)).+$/,'Server rejected invalid command from active seat');
    await reject(active,{...command,revision:rev-1},/局面已更新/,'Stale revision rejected without advancing');
    for(const c of [b,a]){
      c.send({type:'leave'});await until(()=>c.state.stage==='hall','probe exit');
    }
  }finally{
    for(const c of clients)c.ws.close();
  }
}
try{
  for(game of picked){
    stats={...stamp(),game,browser:browser.version(),checks:[],errors:[],screenshots:[],actions:[0,0],stateFrames:[0,0]};
    peers=[];departing=false;
    try{
      console.log('Testing '+game);
      await rejectProbe();
      for(let i=0;i<2;i++)peers.push(await seat(i));
      const code=await table();
      await runners[game](code);
      await leave();
      assert.deepEqual(stats.errors,[]);
      stats.pass=true;
      await writeFile(join(output,'full-'+game+'-test.json'),JSON.stringify(stats,null,2)+'\n');
      console.log(game+' complete; checks '+stats.checks.length+', actions '+stats.actions.join('/')+', screenshots '+stats.screenshots.length);
    }catch(e){
      console.error('Stopped at '+game+' after '+stats.checks.length+' successful checks, UI actions '+stats.actions.join('/'));
      // Keep private input values, payloads and traceback snippets out of artifacts and output.
      console.error(String(e.message).split('\n')[0].replace(/[A-Za-z0-9_-]{24,}/g,'[redacted]'));
      process.exitCode=1;
    }finally{
      for(const p of peers)await p.context.close();
    }
  }
}finally{await browser.close();}

