// SPDX-License-Identifier: GPL-3.0-or-later
// One context. A click enables event sounds on this device, never music.
let mixer, context, wanted=true, installed=false, withVoices=false, attempt=0;
const pref='jiangyue.voice.preferred.v1';
try{wanted=localStorage.getItem(pref)!=='off';}catch{}
const update=()=>window.dispatchEvent(new Event('jiangyue-audio-changed'));
export function useMixer(value){mixer=value;}
export function manualSound(value){wanted=value;attempt++;if(!value)stopVoice();}
export function voiceContext(){
  if(!context||context.state==='closed'){
    const Audio=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!Audio)throw new Error('当前浏览器不支持网页声音。');
    context=new Audio();
    context.addEventListener?.('statechange',update);
  }
  return context;
}
export function soundStatus(){
  if(!wanted)return 'off';
  if(!context)return 'armed';
  if(context.state!=='running')return 'resume';
  if(mixer?.getVolume()===0)return 'quiet';
  if(withVoices&&mixer?.soundStatus()!=='on')return 'resume';
  return 'on';
}
const ranges={"wood":[0.121,0.245],"stone":[0.436,0.238],"tick":[0.744,0.21],"roll":[1.024,0.744],"slide":[1.838,0.24],"impact":[2.148,0.55],"lock":[2.768,0.186],"paper":[3.024,0.515]};
const timbres={
  place:['wood',1,.88],capture:['impact',1.13,1],stone:['stone',1.17,.9],
  play:['slide',1.03,.42],deal:['paper',1.07,.85],dice:['roll',1.14,1.15],
  tile:['stone',.86,.84],tap:['tick',1.22,.54],equip:['lock',.93,.53],
  clash:['lock',1.31,.56],hit:['impact',.85,1.15],finish:['wood',.76,1.15]
};
// Tabletop-only cues. FreeKill never falls through to these samples.
let sample,requested=0,latest=-Infinity;
const live=new Set();
function loadBank(){
  if(!sample)sample=fetch('./table-foley.mp3',{mode:'same-origin',redirect:'error'}).then(async r=>{
    if(!r.ok)throw Error('missing effects');
    const data=await r.arrayBuffer();
    if(data.byteLength!==18240)throw Error('invalid effects');
    const buffer=await context.decodeAudioData(data);
    if(buffer.duration<3.55||buffer.duration>3.77)throw Error('invalid duration');
    return buffer;
  }).catch(e=>{sample=null;throw e;});
  return sample;
}
function silence(){
  requested++;
  for(const node of live)try{node.stop();}catch{}
  live.clear();
}
export function stopVoice(){silence();mixer?.stopVoice();}
export function deskCue(key){
  if(withVoices||document.hidden||soundStatus()!=='on'||!Object.hasOwn(timbres,key))return false;
  const t=performance.now();
  if(t-latest<38&&key!=='finish')return false;
  latest=t;
  const epoch=requested;
  loadBank().then(buffer=>{
    if(epoch!==requested||soundStatus()!=='on'||document.hidden||performance.now()-t>900)return;
    if(live.size>=3){const first=live.values().next().value;first.stop();live.delete(first);}
    const [slot,speed,level]=timbres[key], [offset,duration]=ranges[slot];
    const node=context.createBufferSource(), gain=context.createGain();
    node.buffer=buffer;node.playbackRate.value=speed;
    gain.gain.value=(mixer?.getVolume()??.40)*level;
    node.connect(gain);gain.connect(context.destination);
    node.onended=()=>{live.delete(node);node.disconnect();gain.disconnect();};
    live.add(node);node.start(0,offset,duration);
  }).catch(()=>window.dispatchEvent(new Event('jiangyue-voice-error')));
  return true;
}
export function playCue(cue,state){
  if(!cue||cue.kind==='turn'||soundStatus()!=='on'||document.hidden)return false;
  return mixer?.playCue(cue,state)===true;
}
async function enable(){
  const ctx=voiceContext(), version=++attempt;
  const promise=ctx.state==='running'?Promise.resolve():ctx.resume();
  const module=withVoices?import('./voice.js').catch(()=>null):null;
  await promise;
  if(version!==attempt||!wanted||document.hidden)return soundStatus();
  if(ctx.state!=='running')throw Error('请点按启声');
  if(!withVoices)loadBank().catch(()=>{});
  if(module)await module;
  if(version!==attempt||!wanted||document.hidden)return soundStatus();
  if(withVoices&&!mixer){
    window.dispatchEvent(new Event('jiangyue-voice-error'));
    throw Error('语音模块未能载入');
  }
  if(mixer)await mixer.setVoiceEnabled(true,true);
  update();return soundStatus();
}
export function armVoice(voices=true){
  if(installed)return;
  installed=true;withVoices=voices;
  let opening=0;
  const first=e=>{
    if(opening||!wanted||!e.isTrusted||document.hidden||!['armed','resume'].includes(soundStatus())||
      e.target?.closest?.('[data-testid="sound-switch"],[data-testid="voice-enable"],[data-testid="resources"],[data-testid="catalog"],#local-packs'))return;
    const key=attempt+1;
    opening=key;
    enable().catch(update).finally(()=>{if(opening===key)opening=0;});
  };
  for(const name of ['pointerdown','touchend','keydown','click'])
    window.addEventListener(name,first,{capture:true,passive:true});
  window.addEventListener('pagehide',()=>{opening=0;attempt++;stopVoice();});
  window.addEventListener('pageshow',e=>{
    if(e.persisted){try{wanted=localStorage.getItem(pref)!=='off';}catch{}update();}
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){opening=0;attempt++;stopVoice();}
    else update();
  });
}
export async function quickSound(){
  const mode=soundStatus();
  if(mode==='quiet')return mode;
  wanted=mode==='off'||mode==='resume';
  if(!wanted){
    attempt++;stopVoice();
    if(mixer)await mixer.setVoiceEnabled(false,true);
    else try{localStorage.setItem(pref,'off');}catch{}
  }else{
    if(!mixer)try{localStorage.setItem(pref,'on');}catch{}
    let guard;
    try{
      await Promise.race([enable(),new Promise((_,fail)=>{guard=setTimeout(()=>fail(Error('请点按启声')),4000);})]);
    }finally{clearTimeout(guard);}
  }
  update();return soundStatus();
}
export function mountSoundButton(slot){
  armVoice(false);
  const btn=document.createElement('button');
  btn.type='button';btn.dataset.testid='sound-switch';slot.append(btn);
  const sync=()=>{
    const mode=soundStatus(),on=mode==='on'||mode==='armed';
    btn.setAttribute('aria-pressed',String(on));
    btn.textContent=on?'声音开':mode==='resume'?'点按启声':'声音关';
    btn.title=on?'关闭对局声音':'开启对局声音';
  };
  btn.addEventListener('click',async()=>{
    btn.disabled=true;
    try{await quickSound();sync();}catch{btn.textContent='点按启声';}finally{btn.disabled=false;}
  });
  window.addEventListener('jiangyue-audio-changed',sync);
  sync();
}
