// SPDX-License-Identifier: GPL-3.0-or-later
// The client only selects public actions. Server snapshots never include the opposing hand.
const sessions = new WeakMap();
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
})[c]);
const ranks = "A23456789TJQK";
const suits = "CDHS";
const marks = "♣♦♥♠";
const names = ["梅花","方块","红桃","黑桃"];
const patterns = [
  [], ["m3"], ["m1","m5"], ["m1","m3","m5"], ["l1","r1","l5","r5"],
  ["l1","r1","m3","l5","r5"], ["l1","r1","l3","r3","l5","r5"],
  ["l1","r1","m2","l3","r3","l5","r5"], ["l1","r1","m2","l3","r3","m4","l5","r5"],
  ["l1","r1","la","ra","m3","lb","rb","l5","r5"],
  ["l1","r1","mu","la","ra","lb","rb","md","l5","r5"]
];
function face(code, interactive=false, available=false, selected=false, discarding=false) {
  if (!/^[A2-9TJQK][CDHS]$/.test(code)) return "";
  const n = ranks.indexOf(code[0])+1, suit = suits.indexOf(code[1]);
  const mark = marks[suit], red = suit===1 || suit===2;
  const label = code[0]==="T" ? "10" : code[0], title = names[suit]+label;
  const index = `<span class="cb-index">${label}<small>${mark}</small></span>`;
  const inside = n<=10
    ? `<span class="cb-pips">${patterns[n].map(k=>`<i class="cb-${k}">${mark}</i>`).join("")}</span>`
    : `<span class="cb-court"><i>${mark}</i><b>${label}</b><i>${mark}</i></span>`;
  const tag = interactive ? "button" : "span";
  const action = discarding ? "选择" : "打出";
  const attrs = interactive ? `type="button" data-card="${code}" ${available?"":"disabled"} ${discarding?`aria-pressed="${selected}"`:""}` : 'role="img"';
  return `<${tag} class="cb-card cb-face ${red?"cb-red":""} ${n===1?"cb-ace":""} ${selected?"cb-picked":""}" ${attrs} aria-label="${interactive?action:""}${title}">${index}${inside}${index}</${tag}>`;
}
function back() {
  return '<span class="cb-card cb-back" aria-hidden="true"><i>◆</i></span>';
}
function backs(n) {
  return Array.from({length:n},back).join("");
}
function track(p, pid, name) {
  const i = pid-1, score = p.scores[i], prev = p.previous[i];
  const cells = Array.from({length:120}, (_,j)=>{
    const k = j+1;
    return `<i class="${k===score?"cb-now":k===prev?"cb-prev":""}"></i>`;
  }).join("");
  return `<section class="cb-runner cb-seat-${pid} ${!p.over && p.turn===pid?"cb-active":""}">
    <div><b>${esc(name)}</b>${pid===p.dealer?'<em>庄</em>':""}<strong>${score}</strong><span>/ 121</span></div>
    <div class="cb-rail" role="img" aria-label="目前 ${score} 分，前一位置 ${prev} 分">${cells}</div>
  </section>`;
}
function scoreSheet(p, name) {
  return `<section class="cb-account">
    <h2>${p.over?esc(p.message):"本副计分"}<small>公共底牌 ${face(p.starter)}</small></h2>
    ${p.summary.map(r=>`<div class="cb-bill cb-seat-${r.pid}">
        <div class="cb-set">${r.cards.map(c=>face(c)).join("")}</div>
        <div><b>${r.crib?"庄家摇篮":esc(name(r.pid))+"手牌"}</b><small>${Object.entries(r.parts).map(([k,v])=>esc(k)+" +"+v).join("　")||"本组未得分"}</small></div>
        <strong>+${r.points}</strong>
      </div>`).join("")}
    </section>`;
}
function field(p, mine) {
  const settled = !p.pile.length && p.lastPile.length>0;
  const pile = settled ? p.lastPile : p.pile;
  const phase = p.over?"本局结束":p.phase==="discard"?"送入摇篮":p.phase==="cut"?"切取底牌":"本段合计";
  return `<div class="cb-center">
    <div class="cb-pools">
      <div class="cb-object"><div class="cb-stock">${back()}${back()}${p.starter ? face(p.starter) : back()}</div>
        <small>${p.starter?"公共底牌":"待切底牌"}</small></div>
      <div class="cb-middle">
        <div class="cb-dial" aria-label="${phase} ${p.count}">
          <span>${phase}</span><strong>${p.count}</strong><small>上限 31</small>
        </div>
      </div>
      <div class="cb-object"><div class="cb-cradle" aria-label="摇篮已有 ${p.cribCount} 张">
        ${p.cribCount?backs(p.cribCount):'<span class="cb-slot">◆</span>'}</div>
        <small>庄家摇篮　${p.cribCount}/4</small></div>
    </div>
    ${pile.length ? `<div class="cb-trick ${settled?"cb-settled":""}">
       <small>${settled?"上段 · 已归零":"本段出牌"}</small>
       <div>${pile.map(row=>`<span class="cb-played cb-seat-${row.pid}">${face(row.card)}<em>${row.pid===mine?"我":row.pid+" 号"}</em></span>`).join("")}</div>
      </div>` : `<div class="cb-tablemark">♠　十五与三十一各 2 分　♠</div>`}
  </div>`;
}
const rules = `<h2>克里比奇 · 双人规则</h2>
<p>先到 121 分的一方立即获胜。每副 52 张牌，双方轮流坐庄。A 算 1 点，J、Q、K 各算 10 点，顺子按牌面大小，A 只能接 2。</p>
<h3>一　送牌与底牌</h3><p>从六张手牌中选两张送入庄家的摇篮，余四张留在自己手里。闲家切出一张公共底牌。若翻出 J，庄家立得 2 分。</p>
<h3>二　凑分</h3><p>闲家先打，每次一张，总和不能超过 31。凑到 15 或 31 加 2 分。连续同点 2、3、4 张分别加 2、6、12 分。末尾数张恰好连成顺子，按最长长度加分，次序不限。</p>
<p>无牌可接会自动让过。双方都不能出时，末张得 1 分，已达 31 则不另加。合计归零，对方先出，没牌时由仍有牌的一方继续。</p>
<h3>三　计手与摇篮</h3><p>按闲家手牌、庄家手牌、庄家摇篮依次结算，每组都加入公共底牌。每种凑成 15 的组合得 2 分，每对 2 分，每种最长顺子按长度得分。同花四张 4 分，底牌也同花 5 分，摇篮须五张全同花。手中或摇篮里的 J 与底牌同花，再加 1 分。</p>`;
function prompt(p, me, mine) {
  if (p.over) return p.message;
  if (p.phase==="show") return p.ready.includes(me) ? "已确认，等对方换庄" : mine ? "核对得分后，确认换庄" : "等闲家确认本副得分";
  if (p.phase==="discard" && p.hand.length===6) return p.dealer===me ? "选两张送入自己的摇篮" : "选两张送给庄家";
  if (!mine) return p.phase==="cut" ? "等闲家切底牌" : p.phase==="discard" ? "等庄家送牌" : "等待对方出牌";
  if (p.phase==="cut") return "选择从牌堆顶端切走的张数";
  return `点击手牌出牌，最多再加 ${31-p.count} 点`;
}
function controls(p, me, mine) {
  if (p.over) return "";
  if (p.phase==="discard" && p.hand.length===6) return `<button class="cb-action" type="button" data-do="discard" disabled>送入摇篮 · 0/2</button>`;
  if (!mine) return "";
  if (p.phase==="cut") return `<label class="cb-cut">切 <output>20</output> 张<input type="range" min="4" max="36" value="20" aria-label="切走张数"></label>
    <button class="cb-action" type="button" data-do="cut">翻开底牌</button>`;
  if (p.phase==="show") return '<button class="cb-action" type="button" data-do="next">确认换庄</button>';
  return "";
}
function logs(p) {
  return `<ol class="cb-log">${p.history.slice().reverse().map(t=>`<li>${esc(t)}</li>`).join("")}</ol>`;
}

export function render(root, state, send) {
  const p = state.position, me = state.me, foe = 3-me, mine = !p.over && p.turn===me;
  const key = [state.code, me, p.handNo].join("-");
  let local = sessions.get(root);
  if (!local || local.key!==key) {
    local = {key, chosen:new Set()};
    sessions.set(root,local);
  }
  const chosen = local.chosen;
  if (p.phase!=="discard" || p.hand.length!==6) chosen.clear();
  for (const c of chosen) if (!p.hand.includes(c)) chosen.delete(c);
  const who = id => state.players.find(pl=>pl.id===id);
  const name = id => id===me?"我":who(id)?.name || id+" 号";
  const discarding = p.phase==="discard" && p.hand.length===6;
  const title = p.over?"已结束":p.phase==="show"?"计手":p.phase==="cut"?"切牌":p.phase==="discard"?"送牌":"凑分";
  const decision = prompt(p,me,mine);
  const show = p.summary.length>0;
  root.className="cribbage";
  root.innerHTML=`<div class="cb-game ${show?"cb-show":""}">
    <section class="cb-board">
      <header class="cb-top">
        <div class="cb-name cb-seat-${foe}"><span>${foe} 号 · ${p.dealer===foe?"庄家":"闲家"}</span>
          <b>${esc(name(foe))}</b>${who(foe)?.bot?"<small>电脑</small>":""}</div>
        <div class="cb-opponent" aria-label="对方剩余 ${p.counts[foe-1]} 张手牌">${backs(p.counts[foe-1])}</div>
        <div class="cb-round"><span>第 ${p.handNo} 副</span><b>${title}</b></div>
      </header>
      ${show?scoreSheet(p,name):field(p,me)}
      <section class="cb-bottom">
        <div class="cb-msg" role="status">${esc(p.message)}</div>
        ${show?"":`<div class="cb-hand" aria-label="我的手牌">${p.hand.map(c=>face(c,true,discarding || p.legal.includes(c),chosen.has(c),discarding)).join("")||'<span>手牌已出完</span>'}</div>`}
        <div class="cb-decide">
          <div class="cb-local cb-seat-${me}"><span>${me} 号 · ${p.dealer===me?"庄家":"闲家"}</span>
            <b>${p.over?"本局结束":mine?"轮到你":"对方回合"}</b></div>
          <div class="cb-options"><span>${esc(decision)}</span>${controls(p,me,mine)}</div>
        </div>
      </section>
    </section>
    <aside class="cb-sidebar">
      <section class="cb-scorebox"><h2>计分板 <small>先到 121 分</small></h2>
        ${track(p,1,name(1))}${track(p,2,name(2))}
      </section>
      <section class="cb-journal"><h3>牌局记录</h3>${logs(p)}</section>
      <div class="cb-tools"><button type="button" data-do="rules">规则</button>
        <button type="button" data-do="log">记录</button>
        ${p.over?"":'<button type="button" data-do="resign">认输</button>'}</div>
    </aside>
    <dialog class="cb-dialog"><div></div><button data-do="close" type="button">关闭</button></dialog>
  </div>`;
  const board = root.querySelector(".cb-game"), dialog = board.querySelector("dialog");
  board.querySelector(".cb-dial")?.style.setProperty("--filled", (p.count*360/31)+"deg");
  const pick = board.querySelector('[data-do="discard"]');
  function refresh() {
    if (!pick) return;
    for (const button of board.querySelectorAll("[data-card]")) {
      const on = chosen.has(button.dataset.card);
      button.setAttribute("aria-pressed", String(on));
      button.classList.toggle("cb-picked", on);
    }
    pick.textContent = mine ? `送入摇篮 · ${chosen.size}/2` : `等对方送牌 · 已选 ${chosen.size}/2`;
    pick.disabled = !mine || chosen.size!==2;
  }
  refresh();
  const slider = board.querySelector("input");
  if (slider) slider.oninput=()=>{board.querySelector("output").textContent=slider.value;};
  let sent = false;
  function submit(action) {
    if (sent || p.over) return;
    sent = true;
    send(action);
    setTimeout(()=>{sent=false;},650);
  }
  board.onclick = event => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const op = button.dataset.do, card = button.dataset.card;
    if (card && discarding) {
      if (chosen.has(card)) chosen.delete(card);
      else {
        if (chosen.size===2) chosen.delete(chosen.values().next().value);
        chosen.add(card);
      }
      refresh();
    } else if (card && p.legal.includes(card)) submit({op:"play",card});
    else if (op==="discard" && mine && chosen.size===2) submit({op,cards:[...chosen]});
    else if (op==="cut" && mine) submit({op,at:Number(slider.value)});
    else if (op==="next" && mine) submit({op});
    else if (op==="close") dialog.close();
    else if (op==="confirm-resign") {dialog.close();submit({op:"resign"});}
    else if (op==="log" || op==="rules" || op==="resign") {
      const contents = op==="rules"?rules:op==="log"?"<h2>牌局记录</h2>"+logs(p)
        : '<h2>确认认输？</h2><p>本局会立即结束，对方获胜。</p><button type="button" class="cb-action" data-do="confirm-resign">确认认输</button>';
      dialog.querySelector("div").innerHTML=contents;
      dialog.showModal();
    }
  };
}
