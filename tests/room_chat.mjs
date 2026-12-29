// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/room_chat.mjs 8766
// Two real seats plus an independent table. No screenshots, chat transcript,
// join codes, user profiles, session tokens or native media are saved.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {base, wsOrigin, until, checkView} from './local.mjs';

assert(process.argv.length<=3,'Usage: node tests/room_chat.mjs [port]');
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({headless:true,args:[
  '--disable-background-networking','--mute-audio','--disable-sync','--no-first-run'
]});
const counts={contexts:0,checks:0,sent:0,deliveries:0,syncs:0,resumes:0,actions:0};
const issues=[];
let phase='init';
const fault=kind=>{if(issues.length<8)issues.push(kind);};
const healthy=()=>assert(!issues.length,'Unexpected browser or protocol event');
const wait=(fn,label)=>until(async()=>{healthy();return fn();},label,15000);
function passed(label){healthy();counts.checks++;console.log('PASS',label);}

async function seat(phone){
  const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1366,height:768},
    locale:'zh-CN',isMobile:phone,hasTouch:phone,serviceWorkers:'block',
    acceptDownloads:false,reducedMotion:'reduce'});
  counts.contexts++;
  const p={phone,expected:[],state:null,logging:0,syncs:0,sent:0,received:0,actions:0,resumes:0};
  await context.route('**/*',r=>{
    const req=r.request(),u=new URL(req.url());
    if(u.origin!==base||req.method()!=='GET'||req.resourceType()==='media'){
      fault('nonlocal or unexpected request');return r.abort();
    }
    // Keep this chat scenario independent of the operator's private mounts.
    if(u.pathname.startsWith('/_local/')){
      if(!/^\/_local\/(art\/(lobby|manifest)|(fonts|voice)\/manifest)$/.test(u.pathname)){
        fault('private object requested');return r.abort();
      }
      return r.fulfill({json:{v:1,images:{},sounds:{},fonts:{},verified:[],issues:{},partial:false}});
    }
    return r.continue();
  });
  await context.routeWebSocket(u=>u.origin!==wsOrigin||!['/ws','/tables'].includes(u.pathname),ws=>{
    fault('nonlocal socket');return ws.close();
  });
  const page=p.page=await context.newPage();
  page.setDefaultTimeout(12000);
  p.ui=id=>page.getByTestId(id);
  p.press=loc=>phone?loc.tap():loc.click();
  p.tap=id=>p.press(p.ui(id));
  page.on('pageerror',()=>fault('page error'));
  page.on('response',r=>{if(r.status()>=400)fault('HTTP '+r.status());});
  page.on('websocket',socket=>{
    if(socket.url()!==wsOrigin+p.endpoint)fault('wrong socket endpoint');
    socket.on('framesent',({payload})=>{
      try{
        const m=JSON.parse(payload);
        if(m.type==='act'){p.actions++;counts.actions++;}
        if(m.type==='resume'){p.resumes++;counts.resumes++;}
        if(m.type==='chat_sync'){
          if(Object.keys(m).length!==1)fault('unexpected subscription field');
          p.syncs++;counts.syncs++;
        }
        if(m.type==='chat'){
          if(typeof m.text!=='string'||Object.keys(m).sort().join(',')!=='text,type')fault('invalid chat intent');
          p.sent++;counts.sent++;
        }
      }catch{fault('invalid outbound frame');}
    });
    socket.on('framereceived',({payload})=>{
      try{
        const m=JSON.parse(payload);
        if(m.type==='state'){
          const s=m.state;
          if(p.endpoint==='/ws')checkView(s);
          if('chat' in s||'chat_log' in s||'messages' in s)fault('chat inside game state');
          // Retain only non-secret values needed by this test, never hands or session packets.
          p.state={stage:s.stage,code:s.code,me:s.me,players:s.players?.length,revision:s.revision,
            moves:s.position?.moves,turn:s.position?.turn,id:s.request?.id,window:s.request?.windowId,
            command:s.request?.command};
        }
        if(m.type==='chat_log'||m.type==='chat'){
          if(!p.state?.code||m.code!==p.state.code)fault('wrong room');
          const rows=m.type==='chat_log'?m.messages:[m.message];
          if(!Array.isArray(rows)||rows.some(row=>!Number.isSafeInteger(row.id)||!p.expected.includes(row.text)))
            fault('unexpected message or pre-admission history');
          if(m.type==='chat_log'){
            p.logging++;
            p.lastLog=rows.map(row=>row.text);
          }else{
            p.received++;counts.deliveries++;
          }
        }
        if(m.type==='error'||m.type==='chat_error')fault(m.type);
      }catch{fault('invalid inbound frame');}
    });
  });
  return p;
}

async function enter(p,fk){
  p.endpoint=fk?'/ws':'/tables';p.state=null;p.expected=[];p.lastLog=null;
  const response=await p.page.goto(base+(fk?'/freekill':'/?lite=1'));
  assert(response?.status()===200);
  await p.page.locator(fk?'#app[data-link="online"]':'.signal.live').waitFor();
  await wait(()=>p.state?.stage===(fk?'lobby':'hall'),'lobby');
}
async function open(p){
  if(!await p.ui('chat-panel').isVisible())await p.tap('chat-open');
  await p.ui('chat-panel').waitFor();
  await p.ui('chat-log').waitFor({state:'attached'});
  await wait(()=>p.lastLog!==null&&p.syncs>0&&p.ui('chat-input').isEnabled(),'chat subscription');
  if(p.phone){
    const fits=await p.ui('chat-panel').evaluate(el=>{
      const b=el.getBoundingClientRect();
      return innerWidth===390&&b.left>=-1&&b.right<=innerWidth+1&&el.scrollWidth<=el.clientWidth+1;
    });
    assert(fits,'Mobile panel overflow');
  }
}
async function close(p){
  if(await p.ui('chat-panel').isVisible())await p.tap('chat-close');
  await p.ui('chat-panel').waitFor({state:'hidden'});
}
async function visibleLog(p,expected){
  await wait(async()=>{
    const lines=p.ui('chat-log').locator('.room-chat-text');
    const values=await lines.allTextContents();
    return values.length===expected.length&&values.every((s,i)=>s===expected[i]);
  },'expected chat lines');
  assert.equal(await p.ui('chat-log').locator('.room-chat-text b').count(),0);
}
async function send(p,text,receivers){
  const before=receivers.map(q=>q.received),sent=p.sent;
  for(const q of receivers)q.expected.push(text);
  await p.ui('chat-input').fill(text);
  await p.tap('chat-send');
  await wait(()=>p.sent===sent+1&&receivers.every((q,i)=>q.received===before[i]+1),'one delivery per seat');
  await visibleLog(p,p.expected);
}
async function unread(p,n){
  await wait(async()=>Number((await p.ui('chat-open').getAttribute('data-unread'))||0)===n,'unread count');
}
async function left(p,fk){
  await wait(()=>p.state?.stage===(fk?'lobby':'hall'),'return to lobby');
  await p.ui('chat-panel').waitFor({state:'hidden'});
  await p.ui('chat-open').waitFor({state:'hidden'});
  await wait(async()=>await p.page.locator('.room-chat-text').count()===0,'clear old DOM');
  p.expected=[];p.lastLog=null;
}
async function leaveFK(p){
  await close(p);
  await p.press(p.ui('leave').first());
  await wait(async()=>p.state?.stage==='lobby'||p.ui('leave-now').isVisible(),'leave confirmation');
  if(p.state.stage!=='lobby')await p.tap('leave-now');
  await left(p,true);
}

async function freekill(a,b){
  phase='FreeKill room admission';
  await enter(a,true);await enter(b,true);
  await a.ui('nickname').fill('临川');
  await a.ui('size').selectOption('2');
  if(await a.ui('pack').isEnabled())await a.ui('pack').selectOption('standard');
  await a.tap('create');await a.ui('room-code').waitFor();
  const code=(await a.ui('room-code').innerText()).trim();
  assert(/^\d{6}$/.test(code)&&a.state.code===code,'Invalid FreeKill room');
  await open(a);await visibleLog(a,[]);
  await send(a,'入座前的练习消息',[a]);await close(a);
  await b.tap('join-tab');await b.ui('nickname').fill('云渡');
  await b.ui('room-input').fill(code);await b.tap('join');
  await b.ui('room-code').waitFor();
  await wait(()=>a.state.players===2&&b.state.code===code&&a.state.me!==b.state.me,'two distinct seats');
  await open(b);await visibleLog(b,[]);assert.equal(b.lastLog.length,0);await close(b);
  passed('A new seat cannot read earlier messages');

  phase='FreeKill active request';
  await a.tap('start');
  const players=[a,b];
  const asked=await wait(()=>players.every(p=>p.state?.stage==='game')&&
    players.find(p=>p.state.command==='AskForGeneral'&&Number.isSafeInteger(p.state.id)),'live general selection');
  const rid=asked.state.id,win=asked.state.window;
  const prompt=asked.page.locator('[data-request="'+rid+'"]');
  await prompt.waitFor();
  const before=players.map(p=>[p.state.id,p.state.window,p.actions]);
  await open(a);await send(a,'<b>请选将</b> 🀄',players);
  await unread(b,1);await open(b);await unread(b,0);await visibleLog(b,b.expected);
  await send(b,'收到，正在看技能',players);await visibleLog(a,a.expected);
  await close(b);await close(a);await prompt.waitFor();
  assert.deepEqual(players.map(p=>[p.state.id,p.state.window,p.actions]),before);
  assert(asked.state.id===rid&&asked.state.window===win);
  passed('Bidirectional chat, escaped text and unread badge preserve the active FreeKill request');

  phase='FreeKill seat recovery';
  const {me}=b.state, sync=b.logging, old=b.resumes;
  b.state=null;b.lastLog=null;
  await b.page.reload({waitUntil:'domcontentloaded'});
  await wait(()=>b.state?.stage==='game'&&b.state.code===code&&b.state.me===me&&b.resumes===old+1,'resumed guest');
  await open(b);await wait(()=>b.logging>sync,'fresh history');
  assert(b.lastLog.length===2&&b.lastLog.every((s,i)=>s===b.expected[i]),'Guest history scope');
  await visibleLog(b,b.expected);
  assert(asked.state.id===rid&&asked.state.window===win,'Reconnect altered a pending request');
  passed('Reloaded touch seat receives exactly its post-admission history');
  phase='FreeKill departure';
  await leaveFK(b);await leaveFK(a);
  passed('Both departures clear the panel, trigger and transcript');
}

async function makeNim(p,name){
  await p.tap('open-nim');await p.ui('name').fill(name);
  await p.tap('submit');await p.ui('start').waitFor();
  await wait(()=>p.state?.stage==='waiting'&&/^J[A-Z0-9]{5}$/.test(p.state.code),'Nim waiting room');
  await open(p);await visibleLog(p,[]);await close(p);
}
async function tables(a,b,c){
  phase='Nim admission';
  await enter(a,false);await enter(b,false);await enter(c,false);
  await makeNim(a,'南岸');await makeNim(c,'舟中');
  assert(a.state.code!==c.state.code,'Rooms must differ');
  await b.tap('join-room');await b.ui('name').fill('北岸');
  await b.ui('code').fill(a.state.code);await b.tap('submit');await b.ui('start').waitFor();
  await wait(()=>a.state.players===2&&b.state.code===a.state.code&&a.state.me!==b.state.me,'Nim seats');
  await open(b);await visibleLog(b,[]);await close(b);
  await a.tap('start');
  const pair=[a,b];
  await wait(()=>pair.every(p=>p.state?.stage==='play')&&a.state.revision===b.state.revision,'Nim opening');
  const revision=a.state.revision, moves=a.state.moves;
  phase='Nim isolation';
  await open(c);await send(c,'另一房的独立消息',[c]);
  await open(a);await send(a,'先取一枚',pair);await unread(b,1);
  await open(b);await visibleLog(b,b.expected);await send(b,'轮到你了',pair);
  await visibleLog(a,a.expected);await visibleLog(c,c.expected);
  assert(pair.every(p=>p.state.revision===revision&&p.state.moves===moves));
  await close(a);await close(b);
  passed('A third subscribed room stays isolated and chat leaves Nim revision unchanged');
  phase='Nim legal move';
  const actor=pair.find(p=>p.state.me===a.state.turn);
  assert(actor);
  await actor.tap('nim-pile-0');await actor.tap('nim-all');await actor.tap('nim-take');
  await wait(()=>pair.every(p=>p.state.moves===moves+1&&p.state.revision>revision),'Nim action accepted');
  await visibleLog(c,c.expected);await close(c);
  passed('The next real Nim action succeeds without a stale revision');
  phase='Nim departure';
  for(const p of [b,a,c]){
    const playing=p.state.stage==='play';
    await p.tap('leave');
    if(playing)await p.press(p.page.getByRole('button',{name:'确认离开',exact:true}));
    await left(p,false);
  }
  passed('All three table seats exit without retaining chat');
}

try{
  const a=await seat(false), b=await seat(true);
  await freekill(a,b);
  const c=await seat(false);
  await tables(a,b,c);healthy();
  console.log(JSON.stringify({pass:true,...counts}));
}catch(error){
  // Avoid leaking live DOM, invite codes or message bodies in Playwright call logs.
  console.error('FAIL',phase,error.name,issues.join(','),JSON.stringify(counts));
  process.exitCode=1;
}finally{
  await browser.close();
}
