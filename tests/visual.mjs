// SPDX-License-Identifier: GPL-3.0-or-later
// Quick two-screen visual checks. Interaction and assertions live in tables.mjs.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { base, wsOrigin } from './local.mjs';
import { fileURLToPath } from 'node:url';
const require=createRequire(import.meta.url), {chromium}=require('playwright');
const out=fileURLToPath(new URL('../proof/',import.meta.url));
await mkdir(out,{recursive:true});
const b=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-sync','--mute-audio']});
try {
for(const mobile of [false,true]){
 const context=await b.newContext({isMobile:mobile,hasTouch:mobile,viewport:mobile?{width:390,height:844}:{width:1440,height:900},locale:'zh-CN',serviceWorkers:'block'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await context.routeWebSocket(u=>u.origin!==wsOrigin,ws=>ws.close());
 const p=await context.newPage();p.setDefaultTimeout(6500);
 p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160));});
 p.on('pageerror',e=>console.log(e.message));
 p.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url());});
 const snap=async n=>{
   await p.waitForTimeout(285);
   await p.screenshot({path:out+n+'-'+(mobile?'mobile':'desktop')+'.png',animations:'disabled',fullPage:n==='hall'});
   console.log(n,mobile?'mobile':'desktop',await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]));
 };
 await p.goto(base);await p.locator('.signal.live').waitFor();
 for(const id of process.argv.slice(3)){
  if(id==='hall'){await snap(id);continue;}
  if(id==='ranking'){await p.locator('[data-nav=ranking]').click();await snap(id);await p.locator('[data-nav=home]').click();continue;}
  if(id==='freekill'){await p.getByTestId('open-freekill').click();await p.locator('#app[data-link="online"]').waitFor();await snap(id);await p.goto(base);continue;}
  await p.getByTestId('open-'+id).click();await p.getByTestId('submit').click();
  await p.getByTestId('start').waitFor();if(id==='campaign')await snap('waiting');
  await p.getByTestId('start').click();await p.locator('#mount>div>:first-child').first().waitFor();
  await snap(id);await p.getByTestId('leave').click();await p.locator('#sheet-body .wide').click();await p.locator('#home').waitFor();
 }
 await context.close();
}
}finally{await b.close();}
