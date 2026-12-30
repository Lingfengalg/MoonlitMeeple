// SPDX-License-Identifier: GPL-3.0-or-later
// Private integration test for the owner's installed media. No remote media or system audio.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {base,wsOrigin,stamp} from './local.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=fileURLToPath(new URL('../.local/',import.meta.url));
await mkdir(root,{recursive:true});
const out=await mkdtemp(join(root,'media-ui-'));
console.log('Private UI evidence',out);
const report={...stamp(),pass:false,issues:[],fonts:[],shows:[],screens:[],checks:[]};
function check(name){report.checks.push(name);console.log(name);}
function silence(n){
  // PCM silence lets the test use the real local-file picker and player without any music.
  const rate=16000, bytes=rate*2*n, file=Buffer.alloc(44+bytes);
  file.write('RIFF',0);file.writeUInt32LE(36+bytes,4);file.write('WAVEfmt ',8);file.writeUInt32LE(16,16);
  file.writeUInt16LE(1,20);file.writeUInt16LE(1,22);file.writeUInt32LE(rate,24);file.writeUInt32LE(rate*2,28);
  file.writeUInt16LE(2,32);file.writeUInt16LE(16,34);file.write('data',36);file.writeUInt32LE(bytes,40);
  return {name:'测试静音-'+n+'.wav',mimeType:'audio/wav',buffer:file};
}
const browser=await chromium.launch({headless:true,args:['--mute-audio','--no-first-run','--disable-sync','--disable-background-networking']});
report.chromium=browser.version();
const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:false,locale:'zh-CN',viewport:{width:1366,height:768}});
const p=await ctx.newPage();
p.setDefaultTimeout(9000);
const ui=id=>p.getByTestId(id);
const opened=()=>p.locator('#app[data-link="online"]').waitFor();
const clipPlays=()=>p.evaluate(()=>window.__sourceCount);
let downloadedFonts=0,downloadedClips=0;
await ctx.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin!==base||!['http:','blob:'].includes(u.protocol)||r.request().method()!=='GET'){
    report.issues.push('Unexpected network destination');return r.abort();
  }
  return r.continue();
});
await ctx.routeWebSocket(u=>u.origin!==wsOrigin,ws=>{report.issues.push('Outside socket');return ws.close();});
p.on('response',r=>{
  const path=new URL(r.url()).pathname;
  if(/\/_local\/fonts\/[0-9a-f]{64}$/.test(path))downloadedFonts++;
  if(/\/_local\/voice\/[0-9a-f]{64}$/.test(path))downloadedClips++;
  if(r.status()>=400)report.issues.push('HTTP '+r.status()+' '+path.slice(0,38));
});
p.on('websocket',ws=>ws.on('framesent',({payload})=>{
  if(/测试静音|blob:|_local\/|\.ttf|audio:|\.wav|\.mp3|music-|resource_pak/.test(String(payload)))report.issues.push('Media leaked');
}));
p.on('pageerror',error=>report.issues.push('Page '+error.name+' '+error.message.slice(0,160)));
p.on('console',m=>{if(m.type()==='error')report.issues.push(m.text().slice(0,140));});
await p.addInitScript(()=>{
  window.__sourceCount=0;window.__tracks=[];
  const start=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(...a){window.__sourceCount++;return start.apply(this,a);};
  const Native=Audio;
  window.Audio=class extends Native{constructor(...args){super(...args);window.__tracks.push(this);}};
});
async function snap(name){
  await p.evaluate(()=>document.fonts.ready);
  const layout=await p.evaluate(()=>{
    const popup=document.querySelector('#local-packs');
    return {page:document.documentElement.scrollWidth,width:innerWidth,dialog:popup.scrollWidth,client:popup.clientWidth,
      height:innerHeight,broken:[...popup.querySelectorAll('img[src]')].filter(img=>img.complete&&img.getBoundingClientRect().width&&!img.naturalWidth).length};
  });
  await p.screenshot({path:join(out,name+'.png'),caret:'hide',animations:'allow'});
  report.screens.push({name,...layout});
  assert(layout.page<=layout.width+1&&layout.dialog<=layout.client+1,'Overflow '+name+JSON.stringify(layout));
  assert.equal(layout.broken,0);
}
async function enter(){
  const r=await p.goto(base+'/freekill',{waitUntil:'domcontentloaded'});assert.equal(r.status(),200);
  assert.match(r.headers()['content-security-policy'],/media-src blob:(?:;|$)/);
  await opened();await ui('resources').click();
  await ui('pack-dialog').waitFor();
  await p.waitForFunction(()=>document.querySelector('[data-testid=pack-font-select]')?.options.length===4);
}
async function clickTab(name){
  await ui('pack-'+name).click();
  assert.equal(await ui('pack-'+name).getAttribute('aria-pressed'),'true');
}
async function selectedFont(name){
  await ui('pack-font-select').selectOption(name);
  await p.waitForFunction(()=>!document.querySelector('[data-testid=pack-font-status]').textContent.includes('正在载入'));
  const info=await p.evaluate(()=>({
    active:document.documentElement.dataset.localFont||'',
    name:document.querySelector('[data-testid=pack-font-status]').innerText,
    loaded:[...document.fonts].filter(font=>font.family.includes('JiangyueLocal')&&font.status==='loaded').length
  }));
  report.fonts.push(info);console.log('Font',name,info.active,info.name);
  assert.equal(info.active,name);assert.equal(info.loaded,name?1:0);
}
const pressed=async (test,value)=>p.locator('[data-testid="'+test+'"][aria-pressed="'+value+'"]').waitFor();
try{
  await enter();
  assert.equal(downloadedFonts,0);assert.equal(downloadedClips,0);
  assert.equal(await ui('pack-pool-tenyear').getAttribute('data-covered'),'606');
  assert.equal(await ui('pack-pool-mobile').getAttribute('data-covered'),'143');
  assert.equal(await ui('pack-kind-ui').getAttribute('data-covered'),'40');
  assert.equal(await ui('pack-kind-skills').getAttribute('data-covered'),'55');
  await snap('installed');
  for(const key of ['fzle','fzlbgbk','simli'])await selectedFont(key);
  await enter();
  await p.waitForFunction(()=>document.documentElement.dataset.localFont==='simli');
  await selectedFont('');
  assert.equal(downloadedFonts,4);
  check('Three actual local fonts load on demand, persist by choice and can be cleared');
  await clickTab('voice');await ui('voice-directory').waitFor();
  const voiceLabel=await ui('voice-directory').innerText();assert(/57(?:22|52)/.test(voiceLabel));
  assert.equal(downloadedClips,0);
  await ui('voice-search').fill('精策');
  await p.locator('[data-key="audio:skill/ty_ex__jingce1"]').waitFor();
  assert(await p.locator('[data-key="audio:skill/m_ex__jingce1"]').isVisible());
  await snap('two-jingce');
  await p.locator('[data-key="audio:skill/ty_ex__jingce1"]').getByTestId('voice-preview').click();
  await p.waitForFunction(()=>window.__sourceCount>0);
  await ui('voice-stop').click();
  check('Same-name skill variants and explicit preview');
  if(await ui('voice-enable').getAttribute('aria-pressed')!=='true')await ui('voice-enable').click();
  await pressed('voice-enable',true);
  await ui('voice-volume').fill('17');await ui('voice-remember').check();
  await p.goto(base+'/freekill#voice');await p.reload();
  await ui('voice-search').waitFor();await pressed('voice-enable',false);
  assert.equal(await clipPlays(),0);assert.equal(await ui('voice-volume').inputValue(),'17');
  await ui('voice-search').click();await pressed('voice-enable',false);
  await ui('pack-close').click();await ui('nickname').click();
  await ui('resources').click();await clickTab('voice');await pressed('voice-enable',true);
  await ui('voice-remember').uncheck();
  await ui('voice-enable').click();await pressed('voice-enable',false);
  await p.goto(base+'/freekill#music');await ui('music-title').waitFor();
  await p.goto(base+'/freekill#effects');await ui('gallery-play').waitFor();
  await p.goto(base+'/freekill#resources');await ui('pack-kind-ui').waitFor();
  await p.goto(base+'/freekill');await p.reload();await opened();
  await ui('resources').click();await clickTab('voice');await pressed('voice-enable',false);
  assert.equal(await ui('voice-remember').isChecked(),false);
  check('Direct links plus optional sound settings, no autoplay, trusted first interaction and opt-out');
  await clickTab('fx');await ui('gallery-play').waitFor();
  await p.waitForFunction(()=>document.querySelector('.fxg-count')?.textContent.includes('12 / 12')&&
    !document.querySelector('[data-testid=gallery-voice]')?.disabled);
  for(let i=1;i<=12;i++){
    const row=p.locator('[data-testid=gallery-choice][data-number="'+i+'"]');
    await row.click();const before=await clipPlays();
    await ui('gallery-voice').click();
    await p.waitForFunction(n=>window.__sourceCount>n,before);
    await p.waitForFunction(()=>[...document.querySelectorAll('.mfx-sprite')].some(img=>img.complete&&img.naturalWidth>0));
    const scene=p.locator('[data-testid=mobile-effect][data-mobile-fx="'+i+'"]');
    await scene.waitFor();
    const state=await scene.evaluate(el=>({name:el.dataset.label,layers:el.querySelectorAll('.mfx-sprite').length}));
    report.shows.push({id:i,...state});
    if([1,3,10,12].includes(i)){
      await p.waitForFunction(()=>document.querySelector('.mfx-stage')?.getAnimations()[0]?.effect.getComputedTiming().progress>.58);
      await snap('effect-'+i);
    }
    await ui('gallery-stop').click();assert.equal(await ui('mobile-effect').count(),0);
  }
  await p.locator('.fxg-unused summary').click();
  await p.waitForFunction(()=>document.querySelectorAll('.fxg-thumbs img').length===14);
  check('All twelve real hand-held effects and sounds plus fourteen spare sample images, interruptible');
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.waitForFunction(()=>document.querySelector('[data-testid=gallery-play]').disabled);
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.waitForFunction(()=>!document.querySelector('[data-testid=gallery-play]').disabled);
  await p.setViewportSize({width:390,height:844});
  await ui('gallery-select').selectOption('3');await ui('gallery-play').click();
  await p.waitForFunction(()=>document.querySelector('.mfx-stage')?.getAnimations()[0]?.effect.getComputedTiming().progress>.57);
  await snap('effect-phone');
  await clickTab('music');await ui('music-files').waitFor({state:'attached'});
  await p.waitForFunction(()=>!document.querySelector('[data-testid=music-add]').disabled);
  assert.equal(await ui('mobile-effect').count(),0);
  check('Narrow layout, tab cancellation and reduced motion');
  await ui('music-files').setInputFiles([silence(9),silence(11),silence(9),{name:'invalid.mp3',mimeType:'audio/mpeg',buffer:Buffer.alloc(300)}]);
  await p.waitForFunction(()=>document.querySelectorAll('[data-testid=music-track]').length===2&&
    !document.querySelector('[data-testid=music-play]').disabled);
  await pressed('music-play',false);await pressed('music-mute',true);
  await ui('music-volume').fill('21');await ui('music-loop').selectOption('one');
  await ui('music-play').click();await pressed('music-play',true);
  await p.waitForFunction(()=>window.__tracks.length===1&&window.__tracks[0].currentTime>.15);
  assert(await p.evaluate(()=>window.__tracks[0].src.startsWith('blob:'+location.origin+'/')&&window.__tracks[0].volume===.21));
  await ui('music-mute').click();await pressed('music-mute',true);
  await ui('music-seek').fill('450');await snap('music-phone');
  const old=await ui('music-title').innerText();
  await ui('music-next').click();await pressed('music-play',true);
  assert.notEqual(await ui('music-title').innerText(),old);
  await ui('pack-close').click();await ui('resources').click();await clickTab('music');await pressed('music-play',true);
  assert.equal(await p.evaluate(()=>window.__tracks.length),1);
  await ui('music-play').click();await pressed('music-play',false);
  await enter();await clickTab('music');
  await p.waitForFunction(()=>document.querySelectorAll('[data-testid=music-track]').length===2);
  await pressed('music-play',false);await pressed('music-mute',true);
  assert.equal(await ui('music-loop').inputValue(),'one');
  assert.equal(await ui('music-volume').inputValue(),'21');
  check('Two silent files via music picker, bad input and duplicate ignored, seek, single player, pause, mute, reload');
  await ui('music-remove').first().click();assert.equal(await ui('music-track').count(),2);
  await ui('music-remove').first().click();
  await p.waitForFunction(()=>document.querySelectorAll('[data-testid=music-track]').length===1);
  await ui('music-clear').click();await ui('music-clear').click();
  await p.waitForFunction(()=>document.querySelectorAll('[data-testid=music-track]').length===0);
  for(const width of [320,390,1366]){
    await p.setViewportSize({width,height:width===320?650:width===390?844:768});
    for(const tab of ['pictures','voice','music','fx','index']){
      await clickTab(tab);
      await ui(({pictures:'pack-pool-tenyear',voice:'voice-directory',music:'music-title',fx:'gallery-play',index:'index-summary'})[tab]).waitFor();
      await snap('tabs-'+width+'-'+tab);
    }
  }
  check('Clear only own tracks and all five resource tabs fit 320, 390 and 1366 px');
  assert.deepEqual(report.issues,[]);report.pass=true;
}catch(e){
  report.error=e.message.slice(0,300);console.log('Errors',report.issues.slice(0,5),report.error);
  await p.screenshot({path:join(out,'debug.png')}).catch(()=>{});
  throw e;
}finally{
  await browser.close();
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log('Private UI',report.pass?'passed':'incomplete',out);
}
