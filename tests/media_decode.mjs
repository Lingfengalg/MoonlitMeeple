// SPDX-License-Identifier: GPL-3.0-or-later
// A private, bounded audit. No recording, uploads, external media or audio output.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {base,wsOrigin,stamp} from './local.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const root=fileURLToPath(new URL('../.local/',import.meta.url));
await mkdir(root,{recursive:true});
const out=await mkdtemp(join(root,'media-decode-'));
const report={...stamp(),pass:false,issues:[]};
console.log('Private audit',out);
const browser=await chromium.launch({headless:true,args:['--mute-audio','--disable-background-networking','--disable-sync','--no-first-run']});
try{
  report.chromium=browser.version();
  const ctx=await browser.newContext({viewport:{width:1366,height:768},serviceWorkers:'block',acceptDownloads:false,locale:'zh-CN'});
  await ctx.route(url=>url.origin!==base,r=>{report.issues.push('External request');return r.abort();});
  await ctx.routeWebSocket(url=>url.origin!==wsOrigin,ws=>{report.issues.push('External socket');return ws.close();});
  const p=await ctx.newPage();
  p.on('pageerror',err=>report.issues.push(err.name));
  p.on('console',m=>{if(m.type()==='error')report.issues.push(m.text().slice(0,120));});
  p.on('websocket',s=>s.on('framesent',({payload})=>{
    if(/audio:|_local\/|resource_pak|\.mp3|\.ttf|blob:|\.jpg/.test(String(payload)))report.issues.push('Private data sent to a room');
  }));
  const resp=await p.goto(base+'/freekill');
  assert.equal(resp.status(),200);
  await p.locator('#app[data-link="online"]').waitFor({timeout:12000});
  const manifests=await p.evaluate(async()=>{
    const pack=await import('./pack.js');await pack.ready;
    const lobbyKeys=pack.listAssets().map(item=>item.key);
    if(lobbyKeys.some(key=>!['ui:lobby','ui:owner','ui:ready'].includes(key)))throw Error('Unexpected lobby preload');
    await pack.ensureArt();
    const audio=await import('./voice.js');await audio.audioReady;
    const both=[];
    for(const [source,property,field] of [['art','images','Art'],['voice','sounds','Voice']]){
      const url='/_local/'+source+'/manifest';
      const response=await fetch(url,{headers:{['X-Moonlit-'+field]:'1'},mode:'same-origin',redirect:'error'});
      const index=await response.json();
      const all=Object.entries(index[property]);
      const found=new Map();
      let selected=0;
      for(const [key,id] of all){
        if((source==='art'?pack.asset(key):audio.hasSound(key)))selected++;
        if(!found.has(id))found.set(id,[]);
        found.get(id).push(key);
      }
      const rows=[...found];
      both.push({source,field,selected,count:all.length,verified:index.verified.length,rows});
    }
    return both;
  });
  for(const {source,field,selected,count,verified,rows} of manifests){
    const result=report[source]={count,selected,verified,unique:rows.length,passed:0,decodedKeys:0,failed:[],bytes:0};
    assert(count>0,'Supply an authorized local resource pack first');
    assert.equal(selected,count,'Browser did not map all '+source+' identifiers');
    // Sequential, small batches. Never hold a deck of decoded canvases or sounds.
    for(let offset=0;offset<rows.length;offset+=80){
      const batch=rows.slice(offset,offset+80);
      const checked=await p.evaluate(async({source,field,batch})=>{
        const ac=source==='voice'?new OfflineAudioContext(1,1,16000):null;
        const results=[];
        for(const [hash,keys] of batch){
          try{
            if(!/^[0-9a-f]{64}$/.test(hash))throw Error('id');
            const r=await fetch('/_local/'+source+'/'+hash,{mode:'same-origin',cache:'no-store',
              redirect:'error',headers:{['X-Moonlit-'+field]:'1'}});
            if(!r.ok)throw Error('status '+r.status);
            const bytes=await r.arrayBuffer(),length=bytes.byteLength;
            if(!length||length>12*1024*1024)throw Error('size');
            const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
              n=>n.toString(16).padStart(2,'0')).join('');
            if(digest!==hash)throw Error('hash');
            if(ac){
              const clip=await ac.decodeAudioData(bytes);
              if(!(clip.duration>0&&clip.duration<=15&&clip.numberOfChannels<=2))throw Error('duration/channels');
            }else{
              const image=await createImageBitmap(new Blob([bytes],{type:r.headers.get('content-type')}));
              if(!image.width||!image.height)throw Error('pixels');
              image.close();
            }
            results.push({bytes:length,n:keys.length});
          }catch(e){results.push({error:e.name+' '+e.message.slice(0,80),keys});}
        }
        return results;
      },{source,field,batch});
      for(const row of checked){
        if(row.error)result.failed.push(row);
        else{result.bytes+=row.bytes;result.passed++;result.decodedKeys+=row.n;}
      }
      if(offset%800===0||offset+80>=rows.length){
        console.log(source,result.passed,'/',rows.length,'bad',result.failed.length);
        await writeFile(join(out,'progress.json'),JSON.stringify(report,null,2)+'\n');
      }
    }
  }
  for(const k of ['art','voice'])assert.deepEqual(report[k].failed,[]);
  assert.deepEqual(report.issues,[]);
  report.pass=true;
}finally{
  await browser.close();
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
  console.log('Private decode',report.pass?'passed':'incomplete',out);
}
