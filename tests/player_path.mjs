// SPDX-License-Identifier: GPL-3.0-or-later
// Two isolated UI-only seats. Run with node tests/player_path.mjs 8766 [--portraits]
// Optional --portraits verifies a user-installed pack. No files leave .local.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {join,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {base,wsOrigin,checkView,compareViews,until} from './local.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const portraits=process.argv.includes('--portraits');
const root=fileURLToPath(new URL('../.local/',import.meta.url));
await mkdir(root,{recursive:true});
const out=await mkdtemp(join(root,'player-path-'));
const browser=await chromium.launch({headless:true,args:['--mute-audio','--disable-background-networking','--disable-sync','--no-first-run']});
const attr=(key,value)=>'['+key+'='+JSON.stringify(String(value))+']';
const marks=[], issues=[];
const reports=[];
let phase='startup';
const ensure=()=>assert.deepEqual(issues,[],'unexpected page error or request');
const wait=(f,label)=>until(()=>{ensure();return f();},label,22000);

async function open(phone,result){
  const ctx=await browser.newContext({isMobile:phone,hasTouch:phone,viewport:phone?
    {width:390,height:844}:{width:1366,height:768},locale:'zh-CN',acceptDownloads:false,serviceWorkers:'block'});
  await ctx.addInitScript(()=>localStorage.setItem('jiangyue.voice.preferred.v1','off'));
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==base||req.method()!=='GET'||req.resourceType()==='media'||url.pathname==='/_local/desktop-track'){
      issues.push('nonlocal or audible request');
      return route.abort();
    }
    return route.continue();
  });
  await ctx.routeWebSocket(u=>u.origin!==wsOrigin||u.pathname!=='/ws',ws=>{issues.push('non-game WS');return ws.close();});
  const page=await ctx.newPage();
  const user={page,ctx,phone,imgs:new Set(),events:new Set(),state:null,ui:id=>page.getByTestId(id),
    tap:loc=>phone?loc.tap():loc.click(), tag:phone?'phone':'desk'};
  page.setDefaultTimeout(10000);
  page.on('response',r=>{
    if(r.status()>=400)issues.push('HTTP '+r.status());
    const path=new URL(r.url()).pathname;
    if(/^\/_local\/art\/[a-f0-9]{64}$/.test(path))user.imgs.add(path);
    if(/^\/_local\/voice\/[a-f0-9]{64}$/.test(path))issues.push('unexpected autoplay');
  });
  page.on('pageerror',e=>issues.push(e.name));
  page.on('websocket',ws=>{
    ws.on('framesent',({payload})=>{
      const msg=JSON.parse(payload);
      if(msg.type==='resume')result.resumes++;
      if(msg.type==='act'){
        result.actions++;
        if(msg.kind==='auto')issues.push('auto');
      }
    });
    ws.on('framereceived',({payload})=>{
      const m=JSON.parse(payload);
      if(m.type==='error')issues.push('action rejected');
      if(m.type!=='state')return;
      const s=m.state;
      try {checkView(s);}catch{issues.push('unexpected public view');}
      user.state=s;
      for(const e of s.cues||[])user.events.add(e.kind);
    });
  });
  await page.goto(base+'/freekill',{waitUntil:'domcontentloaded'});
  await page.locator('#app[data-link=online]').waitFor();
  return user;
}
async function action(user,id,value){
  phase=id;
  const before=user.state?.request?.id;
  assert(before!==undefined,'No pending request');
  await user.page.locator(attr('data-request',before)).first().waitFor();
  const sel=attr('data-testid',id)+(value===undefined?'':attr('data-id',value))+':visible:enabled';
  await user.tap(user.page.locator(sel).first());
  await wait(()=>user.state?.request?.id!==before,'UI acknowledgement '+id);
}
async function shot(user,label){
  const page=user.page;
  await page.evaluate(async()=>{await document.fonts.ready;await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const name=label+'-'+user.tag+'.jpg';
  await page.screenshot({path:join(out,name),type:'jpeg',quality:88,animations:'disabled',caret:'hide',
    mask:[user.ui('room-code')],maskColor:'#17363b'});
  marks.push(name);
}
async function realImage(user,selector,hero,source){
  if(!portraits)return;
  phase='art '+selector;
  const el=user.page.locator(selector).first();
  const meta=await wait(async()=>{
    const info=await el.evaluateAll(async nodes=>{
      const e=nodes[0];
      if(!e?.isConnected||!e.complete||!e.naturalWidth)return null;
      try{await e.decode();}catch{return null;}
      if(!e.isConnected)return null;
      return {...e.dataset,src:new URL(e.src).pathname,w:e.naturalWidth,h:e.naturalHeight};
    });
    return info&&info.art==='alternate'&&info.requestedAsset==='general:'+hero&&
      info.asset==='general:'+source&&user.imgs.has(info.src)?info:null;
  },'live decoded image with a matching HTTP response');
  assert.equal(meta.art,'alternate');
  assert.equal(meta.requestedAsset,'general:'+hero);
  assert.equal(meta.asset,'general:'+source);
  assert(meta.w>40&&meta.h>40&&user.imgs.has(meta.src));
}
async function choose(user,hero,source,pack){
  const ui=user.ui;
  await user.tap(ui('pick-general'));
  await ui('catalog-search').fill(hero);
  const tile=attr('data-testid','catalog-item')+attr('data-key',hero);
  if(source)await realImage(user,tile+' .war-figure',hero,source);
  await user.tap(user.page.locator(tile));
  if(source){
    await realImage(user,'.index-info .war-figure',hero,source);
    await shot(user,pack+'-variant');
  }
  await action(user,'catalog-pick');
  await ui('catalog-dialog').waitFor({state:'hidden'});
  if(source)await realImage(user,'[data-testid=general][aria-pressed=true] .war-figure',hero,source);
  await action(user,'confirm');
}

async function decide(user,result){
  const s=user.state,r=s.request;
  const move=(key,value)=>action(user,key,value);
  const play=r.command==='PlayCard';
  const reply=/AskFor(Use|Response)Card/.test(r.command);
  const self=s.players.find(x=>x.id===s.me);
  const selected=s.hand.some(c=>c.selected)||s.players.some(t=>t.selected)||self.equip?.some(x=>x.selected);
  const choices=(r.choices||[]).filter(c=>c.enabled!==false&&!c.selected);
  const chosen=(r.choices||[]).some(c=>c.selected);
  const legal=s.hand.filter(c=>c.enabled&&!c.selected);
  const target=s.players.find(t=>t.enabled&&!t.selected&&t.id!==s.me);
  if(r.fallback)throw Error('Unsupported request '+r.command);
  const who=user.tag;
  if(reply&&r.cancel&&r.cancelLabel) {
    assert.equal((await user.ui('cancel').textContent()).trim(),r.cancelLabel);
  }
  if(r.ok&&(selected||chosen||r.arrange?.length))return move('confirm');
  if(selected && target)return move('target',target.id);
  if(selected && self.enabled && !self.selected)return move('target',self.id);
  if(choices.length&&!r.arrange?.length) {
    const c=choices[0];
    return move(c.card?'card-choice':'choice',c.key);
  }
  if(play&&!selected){
    // Use normal cards and the current seat's visible controls only.
    const card=legal.find(c=>/slash|duel|archery|savage/.test(c.key))||
      legal.find(c=>/peach|weapon|crossbow|armor|sword|dismantlement|ex_nihilo/.test(c.key))||
      legal.find(c=>!/nullification|jink/.test(c.key));
    if(!card)return move('end');
    return move('hand-card',card.id);
  }
  if(reply&&!selected&&legal.length) {
    if(!result.responseShot){
      await shot(user,result.pack+'-response');result.responseShot=true;
    }
    return move('hand-card',legal[0].id);
  }
  if(!play&&!r.ok&&!r.cancel&&legal.length)return move('hand-card',legal[0].id);
  if(r.ok)return move('confirm');
  if(!r.cancel&&target)return move('target',target.id);
  if(r.cancel)return move('cancel');
  const alt=(r.inline||[]).find(c=>c.enabled&&!c.selected);
  if(alt)return move('choice',alt.key);
  throw Error('No supported action for '+r.command+' '+who);
}

async function game(pack,hero,source){
  phase=pack+' login';
  const record={pack,actions:0,resumes:0,commands:{},pass:false};
  reports.push(record);
  const a=await open(false,record),b=await open(true,record),pair=[a,b];
  try{
    await a.ui('nickname').fill('知舟');
    await a.ui('size').selectOption('2');
    await a.ui('selection').selectOption('free');
    await a.ui('pack').selectOption(pack);
    await a.tap(a.ui('create'));
    const code=(await a.ui('room-code').innerText()).trim();
    assert.equal(code.length,6);
    await b.tap(b.ui('join-tab'));
    await b.ui('nickname').fill('南风');
    await b.ui('room-input').fill(code);
    await b.tap(b.ui('join'));
    await b.ui('room-code').waitFor();
    await a.page.getByText('南风',{exact:true}).first().waitFor();
    await a.tap(a.ui('start'));
    const testSeat=pack==='mobile'?b:a;
    let dealt=false;
    const repeated=new Map();
    for(let n=0;n<440;n++){
      const user=await wait(()=>pair.every(x=>x.state?.stage==='over')?'end':
        pair.find(x=>x.state?.stage==='game'&&x.state.request),'active player');
      if(user==='end')break;
      const s=user.state,r=s.request;
      await user.page.locator(attr('data-request',r.id)).first().waitFor();
      record.commands[r.command]=(record.commands[r.command]||0)+1;
      if(r.command==='AskForGeneral'){
        if(user===testSeat)await choose(user,hero,source,pack);
        else await choose(user,'liubei',null,pack);
        continue;
      }
      if(!dealt){
        await wait(()=>pair.every(x=>x.state?.hand?.length),'dealing');
        compareViews(a.state,b.state);
        const checked=testSeat;
        const current=()=>checked.state?.players?.find(z=>z.id===checked.state.me);
        assert.equal(current().general.key,hero);
        await realImage(checked,'.self .regalia .war-figure',hero,source);
        const before=current().handCount;
        checked.state=null;
        await checked.page.reload({waitUntil:'domcontentloaded'});
        await wait(()=>checked.state?.stage==='game'&&current()?.general?.key===hero,'seat reload');
        assert.equal(current().handCount,before);
        await realImage(checked,'.self .regalia .war-figure',hero,source);
        await checked.tap(checked.page.locator('.self .actor-name'));
        await realImage(checked,'dialog[open] .player-detail .war-figure',hero,source);
        await checked.tap(checked.ui('close').first());
        for(const x of pair)await shot(x,pack+'-dealt');
        assert.equal(record.resumes,1);
        dealt=true;
        console.log('PASS',pack,'select, two private hands, reload and details');
        continue;
      }
      if(s.players.some(p=>p.dying)&&!record.dyingShot){
        await shot(user,pack+'-dying');record.dyingShot=true;
      }
      if(r.windowId!==undefined){
        const id=user.tag+' '+r.windowId;
        const visits=(repeated.get(id)||0)+1;
        repeated.set(id,visits);
        if(visits>42)throw Error('Repeated UI request '+r.command);
      }
      await decide(user,record);
    }
    ensure();
    assert(pair.every(x=>x.state.stage==='over'),'Match did not finish');
    assert.deepEqual(a.state.winners,b.state.winners);
    record.rounds=a.state.round;
    for(const x of pair){await x.ui('result').waitFor();await shot(x,pack+'-end');}
    record.events=[...new Set([...a.events,...b.events])].sort();
    record.images=pair.map(x=>x.imgs.size);
    assert(record.events.includes('play')&&record.events.includes('damage'));
    for(const x of [b,a]){
      await x.tap(x.page.locator('dialog[open] [data-testid=leave]').first());
      await x.ui('lobby').waitFor();
    }
    record.pass=true;
    console.log('PASS',JSON.stringify(record));
  }finally{
    await b.ctx.close();await a.ctx.close();
  }
}
try{
  console.log('Private evidence .local/'+basename(out));
  await game('tenyear','tymou__weiguan','weiguan');
  await game('mobile','m_shi__gaoxiang','gaoxiang');
  ensure();
}catch(e){
  // No URL, game code, hand, private chat, token or local paths in the terminal.
  console.error('Failed',phase,e.name,e.message.split('\n')[0].slice(0,120),JSON.stringify(reports),issues);
  process.exitCode=1;
}finally{
  await browser.close();
  await writeFile(join(out,'report.json'),JSON.stringify({reports,marks,issues},null,2));
}
