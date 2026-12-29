// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/bandwidth.mjs 8766 [--observe] [--opening] [--hall-kib=400] [...]
// Fresh pages in the same two isolated contexts reproduce a normal warm visit.
// No routing, HAR, traces, body storage or forced reloads. No server is started.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {base,wsOrigin,stamp} from './local.mjs';

const limits={hall:400,fk:144,go:48,opening:64,warm:16,'go-ws':48,'opening-ws':128};
let observe=false,opening=false;
for(const arg of process.argv.slice(3)){
  if(arg==='--observe'){observe=true;continue;}
  if(arg==='--opening'||arg==='--freekill-opening'){opening=true;continue;}
  const m=arg.match(/^--([a-z-]+)-kib=(\d{1,7}(?:\.\d{1,2})?)$/);
  if(!m||!Object.hasOwn(limits,m[1]))throw Error('Use --observe, --opening or --<budget>-kib=N. Budgets: '+Object.keys(limits).join(', '));
  limits[m[1]]=Number(m[2]);
}
const {chromium}=createRequire(import.meta.url)('playwright');
const output=fileURLToPath(new URL('../proof/',import.meta.url));
const result={...stamp(),observe,opening,limitsKiB:limits,pass:false,withinBudget:false,nonLocal:0,
  method:{
    cold:'Fresh isolated Chromium contexts. Main navigation included in hall and fk.',
    warm:'Same HTTP cache in each context, new page, normal navigation. No interception.',
    go:'Increment after hall. Two people, nine lines, seven plays, two passes and two confirmations.',
    opening:'Optional increment after fk lobby. Two people, automatic choices until both hands appear.',
    transferBytes:'Sum of Resource Timing transferSize including navigation. Chrome estimates the header cost.',
    cdpBytes:'CDP loadingFinished encodedDataLength, separate from Resource Timing. Not added to it.',
    ws:'Application payload bytes from Playwright. Excludes transport headers, framing and compression.',
    budgets:'Per seat. HTTP uses transferBytes. WebSocket uses sent plus received for the indicated activity.'
  },samples:{},violations:[],errors:[]};
let browser,phase='initialization';
const ui=(client,key)=>client.page.getByTestId(key);
const click=(client,key)=>ui(client,key).click();
const both=(peers,fn)=>Promise.all(peers.map(fn));
const valid=(condition,why)=>{if(!condition)throw Error(why);};
const sum=(rows,key)=>rows.reduce((a,r)=>a+(r[key]||0),0);
const flag=message=>{if(!result.errors.includes(message))result.errors.push(message);};
const sockStats=()=>({sentBytes:0,receivedBytes:0,sentFrames:0,receivedFrames:0,maxReceived:0,states:0,deltas:0});
const pageHost=url=>{
  if(/^(?:blob:|data:|about:blank)/.test(url))return false;
  if(new URL(url).origin!==base){result.nonLocal++;flag('Non-local HTTP request');return false;}
  return true;
};
// Only static filenames are stored. Never retain queries, fragments, message bodies or credentials.
function staticName(raw){
  const path=new URL(raw).pathname;
  if(path==='/'||path==='/freekill')return path;
  const part=path.split('/').at(-1);
  return /^[a-z][a-z._-]*\.(?:html|css|js|json|svg|webp|jpg|jpeg|png|woff2?)$/i.test(part)?part:'other';
}
async function client(ctx){
  const page=await ctx.newPage(),session=await ctx.newCDPSession(page);
  page.setDefaultTimeout(9000);
  const c={page,session,requests:new Map(),ws:sockStats()};
  const get=id=>c.requests.get(id);
  page.on('pageerror',()=>flag('Page exception'));
  page.on('websocket',ws=>{
    const url=new URL(ws.url());
    if(url.origin!==wsOrigin||!['/tables','/ws'].includes(url.pathname)){
      result.nonLocal++;flag('Unexpected WebSocket endpoint');
    }
    for(const side of ['sent','received'])ws.on('frame'+side,({payload})=>{
      const n=Buffer.byteLength(payload);
      c.ws[side+'Frames']++;c.ws[side+'Bytes']+=n;
      if(side==='received'){
        c.ws.maxReceived=Math.max(c.ws.maxReceived,n);
        if(typeof payload==='string'){
          // Count envelope types only. The UI remains the authority for readiness.
          const type=payload.match(/^\s*\{\s*"type"\s*:\s*"([a-z_-]+)"/i)?.[1];
          if(type==='state')c.ws.states++;
          if(['delta','patch','state_patch','state_delta','state-delta','diff'].includes(type))c.ws.deltas++;
          if(type==='error')flag('Application rejected a command');
        }
      }
    });
  });
  session.on('Network.requestWillBeSent',e=>{
    if(!pageHost(e.request.url))return;
    if(e.type==='Media')flag('Unexpected audio or video');
    c.requests.set(e.requestId,{file:staticName(e.request.url),type:e.type,bytes:0,cache:false});
  });
  session.on('Network.requestServedFromCache',e=>{const r=get(e.requestId);if(r)r.cache=true;});
  session.on('Network.responseReceivedExtraInfo',e=>{
    const r=get(e.requestId);if(r)r.wireStatus=e.statusCode;
  });
  session.on('Network.responseReceived',e=>{
    const r=get(e.requestId);if(!r)return;
    const a=e.response,h=Object.fromEntries(Object.entries(a.headers).map(([k,v])=>[k.toLowerCase(),v]));
    r.status=a.status;r.cache||=!!a.fromDiskCache;r.gzip=h['content-encoding']==='gzip';
    r.etag=!!h.etag;r.revalidate=/no-cache|must-revalidate/i.test(h['cache-control']||'');
    if(a.status>=400)flag('HTTP '+a.status);
  });
  session.on('Network.loadingFinished',e=>{
    const r=get(e.requestId);if(r){r.bytes=Math.max(0,e.encodedDataLength);r.done=true;}
  });
  session.on('Network.loadingFailed',e=>{if(get(e.requestId)&&!e.canceled)flag('Static request failed');});
  await session.send('Network.enable');
  await session.send('Network.setCacheDisabled',{cacheDisabled:false});
  return c;
}

async function sample(c,document){
  await c.page.waitForLoadState('networkidle');
  await c.page.evaluate(()=>document.fonts.ready);
  await pause(120);
  const rt=await c.page.evaluate(includeDocument=>{
    const entries=[...(includeDocument?performance.getEntriesByType('navigation'):[]),
      ...performance.getEntriesByType('resource')];
    return entries.filter(x=>new URL(x.name).origin===location.origin).map(x=>({
      url:new URL(x.name).origin+new URL(x.name).pathname,
      type:x.entryType==='navigation'?'document':x.initiatorType,
      transfer:x.transferSize,encoded:x.encodedBodySize,decoded:x.decodedBodySize,
    }));
  },document);
  const requests=[...c.requests.values()];
  const rows=rt.map(({url,...x})=>({...x,file:staticName(url)}));
  const xhr=rows.filter(x=>x.type==='fetch'||x.type==='xmlhttprequest');
  const nav=rows.find(x=>x.type==='document');
  if(document)valid(nav&&nav.decoded>0,'Missing navigation timing');
  const out={
    document:nav||null,resources:rows.length-(nav?1:0),transferBytes:sum(rows,'transfer'),
    encodedBodyBytes:sum(rows,'encoded'),decodedBodyBytes:sum(rows,'decoded'),
    cdpRequests:requests.length,cdpBytes:sum(requests,'bytes'),
    xhr:{count:xhr.length,transferBytes:sum(xhr,'transfer'),files:[...new Set(xhr.map(x=>x.file))]},
    cache:{zeroTransfer:rows.filter(r=>!r.transfer&&r.decoded>0).length,
      servedFromCache:requests.filter(r=>r.cache).length,notModified:requests.filter(r=>r.wireStatus===304).length,
      gzip:requests.filter(r=>r.gzip).length,etag:requests.filter(r=>r.etag).length,
      revalidate:requests.filter(r=>r.revalidate).length},
    assets:[...new Set([...rows,...requests].map(r=>r.file))].sort(),
    largest:[...rows].sort((a,b)=>b.transfer-a.transfer).slice(0,5),
    ws:{...c.ws,payloadBytes:c.ws.sentBytes+c.ws.receivedBytes}
  };
  return out;
}
function inspect(name,mode,index,s){
  const key=name+'.'+mode+'.seat'+(index+1);
  const budget=(kind,n,limit)=>{if(n>limit*1024)result.violations.push({sample:key,kind,actualBytes:n,limitKiB:limit});};
  budget('http',s.transferBytes,mode==='warm'?limits.warm:limits[name]);
  if(name==='go'||name==='opening')budget('ws',s.ws.payloadBytes,limits[name+'-ws']);
  const lazy=/^(?:free-resources\.json|catalog\.js|rankings\.json|games-extra\.json|crokinole\.jpg|(?:voice|rosters|roster|mobile-roster)\.js|nim|bridge|euchre|shogi|backgammon|campaign|mahjong|wetland|harbor|cribbage|poker)\b/;
  const forbidden=s.assets.filter(file=>lazy.test(file)||
    (name!=='go'&&/^boards\.(js|css)$/.test(file))||
    (['go','hall'].includes(name)&&/^(?:ui|net|pack|voice|roster|mobile-roster|effects)\.js$/.test(file)));
  if(forbidden.length)result.violations.push({sample:key,kind:'eager',assets:forbidden});
  if(name==='go'&&mode==='cold'&&!s.assets.includes('boards.js'))flag('The go module was not loaded on demand');
}
async function record(peers,name,mode,document){
  const rows=await both(peers,p=>sample(p,document));
  rows.forEach((r,i)=>inspect(name,mode,i,r));
  const line={seats:rows,totalTransferBytes:sum(rows,'transferBytes'),totalWsPayloadBytes:sum(rows.map(s=>s.ws),'payloadBytes')};
  result.samples[name+'.'+mode]=line;
  console.log(name+'.'+mode,rows.map(s=>s.transferBytes+' HTTP / '+s.ws.payloadBytes+' WS').join(' | '));
  valid(!result.errors.length,'Browser observations failed');
}
async function reset(peers){
  await both(peers,async p=>{
    await p.page.evaluate(()=>performance.clearResourceTimings());
    p.requests.clear();p.ws=sockStats();
  });
}

async function go(peers){
  const [a,b]=peers;
  await click(a,'open-go');await ui(a,'name').fill('青岳');
  await ui(a,'board-size').selectOption('9');await click(a,'submit');await ui(a,'start').waitFor();
  await click(b,'join-room');await ui(b,'name').fill('闻溪');
  await ui(b,'code').fill((await ui(a,'room-code').textContent()).trim());
  await click(b,'submit');await ui(b,'start').waitFor();
  await a.page.locator('.seats .taken').nth(1).waitFor();
  await click(a,'start');await both(peers,p=>p.page.locator('#mount .go-grid').waitFor());
  const sequence=[1,10,9,70,11,69,19];
  for(const [i,n] of sequence.entries()){
    const target='[data-point="'+n+'"]';
    await peers[i%2].page.locator(target+'.free').click();
    await both(peers,p=>p.page.locator(target+' .go-stone').waitFor());
  }
  valid(await a.page.locator('[data-point="10"] .go-stone').count()===0,'Capture failed');
  await click(b,'pass');await click(a,'pass');
  await both(peers,p=>ui(p,'score').waitFor());
  await click(b,'score');await b.page.locator('[data-testid="score"]:disabled').waitFor();
  await click(a,'score');
  await both(peers,p=>ui(p,'game-result').waitFor());
}
async function playOpening(peers){
  const [a,b]=peers;
  await ui(a,'nickname').fill('青岳');await ui(a,'size').selectOption('2');
  await click(a,'create');await ui(a,'room-code').waitFor();
  await click(b,'join-tab');await ui(b,'nickname').fill('闻溪');
  await ui(b,'room-input').fill((await ui(a,'room-code').textContent()).trim());
  await click(b,'join');await ui(b,'room-code').waitFor();
  await a.page.locator('.waiting-seat:not(.open)').nth(1).waitFor();
  await click(a,'start');
  const end=Date.now()+28000;
  while(Date.now()<end){
    const hands=await both(peers,p=>ui(p,'hand-card').count());
    if(hands.every(n=>n>0))return;
    for(const p of peers){
      const control=p.page.locator('[data-testid="trust"]:enabled');
      if(!await control.count())continue;
      const before=await p.page.locator('.operation.active').getAttribute('data-request');
      await control.first().click();
      await p.page.waitForFunction(id=>document.querySelector('.operation.active')?.dataset.request!==id,before);
      break;
    }
    await pause(55);
  }
  throw Error('Opening did not reach both hands');
}
async function measure(name){
  const fk=name==='fk',increment=fk?'opening':'go';
  const contexts=[];
  try{
    for(let i=0;i<2;i++)contexts.push(await browser.newContext({viewport:{width:1366,height:768},
      locale:'zh-CN',acceptDownloads:false,serviceWorkers:'block',reducedMotion:'reduce'}));
    for(const mode of ['cold','warm']){
      phase=name+'.'+mode;
      const peers=await both(contexts,client);
      await both(peers,async p=>{
        const response=await p.page.goto(base+(fk?'/freekill':'/'));
        valid(response?.ok(),'Navigation failed');
        await p.page.locator(fk?'[data-testid="create"]:enabled':'.signal.live').waitFor();
      });
      await record(peers,name,mode,true);
      if(!fk||opening){
        phase=increment+'.'+mode;
        await reset(peers);
        if(fk)await playOpening(peers);else await go(peers);
        await record(peers,increment,mode,false);
        for(const p of [...peers].reverse()){
          await click(p,'leave');
          if(fk){await click(p,'leave-now');await ui(p,'lobby').waitFor();}
          else await p.page.locator('#home').waitFor();
        }
      }
      await both(peers,p=>p.page.close());
    }
  }finally{for(const c of contexts)await c.close();}
}
try{
  browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-sync',
    '--no-first-run','--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  result.browser=browser.version();
  await measure('hall');await measure('fk');
  result.withinBudget=!result.violations.length;
  result.pass=!result.errors.length&&!result.nonLocal&&(observe||result.withinBudget);
}catch(e){
  // Keep raw browser traces, selectors with values, payloads and session data out of reports.
  flag(phase+' failed ('+(e?.name==='TimeoutError'?'timeout':'runtime')+')');
}finally{
  if(browser)await browser.close();
  await mkdir(output,{recursive:true});
  await writeFile(join(output,'bandwidth-test.json'),JSON.stringify(result,null,2)+'\n');
}
console.log('Bandwidth audit',result.pass?'PASS':'FAIL','budget flags',result.violations.length,result.errors);
if(!result.pass)process.exitCode=1;
