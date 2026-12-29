// SPDX-License-Identifier: GPL-3.0-or-later
// No third-party artwork. Generate small, clearly artificial color swatches on demand.
// node tests/pack.mjs 8766 [--preflight]   (Node 24, existing project Playwright)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';
import { base, wsOrigin, stamp } from './local.mjs';
import roster from '../web/roster.js';
import { prepareCatalog, classify, zipEntries, inspect } from '../web/pack.js';
await prepareCatalog();

const result = {...stamp(), checks:[], screenshots:[], errors:[], pass:false, testImages:'synthetic solid swatches', privateMedia:false};
function pass(name) {result.checks.push(name); console.log('PASS',name);}
const local = fileURLToPath(new URL('../.local/', import.meta.url));
const proof = fileURLToPath(new URL(process.argv.includes('--private') ? '../.local/pack-regression/' : '../proof/', import.meta.url));
const cat = (...parts)=>Buffer.concat(parts);
function u32(n) { const b=Buffer.alloc(4); b.writeUInt32BE(n); return b; }
function block(tag,...chunks) {
  const data=cat(Buffer.from(tag),...chunks);
  return cat(u32(data.length-4),data,u32(crc32(data)));
}
function swatch(stripe=0, animated=false) {
  const w=36,h=48;
  const ihdr=block('IHDR',u32(w),u32(h),Buffer.from([8,2,0,0,0]));
  const raw=Buffer.alloc(h*(1+3*w));
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const i=y*(1+3*w)+1+3*x;
    const a=Math.abs(Math.abs(x-18)+Math.abs(y-24)-10)<2;
    const b=(x+y)%8<4;
    raw[i]=a?220:stripe?135+x:46+x;
    raw[i+1]=a?185:stripe?69+y:98+y;
    raw[i+2]=a?135:(b?95:75)+stripe*10;
  }
  return cat(Buffer.from('89504e470d0a1a0a','hex'),ihdr,animated?block('acTL',u32(2),u32(0)):Buffer.alloc(0),
    block('IDAT',deflateSync(raw)),block('IEND'));
}
function archive(files) {
  const records=[],index=[];
  let offset=0;
  for (const [path,data,method=8,corrupt=false] of files) {
    const name=Buffer.from(path), compressed=method?deflateRawSync(data):data;
    const header=Buffer.alloc(30), central=Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20,4);
    header.writeUInt16LE(2048,6); header.writeUInt16LE(method,8);
    header.writeUInt32LE(corrupt?0:crc32(data),14);header.writeUInt32LE(compressed.length,18);
    header.writeUInt32LE(data.length,22);header.writeUInt16LE(name.length,26);
    central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);
    header.copy(central,6,4,30);
    central.writeUInt32LE(offset,42);
    index.push(central,name);records.push(header,name,compressed);
    offset+=30+name.length+compressed.length;
  }
  const tail=Buffer.alloc(22),contents=cat(...index);
  tail.writeUInt32LE(0x06054b50);tail.writeUInt16LE(files.length,8);
  tail.writeUInt16LE(files.length,10);tail.writeUInt32LE(contents.length,12);
  tail.writeUInt32LE(offset,16);
  return cat(...records,contents,tail);
}
const jade=swatch(), amber=swatch(1);
const zip=archive([
  ['packages/tenyear/image/generals/ty_ex__guohuai.png',jade],
  ['packages/mobile/image/generals/mobile__test.png',amber,0],
  ['packages/standard/image/generals/bad.png',jade,8,true],
  ['image/anim/judgegood/0.png',amber],['image/anim/judgegood/2.png',jade],['image/anim/judgegood/10.png',amber],
  ['image/anim/damage/exclude.png',swatch(1,true)],['../../image/card/x.png',jade],
  ['audio/image/counter.png',jade],['image/card/evil.png',Buffer.from('not a picture')],
  ['image/card/oversize.jpg',jade],['image/skill/jianxiong.png',jade]
]);
function key(name){return classify(name)?.key;}
async function preflight(){
  assert.equal(key('resource_pak/A/packages/tenyear/image/generals/ty__godcaopi.jpg'),'general:ty__godcaopi');
  assert.equal(key('packages/mobile/image/generals/avatar/mobile__test.JPG'),'avatar:mobile__test');
  assert.equal(key('image/card/equipIcon/axe.png'),'equip:axe');
  assert.equal(key('image/card/delayedTrick/indulgence.png'),'judge:indulgence');
  assert.equal(key('image/card/card-back.png'),'ui:back');
  assert.equal(key('image/card/general/wei.png'),'frame:wei');
  assert.equal(key('image/photo/magatama/2.png'),'hp:2');
  assert.equal(key('image/kingdom/shu-magatama.png'),'kingdom:shu-magatama');
  assert.equal(key('image/anim/skillInvoke/defensive/10.png'),'anim:skillinvoke/defensive/10');
  assert.equal(key('image/photo/role/lord.png'),'role:lord');
  assert.equal(key('image/card/number/black/7.png'),'number:black/7');
  assert.equal(key('image/card/suit/heart.png'),'suit:heart');
  assert.equal(key('image/button/skill/active/normal.png'),'button:active/normal');
  for(const name of ['image/card/a.js','image/card/unknown.svg','image/generals/x.lua','audio/image/card/a.png',
    'image/card/../../a.png','G:/image/card/axe.png','image/card/evil.png.js','bad/.git/image/card/axe.png'])
    assert.equal(key(name),undefined);
  assert.equal(inspect(amber,'card.png').type,'image/png');
  for(const [data,name] of [[amber,'card.webp'],[jade,'card.jpg'],[swatch(1,true),'card.png'],
    [Buffer.from('<svg onload="test">'),'card.png'],[jade.subarray(0,60),'card.png']])
    assert.throws(()=>inspect(data,name));
  pass('Static path, type, size and animation safeguards');
  const rows=await zipEntries(new File([zip],'已解压测试.zip'));
  assert.equal(rows.length,12);
  for(const i of [0,1])assert(inspect(await rows[i].read(),rows[i].path));
  await assert.rejects(rows[2].read);
  assert.equal(key(rows[7].path),undefined);
  await assert.rejects(zipEntries(new File([jade],'invalid.zip')));
  pass('ZIP Stored + Deflate, CRC failure, traversal exclusion and malformed archive');
}
async function fixture(){
  await mkdir(local,{recursive:true});
  const dir=await mkdtemp(join(local,'pack-test-'));
  const folder=join(dir,'resource_pak'), main=join(folder,'01-色标测试'), spare=join(folder,'02-备用色标');
  const put=async(root,name,content=jade)=>{
    const file=join(root,...name.split('/'));
    await mkdir(dirname(file),{recursive:true});
    await writeFile(file,content,{flag:'wx'});
  };
  for(const g of roster.generals.filter(g=>g.pack==='standard')) await put(main,'packages/standard/image/generals/'+g.key+'.png');
  for (const c of roster.cards) await put(main,'packages/'+c.pack+'/image/card/'+c.key+'.png',amber);
  await put(main,'image/gamebg.png');
  await put(main,'image/card/card-back.png',amber);
  await put(main,'image/kingdom/wei.png');
  await put(main,'image/anim/damage/0.png');
  await put(main,'image/card/nonimage.png',Buffer.from('invalid'));
  await put(main,'image/card/unsafe.svg',Buffer.from('fixture'));
  await put(main,'image/skill/mismatch.jpg',jade);
  await put(main,'audio/image/card/private.png',jade);
  await put(spare,'packages/standard/image/generals/caocao.png',amber);
  await put(spare,'packages/standard/image/generals/avatar/caocao.png',amber);
  return folder;
}

async function run(){
  const require=createRequire(import.meta.url);
  const {chromium}=require('playwright');
  const channel=process.env.BROWSER_CHANNEL;
  assert(!channel || ['chrome','msedge'].includes(channel));
  const folder=await fixture();
  const browser=await chromium.launch({headless:true,channel:channel||undefined,
    args:['--disable-background-networking','--disable-sync','--no-first-run','--mute-audio']});
  result.browser=browser.version();
  const setup=async()=>{
    const context=await browser.newContext({viewport:{width:1366,height:768},serviceWorkers:'block',
      acceptDownloads:false,locale:'zh-CN',reducedMotion:'reduce'});
    await context.route('**/*',route=>{
      const r=route.request();
      if(new URL(r.url()).origin!==base || r.resourceType()==='media' || r.method()!=='GET') {
        result.errors.push('Unexpected request');return route.abort();
      }
      return route.continue();
    });
    await context.routeWebSocket(url=>url.origin!==wsOrigin,s=>{result.errors.push('Unexpected socket');return s.close();});
    return context;
  };
  let sent=0;
  const open=async(ctx)=>{
    const page=await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>result.errors.push('JavaScript '+e.name));
    page.on('response',r=>{if(r.status()>=400) result.errors.push('HTTP '+r.status());});
    page.on('console',m=>{if(m.type()==='error') result.errors.push('Console error');});
    page.on('websocket',ws=>ws.on('framesent',({payload})=>{
      sent++;
      if (/blob:|测试图|色标|resource_pak|image\/(?:anim|generals|card)|\.png|\.jpg/.test(String(payload))) result.errors.push('File data leaked');
    }));
    const response=await page.goto(base+'/freekill',{waitUntil:'domcontentloaded'});
    assert.equal(response.status(),200);
    assert(response.headers()['content-security-policy'].includes("img-src 'self' blob:"));
    await page.locator('#app[data-link="online"]').waitFor();
    return page;
  };
  const shot=async(page,file)=>{
    const layout=await page.evaluate(()=>({client:innerWidth,document:document.documentElement.scrollWidth,
      dialog:document.querySelector('#local-packs')?.scrollWidth,
      available:document.querySelector('#local-packs')?.clientWidth}));
    assert(layout.document<=layout.client+1);
    if(layout.dialog)assert(layout.dialog<=layout.available+1);
    await page.screenshot({path:join(proof,file),animations:'disabled',caret:'hide'});
    result.screenshots.push({file,layout});
  };
  try {
    const ctx=await setup();
    const page=await open(ctx);
    const ui=id=>page.getByTestId(id);
    const active=async()=>page.evaluate(async()=>{
      const art=await import('./pack.js');
      const order=art.frames('judgegood').map(url=>art.listAssets('anim:judgegood/').find(x=>x.url===url)?.key);
      return {layers:art.packInfo().length,source:art.listAssets('general:caocao').find(x=>x.key==='general:caocao')?.path,
        order,keys:art.listAssets().map(x=>x.key)};
    });
    const waitCount=n=>page.waitForFunction(n=>document.querySelectorAll('[data-testid="pack-source"]').length===n &&
       !document.getElementById('local-packs')?.hasAttribute('aria-busy'),n);
    await ui('resources').click();
    await ui('pack-dialog').waitFor();
    assert.equal((await active()).layers,0);
    await ui('pack-folder').setInputFiles(folder);
    await waitCount(2);
    const record=await active();
    assert(record.source.includes('01-'));
    assert(!record.keys.includes('card:private'));
    assert.equal(await ui('pack-kind-generals').getAttribute('data-covered'),String(roster.generals.filter(x=>x.pack==='standard').length));
    assert.equal(await ui('pack-kind-cards').getAttribute('data-covered'),String(roster.cards.length));
    assert((await ui('pack-notice').innerText()).includes('拒绝 2'));
    const partial=await page.evaluate(async()=>{
      const {portrait}=await import('./art.js');
      const {default:all}=await import('./rosters.js');
      const {classify}=await import('./pack.js');
      const who=all.generals.find(g=>g.pack==='m_yj_ex');
      const rendering=portrait(who);
      return {layers:rendering.querySelectorAll('use[href^="./warriors.svg#"]').length,
        variant:rendering.dataset.art, correct:classify('packages/mobile/image/generals/'+who.key+'.jpg').rank,
        wrong:classify('packages/tenyear/image/generals/'+who.key+'.jpg')?.rank||0};
    });
    console.log('partial-pack',partial);
    assert(partial.layers>=3,'Missing images must retain the v0.2 layered fallback');
    assert.equal(partial.variant,'fallback');
    assert(partial.correct>partial.wrong,'Prioritize the actual mobile extension');
    pass('Partial coverage keeps layered portraits and mobile extension priority');
    await shot(page,'pack-test-desktop.png');
    pass('Folder overlays, language-neutral IDs, exact coverage, rejected media');
    await ui('pack-lower').first().click();
    await page.waitForFunction(()=>document.querySelector('.pack-layer b')?.textContent.startsWith('02'));
    assert((await active()).source.includes('02-'));
    await ui('pack-toggle').first().click();
    await page.waitForFunction(()=>document.querySelector('.pack-layer')?.classList.contains('off'));
    assert((await active()).source.includes('01-'));
    await ui('pack-zip').setInputFiles({name:'原包测试.zip',mimeType:'application/zip',buffer:zip});
    await waitCount(3);
    const loaded=await active();
    assert.deepEqual(loaded.order,['anim:judgegood/0','anim:judgegood/2','anim:judgegood/10']);
    for(const key of ['general:ty_ex__guohuai','general:mobile__test','skill:jianxiong']) assert(loaded.keys.includes(key));
    for(const key of ['general:bad','card:x','card:evil','anim:damage/exclude','card:oversize']) assert(!loaded.keys.includes(key));
    await ui('pack-zip').setInputFiles({name:'坏包.zip',mimeType:'application/zip',buffer:jade});
    await page.waitForFunction(()=>document.querySelector('.pack-notice').textContent.includes('损坏'));
    assert.deepEqual(await active(),loaded);
    pass('Higher layer override and disable, ZIP per-file rejection, natural frame order and atomic import');
    await ui('pack-search').fill('ty_ex__guohuai');
    await ui('pack-entry').first().waitFor();
    await ui('pack-missing').click();
    assert.equal(await ui('pack-entry').count(),0);
    await ui('pack-missing').click();
    await ui('pack-search').fill('');
    await page.setViewportSize({width:390,height:844});
    await ui('pack-kind-cards').click();
    await shot(page,'pack-test-mobile.png');
    await ui('pack-close').click();
    await page.reload();
    await page.locator('html.pack-enabled').waitFor({state:'attached'});
    assert.deepEqual(await active(),loaded);
    await ui('catalog').click(); await ui('catalog-dialog').waitFor();
    await ui('catalog-search').fill('caocao');
    const entry=page.locator('[data-testid="catalog-item"][data-key="caocao"]');
    await entry.waitFor();
    await entry.locator('img[data-asset="general:caocao"]').waitFor();
    await ui('catalog-cards').click();
    await ui('catalog-search').fill('slash');
    await page.locator('[data-testid="catalog-item"][data-key="slash"] img[data-asset="card:slash"]').waitFor();
    await ui('catalog-close').click();
    const privateCtx=await setup(), isolated=await open(privateCtx);
    await isolated.getByTestId('resources').click();await isolated.getByTestId('pack-dialog').waitFor();
    assert.equal(await isolated.getByTestId('pack-source').count(),0);await privateCtx.close();
    assert.equal(sent,0);
    pass('Mobile catalog, reload persistence, missing filter, separate private profile, no game messages');
    const peer=await open(ctx);
    await peer.locator('html.pack-enabled').waitFor({state:'attached'});
    await page.setViewportSize({width:1366,height:768});
    await ui('nickname').fill('图像校验');await ui('size').selectOption('2');
    await ui('selection').selectOption('free');await ui('create').click();
    await ui('start').click();await ui('pick-general').click();
    await ui('catalog-search').fill('caocao');
    await entry.click();await ui('catalog-pick').click();
    await page.locator('[data-testid="general"][aria-pressed="true"] img[data-asset="general:caocao"]').waitFor();
    await page.locator('[data-testid="confirm"]:enabled').first().click();
    await ui('hand-card').first().waitFor();
    await page.waitForFunction(()=>{
      const cards=[...document.querySelectorAll('[data-testid="hand-card"]')];
      const portrait=document.querySelector('.self .pack-portrait');
      return portrait?.naturalWidth && cards.length && cards.every(c=>c.querySelector('.pack-card')?.naturalWidth);
    });
    await page.locator('.skill img[data-asset="skill:jianxiong"]').first().waitFor({state:'attached'});
    pass('Actual FreeKill draft, own portrait, skill icon and initial hand use original local bytes');
    await peer.getByTestId('resources').click();
    await peer.getByTestId('pack-clear').click();await peer.getByTestId('pack-nevermind').click();
    assert.equal(await peer.getByTestId('pack-source').count(),3);
    await peer.getByTestId('pack-clear').click();await peer.getByTestId('pack-clear').click();
    await page.waitForFunction(()=>!document.documentElement.classList.contains('pack-enabled'));
    assert.equal((await active()).layers,0);
    assert.equal(await page.locator('.hand .pack-card').count(),0);
    assert(await ui('hand-card').count()>0);
    pass('Cancel clear and erase across tabs without leaving the game');
    assert.deepEqual(result.errors,[]);
  } finally { await browser.close(); }
}

await preflight();
if(!process.argv.includes('--preflight')) {
  await mkdir(proof,{recursive:true});
  try { await run(); result.pass=true; }
  finally { await writeFile(join(proof,'pack-test.json'),JSON.stringify(result,null,2)+'\n'); }
}
