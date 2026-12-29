// SPDX-License-Identifier: GPL-3.0-or-later
// Presentation only. Resolve the local mobile_effect pack by stable image keys.
// No Lua/QML evaluation, game decisions, server requests or untrusted URLs.
import {asset} from './pack.js';

// Numbering and speech offsets correspond to the player's mobile_effect package.
const effects=[
  null,
  ['癫狂屠戮',3800,100],['无双 · 万军取首',4400,400],
  ['一破 · 卧龙出山',2700],['双连 · 一战成名',2800],['三连 · 举世皆惊',2800],
  ['四连 · 天下无敌',3500],['五连 · 诛天灭地',4000],['六连 · 诛天灭地',4000],
  ['七连 · 诛天灭地',4000],['傲视群雄',4000],['医术高超',2200],['妙手回春',2200]
];
export function mobileEffect(number,seq){
  if(!Number.isInteger(number)||!effects[number])return null;
  const [label,length,voiceDelay=0]=effects[number];
  return {kind:'mobile',number,label,seq,length,voiceDelay,voice:'audio:skill/mobile_effect'+number};
}
const array=x=>Array.isArray(x)?x:[];
const seat=id=>Number.isSafeInteger(id)&&id!==0;

// One private journal per viewer. Never deduce events from pictures, HP
// snapshots, translated text or the order in which the browser shows prompts.
export function createMobileEffects(){
  let room,me,cursor=0,first=false,turnKnown=false,roundKnown=false,deaths=0,finished=false;
  const heals=new Map(),rescues=new Map();
  function resetWindow(complete){
    first=turnKnown=roundKnown=complete;
    deaths=0;
    heals.clear();rescues.clear();
  }
  function reset(state){
    room=state?.code; me=state?.me;cursor=0;finished=false;
    resetWindow(false);
  }
  function recover(cue){
    const {actor,recoverBy,amount}=cue;
    if(!Number.isSafeInteger(amount)||amount<=0 || (recoverBy!==0&&!seat(recoverBy)))return;
    const self=recoverBy===actor || recoverBy===0;
    if(self?!turnKnown:!roundKnown)return;
    const table=self?heals:rescues;
    // Several different patients are not one rescue chain.
    const key=self?actor:String(recoverBy)+'/'+actor;
    const count=(table.get(key)||0)+amount;
    table.set(key,count%3);
    if(count>=3)return self?11:12;
  }
  function observeOne(cue){
    if(cue.kind==='start'){resetWindow(true);return;}
    if(cue.kind==='round'){
      roundKnown=true;rescues.clear();
      turnKnown=false;deaths=0;heals.clear();
      return;
    }
    if(!seat(cue.actor))return;
    if(cue.kind==='turn'){turnKnown=true;heals.clear();deaths=0;return;}
    if(cue.kind==='death'){
      const opening=first;
      first=false;
      if(turnKnown)deaths++;
      if(opening)return 3;
      // Deaths in the current turn count regardless of killer or cause.
      if(turnKnown && deaths>=2 && deaths<=7)return deaths+2;
    }else if(cue.kind==='damage'){
      const source=array(cue.targets)[0],loss=-cue.hpChange;
      if(seat(source) && source!==cue.actor && Number.isSafeInteger(cue.hpChange) && loss>=3)
        return loss===3?1:2;
    }else if(cue.kind==='recover')return recover(cue);
  }
  function consume(rows,out){
    for(const cue of array(rows)){
      if(!Number.isSafeInteger(cue?.seq) || cue.seq<=cursor)continue;
      if(cue.seq!==cursor+1)resetWindow(false);
      else if(cursor===0)resetWindow(true);
      cursor=cue.seq;
      const number=observeOne(cue);
      if(number && out)out.push(mobileEffect(number,cursor));
    }
  }
  function observe(previous,next,connected){
    const out=[];
    if(!next?.code || !['game','over'].includes(next.stage)){reset(null);return out;}
    const same=previous?.code===next.code && previous.me===next.me;
    const live=connected && same && ['room','game'].includes(previous.stage);
    const firstSnapshot=room!==next.code || me!==next.me || !same;
    if(firstSnapshot || (finished && next.stage==='game')){
      reset(next);
      if(same && previous.stage==='game')consume(previous.cues,null);
    }
    if(finished)return out;
    consume(next.cues,live?out:null);
    if(next.stage==='over'){
      finished=true;
      const winners=array(next.winners);
      // A public winner triggers the original closing flourish. The view
      // lacks team-kill penalties and player history, so no invented ranking.
      if(live && array(next.players).some(p=>seat(p?.id)&&winners.includes(p.id)))
        out.push(mobileEffect(10));
    }
    return out;
  }
  return {observe};
}

// Layer coordinates are percentages of a single responsive stage. A timing
// tuple is [progress, opacity, x%, y%, scale, rotation]. The existing effect
// group owns every animation, including the clock used by frame sequences.
const series=(key,count)=>Array.from({length:count},(_,i)=>key+i);
const show=(start=0,span=.12,zoom=.6,opacity=1)=>
  [[start,0,0,0,zoom],[start+span,opacity]];
const flash=(start,span,zoom=1.3)=>
  [[start,0,0,0,.42],[start+span*.32,1],[start+span,0,0,0,zoom]];
export function mobileLayers(number){
  const layers=[];
  function put(ids,rect,motion,sequence){
    const keys=(Array.isArray(ids)?ids:[ids]).map(id=>'mobilefx:'+id);
    layers.push({keys,rect,motion,sequence});
  }
  function impact(word,x,y,t){
    put(series('violence/boom',5),[x,y,34,55],flash(t,.12),[t,t+.115]);
    put(word,[x,y,20,35],show(t,.053,2.4));
  }
  function sword(){
    put('rampage/top_light',[50,16,100,50],show(.105,.14,1,.88));
    put('rampage/bottom_light',[50,84,100,50],show(.105,.14,1,.88));
    put(series('rampage/bg',8),[50,50,93,106],[[.02,0,0,0,.75],[.07,.9],[.28,1],[.3,0]],[.04,.28]);
    put(series('rampage/bgloop',8),[50,50,93,106],show(.255,.04,1),[.27,1,3]);
    put('rampage/sword',[50,46,78,99],[[0,0,0,-85],[.066,1,0,-3],[.081,1]]);
    put('rampage/sword_light',[50,46,78,99],flash(.06,.116,1.07));
  }
  function combo(){
    const fourth=number===6,single=number===3;
    const phrase=['wolongchushan','yizhanchengming','jushijiejing','tianxiawudi'][number-3];
    const stamp=[[0,0,77,0,.74],[.052,1,77,0,1.12],[.1,1,77],[.24,1,77],[.33,1]];
    put(series('combo/spray',8),[48,50,99,90],flash(0,.32,1.18),[.01,.3]);
    put('combo/ink_spot',[44,50,92,97],show(.03,.12,.47,.85));
    put('combo/ink_stroke',[63,50,69,65],[[.25,0,45,0,.28],[.355,1],[.69,.96,1,0,1.03]]);
    put('combo/plate_ink',[22,50,36,67],stamp);
    put(series('combo/plate',10),[22,50,36,67],stamp,[.035,.34]);
    put('combo/glow',[22,50,56,96],[[.025,0,50,0,.6],[.055,1,50],[.21,0,50,0,1.24]]);
    if(single||fourth){
      if(fourth)put(series('combo/quadra_fire',8),[50,50,91,100],flash(.045,.53,1.05),[.045,.56]);
      put(single?'combo/firstblood':'combo/quadra',[22,50,32,51],
        [[0,0,87,0,single?1.95:.3],[.09,1,87,0,1.08],[.21,1,87],[.33,1]]);
    }else{
      put('combo/blade',[22,49,32,60],[[0,0,170,-60],[.06,1,87],[.24,1,87],[.33,1]]);
      put('combo/blade_light',[50,48,53,85],flash(.015,.19,1.35));
      put(series('combo/blade_flash',7),[50,48,36,64],flash(.01,.24,1),[.03,.245]);
      put(number===4?'combo/double':'combo/triple',[14,50,17,37],
        [[0,0,-10],[.055,1,165],[.235,1,165],[.33,1]]);
      put('combo/kill',[30,50,17,37],[[0,0,335],[.055,1,165],[.235,1,165],[.33,1]]);
      put('violence/light',[50,50,69,94],flash(.045,.15,1.6));
    }
    put('combo/dot',[34,50,19,36],[[.28,0,95],[.47,1]]);
    [[85,27],[64,27],[88,69]].forEach(([x,y],i)=>
      put('combo/ink'+(i+1),[x,y,17,23],show(.37+i*.045,.065,.7)));
    put(series('combo/'+phrase,[8,6,6,9][number-3]),[65,50,59,44],
      fourth?[[.33,0],[.67,1],[.95,1]]:show(.315,.14,.83),[.32,fourth ? .72 : .63]);
    if(fourth)for(let i=0;i<4;i++){
      const t=.32+i*.083;
      put('combo/quadra_c'+(i+1),[44+i*14,50,16.2,38],
        [[t,0,0,0,2.35],[t+.047,1],[.64,1],[.72,0]]);
    }
  }
  if(number===1){
    sword();
    for(let i=0;i<4;i++)put('rampage/char'+(i+1),[21.5+i*19,51,20,38],show(.025+i*.034,.075,2.1));
  }else if(number===2){
    put(series('violence/fire',20),[46,50,98,110],show(.03,.124,.65),[.035,.74]);
    put('violence/char1',[40,32,23,39],[[.06,0,-160],[.14,1]]);
    put('violence/char2',[60,32,23,39],[[.06,0,160],[.14,1]]);
    put(series('violence/edge',5),[50,32,49,40],flash(.14,.24,1),[.15,.285]);
    put('violence/light',[50,32,58,87],flash(.135,.16,1.45));
    for(let i=0;i<4;i++)impact('violence/char'+(i+3),23+i*18,65,.28+i*.082);
  }else if(number>=3&&number<=6){
    combo();
  }else if(number>=7&&number<=9){
    sword();
    put('combo/'+(number-2),[40,32,21,38],show(.026,.09,2.3));
    put('combo/kill',[60,32,21,38],show(.026,.09,2.3));
    for(let i=0;i<4;i++)impact('combo/zhutianmiedi_'+(i+1),23+i*18,65,.245+i*.081);
  }else if(number===10){
    put('mvp/ribbon',[26,56,60,61],[[0,0,30],[.12,1]]);
    put(series('mvp/ribbon',8),[73,56,66,61],[[0,0,-30],[.12,1]],[.04,.98,5]);
    put(series('mvp/light',8),[50,48,78,95],show(.04,.12,.34),[.05,.98,5]);
    put('mvp/mvp',[50,47,60,53],show(.087,.1,1.74));
  }else if(number===11){
    put('heal/leaves1',[50,50,77,76],[[0,0,0,0,.7,10],[.18,1,0,0,1,10],[.55,1,0,0,1.1,25]]);
    put('heal/leaves2',[50,50,76,76],[[0,0,0,0,.7],[.18,1],[.55,1,0,0,1.2]]);
    put(series('heal/ginseng',10),[50,50,91,92],show(0,.19,.45),[.18,.59]);
    put('heal/heal',[50,50,68,46],show(0,.19,.8));
  }else if(number===12){
    put('rescue/petal1',[50,50,83,91],[[0,0,0,0,.35,-30],[.1,.84,0,0,.83,-6],[.72,1]]);
    put(series('rescue/rescue',10),[50,50,68,44],show(.04,.14,.78),[.06,.71]);
    [[21,33,200,-94,-46],[17,57,180,-80,40],[78,31,-25,92,-71]].forEach(([x,y,angle,dx,dy])=>{
      put(series('rescue/butterfly',13),[x,y,14,22],
        [[.05,0,0,0,.75,angle],[.19,1,0,0,1,angle],[.82,.94,dx,dy,1,angle+12]],[.07,.82,2]);
    });
    [[8,59,160],[91,76,30],[4,34,180],[69,11,-50],[22,14,220],[11,82,130]].forEach(([x,y,a],i)=>{
      put('rescue/petal2',[x,y,i%2?13:9,20],[[0,0,(50-x)*3,(50-y)*3,.27,a],[.19,.95,0,0,.83,a],[.76,1,0,0,1.14,a+29]]);
    });
  }
  return layers;
}

function keyframe([offset,opacity,x=0,y=0,scale=1,angle=0]){
  return {offset,opacity,transform:'translate(-50%,-50%) translate('+x+'%,'+y+'%) rotate('+angle+'deg) scale('+scale+')'};
}
function keyframes(motion){
  const frames=motion.map(keyframe);
  // Explicit end states avoid an implicit interpolation back to opacity:1.
  if(frames[0].offset>0)frames.unshift({...frames[0],offset:0});
  if(frames.at(-1).offset<1)frames.push({...frames.at(-1),offset:1});
  return frames;
}
function styles(){
  let link=document.getElementById('jiangyue-mobile-effects');
  if(!link){
    link=document.createElement('link');
    link.rel='stylesheet';link.id='jiangyue-mobile-effects';link.href='./mobile-effects.css';
    document.head.append(link);
  }
  return link;
}

// Reuse the group clock for reduced/fast mode, scheduled starts and immediate
// cancellation. Only the current frame of each active sequence is requested.
export function renderMobileEffect(group,item){
  if(!mobileEffect(item?.number) || typeof document==='undefined' || document.hidden ||
      globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
      !group?.part?.isConnected || group.part.closest('[data-motion="off"]'))return false;
  const pending=[];
  for(const layer of mobileLayers(item.number)){
    const files=[];
    for(const key of layer.keys){
      const src=asset(key);
      if(src)files.push({src,key});
    }
    if(files.length)pending.push({...layer,files});
  }
  if(!pending.length)return false;
  const link=styles();
  const stage=document.createElement('span');
  stage.className='mfx-stage';
  stage.setAttribute('aria-hidden','true');
  stage.dataset.testid='mobile-effect';
  stage.dataset.mobileFx=String(item.number);
  stage.dataset.label=effects[item.number][0];
  group.part.classList.add('mfx-scene');
  group.part.dataset.mobileFx=stage.dataset.mobileFx;
  if(!link.sheet){
    stage.hidden=true;
    link.addEventListener('load',()=>{stage.hidden=false;},{once:true});
  }
  group.part.append(stage);
  const clock=group.animate(stage,[{opacity:1},{opacity:1}]);
  for(const layer of pending){
    const img=document.createElement('img');
    img.className='mfx-sprite';img.alt='';img.draggable=false;img.decoding='async';
    const [x,y,w,h]=layer.rect;
    Object.assign(img.style,{left:x+'%',top:y+'%',width:w+'%',height:h+'%'});
    img.onerror=()=>{img.hidden=true;};
    img.onload=()=>{img.hidden=false;};
    stage.append(img);
    group.animate(img,keyframes(layer.motion));
    layer.img=img;
    layer.last=-1;
  }
  let frame;
  function tick(){
    if(!stage.isConnected || document.hidden || clock.playState==='idle')return;
    const t=clock.effect.getComputedTiming().progress||0;
    let working=false;
    for(const layer of pending){
      const {img,files,motion,sequence}=layer;
      if(t<motion[0][0]-.055){working=true;continue;}
      let index=0;
      if(sequence){
        const [begin,end,cycles=1]=sequence;
        const elapsed=Math.max(0,(t-begin)/(end-begin));
        index=elapsed>=1?files.length-1:Math.floor((elapsed*cycles%1)*files.length);
        if(t<end)working=true;
      }
      if(index===layer.last)continue;
      if(layer.last!==-1 && !img.complete){working=true;continue;}
      layer.last=index;
      img.dataset.asset=files[index].key;
      img.src=files[index].src;
    }
    if(working && t<1)frame=requestAnimationFrame(tick);
  }
  function stop(){if(frame!=null)cancelAnimationFrame(frame);}
  clock.finished.then(stop,stop);
  tick();
  return true;
}
