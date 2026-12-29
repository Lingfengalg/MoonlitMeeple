// SPDX-License-Identifier: GPL-3.0-or-later
// Short non-musical effects supplied by the player. No remote sound, media tags or URLs.
import {useMixer} from './audio-bridge.js';
import roster from './rosters.js';
import { asset, zipEntries } from './pack.js';

const hasDOM=typeof window!=='undefined';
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
  ...Array.from(eventNames,id=>'audio:system/'+id)
]);
const digit=/[0-9]{1,2}$/;
const keyOf=(type,id)=>'audio:'+type+'/'+lower(id);
function simpleKey(key){
  return key.replace(/^audio:card\/(?:male|female)\//,'audio:card/');
}
export function soundKey(path) {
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
  if(type==='system'&&!eventNames.has(id))return '';
  if(suffix.length===3&&suffix[1]==='common'&&!Object.hasOwn(commonGear,id))return '';
  return keyOf(type,(suffix.length===3?suffix[1]+'/':'')+id);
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
  if(!catalogQuery)catalogQuery=fetch('./free-resources.json',{credentials:'omit',redirect:'error'})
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
  if(cue.kind==='skill'&&cue.title&&general){
    const key=visibleSkill(actor,cue.title);
    if(key)return [keyOf('skill',key+'_'+general),keyOf('skill',key)];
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

let rows=[], revision='', storage=true, channel, pending=null;
let active=new Map(), variants=new Map();
let enabled=false, volume=.4, context, gain, current, generation=0;
const lastChoice=new Map();
function synchronize(snapshot){
  stopVoice();
  rows=snapshot.rows;
  revision=snapshot.revision;
  active=new Map();
  for(const row of rows)if(row.enabled)
    for(const item of row.items)if(!active.has(item.key))active.set(item.key,{...item,pack:row.name});
  variants=new Map();
  for(const key of active.keys())if(key.startsWith('audio:skill/')&&digit.test(key)){
    const stem=key.replace(digit,'');
    if(!variants.has(stem))variants.set(stem,[]);
    variants.get(stem).push(key);
  }
  for(const keys of variants.values())keys.sort(humanSort.compare);
  if(!active.size)enabled=false;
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
export const audioReady=(async()=>{
  if(!hasDOM)return;
  try{
    await refresh();
    if(typeof BroadcastChannel==='function'){
      channel=new BroadcastChannel('jiangyue-voice-refresh');
      channel.onmessage=()=>refresh().catch(()=>{});
    }
  }catch{storage=false;}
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
  generation++;
  if(current){try{current.stop();}catch{} current.disconnect(); current=null;}
}
async function unlock(){
  if(!context){
    context=new AudioContext();
    gain=context.createGain();gain.gain.value=volume;gain.connect(context.destination);
  }
  if(context.state==='suspended')await context.resume();
  requireValue(context.state==='running','请在浏览器中允许本机声音。');
}
async function sound(key, preview=false){
  const entry=active.get(key);
  if(!entry||!context||context.state!=='running'||(!enabled&&!preview)||document.hidden)return false;
  stopVoice();const serial=generation;
  const decoded=await context.decodeAudioData(await entry.blob.arrayBuffer());
  if(serial!==generation||document.hidden||!decoded.duration||decoded.duration>cap.seconds||decoded.numberOfChannels>2)return false;
  const source=context.createBufferSource();
  source.buffer=decoded;
  source.connect(gain);
  source.onended=()=>{source.disconnect();if(current===source)current=null;};
  current=source;source.start(0);
  return true;
}
export function playCue(cue,state){
  if(!enabled||!active.size||!hasDOM||document.hidden)return false;
  for(const stem of cueNames(cue,state)){
    const matches=active.has(stem)?[stem]:variants.get(stem);
    if(!matches?.length)continue;
    const next=((lastChoice.get(stem)??-1)+1)%matches.length;
    lastChoice.set(stem,next);
    sound(matches[next]).catch(()=>{});
    return true;
  }
  return false;
}
if(hasDOM){
  window.addEventListener('jiangyue-local-folder',e=>{
    if(!Array.isArray(e.detail?.files))return;
    const items=e.detail.files.filter(f=>f instanceof File&&soundKey(f.webkitRelativePath));
    pending=items.length?items:null;
    window.dispatchEvent(new Event('jiangyue-audio-changed'));
  });
  window.addEventListener('pagehide',()=>{pending=null;enabled=false;stopVoice();});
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
    const key=soundKey(f.path);
    if(!supported(key,allowed))continue;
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
      const blob=new Blob([bytes]);
      const decoded=await decoder.decodeAudioData(bytes.buffer);
      requireValue(decoded.numberOfChannels<=2&&decoded.duration>0&&decoded.duration<=cap.seconds);
      if(!groups.has(group))groups.set(group,new Map());
      groups.get(group).set(item.key,{key:item.key,blob,seconds:decoded.duration});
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
  const id=key.split(/[/:]/).at(-1);
  const kind=key.replace(/^audio:/,'').split(/[/:]/)[0];
  if(key.startsWith('audio:card/common/'))return commonGear[id]||id;
  if(kind==='system')return effects[id.replace(/2$/,'')]||id;
  if(kind==='anim'){
    const group=key.slice(5).split('/')[0];
    return (effects[group]||cardMap.get(group)?.name||(group==='skillinvoke'?'技能发动':group))+' · '+id;
  }
  if(kind==='card')return cardMap.get(id)?.name||id;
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
  const sourceTitle=tag('h3','','本机音效');
  const mix=button('','voice-enable',async()=>{
    if(enabled){enabled=false;stopVoice();note.textContent='对局音效已关闭。';refreshPanel();return;}
    try{await unlock();enabled=true;note.textContent='本页面将跟随实际演出播放。';refreshPanel();}
    catch{note.textContent='请在本机浏览器中启用 Web Audio。';}
  });
  const lvl=tag('input','');lvl.type='range';lvl.min='0';lvl.max='100';
  lvl.dataset.testid='voice-volume';lvl.value=Math.round(volume*100);lvl.setAttribute('aria-label','效果音量');
  const percent=tag('output','',lvl.value+'%');
  lvl.oninput=()=>{volume=Number(lvl.value)/100;percent.textContent=lvl.value+'%';if(gain)gain.gain.value=volume;};
  const halt=button('停止','voice-stop',()=>{stopVoice();note.textContent='已停止播放。';});
  const stopImport=button('取消读取','voice-cancel',()=>operation?.abort());
  stopImport.hidden=true;
  const chooseLast=button('使用刚选的目录','voice-from-pack',()=>{if(pending)run(()=>importFiles(pending,false));});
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
          if(played)note.textContent='正在试听 '+fileName(entry.key)+'。';
        }catch{note.textContent='浏览器未能解码或播放此条。';}
      });
      const row=part('v-item',tag('span','v-flag',classes[entry.key.slice(6).split('/')[0]]||'声音'),
        part('v-label',tag('b','',fileName(entry.key)),tag('small','',entry.key+' · '+entry.pack)),
        tag('small','',entry.seconds.toFixed(1)+' 秒'),b);
      row.dataset.testid='voice-entry';row.dataset.key=entry.key;
      return row;
    });
    if(!visible.length)visible.push(part('pack-empty',active.size?'没有匹配的声音。':'尚未启用本机音效。'));
    if(view<found.length)visible.push(button('再看 30 条','voice-more',()=>{view+=30;displayList();}));
    list.replaceChildren(...visible);
  }
  function refreshPanel(){
    mix.textContent=enabled?'对局音效已开':'对局音效已关';
    mix.setAttribute('aria-pressed',String(enabled));mix.disabled=!active.size;
    chooseLast.hidden=!pending;
    for(const b of [browse,zipped,chooseLast])b.disabled=busy||!consent.checked;
    consent.disabled=busy;
    catalogCount.textContent='当前可用 '+active.size+' 条 · '+(weight(rows)/MiB).toFixed(1)+' MiB';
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
    sources.replaceChildren(...layers);
    if(busy)for(const b of sources.querySelectorAll('button'))b.disabled=true;
    displayList();
  }
  const description=part('v-copy',
    tag('p','','在 audio 目录下按技能、阵亡、胜利、卡牌和事件内名匹配。支持 MP3、WAV、Ogg 与 Opus，单条至多 15 秒、2 MiB。'),
    tag('p','','上方音效优先。此面板独立于图片，只有勾选并选择后才会读取。每次打开牌局默认静音，可手动试听。'),
    tag('label','v-consent',consent,'我有权使用所选的语音与短音效，文件不含音乐。'));
  root.replaceChildren(part('pack-line',sourceTitle,catalogCount),description,
    part('pack-tools',browse,zipped,chooseLast,stopImport,folder,zip),
    part('v-line',mix,tag('label','v-level','音量',lvl,percent),halt),note,
    part('v-split',part('v-side',tag('h4','','优先顺序'),sources,tag('small','pack-muted',storage?'仅存此浏览器 · 不上传':'仅本页面 · 不上传')),
      part('v-entries',search,list)));
  root.closest('dialog')?.addEventListener('close',()=>{operation?.abort();stopVoice();},{once:true});
  listen(root,refreshPanel);
  refreshPanel();
}

export async function mountIndex(root){
  addStyles();
  root.textContent='正在读取本机目录…';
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

useMixer({playCue,stopVoice});
