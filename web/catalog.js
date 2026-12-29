// SPDX-License-Identifier: GPL-3.0-or-later
// Loaded on demand. Only descriptive public data from tools/coverage.py.
import * as art from './art.js';
import data from './rosters.js';
import { bitmap, magnify } from './pack.js';
const css = document.createElement('link');
css.rel = 'stylesheet';
css.href = './catalog.css';
document.head.append(css);

function el(tag, cls, ...children) {
  const x = document.createElement(tag);
  if (cls) x.className = cls;
  for (const c of children.flat(Infinity)) if (c != null && typeof c !== 'boolean') x.append(c);
  return x;
}
function button(label,cls,fn,testid) {
  const b=el('button',cls,label);
  b.type='button';
  b.onclick=fn;
  if (testid) b.dataset.testid=testid;
  return b;
}
function filter(label,items,fn) {
  const input=el('select','index-filter');
  input.setAttribute('aria-label',label);
  input.append(new Option(label,''),...items.map(([k,name])=>new Option(name,k)));
  input.onchange=fn;
  return input;
}
const shortPack = k => (data.packs[k]||k).replace('十周年-','');
function drawing(x,thumbnail=false) {
  let svg;
  if (x.kingdom && typeof art.portrait==='function') svg=art.portrait(x,thumbnail);
  else svg=art.cardPicture(x,thumbnail)||art.emblem(x.kingdom ? art.insignia(x) : art.illustration(x));
  const cover=el('div','index-hero',svg);
  cover.dataset.faction=x.kingdom||'牌';
  const label=!svg.dataset.asset?'回退':svg.dataset.art==='avatar'?'小头像':
    svg.dataset.art==='alternate'?'同人物异版':'';
  if(svg.dataset.art==='alternate'){
    cover.dataset.alternate=svg.dataset.asset;
    cover.title=svg.title;
  }
  if(label)cover.append(el('span','pack-miss',label));
  return cover;
}
function description(x, choose) {
  const picture=drawing(x), source=picture.firstElementChild.dataset.origin||'江月回退图';
  const main=picture.firstElementChild;
  if(main.dataset.asset)picture.prepend(magnify(main,x.name));
  const heads=el('div','index-headshot',picture,
    el('div','index-profile',el('p','',shortPack(x.pack)), el('h3','',x.name),
      el('p','',x.kingdom ? x.kingdom+' · 体力 '+x.hp+'/'+x.maxHp : x.type),
      el('p','index-credit',source),
      x.kingdom && el('div','index-variants',magnify(bitmap('avatar:'+x.key,'index-avatar'),x.name+' · 头像'),
        magnify(bitmap('dual:'+x.key,'index-dual'),x.name+' · 双将图'))));
  const abilities=x.skills || [{name:x.type+'牌',desc:x.desc}];
  const summary=el('div','index-skills',abilities.map(s =>
    el('section','',el('h4','',s.key&&bitmap('skill:'+s.key,'pack-small'),s.name,s.lord && el('span','index-tag','主公技')),
       el('p','',s.desc||'请在对局中查看当前效果。'))));
  const pick=choose && button('选择「'+x.name+'」','btn primary',()=>choose(x.key),'catalog-pick');
  return pick ? [heads,summary,pick] : [heads,summary];
}
export function openCatalog(opts={}) {
  if (document.getElementById('jiangyue-catalog')) return;
  const picking=typeof opts.pick==='function';
  const popup=el('dialog','index-dialog');
  popup.id='jiangyue-catalog';
  popup.setAttribute('aria-label',picking?'自由点将':'图鉴');
  popup.dataset.testid='catalog-dialog';
  let cards=false, selected=null, page=0, results=[];
  const search=el('input','index-query');
  search.type='search';
  search.maxLength=50;
  search.autocomplete='off';
  search.dataset.testid='catalog-search';
  search.setAttribute('aria-label','检索武将、卡牌或技能');
  const close=button(art.icon('close'),'btn mini',()=>popup.close(),'catalog-close');
  close.setAttribute('aria-label','关闭图鉴');
  const generalTab=button(picking?'自由点将':'武将','index-tab',()=>setMode(false),'catalog-generals');
  const cardTab=button('卡牌','index-tab',()=>setMode(true),'catalog-cards');
  const count=el('span','index-count');
  const timer=el('span','index-timer');
  timer.setAttribute('role','timer');
  const bar=el('header','index-top',art.icon('history'),generalTab,!picking&&cardTab,picking&&timer,count,close);
  const filters=el('div','index-filters');
  const list=el('div','index-grid');
  const detail=el('div','index-info');
  const prev=button('上页','btn compact',()=>move(-1),'catalog-prev');
  const next=button('下页','btn compact',()=>move(1),'catalog-next');
  const pages=el('span','');
  const pager=el('footer','index-page',prev,pages,next);
  let pack,group,items;
  const pick=picking?key=>{ popup.close(); opts.pick(key); }:null;
  const perPage=12;
  const back=button('返回列表','btn compact index-back',()=>{popup.classList.remove('index-show');list.querySelector('[aria-pressed="true"]')?.focus();},'catalog-back');
  function focusItem(item,open) {
    selected=item;
    for (const tile of list.querySelectorAll('button'))
      tile.setAttribute('aria-pressed',String(tile.dataset.key===item?.key));
    detail.replaceChildren(...(item?[back,...description(item,pick)]:[]));
    if (open) popup.classList.add('index-show');
    detail.scrollTop=0;
  }
  function drawPage() {
    const length=results.length;
    const maxPage=Math.max(1,Math.ceil(length/perPage));
    page=Math.min(page,maxPage-1);
    const batch=results.slice(page*perPage,(page+1)*perPage);
    count.textContent=length+' '+(cards?'种':'名');
    pages.textContent=(page+1)+' / '+maxPage;
    prev.disabled=page<=0;
    next.disabled=page>=maxPage-1;
    const tiles=batch.map(x=>{
      const t=button([drawing(x,true),el('strong','',x.name),
        el('span','index-brief',x.kingdom ? x.kingdom+' · '+shortPack(x.pack) : x.type)],
        'index-tile',()=>focusItem(x,true),'catalog-item');
      t.dataset.key=x.key;
      const alt=t.querySelector('img[data-art="alternate"]');
      t.setAttribute('aria-label',x.name+' '+shortPack(x.pack)+(alt?' · '+alt.alt:''));
      return t;
    });
    if (!tiles.length) tiles.push(el('p','index-empty','没有匹配的条目，试试其他名称或取消筛选。'));
    list.replaceChildren(...tiles);
    list.scrollTop=0;
    popup.classList.remove('index-show');
    focusItem(batch.includes(selected)?selected:batch[0],false);
  }
  function move(delta){ page+=delta;drawPage(); }
  function searchNow() {
    const q=search.value.trim().toLowerCase();
    results=items.filter(x=>{
      if (pack.value && x.pack!==pack.value) return false;
      if (group.value && (x.kingdom||x.type)!==group.value) return false;
      if (!q) return true;
      return [x.name,x.key,x.desc,...(x.skills||[]).flatMap(s=>[s.name,s.key,s.desc])]
        .some(s=>s?.toLowerCase().includes(q));
    });
    page=0;
    drawPage();
  }
  function setMode(value) {
    cards=value;
    generalTab.setAttribute('aria-pressed',String(!cards));
    cardTab.setAttribute('aria-pressed',String(cards));
    items=cards ? data.cards : data.generals.filter(x=>!opts.pack || opts.pack==='fusion' || x.pack==='standard' ||
      (opts.pack==='tenyear'&&!data.mobile.includes(x.pack)) ||
      (opts.pack==='mobile'&&data.mobile.includes(x.pack)));
    search.value='';
    search.placeholder=cards?'搜索牌名或效果':'搜索武将、技能或效果';
    const pkg=[...new Set(items.map(x=>x.pack))];
    pack=filter('所有扩展',pkg.map(k=>[k,shortPack(k)]),searchNow);
    const groupNames=cards?['基本','锦囊','装备']:[...new Set(['魏','蜀','吴','群','晋','神','野',...items.map(x=>x.kingdom)])];
    group=filter(cards?'所有类别':'所有势力',groupNames.filter(k=>items.some(x=>(x.kingdom||x.type)===k)).map(k=>[k,k]),searchNow);
    pack.disabled=pkg.length<=1;
    filters.replaceChildren(search,group,pack);
    searchNow();
  }
  search.oninput=searchNow;
  popup.append(bar,filters,el('div','index-layout',el('div','index-main',list,pager),detail));
  document.body.append(popup);
  window.addEventListener('jiangyue-art-changed',drawPage);
  popup.addEventListener('close',()=>{
    window.removeEventListener('jiangyue-art-changed',drawPage);popup.remove();
  },{once:true});
  popup.addEventListener('click',e=>{
    if(e.target!==popup)return;
    const r=popup.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)popup.close();
  });
  setMode(false);
  popup.showModal();
  if (picking) {
    const root=document.getElementById('app');
    function syncTimer() {
      if (!root.querySelector('[data-testid="pick-general"]')) { popup.close(); return; }
      const source=root.querySelector('[data-testid="countdown"]');
      timer.textContent=source?.textContent.replace(/^剩余\s*/,'')||'';
      timer.classList.toggle('urgent',!!source?.classList.contains('urgent'));
    }
    const observer=new MutationObserver(syncTimer);
    observer.observe(root,{childList:true,subtree:true});
    popup.addEventListener('close',()=>observer.disconnect(),{once:true});
    syncTimer();
  }
  if (matchMedia('(min-width: 850px)').matches) search.focus();
}
