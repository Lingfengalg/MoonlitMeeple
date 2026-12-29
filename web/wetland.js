// SPDX-License-Identifier: GPL-3.0-or-later
// 鹭洲 • in-browser gouache studies and a hex chart. No external artwork or fonts.
const habitats = ["芦荡","泥滩","水湾"];
const species = [
  ["白鹭",0,1,"Egretta garzetta"],
  ["反嘴鹬",1,2,"Recurvirostra avosetta"],
  ["翠鸟",2,0,"Alcedo atthis"]
];
const rings = ["洲心","内环","中环","外环"];
const hues = ["#eadcb9","#fb8672","#7fcbff","#ffd66f","#daa6ff"];
const shifts = ["内收","平潮","外推"];
const marks = ["−","○","+"];
const sessions = new WeakMap();
const esc = v => String(v??"").replace(/[&<>"']/g,ch => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
})[ch]);
const tau = Math.PI*2;
function random(seed) {
  let n = seed>>>0;
  return () => ((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296);
}
function path(c, d, fill, stroke, w=1) {
  const p = new Path2D(d);
  if (fill) {c.fillStyle=fill;c.fill(p);}
  if (stroke) {c.strokeStyle=stroke;c.lineWidth=w;c.stroke(p);}
}
function oval(c,x,y,rx,ry,color,tilt=0) {
  c.fillStyle=color;
  c.beginPath();
  c.ellipse(x,y,rx,ry,tilt,0,tau);
  c.fill();
}
function wash(c,x0,y0,x1,y1,...stops) {
  const g = c.createLinearGradient(x0,y0,x1,y1);
  stops.forEach((color,i) => g.addColorStop(i/(stops.length-1),color));
  return g;
}
function brush(c,x,y,w,h,color) {
  c.fillStyle = color;
  c.fillRect(x,y,w,h);
}
function line(c,x,y,x2,y2,color,w) {
  c.beginPath();
  c.moveTo(x,y);c.lineTo(x2,y2);
  c.lineWidth=w;c.strokeStyle=color;c.stroke();
}
function wave(c,x,y,r,color,w=1) {
  c.beginPath();c.moveTo(x-r,y);
  c.quadraticCurveTo(x-r*.5,y-1.5,x,y);
  c.quadraticCurveTo(x+r*.5,y+1.5,x+r,y);
  c.strokeStyle=color;c.lineWidth=w;c.stroke();
}
function reeds(c,x,y,h,seed,n=10) {
  const rng = random(seed);
  c.save();c.translate(x,y);
  for (let i=0;i<n;i++) {
    const a=rng()*h*.62-h*.31,b=rng()*h*.46-h*.23,t=-(.35+rng()*.64)*h;
    const ink = ["#426048","#667542","#293f35","#a69352"][i%4];
    c.beginPath();c.moveTo(a,0);
    c.quadraticCurveTo(a,-h*.44,a+b,t);c.lineTo(a+2,0);
    c.fillStyle=ink;c.fill();
    if (i%3===0) {
      oval(c,a+b,t,h*.024,h*.091,"#694729",b*.018);
      oval(c,a+b-.65,t,h*.009,h*.082,"#e4be7a",b*.018);
    }
    c.beginPath();c.moveTo(a,0);
    c.quadraticCurveTo(a-b*.6,-h*.34,a+b*1.7,t*.68);
    c.quadraticCurveTo(a-b*.3,-h*.3,a+3,.5);
    c.fillStyle=ink;c.fill();
  }
  c.restore();
}
function paper(c,w,h,seed) {
  const rng = random(seed);
  for (let i=0; i<w*h/57; i++) {
    brush(c,rng()*w,rng()*h,rng()*2+.25,rng()+.15,
      i%3 ? "rgba(30,52,40,.09)" : "rgba(255,246,211,.2)");
  }
}
function swifts(c,x,y,s) {
  c.save();c.translate(x,y);c.scale(s,s);
  path(c,"M-15 -4 Q-5 -7 0 0 Q6 -9 16 -8 Q6 -6 0 4 Z","#183937b3");
  c.restore();
}
// Three independent naturalist studies. Coordinates in each painting are 320 × 200.
function egret(c) {
  path(c,"M134 132 L141 184 L160 185 M158 132 L167 179 L185 180",null,"#3e4834",3.3);
  path(c,"M153 138 Q127 121 128 94 C129 73 164 70 157 55 Q151 44 136 47 Q119 47 113 38 Q102 36 91 39 Q99 28 116 29 Q132 28 137 35 C169 34 183 59 158 84 Q143 98 153 112 L168 119 Z",
    wash(c,112,33,167,103,"#fff8e5","#fbf4df","#bbcbc1"),"#657867",1.1);
  path(c,"M116 30 Q92 29 83 42 Q100 35 111 36 M115 32 Q98 32 91 48 Q99 37 114 38","#f5f0dc");
  path(c,"M131 33 L198 40 L132 41 Z","#37453c");
  path(c,"M134 36 L194 40 L131 39 Z","#bca05a");
  oval(c,126,35,4.8,4.2,"#e6be67");
  oval(c,127,35,2.6,2.7,"#182a27");
  oval(c,127.6,34,1,1,"#fff");
  path(c,"M159 54 Q170 69 144 84 Q138 94 137 103 M150 42 Q166 44 171 58 M132 79 Q121 92 122 108",null,"#fdf7e6",1.4);
  path(c,"M161 109 Q168 135 144 145 Q108 153 86 124 Q70 117 58 118 Q72 94 109 95 Q138 95 151 113 Z",
    wash(c,113,102,123,149,"#fdf8e6","#eaeede","#99aea4"),"#738f7f",1);
  path(c,"M137 116 Q131 138 92 131 Q60 123 40 139 Q57 106 86 99 Q121 94 137 116 Z",
    wash(c,79,93,90,139,"#fff9e7","#f3efdc","#acbeb2"));
  for(let i=0;i<10;i++) {
    c.beginPath();c.moveTo(121+i*1.25,109+i*1.5);
    c.bezierCurveTo(101,96+i*4,75,107+i*2,42+i*2,138+i*.75);
    c.strokeStyle=i%2?"#fef8e4":"#859e935c";c.lineWidth=1.2;c.stroke();
  }
  path(c,"M155 92 Q151 115 173 141 M155 103 Q157 133 170 150 M147 100 Q152 125 149 150",null,"#f8f3df",1.8);
}
function avocet(c) {
  path(c,"M111 117 L114 154 L134 188 L151 187 M142 118 L153 146 L146 182 L159 184",null,"#46696a",3.3);
  path(c,"M45 93 Q108 57 160 90 Q177 94 183 68 C194 22 228 35 230 50 Q235 62 212 64 Q198 66 196 85 Q179 131 138 136 Q100 137 68 108 L36 103 Z",
    wash(c,130,62,140,137,"#fff9de","#f6f1d8","#b1c1b1"),"#6f8478",1);
  path(c,"M172 90 Q184 66 185 57 Q194 28 222 39 Q228 41 230 48 L226 55 Q213 48 200 53 Q190 65 189 75 Q183 86 175 92 Z","#182c30");
  path(c,"M226 48 Q276 55 307 22 Q284 56 227 55 Z","#12272b");
  oval(c,218,46,4,3.9,"#956936");oval(c,218,46,2.6,2.6,"#091c1f");oval(c,219,45,1,1,"white");
  path(c,"M43 91 Q66 78 108 78 Q92 89 90 102 L59 104 L27 99 Z M119 79 Q151 79 160 91 Q147 90 140 100 Q118 118 92 108 Q132 106 119 79 Z","#182e32");
  for(let i=0;i<7;i++) line(c,104-i*2,80+i*2,47-i*2,99+i,"#6582808a",1);
  path(c,"M80 107 Q138 131 157 103 M163 72 Q153 81 157 89",null,"#fff8e3",1.4);
}
function kingfisher(c) {
  path(c,"M-8 188 Q48 180 97 170 Q153 155 213 175 Q252 179 322 141 L324 153 Q230 195 182 182 Q146 172 72 189 Z","#4f4530");
  path(c,"M0 185 Q105 152 174 169 M210 179 Q278 170 330 138",null,"#948654",3);
  path(c,"M114 121 L44 169 L43 159 L104 103 Z","#0f4950");
  path(c,"M138 136 L135 164 L152 164 M160 139 L155 166 L168 167",null,"#c05526",4);
  path(c,"M80 128 Q94 105 114 79 Q133 35 184 44 C227 54 190 89 181 99 Q184 135 155 151 Q129 162 98 133 Z",
    wash(c,162,84,134,146,"#f6c37d","#e58b38","#b74e21"),"#5b643d",1.1);
  path(c,"M185 69 Q190 77 178 115 L162 93 Q145 95 140 82 L146 66 Z","#f4ebcc");
  path(c,"M115 92 Q111 55 135 40 Q176 12 209 49 L202 62 L174 58 Q161 68 151 83 L133 75 L129 93 Z",
    wash(c,131,30,165,87,"#5fcdbf","#087f87","#0a3543"));
  path(c,"M205 49 L294 63 L204 61 L178 67 L174 59 Z","#13282e");
  path(c,"M202 58 L277 62 L200 64 Z","#d7904e");
  path(c,"M176 57 L167 74 L149 71 L143 59 Z","#b16432");
  oval(c,187,50,7.5,7.5,"#122129");oval(c,189,48,2.5,2.5,"white");
  path(c,"M128 82 Q165 103 140 124 Q118 145 66 146 Q72 116 128 82 Z",
    wash(c,86,92,122,132,"#47bdba","#137c8b","#123744"));
  for(let i=0;i<7;i++)line(c,135-i*7,103+i*2,80-i*3,140+i*.9,"#6fc0ba85",2);
  for(let i=0;i<35;i++) {
    const a=i%7, b=Math.floor(i/7);
    oval(c,134+a*7+b*2,43+b*5-Math.sin(a*.47)*8,2,.95,"#9be4c6",-.23);
  }
  for(let i=0;i<26;i++) oval(c,113+i%5*6-Math.floor(i/5)*4,95+Math.floor(i/5)*5,2.6,1.2,"#6ac9ba",-.33);
}
const studies=[];
export function paintSpecies(canvas,bird=0) {
  if(!studies[bird]) {
    const image=document.createElement("canvas");
    image.width=640;image.height=400;
    drawStudy(image,bird);
    studies[bird]=image;
  }
  canvas.getContext("2d").drawImage(studies[bird],0,0,canvas.width,canvas.height);
}
function drawStudy(canvas,bird) {
  const c=canvas.getContext("2d");
  c.scale(2,2);c.lineCap="round";c.lineJoin="round";
  const rng=random(239+bird);
  brush(c,0,0,320,200,wash(c,0,0,32,200,"#b9cab6","#e9ddaf","#6b9f93"));
  oval(c,229,62,44,44,"#f4d594");
  for (let z=0;z<3;z++) {
    c.beginPath();c.moveTo(0,163);
    for(let x=-4;x<330;x+=4) c.lineTo(x,100+z*17+Math.sin(x*.037+z*.7)*8+rng()*6+Math.sin(x*.015)*17);
    c.lineTo(330,165);c.fillStyle=["#718c7766","#4b766966","#385e547d"][z];c.fill();
  }
  brush(c,0,140,320,65,wash(c,90,150,103,200,"#85aa92","#2e6b67"));
  for(let i=0;i<64;i++)wave(c,rng()*320,140+rng()*60,5+rng()*19,i%3?"#ead9a171":"#3d686789",1.1);
  swifts(c,40,43,.53);swifts(c,63,31,.36);swifts(c,67,51,.27);
  reeds(c,291,162,76,761,15);
  reeds(c,22,173,83,697,12);
  c.save();
  if(bird===0)c.translate(42,-1);
  [egret,avocet,kingfisher][bird](c);
  c.restore();
  if(bird!==2) {
    wave(c,177,187,44,"#f6dcac",2);
    wave(c,154,193,25,"#9fc9a8",1);
  }
  reeds(c,317,214,86,421,16);
  reeds(c,2,218,68,783,21);
  paper(c,320,200,717);
}
// Reuse these three miniature landscape paintings in both the draft tray and the board.
const miniatures=[];
function miniature(kind,shift=0) {
  const id=kind*3+shift+1;
  if(miniatures[id])return miniatures[id];
  const art=document.createElement("canvas");
  art.width=360;art.height=240;
  const c=art.getContext("2d"),rng=random(200+kind+shift*10);
  c.scale(2,2);c.lineCap="round";
  const colors=[["#e4d99f","#98a880","#518677"],["#e7d3ac","#e5a565","#ab7043"],["#c3dccc","#62b1a9","#256879"]][kind];
  if(shift<0) colors[0]="#b3d1be";
  if(shift>0) colors[0]="#f1b47c";
  brush(c,0,0,180,120,wash(c,0,0,2,121,...colors));
  const sun=shift===0?121:shift===1?87:53;
  oval(c,sun,31+shift*8,shift===0?18:15,shift===0?18:15,shift===1?"#fff1ad":"#fdf1c7");
  if(shift<0) {
    wave(c,57,30,24,"#a8bfaa",1.7);
    wave(c,39,23,17,"#dde5d0",1);
  }
  for(let k=0;k<3;k++) {
    c.beginPath();c.moveTo(0,78);
    for(let x=-2;x<=183;x+=3)c.lineTo(x,46+k*7+Math.sin(x*.054+k)*6+rng()*7);
    c.lineTo(183,79);
    c.fillStyle=["#3b6a6066","#3e655255","#32564b5c"][k];
    c.fill();
  }
  brush(c,0,65,180,57,wash(c,55,65,60,119,"#91bb9b","#397671",colors[2]));
  for(let i=0;i<70;i++) wave(c,rng()*180,67+rng()*55,rng()*15,"#efe5b57a",1.25);
  if(kind===0) {
    oval(c,110,83,112,9,"#667343");
    reeds(c,138,86,70,24,18);
    reeds(c,85,86,61,723,21);
    reeds(c,62,87,38,17,14);
    reeds(c,12,108,74,43,20);
    reeds(c,168,122,76,57,24);
    wave(c,104,92,47,"#e9d99696",2);
  } else if(kind===1) {
    path(c,"M-3 70 Q56 59 109 67 Q136 74 73 81 Q40 89 86 90 Q140 86 184 73 L185 124 L-5 124 Z",
      wash(c,10,66,6,122,"#ecc780","#c58c52","#986140"));
    path(c,"M9 70 Q59 63 119 70 Q70 76 53 83 Q40 89 87 94 Q155 86 186 74",null,"#fbeab0",1.9);
    for(let i=0;i<18;i++)oval(c,28+rng()*90,96+rng()*16,rng()*4,.9,"#825739bb");
    for(let i=0;i<4;i++) {
      const x = 65+i*13, y = 71+Math.sin(i*3.6)*5;
      oval(c,x,y,4.3,1.9,"#533f34",-.18);
      oval(c,x+4,y-2.5,1.6,1.6,"#483b2f");
      line(c,x,y,x,y+5,"#644933",.95);
      line(c,x+4,y-2,x+8,y-1,"#644933",.8);
    }
  } else {
    path(c,"M0 40 Q62 67 40 86 Q21 99 2 114 Z M180 45 Q143 54 132 73 Q155 69 182 88 Z","#426d58");
    for(let i=0;i<16;i++) {
      const x=rng()*120+40,y=rng()*21+91;
      oval(c,x,y,8,2.7,"#395944");oval(c,x-1,y-1,7,2.6,"#85a560");
      if(i%3===0)oval(c,x-2,y-3,1.5,2.9,"#fff2c7",.45);
    }
    for(let i=0;i<8;i++)wave(c,rng()*47+71,69+i*2.3,9,"#efdfabac",1.4);
  }
  swifts(c,sun<90?129:65,26,.42);swifts(c,sun<90?111:86,20,.27);
  if(shift===1)swifts(c,37,39,.31);
  paper(c,180,120,44);
  miniatures[id]=art;
  return art;
}
const W=1024,H=910,R=78.8,DX=Math.sqrt(3)*R;
function coord(t) {return [W*.5+DX*(t.q+t.r*.5),H*.5+1.5*R*t.r];}
function hex(c,r) {
  c.beginPath();
  for(let i=0;i<6;i++) {
    const a=(i*2-1)*Math.PI/6;
    if(i===0)c.moveTo(Math.cos(a)*r,Math.sin(a)*r);
    else c.lineTo(Math.cos(a)*r,Math.sin(a)*r);
  }
  c.closePath();
}
function label(c,x,y,text,color,size,weight="600") {
  c.font=weight+" "+size+"px 'Microsoft YaHei',sans-serif";
  c.textAlign="center";c.textBaseline="middle";c.fillStyle=color;
  c.fillText(text,x,y);
}
function chart(canvas,p,selected,site,preview) {
  const c=canvas.getContext("2d"),rng=random(921);
  c.clearRect(0,0,W,H);
  c.lineJoin="round";c.lineCap="round";
  const tide=selected?.tide??p.tide;
  for(let i=0;i<195;i++)wave(c,rng()*W,rng()*H,7+rng()*19,"#7bc6be24",1.8);
  // North rose
  c.save();c.translate(88,103);
  oval(c,0,0,41,41,"#dfc0820e");
  for(let k=0;k<12;k++) {
    c.rotate(Math.PI/6);
    line(c,0,-37,0,k%3===2?-47:-42,"#cdb78f9a",2);
  }
  path(c,"M0 -34 L10 0 L0 34 L-10 0 Z","#efd7a2");
  path(c,"M0 -34 L10 0 L0 34 Z","#6e9c8a");
  label(c,0,-64,"北","#f3daae",23);
  c.restore();
  for(const [i,t] of p.board.entries()) {
    const [x,y]=coord(t),placed=t.kind!==null,available=p.legal.includes(i);
    const branch=t.ring===tide,chosen=i===site,recent=p.last?.cell===i;
    const kind=placed?t.kind:chosen?selected?.kind:undefined;
    c.save();c.translate(x,y);
    c.save();c.translate(0,6);hex(c,R-3);
    c.fillStyle="#041a1cb5";c.fill();c.restore();
    hex(c,R-3);
    c.fillStyle = wash(c,-55,-75,30,65,...(branch ? ["#577768","#2e554e"] :
      available ? ["#326160","#1e4646"] : ["#1a4345","#113538"]));
    c.fill();
    c.save();c.clip();
    if(kind!==undefined) {
      if(!placed)c.globalAlpha=.75;
      c.drawImage(miniature(kind),-113,-76,226,152);
      brush(c,-80,-18,160,98,wash(c,0,-18,0,74,"#102d2400","#0a211caa","#081f1eef"));
    } else {
      for(let k=0;k<14;k++) wave(c,rng()*140-70,rng()*170-85,rng()*22+8,"#b3efdf23",1.7);
    }
    c.restore();
    hex(c,R-4.5);
    c.lineWidth=chosen?6:branch||recent?4:available?2.7:1.9;
    c.strokeStyle=chosen?"#fffbd2":branch?"#f4cf85":recent?"#fff0d0":available?"#7ac6b3b0":"#679f943f";
    c.stroke();
    if(kind!==undefined) {
      if(placed) {
        oval(c,0,-29,22,22,"#092f2de0");
        oval(c,0,-31,18.5,18.5,hues[t.owner]);
        label(c,0,-30,t.owner||"公","#182f30",t.owner?28:20,"800");
      }
      label(c,0,27,habitats[kind],"#fff9df",28);
      if(chosen&&!placed) {
        oval(c,0,-30,20,20,"#fcdf9f");
        label(c,0,-29,i+1,"#193633",22,"800");
      }
      if(recent || chosen) {
        hex(c,R-11);c.setLineDash([6,7]);c.strokeStyle="#fffbde";c.lineWidth=2.5;c.stroke();
      }
      if(preview?.sites.includes(i)) {
        oval(c,39,-5,16,16,"#1c4638");
        path(c,"M29 -6 Q36 -9 39 -3 Q44 -12 51 -9 Q43 -5 39 3 Q34 -4 29 -6","#f0d395");
      }
    } else {
      if(chosen) {
        oval(c,0,0,23,23,"#fae8ad");label(c,0,1,i+1,"#193633",24);
      } else if (available) {
        oval(c,0,0,19,19,"#062e304d");
        line(c,-10,0,10,0,branch?"#fbe0a2":"#b1e1cb",4);
        line(c,0,-10,0,10,branch?"#fbe0a2":"#b1e1cb",4);
      }
      if(branch || available)label(c,0,38,t.ring || "心",branch?"#f8d994":"#99c4b5",19);
      else if(!t.ring)label(c,0,0,"洲心","#95baac",24);
    }
    c.restore();
  }
}

const dis = b => b ? " disabled" : "";
const seat = id => '<i class="wl-seat wl-seat-'+id+'">'+id+'</i>';
function guide() {
  return `<div class="wl-manual">
    <h3>修复湿地</h3>
    <p>共八轮，每位巡护员每轮落一片。第一轮房主先行，以后按座号轮换先手。选一片地，再选标有加号的空格。空格须与已有湿地共边，公地和其他人的地块也算。</p>
    <p>落地先得 <b>1 分</b>。邻接每种与新地不同的栖地再得 <b>1 分</b>，同种只算一次。每次从四片中取一补一，每九片包含三种栖地和三种水势的全部组合。</p>
    <h3>推潮与锁潮</h3>
    <p>从洲心向外数三环。每轮按迁徙表给出的环开始，落地后水势使潮线内收、停留或外推一环，抵达边界即停。洲心可以落地，但永不在潮线上。每人有两次锁潮机会，可在本次推潮后锁定到轮末。已锁潮或本轮最后一手不能再锁。</p>
    <h3>轮末迎鸟</h3>
    <p>潮线上的自有栖地每片 <b>+1</b>。本轮候鸟的家园每片若与食地共边 <b>+2</b>，且位于潮线上再 <b>+1</b>。食地不限归属，同一家园最多计一次，食地可以共享。</p>
    <div class="wl-guide-birds">${species.map(([bird,a,b],i)=>`<figure><canvas width="640" height="400" data-wl-study="${i}" aria-hidden="true"></canvas><figcaption><b>${bird}</b><small>${habitats[a]} 依 ${habitats[b]}</small></figcaption></figure>`).join("")}</div>
    <h3>终局连片</h3>
    <p>只计算自己共边相连、总价值最高的一片保护区。每格 <b>+1</b>，每多一种栖地 <b>+2</b>。总分相同可并列。认输后保留栖地作为公地，退出者不参与评比。</p>
    <small>鸟类搭配是本作的游戏目标，不代表真实生态学结论。</small>
  </div>`;
}
function ledger(p,name) {
  return `<div class="wl-records">
    ${p.domains.length ? '<h3>终局保护区</h3>'+p.domains.map(d=>`<p>${seat(d.pid)} ${name(d.pid)}　${d.cells.length} 格　<b>+${d.points}</b></p>`).join(""):""}
    ${p.ledger.length ? [...p.ledger].reverse().map(r=>`<h3>第 ${r.round} 轮　${species[r.bird][0]} · ${rings[r.tide]}</h3>
      <table><thead><tr><th>巡护员</th><th>修复</th><th>潮环</th><th>候鸟</th><th>同环</th><th>合计</th></tr></thead>
      <tbody>${r.rows.map(row=>`<tr><td>${seat(row.pid)} ${name(row.pid)}</td><td>${row.build}</td><td>${row.ring}</td><td>${row.sites.length*2}</td><td>${row.bonus}</td><td>+${row.total}</td></tr>`).join("")}</tbody></table>`).join(""):"<p>第一轮结束后会列出各项得分。</p>"}
    <h3>巡护日志</h3>${[...p.log].reverse().map(v=>`<small>${esc(v)}</small>`).join("")||"<p>尚无记录</p>"}
  </div>`;
}
function modal(ui,name,p) {
  const kind = ui.modal;
  if(!kind)return "";
  const title=kind==="guide"?"巡护手册":kind==="record"?"得分记录":"确认认输";
  const body=kind==="guide"?guide():kind==="record"?ledger(p,name):
    '<p>你将退出本局评比，保留的栖地会成为公地。场上只剩一位巡护员时直接结束本局。</p><button type="button" data-wl-quit class="wl-abandon">确认认输</button>';
  return `<dialog class="wl-dialog" aria-label="${title}"><header><h2>${title}</h2><button type="button" data-wl-close aria-label="关闭" autofocus>×</button></header>${body}</dialog>`;
}
function layout(state,ui) {
  const p=state.position, me=state.me, active=p.active.includes(me), mine=me===p.turn&&!p.over;
  const name = pid => esc(state.players.find(v=>v.id===pid)?.name || (pid+" 号"));
  const [bird,home,food,latin]=species[p.bird];
  const selected = p.market.find(t=>t.id===ui.tile);
  const preview=selected?.preview.find(o=>o.cell===ui.cell);
  const tide=selected?.tide??p.tide;
  const tideNote = p.locked ? p.locked+" 号锁潮" : ui.lock ? "落地后锁潮" : selected ? "预览潮环" : "当前潮环";
  const status = p.over ? "迁徙结束" : mine ? "轮到你了" : "等待 "+name(p.turn);
  const scoring = preview ? `<span>修复 <b>+${preview.build}</b></span><span>潮环 <b>+${preview.ring}</b></span><span>候鸟 <b>+${preview.sites.length*2+preview.bonus}</b></span>` : "";
  const end = p.over ? `<div data-wl-result class="wl-result">
    <strong>${p.winners.includes(me)?p.winners.length>1?"并列第一":"巡护夺魁":"本局结束"}</strong>
    <p>${p.winners.map(name).join("、")} · ${p.scores[p.winners[0]-1]} 分</p>
    ${p.domains.map(d=>`<div>${seat(d.pid)}<span>${name(d.pid)}</span><small>连片 +${d.points}</small><b>${p.scores[d.pid-1]}</b></div>`).join("")}
    <button type="button" data-wl-record>查看逐轮得分</button></div>` : "";
  return `<section class="wl-page">
    <header class="wl-head">
      <div class="wl-title"><h1>迁徙历</h1><span>第 <b>${p.round}</b> / 8 轮</span></div>
      <ol class="wl-timeline" aria-label="候鸟与每轮初始潮环">${p.calendar.map((step,i)=>`<li class="${i+1===p.round?"wl-current":i+1<p.round?"wl-past":""}" title="第 ${i+1} 轮 · ${species[step.bird][0]} · ${rings[step.tide]}"><b>${species[step.bird][0]}</b><small>${rings[step.tide]}</small></li>`).join("")}</ol>
      <nav aria-label="鹭洲操作"><button type="button" data-wl-guide>规则</button><button type="button" data-wl-record>记录</button>${active&&!p.over?'<button type="button" data-wl-resign>认输</button>':""}</nav>
    </header>
    <aside class="wl-guide">
      <figure class="wl-bird">
        <canvas width="640" height="400" data-wl-study="${p.bird}" role="img" aria-label="${bird}插画"></canvas>
        <figcaption><div><b>${bird}</b><i>${latin}</i></div>
        <p><strong>${habitats[home]}</strong> 邻 <strong>${habitats[food]}</strong>　+2</p>
        <small>每片达标的${habitats[home]}在潮线上再得 1 分</small></figcaption>
      </figure>
      <section class="wl-scores"><h2>巡护队 <small>总分</small></h2>
        ${state.players.map(({id,bot,online})=>`<div class="wl-score ${id===p.turn?"wl-live":""} ${!p.active.includes(id)?"wl-retired":""}">
          ${seat(id)}<div><b>${name(id)}</b><small>${!p.active.includes(id)?"已认输":(id===me?"你":bot?"陪练":online===false?"离线":"玩家")+" · 潮闸 "+p.locks[id-1]}</small></div><strong>${p.scores[id-1]}</strong>
        </div>`).join("")}
      </section>
    </aside>
    <section class="wl-map" aria-label="共享湿地">
      <div class="wl-map-top"><span>${tideNote}　<b>${rings[tide]}</b></span>
        <small>${p.over?"最终潮线":p.order.length===1?"本轮最后一手":"本轮还剩 "+p.order.length+" 手"}</small></div>
      <div class="wl-basin"><div class="wl-map-canvas">
        <canvas width="${W}" height="${H}" aria-hidden="true" data-wl-chart></canvas>
        ${p.board.map((t,i)=>{
          const valid=p.legal.includes(i),chosen=i===ui.cell;
          const content=t.kind!==null? (t.owner?name(t.owner):"公地")+" "+habitats[t.kind]:valid?"可以修复":"不可修复";
          const desc=(i+1)+" 号 · "+rings[t.ring]+" · "+content;
          return `<button type="button" data-wl-cell="${i}" aria-label="${desc}" title="${desc}" aria-pressed="${chosen}"${dis(!valid)}></button>`;
        }).join("")}
      </div></div>
      <div class="wl-map-key"><span><i></i>潮环每片 +1</span><span><b>公</b> 共享食地</span><span>异类邻地每种 +1</span></div>
    </section>
    <section class="wl-draft">
      <div class="wl-prompt"><h2>${status}</h2><small>${p.over?"终局":mine?"修复湿地":"观测中"}</small></div>
      ${end || `<div class="wl-market">${p.market.map(t=>`<button type="button" class="wl-tile" data-wl-tile="${t.id}" aria-label="${habitats[t.kind]} · ${shifts[t.shift+1]} · ${rings[t.tide]}" aria-pressed="${ui.tile===t.id}"${dis(!mine)}>
        <canvas width="360" height="240" data-wl-land="${t.kind}" data-wl-current="${t.shift}" aria-hidden="true"></canvas>
        <span><b>${habitats[t.kind]}</b><i>${p.locked?"锁":marks[t.shift+1]}</i></span>
        <small>${p.locked?"定潮":shifts[t.shift+1]} · ${rings[t.tide]}</small>
      </button>`).join("")}</div>
      <div class="wl-action" aria-live="polite">
        <div class="wl-tip">${!mine? (active?"金边标示当前潮线":"已退出评比，可以继续观战") : preview?
          `<b>本轮预计 +${preview.total}</b> <small>按当前版图</small>`:selected?"点选带加号的空格":ui.cell!==null?"已选 "+(ui.cell+1)+" 号，选择栖地":"选择栖地与落点"}</div>
        <div class="wl-estimate">${scoring || (p.locked?"本轮潮线已固定":"水势决定落地后的潮线")}</div>
        <div class="wl-controls">
          <button type="button" data-wl-lock aria-pressed="${ui.lock}"${dis(!p.canLock)}>${p.locked?"已锁潮":ui.lock?"取消锁潮":"锁潮 ×"+p.locks[me-1]}</button>
          <button type="button" data-wl-confirm${dis(!preview||!mine||ui.sent)}>${ui.sent?"提交中":preview?"修复 "+(ui.cell+1)+" 号":"确认修复"}</button>
        </div>
      </div>`}
    </section>
    <footer class="wl-note"><span>巡护日志</span> ${esc(p.message)}</footer>
  </section>${modal(ui,name,p)}`;
}
function paint(root,state,ui) {
  const p=state.position, selected=p.market.find(t=>t.id===ui.tile);
  const preview=selected?.preview.find(o=>o.cell===ui.cell);
  const scroll=root.scrollTop;
  const wasModal=root.querySelector(".wl-dialog");
  const dialogScroll=wasModal?.scrollTop||0;
  root.innerHTML = layout(state,ui);
  for(const c of root.querySelectorAll("[data-wl-study]"))paintSpecies(c,Number(c.dataset.wlStudy));
  for(const c of root.querySelectorAll("[data-wl-land]"))c.getContext("2d").drawImage(miniature(Number(c.dataset.wlLand),Number(c.dataset.wlCurrent??0)),0,0);
  chart(root.querySelector("[data-wl-chart]"),p,selected,ui.cell,preview);
  for(const b of root.querySelectorAll("[data-wl-cell]")) {
    const [x,y]=coord(p.board[Number(b.dataset.wlCell)]);
    b.style.left=(x/W*100)+"%";b.style.top=(y/H*100)+"%";
  }
  const dialog=root.querySelector(".wl-dialog");
  if(dialog) {
    dialog.showModal();
    dialog.scrollTop=dialogScroll;
    dialog.addEventListener("cancel",()=>{ui.modal="";});
  }
  root.scrollTop=scroll;
}
export function render(root,state,send) {
  const p=state.position;
  let ui=sessions.get(root);
  const key=[state.code,state.me,p.ply,p.round,p.turn,p.over,p.active.join("-")].join("/");
  if(!ui || ui.key!==key) {
    ui={key, tile:null,cell:null,lock:false,sent:false,
        modal:ui?.code===state.code&&ui.modal!=="resign"?ui.modal:"",code:state.code};
    sessions.set(root,ui);
  }
  const mine=p.turn===state.me&&!p.over;
  root.onclick = event => {
    const button=event.target.closest("button");
    if(!button||button.disabled||!root.contains(button))return;
    const d=button.dataset;
    if("wlGuide" in d)ui.modal="guide";
    else if("wlRecord" in d)ui.modal="record";
    else if("wlResign" in d)ui.modal="resign";
    else if("wlClose" in d)ui.modal="";
    else if("wlQuit" in d) {
      ui.modal="";
      paint(root,state,ui);
      send({op:"resign"});
      return;
    } else if(!mine||ui.sent)return;
    else if("wlTile" in d)ui.tile=Number(d.wlTile);
    else if("wlCell" in d&&p.legal.includes(Number(d.wlCell)))ui.cell=Number(d.wlCell);
    else if("wlLock" in d&&p.canLock)ui.lock=!ui.lock;
    else if("wlConfirm" in d&&ui.tile!==null&&p.legal.includes(ui.cell)) {
      ui.sent=true;
      paint(root,state,ui);
      setTimeout(()=>{
        if(sessions.get(root)===ui&&ui.sent&&root.isConnected&&root.classList.contains("wetland")) {
          ui.sent=false;
          paint(root,state,ui);
        }
      },1800);
      send({op:"plant",tile:ui.tile,cell:ui.cell,lock:ui.lock});
      return;
    } else return;
    const focus=event.detail===0;
    const attr=button.getAttributeNames().find(a=>a.startsWith("data-wl-"));
    paint(root,state,ui);
    if(focus&&!ui.modal&&attr) {
      const match=Array.from(root.querySelectorAll("["+attr+"]")).find(b=>b.getAttribute(attr)===button.getAttribute(attr));
      (match||root.querySelector("[data-wl-guide]"))?.focus({preventScroll:true});
    }
  };
  paint(root,state,ui);
}
