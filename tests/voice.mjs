// SPDX-License-Identifier: GPL-3.0-or-later
// Browser checks never request upstream media. The only playable fixture is a
// short, aperiodic noise transient, generated inside the project's private test folder.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdir,mkdtemp,writeFile,readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join,dirname } from 'node:path';
import { deflateSync,crc32 } from 'node:zlib';
import { base,wsOrigin,stamp } from './local.mjs';
import { prepareCatalog, classify } from '../web/pack.js';
await prepareCatalog();
import { audioReady, cueNames, soundKey, indexMatch, checkHeader, hasSound, playCue, stopVoice } from '../web/voice.js';

const output={...stamp(),checks:[],screenshots:[],errors:[],pass:false,
  media:'Aperiodic test transient only, muted Chromium. No third-party recordings.'};
const local=fileURLToPath(new URL('../.local/',import.meta.url));
const proof=fileURLToPath(new URL('../proof/',import.meta.url));
const pass=name=>{output.checks.push(name);console.log('PASS',name);};
const actor={id:1,dead:false,general:{key:'caocao'},skills:[{key:'jianxiong',name:'奸雄'}]};
const state={stage:'game',me:1,players:[actor]};
const ability={actor:1,kind:'skill',title:'奸雄'};
const invalidDrop={actor:2,kind:'skill',title:'奸雄'};

function clickNoise(seconds=.075){
  const rate=16000,n=Math.round(rate*seconds);
  const wave=Buffer.alloc(44+n*2);
  wave.write('RIFF',0);wave.writeUInt32LE(36+n*2,4);wave.write('WAVEfmt ',8);
  wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
  wave.writeUInt32LE(rate,24);wave.writeUInt32LE(rate*2,28);
  wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);
  wave.writeUInt32LE(n*2,40);
  let noise=8221;
  for(let i=0;i<Math.min(n,1200);i++){
    noise=(Math.imul(noise,1103515245)+12345)>>>0;
    wave.writeInt16LE(Math.floor((noise/4294967296-.5)*2700*Math.exp(-i/215)),44+i*2);
  }
  return wave;
}
function swatch(){
  const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n,0);return b;};
  const chunk=(name,data)=>{const bytes=Buffer.concat([Buffer.from(name),data]);
    return Buffer.concat([u32(data.length),bytes,u32(crc32(bytes))]);};
  const image=Buffer.alloc(32*97,127);
  for(let i=0;i<32;i++)image[i*97]=0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([u32(32),u32(32),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(image)),chunk('IEND',Buffer.alloc(0))]);
}
function stored(name,bytes){
  const key=Buffer.from(name),a=Buffer.alloc(30),b=Buffer.alloc(46),e=Buffer.alloc(22);
  a.writeUInt32LE(0x04034b50);a.writeUInt16LE(20,4);a.writeUInt16LE(2048,6);
  a.writeUInt32LE(crc32(bytes),14);a.writeUInt32LE(bytes.length,18);
  a.writeUInt32LE(bytes.length,22);a.writeUInt16LE(key.length,26);
  b.writeUInt32LE(0x02014b50);b.writeUInt16LE(20,4);a.copy(b,6,4,30);
  e.writeUInt32LE(0x06054b50);e.writeUInt16LE(1,8);e.writeUInt16LE(1,10);
  e.writeUInt32LE(46+key.length,12);e.writeUInt32LE(30+key.length+bytes.length,16);
  return Buffer.concat([a,key,bytes,b,key,e]);
}
async function preflight(){
  await audioReady;
  assert.equal(hasSound('audio:skill/jianxiong1'),false);
  assert.equal(playCue(ability,state),false);stopVoice();
  const raw=await readFile(new URL('../web/free-resources.json',import.meta.url));
  const catalog=JSON.parse(raw);
  assert.equal(catalog.version,'free-resources/2026-12-29.2');
  assert.equal(createHash('sha256').update(raw).digest('hex'),'8dcd2ccb4116a8f6fc179c4c843b95daf682334860ce045f62a3b64f513266ce');
  const expected={tenyear:[651,2995,0],mobile:[439,2430,0],freekill:[395,16,257],
    standard:[29,147,0],standard_cards:[382,41,336],maneuvering:[202,17,186]};
  assert.deepEqual(Object.keys(catalog.sources),Object.keys(expected));
  let images=0,sounds=0,frames=0;
  for(const [source,pack] of Object.entries(catalog.sources)){
    const count=kind=>pack.entries.filter(e=>indexMatch(e.key,kind)).length;
    assert.deepEqual([count('image'),count('audio'),count('anim')],expected[source],source);
    assert.equal(count('all'),count('image')+count('audio'));
    if(source==='freekill')assert.equal(count('anim:skillinvoke'),129);
    if(!['tenyear','mobile'].includes(source))assert.equal(pack.revision,'90a199780781b774025c07bf9446c6a127375f71');
    for(const e of pack.entries){
      assert(!/(?:^|\/)(?:bgm|music|logo|symbolic|scripts?|test|fonts?)\/|(?:logo|theme|soundtrack)|\.(svg|js|qml|lua|exe|dll)$/i.test(e.path),e.path);
      assert.deepEqual(Object.keys(e).sort(),['blob','key','path']);
      if(['standard','standard_cards','maneuvering'].includes(source))
        assert(e.path.startsWith('packages/'+source+'/'));
      if(e.key.startsWith('audio:')){
        assert.equal(soundKey('resource_pak/local/'+e.path),e.key,e.path);
        assert.equal(soundKey(e.path),e.key,e.path);sounds++;
      }else{
        assert.equal(classify(e.path)?.key,e.key,e.path);
        assert.equal(classify('resource_pak/local/'+e.path)?.key,e.key,e.path);images++;
        if(e.key.startsWith('anim:'))frames++;
      }
    }
  }
  assert.deepEqual([images,sounds,frames],[2098,5646,779]);
  output.index={version:catalog.version,images,sounds,frames,sources:Object.keys(expected)};
  pass('Six pinned sources and 7744 names round-trip through local folder and overlay classifiers');
  for(const path of ['image/logo/freekill.png','image/widelogo.png','image/icon.png',
    'image/anim/damage/1.svg','image/anim/skillInvoke/drawcard/0.qml','image/card/exe.js','image/card/slash.gif'])
    assert.equal(classify(path),undefined,path);
  for(const path of ['audio/card/common/jink.mp3','audio/card/common/music.ogg','audio/system/gamestart.mp3',
    'audio/system/win.mp3','audio/system/bgm.mp3','audio/system/lose.mp3','audio/system/custom.mp3'])
    assert.equal(soundKey(path),'',path);
  assert.equal(soundKey('audio/card/common/weapon.mp3'),'audio:card/common/weapon');
  assert.equal(soundKey('audio/system/ice_damage2.wav'),'audio:system/ice_damage2');
  assert.deepEqual(cueNames({kind:'damage',actor:1,nature:'火',amount:2},state),
    ['audio:system/fire_damage2','audio:system/fire_damage','audio:system/damage2','audio:system/damage']);
  assert.deepEqual(cueNames({kind:'damage',actor:1,nature:'未知'},state),['audio:system/damage']);
  pass('Only supported action categories, no logos, executable assets or music; damage fallback follows public events');
  for(const p of ['music/x.mp3','audio/skill/../x.mp3','audio/skill/fake.js','audio/music/test.mp3',
    'bgm/audio/skill/test.wav','audio/card/theme5.ogg','audio/system/test.wav','audio/death/track.mp3.html',
    'D:/audio/skill/caocao.wav','../audio/skill/test.ogg','audio/skill/hidden/test.mp3',
    'image/audio/card/sword.wav','audio/win/音乐.mp3','audio/skill/over.wav\\x','album/audio/skill/__bgm__.wav'])
    assert.equal(soundKey(p),'',p);
  assert.equal(soundKey('extensions/tenyear/audio/skill/ty_ex__test1.mp3'),'audio:skill/ty_ex__test1');
  assert.equal(soundKey('audio/card/female/slash.ogg'),'audio:card/female/slash');
  assert(checkHeader(clickNoise(),'a.wav'));
  assert(!checkHeader(clickNoise(),'a.mp3'));
  pass('Music paths, traversal, executable suffixes and type mismatch excluded');
  assert.deepEqual(cueNames(ability,state),['audio:skill/jianxiong_caocao','audio:skill/jianxiong']);
  assert.deepEqual(cueNames(invalidDrop,state),[]);
  assert.deepEqual(cueNames(ability,{players:[{...actor,general:null}]}),[]);
  assert.deepEqual(cueNames(ability,{players:[{...actor,skills:[...actor.skills,{key:'other',name:'奸雄'}]}]}),[]);
  assert.deepEqual(cueNames({kind:'death',actor:1},state),[]);
  assert.deepEqual(cueNames({kind:'death',actor:1},{players:[{...actor,dead:true}]}),['audio:death/caocao']);
  assert.deepEqual(cueNames({kind:'result',actor:1},{...state,stage:'over',winners:[1]}),['audio:win/caocao']);
  assert.deepEqual(cueNames({kind:'result',actor:1},{...state,stage:'over',winners:[2]}),[]);
  assert.deepEqual(cueNames({kind:'response',actor:1,card:{key:'jink'}},state),['audio:card/jink']);
  assert.deepEqual(cueNames({kind:'judge',actor:1,verdict:'有利'},state),['audio:system/judgegood']);
  pass('Visible skills only, ambiguity, death, result, response and judgment matching');
}
async function fixture(){
  await mkdir(local,{recursive:true});
  const root=await mkdtemp(join(local,'voice-test-'));
  const selected=join(root,'resource_pak'), folder=join(selected,'短音测试');
  const put=async(path,buffer)=>{
    const name=join(folder,path);await mkdir(dirname(name),{recursive:true});await writeFile(name,buffer,{flag:'wx'});
  };
  await put('image/generals/caocao.png',swatch());
  await put('audio/skill/jianxiong1.wav',clickNoise());
  await put('audio/skill/jianxiong2.wav',clickNoise(.06));
  await put('audio/card/jink.wav',clickNoise());
  await put('audio/death/caocao.wav',clickNoise());
  await put('audio/win/caocao.wav',clickNoise());
  await put('audio/skill/hujia1.wav',clickNoise(15.1));
  await put('audio/skill/hujia2.wav',Buffer.alloc(80));
  await put('audio/skill/not_recognized.wav',clickNoise());
  await put('audio/skill/hujia3.wav',Buffer.alloc(2*1048576+2));
  return selected;
}
async function run(){
  const require=createRequire(import.meta.url),{chromium}=require('playwright');
  const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-sync','--no-first-run','--mute-audio']});
  output.browser=browser.version();
  try{
    const ctx=await browser.newContext({viewport:{width:1366,height:768},locale:'zh-CN',serviceWorkers:'block'});
    await ctx.route('**/*',r=>{
      const req=r.request();
      if(new URL(req.url()).origin!==base||req.resourceType()==='media'||req.method()!=='GET'){
        output.errors.push('Unexpected network/media request');return r.abort();
      }
      return r.continue();
    });
    await ctx.routeWebSocket(u=>u.origin!==wsOrigin,ws=>{output.errors.push('External socket');return ws.close();});
    await ctx.addInitScript(()=>{
      window.__noiseStarts=0;
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){window.__noiseStarts++;return start.apply(this,args);};
    });
    const p=await ctx.newPage();p.setDefaultTimeout(10000);
    p.on('pageerror',e=>output.errors.push(e.name));
    p.on('console',m=>{if(m.type()==='error')output.errors.push('Console error');});
    p.on('response',r=>{if(r.status()>=400)output.errors.push('HTTP '+r.status());});
    p.on('websocket',ws=>ws.on('framesent',({payload})=>{
      if(/\.wav|resource_pak|\.mp3|短音测试|audio:|audio\/|blob:/.test(String(payload)))output.errors.push('Audio data leaked');
    }));
    const ui=id=>p.getByTestId(id);
    const snap=async file=>{
      const sizes=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,
        document.querySelector('#local-packs').scrollWidth,document.querySelector('#local-packs').clientWidth]);
      assert(sizes[0]<=sizes[1]+1&&sizes[2]<=sizes[3]+1);
      await p.screenshot({path:join(proof,file),animations:'disabled',caret:'hide'});output.screenshots.push({file,sizes});
    };
    const load=async()=>{
      const response=await p.goto(base+'/freekill');assert.equal(response.status(),200);
      assert.match(response.headers()['content-security-policy'],/(?:^|;\s*)media-src blob:(?:;|$)/);
      await p.locator('#app[data-link="online"]').waitFor();await ui('resources').click();await ui('pack-dialog').waitFor();
    };
    const count=async n=>p.waitForFunction(n=>document.querySelectorAll('[data-testid=voice-entry]').length===n,n);
    const play=async cue=>p.evaluate(async ([cue,state])=>(await import('./voice.js')).playCue(cue,state),[cue,state]);
    const smiles=async()=>p.evaluate(()=>window.__noiseStarts);
    await load();await ui('pack-index').click();await ui('index-entry').first().waitFor();
    assert((await ui('index-summary').innerText()).includes('3646'));
    await ui('index-kind').selectOption('audio:skill');
    assert((await ui('index-counts').innerText()).includes('2411'));
    await snap('voice-index-desktop.png');
    await ui('index-pack').selectOption('mobile');
    assert((await ui('index-counts').innerText()).includes('1989'));
    await ui('index-search').fill('anda1');assert.equal(await ui('index-entry').count(),1);
    pass('Legacy tenyear and mobile counts, exact search and no automatic import');
    await ui('index-search').fill('');
    await ui('index-pack').selectOption('freekill');
    assert.equal(await ui('index-kind').inputValue(),'all');
    assert((await ui('index-summary').innerText()).includes('411'));
    const inspect=async(kind,n)=>{
      await ui('index-kind').selectOption(kind);
      assert((await ui('index-counts').innerText()).includes('/ '+n+' 项'),kind);
    };
    await inspect('ui',17);
    await inspect('audio:system',13);
    await inspect('anim',257);
    await inspect('anim:skillinvoke',129);
    const frameKeys=await ui('index-entry').evaluateAll(rows=>rows.map(node=>node.dataset.key));
    assert.deepEqual(frameKeys.slice(0,15),Array.from({length:15},(_,n)=>'anim:skillinvoke/control/'+n));
    await ui('index-more').click();assert.equal(await ui('index-entry').count(),60);
    await ui('index-search').fill('skillinvoke/offensive/0.png');
    assert.equal(await ui('index-entry').count(),1);
    assert.equal(await ui('index-entry').first().getAttribute('data-key'),'anim:skillinvoke/offensive/0');
    await ui('index-search').fill('');await ui('index-missing').click();
    assert.equal(await ui('index-missing').getAttribute('aria-pressed'),'true');
    await p.setViewportSize({width:390,height:844});await snap('voice-index-frames-mobile.png');
    await p.setViewportSize({width:1366,height:768});await ui('index-missing').click();
    await ui('index-pack').selectOption('standard');
    await inspect('image',29);await inspect('general',26);await inspect('audio:skill',122);
    await ui('index-pack').selectOption('standard_cards');
    await inspect('image',382);await inspect('anim',336);await inspect('audio:card',41);
    await ui('index-pack').selectOption('maneuvering');
    await inspect('image',202);await inspect('anim',186);await inspect('audio:card',17);
    await ui('index-search').fill('female/fire__slash.mp3');
    assert.equal(await ui('index-entry').count(),1);
    assert.equal(await smiles(),0);
    pass('Base repository and three package filters, path search, natural frame order and pagination');
    await ui('pack-pictures').click();await ui('pack-folder').setInputFiles(await fixture());
    await ui('pack-source').first().waitFor();
    await ui('pack-voice').click();await ui('voice-consent').waitFor();
    assert.equal(await ui('voice-from-pack').isVisible(),true);
    assert.equal(await ui('voice-from-pack').isEnabled(),false);
    assert.equal(await ui('voice-entry').count(),0);
    await ui('voice-consent').check();await ui('voice-from-pack').click();await count(5);
    assert((await ui('voice-notice').innerText()).includes('格式或大小不符 3'));
    assert.equal(await smiles(),0);assert.equal(await play(ability),false);
    pass('Folder opt-in, five short files, bounded size, duration, format and no autoplay');
    await ui('voice-preview').first().click();await p.waitForFunction(()=>window.__noiseStarts===1);
    await ui('voice-volume').fill('22');assert.equal(await ui('voice-volume').inputValue(),'22');
    assert.equal(await play(ability),false);
    await ui('voice-enable').click();await p.waitForFunction(()=>document.querySelector('[data-testid=voice-enable]').getAttribute('aria-pressed')==='true');
    assert.equal(await play(ability),true);await p.waitForFunction(()=>window.__noiseStarts===2);
    assert.equal(await play(invalidDrop),false);assert.equal(await smiles(),2);
    await ui('voice-stop').click();await ui('voice-enable').click();assert.equal(await play(ability),false);
    pass('Muted Chromium starts an AudioBufferSource only on explicit preview or enabled valid cue');
    await ui('voice-zip').setInputFiles({name:'增量包.zip',mimeType:'application/zip',
      buffer:stored('audio/skill/anda1.wav',clickNoise())});
    await count(6);await ui('voice-toggle').first().click();await count(5);
    await ui('voice-toggle').first().click();await count(6);
    await ui('voice-down').first().click();
    await p.waitForFunction(()=>document.querySelector('.v-layers b')?.textContent==='短音测试');
    await p.setViewportSize({width:390,height:844});await snap('voice-manager-mobile.png');
    pass('ZIP import, overlay controls and narrow viewport');
    await load();await ui('pack-voice').click();await count(6);
    assert.equal(await play(ability),false);assert.equal(await smiles(),0);
    await ui('voice-clear').click();await ui('voice-keep').click();await count(6);
    await ui('voice-clear').click();await ui('voice-clear').click();await count(0);
    await ui('pack-pictures').click();assert.equal(await ui('pack-source').count(),1);
    await load();await ui('pack-voice').click();await ui('voice-consent').waitFor();await count(0);
    pass('IndexedDB reload resets mute, cancellation, independent removal and no socket upload');
    assert.deepEqual(output.errors,[]);
  }finally{await browser.close();}
}

await preflight();
if(!process.argv.includes('--preflight')){
  await mkdir(proof,{recursive:true});
  try{await run();output.pass=true;}
  finally{await writeFile(join(proof,'voice-test.json'),JSON.stringify(output,null,2)+'\n');}
}
