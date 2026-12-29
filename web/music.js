// SPDX-License-Identifier: GPL-3.0-or-later
// Only files explicitly selected on the local device enter the library. No URL field,
// archive scan, network stream, media in game packets or full-track decoding.
const MiB=1024*1024, MAX_FILE=64*MiB, MAX_TOTAL=256*MiB, MAX_COUNT=48;
const formats={mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',opus:'audio/ogg',m4a:'audio/mp4',flac:'audio/flac'};
const storeName='jiangyue-local-music-v1';
const valid=(ok,message='文件损坏或不是支持的音频')=>{if (!ok) throw new Error(message);};
const bytes=async(blob,start,n)=>new Uint8Array(await blob.slice(start,start+n).arrayBuffer());
const text=(a,i,n)=>String.fromCharCode(...a.subarray(i,i+n));
const u32=(a,i,little=false)=>new DataView(a.buffer,a.byteOffset,a.length).getUint32(i,little);

// Skip potentially large artwork/metadata fields by offset. A generic MP4,
// video or playlist isn't accepted just because it has a music extension.
async function checkM4a(file,header){
  valid(text(header,4,4)==='ftyp');
  let media=false, sound=false, budget=100;
  async function boxes(start,end,path){
    for(let at=start;at<end;){
      valid(--budget>=0 && at+8<=end);
      const h=await bytes(file,at,24), type=text(h,4,4);
      let size=u32(h,0), offset=8;
      if(size===1){valid(h.length>=16 && u32(h,8)===0);size=u32(h,12);offset=16;}
      else if(size===0)size=end-at;
      valid(size>=offset && at+size<=end);
      const next=path+'/'+type;
      if(next==='/mdat' && size>offset)media=true;
      else if(['/moov','/moov/trak','/moov/trak/mdia'].includes(next)){
        await boxes(at+offset,at+size,next);
      }else if(next==='/moov/trak/mdia/hdlr'){
        valid(size>=offset+12);
        const kind=text(await bytes(file,at+offset+8,4),0,4);
        valid(kind!=='vide','不支持视频');
        if(kind==='soun')sound=true;
      }
      at+=size;
    }
  }
  await boxes(0,file.size,'');
  valid(media && sound);
}

async function inspect(file){
  valid(file instanceof File && file.size>32 && file.name.length<=200 &&
    !/[\\/:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(file.name));
  valid(file.size<=MAX_FILE,'单曲超过 64 MiB');
  const ext=/\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
  valid(Object.hasOwn(formats,ext) &&
    (!file.type || /^(?:audio\/[\w.+-]+|application\/(?:ogg|octet-stream))$/i.test(file.type)),'不支持此文件类型');
  const h=await bytes(file,0,4096);
  if(ext==='wav'){
    valid(text(h,0,4)==='RIFF' && text(h,8,4)==='WAVE' && u32(h,4,true)+8<=file.size);
    let fmt=false, samples=false;
    for(let at=12, count=0;at+8<=file.size && count++<64;){
      const c=at+24<=h.length?h.subarray(at,at+24):await bytes(file,at,24);
      const length=u32(c,4,true);
      valid(at+8+length<=file.size);
      if(text(c,0,4)==='fmt ')fmt=length>=16 && !!(c[8]||c[9]) && !!(c[10]||c[11]) && !!u32(c,12,true);
      if(text(c,0,4)==='data' && length>0)samples=true;
      if(fmt && samples)break;
      at+=8+length+(length%2);
    }
    valid(fmt && samples);
  }else if(ext==='mp3'){
    let at=0;
    if(text(h,0,3)==='ID3'){
      valid(h[3]>=2 && h[3]<=4 && h.subarray(6,10).every(n=>n<128));
      at=10+h.subarray(6,10).reduce((sum,n)=>sum*128+n,0);
      if(h[3]===4 && (h[5]&16))at+=10;
    }
    const frame=at?await bytes(file,at,4):h;
    valid(at+32<file.size && frame[0]===255 && (frame[1]&230)===226 &&
      (frame[1]&24)!==8 && (frame[2]>>4)>0 && (frame[2]>>4)<15 && (frame[2]&12)!==12);
  }else if(ext==='m4a'){
    await checkM4a(file,h);
  }else if(ext==='flac'){
    valid(text(h,0,4)==='fLaC' && (h[4]&127)===0 && (u32(h,4)&0xffffff)===34 && file.size>42);
  }else{
    valid(text(h,0,4)==='OggS' && h[4]===0 && (h[5]&2) && h[26]>0);
    const i=27+h[26];
    valid(text(h,i,8)==='OpusHead' || (ext==='ogg' && h[i]===1 && text(h,i+1,6)==='vorbis'));
  }
  return file.slice(0,file.size,formats[ext]);
}

// Pickers may assign fresh modification times to the same file. Read only
// same-name, same-size candidates, in small blocks (never a full decoded song).
async function sameFile(left,right){
  if(!(left instanceof Blob)||!(right instanceof Blob)||left.size!==right.size)return false;
  for(let pos=0;pos<left.size;pos+=256*1024){
    const n=Math.min(256*1024,left.size-pos);
    const [a,b]=await Promise.all([bytes(left,pos,n),bytes(right,pos,n)]);
    if(a.length!==n||b.length!==n||a.some((v,i)=>v!==b[i]))return false;
  }
  return true;
}

// Keep the small catalog separate from the media. Each edit is atomic and
// revision-checked so a second tab cannot silently undo another tab's edits.
function openLibrary(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(storeName,1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('catalog');
      request.result.createObjectStore('tracks');
    };
    let blocked=false;
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>{blocked=true;reject(new Error('存储繁忙'));};
    request.onsuccess=()=>{
      if(blocked){request.result.close();return;}
      request.result.onversionchange=()=>request.result.close();
      resolve(request.result);
    };
  });
}
function read(db,store,id){
  return new Promise((resolve,reject)=>{
    const q=db.transaction(store,'readonly').objectStore(store).get(id);
    q.onsuccess=()=>resolve(q.result);
    q.onerror=()=>reject(q.error);
  });
}
function write(db,revision,rows,insert,remove){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['catalog','tracks'],'readwrite');
    const meta=tx.objectStore('catalog'), media=tx.objectStore('tracks');
    const q=meta.get('list');
    let changed=false;
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(changed?new Error('changed'):tx.error);
    q.onsuccess=()=>{
      if((q.result?.revision||0)!==revision){changed=true;tx.abort();return;}
      for(const id of remove)media.delete(id);
      for(const [id,blob] of insert)media.add(blob,id);
      meta.put({revision:revision+1,rows},'list');
    };
  });
}

function element(tag,cls,...items){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  node.append(...items);
  return node;
}
const part=(cls,...items)=>element('div',cls,...items);
function mark(node,id){node.dataset.testid='music-'+id;return node;}
function control(id,label,fn,cls=''){
  const button=mark(element('button','pack-control '+cls,label),id);
  button.type='button';button.onclick=fn;return button;
}
function range(id,label,max){
  const input=mark(element('input',''),id);
  input.type='range';input.min='0';input.max=String(max);input.step='1';
  input.setAttribute('aria-label',label);
  return input;
}
function clock(time){
  if(!Number.isFinite(time)||time<0)return '0:00';
  return Math.floor(time/60)+':'+String(Math.floor(time%60)).padStart(2,'0');
}
const size=bytes=>bytes>=MiB?(bytes/MiB).toFixed(1)+' MiB':Math.ceil(bytes/1024)+' KiB';
const total=rows=>rows.reduce((sum,row)=>sum+row.size,0);
function loadSettings(){
  try{
    const saved=JSON.parse(localStorage.getItem(storeName)||'{}');
    if(saved && typeof saved==='object')return saved;
  }catch{}
  return {};
}

function createPlayer(){
  const saved=loadSettings(), audio=new Audio();
  audio.preload='metadata';
  audio.muted=true;
  audio.volume=Number.isInteger(saved.volume) && saved.volume>=0 && saved.volume<=100?saved.volume/100:0.28;
  audio.loop=saved.loop==='one';
  let db=null, channel=null, revision=0, rows=[], selected='', url='';
  let token=0, firstPlay=true, busy=true, pending=false, ask='', stale=false;
  const memory=new Map();
  const source=mark(element('small','mu-source','正在打开曲库…'),'source');
  const title=mark(element('h3','mu-title','本机音乐'),'title');
  const status=mark(part('mu-status',''),'status');
  status.setAttribute('role','status');
  const input=mark(element('input','pack-input'),'files');
  input.type='file';input.multiple=true;input.hidden=true;
  input.accept=Object.keys(formats).map(ext=>'.'+ext).join(',');
  const add=control('add','选择本机音乐',()=>input.click(),'primary');
  const native=control('desktop','载入客户端音乐',async()=>{
    if(busy || native.disabled)return;
    native.disabled=true;
    try{
      const response=await fetch('/_local/desktop-track',{headers:{'X-Moonlit-Desktop':'1'},
        cache:'no-store',mode:'same-origin',credentials:'omit',redirect:'error'});
      if(!response.ok || response.headers.get('content-type')!=='audio/mpeg')throw Error('missing track');
      const file=new File([await response.blob()],'新月杀 · 本机音乐.mp3',{type:'audio/mpeg'});
      importFiles([file]);
    }catch{tell('未找到已关联的本机音乐。可用「选择本机音乐」从客户端的 audio/system 目录载入。',true);}
    finally{native.disabled=busy || rows.length>=MAX_COUNT;}
  });
  native.hidden=location.protocol!=='http:' || !['127.0.0.1','localhost'].includes(location.hostname);
  const clear=control('clear','清空曲库',()=>erase('all'),'danger');
  const list=mark(part('mu-list'),'list');
  const count=mark(element('span','mu-count'),'count');
  const seek=range('seek','播放进度',1000), volume=range('volume','音乐音量',100);
  const elapsed=element('time','mu-time'), duration=element('time','mu-time');
  const percent=element('output','mu-level');
  const play=control('play','播放',()=>{
    if(!audio.paused){audio.pause();sync();return;}
    if(!selected)return;
    if(firstPlay){audio.muted=false;firstPlay=false;}
    if(!url || audio.error)choose(selected,true);
    else start(token);
  },'mu-play');
  const prev=control('prev','上一首',()=>step(-1,!audio.paused));
  const next=control('next','下一首',()=>step(1,!audio.paused));
  const mute=control('mute','取消静音',()=>{
    firstPlay=false;audio.muted=!audio.muted;sync();
  });
  const loop=mark(element('select','mu-loop'),'loop');
  loop.setAttribute('aria-label','循环方式');
  loop.append(new Option('列表循环','list'),new Option('单曲循环','one'));
  loop.value=audio.loop?'one':'list';
  loop.onchange=()=>{audio.loop=loop.value==='one';save();};
  volume.oninput=()=>{
    audio.volume=Number(volume.value)/100;
    sync();
  };
  volume.onchange=save;
  seek.oninput=()=>{
    if(Number.isFinite(audio.duration) && audio.duration>0)audio.currentTime=audio.duration*Number(seek.value)/1000;
    progress();
  };
  const disk=part('mu-disc');
  disk.setAttribute('aria-hidden','true');
  const badge=element('span','mu-badge');
  const player=part('mu-player',
    part('mu-front',disk,part('mu-now',badge,title,source)),
    part('mu-progress',elapsed,seek,duration),
    part('mu-transport',prev,play,next),
    part('mu-settings',mute,volume,percent,loop));
  const left=part('mu-left',player,
    element('p','mu-hint','仅选择你有权使用的本机音频。音乐不会上传，也不会发给其他座位。关闭面板后可继续播放，刷新后需手动播放。'),
    element('p','mu-hint','MP3、WAV、Ogg、Opus、M4A、FLAC。每首最多 64 MiB，共 48 首、256 MiB。实际支持取决于浏览器。'));
  const right=part('mu-right',part('mu-top',element('h3','','本机曲库'),count),
    part('mu-tools',add,input,native,clear),status,list);
  const panel=part('mu-layout',left,right);
  function save(){
    try{localStorage.setItem(storeName,JSON.stringify({
      selected,volume:Math.round(audio.volume*100),loop:loop.value
    }));}catch{}
  }
  function tell(message,bad=false){
    status.textContent=message;
    status.classList.toggle('issue',bad);
  }
  function progress(){
    const d=audio.duration,t=audio.currentTime;
    const ok=!!url && Number.isFinite(d) && d>0;
    seek.disabled=!ok;
    seek.value=ok?String(Math.min(1000,Math.round(1000*t/d))):'0';
    elapsed.textContent=clock(ok?t:0);
    duration.textContent=ok?clock(d):'–:––';
    seek.setAttribute('aria-valuetext',elapsed.textContent+' / '+duration.textContent);
  }
  function sync(){
    const playing=!audio.paused && !audio.ended;
    play.textContent=playing?'暂停':'播放';
    play.title=firstPlay?'播放并开启本页音乐':play.textContent;
    play.setAttribute('aria-pressed',String(playing));
    play.disabled=!selected || pending;
    next.disabled=prev.disabled=rows.length<2;
    mute.textContent=audio.muted?'取消静音':'静音';
    mute.setAttribute('aria-pressed',String(audio.muted));
    volume.value=String(Math.round(audio.volume*100));
    percent.textContent=volume.value+'%';
    badge.textContent=!selected?'待选曲':pending?'读取中':playing?(audio.muted||!audio.volume?'静音播放':'正在播放'):
      (firstPlay?'待播放 · 默认静音':'已暂停');
    player.classList.toggle('playing',playing);
    progress();
  }
  function draw(){
    const current=rows.find(item=>item.id===selected);
    title.textContent=current?.name||'本机音乐';
    title.title=current?.name||'';
    source.textContent=db?'当前浏览器 · 已连接本机曲库':'仅本页 · 刷新后不保留';
    add.disabled=native.disabled=busy || rows.length>=MAX_COUNT;
    clear.disabled=busy || !rows.length;
    clear.textContent=ask==='all'?'确认清空':'清空曲库';
    count.textContent=rows.length+' 首 · '+size(total(rows));
    list.replaceChildren(...rows.map((item,i)=>{
      const pick=control('select','',()=>{
        if(item.id!==selected || audio.error)choose(item.id,false);
        else if(ask){ask='';draw();}
      },'mu-select');
      pick.setAttribute('aria-pressed',String(item.id===selected));
      pick.append(element('span','mu-number',String(i+1).padStart(2,'0')),
        part('mu-label',element('b','',item.name),element('small','',size(item.size))));
      pick.title=item.name;
      const remove=control('remove',ask===item.id?'确认移除':'移除',()=>erase(item.id),'danger');
      remove.disabled=busy;
      remove.setAttribute('aria-label',remove.textContent+' '+item.name);
      return mark(part('mu-row',pick,remove),'track');
    }));
    if(!rows.length)list.append(part('mu-empty',element('b','','曲库还是空的'),
      element('p','','可一次选择多首音乐。选好后，按「播放」开始。')));
    sync();
  }
  function release(){
    ++token;
    pending=false;
    audio.pause();audio.removeAttribute('src');audio.load();
    if(url)URL.revokeObjectURL(url);
    url='';
  }
  async function start(at){
    if(!url || at!==token)return;
    try{
      await audio.play();
      if(at===token)sync();
    }catch(err){
      if(at!==token || err.name==='AbortError')return;
      tell(err.name==='NotAllowedError'?'请再按一次播放。':'浏览器无法播放这首音乐，请移除或换用其他格式。',true);
      sync();
    }
  }
  async function choose(id,playNow){
    release();
    const at=token;
    ask='';
    const item=rows.find(row=>row.id===id);
    selected=item?.id||'';
    pending=!!item;
    draw();save();
    if(!item)return;
    try{
      const file=db?await read(db,'tracks',id):memory.get(id);
      if(at!==token)return;
      valid(file instanceof Blob && file.size===item.size && file.size<=MAX_FILE &&
        Object.values(formats).includes(file.type));
      url=URL.createObjectURL(file);
      audio.src=url;
      pending=false;
      sync();
      if(playNow)await start(at);
    }catch{
      if(at!==token)return;
      pending=false;
      tell('这首音乐已不可用，请移除后重新选择。',true);sync();
    }
  }
  function step(offset,playNow){
    if(!rows.length)return;
    const i=rows.findIndex(row=>row.id===selected);
    return choose(rows[(i+offset+rows.length)%rows.length].id,playNow);
  }
  audio.onended=()=>{if(url && audio.ended && !audio.loop && !firstPlay)step(1,true);};
  audio.onplay=audio.onpause=audio.onvolumechange=sync;
  audio.onloadedmetadata=audio.ondurationchange=audio.ontimeupdate=progress;
  audio.onerror=()=>{
    if(url && audio.error){
      tell('浏览器无法解码当前文件，请移除或换用其他格式。',true);sync();
    }
  };
  window.addEventListener('pagehide',event=>{
    if(event.persisted)audio.pause();
    else{release();channel?.close();db?.close();}
  });

  async function restore(){
    const record=await read(db,'catalog','list');
    if(record && record.revision===revision)return;
    const candidates=record?.rows||[];
    valid(Array.isArray(candidates) && candidates.length<=MAX_COUNT && candidates.every(item=>
      typeof item.id==='string' && item.id!=='all' && typeof item.name==='string' && item.name.length<=200 &&
      Number.isSafeInteger(item.size) && item.size>0 && item.size<=MAX_FILE) && total(candidates)<=MAX_TOTAL);
    rows=candidates;revision=record?.revision||0;ask='';
    if(rows.some(item=>item.id===selected))draw();
    else{
      const last=rows.find(item=>item.id===saved.selected);
      await choose(last?.id||rows[0]?.id,false);
    }
  }
  async function edit(action){
    if(busy){stale=true;return;}
    busy=true;draw();
    try{await action();}
    catch(err){
      if(err?.message==='changed'){
        tell('另一页刚改动了曲库，已重新读取，请重试。',true);stale=true;
      }else{
        tell('保存失败，请检查本机存储权限与可用空间。',true);
      }
    }finally{
      busy=false;ask='';draw();
      if(stale && db){stale=false;edit(restore);}
    }
  }
  async function commit(nextRows,insert,remove){
    if(db){
      await write(db,revision,nextRows,insert,remove);
      revision++;
      channel?.postMessage('changed');
    }else{
      for(const id of remove)memory.delete(id);
      for(const [id,file] of insert)memory.set(id,file);
    }
    rows=nextRows;
    if(!rows.some(item=>item.id===selected))await choose(rows[0]?.id,false);
  }
  function erase(id){
    if(ask!==id){ask=id;draw();return;}
    edit(async()=>{
      const drop=rows.filter(item=>id==='all'||item.id===id);
      await commit(rows.filter(item=>!drop.includes(item)),[],drop.map(item=>item.id));
      tell(id==='all'?'已清空本机曲库，原文件不受影响。':'已移除本机副本。');
    });
  }
  input.onchange=()=>{
    const files=Array.from(input.files||[]);
    input.value='';
    importFiles(files);
  };
  function importFiles(files){
    if(!files.length)return;
    edit(async()=>{
      const list=[...rows],insert=[];
      let used=total(list),why='',compared=0;
      tell('正在检查音频文件…');
      for(const file of files.slice(0,MAX_COUNT)){
        if(list.length===MAX_COUNT){why='已达到 48 首上限';break;}
        if(used+file.size>MAX_TOTAL){why='超过曲库容量';continue;}
        let duplicate=false;
        for(const item of list){
          if(item.name!==file.name||item.size!==file.size)continue;
          compared+=file.size;
          if(compared>MAX_TOTAL){why='同名文件过多，请分批选择';duplicate=true;break;}
          const next=insert.find(pair=>pair[0]===item.id);
          const other=next?next[1]:db?await read(db,'tracks',item.id):memory.get(item.id);
          if(await sameFile(file,other)){duplicate=true;why='重复文件';break;}
        }
        if(duplicate)continue;
        let blob;
        try{blob=await inspect(file);}
        catch(err){why=err?.constructor===Error?err.message:'读取失败';continue;}
        const id=crypto.randomUUID();
        list.push({id,name:file.name,size:file.size,modified:file.lastModified});
        insert.push([id,blob]);used+=file.size;
      }
      if(insert.length)await commit(list,insert,[]);
      const rejected=files.length-insert.length;
      tell('已加入 '+insert.length+' 首'+(rejected?' · 跳过 '+rejected+' 首（'+(why||'超出数量限制')+'）':''),!!rejected);
    });
  }
  async function init(){
    try{
      db=await openLibrary();
      await restore();
      if(typeof BroadcastChannel==='function'){
        try{
          channel=new BroadcastChannel(storeName);
          channel.onmessage=()=>edit(restore);
        }catch{}
      }
    }catch{
      db?.close();db=null;
      tell('浏览器存储不可用，本次选择只在本页保留。',true);
    }
    busy=false;draw();
  }
  draw();
  return {panel,ready:init(),refresh:()=>{if(db)return edit(restore);}};
}

// Reparent one panel when reopening the dialog. No extra listeners, players
// or playback restart when switching tabs, opening the catalog or resuming.
let instance;
export async function mountMusic(root){
  if(!document.getElementById('jy-music-css')){
    const style=element('link','');
    style.id='jy-music-css';style.rel='stylesheet';style.href='./music.css';
    document.head.append(style);
  }
  const existing=!!instance;
  instance??=createPlayer();
  root.replaceChildren(instance.panel);
  await instance.ready;
  if(existing)await instance.refresh();
}
