// SPDX-License-Identifier: GPL-3.0-or-later
// The compact view only changes presentation. It never sorts IDs sent to Lua.
export const orders = Object.freeze([['deal','发牌'],['type','类别'],['suit','花色'],['pip','点数']]);
const suits = new Map([['♠',1],['黑桃',1],['♥',2],['红桃',2],['♣',3],['梅花',3],['♦',4],['方块',4]]);
const pip = card => (Number(card.number) || ({A:1,J:11,Q:12,K:13})[card.number] || 14);
const suit = card => suits.get(card.suit) || 5;
const type = card => ['基本','锦囊','装备'].findIndex(s => (card.type || '').startsWith(s)) + 1 || 4;
export function handOrder(hand,order){
  const compare = {
    suit:(a,b)=>suit(a)-suit(b)||pip(a)-pip(b),
    pip:(a,b)=>pip(a)-pip(b)||suit(a)-suit(b),
    type:(a,b)=>type(a)-type(b)||(a.name||'').localeCompare(b.name||'','zh-Hans-CN')||suit(a)-suit(b)||pip(a)-pip(b),
  };
  return orders.some(([k])=>k===order) && order!=='deal' ? [...hand].sort(compare[order]) : hand;
}

// A swipe must start vertically. Horizontal panning and pinch zoom remain native.
export function gestureIntent(gesture,event){
  const dx=event.clientX-gesture.x, dy=event.clientY-gesture.y;
  if (!gesture.touch) return Math.hypot(dx,dy) >= 7 ? 'aim':'wait';
  if (Math.abs(dx)<9 && Math.abs(dy)<12) return 'wait';
  return dy<-11 && -dy>Math.abs(dx)*1.1 ? 'aim':'scroll';
}

// Long-press a face or skill to read its description, including disabled choices.
// This timer holds only a DOM reference and is invalidated on every repaint.
export function touchDetails(stage,open) {
  let press, swallow=false;
  function cancel(){
    if(press)clearTimeout(press.timer);
    press=null;
  }
  stage.addEventListener('pointerdown',event=>{
    cancel();swallow=false;
    if(event.pointerType!=='touch'||!event.isPrimary||event.target.closest('.mini'))return;
    const wrap=event.target.closest('.hand .card-wrap,.skills .skill-wrap,.seats .actor');
    const info=wrap?.querySelector('[data-testid=card-info],[data-testid=skill-info],[data-testid=player-info]');
    if(!info)return;
    const timer=setTimeout(()=>{
      if(!stage.contains(info))return cancel();
      cancel();swallow=true;open(info.dataset.testid,info.dataset.id);
    },440);
    press={x:event.clientX,y:event.clientY,id:event.pointerId,timer};
  },true);
  stage.addEventListener('contextmenu',e=>{
    if((press||swallow)&&e.target.closest('.hand,.skills,.seats'))e.preventDefault();
  });
  // When showModal() opens under a held finger, Chromium retargets the
  // synthetic release click to the dialog backdrop. Cancel exactly this click.
  window.addEventListener('pointerdown',()=>{swallow=false;},true);
  window.addEventListener('click',event=>{
    if(!event.detail||!swallow)return;
    swallow=false;
    event.stopImmediatePropagation();event.preventDefault();
  },true);
  window.addEventListener('pointermove',event=>{
    if(press&&(event.pointerId!==press.id||Math.hypot(event.clientX-press.x,event.clientY-press.y)>8))cancel();
  },{passive:true});
  for(const name of ['pointerup','pointercancel','blur','pagehide'])window.addEventListener(name,cancel,true);
  stage.addEventListener('scroll',cancel,true);
  return cancel;
}

// A browser can consume the first tap after a drag to stop native inertia.
// Recover only a separate, brief, single-finger press on the same enabled
// confirmation button. A redraw, movement, second finger or cancel disarms it.
export function explicitTouchConfirm(stage) {
  let pending, lateClick=false, timeout;
  function reset(){pending=null;clearTimeout(timeout);}
  window.addEventListener('pointerdown',e=>{
    reset();lateClick=false;
    if(e.pointerType!=='touch'||!e.isPrimary||e.button!==0||!e.isTrusted)return;
    const b=e.target.closest('[data-testid=confirm]:enabled');
    if(!b||!stage.contains(b))return;
    pending={b,id:e.pointerId,x:e.clientX,y:e.clientY,start:e.timeStamp};
  },true);
  const moved=e=>pending&&(pending.id!==e.pointerId||Math.hypot(e.clientX-pending.x,e.clientY-pending.y)>9);
  window.addEventListener('pointermove',e=>{if(moved(e))reset();},{capture:true,passive:true});
  for (const key of ['pointercancel','blur','pagehide','keydown','scroll']) window.addEventListener(key,reset,true);
  window.addEventListener('pointerup',e=>{
    if(!pending||moved(e)||!e.isTrusted||e.timeStamp-pending.start>500)return reset();
    const {b}=pending;
    if(!b.contains(document.elementFromPoint(e.clientX,e.clientY)))return reset();
    timeout=setTimeout(()=>{
      if(!pending||document.hidden||b.disabled||!stage.contains(b)||document.querySelector('dialog[open]'))return reset();
      reset();lateClick=true;b.click();
    },165);
  },true);
  window.addEventListener('click',e=>{
    reset();
    if(lateClick&&e.isTrusted&&e.detail){
      lateClick=false;e.preventDefault();e.stopImmediatePropagation();
    }
  },true);
}
