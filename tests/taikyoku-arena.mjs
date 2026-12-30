// SPDX-License-Identifier: GPL-3.0-or-later
// Run against start.py --light. Two independent browser profiles and two real helpers.
// Only local test positions and ephemeral pairings. Never print the pairing codes.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,readFile,unlink,rmdir,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {base,until,wsOrigin} from './local.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const temp=await mkdtemp(join(tmpdir(),'jy-duel-'));
const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--mute-audio']});
const children=[],files=[],errors=[];
const win=['wh1hr','bpcp','1h1jr','cpbp','xh0h','bpcp','0h0i'];
const cycle=['oana','bpcp','naoa','cpbp'];
const draw=cycle.concat(cycle);
async function client(id){
  const port=8796+id;
  const script=join(temp,'player'+id+'.py');
  const lines=[win,draw].map(line=>line.filter((_,k)=>k%2===id-1));
  await writeFile(script,'import sys,json\np=json.load(sys.stdin)\nassert p["me"]=='+id+
    ' and p["game"]=="taikyoku" and p["budgetMs"]==3500\nmoves='+JSON.stringify(lines)+
    '\nprint(p["legal"].index(moves[p["match"]-1][p["ply"]//2]))\n');
  files.push(script);
  const proc=spawn(process.env.JIANGYUE_PYTHON||'python',['-B','-X','utf8','tools/local_agent.py',
    '--site',base,'--port',String(port),'--strategy',script],{windowsHide:true});
  children.push(proc);
  let pin='';
  proc.stdout.setEncoding('utf8').on('data',text=>{pin=text.match(/[0-9a-f]{16}/)?.[0]||pin;});
  await until(()=>pin||proc.exitCode!==null,'local strategy startup');
  assert.ok(pin,'helper unavailable, need free loopback ports 8797 and 8798');
  const ctx=await browser.newContext({locale:'zh-CN',viewport:id===1?{width:1440,height:900}:{width:390,height:844},
    reducedMotion:'reduce',serviceWorkers:'block'});
  await ctx.route('**/*',r=>[base,'http://127.0.0.1:'+port].includes(new URL(r.request().url()).origin)?
    r.continue():r.abort());
  await ctx.routeWebSocket(url=>url.origin!==wsOrigin,ws=>ws.close());
  const page=await ctx.newPage(),ui=k=>page.getByTestId(k),tap=k=>ui(k).click();
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  const c={page,ui,tap,seen:[],bound:async()=>{
    await tap('ai-bind');
    await ui('ai-port').fill(String(port));
    assert.match(await page.locator('.ai-command').innerText(),/taikyoku_strategy\.py/);
    const [popup]=await Promise.all([page.waitForEvent('popup'),tap('ai-pair')]);
    assert.equal(new URL(popup.url()).origin,'http://127.0.0.1:'+port);
    await popup.locator('#pin').fill(pin);
    await popup.locator('#go').click();
    await until(()=>c.state.arena.ready.includes(id),'helper ready');
    pin='';
  }};
  page.on('websocket',sock=>sock.on('framereceived',({payload})=>{
    const m=JSON.parse(payload);
    if(m.type==='state'){
      c.state=m.state;
      if(c.state.position)c.seen.push([c.state.match,c.state.position.ply]);
    }
    if(m.type==='error')errors.push(m.message);
  }));
  await page.goto(base+'/');await page.locator('.signal.live').waitFor();
  return c;
}
try{
  const a=await client(1),b=await client(2);
  await a.tap('open-taikyoku-arena');
  await a.ui('name').fill('松风');await a.ui('arena-clock').selectOption('5');await a.tap('submit');
  await a.ui('start').waitFor();
  await b.tap('join-room');await b.ui('name').fill('望月');await b.ui('code').fill(a.state.code);
  await b.tap('submit');await b.ui('start').waitFor();
  await a.bound();
  assert.ok(await a.ui('start').isDisabled());
  await b.bound();await a.tap('start');
  await until(()=>a.state.position?.ply>=1,'live move');
  await a.ui('ai-panel').waitFor();
  assert.match(await a.ui('ai-panel').innerText(),/思考中/);
  assert.equal(await a.ui('ty-resign').count(),0);
  await mkdir('proof',{recursive:true});
  for(const [match,moves,reason,score] of [[1,win,'royal',[0,1,0]],[2,draw,'repetition',[1,1,0]]]){
    if(match===2)await a.tap('rematch');
    for(const c of [a,b]){
      await until(()=>c.state.match===match&&c.state.stage==='over','terminal position',18000);
      await c.ui('ty-export').waitFor();
      assert.deepEqual(c.seen.filter(v=>v[0]===match).map(v=>v[1]),Array.from({length:moves.length+1},(_,i)=>i));
      assert.deepEqual(c.state.arena.score,score);
      assert.equal(c.state.position.reason,reason);
      assert.match(await c.ui('ty-result').innerText(),match===1?/松风.*先手胜/:/和棋/);
      assert.ok(await c.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      if(match===1)await c.page.screenshot({path:'proof/taikyoku-duel-'+c.state.me+'.png',
        mask:[c.page.locator('#room-code')],maskColor:'#102a2f'});
    }
    await a.page.getByText('前一手',{exact:true}).click();
    assert.match(await a.ui('ai-panel').innerText(),/回看/);
    await a.page.getByText('实时 '+moves.length,{exact:true}).click();
    const [file]=await Promise.all([a.page.waitForEvent('download'),a.tap('ty-export')]);
    const report=JSON.parse(await readFile(await file.path(),'utf8'));
    assert.deepEqual(report.moves,moves);
    assert.deepEqual(report.score,score);
    assert.ok(report.complete&&!report.code&&!report.token);
    assert.equal(report.reason,reason);
    assert.deepEqual(errors,[]);
  }
  await b.tap('leave');
  await until(()=>[a,b].every(c=>c.state.stage==='hall'),'room cleanup');
  console.log('PASS: two local strategies, live 7-ply victory, rematch 8-ply draw, score, replay and both exports.');
}finally{
  for(const proc of children)proc.stdin.end();
  await browser.close();
  for(const file of files)await unlink(file);
  await rmdir(temp);
}
