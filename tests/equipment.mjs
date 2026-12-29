// SPDX-License-Identifier: GPL-3.0-or-later
// On an isolated loopback instance with --seed 1234 --pace 0.15 and free
// general selection enabled: node tests/equipment.mjs 8766
// Only ordinary UI actions. Screenshots stay inside a unique private folder.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir, mkdtemp} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join, basename} from 'node:path';
import {base, wsOrigin, checkView, until} from './local.mjs';

assert(process.argv.length <= 3, 'Usage: node tests/equipment.mjs [port]');
const {chromium} = createRequire(import.meta.url)('playwright');
const privateDir = fileURLToPath(new URL('../.local/', import.meta.url));
await mkdir(privateDir,{recursive:true});
const output = await mkdtemp(join(privateDir,'equipment-'));
const browser = await chromium.launch({headless:true,args:[
  '--mute-audio','--disable-background-networking','--disable-sync','--no-first-run'
]});
const errors = [], shots = [];
let actions = 0, phase = 'open lobby';
const healthy = () => assert.deepEqual(errors,[]);
const wait = (test,label) => until(async()=>{ healthy(); return test(); },label,15000);
const print = label => { healthy(); console.log('PASS',label); };
const attr = (key,value) => '['+key+'='+JSON.stringify(String(value))+']';
const own = p => p.state.players.find(x=>x.id===p.state.me);
const other = p => p.state.players.find(x=>x.id!==p.state.me);

async function client(phone) {
  const context = await browser.newContext({
    viewport:phone ? {width:390,height:844} : {width:1366,height:768},
    locale:'zh-CN', isMobile:phone, hasTouch:phone, deviceScaleFactor:1,
    serviceWorkers:'block', acceptDownloads:false, reducedMotion:'reduce'
  });
  await context.route('**/*',route=>{
    const req=route.request(), url=new URL(req.url());
    if (url.origin!==base || req.method()!=='GET' || req.resourceType()==='media') {
      errors.push('nonlocal or media request');
      return route.abort();
    }
    return route.continue();
  });
  await context.routeWebSocket(u=>u.origin!==wsOrigin || !['/ws','/tables'].includes(u.pathname),ws=>{
    errors.push('unexpected socket'); return ws.close();
  });
  const page=await context.newPage();
  const p={page,phone,state:null,ui:id=>page.getByTestId(id),
    press:loc=>phone?loc.tap():loc.click(),
    control:(id,key)=>page.locator(attr('data-testid',id)+(key===undefined?'':attr('data-id',key))+':visible:enabled').first()};
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push('browser '+e.name));
  page.on('response',r=>{if(r.status()>=400)errors.push('HTTP '+r.status());});
  page.on('websocket',ws=>{
    if (ws.url()!==wsOrigin+'/ws') return;
    ws.on('framesent',({payload})=>{
      const msg=JSON.parse(payload);
      if(msg.type==='act') {
        actions++;
        if(msg.kind==='auto')errors.push('unexpected delegation');
      }
    });
    ws.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload);
      if(msg.type==='error') errors.push('server rejected UI action');
      if(msg.type!=='state')return;
      const s=msg.state;
      try { checkView(s); } catch { errors.push('invalid public state'); }
      // No tokens, join codes or hidden cards are retained for the test.
      p.state={stage:s.stage,me:s.me,request:s.request&&{id:s.request.id,command:s.request.command,
        ok:s.request.ok,free:s.request.free},players:s.players?.map(({id,equip,judge})=>({id,equip,judge}))};
    });
  });
  const response=await page.goto(base+'/freekill',{waitUntil:'domcontentloaded'});
  assert.equal(response?.status(),200);
  await page.locator('#app[data-link="online"]').waitFor();
  await wait(()=>p.state?.stage==='lobby','FreeKill lobby');
  return p;
}

async function act(p,id,key) {
  phase='UI '+id+(key===undefined?'':' '+key);
  const before=await wait(()=>p.state?.request?.id,phase+' prompt');
  await p.page.locator(attr('data-request',before)).first().waitFor();
  await p.press(p.control(id,key));
  await wait(()=>p.state?.request?.id!==before,phase+' acknowledgement');
}
async function opening(p,key,name) {
  await wait(()=>p.state?.request?.command==='AskForGeneral','choose '+name);
  assert(p.state.request.free,'This scenario needs free general selection');
  await p.press(p.ui('pick-general'));
  await p.ui('catalog-search').fill(name);
  await p.press(p.page.locator('[data-testid="catalog-item"]'+attr('data-key',key)));
  await act(p,'catalog-pick');
  await p.ui('catalog-dialog').waitFor({state:'hidden'});
  await act(p,'confirm');
}
async function step(p,...list) {
  for(const a of list) {
    if(Array.isArray(a))await act(p,...a);
    else if(typeof a==='number')await act(p,'hand-card',a);
    else await act(p,a);
  }
}
async function detail(p,locator,expected,label) {
  phase=label;
  const before=actions;
  await p.press(locator);
  const panel=p.page.locator('dialog[open] .sheet-body');
  await panel.waitFor();
  const text=await panel.innerText();
  for(const part of expected)assert(text.includes(part),label+' missing '+part);
  if(label==='judge-detail'||label==='weapon-detail')await capture(p,label,true);
  await p.press(p.page.locator('dialog[open] [data-testid="close"]').first());
  await panel.waitFor({state:'hidden'});
  assert.equal(actions,before,'Inspecting cards must not play them');
}
async function capture(p,label,dialog=false) {
  phase=label;
  const page=p.page;
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const images=[...document.querySelectorAll('.peer-gear img,.gear-row img,dialog[open] .gear-item img')];
    await Promise.all(images.filter(i=>i.getBoundingClientRect().width).map(i=>i.decode().catch(()=>{})));
  });
  const data=await page.evaluate(dialog=>{
    const q=s=>document.querySelector(s);
    const rect=s=>q(s)?.getBoundingClientRect();
    const visible=e=>{const r=e.getBoundingClientRect();return r.width&&r.height;};
    const boxes=['.gear-row','.hand-scroll','.hand-top .fan-button','.actor.outfitted .peer-gear',
      '.actions button:enabled','.seats .actor.outfitted .actor-name','.seats .actor.outfitted .portrait'];
    const off=boxes.filter(s=>[...document.querySelectorAll(s)].some(e=>{
      const r=e.getBoundingClientRect();
      return visible(e)&&(r.x< -1 || r.y< -1 || r.right>innerWidth+1 || r.bottom>innerHeight+1);
    }));
    const bad=[];
    const notOver=(a,b)=>{if(a&&b&&a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)bad.push('collision');};
    notOver(rect('.gear-row'),rect('.hand-scroll'));
    notOver(rect('.gear-row'),rect('.fan-button'));
    notOver(rect('.peer-gear'),rect('.seats .actor-name'));
    notOver(rect('.peer-gear'),rect('.seats .portrait'));
    notOver(rect('.peer-gear'),rect('.operation'));
    for(const title of document.querySelectorAll('.gear-title')) {
      if(visible(title) && title.scrollWidth>title.clientWidth+1)bad.push('clipped title '+title.clientWidth+'/'+title.scrollWidth);
    }
    const gear=[...document.querySelectorAll('.peer-gear,.gear-row .worn')].filter(visible);
    if(!dialog) for(const el of gear) {
      const r=el.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if(!hit?.closest('.peer-gear,.gear-row'))bad.push('unreachable gear');
    }
    const icons=[...document.querySelectorAll('.gear-row img,.peer-gear img,dialog[open] .gear-item img')].filter(visible);
    return {width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth-innerWidth,
      off,bad,gear:gear.length,icons:icons.filter(i=>i.complete&&i.naturalWidth).length,
      broken:icons.filter(i=>i.complete&&!i.naturalWidth).length};
  },dialog);
  const filename=label+'.jpg';
  await page.screenshot({path:join(output,filename),type:'jpeg',quality:90,animations:'disabled',caret:'hide',
    mask:[p.ui('room-code')],maskColor:'#15313a'});
  shots.push(filename);
  console.log('VIEW',label,JSON.stringify(data));
  assert.equal(data.width,page.viewportSize().width);
  assert(data.overflow<=1);
  assert.deepEqual(data.off,[]);
  assert.deepEqual(data.bad,[]);
  assert.equal(data.broken,0);
  assert(data.gear>0);
  healthy();
}
async function play(){
  const a=await client(true), b=await client(false);
  await a.ui('nickname').fill('望舒');
  await a.ui('size').selectOption('2');
  await a.ui('pack').selectOption('standard');
  await a.ui('selection').selectOption('free');
  await a.press(a.ui('create'));
  const code=(await a.ui('room-code').innerText()).trim();
  assert.equal(code.length,6);
  await b.press(b.ui('join-tab'));
  await b.ui('nickname').fill('临江');
  await b.ui('room-input').fill(code);
  await b.press(b.ui('join'));
  await b.ui('room-code').waitFor();
  await a.page.getByText('临江',{exact:true}).first().waitFor();
  await a.press(a.ui('start'));
  const qiao=await wait(()=>[a,b].find(p=>p.state?.request?.command==='AskForGeneral'),'first general');
  const quan=qiao===a?b:a;
  await opening(qiao,'daqiao','大乔');
  await opening(quan,'sunquan','孙权');
  await wait(()=>qiao.state.request?.command==='PlayCard','first turn');
  print('two independent clients chose 大乔 and 孙权');
  await step(qiao,94,'confirm');
  await wait(()=>own(qiao).equip?.[0]?.key==='double_swords'&&other(quan).equip?.[0]?.key==='double_swords','weapon installed');
  const weapon=own(qiao).equip[0];
  assert.equal(weapon.subtype,'weapon');assert.equal(weapon.weaponRange,2);
  const selfWeapon=qiao.page.locator('.gear-row .equipped');
  const peerWeapon=quan.page.locator('.peer-gear');
  await selfWeapon.waitFor();await peerWeapon.waitFor();
  assert.equal(await selfWeapon.locator('.gear-stat').innerText(),'射2');
  assert.equal(await peerWeapon.locator('.gear-title').first().innerText(),'雌雄双股剑');
  await detail(qiao,selfWeapon.locator('.mini'),['雌雄双股剑','武器射程 2'],'weapon-detail');
  await detail(quan,peerWeapon,['装备区','雌雄双股剑','武器射程 2'],'peer-weapon');
  print('weapon, printed range and non-mutating inspection from both seats');

  await step(qiao,['skill','guose'],44,['target',quan.state.me],'confirm');
  await wait(()=>own(quan).judge?.length&&other(qiao).judge?.length,'Guose delayed trick');
  const delayed=own(quan).judge[0];
  assert.equal(delayed.key,'indulgence');assert.equal(delayed.subtype,'delayed_trick');
  assert.equal(delayed.printedName,'闪');assert.equal(delayed.id,44);
  const ownJudge=quan.page.locator('.gear-row .judge');
  await ownJudge.waitFor();
  await detail(quan,ownJudge,['乐不思蜀','延时锦囊','原牌 闪'],'judge-detail');
  await detail(qiao,qiao.page.locator('.peer-gear'),['判定区','乐不思蜀','原牌 闪'],'peer-judge');
  await capture(b,'desktop-weapon-judge');
  for (const [width,height] of [[390,844],[320,640],[320,568],[844,390]]) {
    await a.page.setViewportSize({width,height});
    await capture(a,'mobile-'+width+(height===568?'-short':''));
  }
  await a.page.setViewportSize({width:390,height:844});
  print('Guose converted ♦J 闪 into 乐不思蜀 without changing the physical card ID');
  await step(qiao,'end',125,'confirm');
  await wait(()=>quan.state.request?.command==='AskForUseActiveSkill'&&
    !own(quan).judge?.length&&!other(qiao).judge?.length,'judge resolved');
  await ownJudge.waitFor({state:'detached'});
  await qiao.page.locator('.seats .peer-gear').waitFor({state:'detached'});
  await step(quan,116,12,'confirm');
  await step(qiao,'end',14,147,'confirm');
  await step(quan,100,'confirm');
  await wait(()=>own(quan).equip?.[0]?.subtype==='armor'&&other(qiao).equip?.[0]?.subtype==='armor','armor installed');
  await detail(qiao,qiao.page.locator('.peer-gear'),['防具','八卦阵'],'peer-armor');
  await step(quan,['skill','zhiheng']);
  const armor=quan.control('equip',100);
  await armor.waitFor();
  assert.equal(await quan.page.locator('.hand [data-card="100"]').count(),0);
  assert(own(quan).equip[0].enabled&&!other(qiao).equip[0].enabled);
  await step(quan,['equip',100]);
  assert(own(quan).equip[0].selected&&!other(qiao).equip[0].selected);
  assert(quan.state.request.ok);
  await capture(quan,'armor-selected');
  await step(quan,['equip',100]);
  assert(!own(quan).equip[0].selected);
  await step(quan,['equip',100],'confirm');
  await wait(()=>!own(quan).equip?.length&&!other(qiao).equip?.length,'armor removed via Zhiheng');
  await quan.page.locator('.gear-row .equipped').waitFor({state:'detached'});
  await qiao.page.locator('.peer-gear').waitFor({state:'detached'});
  assert.equal(own(qiao).equip[0].key,'double_swords');
  print('judgement cleared, armor equipped, selected, deselected and removed via 制衡 on both clients');
}
try{
  console.log('Evidence .local/'+basename(output));
  await play();
  print(actions+' UI actions, '+shots.length+' screenshots, no media requests');
} catch(error) {
  console.error('FAILED at',phase,errors);
  throw error;
} finally {
  await browser.close();
}
