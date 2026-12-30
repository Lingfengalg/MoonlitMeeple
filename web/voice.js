// SPDX-License-Identifier: GPL-3.0-or-later
// Short non-musical effects supplied by the player. No remote sound, media tags or URLs.
import {ClipCache,automaticBudget} from './clip-cache.js';
import {useMixer,voiceContext,manualSound} from './audio-bridge.js';
import roster from './rosters.js';
import { asset, zipEntries, takeSoundSelection } from './pack.js';

const hasDOM=typeof window!=='undefined';
const mountName=typeof location!=='undefined'&&location.protocol==='https:'?'会馆目录':'本机目录';
const MiB=1048576, cap={files:8000, names:50000, bytes:512*MiB, each:2*MiB, seconds:15};
const requireValue=(condition,why='文件格式不支持')=>{if(!condition)throw new Error(why);};
const lower=value=>String(value||'').normalize('NFC').toLowerCase();
const humanSort=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
const classes={skill:'技能',card:'卡牌',death:'阵亡',win:'胜利',system:'事件'};
const indexLabels={tenyear:'十周年',mobile:'手杀',freekill:'新月杀界面',standard:'标准武将',
  standard_cards:'标准卡牌',maneuvering:'军争篇'};
const indexKinds=[
  ['all','全部种类'],['image','全部图片'],['general','武将牌面'],['card','卡牌图'],
  ['avatar','头像'],['dual','双将图'],['equip','装备图'],['kingdom','势力图'],['mark','标记图'],
  ['anim','全部动画帧'],['anim:skillinvoke','技能发动帧'],['ui','界面与背景'],['button','技能按钮'],
  ['frame','武将框'],['photo','座位底图'],['judge','判定区'],['number','点数'],['suit','花色'],
  ['role','身份'],['hp','体力与护甲'],['state','座位状态'],['status','技能状态'],['death','阵亡标记'],
  ['audio','全部声音'],['audio:skill','技能语音'],['audio:death','阵亡语音'],['audio:card','卡牌音效'],
  ['audio:win','胜利语音'],['audio:system','事件音效']
];
export function indexMatch(key,kind){
  if(kind==='all')return true;
  if(kind==='image')return !key.startsWith('audio:');
  return key.startsWith(kind+(kind.includes(':')?'/':':'));
}
const effects={chain:'连环',draw:'摸牌',losehp:'失去体力',losemaxhp:'失去体力上限',recast:'重铸',
  damage:'伤害',turn:'回合',judgegood:'判定有利',judgebad:'判定不利',dying:'濒死',recover:'回复',
  normal_damage:'普通伤害',fire_damage:'火焰伤害',ice_damage:'冰冻伤害',thunder_damage:'雷电伤害'};
// User-supplied desktop events, independent of the Git resource index. Only
// the exact MP3 bytes named here qualify, never a generic win/lose/music file.
const nativeEvents=new Map([
  ['audio:system/egg1',11667,'db163f487efaa01232219c675b74e86852ddec654dcd76112fb7633daa89a0bc','互动 · 鸡蛋 1'],
  ['audio:system/egg2',9160,'9d55defa1aa754a7eb6e05329c5840bfb5bc7d89bb49fc82bfac1fd76b3a5e85','互动 · 鸡蛋 2'],
  ['audio:system/flower1',30894,'fdbc2a1094da5151253d7d000d3e83a673ead24c65d8c83ba90302dfed01f9af','互动 · 鲜花 1'],
  ['audio:system/flower2',35491,'9289f26f8ba6cd9fbcfbb1d09e22ec80cf1ddd5ba96aa27a3f7b2e35472992b5','互动 · 鲜花 2'],
  ['audio:system/fly1',5816,'861f68ec4d59c17c2a28b3e209e372e8a644b71eb245f6183d3d257ceda9b5ec','互动 · 飞行 1'],
  ['audio:system/fly2',6652,'741821cd55de3acc9395ca417d49a50b90aedf29b0c3ed905790068dbdaa39ac','互动 · 飞行 2'],
  ['audio:system/gamestart',42130,'603269589320f52fd88fdc9f661415cd1584f42059fc8de5e80a90b4eb6839f0','游戏开始'],
  ['audio:system/lose',27617,'6dc181ca36859246719917d38aa90a307e51eec687c3b40ee7e3012f7511e29a','结算 · 失败'],
  ['audio:system/ready',16054,'aaa3c8e0975cb9cc0b88161b7804f6f084a71f7a7ca33fe72a421d18a4eaf2f6','准备'],
  ['audio:system/shoe1',6949,'8138c317bc4cf6e992b20f9ef8d8db8a3f6cfec2f7832b36b7913da5c9a36d5d','互动 · 鞋子 1'],
  ['audio:system/shoe2',6181,'a9458a53c9cf6ed998c3792e12d26eb332eec6f125c18a31fec9cc409d8c32c3','互动 · 鞋子 2'],
  ['audio:system/win',26990,'af13fa377421019215b39a6dcc62c4d8947119550bf25655140c04812efc02ae','结算 · 胜利'],
  ['audio:system/wine1',56359,'d04bda8573a87be2ad7c1b8e0c688efc3eeb0028b47c62ba9e06f386b2e9b37f','互动 · 酒 1'],
  ['audio:system/wine2',42149,'ce707953159dd84838cd56d8a91903883dc6c2ad29a15bfd493331606426fd19','互动 · 酒 2'],
].map(([key,size,digest,label])=>[key,{size,digest,label}]));
const blockedPrefix=new Set(['packages','mobile_effect','tenyear','mobile','standard','standard_cards',
  'maneuvering','script','scripts','fonts','images']);
const damageKinds={普通:'normal',火:'fire',冰:'ice',雷:'thunder'};
const commonGear={armor:'防具',horse:'坐骑',weapon:'武器'};
const generalMap=new Map(roster.generals.map(x=>[lower(x.key),x]));
const cardMap=new Map(roster.cards.map(x=>[lower(x.key),x]));
const skillMap=new Map(roster.generals.flatMap(x=>x.skills.map(y=>[lower(y.key),y])));
const eventNames=new Set([...Object.keys(effects),'damage2',...Object.values(damageKinds).map(id=>id+'_damage2')]);
const knownBase=new Set([
  ...Array.from(generalMap.keys()).flatMap(id=>['audio:death/'+id,'audio:win/'+id]),
  ...Array.from(cardMap.keys(),id=>'audio:card/'+id),
  ...Array.from(skillMap.keys(),id=>'audio:skill/'+id),
  ...Array.from(eventNames,id=>'audio:system/'+id),
  ...Array.from({length:12},(_,i)=>'audio:skill/mobile_effect'+(i+1))
]);
const digit=/[0-9]{1,2}$/;
const keyOf=(type,id)=>'audio:'+type+'/'+lower(id);
function simpleKey(key){
  return key.replace(/^audio:card\/(?:male|female)\//,'audio:card/');
}
function soundPath(path, allowNative) {
  if(typeof path!=='string'||path.length>720||!/\.(mp3|wav|opus|ogg)$/i.test(path))return '';
  if(/[:\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(path))return '';
  const parts=lower(path).split('/');
  if(parts.length>24||parts.some(p=>!p||p.length>200||p.startsWith('.')||/[ .]$/.test(p)||
    /bgm|music|soundtrack|theme|背景乐|音乐|原声|片头曲|片尾曲|__macosx|node_modules/.test(p)))return '';
  const pos=parts.lastIndexOf('audio');
  if(pos<0||parts.indexOf('audio')!==pos||parts.includes('image'))return '';
  const suffix=parts.slice(pos+1);
  if(suffix.length!==2&&!(suffix.length===3&&suffix[0]==='card'&&['male','female','common'].includes(suffix[1])))return '';
  const [type]=suffix,id=suffix.at(-1).replace(/\.[a-z0-9]+$/,'');
  if(!Object.hasOwn(classes,type)||!/^[a-z0-9_+-]{1,128}$/.test(id))return '';
  if(type==='system'&&!eventNames.has(id)){
    if(!allowNative||!parts.at(-1).endsWith('.mp3')||!nativeEvents.has(keyOf('system',id))||
      parts.slice(0,pos).some(p=>blockedPrefix.has(p)))return '';
  }
  if(suffix.length===3&&suffix[1]==='common'&&!Object.hasOwn(commonGear,id))return '';
  return keyOf(type,(suffix.length===3?suffix[1]+'/':'')+id);
}
export function soundKey(path){return soundPath(path,false);}
export function candidateKey(path,size){
  const key=soundPath(path,true), spec=nativeEvents.get(key);
  return spec&&size!==spec.size?'':key;
}
export async function nativeMatch(key,bytes){
  const spec=nativeEvents.get(key);
  if(!spec||!(bytes instanceof Uint8Array)||bytes.byteLength!==spec.size||!globalThis.crypto?.subtle)return false;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  return Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('')===spec.digest;
}
function supported(key,allowed){
  if(!key)return false;
  if(allowed.has(key)||knownBase.has(simpleKey(key)))return true;
  return key.startsWith('audio:skill/')&&knownBase.has(key.replace(digit,''));
}
export function checkHeader(bytes,name){
  const header=(i,n)=>String.fromCharCode(...bytes.subarray(i,i+n));
  if(!(bytes instanceof Uint8Array)||bytes.length<30||bytes.length>cap.each)return false;
  if(/\.wav$/i.test(name))return header(0,4)==='RIFF'&&header(8,4)==='WAVE';
  if(/\.(ogg|opus)$/i.test(name))return header(0,4)==='OggS'&&/OpusHead|vorbis/.test(header(0,72));
  if(/\.mp3$/i.test(name))return header(0,3)==='ID3'||(bytes[0]===255&&(bytes[1]&0xe6)===0xe2);
  return false;
}

let catalogQuery;
function catalog(){
  if(!catalogQuery)catalogQuery=fetch('./free-resources.json',{mode:'same-origin',credentials:'same-origin',redirect:'error'})
    .then(response=>{requireValue(response.ok,'无法读取本机目录');return response.json();})
    .then(data=>{
      requireValue(data?.version==='free-resources/2026-12-29.2'&&Object.keys(indexLabels).every(
        name=>Array.isArray(data.sources?.[name]?.entries)),'目录格式不匹配');
      return data;
    }).catch(error=>{catalogQuery=null;throw error;});
  return catalogQuery;
}

// Each slot is an exact internal key. Many skills share their translated display name.
// If the visible actor does not establish a unique skill, no speech is inferred.
function visibleSkill(actor, title){
  const own=[...(Array.isArray(actor.skills)?actor.skills:[]),...(actor.general?.skills||[])];
  if(!own.length&&actor.general?.key)own.push(...(generalMap.get(lower(actor.general.key))?.skills||[]));
  const keys=new Set(own.filter(s=>s?.name===title&&s.key).map(s=>lower(s.key)));
  return keys.size===1?[...keys][0]:'';
}
export function cueNames(cue,state){
  if(!cue||!state||!Array.isArray(state.players))return [];
  const actor=state.players.find(p=>p.id===cue.actor);
  if(!actor)return [];
  const general=lower(actor.general?.key);
  if(cue.kind==='mobile'&&Number.isInteger(cue.number)&&cue.number>=1&&cue.number<=12)
    return [keyOf('skill','mobile_effect'+cue.number)];
  if(cue.kind==='skill'&&cue.gear&&/^[a-z0-9_]+$/.test(cue.gear))return [keyOf('card',cue.gear),keyOf('skill',cue.gear)];
  if(cue.kind==='skill'&&cue.title&&general){
    const key=visibleSkill(actor,cue.title);
    if(key){
      const specific=keyOf('skill',key+'_'+general), plain=keyOf('skill',key);
      const i=cue.voiceNumber;
      return Number.isInteger(i)&&i>=1&&i<=99?[specific+i,specific,plain+i,plain]:[specific,plain];
    }
  }
  if(['play','response'].includes(cue.kind)&&cue.card?.key){
    const id=lower(cue.card.key);
    const gender=lower(actor.general?.gender);
    const card=keyOf('card',id);
    return ['male','female'].includes(gender)?[keyOf('card',gender+'/'+id),card]:[card];
  }
  if(cue.kind==='death'&&general&&actor.dead)return [keyOf('death',general)];
  if(cue.kind==='result'&&general&&state.stage==='over'&&state.me===actor.id&&
      Array.isArray(state.winners)&&state.winners.includes(actor.id))return [keyOf('win',general)];
  if(cue.kind==='verdict'||cue.kind==='judge'){
    const value=cue.verdict||cue.title;
    if(value==='有利'||value==='不利')return ['audio:system/'+(value==='有利'?'judgegood':'judgebad')];
  }
  if(cue.kind==='damage'&&Object.hasOwn(damageKinds,cue.nature)){
    const hit='audio:system/'+damageKinds[cue.nature]+'_damage';
    return Number(cue.amount)>1?[hit+'2',hit,'audio:system/damage2','audio:system/damage']:[hit,'audio:system/damage'];
  }
  const system=cue.kind==='loss'?'losehp':cue.kind;
  if(eventNames.has(system))return [keyOf('system',system)];
  return [];
}

// Only a public start cue or the finished game's own winner list can drive
// these sounds. No automatic "ready" or gift sounds without an engine event.
export function nativeCueNames(cue,state){
  if(!cue||!state||!Array.isArray(state.players)||!state.players.some(p=>p.id===state.me))return [];
  if(cue.kind==='start'&&state.stage==='game'&&Number.isInteger(cue.seq)&&cue.seq>0&&
      Array.isArray(state.cues)&&state.cues.some(c=>c.kind==='start'&&c.seq===cue.seq))
    return ['audio:system/gamestart'];
  if(cue.kind==='result'&&cue.actor===state.me&&state.stage==='over'&&
      Array.isArray(state.winners)&&state.winners.length&&
      state.winners.every(id=>state.players.some(p=>p.id===id)))
    return [state.winners.includes(state.me)?'audio:system/win':'audio:system/lose'];
  return [];
}

let rows=[], revision='', storage=true, channel, pending=null;
let mounted=new Map(), mountIssue='', scanNumber=0, verifiedCount=0;
let active=new Map(), variants=new Map();
let enabled=false, volume=.4, context, gain, current, generation=0, pendingLead=0;
const preference='jiangyue.voice.preferred.v1';
const budgetKey='jiangyue.clip-cache.v1';
const automatic=hasDOM?automaticBudget(navigator.deviceMemory,
  !!window.matchMedia?.('(max-width: 740px), (pointer: coarse)')?.matches):64;
let budget='auto';
try{
  const choice=hasDOM&&localStorage.getItem(budgetKey);
  if(['0','16','32','64','128','256'].includes(choice))budget=choice;
}catch{}
const decodedClips=new ClipCache(budget==='auto'?automatic:Number(budget));
let rememberSound=true,drawScope='all';
if(hasDOM)try{
  const value=localStorage.getItem(preference);
  rememberSound=value!=='session';
  const draw=localStorage.getItem(preference+'.draw');
  if(rememberSound&&['self','off'].includes(draw))drawScope=draw;
  const vol=Number(localStorage.getItem(preference+'.volume'));
  if(rememberSound&&Number.isFinite(vol)&&vol>=0&&vol<=1&&localStorage.getItem(preference+'.volume')!==null)volume=vol;
}catch{}
function rememberMix(){
  try{
    if(!rememberSound){
      localStorage.setItem(preference,'session');localStorage.removeItem(preference+'.volume');
      localStorage.removeItem(preference+'.draw');
    }else{
      localStorage.setItem(preference,enabled?'on':'off');
      localStorage.setItem(preference+'.volume',String(volume));
      localStorage.setItem(preference+'.draw',drawScope);
    }
    return true;
  }catch{return false;}
}
function changed(){window.dispatchEvent(new Event('jiangyue-audio-changed'));}
export function soundStatus(){
  if(!enabled)return 'off';
  if(!volume)return 'quiet';
  return context?.state==='running'?'on':'resume';
}
let intent=0, warned=false;
export async function setVoiceEnabled(value,automatic=false){
  if(!automatic)manualSound(value);
  const ticket=++intent;
  if(value){
    await unlock();
    if(ticket!==intent||document.hidden)return soundStatus();
    // Let a mounted package become available after the first gesture.
    enabled=true;warned=false;
  }else{enabled=false;stopVoice();decodedClips.clear();}
  rememberMix();changed();
  return soundStatus();
}
const lastChoice=new Map();
function synchronize(snapshot){
  stopVoice();decodedClips.clear();
  rows=snapshot.rows;
  revision=snapshot.revision;
  active=new Map();
  for(const row of rows)if(row.enabled)
    for(const item of row.items){
      const spec=nativeEvents.get(item.key);
      if(spec&&(item.localHash!==spec.digest||item.blob?.size!==spec.size))continue;
      if(!active.has(item.key))active.set(item.key,{...item,pack:row.name});
    }
  for(const [key,clip] of mounted)if(!active.has(key))active.set(key,clip);
  variants=new Map();
  for(const key of active.keys())if(key.startsWith('audio:skill/')&&digit.test(key)){
    const stem=key.replace(digit,'');
    if(!variants.has(stem))variants.set(stem,[]);
    variants.get(stem).push(key);
  }
  for(const keys of variants.values())keys.sort(humanSort.compare);
  // Switching optional packs need not mute ordinary board sounds.
  window.dispatchEvent(new Event('jiangyue-audio-changed'));
}
function storeSnapshot(next,base){
  return new Promise((resolve,reject)=>{
    const op=indexedDB.open('jiangyue-chosen-voice-v1',1);
    op.onupgradeneeded=()=>op.result.createObjectStore('local');
    op.onerror=()=>reject(op.error);
    op.onblocked=()=>reject(new Error('请关闭旧版牌局后重试。'));
    op.onsuccess=()=>{
      const db=op.result;
      const tx=db.transaction('local',next?'readwrite':'readonly');
      const store=tx.objectStore('local'), req=store.get('snapshot');
      let snapshot,conflict=false;
      req.onsuccess=()=>{
        snapshot=req.result||{revision:'',rows:[]};
        if(!next)return;
        if(snapshot.revision!==base){conflict=true;tx.abort();return;}
        snapshot={revision:crypto.randomUUID(),rows:next};
        store.put(snapshot,'snapshot');
      };
      tx.onabort=()=>{db.close();reject(conflict?new Error('另一个页面已更新声音，请再试。'):tx.error);};
      tx.oncomplete=()=>{db.close();resolve(snapshot);};
    };
  });
}
async function refresh(){
  const record=await storeSnapshot();
  if(record.revision!==revision)synchronize(record);
}
// No paths, user names or blobs are accepted from a room or a manifest.
// The directory is a fallback beneath explicitly enabled browser overlays.
const mountRoot='/_local/voice/';
const localRequest={mode:'same-origin',credentials:'same-origin',redirect:'error',cache:'default',
  headers:{'X-Moonlit-Voice':'1','X-Moonlit-Cache':'1'}};
async function refreshDirectory(){
  const serial=++scanNumber;
  try{
    const response=await fetch(mountRoot+'manifest',{...localRequest,cache:'no-cache'});
    requireValue(response.ok);
    const info=await response.json();
    const pairs=Object.entries(info.sounds||{});
    requireValue(info.v===1&&pairs.length<=cap.files&&Array.isArray(info.verified));
    const verified=new Set(info.verified), next=new Map();
    let matches=0;
    for(const [key,digest] of pairs){
      const spec=nativeEvents.get(key);
      if(typeof digest!=='string'||!/^[0-9a-f]{64}$/.test(digest)||
          (spec ? digest!==spec.digest : soundKey('audio/'+key.slice(6)+'.mp3')!==key))continue;
      const exact=!spec&&verified.has(key);
      if(exact)matches++;
      const pack=spec?mountName+' · 客户端短音':exact?mountName+' · 原包已核对':mountName;
      next.set(key,{key,digest,pack,verified:exact});
    }
    if(serial!==scanNumber)return;
    mountIssue=info.issues?.mount?'本机目录无法读取。':'';
    mounted=next;verifiedCount=matches;
    synchronize({revision,rows});
  }catch{
    if(serial!==scanNumber)return;
    mountIssue='目录检查失败，可单独选择文件。';
    window.dispatchEvent(new Event('jiangyue-audio-changed'));
  }
}
async function readClip(entry){
  const data=await clipBytes(entry);
  if(nativeEvents.has(entry.key))requireValue(await nativeMatch(entry.key,new Uint8Array(data)));
  return data;
}
async function clipBytes(entry){
  if(entry.blob)return entry.blob.arrayBuffer();
  const response=await fetch(mountRoot+entry.digest,localRequest);
  const length=Number(response.headers.get('Content-Length'));
  requireValue(response.ok&&length>=30&&length<=cap.each&&
    /^audio\/(?:mpeg|wav|ogg)(?:$|;)/i.test(response.headers.get('Content-Type')||''));
  const bytes=await response.arrayBuffer();
  requireValue(bytes.byteLength===length);
  return bytes;
}
export const audioReady=(async()=>{
  if(!hasDOM)return;
  const disk=refreshDirectory();
  try{
    await refresh();
    if(typeof BroadcastChannel==='function'){
      channel=new BroadcastChannel('jiangyue-voice-refresh');
      channel.onmessage=()=>refresh().catch(()=>{});
    }
  }catch{storage=false;}
  await disk;
})();
const weight=groups=>groups.reduce((n,g)=>n+g.items.reduce((x,v)=>x+v.blob.size,0),0);
async function commit(groups,base){
  requireValue(groups.length<=40&&groups.reduce((n,g)=>n+g.items.length,0)<=cap.files&&weight(groups)<=cap.bytes,
    '已选音效过多，请先移除不再需要的包。');
  requireValue(revision===base,'已有其他页面更新，请重新选择。');
  let next;
  if(storage){
    try {next=await storeSnapshot(groups,base);}
    catch(err){
      await refresh().catch(()=>{});
      throw new Error(err?.message?.includes('另一个页面')?err.message:'未写入。请检查本机浏览器存储空间。');
    }
  } else next={revision:crypto.randomUUID(),rows:groups};
  synchronize(next);
  channel?.postMessage('updated');
}
export const hasSound=key=>active.has(lower(key));
export function stopVoice(){
  generation++;pendingLead=0;activeDraw=0;
  if(current){try{current.stop();}catch{} current.disconnect(); current=null;}
}
async function unlock(){
  if(!context||context.state==='closed'){
    context=voiceContext();
    // The shared bridge publishes context changes.
    gain=context.createGain();gain.gain.value=volume;gain.connect(context.destination);
  }
  if(['suspended','interrupted'].includes(context.state))await context.resume();
  requireValue(context.state==='running','请在浏览器中允许本机声音。');
}
async function sound(key, preview=false){
  const entry=active.get(key);
  if(!entry||!context||context.state!=='running'||(!enabled&&!preview)||document.hidden)return false;
  const draw=!preview&&key==='audio:system/draw';
  if(draw&&(current||pendingLead))return false;
  // Keep the decoded sample in cache even when it arrives after its visual event.
  const deadline=draw?performance.now()+720:Infinity;
  stopVoice();const serial=generation;
  if(!draw)pendingLead=serial;
  else activeDraw=serial;
  let decoded;
  try{
    decoded=await decodedClips.get(entry.digest||entry.blob,async()=>{
      const clip=await context.decodeAudioData(await readClip(entry));
      requireValue(clip.duration>0&&clip.duration<=cap.seconds&&clip.numberOfChannels<=2);
      return clip;
    });
  }finally{
    if(pendingLead===serial)pendingLead=0;
  }
  if(serial!==generation||document.hidden||context.state!=='running'||(draw&&performance.now()>deadline))return false;
  window.dispatchEvent(new Event('jiangyue-clip-ready'));
  const source=context.createBufferSource();
  source.buffer=decoded;
  const trim=draw?context.createGain():null;
  if(trim){trim.gain.value=.48;trim.connect(gain);}
  source.connect(trim||gain);
  source.onended=()=>{source.disconnect();trim?.disconnect();if(current===source){current=null;activeDraw=0;}};
  current=source;source.start(0);
  return true;
}
export async function previewClip(key){
  if(!hasDOM||!active.has(key))return false;
  await unlock();
  return sound(key,true);
}
let activeDraw=0,lastDraw=-Infinity, lastLead=-Infinity, soundTable='', retryAfter=0;
const sounded=new Set();
export function playCue(cue,state){
  if(!cue||cue.kind==='turn'||soundStatus()!=='on'||!hasDOM||document.hidden)return false;
  if(cue.kind==='draw'&&(drawScope==='off'||(drawScope==='self'&&cue.actor!==state?.me)))return false;
  if(!active.size){
    if(mountIssue&&performance.now()>=retryAfter){
      retryAfter=performance.now()+30000;
      void refreshDirectory();
    }
    return false;
  }
  const table=[state?.code,state?.generation,state?.me].join('/');
  if(soundTable!==table){soundTable=table;sounded.clear();lastDraw=lastLead=-Infinity;}
  const id=Number.isSafeInteger(cue.seq)?cue.kind+'/'+cue.seq:'';
  if(id&&sounded.has(id))return false;
  const now=performance.now();
  // A native draw is an accent, never a reason to cut short speech or play a turn ping.
  if(cue.kind==='draw'&&(current||pendingLead||now-lastDraw<1600||now-lastLead<650))return false;
  // General-specific victory speech retains priority over the system sound.
  for(const stem of [...cueNames(cue,state),...nativeCueNames(cue,state)]){
    const matches=active.has(stem)?[stem]:variants.get(stem);
    if(!matches?.length)continue;
    const next=((lastChoice.get(stem)??-1)+1)%matches.length;
    lastChoice.set(stem,next);
    if(id){sounded.add(id);if(sounded.size>64)sounded.delete(sounded.values().next().value);}
    if(cue.kind==='draw')lastDraw=now;else lastLead=now;
    sound(matches[next]).catch(()=>{
      if(enabled&&!warned&&!document.hidden){
        warned=true;window.dispatchEvent(new Event('jiangyue-voice-error'));
      }
    });
    return true;
  }
  return false;
}
if(hasDOM){
  const picked=()=>{
    const value=takeSoundSelection();
    const files=value?.files?.filter(f=>f instanceof File&&(value.zip||candidateKey(f.webkitRelativePath,f.size)));
    pending=files?.length?{files,zip:value.zip}:null;
    window.dispatchEvent(new Event('jiangyue-audio-changed'));
  };
  picked();
  window.addEventListener('jiangyue-local-folder',picked);
  window.addEventListener('jiangyue-pack-refreshed',event=>{if(!event.detail?.initial)refreshDirectory();});
  window.addEventListener('pagehide',()=>{intent++;pending=null;stopVoice();decodedClips.clear();});
  window.addEventListener('pageshow',e=>{if(e.persisted)changed();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopVoice();});
}

async function scan(input, zip, signal, progress){
  const before=revision;
  const data=await catalog(), allowed=new Set();
  for(const pack of Object.values(data.sources))for(const item of pack.entries)
    if(item.key.startsWith('audio:'))allowed.add(item.key);
  const files=zip?await zipEntries(input[0]):input.map(f=>({
    path:f.webkitRelativePath,size:f.size,read:async()=>new Uint8Array(await f.arrayBuffer())
  }));
  requireValue(files.length<=cap.names,'目录过大。请改选具体扩展的 audio 文件夹。');
  let bytes=0, invalid=0, duplicate=0;
  const chosen=[];
  for(const f of files){
    const key=candidateKey(f.path,f.size);
    if(!nativeEvents.has(key)&&!supported(key,allowed))continue;
    if(!f.read||f.size>cap.each||f.size<30){invalid++;continue;}
    chosen.push({...f,key});
    bytes+=f.size;
  }
  requireValue(chosen.length,'没有匹配的非音乐短音效。请核对目录和文件名。');
  requireValue(chosen.length<=cap.files&&bytes+weight(rows)<=cap.bytes,'容量上限为 8,000 条、512 MiB。请分包或先清理。');
  const decoder=new OfflineAudioContext(1,1,16000);
  const groups=new Map();
  for(const [i,item] of chosen.entries()){
    requireValue(!signal.aborted,'已取消，原有音效未变。');
    if(i%10===0)progress(i,chosen.length);
    const parts=item.path.split('/'), names=parts.map(lower);
    const overlay=names.lastIndexOf('resource_pak'), folder=names.lastIndexOf('audio');
    const group=overlay>=0&&overlay+1<folder?parts[overlay+1]:folder>0?parts[folder-1]:parts[0];
    if(groups.get(group)?.has(item.key)){duplicate++;continue;}
    try{
      const bytes=await item.read();
      requireValue(checkHeader(bytes,item.path));
      const spec=nativeEvents.get(item.key);
      if(spec)requireValue(await nativeMatch(item.key,bytes));
      const blob=new Blob([bytes]);
      const decoded=await decoder.decodeAudioData(bytes.buffer);
      requireValue(decoded.numberOfChannels<=2&&decoded.duration>0&&decoded.duration<=cap.seconds);
      if(!groups.has(group))groups.set(group,new Map());
      const clip={key:item.key,blob,seconds:decoded.duration};
      if(spec)clip.localHash=spec.digest;
      groups.get(group).set(item.key,clip);
    }catch{invalid++;}
  }
  requireValue(!signal.aborted,'已取消，原有音效未变。');
  requireValue(groups.size,'音效未通过格式检查。请检查文件是否损坏、超过 15 秒或含有多声道。');
  const layers=Array.from(groups,([name,map])=>({
    id:crypto.randomUUID(),name:name.slice(0,80),enabled:true,items:Array.from(map.values())
  })).sort((a,b)=>humanSort.compare(a.name,b.name));
  progress(chosen.length,chosen.length);
  await commit([...layers,...rows],before);
  pending=null;
  return '已导入 '+layers.reduce((n,p)=>n+p.items.length,0)+' 条'+(duplicate?'，同包重复 '+duplicate:'')+
    (invalid?'，格式或大小不符 '+invalid:'')+'。'+(storage?'仅存此浏览器。':'仅在本页面有效。');
}

function tag(type,cls,...values){
  const e=document.createElement(type);
  e.className=cls;for(const value of values)if(value!=null)e.append(value);
  return e;
}
const part=(cls,...values)=>tag('div',cls,...values);
function button(name,id,act,cls=''){
  const b=tag('button','pack-control '+cls,name);
  b.type='button';b.dataset.testid=id;b.onclick=act;return b;
}
function queryField(placeholder,id){
  const q=tag('input','pack-search');q.type='search';q.maxLength=96;
  q.dataset.testid=id;q.placeholder=placeholder;q.setAttribute('aria-label',placeholder);return q;
}
function addStyles(){
  if(document.getElementById('jy-voice-css'))return;
  const link=tag('link','');link.id='jy-voice-css';link.rel='stylesheet';link.href='./voice.css';document.head.append(link);
}
function fileName(key){
  if(nativeEvents.has(key))return nativeEvents.get(key).label;
  const id=key.split(/[/:]/).at(-1);
  const kind=key.replace(/^audio:/,'').split(/[/:]/)[0];
  if(key.startsWith('audio:card/common/'))return commonGear[id]||id;
  if(kind==='system')return effects[id.replace(/2$/,'')]||id;
  if(kind==='anim'){
    const group=key.slice(5).split('/')[0];
    return (effects[group]||cardMap.get(group)?.name||(group==='skillinvoke'?'技能发动':group))+' · '+id;
  }
  if(kind==='card')return cardMap.get(id)?.name||id;
  if(kind==='skill'&&id.startsWith('mobile_effect'))return '手杀演出 · '+id.slice(13);
  if(kind==='skill')return (skillMap.get(id)||skillMap.get(id.replace(digit,'')))?.name||id;
  return generalMap.get(id)?.name||id;
}
function listen(root,fn){
  for(const name of ['jiangyue-audio-changed','jiangyue-art-changed'])window.addEventListener(name,fn);
  root.closest('dialog')?.addEventListener('close',()=>{
    for(const name of ['jiangyue-audio-changed','jiangyue-art-changed'])window.removeEventListener(name,fn);
  },{once:true});
}

export async function mountVoice(root){
  addStyles();await audioReady;
  if(!root.isConnected)return;
  let ask='', view=30, operation=null, busy=false;
  const note=part('pack-notice');
  note.setAttribute('role','status');note.dataset.testid='voice-notice';
  const catalogCount=tag('span','pack-muted');
  const folderStats=tag('p','v-directory');folderStats.dataset.testid='voice-directory';
  const sourceTitle=tag('h3','','本机音效');
  const mix=button('','voice-enable',async()=>{
    try{
      const next=await setVoiceEnabled(!enabled||soundStatus()==='resume');
      note.textContent={on:active.size?'仅播放原包音效。摸牌轻放，切换回合静音。':'暂无可用音效，请先加载原包。',quiet:'音量为零，请调高效果音量。',off:'对局音效已关闭。',resume:'请再点一次恢复声音。'}[next];
    }catch{note.textContent='请在本机浏览器中启用 Web Audio。';}
  });
  const lvl=tag('input','');lvl.type='range';lvl.min='0';lvl.max='100';
  lvl.dataset.testid='voice-volume';lvl.value=Math.round(volume*100);lvl.setAttribute('aria-label','效果音量');
  const percent=tag('output','',lvl.value+'%');
  lvl.oninput=()=>{volume=Number(lvl.value)/100;percent.textContent=lvl.value+'%';if(gain)gain.gain.value=volume;};
  lvl.onchange=()=>{if(rememberSound)rememberMix();changed();};
  const drawSelect=tag('select','pack-control');
  drawSelect.dataset.testid='voice-draw';
  drawSelect.setAttribute('aria-label','摸牌声');
  for(const [key,label] of [['all','全桌'],['self','只听自己'],['off','关闭']])drawSelect.add(new Option(label,key));
  drawSelect.value=drawScope;
  drawSelect.onchange=()=>{
    if(!['all','self','off'].includes(drawSelect.value))return;
    drawScope=drawSelect.value;
    if(activeDraw)stopVoice();
    const saved=rememberMix();
    note.textContent=!saved?'浏览器未允许保存，仅在本页生效。':'仅改变原包摸牌声，武将和卡牌语音不变。';
  };
  const sticky=tag('input','');sticky.type='checkbox';sticky.dataset.testid='voice-remember';sticky.checked=rememberSound;
  sticky.onchange=()=>{
    rememberSound=sticky.checked;
    const ok=rememberMix();
    note.textContent=!ok?'浏览器未允许保存，仅在本页生效。':
      rememberSound?'已记住开关、音量和摸牌偏好。刷新后首次点击页面才会启用声音。':'下次刷新恢复默认开启，首次点按后播放。';
  };
  const cacheSelect=tag('select','pack-control');
  cacheSelect.setAttribute('aria-label','语音内存缓存上限');cacheSelect.dataset.testid='voice-budget';
  for(const value of ['auto','0','16','32','64','128','256']){
    const title=value==='auto'?'自动 · '+automatic+' MiB':value==='0'?'不保留解码结果':value+' MiB';
    cacheSelect.add(new Option(title,value));
  }
  cacheSelect.value=budget;
  cacheSelect.onchange=()=>{
    budget=cacheSelect.value;
    decodedClips.resize(budget==='auto'?automatic:Number(budget));
    try{localStorage.setItem(budgetKey,budget);}catch{}
    cacheReport();
  };
  const cacheUsage=tag('small','pack-muted');
  cacheUsage.dataset.testid='voice-usage';
  function cacheReport(){
    cacheUsage.textContent='当前 '+(decodedClips.used/MiB).toFixed(1)+' MiB · '+decodedClips.items.size+' 段';
  }
  const cacheView=tag('details','v-manual',tag('summary','','语音内存缓存'),
    part('v-line',cacheSelect,button('清空内存','voice-flush',()=>{
      decodedClips.clear();cacheReport();
    }),cacheUsage),
    tag('p','pack-muted','仅缓存听过的片段，按最近使用顺序保留。刷新页面或切换资源包会释放解码内存。浏览器可私有缓存原文件 7 天。'));
  cacheView.addEventListener('toggle',cacheReport);
  const updateCache=()=>{if(cacheView.open)cacheReport();};
  window.addEventListener('jiangyue-clip-ready',updateCache);
  root.closest('dialog')?.addEventListener('close',()=>window.removeEventListener('jiangyue-clip-ready',updateCache),{once:true});
  const halt=button('停止','voice-stop',()=>{stopVoice();note.textContent='已停止播放。';});
  const stopImport=button('取消读取','voice-cancel',()=>operation?.abort());
  stopImport.hidden=true;
  const chooseLast=button('使用刚选的包','voice-from-pack',()=>{if(pending)run(()=>importFiles(pending.files,pending.zip));});
  const sources=part('v-layers'), list=part('v-list');
  const search=queryField('查音效、技能或内部名','voice-search');
  search.oninput=()=>{view=30;displayList();};
  const folder=tag('input','pack-input'),zip=tag('input','pack-input');
  folder.type=zip.type='file';folder.multiple=true;folder.setAttribute('webkitdirectory','');zip.accept='.zip,application/zip';
  folder.dataset.testid='voice-folder';zip.dataset.testid='voice-zip';
  const browse=button('选择音效目录','voice-browse',()=>folder.click(),'primary');
  browse.hidden=!('webkitdirectory' in folder);
  const zipped=button('选择音效 ZIP','voice-from-zip',()=>zip.click());
  const consent=tag('input','');consent.type='checkbox';consent.dataset.testid='voice-consent';
  consent.onchange=()=>refreshPanel();
  for(const file of [folder,zip]){
    file.onchange=()=>{
      const files=Array.from(file.files);file.value='';
      if(files.length)run(()=>importFiles(files,file===zip));
    };
  }
  async function run(fn){
    if(busy)return;
    busy=true;
    refreshPanel();
    try{note.textContent=(await fn())||'';}
    catch(error){note.textContent=error?.message||'操作未完成。';}
    finally {busy=false;operation=null;stopImport.hidden=true;ask='';refreshPanel();}
  }
  async function importFiles(files,isZip){
    requireValue(consent.checked,'请先确认来源和文件类型。');
    operation=new AbortController();stopImport.hidden=false;
    note.textContent='正在检查本地目录…';
    return scan(files,isZip,operation.signal,(i,n)=>{
      note.textContent=i===n?'正在写入此浏览器…':'核验短音效 '+i+' / '+n;
      if(i===n)stopImport.hidden=true;
    });
  }
  function sourceAction(id,op){
    const i=rows.findIndex(r=>r.id===id);
    if(i<0&&id!=='all')return;
    const next=rows.slice();
    if(op==='delete'){
      if(ask!==id){ask=id;refreshPanel();return;}
      if(id==='all'){next.length=0;pending=null;}
      else next.splice(i,1);
    }else if(op==='enable')next[i]={...rows[i],enabled:!rows[i].enabled};
    else if(op==='up'&&i>0)[next[i-1],next[i]]=[next[i],next[i-1]];
    else if(op==='down'&&i<next.length-1)[next[i],next[i+1]]=[next[i+1],next[i]];
    run(async()=>{await commit(next,revision);return op==='delete'?'已移除本机音效。':'已更新本机音效顺序。';});
  }
  function displayList(){
    const q=lower(search.value.trim());
    const found=Array.from(active.values()).filter(x=>!q||lower(x.key+' '+fileName(x.key)+' '+x.pack).includes(q));
    found.sort((a,b)=>humanSort.compare(a.key,b.key));
    const visible=found.slice(0,view).map(entry=>{
      const b=button('试听','voice-preview',async()=>{
        try{
          await unlock();
          const played=await sound(entry.key,true);
          note.textContent=played?'正在试听 '+fileName(entry.key)+'。':'未播放，请核对声道、时长或页面状态。';
        }catch{note.textContent='浏览器未能解码或播放此条。';}
      });
      const row=part('v-item',tag('span','v-flag',classes[entry.key.slice(6).split('/')[0]]||'声音'),
        part('v-label',tag('b','',fileName(entry.key)),tag('small','',entry.key+' · '+entry.pack)),
        tag('small','',entry.digest?'按需':entry.seconds.toFixed(1)+' 秒'),b);
      row.dataset.testid='voice-entry';row.dataset.key=entry.key;
      return row;
    });
    if(!visible.length)visible.push(part('pack-empty',active.size?'没有匹配的声音。':'尚未加载原包音效，未匹配的事件保持安静。'));
    if(view<found.length)visible.push(button('再看 30 条','voice-more',()=>{view+=30;displayList();}));
    list.replaceChildren(...visible);
  }
  function refreshPanel(){
    mix.textContent=soundStatus()==='resume'?'恢复对局音效':enabled?'关闭对局音效':'开启对局音效';
    mix.setAttribute('aria-pressed',String(enabled));mix.disabled=false;
    chooseLast.hidden=!pending;
    if(pending)manual.open=true;
    for(const b of [browse,zipped,chooseLast])b.disabled=busy||!consent.checked;
    consent.disabled=busy;
    catalogCount.textContent='已匹配 '+active.size+' 条';
    const extra=Array.from(nativeEvents.keys()).filter(k=>active.has(k)).length;
    folderStats.textContent=mountName+' '+mounted.size+' 条 · 原包已核对 '+verifiedCount+' 条'+
      (extra?' · 客户端短音 '+extra+'/'+nativeEvents.size:'')+' · 按需解码。'+mountIssue;
    const layers=rows.map((item,i)=>{
      const buttons=[
        button('上移','voice-up',()=>sourceAction(item.id,'up')),
        button('下移','voice-down',()=>sourceAction(item.id,'down')),
        button(item.enabled?'停用':'启用','voice-toggle',()=>sourceAction(item.id,'enable')),
        button(item.id===ask?'确认移除':'移除','voice-remove',()=>sourceAction(item.id,'delete'),'danger')
      ];
      buttons[0].disabled=!i;buttons[1].disabled=i===rows.length-1;
      return part('pack-layer'+(item.enabled?'':' off'),part('pack-line',
        tag('b','',item.name),tag('small','pack-muted',item.items.length+' 条')),part('pack-actions',...buttons));
    });
    if(rows.length)layers.push(part('pack-actions',
      button(ask==='all'?'确认清空':'清空音效','voice-clear',()=>sourceAction('all','delete'),'danger')));
    if(ask)layers.push(button('取消移除','voice-keep',()=>{ask='';refreshPanel();}));
    if(mounted.size)layers.push(part('pack-layer',part('pack-line',tag('b','','本机原包'),tag('small','pack-muted',mounted.size+' 条'))));
    sources.replaceChildren(...layers);
    if(busy)for(const b of sources.querySelectorAll('button'))b.disabled=true;
    displayList();
  }
  const description=part('v-copy',
    tag('p','','可加选 audio 目录或 ZIP。支持 MP3、WAV、Ogg 与 Opus，单条至多 15 秒、2 MiB。'),
    tag('p','','对局声音默认开启，首次操作后可播放。右上角可随时关闭。浏览器导入优先于'+mountName+'，刷新清单请到“画面”。'),
    tag('p','','客户端专用音效按文件摘要核对。准备和互动道具音目前仅支持试听。'),
    tag('label','v-consent',consent,'单独导入到此浏览器时，我确认有权使用所选语音与短音效。背景音乐请单独选择。'));
  const manual=tag('details','v-manual',tag('summary','','另外导入到此浏览器'),description,
    part('pack-tools',browse,zipped,chooseLast,stopImport,folder,zip));
  manual.open=!mounted.size||!!pending;
  root.replaceChildren(part('pack-line',sourceTitle,catalogCount),folderStats,
    part('v-line',mix,tag('label','v-level','音量',lvl,percent),halt),
    part('v-line',tag('label','v-level','摸牌声',drawSelect),tag('small','pack-muted','只用原包短音，切换回合静音。')),
    tag('label','v-consent',sticky,'记住音效开关、音量和摸牌偏好'),note,cacheView,manual,
    part('v-split',part('v-side',tag('h4','','音效来源'),sources,tag('small','pack-muted',storage?'单独导入 '+(weight(rows)/MiB).toFixed(1)+' MiB · 不上传':'单独导入仅本页可用')),
      part('v-entries',search,list)));
  root.closest('dialog')?.addEventListener('close',()=>{operation?.abort();stopVoice();},{once:true});
  listen(root,refreshPanel);
  refreshPanel();
}

export async function mountIndex(root){
  addStyles();
  root.textContent='正在读取'+mountName+'…';
  const [data]=await Promise.all([catalog(), audioReady]);
  if(!root.isConnected)return;
  const source=tag('select','v-select');
  source.dataset.testid='index-pack';source.setAttribute('aria-label','上游包');
  for(const [id,name] of Object.entries(indexLabels)){
    const option=tag('option','',name);option.value=id;source.append(option);
  }
  const category=tag('select','v-select');
  category.dataset.testid='index-kind';category.setAttribute('aria-label','资源种类');
  // Keep frozen index order intact, but display numbered frames in playback order.
  let listed=[];
  function loadKinds(){
    const previous=category.value;
    const {entries}=data.sources[source.value];
    listed=entries.some(row=>row.key.startsWith('anim:'))?
      [...entries].sort((a,b)=>humanSort.compare(a.path,b.path)):entries;
    const choices=indexKinds.filter(([id])=>entries.some(item=>indexMatch(item.key,id)));
    category.replaceChildren(...choices.map(([id,label])=>{
      const option=tag('option','',label);option.value=id;return option;
    }));
    category.value=choices.some(([id])=>id===previous)?previous:'all';
  }
  loadKinds();
  const query=queryField('查路径、内部名或已知中文名','index-search');
  const filter=button('仅看缺项','index-missing',()=>{missing=!missing;redraw();});
  const summary=part('v-title');summary.dataset.testid='index-summary';
  const stats=part('v-counts');stats.dataset.testid='index-counts';stats.setAttribute('aria-live','polite');
  const listing=part('v-list');
  let missing=false,limit=30;
  function redraw(more=false){
    if(!more){limit=30;listing.scrollTop=0;}
    const pack=data.sources[source.value];
    summary.textContent=indexLabels[source.value]+' · '+pack.revision.slice(0,10)+' · 共 '+pack.entries.length+' 项';
    const q=lower(query.value.trim()), kind=category.value;
    const complete=({key})=>key.startsWith('audio:')?hasSound(key):!!asset(key);
    const group=listed.filter(e=>indexMatch(e.key,kind)&&(!q||
      lower(e.path+' '+e.key+' '+fileName(e.key)).includes(q)));
    const count=group.filter(complete).length;
    const selected=missing?group.filter(e=>!complete(e)):group;
    stats.textContent='内名匹配 '+count+' / '+group.length+' 项　·　当前列出 '+selected.length+' 项';
    filter.setAttribute('aria-pressed',String(missing));
    const cards=selected.slice(0,limit).map(row=>{
      const present=complete(row);
      const title=tag('b','',row.path);title.style.overflowWrap='anywhere';
      const description=tag('small','',row.key+'　/　'+row.blob.slice(0,10));
      const node=part('v-index-row',part('v-label',title,description),
        tag('span',present?'v-present':'pack-origin',present?'已匹配':'未导入'));
      node.dataset.testid='index-entry';node.dataset.key=row.key;
      return node;
    });
    if(!cards.length)cards.push(part('pack-empty','此筛选条件下没有文件。'));
    if(selected.length>limit)cards.push(button('再看 30 项','index-more',()=>{limit+=30;redraw(true);}));
    listing.replaceChildren(...cards);
  }
  source.onchange=()=>{loadKinds();redraw();};
  category.onchange=query.oninput=()=>redraw();
  root.replaceChildren(summary,
    part('v-copy',tag('p','','固定提交的文件名目录，仅含路径和 Git 标识。匹配按当前启用包的内名计算，不代表图像或录音已随附、字节完全相同或对应武将可选。')),
    part('pack-tools',source,category,filter),part('v-line',query),stats,listing);
  listen(root,()=>redraw());redraw();
}

useMixer({playCue,stopVoice,soundStatus,setVoiceEnabled,getVolume:()=>volume});
