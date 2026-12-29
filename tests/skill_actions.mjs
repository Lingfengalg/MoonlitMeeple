// SPDX-License-Identifier: GPL-3.0-or-later
// Isolated local --seed 1234 --pace 0.15 run: node tests/skill_actions.mjs 8766
// Real browser clicks only. Do not publish private screenshots or room data.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir, mkdtemp} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join, basename} from 'node:path';
import {base, wsOrigin, checkView, until} from './local.mjs';

assert(process.argv.length===3 && base==='http://127.0.0.1:8766',
  'Use the isolated seed 1234 instance: node tests/skill_actions.mjs 8766');
const {chromium}=createRequire(import.meta.url)('playwright');
const root=fileURLToPath(new URL('../.local/',import.meta.url));
await mkdir(root,{recursive:true});
const output=await mkdtemp(join(root,'skill-actions-'));
const browser=await chromium.launch({headless:true,args:[
  '--mute-audio','--disable-background-networking','--disable-sync','--no-first-run'
]});
const issues=[];
let phase='startup', actions=0, departed=0, photos=0;
const healthy=()=>assert.deepEqual(issues,[]);
const wait=(fn,label)=>until(async()=>{healthy();return fn();},label,15000);
const attr=(k,v)=>'['+k+'='+JSON.stringify(String(v))+']';
const pass=label=>{healthy();console.log('PASS',label);};

async function client(phone) {
  const context=await browser.newContext({locale:'zh-CN',serviceWorkers:'block',
    viewport:phone?{width:390,height:844}:{width:1366,height:768},
    isMobile:phone,hasTouch:phone,deviceScaleFactor:1,reducedMotion:'reduce',acceptDownloads:false});
  await context.route('**/*',route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==base || req.method()!=='GET' || req.resourceType()==='media'
      || /\.(?:mp3|wav|ogg|flac|m4a|aac|opus)$/i.test(url.pathname)) {
      issues.push('non-local or media request');return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket(url=>url.href!==wsOrigin+'/ws',socket=>{
    issues.push('unexpected socket');return socket.close();
  });
  const page=await context.newPage();
  const p={context,page,state:null,resumes:0,ui:id=>page.getByTestId(id),
    press:loc=>phone?loc.tap():loc.click(),
    control:(id,key)=>page.locator(attr('data-testid',id)+(key==null?'':attr('data-id',key))+':visible:enabled').first()};
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>issues.push('browser '+e.name));
  page.on('response',r=>{if(r.status()>=400)issues.push('HTTP '+r.status());});
  page.on('websocket',socket=>{
    if(socket.url()!==wsOrigin+'/ws')issues.push('wrong endpoint');
    socket.on('framesent',({payload})=>{
      const msg=JSON.parse(payload);
      if(msg.type==='resume')p.resumes++;
      if(msg.type==='act'){
        actions++;
        if(msg.kind==='auto')issues.push('unexpected delegation');
      }
    });
    socket.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload);
      if(msg.type==='error')issues.push('action rejected');
      if(msg.type!=='state')return;
      const s=msg.state, q=s.request;
      try{checkView(s);}catch{issues.push('invalid view');}
      // Discard all room identifiers, tokens and hand faces.
      p.state={stage:s.stage,me:s.me,players:s.players?.length,
        id:q?.id,win:q?.windowId,cmd:q?.command,free:q?.free,
        preview:q?.preview?.kind,count:q?.preview?.cards?.length,
        hand:s.hand?.length,orders:s.players?.filter(x=>x.targetOrder).length};
    });
  });
  const response=await page.goto(base+'/freekill',{waitUntil:'domcontentloaded'});
  assert.equal(response?.status(),200);
  await page.locator('#app[data-link=online]').waitFor();
  await wait(()=>p.state?.stage==='lobby','FreeKill lobby');
  return p;
}

async function act(p,id,key) {
  phase='click '+id+(key==null?'':' '+key);
  const before=await wait(()=>p.state?.id,phase+' request');
  await p.page.locator(attr('data-request',before)).waitFor();
  await p.press(p.control(id,key));
  await wait(()=>p.state?.id!==before,phase+' response');
}

async function choose(p,key,name) {
  phase='choose '+key;
  await wait(()=>p.state?.cmd==='AskForGeneral'&&p.state.free,phase);
  await p.press(p.ui('pick-general'));
  await p.ui('catalog-search').fill(name);
  await p.press(p.page.locator('[data-testid=catalog-item]'+attr('data-key',key)));
  await act(p,'catalog-pick');
  await p.ui('catalog-dialog').waitFor({state:'hidden'});
  await act(p,'confirm');
}

async function leave(p){
  if(!p.state||p.state.stage==='lobby')return;
  const close=p.page.locator('dialog[open] [data-testid=close]').first();
  if(await close.isVisible())await p.press(close);
  if(await p.page.locator('dialog[open]').count())await p.page.keyboard.press('Escape');
  await p.press(p.ui('leave').first());
  await until(async()=>p.state?.stage==='lobby'||p.ui('leave-now').isVisible(),'exit dialog',5000);
  if(p.state.stage!=='lobby')await p.press(p.ui('leave-now'));
  await until(()=>p.state?.stage==='lobby','seat released',7000);
  departed++;
}

async function table(pack,heroes,phoneSeat,scenario) {
  const seats=[];
  try {
    phase='join '+pack;
    for(let n=1;n<=heroes.length;n++)seats.push(await client(n===phoneSeat));
    const [host,...others]=seats;
    await host.ui('nickname').fill('望舒');
    await host.ui('size').selectOption(String(seats.length));
    await host.ui('pack').selectOption(pack);
    await host.ui('selection').selectOption('free');
    await host.press(host.ui('create'));
    const room=(await host.ui('room-code').innerText()).trim();
    assert(/^\d{6}$/.test(room),'missing local room');
    for(const [idx,p] of others.entries()) {
      await p.press(p.ui('join-tab'));
      await p.ui('nickname').fill(['临江','流光'][idx]);
      await p.ui('room-input').fill(room);
      await p.press(p.ui('join'));
      await p.ui('room-code').waitFor();
    }
    await wait(()=>seats.every(p=>p.state?.players===seats.length),'all admitted');
    assert.equal(new Set(seats.map(p=>p.state.me)).size,seats.length);
    await host.press(host.ui('start'));
    const owner=await wait(()=>seats.find(p=>p.state?.cmd==='AskForGeneral'),'first pick');
    const rest=seats.filter(p=>p!==owner);
    await choose(owner,...heroes[0]);
    for(const [i,p] of rest.entries())await choose(p,...heroes[i+1]);
    await wait(()=>owner.state?.cmd==='PlayCard','opening play phase');
    await scenario(owner,rest);
  } finally {
    // Release non-acting seats first. Do not leave an active room unattended.
    const byTurn=[...seats].sort((a,b)=>Number(!!a.state?.id)-Number(!!b.state?.id));
    for(const p of byTurn) {
      try{await leave(p);}catch{issues.push('exit failed');}
    }
    for(const p of seats)await p.context.close();
  }
}

async function capture(p,label) {
  phase='capture '+label;
  const {page}=p;
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const imgs=[...document.querySelectorAll('.actor img,.action-preview img,.hand img')];
    await Promise.all(imgs.filter(i=>i.getBoundingClientRect().width).map(i=>i.decode().catch(()=>{})));
  });
  const view=await page.evaluate(()=>{
    const rect=e=>e.getBoundingClientRect();
    const rows=['.operation','.hand-scroll','.actions button:enabled','.seats .portrait',
      '[data-testid=target-order]','[data-direct-send=true]'];
    const off=rows.filter(sel=>[...document.querySelectorAll(sel)].some(e=>{
      const r=rect(e);return r.width&&r.height&&(r.x< -1||r.y< -1||r.right>innerWidth+1||r.bottom>innerHeight+1);
    }));
    const blocked=[...document.querySelectorAll('.actions button:enabled,[data-direct-send=true]:enabled')]
      .filter(e=>{const r=rect(e);return r.width&&r.height&&!e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
    // A grid can collapse a size-contained .paper into a two-pixel line while
    // the button still has a normal hit box. Check the painted face itself.
    const faces=[...document.querySelectorAll('[data-testid=preview-card]')].map(button=>{
      const paper=button.querySelector('.paper'), card=paper.querySelector('img.pack-card');
      const r=rect(paper), b=rect(button), name=paper.querySelector('.card-title');
      const onTop=button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      return {w:Math.round(r.width),h:Math.round(r.height),font:parseFloat(getComputedStyle(name).fontSize),
        fits:r.width>=b.width*.85&&r.height>=b.height*.85,hit:onTop,
        loaded:card?!!(card.complete&&card.naturalWidth&&rect(card).width>30):null};
    });
    return {width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth-innerWidth,
      off,blocked:blocked.length,faces};
  });
  assert.equal(await p.ui('room-code').count(),1);
  await page.screenshot({path:join(output,label+'.jpg'),type:'jpeg',quality:90,animations:'disabled',
    caret:'hide',mask:[p.ui('room-code'),p.ui('copy')],maskColor:'#15313a'});
  photos++;
  console.log('VIEW',label,JSON.stringify(view));
  assert.equal(view.width,page.viewportSize().width);
  assert(view.overflow<=1);
  assert.deepEqual(view.off,[]);
  assert.equal(view.blocked,0);
  assert.equal(view.faces.length,p.state.count||0);
  for(const face of view.faces){
    assert(face.fits&&face.hit&&face.w>=40&&face.h>=56,'unreadable preview');
    assert.notEqual(face.loaded,false,'broken card image');
  }
  healthy();
}

async function inspect(p,count) {
  phase='inspect preview';
  const before=[p.state.id,actions];
  const link=p.page.locator('[data-testid=preview-info]:visible').first();
  await p.press(link);
  const dialog=p.page.locator('dialog[open]');
  await dialog.waitFor();
  assert.equal(await dialog.locator('.preview-list .detail').count(),count);
  await p.press(dialog.getByTestId('close'));
  await dialog.waitFor({state:'hidden'});
  const one=p.ui('preview-card').first();
  await p.press(one);
  await dialog.waitFor();
  assert.equal(await dialog.locator('.detail').count(),1);
  await p.press(dialog.getByTestId('close'));
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual([p.state.id,actions],before);
}

async function runwei(p,[other]) {
  await act(p,'skill','mobile__runwei');
  await act(p,'choice','in:5');
  await act(p,'confirm');
  phase='runwei preview';
  await wait(()=>p.state?.cmd==='AskForUseActiveSkill','color prompt');
  await p.page.locator(attr('data-request',p.state.id)).waitFor();
  assert.equal(p.state.preview,'show');
  assert.equal(p.state.count,5);
  assert.equal(await p.ui('preview-card').count(),5);
  assert.equal(await other.ui('action-preview').count(),0);
  assert.equal(other.state.preview,undefined);
  assert.match(await p.ui('prompt').innerText(),/先选角色/);
  assert.equal(await p.page.locator('[data-direct-send=true]:disabled').count(),2);
  assert(await p.ui('confirm').isDisabled());
  await capture(p,'runwei-before');
  await inspect(p,5);
  await act(p,'target',other.state.me);
  await p.control('choice','in:1').waitFor();
  assert.match(await p.ui('prompt').innerText(),/点颜色即送出/);
  assert.equal(await p.page.locator('[data-direct-send=true]:enabled').count(),2);
  assert(await p.ui('confirm').isDisabled());
  await capture(p,'runwei-target');
  const before=actions, hand=other.state.hand;
  await act(p,'choice','in:1');
  await wait(()=>other.state.hand===hand+4 && p.state?.cmd==='PlayCard','four red cards delivered');
  await p.ui('action-preview').waitFor({state:'detached'});
  assert.equal(actions,before+1);
  pass('润微 shows five faces, waits for target and sends four red cards in one tap');
}

async function zhouxi(p,[other]) {
  const oldHand=p.state.hand;
  await act(p,'skill','ty__zhouxi');
  phase='zhouxi preview';
  await p.ui('action-preview').waitFor();
  assert.equal(p.state.preview,'discard');
  assert.equal(p.state.count,4);
  assert.equal(await p.ui('preview-card').count(),4);
  assert.equal(await p.ui('will-discard').count(),4);
  assert.equal(await p.page.locator('.hand [aria-label*="将弃置"]').count(),4);
  assert.equal(await other.ui('will-discard').count(),0);
  assert.equal(other.state.preview,undefined);
  assert.match(await p.ui('prompt').innerText(),/弃置 4 张/);
  assert.match(await p.ui('cancel').innerText(),/退出技能/);
  await capture(p,'zhouxi-cost');
  await inspect(p,4);
  await act(p,'cancel');
  await p.ui('action-preview').waitFor({state:'detached'});
  assert.equal(await p.ui('will-discard').count(),0);
  assert.equal(p.state.hand,oldHand);
  assert.equal(p.state.cmd,'PlayCard');
  await act(p,'skill','ty__zhouxi');
  await act(p,'confirm');
  await wait(()=>p.state?.cmd==='AskForChoices'&&p.state.hand===oldHand-4,'four marked cards spent');
  pass('骤袭 private costs disappear on cancel and match the four cards actually spent');
}

async function ordered(p,ids) {
  await p.page.locator(attr('data-request',p.state.id)).waitFor();
  assert.equal(await p.ui('target-order').count(),ids.length);
  for(const [index,id] of ids.entries()) {
    const face=p.control('target',id);
    const badge=face.getByTestId('target-order');
    await badge.waitFor();
    assert.equal(await badge.innerText(),String(index+1));
    assert((await face.getAttribute('aria-label')).includes('第 '+(index+1)+' 个目标'));
  }
}

async function lijian(p,others) {
  await act(p,'skill','lijian');
  await act(p,'hand-card',125);
  const [a,b]=others.map(q=>q.state.me);
  await act(p,'target',b);
  await act(p,'target',a);
  await ordered(p,[b,a]);
  for(const peer of others)assert.equal(peer.state.orders,0);
  const {me,id,win}=p.state, resumes=p.resumes, clicks=actions;
  phase='resume lijian';
  p.state=null;
  await p.page.reload({waitUntil:'domcontentloaded'});
  await wait(()=>p.state?.me===me&&p.state.id===id&&p.state.win===win&&p.resumes===resumes+1,'same targets after reconnect');
  assert.equal(actions,clicks);
  await ordered(p,[b,a]);
  await capture(p,'lijian-reconnected');
  await act(p,'target',b);
  await ordered(p,[a]);
  await act(p,'target',b);
  await ordered(p,[a,b]);
  await act(p,'confirm');
  await wait(()=>others[0].state?.cmd==='AskForResponseCard','first selected player answers the duel');
  await others[0].ui('cancel').waitFor();
  assert.match(await others[0].ui('cancel').innerText(),/放弃响应/);
  pass('离间 order survives reconnection and reselection, the new first target responds');
}

try {
  console.log('Evidence .local/'+basename(output));
  const liu=['liubei','刘备'];
  await table('mobile',[['m_shi__luyusheng','陆郁生'],liu],2,runwei);
  await table('tenyear',[['tymou__dengai','邓艾'],liu],2,zhouxi);
  await table('standard',[['diaochan','貂蝉'],liu,['zhangfei','张飞']],3,lijian);
  assert.equal(departed,7);
  pass(actions+' actions, '+photos+' private screenshots, '+departed+' seats released');
} catch(error){
  console.error('FAILED',phase,'departed',departed,'issues',issues,'reason',error.name);
  // Keep diagnostics free of text copied from a room or the browser.
  const line=String(error.stack||'').split('\n').find(x=>x.includes('skill_actions.mjs:'));
  console.error(line?.match(/skill_actions\.mjs:\d+:\d+/)?.[0]||'browser action');
  process.exitCode=1;
} finally {
  await browser.close();
}
