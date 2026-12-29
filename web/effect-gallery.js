// SPDX-License-Identifier: GPL-3.0-or-later
// An explicit local preview. No room data, synthetic game actions or websocket writes.
import {asset,bitmap,listAssets} from './pack.js';
import {mobileEffect,mobileLayers,renderMobileEffect} from './mobile-effects.js';
import {audioReady,hasSound,previewClip,stopVoice} from './voice.js';
const parts=(el,...items)=>{for(const item of items)if(item)el.append(item);return el;};
function tag(name,cls,...items){const node=document.createElement(name);node.className=cls;return parts(node,...items);}
const part=(cls,...items)=>tag('div',cls,...items);
function action(id,label,run,cls=''){
  const b=tag('button','pack-control '+cls,label);
  b.type='button';b.dataset.testid=id;b.onclick=run;return b;
}
const subtitles=['','一次受到 3 点来自他人的实际伤害','一次受到 4 点或以上来自他人的实际伤害',
  '本局首次阵亡','一回合内第二次阵亡','一回合内第三次阵亡','一回合内第四次阵亡',
  '一回合内第五次阵亡','一回合内第六次阵亡','一回合内第七次阵亡',
  '胜负确定时展示收尾画面，不评定个人名次','一回合内为自己累计回复 3 点',
  '一轮内为同一名其他角色累计回复 3 点'];
const covers=['','rampage/sword','violence/light','combo/firstblood','combo/double','combo/triple',
  'combo/quadra','combo/5','combo/6','combo/7','mvp/mvp','heal/heal','rescue/rescue9'];
const icons=['','伤','伤','破','连','连','连','连','连','连','胜','医','救'];
export async function mountGallery(root){
  if(!root.isConnected)return;
  if(!document.getElementById('jiangyue-fx-gallery')){
    const link=document.createElement('link');
    link.id='jiangyue-fx-gallery';link.href='./effect-gallery.css';link.rel='stylesheet';document.head.append(link);
  }
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const title=tag('h3','fxg-title');
  const description=tag('p','fxg-description');
  const board=part('fxg-board'),stage=part('fxg-stage'),poster=part('fxg-poster');
  const list=part('fxg-list'),count=tag('span','fxg-count');
  const status=tag('p','fxg-status');status.setAttribute('role','status');status.dataset.testid='gallery-status';
  const play=action('gallery-play','预览演出',()=>run(false),'primary');
  const voiced=action('gallery-voice','带语音预览',()=>run(true));
  const stop=action('gallery-stop','停止',()=>{clear();status.textContent='已停止。';});
  stop.disabled=true;
  const select=tag('select','pack-control fxg-select');select.setAttribute('aria-label','选择手杀特效');select.dataset.testid='gallery-select';
  const extra=tag('details','fxg-unused');
  let which=3,cleanup=null,selected=0;
  function clear(){
    selected++;
    cleanup?.();cleanup=null;stage.replaceChildren();poster.hidden=false;
    stop.disabled=true;board.classList.remove('playing');
  }
  function update(){
    clear();
    const data=listAssets('mobilefx:');
    const mapped=new Set();
    const rows=Array.from({length:12},(_,i)=>{
      const item=mobileEffect(i+1);
      const keys=new Set(mobileLayers(i+1).flatMap(layer=>layer.keys));
      for(const k of keys)mapped.add(k);
      const n=[...keys].filter(k=>asset(k)).length;
      return {...item,n,total:keys.size,voiced:hasSound(item.voice)};
    });
    count.textContent=rows.filter(row=>row.n===row.total).length+' / 12 组完整 · '+data.length+' 张图 · '+rows.filter(r=>r.voiced).length+' 条语音';
    list.replaceChildren(...rows.map(item=>{
      const b=action('gallery-choice','',()=>{which=item.number;update();},'fxg-row');
      b.dataset.number=item.number;b.setAttribute('aria-pressed',String(which===item.number));
      b.append(tag('span','fxg-stamp',icons[item.number]),tag('span','fxg-label',item.label),
        tag('small','fxg-tally',item.n+'/'+item.total));
      return b;
    }));
    select.replaceChildren(...rows.map(item=>new Option(item.label+'   '+item.n+'/'+item.total,item.number)));
    select.value=which;
    const item=rows[which-1];
    title.textContent=item.label;
    description.textContent=subtitles[which];
    const canAnimate=!reduced.matches&&typeof Element.prototype.animate==='function';
    play.disabled=!item.n||!canAnimate;
    voiced.disabled=play.disabled||!item.voiced;
    const cover=bitmap('mobilefx:'+covers[which],'fxg-cover');
    poster.replaceChildren(...[cover,tag('span','fxg-mark',item.n?'本机原包':'未找到此组图片')].filter(Boolean));
    status.textContent=!item.n?'请先装入含 mobile_effect 的本机包。':
      !canAnimate?'系统要求减少动态，已暂停演出。':item.n+'/'+item.total+' 张图已匹配 · '+
        (item.voiced?'语音可试听':'暂无对应语音')+' · 预览不改变对局';
    extra.replaceChildren();
    const spare=data.filter(v=>!mapped.has(v.key));
    extra.hidden=!spare.length;
    if(spare.length){
      const thumbs=part('fxg-thumbs');
      extra.append(tag('summary','',spare.length+' 张附加图 · 未用于对局'),thumbs);
      const fill=()=>{
        if(!extra.open||thumbs.children.length)return;
        for(const {key} of spare){
          const img=bitmap(key,'pack-thumb');
          if(!img)continue;
          thumbs.append(tag('figure','',img,tag('figcaption','',key.slice(key.lastIndexOf('/')+1))));
        }
      };
      extra.ontoggle=fill;fill();
    }
  }
  function run(withVoice){
    if(root.hidden||!root.isConnected||reduced.matches)return;
    clear();
    const ticket=selected, item=mobileEffect(which);
    const scene=tag('span','fx-scene');
    stage.append(scene);
    const animations=[];
    const group={part:scene,animate(el,frames){
      const a=el.animate(frames,{duration:item.length,easing:'linear',fill:'both'});
      animations.push(a);return a;
    }};
    cleanup=()=>{
      for(const a of animations)a.cancel();
      if(withVoice)stopVoice();
    };
    if(!renderMobileEffect(group,item)){clear();status.textContent='这一组缺少图片。';return;}
    poster.hidden=true;stop.disabled=false;board.classList.add('playing');
    status.textContent='预览中 · '+item.label+(withVoice?' · 语音已开':' · 静音');
    if(withVoice)previewClip(item.voice).then(played=>{
      if(!played&&ticket===selected)status.textContent='图片已载入，这条语音未播放。';
    }).catch(()=>{if(ticket===selected)status.textContent='无法播放这条本机语音。';});
    animations[0].finished.then(()=>{
      if(ticket!==selected)return;
      clear();status.textContent='预览结束，可重新播放。';
    },()=>{});
  }
  select.onchange=()=>{which=Number(select.value);update();};
  parts(board,stage,poster);
  const heading=part('fxg-head',tag('h3','fxg-title','手杀演出'),count);
  const panel=part('fxg-demo',select,board,title,description,part('fxg-actions',play,voiced,stop),status,extra);
  root.replaceChildren(heading,part('fxg-grid',list,panel));
  const dialog=root.closest('dialog');
  const reset=()=>{if(root.hidden||document.hidden)clear();};
  const observer=new MutationObserver(reset);observer.observe(root,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',reset);
  reduced.addEventListener?.('change',update);
  window.addEventListener('jiangyue-art-changed',update);
  window.addEventListener('jiangyue-audio-changed',update);
  dialog?.addEventListener('close',()=>{
    clear();observer.disconnect();document.removeEventListener('visibilitychange',reset);
    window.removeEventListener('jiangyue-art-changed',update);
    window.removeEventListener('jiangyue-audio-changed',update);
    reduced.removeEventListener?.('change',update);
  },{once:true});
  update();await audioReady;
  if(root.isConnected)update();
}
