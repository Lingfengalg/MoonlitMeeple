// SPDX-License-Identifier: GPL-3.0-or-later
// node tests/media_performance.mjs 8765 [--observe] [--private]
// No interception (Playwright routing would disable the browser HTTP cache).
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {base,wsOrigin,stamp} from './local.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const observe=process.argv.includes('--observe'),real=process.argv.includes('--private');
const root=fileURLToPath(new URL('../.local/',import.meta.url));
await mkdir(root,{recursive:true});
const out=await mkdtemp(join(root,'media-perf-'));
const report={...stamp(),observe,real,samples:{},errors:[],pass:false};
const browser=await chromium.launch({headless:true,args:['--mute-audio','--disable-background-networking','--disable-sync']});
console.log('Report',out);
const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:false,locale:'zh-CN'});
async function visit(name,hash=''){
  const page=await context.newPage();
  const reqs=new Map();
  let failed=0,mediaBytes=0,voiceFetches=0,network304=0,clipWireBytes=0;
  const cdp=await context.newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.requestWillBeSent',({requestId,request})=>{
    if(request.url.startsWith(base+'/'))reqs.set(requestId,new URL(request.url).pathname);
  });
  cdp.on('Network.responseReceivedExtraInfo',({requestId,statusCode})=>{
    if(statusCode===304&&reqs.get(requestId)?.match(/\/(?:manifest|lobby)$/))network304++;
  });
  cdp.on('Network.loadingFinished',({requestId,encodedDataLength})=>{
    const path=reqs.get(requestId)||'';
    if(path.startsWith('/_local/'))mediaBytes+=encodedDataLength;
    if(/^\/_local\/voice\/[0-9a-f]{64}$/.test(path)){voiceFetches++;clipWireBytes+=encodedDataLength;}
  });
  page.on('pageerror',err=>report.errors.push(err.name));
  page.on('request',r=>{if(!/^(blob:|data:)/.test(r.url())&&new URL(r.url()).origin!==base)report.errors.push('unexpected origin');});
  page.on('response',r=>{if(r.status()>=400)failed++;});
  page.on('websocket',s=>{
    if(new URL(s.url()).origin!==wsOrigin)report.errors.push('unexpected socket');
    s.on('framesent',({payload})=>{if(/_local\/|\.mp3|\.ttf|resource_pak|blob:|audio:/.test(String(payload)))report.errors.push('media reference on wire');});
  });
  await page.goto(base+'/freekill'+hash,{waitUntil:'domcontentloaded'});
  await page.locator('#app[data-link="online"]').waitFor({timeout:16000});
  await page.evaluate(async()=>{await (await import('./pack.js')).ready;});
  if(hash==='#music')await page.getByTestId('music-title').waitFor();
  if(hash==='#voice')await page.getByTestId('voice-directory').waitFor();
  await page.waitForLoadState('networkidle',{timeout:16000});
  const row=await page.evaluate(()=>{
    const rows=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].filter(x=>x.name.startsWith(location.origin+'/'));
    const group=re=>rows.filter(x=>re.test(new URL(x.name).pathname));
    const size=lst=>lst.reduce((a,x)=>a+x.transferSize,0);
    const objects=group(/^\/_local\/(voice|fonts|art)\/[a-f0-9]{64}$/);
    return {httpBytes:size(rows),requests:rows.length,manifestBytes:size(group(/\/(?:manifest|lobby)$/)),
      rosters:group(/\/(?:mobile-)?rosters?\.js$/).length,rosterBytes:size(group(/\/(?:mobile-)?rosters?\.js$/)),
      voiceManifests:group(/\/voice\/manifest$/).length,fonts:group(/\/fonts?\//).length,mediaObjects:objects.length,objectBytes:size(objects),
      voiceObjects:group(/\/voice\/[a-f0-9]{64}$/).length,enabled:document.documentElement.classList.contains('pack-enabled')};
  });
  Object.assign(row,{network304,mediaBytes,failed});
  if(hash==='#voice'&&real){
    const input=page.getByTestId('voice-search');await input.fill('精策');
    const b=page.locator('[data-key="audio:skill/ty_ex__jingce1"]').getByTestId('voice-preview');
    await b.waitFor();
    await page.evaluate(()=>{
      const old=AudioBufferSourceNode.prototype.start;window.playCount=0;
      const decode=BaseAudioContext.prototype.decodeAudioData;window.decodes=0;
      BaseAudioContext.prototype.decodeAudioData=function(...a){window.decodes++;return decode.apply(this,a);};
      AudioBufferSourceNode.prototype.start=function(...a){window.playCount++;return old.apply(this,a);};
    });
    for(let i=1;i<=3;i++){
      await b.click();
      await page.waitForFunction(n=>window.playCount>=n,i,{timeout:6000});
    }
    row.previewHTTP=voiceFetches;row.previewWireBytes=clipWireBytes;
    row.previewDecodes=await page.evaluate(()=>window.decodes);
    if(!observe){
      const panel=page.getByText('语音内存缓存',{exact:true});
      await panel.click();
      const select=page.getByTestId('voice-budget');
      assert.equal(await select.inputValue(),name==='voiceWarm'?'128':'auto');
      await select.selectOption('128');
      const usage=page.getByTestId('voice-usage');
      assert.match(await usage.innerText(),/· 1 段/);
      await page.getByTestId('voice-flush').click();
      assert.match(await usage.innerText(),/· 0 段/);
    }
  }
  report.samples[name]=row;
  console.log(name,JSON.stringify(row));
  await page.close();
  if(failed)report.errors.push(name+' HTTP errors');
  if(real&&!row.enabled)report.errors.push(name+' no installed art');
  if(row.voiceObjects)report.errors.push(name+' background clip download');
  if(!observe){
    if(hash!=='#voice'&&(row.rosters||row.voiceManifests||row.fonts||row.manifestBytes>1600))report.errors.push(name+' unrelated resources');
    if((name==='warm'||name==='voiceWarm')&&row.manifestBytes>1600)report.errors.push(name+' repeated manifest bytes');
    if(row.previewHTTP!==undefined&&(row.previewHTTP!==1||row.previewDecodes!==1))report.errors.push(name+' repeated request or decode');
    if(name==='voiceWarm'&&row.previewWireBytes>0)report.errors.push('no private HTTP cache');
  }
}
try{
  await visit('cold');await visit('warm');await visit('music','#music');await visit('voice','#voice');await visit('voiceWarm','#voice');
  assert.deepEqual(report.errors,[]);report.pass=true;
}finally{
  await browser.close();
  await writeFile(join(out,'traffic.json'),JSON.stringify(report,null,2)+'\n');
}
