// SPDX-License-Identifier: GPL-3.0-or-later
// Original canvas cover illustrations. They are static decoration, with no game state.
function pen(canvas,seed=9224){
  const g=canvas.getContext('2d'),rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  function gradient(x,y,x1,y1,...colors){
    const p=g.createLinearGradient(x,y,x1,y1);
    colors.forEach((c,i)=>p.addColorStop(i/(colors.length-1),c));return p;
  }
  function path(d,color,line,width=1){
    const p=typeof d==='string'?new Path2D(d):d;
    if(color){g.fillStyle=color;g.fill(p);}
    if(line){g.strokeStyle=line;g.lineWidth=width;g.stroke(p);}
  }
  const circle=(x,y,r,c,l,w)=>{const p=new Path2D();p.arc(x,y,r,0,2*Math.PI);path(p,c,l,w);};
  function line(x1,y1,x2,y2,color,width=1){g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.lineWidth=width;g.strokeStyle=color;g.stroke();}
  function shadow(n=0){g.shadowColor='#070c0abe';g.shadowBlur=n;g.shadowOffsetY=n*.8;}
  function mist(x,y,r,c){const a=g.createRadialGradient(x,y,0,x,y,r);a.addColorStop(0,c);a.addColorStop(1,'transparent');circle(x,y,r,a);}
  function fill(...colors){g.fillStyle=gradient(0,0,660,280,...colors);g.fillRect(0,0,660,300);}
  const gold=gradient(160,90,490,190,'#875e32','#ffe09a','#d99551','#f5ce84','#a56332');
  const paper=gradient(120,0,490,200,'#a48250','#fff3cc','#ead9ae','#fff0ca');
  return {g,gradient,line,path,circle,shadow,mist,fill,rnd,gold,paper};
}

export function ship(canvas){
  const {g,gradient,rnd,line,path}=pen(canvas);
  // A fully rigged river trader silhouetted against the distant hills.
  const ink='#201f1a', timber='#54301e', brass='#e6b772';
  g.translate(78,2);
  for(let i=0;i<175;i++){
    const x=rnd()*600, y=396+rnd()*75;
    line(x,y,x+rnd()*50,y,i%3?'#091f26a3':'#d9ad666c',rnd()*2);
  }
  function sail(x,y,scale,reverse){
    g.save();g.translate(x,y);g.scale(scale*(reverse?-1:1),scale);
    line(0,-10,0,315,ink,7);line(1,-9,1,315,'#956741',1.3);
    const sheet=new Path2D('M-12 24 L134 69 Q174 157 124 246 L-50 240 Q-12 171 -12 24Z');
    path(sheet,gradient(-35,0,131,26,'#502419','#9b4022','#cc733c','#ae4829','#6c3120'),ink,3);
    g.save();g.clip(sheet);
    for(let i=0;i<19;i++){
      const x=-32+i*11;line(x,24,x-8,258,'#f6af6852');
    }
    for(let i=0;i<9;i++){
      const y=25+i*27;
      path('M-50 '+(y-10)+' Q54 '+(y+33-i*2)+' 170 '+(y+51-i*5.7),null,'#341b16',3);
      path('M-50 '+(y-8)+' Q54 '+(y+35-i*2)+' 170 '+(y+53-i*5.7),null,'#f09b56',1);
    }
    g.restore();
    path('M0 0 Q-60 -16 -99 18 Q-47 1 0 14Z','#8d291b',timber,1);
    line(0,0,139,68,ink,2);line(0,0,-77,309,ink,1.8);line(139,68,202,300,ink,1.3);
    line(-50,240,15,304,ink,2);g.restore();
  }
  line(65,368,273,40,ink,2);line(273,40,534,338,ink,2);
  sail(440,140,.66,false);sail(275,42,1.05,false);sail(145,171,.61,true);
  path('M67 335 Q208 361 392 342 L551 314 L505 384 L414 399 L132 397 L86 368 Z',ink,'#6f4d2b',3);
  path('M69 339 Q304 380 546 318 L522 347 Q255 385 96 358Z',timber,brass,2);
  for(let i=0;i<19;i++){const x=107+i*20;line(x,354-(x-263)**2*.00037,x,371-(x-263)**2*.00037,brass,1.6);}
  path('M176 332 L176 305 L322 305 L322 345 L176 345Z',timber,ink,3);
  for(let i=0;i<9;i++){g.fillStyle=i%3===1?'#ffb949':'#a96933';g.fillRect(181+i*16,311,10,18);}
  path('M158 309 Q185 306 202 288 L292 288 Q309 305 339 309 Z',ink,brass,1.2);
  line(81,332,14,298,ink,4);line(81,335,2,320,ink,2);
  for(let i=0;i<30;i++){
    const y=393+rnd()*15;line(56+rnd()*328,y,344+rnd()*227,y,i%2?'#1b2a25':'#c8924a88',rnd()*2+1);
  }
}
export function cover(box,id){
  box.classList.add('art-'+id);
  const canvas=document.createElement('canvas');
  canvas.width=660;canvas.height=300;canvas.setAttribute('aria-hidden','true');box.append(canvas);
  const {g,rnd,path,circle,line,gradient,shadow,mist,fill,gold,paper}=pen(canvas);
  const night='#102b30',red='#a73e26';
  function waters(land){
    const warm=land==='campaign';
    fill(...(warm?['#273844','#46676d','#f6bd80']:['#35666c','#97b098','#f7d898']));
    const moon=warm?448:440;
    mist(moon,103,126,'#ffd47290');circle(moon,103,58,'#f9dda1');
    for(let i=0;i<4;i++){
      g.beginPath();g.moveTo(0,300);
      for(let x=0;x<700;x+=6){
        const y=144+i*20+Math.sin(x*.016+i*1.9)*23+Math.sin(x*.05+i)*5+rnd()*6;
        g.lineTo(x,y);
      }
      g.lineTo(680,300);g.fillStyle=['#24454d53','#254b5197','#24474ce0','#102f37'][i];g.fill();
    }
    g.fillStyle=gradient(0,212,0,300,warm?'#41616b':'#637b69','#102b32');g.fillRect(0,212,660,94);
    for(let i=0;i<220;i++){const x=rnd()*660,y=211+rnd()*89;line(x,y,x+rnd()*30,y,Math.abs(x-moon)<48?'#f6c079a8':'#eeeec83d',rnd()*2);}
    for(let i=0;i<6;i++){
      const x=340+rnd()*220,y=45+rnd()*72;path('M'+x+' '+y+' q6 -3 12 4 q2 -7 12 -8',null,night,1.6);
    }
  }
  if(id==='campaign'){
    waters(id);
    path('M0 266 L97 246 L149 223 L206 223 L273 188 L307 191 L350 219 L394 234 L420 271 L530 300 L0 300Z','#101f2a');
    path('M252 199 L264 77 L291 77 L303 193Z',gradient(263,115,297,115,'#536164','#cbac80','#f9dfaa'),'#301f21',2);
    path('M260 115 L295 115 L298 143 L257 143Z','#93372b');
    path('M250 83L250 75H306V83Z M257 54L277 39L298 54Z M257 54H298V76H257Z',night);
    g.fillStyle='#ffdc7a';g.fillRect(264,56,27,16);line(277,55,277,72,night,2);
    mist(278,63,57,'#ffce7ac0');
    path('M285 61L660 10V105L285 67Z',gradient(285,60,660,60,'#fff5c773','#eee0b500'));
    for(let i=0;i<7;i++)line(303+i*8,213+i*2,303+i*8,217+i*2,'#f7ae5d',3);
  }else if(id==='wetland'){
    waters(id);
    for(let k=0;k<58;k++){
      const x=rnd()*660,y=135+rnd()*142;
      if(x>230&&x<440)continue;
      path('M'+x+' 300 Q'+(x+2)+' '+(y+55)+' '+(x+28)+' '+y,null,k%2?'#253e29':'#b9934c',2.4);
      path('M'+(x+28)+' '+y+'q-5 -19 12 -32q1 17 -12 32','#7a5629');
    }
    line(288,194,310,271,'#372f21',5);line(315,196,332,224,'#372f21',5);line(332,224,362,246,'#372f21',4);
    path('M193 219 Q226 158 326 157 C410 140 303 88 389 55 Q410 39 433 57 L430 68 C340 68 434 172 342 207 Q291 232 193 219Z',paper,'#fff5cb',2);
    path('M189 223 Q244 136 331 160 Q340 203 219 219 Q290 195 297 182Z','#fef5d9');
    path('M425 55 L519 72 L425 67Z','#d9923f');circle(417,57,4.2,night);
    for(let j=0;j<10;j++)path('M'+(217+j*8)+' 212q55 -22 83 -47',null,'#aa98606a',1.6);
  }else if(id==='go'){
    fill('#9c6130','#e3ae61','#f1c278','#97613a');
    for(let i=0;i<480;i++){const x=rnd()*740; line(x,0,x-27,300,'#40240811',rnd()*2);}
    g.translate(307,139);g.rotate(-.22);g.scale(1,.79);
    for(let i=-6;i<=6;i++){
      line(i*72,-380,i*72,380,'#5e340f',2.5);
      line(-480,i*72,480,i*72,'#5e340f',2.5);
    }
    for(let [x,y,a] of [[1,1,0],[0,0,1],[-1,1,1],[0,1,0],[1,-1,1],[2,0,0],[-1,-1,0],[0,-1,0],[-2,0,1],[2,1,1],[3,0,0],[1,0,1],[-2,-1,0]]){
      x*=72;y*=72;const c=g.createRadialGradient(x-13,y-21,1,x,y,38);
      [a?'#fffef8':'#868885',a?'#eee9dd':'#252934',a?'#958670':'#090b0f'].forEach((col,i)=>c.addColorStop(i===1?.39:i*.5,col));
      shadow(7);circle(x,y+7,35,a?'#766856':'#110b09');shadow();circle(x,y,35,c);
    }
  }else if(id==='chess'){
    fill('#1c2e42','#344758','#091619');mist(380,80,260,'#b6c6bf72');
    for(let i=0;i<2;i++)for(let j=-2;j<9;j++){
      g.fillStyle=(i+j)%2?'#bd9a64':'#142425';g.fillRect(j*110+i*14,235+i*33,110,33);
    }
    g.save();g.translate(80,20);g.scale(.83,.83);
    for(const off of [0,410]){
      path('M98 95Q130 115 163 95L151 124L151 158Q153 223 187 254L76 254Q113 211 110 162L110 124Z','#10191e','#bea366',2);
      circle(131,75,26,'#152022','#bea366',2);g.translate(off===0?410:-410,0);
    }g.restore();
    shadow(16);path('M242 244 Q353 177 316 125 Q272 170 232 136 L221 113 L291 54 L300 9 L332 34 Q452 57 445 226 L451 244Z',gold,'#efd391',3);shadow();
    path('M332 43Q404 68 410 207 Q385 166 363 155 Q397 201 387 226 L285 226 Q386 144 332 93 Q288 146 244 132 L233 114 L314 58 L310 30Z',gradient(276,48,419,196,'#fff9db','#d8b778','#935e29'));
    path('M334 49Q436 111 430 216Q419 169 396 137Q372 73 334 49','#7d4d26');
    circle(308,79,7,'#60361b','#ffdf91',2);circle(242,117,4,'#60361b');
    path('M230 241H467V255H478V275H219V255H230Z',gold,'#efdaab',2);
  }else if(id==='liarsdice'||id==='cribbage'){
    fill(...(id==='cribbage'?['#512522','#954a35','#361922']:['#0e3532','#267562','#0b2827']));
    for(let i=0;i<10;i++)circle(320,140,85+i*32,null,'#ffdf8f18',2);
    if(id==='liarsdice'){
      for(let [x,y,v,a] of [[206,176,3,.29],[324,104,5,-.25],[437,182,4,.2]]){
        g.save();g.translate(x,y);g.rotate(a);shadow(16);
        g.fillStyle='#96673e';g.beginPath();g.roundRect(-51,-48,102,113,19);g.fill();shadow();
        g.fillStyle=paper;g.beginPath();g.roundRect(-51,-54,102,102,19);g.fill();
        for(let j=0;j<v;j++){
          const [px,py]=v===3?[j-1,j-1]:[[-1,-1],[1,1],[-1,1],[1,-1],[0,0]][j];
          circle(px*28,py*28-3,9,v===4?'#ad2823':'#233233','#eac287',1);
        }g.restore();
      }
    }else{
      for(let j=0;j<4;j++){
        g.save();g.translate(332,341);g.rotate((j-1.5)*.265);shadow(12);
        g.beginPath();g.roundRect(-82,-292,164,242,11);g.fillStyle='#fae7c0';g.fill();shadow();
        g.strokeStyle='#957454';g.lineWidth=2;g.strokeRect(-74,-284,148,226);
        g.textAlign='center';g.fillStyle=j%2?red:night;g.font='bold 37px Georgia';g.fillText(['5','J','Q','K'][j],-54,-244);
        g.font='33px Georgia';g.fillText(['♣','♦','♠','♥'][j],-54,-209);g.font='106px Georgia';g.fillText(['♣','♦','♠','♥'][j],4,-132);g.restore();
      }
    }
  }else if(id==='bridge'){
    fill('#182833','#3c646d','#10242f');mist(346,134,185,'#66918875');
    for(let i=0;i<5;i++)circle(330,150,83+i*17,null,'#eace902e',1.4);
    for(const [x,y,r,s,c] of [[225,150,-.15,'♣',night],[333,81,.15,'♥',red],[440,150,.24,'♠',night],[333,221,-.04,'♦',red]]){
      g.save();g.translate(x,y);g.rotate(r);shadow(11);
      g.fillStyle='#f7edcf';g.beginPath();g.roundRect(-54,-74,108,148,8);g.fill();shadow();
      g.strokeStyle='#ab9265';g.lineWidth=1;g.strokeRect(-47,-67,94,134);
      g.fillStyle=c;g.font='bold 90px Georgia,serif';g.textAlign='center';g.fillText(s,0,28);g.restore();
    }
    shadow(11);circle(331,146,47,night,gold,4);shadow();
    g.fillStyle='#ebcb88';g.textAlign='center';g.font='bold 32px Georgia';g.fillText('3NT',331,157);
  }else if(id==='mahjong'){
    fill('#27241d','#846037','#392e22');mist(320,116,280,'#ffd69075');
    for(let i=0;i<28;i++)line(i*31-33,0,i*31-79,285,'#eed7a122',1.8);
    for(const [x,y,r,char,color] of [[182,163,-.16,'南',night],[332,131,.04,'發','#216043'],[474,175,.2,'中','#ac3823']]){
      g.save();g.translate(x,y);g.rotate(r);shadow(14);
      for(const [off,c] of [[23,'#0f3528'],[19,'#24594b'],[12,'#c8ac7b'],[5,'#e0cf9f'],[0,'#faeacd']]){
        g.fillStyle=c;g.beginPath();g.roundRect(-69,-85+off,138,173,14);g.fill();shadow();
      }
      g.strokeStyle='#ffffef';g.lineWidth=3;g.beginPath();g.roundRect(-64,-80,128,163,11);g.stroke();
      g.fillStyle=color;g.font='bold 110px STKaiti,KaiTi,SimSun,serif';g.textAlign='center';g.fillText(char,0,38);g.restore();
    }
  }else if(id==='poker'){
    fill('#181e32','#403e66','#171c32');
    mist(339,137,274,'#9d9ecf55');
    for(let i=0;i<6;i++)circle(347,131,183+i*9,null,'#e8cc913d',1.5);
    for(const [x,y,r,suit,c] of [[257,153,-.23,'♦',red],[366,165,.16,'♠',night]]){
      g.save();g.translate(x,y);g.rotate(r);shadow(14);
      g.beginPath();g.roundRect(-87,-122,174,244,10);g.fillStyle='#f6e8cd';g.fill();shadow();
      g.strokeStyle='#a78353';g.lineWidth=1.6;g.strokeRect(-80,-115,160,230);
      g.fillStyle=c;g.textAlign='center';g.font='bold 35px Georgia';g.fillText('A',-57,-77);
      g.font='31px Georgia';g.fillText(suit,-57,-44);g.font='126px Georgia';g.fillText(suit,6,44);g.restore();
    }
    for(const [x,y,color,n] of [[454,245,'#923628',6],[534,265,'#234458',3],[374,281,'#126053',2]]){
      g.save();g.translate(x,y);g.scale(1,.66);shadow(10);
      for(let j=0;j<n;j++){
        circle(0,0,56,color,'#100b17',2);shadow();
        for(let i=0;i<8;i++){g.rotate(Math.PI/4);line(47,0,56,0,'#ead29c',10);}
        g.translate(0,-12);
      }
      circle(0,12,38,null,'#edce93',3);circle(0,12,32,null,'#edce93',1);
      g.fillStyle='#edce93';g.textAlign='center';g.font='bold 35px Georgia';g.fillText('♦',0,23);
      g.restore();
    }
  }else if(id==='crokinole'){
    fill('#3c2720','#9c6241','#472318');
    g.save();g.translate(352,167);g.scale(1,.77);g.rotate(-.28);
    shadow(26);circle(0,0,312,'#512d1c','#26110a',21);shadow();
    circle(0,0,280,'#2a1710','#bc8451',10);
    circle(0,0,256,gradient(-205,-211,134,191,'#ad5825','#f5c277','#d6883e','#8a3f19'),'#481d0a',4);
    g.save();g.clip(new Path2D('M-256 0A256 256 0 1 0 256 0A256 256 0 1 0 -256 0Z'));
    for(let j=0;j<205;j++){
      const y=rnd()*520-260, a=rnd()*4;
      const p=new Path2D();p.moveTo(-265,y);p.bezierCurveTo(-90,y+14+a,44,y-17+a,265,y);
      path(p,null,j%3?'#6c230f21':'#ffe2aa41',.7+rnd()*1.7);
    }
    g.restore();
    for(const r of [240,175,105])circle(0,0,r,null,'#653013',3);
    for(let i=0;i<4;i++){g.rotate(Math.PI/2);line(174,0,240,0,'#653013',3);}
    circle(0,0,25,'#381c0e','#ffd696',3);circle(-3,-3,19,'#1b140e');
    const puck=(x,y,r,a,b,side)=>{
      shadow(12);circle(x,y,r,side,'#301d0e',1.8);shadow();
      circle(x,y-6,r,gradient(x-r,y-r,x+r,y+r,a,b),side,1);
      circle(x,y-6,r*.77,null,'#ffedc074',1.3);
      circle(x-5,y-13,r*.24,'#ffffff30');
    };
    for(let i=0;i<8;i++)puck(105*Math.cos(i*Math.PI/4),105*Math.sin(i*Math.PI/4),7,'#e8d7a7','#3a2011','#67351e');
    puck(60,-29,27,'#ff9363','#af2722','#661615');
    puck(-135,52,27,'#80c3d0','#195575','#0b293d');
    puck(179,65,27,'#80c3d0','#195575','#0b293d');
    puck(-65,-135,27,'#ff9363','#af2722','#661615');g.restore();
  }else if(id==='nim'){
    fill('#161e38','#2d4763','#102535');
    mist(380,180,260,'#9a89df44');
    for(let i=0;i<110;i++)circle(660*rnd(),300*rnd(),.5+1.5*rnd(),'#faf5eb80');
    for(let i=0;i<4;i++){
      const n=i*2+1,y=48+63*i;
      line(337-n*29,y,337+n*29,y,'#e6c58e62',2);
      for(let j=0;j<n;j++){
        const x=337+(j-i)*58;
        mist(x,y,34,'#ffd38258');
        g.save();g.translate(x,y);g.rotate(.34+(rnd()-.5)*.34);
        shadow(6);path('M0 -26L8 -8L26 0L8 8L0 26L-8 8L-26 0L-8 -8Z',gradient(-10,-20,8,16,'#fff3c6','#eec16d','#a36633'),'#f2cf91',1);
        shadow();path('M0 -23L0 0L-23 0L-7 -7Z M23 0L7 7L0 23L0 0Z','#fff4c8');circle(0,0,4,'#fff9ed');g.restore();
      }
    }
  }else if(id==='backgammon'){
    fill('#301e1a','#81432b','#201615');
    g.save();g.translate(325,160);g.rotate(-.18);
    shadow(18);g.fillStyle='#764126';g.fillRect(-300,-213,600,426);shadow();
    g.fillStyle='#e8b779';g.fillRect(-277,-197,554,390);
    for(const side of [-1,1]){
      for(let i=0;i<12;i++){
        const x=(i-6)*43+(i<6?-18:18);
        path('M'+x+' '+(side*194)+' h42 l-21 '+(-side*157)+'Z',i%2===(side>0?1:0)?'#743227':'#2a5055');
      }
    }
    g.fillStyle='#66351f';g.fillRect(-13,-198,26,396);
    for(const [x,y,n,c] of [[-232,177,4,0],[-169,-177,3,1],[-83,177,2,1],[100,-177,4,0],[187,177,4,1]]){
      for(let j=0;j<n;j++){
        const a=y-Math.sign(y)*j*42;
        shadow(5);circle(x,a,21,c?'#121e26':'#985534');shadow();
        circle(x,a-4,20,c?gradient(x,a-22,x,a+16,'#2f5974','#102832'):paper,'#402414',1.8);
        circle(x,a-4,15,null,c?'#7992a2':'#b57742',1.5);
      }
    }
    for(const angle of [.21,-.14]){
      g.save();g.translate(angle>0?-57:41,0);g.rotate(angle);shadow(10);
      g.beginPath();g.roundRect(-25,-25,50,50,7);g.fillStyle='#eddabb';g.fill();shadow();
      for(const x of [-12,12])for(const y of [-12,12])circle(x,y,4,'#6d2e1c');
      if(angle>0)circle(0,0,4,'#6d2e1c');g.restore();
    }
    g.restore();
  }else if(id==='taikyoku'){
    // A long view across the 36-file field and the two royal guards.
    fill('#45271a','#b48147','#4b2919');
    for(let i=0;i<=36;i++){
      const x=330+(i-18)*13, y=330+(i-18)*28;
      line(x,-5,y,318,i%3?'#502e2275':'#522b1d',i%3?1:2);
      const h=308*Math.pow(i/36,1.42);
      line(0,h,660,h,i%3?'#371d1759':'#5a301d',i%3?1:1.7);
    }
    for(let r=0;r<6;r++)for(let k=-17;k<18;k++){
      const scale=4.2+r*.21;
      path('M'+(330+k*(13.5+r*.56))+' '+(12+r*13)+'l'+(-scale)+' '+(-.7*scale)+'v'+(-1.5*scale)+'h'+(2*scale)+'v'+(1.5*scale)+'z','#e7be82','#6c3627',.9);
    }
    for(const [x,y,angle,t] of [[206,176,-.19,'獅子'],[463,156,.18,'飛将'],[332,166,0,'王将']]){
      g.save();g.translate(x,y);g.rotate(angle);shadow(13);
      path('M-65 87L-53 -64L0 -89L53 -64L65 87Z','#6f351a','#492c1a',3);
      path('M-65 78L-53 -73L0 -98L53 -73L65 78Z',gradient(0,-89,16,80,'#f5d399','#ffedbc','#d6a668'),'#82512c',2);
      shadow();g.fillStyle=t==='王将'?'#8e241c':'#2d2117';g.font='bold 63px KaiTi,STKaiti,SimSun,serif';g.textAlign='center';
      [...t].forEach((c,j)=>g.fillText(c,0,j*66-9));g.restore();
    }
  }else if(id==='shogi'){
    fill('#543019','#daa365','#8c5129');
    for(let i=-5;i<18;i++){line(i*58,0,i*58-95,300,'#57351e7d',2);line(0,i*60-65,660,i*60+12,'#57351e7d',2);}
    for (const [x,y,d,t,a] of [[198,163,-.19,'飛車',0],[464,112,3.35,'と',1],[342,165,.04,'王将',0]]){
      g.save();g.translate(x,y);g.rotate(d);shadow(16);
      for(const gap of [8,0]){
        g.save();g.translate(0,gap);
        path('M-69 82L-55 -64L0 -90L55 -64L69 82Z',gap?'#6e3416':gradient(-28,-80,46,72,'#edb964','#ffe1a0','#d79743'),'#542f1b',2.4);
        g.restore();shadow();
      }
      g.font='bold 65px KaiTi,STKaiti,SimSun,serif';g.fillStyle=a?'#b83720':'#302117';g.textAlign='center';
      for(let j=0;j<t.length;j++)g.fillText(t[j],0,t.length===1?22:j*64-5);
      g.restore();
    }
  }else if(id==='euchre'){
    fill('#10332d','#30645b','#0b2e2e');mist(321,142,184,'#8cc7a449');
    for(let i=0;i<8;i++)circle(335,160,90+i*21,null,'#edca8a30',1);
    for(const [x,y,angle,c,s] of [[185,192,-.30,night,'♠'],[315,147,-.06,red,'♦'],[450,152,.23,red,'♥']]){
      g.save();g.translate(x,y);g.rotate(angle);shadow(14);g.fillStyle='#f6ead3';
      g.beginPath();g.roundRect(-91,-124,182,248,11);g.fill();shadow();
      g.strokeStyle='#b58b56';g.lineWidth=1.6;g.strokeRect(-83,-115,166,230);
      g.fillStyle=c;g.textAlign='center';g.font='bold 43px Georgia';g.fillText('J',-60,-68);
      g.font='32px Georgia';g.fillText(s,-60,-34);g.font='146px Georgia';g.fillText(s,7,48);g.restore();
    }
  }else if(id==='hearts'||id==='spades'){
    const hearts=id==='hearts',pip=hearts?'♥':'♠';
    fill(...(hearts?['#331628','#7f3549','#371826']:['#132832','#2b5274','#111b30']));
    for(let i=0;i<11;i++)circle(327,155,72+18*i,null,'#d6bd8550',1);
    const colors=hearts?['#742037','#bc3a34','#272837']:['#172536','#153950','#234969'];
    for(let i=0;i<3;i++){
      const x=[201,457,329][i],y=[198,184,154][i];
      g.save();g.translate(x,y);g.rotate([-.28,.26,-.07][i]);shadow(18);
      g.fillStyle=i===2?'#fff0cb':colors[i];g.beginPath();g.roundRect(-98,-129,196,258,14);g.fill();shadow();
      g.strokeStyle='#c79a5a';g.lineWidth=2;g.strokeRect(-88,-119,176,238);
      g.fillStyle=i===2?(hearts?'#b42f32':'#152233'):'#f6d390';
      g.font='bold 38px Georgia';g.textAlign='center';g.fillText(hearts?['J','Q','A'][i]:['K','Q','A'][i],-61,-70);
      g.font='33px Georgia';g.fillText(i===1&&hearts?'♠':pip,-61,-38);
      g.font='154px Georgia';g.fillText(i===1&&hearts?'♠':pip,5,53);g.restore();
    }
  }else if(id==='xiangqi'){
    fill('#8d4728','#f0c589','#b76a36');g.translate(323,155);g.rotate(-.16);
    for(let i=-6;i<=6;i++){line(-400,i*95,400,i*95,'#5b301bd0',3);line(i*95,-240,i*95,240,'#5b301bd0',3);}
    line(-95,-190,95,0,'#5b301bd0',3);line(-95,0,95,-190,'#5b301bd0',3);
    for(const [x,y,t,c,r] of [[-190,-95,'卒',night,51],[190,95,'炮',red,57],[95,-42,'將',night,79],[-75,53,'帥',red,94]]){
      shadow(18);circle(x,y+8,r,'#73361e','#5d3018',3);shadow();
      circle(x,y,r,gradient(x-r,y-r,x+r,y+r,'#ffe3a0','#e7ad6b','#f6ca87'),'#86451d',4);
      circle(x,y,r-8,null,c,3);circle(x,y,r-15,null,c,1);
      g.textAlign='center';g.fillStyle=c;g.font='bold '+r*1.23+'px STKaiti,KaiTi,SimSun,serif';g.fillText(t,x,y+r*.43);
    }
  }else if(id==='carrom'){
    fill('#512a18','#b66a3c','#472819');
    g.save();g.translate(342,155);g.rotate(.19);
    g.fillStyle=gradient(-250,-250,255,260,'#bf8e4e','#ffdf9f','#cf9959');g.fillRect(-253,-252,506,506);
    circle(0,0,112,null,'#622b20',4);circle(0,0,120,null,'#622b20',1);
    for(let k=0;k<4;k++){
      line(-169,-182,169,-182,'#642615',3);line(-169,-145,169,-145,'#642615',2);
      for(const i of [-1,1])circle(169*i,-164,19,'#ad3725','#442014',3);
      circle(220,220,30,'#291709','#492719',5);g.rotate(Math.PI/2);
    }
    for(const [x,y,color] of [[0,0,'#c93b24'],[-60,-23,night],[63,26,night],[0,62,'#ffefcb'],[-57,44,night],[40,-54,'#ffefcb'],[-31,-77,'#ffefcb'],[-155,61,'#ffefcb'],[144,-75,night],[191,104,'#f7c97a']]){
      shadow(7);circle(x,y,28,color,'#6a432d',2);shadow();circle(x,y,22,null,'#c3935ea8',2);circle(x,y,16,null,'#c3935e99',1);
    }
    g.restore();
  }else if(id==='freekill'){
    fill('#351e25','#983426','#321921');
    for(let i=0;i<20;i++)circle(335,155,70+i*15,null,'#e9b65f25',1);
    for(let i=0;i<320;i++){const x=rnd()*660,y=rnd()*300;line(x,y,x+rnd()*16,y-7,'#f0a55780',rnd()*2);}
    g.translate(337,143);g.rotate(-.10);
    shadow(18);circle(0,0,119,'#361a1b','#ba763e',4);shadow();circle(0,0,109,null,'#edc27d',1.6);
    g.font='bold 164px STKaiti, KaiTi, "Noto Serif CJK SC", SimSun, serif';
    g.textAlign='center';g.fillStyle='#edca89';g.fillText('杀',0,55);
  }else if(id==='harbor'){
    waters(id);const c=document.createElement('canvas');c.width=740;c.height=482;ship(c);g.drawImage(c,76,-14,490,320);
  }else{
    fill('#122d3b','#326162','#182737');
    for(let i=0;i<10;i++)circle(338,147,73+i*19,null,'#e9bd753f',2);
    shadow(20);circle(338,147,87,gold);shadow();
    circle(338,147,76,'#162835');
    path('M338 85 L394 182 H282 Z',gold);circle(338,156,18,'#162835');
  }
  g.resetTransform();
  for(let i=0;i<5200;i++){
    g.fillStyle=i%2?'#ffd78c12':'#241c1312';g.fillRect(rnd()*660,rnd()*300,2,1.4);
  }
}
// Offline scenery for low-data tables. Art depends only on the canvas dimensions.
export function shoreline(canvas){
  const {g,rnd,gradient,path,line,circle,mist}=pen(canvas,1760);
  g.fillStyle=gradient(0,0,0,340,'#274f59','#81a59a','#ead19b','#c69059');
  g.fillRect(0,0,1440,340);
  mist(795,104,217,'#f4daa1b8');circle(795,104,53,'#f9e4b1');
  for(let n=0;n<6;n++){
    const ink=['#3e666f60','#446c75ad','#356267cc','#285157e6','#173f47','#123640'][n];
    g.beginPath();g.moveTo(0,320);
    for(let x=0;x<1452;x+=4){
      const y=130+n*23+Math.sin(x*.009+n*2.4)*41+Math.sin(x*.023+n)*12+
        Math.sin(x*.061+n*.93)*5+rnd()*6;
      g.lineTo(x,y);
    }
    g.lineTo(1450,340);g.closePath();g.fillStyle=ink;g.fill();
  }
  g.fillStyle=gradient(0,253,0,340,'#628983','#133944');g.fillRect(0,253,1440,90);
  for(let i=0;i<540;i++){
    const x=rnd()*1440,y=253+rnd()*90;
    line(x,y,x+4+rnd()*42,y,Math.abs(x-789)<36+rnd()*80?'#ffde8cbd':'#e0cba145',rnd()*1.9);
  }
  for(let i=0;i<9;i++){
    const x=620+rnd()*160,y=54+rnd()*72;
    path('M'+x+' '+y+'q8 -4 14 3q3 -6 12 -8',null,'#25494b',1.8);
  }
}
