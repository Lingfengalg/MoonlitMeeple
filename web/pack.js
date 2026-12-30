// SPDX-License-Identifier: GPL-3.0-or-later
// Explicit browser imports override the owner's local, read-only art directory.
import {readMount,mergeMount,markBroken,mountStats,portraitSource,portraitCoverage} from './local-art.js';


const MiB = 1024*1024;
const limits = {entry:12*MiB, total:384*MiB, files:6000, names:50000, pixels:16*1024*1024};
const supported = /\.(?:png|jpe?g|webp)$/i;
const order = new Intl.Collator('zh-CN', {numeric:true, sensitivity:'base'});
const safePath = p => p && p.length<=720 && p.split('/').length<=24 &&
  !/[:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(p) &&
  p.split('/').every(x=>x && !x.startsWith('.') && x.length<=200 && !/[ .]$/.test(x));
const lower = s => String(s||'').normalize('NFC').toLowerCase();
const valid = (ok, reason='图片损坏或格式不符') => { if (!ok) throw new Error(reason); };
const audioFolders = /^(?:audio|sound|sounds|music|voice|voices|sfx|bgm|bgms|script|scripts|node_modules|fonts?|__macosx)$/i;
const byName = new Map(), known = new Map();
let rosterPromise, mobilePacks=new Set(), allHeroes=[];
export function prepareCatalog() {
  if (!rosterPromise) rosterPromise = import('./rosters.js').then(({default:roster})=>{
    mobilePacks=new Set(roster.mobile);
    allHeroes=roster.generals;
    for (const [type,entries] of [['general',roster.generals],['card',roster.cards]]) {
      for (const item of entries) {
        const name=type+':'+lower(item.name), key=type+':'+lower(item.key);
        known.set(key, item);
        byName.set(name, byName.has(name)?null:key);
      }
    }
    const uniqueSkills = new Map(roster.generals.flatMap(g=>g.skills.map(s=>[s.key,s])));
    return categoriesFor(roster,uniqueSkills);
  }).catch(error=>{rosterPromise=null;throw error;});
  return rosterPromise;
}
const kindMap = {
  generals:'general',general:'general',avatar:'avatar',avatars:'avatar',
  cards:'card',card:'card',skills:'skill',skill:'skill',skillicon:'skill',
  king:'kingdom',kingdom:'kingdom',equipicon:'equip',delayedtrick:'judge',
  suit:'suit',role:'role',death:'death',magatama:'hp',state:'state',mark:'mark'
};
const deskSkins={
  "selfarea/choice-button": "take",
  "selfarea/choice-button-gray": "take-muted",
  "selfarea/choice-button-end": "pass",
  "selfarea/choice-button-end-gray": "pass-muted",
  "selfarea/self-equip-slot": "slot",
  "selfarea/self-equip-item": "fitted",
  "selfarea/dashboard-equip": "kit",
  "photo/frame/self/bronze": "seat",
  "photo/frame/others/bronze": "guest",
  "system/topbg": "head",
  "popup/skill-bg": "skill-name"
};
const specials = new Map(Object.entries({
  'background':'ui:lobby','gamebg':'ui:game','table':'ui:game',
  'card/card-back':'ui:back','card/unknown':'ui:unknown','card/chosen':'ui:chosen',
  'card/general/border':'ui:border','card/general/card-back':'ui:generalback',
  'photo/chain':'ui:chain','photo/handcard':'ui:hand','photo/faceturned':'ui:turned',
  'photo/owner':'ui:owner','photo/ready':'ui:ready','photo/notready':'ui:notready',
  'photo/equipbg':'ui:equipbg','photo/disable':'ui:disable',
  'photo/control/timebar':'ui:timebar','photo/control/timebar_bg':'ui:timebarbg'
}));
function identify(path) {
  const p=lower(path).replace(supported,'');
  if (specials.has(p)) return specials.get(p);
  const a=p.split('/'), f=a.pop(), dir=a.join('/');
  if (!f || f.length>128 || !/^[\p{L}\p{N}_@#&!+\-. ]+$/u.test(f)) return '';
  if (/^(?:combo|heal|mvp|rampage|rescue|violence)$/.test(dir)&&/^[a-z0-9_-]{1,72}$/.test(f))
    return 'mobilefx:'+dir+'/'+f;
  if (dir==='photo/kingdom/icon'&&/^(god|jin|qun|shu|unknown|wei|west|wild|wu)$/.test(f)) return 'kingdom:'+f;
  if (/^selfarea\/skill\/(normal|compulsory|frequent|limited|wake|switch)$/.test(dir)&&
      /^[12]-(normal|hover|disabled|down|down-hover)$/.test(f)) return 'skillbtn:'+a.at(-1)+'/'+f;
  if (dir==='mark'&&/^@(limit-used|limit|quest-used|quest|switch-yin|switch|wake)$/.test(f))
    return 'skillmark:'+f.slice(1);
  if (dir==='generals/dual') return 'dual:'+f;
  if (dir==='personalmark/qianlong') return 'mark:qianlong/'+f;
  if (dir==='card/suit') return 'suit:'+f;
  if (dir==='card/general') return f.endsWith('-magatama')?'kingdom:'+f:'frame:'+f;
  if (dir==='photo/back') return 'photo:'+f;
  if (dir==='photo/skill') return 'status:'+f;
  if (/^card\/number\/(black|red)$/.test(dir)) return 'number:'+a.at(-1)+'/'+f;
  if (/^button\/skill(\/(active|prelight))?$/.test(dir)) return 'button:'+p.slice(13);
  if (/^(?:anim|animation|animations|effects?)\//.test(p)) return 'anim:'+p.slice(p.indexOf('/')+1);
  if (dir==='generals/avatar'||dir==='general/avatar') return 'avatar:'+f;
  if (dir==='card/equipicon') return 'equip:'+f;
  if (dir==='card/delayedtrick') return 'judge:'+f;
  if (dir==='photo/role') return 'role:'+f;
  if (dir==='photo/death') return 'death:'+f;
  if (dir==='photo/magatama') return 'hp:'+f;
  if (dir==='photo/state') return 'state:'+f;
  if (dir==='skill/icon'||dir==='skills/icon') return 'skill:'+f;
  if (Object.hasOwn(kindMap,dir)) {
    const key=kindMap[dir]+':'+f;
    return known.has(key)?key:byName.has(key)?byName.get(key)||'':key;
  }
  return '';
}

// Resolve a resource_pak overlay, an installed packages/<name>/image tree, an
// isolated extension or an image subtree. Never turn a file name into a URL.
export function classify(path) {
  if (!supported.test(path) || !safePath(path)) return;
  const parts=path.split('/'), names=parts.map(lower);
  if (parts.some(s=>audioFolders.test(s))) return;
  const rp=names.lastIndexOf('resource_pak');
  const pk=names.lastIndexOf('packages');
  let img=names.lastIndexOf('image');
  if (img<0) img=names.lastIndexOf('images');
  const local=rp!==-1 && rp+2<parts.length;
  const start=img>=0?img+1:local?rp+2:0;
  const root=local?parts[rp+1]:parts[0];
  const pkg=pk>=0?names[pk+1]:(img>0?names[img-1]:'');
  const after=names.slice(start);
  const isLocale=x=>/^(?:zh(?:[-_](?:cn|tw|hk|hans|hant))?|en(?:[-_]us)?|ja(?:[-_]jp)?|ko(?:[-_]kr)?)$/.test(x);
  const lang=after.length>2&&isLocale(after[0])?after.shift():names.slice(0,start).findLast(isLocale);
  const language=lang?(/^zh(?:[-_](?:cn|hans))?$/.test(lang)?1:2):0;
  const paths=[after.join('/')];
  if (img<0 && !local && parts.length>1) paths.push(names.slice(1).join('/'));
  let key='';
  for (const p of paths) if ((key=identify(p))) break;
  if(!key&&pkg==='lunarltk-qsgs-ui'&&after.at(-1)?.endsWith('.png')){
    const path=after.join('/').slice(0,-4);
    if(Object.hasOwn(deskSkins,path))key='desk:'+deskSkins[path];
  }
  if (!key) return;
  const right=known.get(key.replace(/^(?:avatar|dual):/,'general:'))?.pack||'';
  const owner=mobilePacks.has(right)?'mobile':right.startsWith('tenyear_')?'tenyear':right;
  if (owner && /^(general|avatar|dual):/.test(key) &&
      /^(mobile|tenyear|standard|standard_cards|maneuvering)$/.test(pkg) && pkg!==owner)return;
  const rank=pkg===right||pkg===owner?3:(pkg==='mobile'||pkg==='tenyear')?2:1;
  return {name:root.slice(0,80), group:(local?'overlay:':'base:')+lower(root), local, key, rank, language};
}

const crcTable=Uint32Array.from({length:256},(_,c)=>{
  for (let i=0;i<8;i++) c=(c>>>1)^((c&1)?0xedb88320:0);
  return c>>>0;
});
function checksum(bytes) {
  let c=0xffffffff;
  for (let i=0;i<bytes.length;i++) c=(c>>>8)^crcTable[(c^bytes[i])&255];
  return (c^0xffffffff)>>>0;
}
const viewOf = async (file,offset,length) => {
  valid(offset>=0 && length>=0 && offset+length<=file.size,'压缩包目录不完整');
  return new DataView(await file.slice(offset,offset+length).arrayBuffer());
};
async function member(file,item) {
  const v=await viewOf(file,item.offset,30);
  valid(v.getUint32(0,true)===0x04034b50 && v.getUint16(8,true)===item.method &&
    !(v.getUint16(6,true)&1) && v.getUint16(26,true)===item.nameBytes.length);
  const start=item.offset+30+v.getUint16(26,true)+v.getUint16(28,true);
  const name=new Uint8Array((await viewOf(file,item.offset+30,item.nameBytes.length)).buffer);
  valid(item.nameBytes.every((v,i)=>v===name[i]) && start+item.zsize<=item.end);
  let blob=file.slice(start,start+item.zsize);
  if (item.method===8) {
    const reader=blob.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const parts=[];
    let got=0;
    try {
      for (;;) {
        const {value,done}=await reader.read();
        if (done) break;
        got+=value.byteLength;
        valid(got<=item.size && got<=limits.entry);
        parts.push(value);
      }
    } finally { await reader.cancel().catch(()=>{}); }
    blob=new Blob(parts);
  }
  valid(blob.size===item.size);
  const bytes=new Uint8Array(await blob.arrayBuffer());
  valid(checksum(bytes)===item.crc);
  return bytes;
}

export async function zipEntries(file) {
  valid(file.size>=22 && file.size<=2**31,'请选择小于 2 GB 的普通 ZIP，或先解压后选取图片目录。');
  const tail=await viewOf(file,Math.max(0,file.size-65557),Math.min(file.size,65557));
  let p=tail.byteLength-22;
  while (p>=0 && (tail.getUint32(p,true)!==0x06054b50 ||
    p+22+tail.getUint16(p+20,true)!==tail.byteLength)) p--;
  valid(p>=0 && tail.getUint32(p+4,true)===0,'不支持分卷 ZIP 或损坏的压缩包。');
  const count=tail.getUint16(p+10,true), size=tail.getUint32(p+12,true), start=tail.getUint32(p+16,true);
  valid(count===tail.getUint16(p+8,true) && count<=limits.names && size<=16*MiB &&
    start+size<=file.size-tail.byteLength+p,'压缩包过大或目录异常，请单独选择图片目录。');
  const toc=await viewOf(file,start,size);
  const utf=new TextDecoder('utf-8',{fatal:true});
  const rows=[];
  const root=file.name.replace(/\.zip$/i,'').replace(/[\/\\:]/g,'_');
  let at=0;
  for(let i=0;i<count;i++){
    valid(at+46<=size && toc.getUint32(at,true)===0x02014b50,'压缩包目录格式不支持');
    const flags=toc.getUint16(at+8,true),method=toc.getUint16(at+10,true);
    const zsize=toc.getUint32(at+20,true),bytes=toc.getUint32(at+24,true);
    const length=toc.getUint16(at+28,true), offset=toc.getUint32(at+42,true);
    const next=at+46+length+toc.getUint16(at+30,true)+toc.getUint16(at+32,true);
    valid(next<=size,'压缩包条目已损坏');
    if (length>0 && length<=1360) {
      const nameBytes=new Uint8Array(toc.buffer,at+46,length);
      let name='';
      try { name=utf.decode(nameBytes); }
      catch { if (!(flags&2048)) name=new TextDecoder('gb18030').decode(nameBytes); }
      name=name.replaceAll('\\','/');
      if (name && !name.endsWith('/')) {
        const path=root+'/'+name;
        const item={nameBytes,method,zsize,size:bytes,offset,end:start,crc:toc.getUint32(at+16,true)};
        const forbidden=(flags&1)||![0,8].includes(method)||zsize>limits.entry+65536||
          (toc.getUint32(at+38,true)>>>28)===10;
        rows.push({path,size:bytes,read:forbidden?null:()=>member(file,item)});
      }
    }
    at=next;
  }
  return rows;
}

export function inspect(bytes,path) {
  const len=bytes.length, v=new DataView(bytes.buffer,bytes.byteOffset,len);
  const text=(i,n)=>String.fromCharCode(...bytes.subarray(i,i+n));
  let w=0,h=0,type='';
  valid(len>=16);
  if (/\.png$/i.test(path)) {
    valid(v.getUint32(0)===0x89504e47 && v.getUint32(4)===0x0d0a1a0a &&
      v.getUint32(8)===13 && text(12,4)==='IHDR');
    w=v.getUint32(16); h=v.getUint32(20);
    let i=8,end=false;
    while (i+12<=len) {
      const n=v.getUint32(i), k=text(i+4,4);
      valid(n<=len-i-12 && k!=='acTL' && k!=='fcTL' && k!=='fdAT');
      valid(checksum(bytes.subarray(i+4,i+8+n))===v.getUint32(i+8+n));
      i+=12+n;
      if (k==='IEND'){end=true;break;}
    }
    valid(end && i===len); type='image/png';
  } else if (/\.jpe?g$/i.test(path)) {
    valid(v.getUint16(0)===0xffd8 && v.getUint16(len-2)===0xffd9);
    let i=2;
    while(i+4<len) {
      valid(bytes[i++]===255);
      while(bytes[i]===255) i++;
      const marker=bytes[i++], n=v.getUint16(i);
      valid(n>=2 && i+n<=len);
      if ([192,193,194].includes(marker)) { h=v.getUint16(i+3); w=v.getUint16(i+5);break; }
      i+=n;
    }
    type='image/jpeg';
  } else {
    valid(/\.webp$/i.test(path) && text(0,4)==='RIFF' && text(8,4)==='WEBP' &&
      v.getUint32(4,true)+8===len);
    let i=12;
    while (i+8<=len) {
      const name=text(i,4), n=v.getUint32(i+4,true), at=i+8;
      valid(at+n<=len && name!=='ANIM' && name!=='ANMF');
      if (name==='VP8X') {valid(!(bytes[at]&2)); w=(v.getUint32(at+4,true)&0xffffff)+1; h=(v.getUint32(at+6,true)>>>8)+1;}
      if (name==='VP8 ') {valid(text(at+3,3)==='\x9d\x01\x2a');w=v.getUint16(at+6,true)&0x3fff;h=v.getUint16(at+8,true)&0x3fff;}
      if (name==='VP8L') {valid(bytes[at]===47);const x=v.getUint32(at+1,true);w=1+(x&16383);h=1+((x>>>14)&16383);}
      if (w && h) valid(w*h<=limits.pixels);
      i=at+n+(n&1);
    }
    valid(i===len); type='image/webp';
  }
  valid(w>0 && h>0 && w<=8192 && h<=8192 && w*h<=limits.pixels);
  return new Blob([bytes],{type});
}
async function checkedImage(row) {
  valid(row.read && row.size>0 && row.size<=limits.entry);
  const bytes=await row.read();
  valid(bytes.length===row.size);
  const blob=inspect(bytes,row.path);
  if (typeof createImageBitmap==='function') {
    const bitmap=await createImageBitmap(blob);
    bitmap.close();
  } else {
    const tmp=new Image();
    tmp.src=URL.createObjectURL(blob);
    try { await tmp.decode(); } finally { URL.revokeObjectURL(tmp.src); }
  }
  return blob;
}
async function readPictures(rows, progress, signal) {
  valid(rows.length<=limits.names,'一次最多查看 5 万个文件名，请改选具体扩展。');
  const groups=new Map();
  const chosen=[];
  let bytes=0,invalid=0,duplicate=0;
  for (const row of rows) {
    const info=classify(row.path);
    if (!info) continue;
    if (!row.read || !row.size || row.size>limits.entry){ invalid++;continue; }
    bytes+=row.size;
    chosen.push({...row,...info});
  }
  valid(chosen.length<=limits.files && bytes<=limits.total,'请分开选择资源包，图片总量上限 384 MiB，最多 6000 张。');
  valid(chosen.length,'未找到对应图片。请选择含 image/generals、image/card 或 image/anim 的目录。');
  let done=0;
  for (const item of chosen) {
    if (signal.aborted) throw new Error('已取消导入。');
    if (done%12===0) progress(done,chosen.length);
    done++;
    let blob;
    try { blob=await checkedImage(item); }
    catch { invalid++; continue; }
    if (!groups.has(item.group)) groups.set(item.group,{
      id:crypto.randomUUID(), name:item.name, local:item.local, enabled:true, map:new Map()
    });
    const map=groups.get(item.group).map;
    const current=map.get(item.key);
    if (current) {
      duplicate++;
      if (current.language<item.language || (current.language===item.language &&
          (current.rank>item.rank || (current.rank===item.rank &&
          order.compare(current.path,item.path)<=0)))) continue;
    }
    map.set(item.key,{key:item.key,path:item.path,rank:item.rank,language:item.language,blob});
  }
  valid(groups.size>0,'未导入图片。请检查文件格式、解压密码或损坏的图像。');
  const imported=[...groups.values()].sort((a,b)=>Number(b.local)-Number(a.local)||order.compare(a.name,b.name))
    .map(({map,...g})=>({...g,entries:[...map.values()]}));
  return {imported,invalid,duplicate,skipped:rows.length-chosen.length};
}

let packs=[], active=new Map(), storage=true, revision='', startupIssue='';
let channel, soundSelection=null;
// Keep file handles only. Never open a sound from the picture importer.
export function takeSoundSelection(){
  const value=soundSelection;
  soundSelection=null;
  return value;
}
const weights = rows=>rows.reduce((a,b)=>a+b.entries.reduce((n,e)=>n+e.blob.size,0),0);
function readStore(next,base) {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('jiangyue-local-art',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('files');
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('请关闭其他旧版牌桌并重试。'));
    request.onsuccess=()=>{
      const db=request.result;
      const tx=db.transaction('files',next?'readwrite':'readonly');
      const store=tx.objectStore('files');
      const result=store.get('current');
      let value,conflict=false;
      result.onsuccess=()=>{
        value=result.result||{revision:'',packs:[]};
        if (next) {
          if (value.revision!==base) { conflict=true; tx.abort(); return; }
          value={revision:crypto.randomUUID(),packs:next};
          store.put(value,'current');
        }
      };
      tx.oncomplete=()=>{db.close();resolve(value);};
      tx.onabort=()=>{db.close();reject(conflict?new Error('另一个窗口刚更新了资源，已重新载入。请重试。'):tx.error);};
    };
  });
}

export const asset = key=>active.get(lower(key))?.url||'';
const frameCache=new Map(), blobByItem=new WeakMap();
export const listAssets=(prefix='')=>{
  const query=lower(prefix),out=[];
  for(const e of active.values())if(e.key.startsWith(query))out.push({...e});
  return out;
};
export const frames=name=>{
  const prefix='anim:'+lower(name).replace(/^\/+|\/+$/g,'')+'/';
  let result=frameCache.get(prefix);
  if(!result){
    result=listAssets(prefix).sort((a,b)=>order.compare(a.key,b.key)).map(e=>e.url);
    if(result.length&&frameCache.size<256)frameCache.set(prefix,result);
  }
  return result.slice();
};
export const packInfo = ()=>packs.map(({id,name,enabled,entries})=>({id,name,enabled,images:entries.length}));
export const packKey = (kind,who)=>who?.key?kind+':'+lower(who.key):byName.get(kind+':'+lower(who?.name))||'';
const hosted=typeof location!=='undefined' && location.protocol==='https:';
const mountedLabel=hosted?'会馆目录':'本机目录';
export const packStatus = ()=>hosted?'会馆资源':'本机资源';
let repaintPending=false;
// A renderer can replace a card while its request is in flight. A late error
// from that node must not retire the same art used by its replacement.
const retrying=new Map();
function currentImage(img,url){
  return img.isConnected && asset(img.dataset.asset)===url && img.getAttribute('src')===url;
}
function retryImage(img,url){
  if(!currentImage(img,url))return;
  if(!url.startsWith('/_local/art/'))return rejectedImage(img,url);
  img.style.visibility='hidden';
  let group=retrying.get(url);
  if(!group){
    group=new Set();
    retrying.set(url,group);
    // One delayed attempt per live node. Stagger different objects and give
    // the browser a chance to coalesce identical URLs across card views.
    setTimeout(()=>{
      retrying.delete(url);
      for(const node of group){
        if(!currentImage(node,url))continue;
        node.addEventListener('load',()=>{node.style.visibility='';},{once:true});
        node.addEventListener('error',()=>{
          if(currentImage(node,url))rejectedImage(node,url);
        },{once:true});
        node.src=url;
      }
    },650+Math.min(retrying.size-1,40)*65);
  }
  group.add(img);
}
function rejectedImage(img,url) {
  img.hidden=true;
  if(!markBroken(url)||repaintPending)return;
  repaintPending=true;
  requestAnimationFrame(()=>{repaintPending=false;activate(packs);});
}
export const originOf=key=>{
  const item=active.get(lower(key));
  return !item?'':item.mounted?(item.verified?'原包已核对':mountedLabel):'浏览器导入';
};
export function bitmap(key,cls='',fallback=null,thumbnail=false){
  const url=asset(key);
  if (!url) return fallback;
  const img=document.createElement('img');
  img.alt=''; img.className='pack-bitmap '+cls;
  img.decoding='async'; img.draggable=false;
  img.dataset.asset=lower(key);
  img.dataset.origin=originOf(key);
  if(key.startsWith('card:')&&active.get(lower(key))?.verified)img.dataset.printed='true';
  img.dataset.art=key.startsWith('avatar:')?'avatar':key.startsWith('dual:')?'dual':'picture';
  if(thumbnail||cls.includes('pack-thumb')){img.loading='lazy';img.fetchPriority='low';}
  img.addEventListener('error',()=>retryImage(img,url),{once:true});
  img.src=url;
  return img;
}

// Keep data-asset tied to bytes. data-requested-asset identifies the actual
// player for display only; the engine and input handlers retain their IDs.
export function portraitBitmap(key,cls,small=false,thumbnail=false){
  const source=portraitSource(key,asset,small);
  if(!source)return null;
  const img=bitmap(source.key,cls,null,thumbnail);
  if(source.art==='alternate'){
    img.dataset.art=source.art;
    img.dataset.requestedAsset=key;
    img.dataset.edition=source.name;
    img.dataset.origin='同人物其他版本 · '+source.name+' · '+img.dataset.origin;
    img.alt='同人物其他版本 · '+source.name;
    img.title=img.dataset.origin+' · '+source.key;
  }
  return img;
}

const styles={
  ...Object.fromEntries(Object.values(deskSkins).map(k=>['desk:'+k,'desk-'+k])),
  'ui:lobby':'lobby','ui:game':'game','ui:back':'back','ui:generalback':'generalback',
  'ui:timebar':'timebar','ui:equipbg':'equip','button:active/normal':'skill',
  'button:active/pressed':'pressed','button:active/disabled':'disabled'
};
function activate(rows) {
  const old=active, kept=new Set();
  frameCache.clear();
  active=new Map();
  packs=rows;
  for (const row of rows) if (row.enabled) {
    for (const {key,path,blob} of row.entries) {
      if (active.has(key) || !(blob instanceof Blob) || !/^image\/(png|jpeg|webp)$/.test(blob.type)) continue;
      const prior=old.get(key);
      const same=prior&&blobByItem.get(prior)===blob;
      const url=same?prior.url:URL.createObjectURL(blob);
      if(same)kept.add(url);
      const record={key,path,url,pack:row.id};
      blobByItem.set(record,blob);
      active.set(key,record);
    }
  }
  mergeMount(active);
  const html=document.documentElement;
  for(const [key,prop] of Object.entries(styles)) {
    html.classList.toggle('pack-has-'+prop,!!asset(key));
    if(asset(key)) html.style.setProperty('--pack-'+prop,'url("'+asset(key)+'")');
    else html.style.removeProperty('--pack-'+prop);
  }
  html.classList.toggle('pack-enabled',active.size>0);
  window.dispatchEvent(new Event('jiangyue-art-changed'));
  if (old.size) setTimeout(()=>{ for(const e of old.values()) if(!e.mounted&&!kept.has(e.url))URL.revokeObjectURL(e.url); },1800);
}
const updateFromDisk=async()=>{
  const saved=await readStore();
  if (saved.packs?.length) await prepareCatalog();
  if (saved.revision!==revision) {revision=saved.revision;activate(saved.packs);}
};
let allMounted=false, mountWork;
async function refreshMount(rescan=false,initial=false,lobby=false) {
  const partial=await readMount(rescan,lobby);
  allMounted=!partial;
  window.dispatchEvent(new CustomEvent('jiangyue-pack-refreshed',{detail:{initial}}));
  if(mountStats().count || document.documentElement.classList.contains('pack-enabled'))activate(packs);
}
export const ready=(async()=>{
  if(typeof window==='undefined')return;
  window.addEventListener('pagehide',()=>{soundSelection=null;});
  const fromMount=refreshMount(false,true,true).catch(e=>{startupIssue=e.message;});
  try{
    if(localStorage.getItem('jiangyue.local-font.v1'))
      import('./local-fonts.js').then(m=>m.restoreFont()).catch(()=>{});
  }catch{ /* Local font preferences are optional in private mode. */ }
  try {
    await updateFromDisk();
    if(typeof BroadcastChannel==='function') {
      channel=new BroadcastChannel('jiangyue-local-art');
      channel.onmessage=e=>(e.data==='mount'?refreshMount():updateFromDisk()).catch(()=>{});
    }
  } catch {storage=false;startupIssue='浏览器不能保存图片。本机目录仍可独立使用。';}
  await fromMount;
})();

// Full inventory is fetched once when the player actually needs it. Game
// packets, reconnects and rendering never wait on an HTTP media request.
export async function ensureArt(){
  await ready;
  if(allMounted||typeof window==='undefined')return;
  if(!mountWork)mountWork=refreshMount(false,true).catch(error=>{
    startupIssue=error.message;
  }).finally(()=>{mountWork=undefined;});
  return mountWork;
}

async function commit(rows) {
  valid(rows.length<=40 && weights(rows)<=limits.total && rows.reduce((n,p)=>n+p.entries.length,0)<=limits.files,
    '本机图片合计最多 40 包、6000 张、384 MiB，请先移除不再使用的包。');
  if (storage) {
    try {
      const saved=await readStore(rows, revision);
      revision=saved.revision;
    } catch (err) {
      await updateFromDisk().catch(()=>{});
      if (err?.name==='QuotaExceededError') throw new Error('此浏览器空间不足，未改动原包。请另选较小的目录。');
      throw new Error(err?.message?.includes('另一个窗口')?err.message:'无法写入浏览器，未改动已有资源。');
    }
  }
  activate(rows);
  channel?.postMessage('updated');
}

const reviewItems=[
  ['ui:lobby','首页背景'],['ui:game','桌面背景'],['ui:back','手牌背面'],['ui:generalback','武将背面'],
  ['ui:border','武将框'],['ui:hand','手牌数量'],['ui:chain','连环状态'],['ui:turned','翻面'],
  ...['0','1','2','3','shield'].map(x=>['hp:'+x,'体力 · '+x]),
  ...['spade','heart','diamond','club'].map(x=>['suit:'+x,'花色 · '+x]),
  ...['wei','shu','wu','qun','god'].flatMap(x=>[
    ['kingdom:'+x,'势力 · '+x],['frame:'+x,'将牌 · '+x],['photo:'+x,'座框 · '+x]]),
  ...['lord','loyalist','rebel','renegade','unknown'].map(x=>['role:'+x,'身份 · '+x]),
  ...['normal','pressed','disabled'].map(x=>['button:active/'+x,'技能按钮 · '+x])
];
const animationSizes = {
  damage:6,judgebad:19,judgegood:17,playing:12,selectable:10,selected:12,
  'skillinvoke/control':15,'skillinvoke/defensive':13,'skillinvoke/drawcard':13,
  'skillinvoke/masochism':13,'skillinvoke/negative':13,'skillinvoke/offensive':13,
  'skillinvoke/special':17,'skillinvoke/support':15,'skillinvoke/switch':17
};
const rowsFor=(kind,entries)=>entries.map(x=>[kind+':'+lower(x.key),x.name]);
const categoriesFor=(roster,uniqueSkills)=>[
  ['generals','武将',rowsFor('general',roster.generals)],
  ['cards','手牌',rowsFor('card',roster.cards)],
  ['ui','牌桌',reviewItems],
  ['motion','演出',Object.entries(animationSizes).flatMap(([key,n])=>
    Array.from({length:n},(_,i)=>['anim:'+key+'/'+i,key+' · '+(i+1)]))],
  ['skills','技能按钮',[
    ...Object.entries({normal:'普通',frequent:'常用',compulsory:'锁定',switch:'转换',limited:'限定',wake:'觉醒'}).flatMap(([type,title])=>{
      const states=['normal','disabled','hover',...(['normal','frequent','limited','wake'].includes(type)?['down']:[]),
        ...(['normal','frequent'].includes(type)?['down-hover']:[])];
      return [1,2].flatMap(width=>states.map(state=>['skillbtn:'+type+'/'+width+'-'+state,
        title+' · '+(width===1?'宽':'窄')+' · '+({normal:'普通',disabled:'不可用',hover:'悬停',down:'按下','down-hover':'按下悬停'})[state]]));
    }),
    ...['limit','limit-used','quest','quest-used','switch','switch-yin','wake'].map(id=>['skillmark:'+id,'技能标记 · '+id])
  ]],
  ['avatars','小头像',rowsFor('avatar',roster.generals)]
];
function tag(type,cls,...values) {
  const e=document.createElement(type);
  e.className=cls;
  for(const v of values.flat()) if(v!==undefined && v!==null && v!==false)e.append(v);
  return e;
}
const part=(cls,...values)=>tag('div',cls,...values);
const label=(cls,...values)=>tag('span',cls,...values);
function control(text,action,id,cls='') {
  const b=tag('button','pack-control '+cls,text);
  b.type='button'; b.onclick=action; b.dataset.testid=id;
  return b;
}
function chooser(title,id,folder,choose) {
  const input=tag('input','pack-input');
  input.type='file'; input.dataset.testid=id;
  if (folder) {input.setAttribute('webkitdirectory','');input.multiple=true;}
  else input.accept='.zip,application/zip';
  input.addEventListener('change',()=>{
    const files=Array.from(input.files);
    input.value='';
    if (files.length) choose(files,folder);
  });
  const button=control(title,()=>input.click(),id+'-open',folder?'primary':'');
  if (folder && !('webkitdirectory' in input)) button.hidden=true;
  return [button,input];
}

export function magnify(image,name) {
  if(!image?.dataset?.asset)return image;
  const key=image.dataset.asset;
  const button=control(image,ev=>{
    ev.stopPropagation();
    const preview=bitmap(key,'pack-zoom-image');
    if(!preview||document.getElementById('pack-zoom'))return;
    const viewer=tag('dialog','pack-zoom');viewer.id='pack-zoom';
    viewer.setAttribute('aria-label',name+'大图');
    const caption=tag('small','',(image.dataset.origin||originOf(key))+' · '+key);
    preview.addEventListener('load',()=>caption.append(' · '+preview.naturalWidth+' × '+preview.naturalHeight),{once:true});
    const close=()=>viewer.close();
    viewer.append(part('pack-line',tag('b','',name),control('关闭',close,'pack-zoom-close')),preview,caption);
    viewer.addEventListener('click',e=>{if(e.target===viewer||e.target===preview)close();});
    window.addEventListener('jiangyue-art-changed',close);
    viewer.addEventListener('close',()=>{
      window.removeEventListener('jiangyue-art-changed',close);viewer.remove();
    },{once:true});
    document.body.append(viewer);viewer.showModal();
  },'pack-magnify','pack-magnify');
  const credit=image.dataset.art==='alternate'?image.dataset.origin:'';
  if(credit)button.dataset.art='alternate';
  button.setAttribute('aria-label','放大查看'+name+(credit?' · '+credit:''));
  button.title=(credit?credit+' · ':'')+'查看原尺寸 · '+key;
  return button;
}

export async function openPacks(initial=0) {
  await ready;
  let categories,members;
  if (document.getElementById('local-packs'))return;
  const popup=tag('dialog','pack-window');
  popup.id='local-packs'; popup.dataset.testid='pack-dialog';popup.setAttribute('aria-label',packStatus());
  const tabs=part('pack-tabs'), pictures=part('pack-panel'), voice=part('pack-voice');
  const index=part('pack-voice pack-index'), music=part('pack-voice pack-music');
  const gallery=part('pack-voice pack-gallery');
  index.hidden=true; voice.hidden=true; music.hidden=true; gallery.hidden=true;
  const title=part('pack-title',tag('h2','',packStatus()),tabs,
    control('关闭',()=>popup.close(),'pack-close'));
  const toolbar=part('pack-tools'), notice=part('pack-notice',startupIssue);
  notice.setAttribute('role','status');notice.dataset.testid='pack-notice';
  const sources=part('pack-sources'), listing=part('pack-listing');
  const overview=part('pack-overview');
  const pools=[['fusion','合并'],['tenyear','十周年'],['mobile','手杀'],['standard','标准']];
  let pool='fusion';
  const heading=tag('h3','','图像覆盖');
  const details=tag('details','pack-readme',tag('summary','','支持哪些目录？'),
    tag('p','',hosted?'会馆素材随牌局按需载入。你也可以单独导入授权图片，覆盖只在此浏览器生效，文件不会上传。':'将你有权使用的原包目录拖到项目的 import-pack.cmd，再点“重新检查”。本机其他浏览器刷新后可用。单独选目录或 ZIP 只存此浏览器，优先于本机目录。'),
    tag('p','','选择 resource_pak、单个资源包、packages 或扩展目录。支持原版 image/generals、image/card、image/anim、image/kingdom 及相应子目录，按内部名精确匹配。'),
    tag('p','','优先使用本武将的主图或头像。缺图时，少数已核对的武将可显示同人物异版图。异版不计入主图覆盖，点开可查看来源。'),
    tag('p','','可用静态 PNG、JPEG、WebP。每张最多 12 MiB、1600 万像素。ZIP 支持储存和 Deflate 压缩，请先解压加密包。手机不支持选目录时请选 ZIP。'),
    tag('p','','在这里仅导入图片。语音和音效请到“音效”沿用刚选的包，背景音乐请到“音乐”单独选文件。包名取自目录或 ZIP，不验证作者与发行渠道。'));
  let tab=0, missing=false, query='', busy=false, ask='', limit=30, operation=null, voiced=false;
  const q=tag('input','pack-search');
  q.type='search';q.placeholder='查名称或内部名';q.maxLength=64;q.dataset.testid='pack-search';
  q.setAttribute('aria-label','查名称或内部名');
  const missed=control('仅看缺图',()=>{missing=!missing;limit=30;drawList();},'pack-missing');
  const ratio=label('pack-count');
  const filters=part('pack-filter',q,missed,ratio);
  function audit() {
    if(busy||!active.size)return;
    operation=new AbortController();
    const {signal}=operation, snapshot=active;
    run(async()=>{
      const rows=Array.from(snapshot.values()), seen=new Map();
      let loaded=0;
      for(const item of rows) {
        if(signal.aborted)throw Error('已取消逐张解码。');
        if(snapshot!==active)throw Error('图像包有变更，请重新核对。');
        if(loaded%10===0)notice.textContent='逐张解码 '+loaded+' / '+rows.length;
        if(!seen.has(item.url)){
          const img=new Image();img.decoding='async';img.src=item.url;
          try {await img.decode();seen.set(item.url,img.naturalWidth>0&&img.naturalHeight>0);}
          catch {seen.set(item.url,false);}
        }
        loaded++;
      }
      valid(!signal.aborted&&snapshot===active,'图像包有变更或检查已取消。');
      const bad=rows.filter(item=>!seen.get(item.url));
      for(const item of bad)if(item.mounted)markBroken(item.url);
      if(bad.length)activate(packs);
      return '已解码 '+(rows.length-bad.length)+' / '+rows.length+' 项 · 失败 '+bad.length+' 项';
    });
  }
  const cancel=control('取消读取',()=>operation?.abort(),'pack-cancel');
  cancel.hidden=true;
  function phase(value) {
    busy=value;
    if(value) popup.setAttribute('aria-busy','true'); else popup.removeAttribute('aria-busy');
    for(const b of pictures.querySelectorAll('.pack-tools button,.pack-sources button,.pack-tools input'))
      if (b!==cancel) b.disabled=value;
    cancel.hidden=!operation;
  }
  async function run(fn) {
    if (busy)return;
    phase(true);
    try { notice.textContent=(await fn())||''; }
    catch(err) { notice.textContent=err?.message||'导入失败，请检查文件后重试。'; }
    finally { operation=null; ask='';phase(false); redraft(); }
  }
  function choose(files,folder) {
    if (busy) return;
    operation=new AbortController();
    const {signal}=operation;
    const before=revision;
    run(async()=>{
      notice.textContent='正在核对目录…';
      const rows=folder ? files.map(f=>({path:f.webkitRelativePath,size:f.size,read:async()=>new Uint8Array(await f.arrayBuffer())}))
        : await zipEntries(files[0]);
      const result=await readPictures(rows,(i,n)=>{notice.textContent='核对原图 '+i+' / '+n;},signal);
      valid(!signal.aborted,'已取消导入。');
      valid(before===revision,'另一个窗口刚更新了资源，请重新选择。');
      operation=null; cancel.hidden=true;
      notice.textContent='正在保存到本机…';
      await commit([...result.imported,...packs]);
      const isSound=path=>/(?:^|\/)audio\/(?:skill|card|death|win|system)\/[^\\:]+\.(?:mp3|wav|opus|ogg)$/i.test(path);
      const refs=folder?files.filter(f=>isSound(f.webkitRelativePath)):
        rows.some(row=>isSound(row.path))?files:[];
      soundSelection=refs.length?{files:refs,zip:!folder}:null;
      window.dispatchEvent(new Event('jiangyue-local-folder'));
      const n=result.imported.reduce((sum,p)=>sum+p.entries.length,0);
      return '已导入 '+n+' 张'+(result.invalid?' · 拒绝 '+result.invalid+' 张':'')+
        (result.duplicate?' · 同包重复 '+result.duplicate+' 张':'')+' · '+(storage?'已保存在此浏览器':'仅本页可用')+
        (refs.length?' · 可在“音效”继续导入此包':'');
    });
  }
  function change(id,action) {
    const i=packs.findIndex(x=>x.id===id);
    if (i<0 || busy)return;
    const rows=[...packs], p=rows[i];
    if(action==='remove' && ask!==id){ask=id;drawSources();return;}
    if(action==='remove') rows.splice(i,1);
    if(action==='toggle') rows[i]={...p,enabled:!p.enabled};
    if(action==='raise'&&i>0) [rows[i],rows[i-1]]=[rows[i-1],rows[i]];
    if(action==='lower'&&i+1<rows.length) [rows[i],rows[i+1]]=[rows[i+1],rows[i]];
    run(async()=>{await commit(rows);return action==='remove'?'已移除本机图片。':'优先级与覆盖已更新。';});
  }
  function clear() {
    if(!packs.length||busy)return;
    if(ask!=='all'){ask='all';drawSources();return;}
    run(async()=>{await commit([]);return '已清空此浏览器的原包图片。';});
  }
  function drawSources(){
    const stats=mountStats(), {issues}=stats;
    let totals;
    const poolBox=part('pack-pools',...pools.map(([id,title])=>{
      const heroes=members.get(id), counts=portraitCoverage(heroes,asset), covered=counts.picture;
      if(pool===id)totals=counts;
      const btn=control([title,tag('b','',covered+' / '+heroes.length)],()=>{
        pool=id; tab=0; q.value=query='';limit=30;redraft();listing.scrollTop=0;
      },'pack-pool-'+id);
      btn.setAttribute('aria-pressed',String(pool===id&&tab===0));
      btn.dataset.covered=covered;btn.dataset.total=heroes.length;
      btn.dataset.alternate=counts.alternate;btn.dataset.avatar=counts.avatar;btn.dataset.fallback=counts.fallback;
      return btn;
    }));
    const summary=part('pack-coverage',tag('h3','','武将主图'),poolBox,
      tag('p','','精确主图 '+totals.picture+' · 仅头像 '+totals.avatar+
        ' · 同人物异版 '+totals.alternate+' · 回退 '+totals.fallback));
    const rescan=control(hosted?'刷新清单':'重新检查',()=>run(async()=>{
      await refreshMount(!hosted);channel?.postMessage('mount');
      return mountedLabel+'已更新，共 '+mountStats().count+' 张可用图片。语音请在“音效”查看。';
    }),'pack-rescan');
    const disk=part('pack-disk',part('pack-line',tag('b','',mountedLabel),rescan),
      tag('p','',stats.count?stats.count+' 图 · 与上游内容相同 '+stats.verified+' 图':
        hosted?'会馆未提供图片，可选择自己的授权包。':'尚未加载目录图片。把授权包放入 .local/resource_pak 后重新检查。'));
    const warnings=[['mount','目录异常'],['zip','ZIP 请用上方导入'],['conflict','同键冲突'],['duplicate','重复'],
      ['wrong-extension','扩展不符'],['ambiguous','重名'],['invalid','格式异常'],['unknown','未匹配'],
      ['unreadable','不可读'],['layout','路径不符'],['link','链接已忽略'],['broken','解码失败']];
    const notes=warnings.map(([k,title])=>[title,k==='broken'?stats.broken:issues[k]]).filter(([,n])=>n);
    if(notes.length)disk.append(tag('p','pack-warning',notes.map(([s,n])=>s+' '+n).join(' · ')));
    if(active.size)disk.append(part('pack-check-line',label('','读取当前启用的全部图片'),
      control('逐张解码',audit,'pack-check')));
    sources.replaceChildren(summary,disk,part('pack-line',tag('h3','','浏览器导入'),
      label('pack-muted',(weights(packs)/MiB).toFixed(1)+' MiB')));
    if (!packs.length) {
      sources.append(tag('p','pack-hint','本浏览器还没有单独导入图片。原包索引只列文件名。'));
      return;
    }
    sources.append(tag('p','pack-muted','上方的包优先于下方和'+mountedLabel+'。'));
    const nodes=packs.map((p,i)=>{
      const buttons=['raise','lower','toggle','remove'].map((op,j)=>{
        const b=control(['上移','下移',p.enabled?'停用':'启用',ask===p.id?'确认移除':'移除'][j],
          ()=>change(p.id,op),'pack-'+op,j===3?'danger':'');
        b.disabled=busy||(j===0&&!i)||(j===1&&i===packs.length-1);
        return b;
      });
      const tile=part('pack-layer'+(p.enabled?'':' off'),part('pack-line',label('pack-number',String(i+1).padStart(2,'0')),
        tag('b','',p.name),label('pack-muted',p.entries.length+' 图')),part('pack-actions',...buttons));
      tile.dataset.testid='pack-source';return tile;
    });
    const remove=control(ask==='all'?'确认清空':'清空原图',clear,'pack-clear','danger');
    remove.disabled=busy;
    sources.append(...nodes,part('pack-clear-line',remove,ask&&control('取消',()=>{ask='';drawSources();},'pack-nevermind')));
  }
  function drawList(){
    const list=tab===0?rowsFor('general',members.get(pool)):[...categories[tab][2]];
    if(categories[tab][0]==='skills')for(const {key} of listAssets('skill:'))
      list.push([key,'独立技能图 · '+key.slice(6)]);
    const selected=list.filter(([key,name])=>(!missing || !asset(key)) &&
      (!query||lower(key+' '+name).includes(query)));
    missed.setAttribute('aria-pressed',String(missing));
    ratio.textContent=selected.length+' 项';
    const nodes=selected.slice(0,limit).map(([key,name])=>{
      const item=active.get(key);
      const picture=(key.startsWith('general:')?portraitBitmap(key,'pack-thumb'):bitmap(key,'pack-thumb'))||label('pack-no-image','—');
      const alternate=picture.dataset.art==='alternate';
      const status=item?.mounted?originOf(key):item?packs.find(p=>p.id===item.pack)?.name:
        alternate?'异版 · '+picture.dataset.edition:picture.dataset.art==='avatar'?'仅小头像':'待补图';
      const row=part('pack-asset'+(item?' loaded':''),magnify(picture,name),part('',tag('b','',name),tag('small','',key)),
        label('pack-origin',status));
      if(item)row.title=item.path;
      if(alternate){row.dataset.alternate=picture.dataset.asset;row.title=picture.title;}
      row.dataset.testid='pack-entry';row.dataset.key=key;
      return row;
    });
    if (!nodes.length) nodes.push(tag('p','pack-none',query?'没有匹配项':missing?'本栏已经全部覆盖':'暂无条目'));
    if(selected.length>limit) nodes.push(control('再看 30 项',()=>{limit+=30;drawList();},'pack-more'));
    listing.replaceChildren(...nodes);
  }
  function redraft(){
    if(!categories||pictures.hidden){pictureDirty=true;return;}
    pictureDirty=false;
    drawSources();
    heading.textContent=tab===0?pools.find(([id])=>id===pool)[1]+'武将 · 主图覆盖':'图像覆盖';
    overview.replaceChildren(...categories.map(([id,label,rows],i)=>{
      const count=rows.reduce((n,[key])=>n+Number(!!asset(key)),0);
      const b=control([label,tag('b','',count+' / '+rows.length)],()=>{
        tab=i; q.value=query='';limit=30;redraft();listing.scrollTop=0;
      },'pack-kind-'+id);
      b.setAttribute('aria-pressed',String(tab===i));
      b.dataset.covered=count; b.dataset.total=rows.length;
      return b;
    }));
    drawList();
  }
  let opening=false, pictureDirty=true;
  async function showPictures(){
    if(categories){if(pictureDirty)redraft();return;}
    if(opening)return;
    opening=true;
    toolbar.hidden=filters.hidden=true;
    notice.textContent='正在读取武将和卡牌目录…';
    try{
      const [data]=await Promise.all([prepareCatalog(),ensureArt()]);
      if(!popup.isConnected||!popup.open)return;
      categories=data;
      members=new Map(pools.map(([id])=>[id,allHeroes.filter(g=>id==='fusion'||g.pack==='standard'||
        (id==='tenyear'&&!mobilePacks.has(g.pack))||(id==='mobile'&&mobilePacks.has(g.pack)))]));
      toolbar.hidden=filters.hidden=false;
      notice.textContent=startupIssue;
      redraft();
      import('./local-fonts.js').then(m=>{if(fonts.isConnected)return m.mountFonts(fonts);})
        .catch(()=>{fonts.textContent='本机字体不可用，继续使用默认字形。';});
    }catch{
      notice.textContent='武将目录暂不可用。请重新点“画面”重试。';
    }finally{opening=false;}
  }
  let indexed=false,musicLoaded=false,hasGallery=false;
  const sheetHashes=['#resources','#voice','#music','#effects','#index'];
  function selectPane(which){
    // Keep an explicit shortcut aligned with the selected pane across refresh.
    if (sheetHashes.includes(location.hash) && sheetHashes[which] && location.hash!==sheetHashes[which]) {
      history.replaceState(history.state,'',location.pathname+location.search+sheetHashes[which]);
    }
    pictures.hidden=which!==0;voice.hidden=which!==1;music.hidden=which!==2;gallery.hidden=which!==3;index.hidden=which!==4;
    Array.from(tabs.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===which)));
    if(which===0)return showPictures();
    if(which===1&&!voiced){
      voiced=true;voice.textContent='正在载入…';
      import('./voice.js').then(module=>{voice.replaceChildren();return module.mountVoice(voice);})
        .catch(()=>{voice.textContent='语音模块暂不可用，图片仍可独立应用。';voiced=false;});
    }else if(which===2&&!musicLoaded){
      musicLoaded=true;music.textContent='正在载入本机曲库…';
      import('./music.js').then(module=>{if(music.isConnected)return module.mountMusic(music);})
        .catch(()=>{music.textContent='音乐面板暂不可用，其他资源仍可使用。';musicLoaded=false;});
    }else if(which===3&&!hasGallery){
      hasGallery=true;gallery.textContent='正在核对本机特效…';
      Promise.all([import('./effect-gallery.js'),ensureArt()]).then(([module])=>{if(gallery.isConnected)return module.mountGallery(gallery);})
        .catch(()=>{gallery.textContent='未能载入特效预览，请刷新后重试。';hasGallery=false;});
    }else if(which===4&&!indexed){
      indexed=true;index.textContent='正在读取目录…';
      Promise.all([import('./voice.js'),ensureArt()]).then(([module])=>{if(index.isConnected)return module.mountIndex(index);})
        .catch(()=>{index.textContent='无法读取本机索引。请检查 free-resources.json。';indexed=false;});
    }
  }
  tabs.append(control('画面',()=>selectPane(0),'pack-pictures'),
    control('音效',()=>selectPane(1),'pack-voice'),control('音乐',()=>selectPane(2),'pack-music'),
    control('特效',()=>selectPane(3),'pack-fx'),control('原包索引',()=>selectPane(4),'pack-index'));
  q.oninput=()=>{query=lower(q.value.trim());limit=30;drawList();listing.scrollTop=0;};
  toolbar.append(...chooser('选择原包目录','pack-folder',true,choose),
    ...chooser('选择 ZIP','pack-zip',false,choose),cancel, label('pack-muted',storage?'手动导入仅存此浏览器':'手动导入仅当前页面'));
  const fonts=part('pack-font');
  pictures.append(toolbar,notice,part('pack-columns',part('pack-left',sources,fonts,details),
    part('pack-right',heading,overview,filters,listing)));
  popup.append(title,pictures,voice,music,gallery,index);
  document.body.append(popup);

  const refresh=()=>{if (!busy)redraft();};
  window.addEventListener('jiangyue-art-changed',refresh);
  popup.addEventListener('close',()=>{
    operation?.abort();
    if(sheetHashes.includes(location.hash))history.replaceState(history.state,'',location.pathname+location.search);
    window.removeEventListener('jiangyue-art-changed',refresh);
    popup.remove();
  },{once:true});
  popup.showModal();
  await selectPane([1,2,3,4].includes(initial)?initial:0);
}
