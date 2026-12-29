// SPDX-License-Identifier: GPL-3.0-or-later
// An original delta chart drawn from the actual ports, tides, routes and vessel positions.
const games = new WeakMap();
const points = [[119,300],[310,128],[690,128],[881,300],[690,472],[310,472],[500,300]];
const crew = ["#e6b464","#71c7b5","#e48671","#b9a9df"];
const esc = t=>String(t??"").replace(/[&<>"']/g,s=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[s]));
const signed = n=>(n>0?"+":"")+n;
const at=(p,i)=>p.ports[i].name;
const actor=(s,i)=>s.players.find(t=>t.id===i)?.name||i+" 号";
const coins = item=>signed(item.cash-item.cost)+" 钱";
const cargoName=(p,used)=>used.length ? used.map(i=>p.goods[i]).join(" · ") : "空舱";
const inkFont = '"Songti SC","STSong","SimSun","Noto Serif CJK SC",serif';

function paint(canvas,p,selected,reachable) {
  const c=canvas.getContext("2d");
  if (!c) return;
  const scale=1.5;
  const mapHeight=canvas.clientHeight || 480;
  const season={
    春:["#a4ab79","#315d48","#6f9760","#f4bdac","#4c7d70","#153d45"],
    夏:["#7d9d83","#1d5547","#519466","#e0eaae","#3a7f78","#103c47"],
    秋:["#c3a567","#6f5832","#c4863e","#d45330","#a8955e","#22434a"],
    冬:["#a3b2b3","#466067","#92aca0","#f4f2e1","#6d898d","#234654"]
  }[p.season];
  canvas.width=1000*scale;
  canvas.height=600*scale;
  c.scale(scale,scale);
  let seed=76258;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const wash=(x,y,x2,y2,...stops)=>{
    const g=c.createLinearGradient(x,y,x2,y2);
    stops.forEach((v,i)=>g.addColorStop(i/(stops.length-1),v)); return g;
  };
  const line=(x,y,u,v,color,width=1)=>{
    c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.strokeStyle=color;c.lineWidth=width;c.stroke();
  };
  const shape=(coords,fill,stroke=null,width=1)=>{
    c.beginPath();
    coords.forEach(([x,y],i)=>i===0?c.moveTo(x,y):c.lineTo(x,y));
    c.closePath();c.fillStyle=fill;c.fill();
    if (stroke) {c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}
  };
  const oval=(x,y,w,h,color)=>{
    c.beginPath();c.ellipse(x,y,w,h,0,0,2*Math.PI);c.fillStyle=color;c.fill();
  };
  const pine=(x,y,h)=>{
    line(x,y,x-h*.06,y-h,"#1b3229",1.6);
    for (let i=0;i<5;i++) {
      const top=y-h+i*h*.13, dx=(.12+i*.025)*h;
      shape([[x-h*.06,top],[x-dx,top+h*.27],[x+dx,top+h*.25]],i%2?"#1f4338":season[1],"#c4ae7155",.5);
    }
  };
  function orchard(x,y,h) {
    line(x,y,x-h*.1,y-h,"#412e21",1.5);
    for(let i=0;i<6;i++) {
      const dx=(random()-.5)*h,dy=-h*(.35+random()*.65),radius=3+random()*h*.27;
      line(x,y-h*.42,x+dx,y+dy,"#4a3520",.8);
      oval(x+dx,y+dy,radius,radius*.85,i%3?season[2]:season[3]);
      for(let j=0;j<5;j++)oval(x+dx+(random()-.5)*radius*1.6,
        y+dy+(random()-.55)*radius*1.5,1.2,1,i%3?season[3]:"#fff1b9");
    }
  }
  function pavilion(x,y,k,layers=1){
    oval(x+2,y+1,14*k,3*k,"#08241e8c");
    for(let j=0;j<layers;j++) {
      const w=(12-j*2)*k;
      c.fillStyle="#d9b77b"; c.fillRect(x-w*.74,y-8*k,w*1.5,8*k);
      c.fillStyle="#5e3f2e"; c.fillRect(x-w*.22,y-5*k,w*.44,5*k);
      for(const q of [-.65,-.4,.4,.65])line(x+w*q,y,x+w*q,y-8*k,"#825033",1.3*k);
      shape([[x-w*1.24,y-10*k],[x-w*.85,y-9*k],[x-w*.4,y-14*k],[x+w*.4,y-14*k],
             [x+w*.85,y-9*k],[x+w*1.24,y-10*k],[x+w*.92,y-7*k],[x-w*.92,y-7*k]],
             "#254137","#c8aa70",k*.7);
      y-=13*k;
    }
    if (layers>1)line(x,y,x,y-8*k,"#ecd39c",1.8*k);
  }
  c.fillStyle=wash(0,0,50,600,season[0],"#496856","#30574b","#143d38");c.fillRect(0,0,1000,600);
  // Small ink ridges, with an open estuary between them.
  for(let band=0;band<4;band++){
    let y=45+band*18;
    const ridge=[];
    for(let x=-5;x<=1006;x+=5) {
      const v=y-20*Math.sin(x*.018+band)-23*Math.sin(x*.03+band*1.3)-random()*10;
      ridge.push([x,v]);
    }
    shape([...ridge,[1005,150],[-5,150]],wash(0,0,0,155,["#bcb882","#95a17b","#526e59","#364f46"][band],"#556d5300"));
    for(let i=0;i<ridge.length;i+=3) {
      const [x,v]=ridge[i];
      line(x,v,x+10,v+random()*42,"#203b3322");
    }
  }
  // A continuous shore is laid down in several translucent washes, then cut by waterways.
  const water=[...points,[-80,205],[1090,200]];
  const bend=(a,b)=> {
    const [x,y]=water[a],[u,v]=water[b], inward=a===6?-1:1;
    return [(x+u)/2+(v-y)*.11*inward,(y+v)/2-(u-x)*.11*inward];
  };
  const stroke=(a,b,color,width,dash=[])=>{
    const [x,y]=water[a],[u,v]=water[b],[m,n]=bend(a,b);
    c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(m,n,u,v);
    c.lineWidth=width;c.strokeStyle=color;c.setLineDash(dash);c.stroke();c.setLineDash([]);
  };
  const link=(a,b,fn)=>{
    const [x,y]=water[a],[u,v]=water[b],[m,n]=bend(a,b);
    return t=>fn(x*(1-t)**2+2*t*(1-t)*m+u*t*t,y*(1-t)**2+2*t*(1-t)*n+v*t*t,
                 Math.atan2((1-t)*(n-y)+t*(v-n),(1-t)*(m-x)+t*(u-m)));
  };
  const edges=Array.from({length:6},(_,i)=>[[i,(i+1)%6],[6,i]]).flat();
  const river=[...edges,[7,0],[3,8]];
  c.lineCap="round";
  for(const [tone,width] of [["#173d32",122],["#707c56",116],["#c6b87d",110],[season[4],104],["#285556",98],["#1b484c",86],[season[5],65]]) {
    for(const [a,b] of river)stroke(a,b,tone,width);
    for(const [x,y] of points)oval(x,y,width*.67,width*.56,tone);
  }
  for(const [a,b] of river){
    const decorate=link(a,b,(x,y,ang)=>{
      const side=random()>.5 ? 1:-1;
      const offset=side*(random()*38+9);
      const cx=x+Math.sin(ang)*offset,cy=y-Math.cos(ang)*offset;
      line(cx,cy,cx+6+random()*13,cy-.6,"#7bbbb028",.75+random()*.65);
    });
    for(let k=0;k<64;k++) decorate(random());
  }
  for(const [x,y,w] of [[519,168,68],[503,438,67],[319,217,42],[668,222,50],[310,361,45],[692,378,53]]) {
    // The islands' irregular flat sides are small moorings, never action targets.
    const shore=Array.from({length:28},(_,i)=>{
      const a=i*Math.PI/14,r=w*(.84+.19*random());
      return [x+r*Math.cos(a),y+r*.22*Math.sin(a)];
    });
    shape(shore,"#446348","#d7ba7b",1.2);
    for(let i=0;i<8;i++) {
      const cx=x+w*(random()-.5)*1.48,cy=y-2+random()*5;
      if(i%3)pine(cx,cy,11+random()*17);
      else orchard(cx,cy,8+random()*10);
    }
    if(w>55) {
      pavilion(x-18,y,.69);
      pavilion(x+6,y+6,.92,2);
    }
  }
  // Foreground bluffs and fishing hamlets at the estuary.
  for(const side of [1,-1]){
    c.save();if(side===-1){c.translate(1000,0);c.scale(-1,1);}
    for(let band=0;band<3;band++) {
      const ridge=[];
      for(let x=-5;x<=273;x+=7) {
        const y=454+band*46+Math.pow(x/238,2)*171-29*Math.sin(x*.045+band*1.8)-random()*12;
        ridge.push([x,y]);
      }
      shape([...ridge,[275,625],[-6,625]],wash(0,417,0,620,band===0?season[0]:season[1],"#10342e"),"#e7c38459",.65);
      for(const [x,y] of ridge) {
        line(x,y,x+16,y+random()*67,"#133d333f",.7);
        if(random()>.73)pine(x,y+7,12+random()*21);
      }
    }
    for(let i=0;i<7;i++)orchard(55+random()*77,530+random()*21,19+random()*22);
    pavilion(77,560,1.3);pavilion(120,547,1.1,2);
    c.restore();
  }
  for(let i=0;i<320;i++){
    const x=random()*1000,y=random()*600;
    if(x<55||x>945||y<43||y>554)pine(x,y,8+random()*24);
  }
  for(const [x,y] of [[189,92],[430,207],[570,408],[790,477],[183,441],[749,104],[362,380],[657,255],[502,55],[516,546],[71,204],[884,441]]){
    oval(x,y,40,9,"#11362c50");
    for (let i=0;i<8;i++)pine(x+random()*73-36,y+random()*13,16+random()*28);
  }
  for(const [i,[x,y]] of points.entries()){
    const dx=i===0?44:i===3?-44:-16,dy=i===6?-63:-53;
    oval(x+dx,y+dy,42,8,"#0d3029a8");
    oval(x+dx,y+dy-2,41,7,"#a69568");
    pavilion(x+dx-17,y+dy-3,.88);pavilion(x+dx+19,y+dy-3,.72);
    pavilion(x+dx,y+dy,i===6?1.43:1.1,i===6?3:2);
    if (p.ports[i].owner) {
      const flag=crew[p.ports[i].owner-1];
      line(x+dx+28,y+dy,x+dx+28,y+dy-32,"#d9ba76",1.5);
      shape([[x+dx+28,y+dy-32],[x+dx+49,y+dy-26],[x+dx+28,y+dy-20]],flag);
    }
  }
  for(let k=0;k<2100;k++) {
    const x=random()*1000,y=random()*600;
    c.fillStyle=k%2?"#e3d1a20b":"#001c1e11";c.fillRect(x,y,1+random()*4,1);
  }
  for(const [a,b] of edges) {
    const hot=(selected===a||selected===b);
    stroke(a,b,hot?"#edc779":"#aac7ad96",hot?2.4:1.7,hot?[6,6]:[3,7]);
    if (a===6)continue;
    link(a,b,(x,y,ang)=>{
      c.save();c.translate(x,y);c.rotate(ang+(p.tide===1?0:Math.PI));
      shape([[-12,-7],[4,0],[-12,7],[-8,0]],"#ffe3a2","#403621",.6); c.restore();
    })(.5);
  }
  if(selected!==6) {
    const shortcut=(selected+p.tide*2+6)%6;
    if (reachable.includes(shortcut)){
      const [x,y]=points[selected],[u,v]=points[shortcut];
      c.beginPath();c.moveTo(x,y);c.quadraticCurveTo((x+u)*.25+250,(y+v)*.25+150,u,v);
      c.setLineDash([8,7]); c.strokeStyle="#fce5ac94";c.lineWidth=1.6;c.stroke();c.setLineDash([]);
    }
  }
  const boats=points.map(()=>[]);
  for (const t of p.traders)if(!t.retired) t.boats.forEach((b,i)=>boats[b.port].push([t.id,i]));
  boats.forEach((list,i)=>{
    const [x,y]=points[i];
    list.forEach(([id,k],j)=>{
      const dx=Math.min(38,220/list.length);
      const u=x+(j-(list.length-1)/2)*dx,v=y+(mapHeight<330?100:mapHeight<425?84:72);
      const size=(k ? .78 : 1)*Math.min(1,dx/34);
      c.save(); c.translate(u,v);c.scale(size,size);
      oval(0,0,21,3,"#03161980");
      shape([[-19,-7],[-11,-1],[12,-1],[19,-7]],"#5e3522","#f1d095",1);
      line(0,-7,0,-33,"#efcc8f",1.8);
      shape([[-2,-31],[-10,-26],[-15,-11],[-2,-10]],crew[id-1],"#112b29",.8);
      shape([[2,-29],[10,-22],[14,-11],[2,-10]],crew[id-1],"#112b29",.8);
      for(let f=0;f<3;f++)line(-9-f*1.3,-23+f*4,8+f*2,-22+f*4,"#49352380",.95);
      c.restore();
    });
  });
  c.save(); c.translate(67,68);c.strokeStyle="#f3d596b5";c.lineWidth=1.2;
  c.beginPath();c.arc(0,0,31,0,Math.PI*2);c.stroke();
  for(let i=0;i<16;i++) {c.rotate(Math.PI/8);line(0,26,0,i%4===3?37:30,"#edd7a7cc",1.3);}
  shape([[0,-25],[-7,0],[0,24],[7,0]],"#ecdb9f");
  shape([[0,-25],[-7,0],[0,3],[7,0]],"#994635");
  c.textAlign="center";c.fillStyle="#fff0bf";c.font="bold 18px "+inkFont; c.fillText("北",0,-38);c.restore();
  const shadow=c.createRadialGradient(500,300,230,500,300,580);
  shadow.addColorStop(0,"#021e1b00"); shadow.addColorStop(1,"#021b1980");
  c.fillStyle=shadow;c.fillRect(0,0,1000,600);
}

const goodTag=(p,i)=>'<span class="hb-good hb-g'+(i%3)+(i>=3?" hb-polished":"")+'"><b></b>'+esc(p.goods[i])+'</span>';
function traders(s,p){
  return p.traders.map(t=>{
    const stats=t.score, current=p.turn===t.id&&!p.over;
    return `<button type="button" class="hb-trader hb-s${t.id} ${current?"hb-up":""}" data-account="${t.id}" aria-label="查看 ${esc(actor(s,t.id))} 的商账">
      <i>${t.id}</i><b>${esc(actor(s,t.id))}${s.me===t.id?" · 我":""}</b>
      <small>${t.retired?"退市":t.cash+" 钱"}</small>
      <strong>${t.retired?"–":stats.total}<em> 分</em></strong>
    </button>`;
  }).join("");
}
function portButtons(p,v,boat) {
  const reachable=v.trader.routes[v.ship];
  return p.ports.map((port,i)=>{
    const inRange=reachable.includes(i);
    const status=i===6?"总市":p.goods[i%3]+" ×"+port.stock;
    const here=p.traders[v.me-1].boats.filter(t=>t.port===i).length;
    const owner=port.owner;
    const available=p.orders.find(o=>o.port===i);
    const flags=owner?'<i class="hb-s'+owner+'">'+owner+'坊</i>':"";
    return `<button type="button" class="hb-port hb-p${i} ${inRange?"":"hb-far"} ${i===boat.port?"hb-here":""}"
        data-port="${i}" data-testid="harbor-port-${i}" aria-pressed="${v.to===i}"
        aria-label="${esc(port.name)}，${status}，${inRange?"可达":"航程不足"}${available?"，有契单":""}${here?"，停有己船":""}">
      ${flags}${available?'<sup>契</sup>':""}<b>${esc(port.name)}</b>
      <span>${status}</span>
      ${here?'<u>泊</u>':""}
    </button>`;
  }).join("");
}
function contractCards(p,v) {
  return p.orders.map((o,k)=>{
    const can=p.choices.some(x=>x.act.order===o.id);
    return `<button type="button" class="hb-contract ${can?"hb-ready":""} ${v.to===o.port?"hb-pin":""}"
        aria-label="${at(p,o.port)}要${cargoName(p,o.need)}，${can?"可交付":"定位港口"}"
        data-contract="${k}" data-testid="harbor-order-${k}">
      <b>${at(p,o.port)}</b>
      <span>${o.need.map(i=>goodTag(p,i)).join("")}</span>
      <small>${o.cash} 钱 <strong>+${o.fame+o.bonus} 望</strong></small>
      <em>${can?"可交":o.bonus?"加赏":"定位"}</em>
    </button>`;
  }).join("");
}
function quoteBoard(p,v) {
  const reach=v.trader.routes[v.ship];
  return '<div class="hb-quotes hb-num'+p.traders.length+'"><h2>行市择优 <small>毛价 · 未扣费用</small></h2>'+
    [0,1,2].map(g=>{
      const ports=p.ports.map((port,id)=>({id,price:port.prices[g],can:reach.includes(id)}));
      ports.sort((a,b)=>b.price-a.price||Number(b.can)-Number(a.can));
      const top=ports[0];
      return `<button type="button" class="hb-quote" data-port="${top.id}" data-testid="harbor-quote-${g}">
        ${goodTag(p,g)}<b>${at(p,top.id)}</b><small>${top.can?"可达":"需转港"}</small>
        <span>${top.price} 钱</span><i>›</i></button>`;
    }).join("")+'</div>';
}
function shipButtons(p,v) {
  return v.trader.boats.map((b,i)=>`<button type="button" class="hb-vessel" aria-pressed="${v.ship===i}" data-ship="${i}" data-testid="harbor-ship-${i}">
    <div><b>${p.ships[i]}</b><i>${at(p,b.port)}</i></div>
    <div class="hb-hold">${b.cargo.map(g=>goodTag(p,g)).join("")}${'<span class="hb-empty">空</span>'.repeat(p.capacity[i]-b.cargo.length)}</div>
  </button>`).join("");
}
function available(p,v) {
  const port=p.ports[v.to], b=v.trader.boats[v.ship];
  const eligible=v.trader.routes[v.ship].includes(v.to);
  const prices=port.prices.map((n,i)=>n?`<span class="${port.favored===i?"hb-high":""}">${p.goods[i]} ${n}</span>`:"").join("");
  const items=p.choices.map((item,index)=>({...item,index})).filter(c=>c.act.ship===v.ship&&c.act.to===v.to);
  const fare=items[0]?.fare||0, toll=port.owner&&port.owner!==v.me?1:0;
  let info=eligible?(v.to===b.port?"留港":fare?"逆航 / 跨港 1 钱":"免航费"):"航程不足";
  if(port.owner) info+=toll?" · 他坊 1 钱":" · 自家工坊";
  let text=p.over?"已收市，可查看账簿":v.trader.retired?"已退市，观赛中":p.turn!==v.me?"等待其他商号下令，可先查看货价和航线。":
           eligible?"":"本轮到不了这里。可先停靠江陵，下轮再出发。";
  return `<div class="hb-dock-head"><b>${at(p,v.to)}</b><span>${info}</span><div>收购价 ${prices}</div></div>
      ${text?`<p class="hb-quiet">${text}</p>`:`<div class="hb-actions">${items.map(c=>{
        const op=c.act.op;
        return `<button type="button" data-choice="${c.index}" data-op="${op}" data-testid="harbor-action-${op}"
                 title="${esc(c.label)}，收 ${c.cash} 钱，付 ${c.cost} 钱，含航费 ${c.fare}、坊费 ${c.toll}，声望 +${c.fame}">
          <b>${esc(c.label)}</b><span>${coins(c)}${c.fame?" · +"+c.fame+" 望":op==="build"?" · 3 分":""}</span></button>`;
      }).join("")}</div>`}
      <small class="hb-instruction">${eligible&&items.length?"点船令即执行，已扣航费和坊费。":"先选船，再点港口查看可用船令。"}</small>`;
}
function suggestion(p,v,s) {
  if (p.over) return '<button type="button" data-panel="result" class="hb-run">查看结算</button>';
  if(v.trader.retired) return '<p>本局已退市</p>';
  const opt=p.choices[p.suggest];
  if(!opt) return '<div class="hb-wait">轮到 '+esc(actor(s,p.turn))+' 下令</div>';
  const action=opt.act;
  return `<div class="hb-suggest-tip">账房建议</div>
      <b>${p.ships[action.ship]} → ${at(p,action.to)}</b>
      <p>${esc(opt.label)}　${coins(opt)}${opt.fame?" · +"+opt.fame+" 望":""}</p>
      <button type="button" data-choice="${p.suggest}" data-testid="harbor-suggest" class="hb-run">按建议下令 <span>→</span></button>`;
}
function resultTable(s,p){
  const sorted=[...p.traders].sort((a,b)=>Number(a.retired)-Number(b.retired)||b.score.total-a.score.total);
  return `<div class="hb-final" data-testid="harbor-result"><em>江港行商 · 终局</em>
    <h2>${p.winner?esc(actor(s,p.winner))+" 胜出":"同分并列第一"}</h2>
    <p>${esc(p.message)}</p>
    <div class="hb-scroll"><table>
      <thead><tr><th>商号</th><th>声望</th><th>余钱分</th><th>坊分</th><th>商路</th><th>总分</th></tr></thead>
      <tbody>${sorted.map(t=>`<tr><th>${esc(actor(s,t.id))}</th><td>${t.score.fame}</td><td>${t.score.wealth}</td><td>${t.score.shops}</td><td>${t.score.network}</td><td><b>${t.retired?"退市":t.score.total}</b></td></tr>`).join("")}</tbody>
    </table></div>
    <p>每满 4 钱计 1 分，每座工坊 3 分。售货或交契到过 3、5、7 座不同港口，分别计 2、5、9 分。未售出货物不计分。</p>
    <button type="button" class="hb-run" data-close="true">回看河图</button></div>`;
}
function panel(s,p,v) {
  if(v.panel==="result")return resultTable(s,p);
  if(v.panel==="ledger")return '<h2>航运账簿</h2><ol class="hb-history">'+[...p.history].reverse().map(m=>'<li>'+esc(m)+'</li>').join("")+'</ol>';
  if(v.panel==="account"){
    const t=p.traders[v.account-1];
    return `<h2>${esc(actor(s,t.id))} · ${t.retired?"已退市":t.score.total+" 分"}</h2>
      <p>${t.fame} 声望，${t.cash} 钱。已交 ${t.fulfilled} 道契单。</p>
      <p>工坊　${p.ports.filter(port=>port.owner===t.id).map(port=>port.name).join("、")||"暂无"}</p>
      <p>已售　${t.sales.map(i=>at(p,i)).join("、")||"暂无"}</p>
      ${t.boats.map((b,i)=>'<p>'+p.ships[i]+'泊在'+at(p,b.port)+'　'+cargoName(p,b.cargo)+'</p>').join("")}
      <p>声望 ${t.fame} ＋ 余钱分 ${t.score.wealth} ＋ 工坊分 ${t.score.shops} ＋ 商路分 ${t.score.network}</p>
      ${t.id===v.me&&!p.over&&!t.retired?'<button type="button" class="hb-danger" data-panel="resign">退出本局经营</button>':""}`;
  }
  if(v.panel==="resign") return '<h2>确认退市？</h2><p>放弃本局排名，原有工坊腾空，其他人可以继续。退市后无法回到本局。</p><button type="button" class="hb-run" data-close="true">继续经营</button> <button type="button" class="hb-danger" data-resign="true">确认退市</button>';
  return `<h2>江港行商 · 入门</h2>
    <p>你经营两艘货船。每轮选一艘，决定停靠的港口，再点一道船令。船令会同时完成航行和经营，做完就轮到下一家。若拿不定主意，可以直接按账房的建议下令。</p>
    <h3>从一箱茶开始</h3>
    <p>开局「云帆」有一箱茶。点契单会定位交货港，显示“可交”时再点“交契”就能收钱和声望。有人先交便会换单。采购茶、瓷、绢需要空舱，云帆有三格，归燕有两格。各船货物独立。</p>
    <h3>看潮行船</h3>
    <p>外圈顺箭头走一港免费，逆行一港或顺流跨两港收 1 钱。江陵与外圈各港之间免费直达。也可不动。春秋顺时针，夏冬逆时针。每季 3 轮，每轮轮换先手。</p>
    <h3>先看港口收购价</h3>
    <p>满仓时货源最便宜，按余量依次收 2、3、4 钱。每港每轮补一箱，有工坊则补两箱，最多三箱。港口不收本港出产的货，江陵三种都收。金色为当季热货，每港首售可得 2 声望。每售同类一箱，再售少 2 钱，基础收购价最低 3 钱，每季重置。</p>
    <h3>工坊、精制品与契单</h3>
    <p>每港限一坊，每人限两坊。建坊花 7 钱，每季末入账 1 钱。别人到你的港口经营，要付你 1 钱坊费，捎客和歇船免收。停靠工坊可精制一箱原货，自家坊另得 1 声望。江陵也能精制，收费 2 钱。</p>
    <p>花茶、彩瓷、锦缎可以替代对应原料。精制品出售加 3 钱和 3 声望，交契每箱加 3 钱和 2 声望。交契优先用精制品，按单给钱和声望，不降低当地货价。每道契单每等满 3 轮加赏 1 声望，最多加 2。缺钱时歇船赚 2 钱，捎客赚 1 钱再扣航费。</p>
    <h3>冬市封账</h3>
    <p>第 12 轮结束后比总分。声望每点 1 分，每 4 钱计 1 分，每坊 3 分。累计在 3、5、7 个不同的港口售货或交契另得 2、5、9 分，只计最高一档。余货不计分。并列第一算平局。点商号可看明细，点自己的商号可退市。</p>`;
}

function frame(s,p,v){
  const t=v.trader,boat=t.boats[v.ship];
  return `<div class="hb-wrap" data-testid="harbor-board">
    <header class="hb-bar"><div class="hb-title"><i>港</i><h1>江陵水路图</h1></div>
      <div class="hb-time"><b>${p.season}市</b><span>第 ${p.round} / ${p.rounds} 轮</span>
      <div class="hb-dates">${Array.from({length:12},(_,k)=>'<i class="'+(k+1===p.round?"hb-now":k<p.round?"hb-then":"")+'"></i>').join("")}</div>
      <strong>${p.tide>0?"↻ 顺时针":"↺ 逆时针"}</strong></div>
      <div class="hb-state">${p.over?"收市结算":p.turn===v.me?"请你下令":"等待 "+esc(actor(s,p.turn))}</div>
      <button type="button" data-panel="ledger" data-testid="harbor-ledger">账簿</button>
      <button type="button" data-panel="rules" data-testid="harbor-help">指南</button>
    </header>
    <div class="hb-layout">
      <section class="hb-chart">
        <div class="hb-map"><canvas aria-hidden="true"></canvas>${portButtons(p,v,boat)}
          <div class="hb-key">亮线可达　箭头顺潮</div></div>
        <div class="hb-recent" aria-live="polite"><b>港报</b> ${esc(p.message)}</div>
      </section>
      <aside class="hb-side">
        <div><h2>商号账面 <small>点商号查明细</small></h2>
          <div class="hb-traders">${traders(s,p)}</div></div>
        <div><h2>行会契单 <small>点契单定位</small></h2>
          <div class="hb-contracts">${contractCards(p,v)}</div></div>
        ${quoteBoard(p,v)}
      </aside>
      <section class="hb-control">
        <div class="hb-boats">${shipButtons(p,v)}</div>
        <div class="hb-dock">${available(p,v)}</div>
        <div class="hb-advice">${suggestion(p,v,s)}</div>
      </section>
    </div>
    <dialog class="hb-dialog" aria-label="港务详情">
      <button type="button" class="hb-close" data-close="true" aria-label="关闭">×</button>
      <div class="hb-inner">${v.panel?panel(s,p,v):""}</div>
    </dialog>
  </div>`;
}

// A draw-only wake for a newly committed order. It never sends input or delays a turn.
function showWake(wrap,move) {
  if(!move||typeof window==="undefined"||window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches)return;
  const chart=wrap.querySelector(".hb-map"), port=wrap.querySelector(".hb-p"+move.to);
  if(!port?.animate||!chart)return;
  port.animate([{filter:"brightness(1.5)"},{filter:"brightness(1)"}],{duration:380,easing:"ease-out"});
  const a=move.origin,b=move.to;
  if(a===b)return;
  const [x,y]=points[a],[u,v]=points[b];
  // Follow the same clockwise shore bends and hub spokes used by the chart.
  const reverse=b===6||(a!==6&&(b+1)%6===a);
  const outward=(a===6||b===6)?-1:1;
  const bend=(reverse?-1:1)*.11*outward;
  const alt=a!==6&&b!==6&&![1,5].includes(Math.abs(a-b));
  const m=alt?(x+u)*.25+250:(x+u)/2+(v-y)*bend;
  const n=alt?(y+v)*.25+150:(y+v)/2-(u-x)*bend;
  const ship=document.createElement("i");
  ship.className="hb-moving hb-s"+move.pid;
  ship.setAttribute("aria-hidden","true");
  chart.append(ship);
  const frames=Array.from({length:13},(_,step)=>{
    const t=step/12;
    return {left:(x*(1-t)**2+2*t*(1-t)*m+u*t*t)/10+"%",
            top:(y*(1-t)**2+2*t*(1-t)*n+v*t*t)/6+"%",
            opacity:step===0||step===12?0:1};
  });
  const effect=ship.animate(frames,{duration:510,easing:"ease-in-out",fill:"both"});
  effect.finished.then(()=>ship.remove(),()=>ship.remove());
}

export function render(root,state,send) {
  const p=state.position;
  if (!p) return;
  let v=games.get(root);
  if(!v || v.code!==state.code || v.me!==state.me || (v.ended&&!p.over)) {
    v={code:state.code,me:state.me,ship:0,to:6,panel:"",account:state.me};
    games.set(root,v);
  }
  const focusAction=p.choices[p.suggest]?.act;
  if (focusAction && (v.turn!==p.turn||v.round!==p.round)){
    v.ship=focusAction.ship;
    v.to=focusAction.to;
  }
  if (p.over&&!v.ended) v.panel="result";
  if (!p.over&&v.panel==="result")v.panel="";
  v.trader=p.traders.find(t=>t.id===state.me);
  v.turn=p.turn;v.round=p.round;v.ended=p.over;
  const eventKey=p.history.length+":"+p.round;
  let animate=!!v.eventKey&&v.eventKey!==eventKey&&p.last&&!p.message.includes("退市");
  v.eventKey=eventKey;
  const redraw=()=>{
    const lastScroll=root.scrollTop,innerScroll=root.querySelector(".hb-inner")?.scrollTop||0;
    root.innerHTML=frame(state,p,v);
    const wrap=root.firstElementChild, dialog=wrap.querySelector("dialog");
    const boat=v.trader.boats[v.ship];
    paint(wrap.querySelector("canvas"),p,boat.port,v.trader.routes[v.ship]);
    if(animate){showWake(wrap,p.last);animate=false;}
    if(v.panel){
      if(v.panel==="result") {
        dialog.className="hb-dialog hb-end";
        dialog.show();
        dialog.addEventListener("keydown",e=>{
          if(e.key==="Escape"){v.panel="";dialog.close();}
        });
      } else dialog.showModal();
      dialog.querySelector(".hb-inner").scrollTop=innerScroll;
      dialog.addEventListener("cancel",()=>{v.panel="";});
    }
    root.scrollTop=lastScroll;
    wrap.addEventListener("click",e=>{
      const btn=e.target.closest("button");
      if (!btn||!wrap.contains(btn))return;
      const data=btn.dataset;
      if (data.choice!==undefined) {
        send(p.choices[Number(data.choice)].act);
        return;
      }
      if (data.resign!==undefined) {
        v.panel="";dialog.close();send({op:"resign"});return;
      }
      if(data.close!==undefined) {v.panel=""; dialog.close(); return;}
      if(data.ship!==undefined) {
        v.ship=Number(data.ship);v.to=v.trader.boats[v.ship].port;
      }
      if(data.port!==undefined)v.to=Number(data.port);
      if(data.contract!==undefined) {
        const o=p.orders[Number(data.contract)];
        const match=p.choices.find(x=>x.act.order===o.id);
        v.to=o.port;
        if(match)v.ship=match.act.ship;
      }
      if(data.panel)v.panel=data.panel;
      if(data.account!==undefined){v.panel="account";v.account=Number(data.account);}
      const key=btn.dataset.testid;
      redraw();
      if(!v.panel&&key)root.querySelector('[data-testid="'+key+'"]')?.focus({preventScroll:true});
    });
  };
  redraw();
}
