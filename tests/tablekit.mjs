// SPDX-License-Identifier: GPL-3.0-or-later
// A small harness for community adapters. It only connects to the server in local.mjs.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {base,wsOrigin,stamp,until} from './local.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const output=fileURLToPath(new URL('../proof/',import.meta.url));

export async function tabletop(game,scenario){
  assert(/^[a-z][a-z0-9_]{0,31}$/.test(game));
  await mkdir(output,{recursive:true});
  const browser=await chromium.launch({headless:true,args:['--disable-background-networking',
    '--mute-audio','--disable-sync','--no-first-run']});
  const result={...stamp(),game,browser:browser.version(),pass:false,checks:[],shots:[],errors:[],moves:0};
  try {
    async function seat(mobile){
      const context=await browser.newContext({locale:'zh-CN',viewport:mobile?{width:390,height:844}:{width:1440,height:900},
        isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce',acceptDownloads:false,serviceWorkers:'block'});
      const client={mobile,label:mobile?'mobile':'desktop',state:null,context};
      const page=client.page=await context.newPage();
      page.setDefaultTimeout(7000);
      await context.route('**/*',route=>{
        const req=route.request();
        if(new URL(req.url()).origin===base && req.resourceType()!=='media')return route.continue();
        result.errors.push('Unexpected request');return route.abort();
      });
      await context.routeWebSocket(url=>url.origin!==wsOrigin,ws=>{result.errors.push('Unexpected socket');return ws.close();});
      page.on('pageerror',e=>result.errors.push('Browser error '+e.name));
      page.on('response',r=>{if(r.status()>=400)result.errors.push('HTTP '+r.status());});
      page.on('websocket',sock=>{
        if(sock.url()!==wsOrigin+'/tables')result.errors.push('Wrong endpoint');
        sock.on('framereceived',({payload})=>{
          const m=JSON.parse(payload);
          if(m.type==='state')client.state=m.state;
          if(m.type==='error')result.errors.push('Unexpected action rejection');
        });
      });
      client.ui=id=>page.getByTestId(id);
      client.tap=async id=>mobile?client.ui(id).tap():client.ui(id).click();
      await page.goto(base+'/');
      await page.locator('.signal.live').waitFor();
      await until(()=>client.state?.stage==='hall','connected');
      assert(client.state.games.includes(game));
      return client;
    }
    const a=await seat(false),b=await seat(true),players=[a,b];
    const check=label=>{assert.deepEqual(result.errors,[]);result.checks.push(label);};
    const sync=async (revision=0)=>{
      await until(()=>a.state?.position&&b.state?.position&&a.state.revision===b.state.revision&&
        a.state.revision>=revision,'state synchronization');
      assert.equal(a.state.code,b.state.code);
      assert.notEqual(a.state.me,b.state.me);
      assert.equal(a.state.game,game);assert.equal(a.state.stage,b.state.stage);
      assert.deepEqual(a.state.players,b.state.players);
      assert.deepEqual(result.errors,[]);
    };
    async function join(options={}) {
      await a.tap('open-'+game);
      await a.ui('name').fill('山青');
      for(const [field,value] of Object.entries(options))await a.ui(field).selectOption(String(value));
      await a.tap('submit');await a.ui('start').waitFor();
      await b.tap('join-room');await b.ui('name').fill('江迟');await b.ui('code').fill(a.state.code);
      await b.tap('submit');await b.ui('start').waitFor();
      await until(()=>a.state.players.length===2,'second seat');
      assert(await b.ui('start').isDisabled());await a.tap('start');await sync();
      await Promise.all(players.map(c=>c.page.locator('#mount .'+game).waitFor()));
    }
    async function act(operation) {
      const actor=players.find(p=>p.state.me===a.state.position.turn);
      assert(actor,'the current player must be human for this helper');
      const revision=actor.state.revision;
      await operation(actor);await sync(revision+1);result.moves++;
      return a.state.position;
    }
    async function captures(name) {
      assert(/^[a-z0-9-]+$/.test(name));
      for(const c of players){
        const file=game+'-'+name+'-'+c.label+'.png';
        await c.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const dims=await c.page.evaluate(()=>({w:innerWidth,h:innerHeight,doc:document.documentElement.scrollWidth,
          broken:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length}));
        assert(dims.doc<=dims.w);assert.equal(dims.broken,0);
        await c.page.screenshot({path:output+file,animations:'disabled',caret:'hide',mask:[c.page.locator('#room-code')],maskColor:'#102a2f'});
        result.shots.push({file,...dims});
      }
    }
    async function leave() {
      for(const c of [b,a]){
        await c.tap('leave');await c.page.locator('#home').waitFor();
        await until(()=>c.state?.stage==='hall','return to hall');
      }
    }
    await scenario({a,b,players,join,sync,act,captures,check,leave,report:result});
    assert.deepEqual(result.errors,[]);result.pass=true;
  } finally {
    await browser.close();
    await writeFile(output+game+'-test.json',JSON.stringify(result,null,2)+'\n');
  }
  console.log(game,'PASS',result.checks.length,'checks',result.moves,'moves',result.shots.length,'shots');
}
