// SPDX-License-Identifier: GPL-3.0-or-later
// Run "node tests/tables_protocol.mjs 8766" against a loopback Jiangyue server.
// The only codes and credentials used below are issued to this process.
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {setTimeout as pace} from 'node:timers/promises';
import {mkdir, writeFile} from 'node:fs/promises';
import {base, wsOrigin, port, stamp, until, checkView} from './local.mjs';

const report = {...stamp(), checks:[], stateMessages:0, expectedErrors:0, sessions:0, pass:false};
const proof = new URL('../proof/', import.meta.url);
const active = new Set();
const secretKeys = new Set(['token','session','password','seed','keys','hands','deck','rng']);
const create = (game, size=2, options={}) => ({type:'create', game, size, name:'甲', options, listed:false});
const join = (code, name='乙') => ({type:'join', code, name});
const move = uci => ({op:'move', uci});
const action = (revision, action) => ({type:'act', revision, action});
function passed(name) { report.checks.push(name); console.log('PASS',name); }

function status(path,headers={}) {
  return new Promise((resolve,reject)=>{
    const request=httpRequest({host:'127.0.0.1',port,path,headers,agent:false,signal:AbortSignal.timeout(5000)});
    request.on('response',res=>{res.resume();resolve({code:res.statusCode,h:res.headers});});
    request.on('upgrade',(res,sock)=>{sock.end();resolve({code:res.statusCode,h:res.headers});});
    request.on('error',reject);
    request.end();
  });
}
async function httpChecks(){
  for (const path of ['/','/freekill','/index.html','/rankings.json']) {
    const {code,h} = await status(path);
    assert.equal(code,200);
    assert.equal(h['cache-control'],'private, no-cache');
    assert.match(h.etag,/^"[a-f0-9]{64}"$/);
    assert.equal((await status(path,{'If-None-Match':h.etag})).code,304);
    assert.equal((await status(path,{'If-None-Match':'W/'+h.etag})).code,304);
    const gzip=await status(path,{'Accept-Encoding':'gzip'});
    assert.equal(gzip.h['content-encoding'],'gzip');
    assert.equal(gzip.h.vary,'Accept-Encoding');
    assert.notEqual(gzip.h.etag,h.etag);
    assert(Number(gzip.h['content-length'])<Number(h['content-length']));
    assert.equal((await status(path,{'Accept-Encoding':'gzip;q=0,*;q=1'})).h.etag,h.etag);
    assert.equal((await status(path,{'Accept-Encoding':'gzip','If-None-Match':h.etag})).code,200);
    assert.equal(h['x-content-type-options'],'nosniff');
    assert.equal(h['referrer-policy'],'no-referrer');
    assert.equal(h['cross-origin-resource-policy'],'same-origin');
    const policy=h['content-security-policy']||'';
    const media=path==='/freekill'||path==='/index.html'?'blob:':"'none'";
    assert.equal(policy.split(';').map(row=>row.trim()).find(row=>row.startsWith('media-src ')),'media-src '+media);
    for(const dir of ["default-src 'self'","frame-ancestors 'none'","object-src 'none'"]){
      assert(policy.includes(dir),'missing policy '+dir);
    }
    if(path.endsWith('.json'))assert.match(h['content-type'],/application\/json/);
  }
  passed('Portal, ranked data and both FreeKill entrances retain restrictive headers');
  passed('Explicit gzip negotiation, identity fallback, Vary and conditional revalidation');
  assert.equal((await status('/missing-resource.json')).h['cache-control'],'no-store');
  for (const path of ['/docs/protocol.md','/tests/local.mjs','/server/app.py','/.local/','/proof/','/vendor/tenyear.json']){
    assert([403,404].includes((await status(path)).code));
  }
  passed('Server, private workspace, test and evidence files are not web assets');
  // These are fixture headers; the actual socket is always 127.0.0.1:port.
  const otherPort=port===65535?port-1:port+1;
  const other='127.0.0.1:'+otherPort;
  const upgrade={Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13',
                 'Sec-WebSocket-Key':'dGhlIHNhbXBsZSBub25jZQ=='};
  const denied=async(path,headers)=>assert([400,403,421].includes((await status(path,headers)).code));
  await denied('/',{Host:other});
  for(const path of ['/ws','/tables']){
    await denied(path,upgrade);
    await denied(path,{...upgrade,Origin:'http://'+other});
    await denied(path,{...upgrade,Host:other,Origin:base});
  }
  passed('Host is pinned, both transports require a matching Origin');
}

function verifyPublicView(s) {
  assert(['hall','waiting','play','over'].includes(s.stage));
  for (const key of Object.keys(s))assert(!secretKeys.has(key));
  if(s.stage==='hall') {
    assert(Array.isArray(s.rooms)&&Array.isArray(s.games));
    for(const r of s.rooms)assert.deepEqual(Object.keys(r).sort(),['code','count','game','size']);
    return;
  }
  assert(Number.isSafeInteger(s.revision)&&s.revision>=1);
  assert(s.players.some(p=>p.id===s.me)&&s.players.some(p=>p.id===s.host));
  assert.equal(s.players.length,new Set(s.players.map(p=>p.id)).size);
  for(const p of s.players)assert.deepEqual(Object.keys(p).sort(),['bot','id','name','online']);
  if(s.stage==='waiting'){assert.equal(s.position,null);return;}
  assert(s.position);
  for (const key of Object.keys(s.position))assert(!secretKeys.has(key));
  if(s.game==='campaign'&&s.me!==s.host){
    for(const key of ['saveKey','gmNotes','fog'])assert(!(key in s.position));
    assert(!s.position.pieces.some(p=>p.hidden));
    for(const row of s.position.crew)if(row.id!==s.me)assert(!('private' in row));
  }
}
class Peer {
  state=null; credential=''; changes=0; errors=0; fault=null;
  constructor(path='/tables'){
    this.path=path;
    this.ws=new WebSocket(wsOrigin+path,{headers:{Origin:base}});
    this.ws.addEventListener('error',()=>{this.fault=Error('Connection interrupted');});
    this.ws.addEventListener('message',({data})=>{
      try{
        const msg=JSON.parse(data);
        if(msg.type==='rooms') return;
        if(msg.type==='session'){
          assert(typeof msg.token==='string'&&msg.token.length>16);
          this.credential=msg.token;report.sessions++;return;
        }
        if(msg.type==='error'){
          assert(typeof msg.message==='string'&&msg.message.length>0);
          this.errors++;return;
        }
        assert.equal(msg.type,'state');
        if(path==='/ws')checkView(msg.state);else verifyPublicView(msg.state);
        this.state=msg.state;this.changes++;report.stateMessages++;
      }catch(error){this.fault=error;}
    });
    active.add(this);
  }
  wait(fn,label){
    return until(()=>{
      if(this.fault)throw this.fault;
      if(this.ws.readyState===WebSocket.CLOSED)throw Error('Unexpected close during '+label);
      return fn();
    },label,8000,12);
  }
  async connect(){
    await this.wait(()=>!!this.state,'initial lobby');
    assert.equal(this.state.stage,this.path==='/ws'?'lobby':'hall');
    return this;
  }
  send(packet){this.ws.send(typeof packet==='string'?packet:JSON.stringify(packet));}
  async reject(packet,label){
    const errors=this.errors,changes=this.changes,rev=this.state.revision;
    this.send(packet);
    await this.wait(()=>this.errors>errors,label);
    assert.equal(this.changes,changes);
    assert.equal(this.state.revision,rev);
    report.expectedErrors++;
    passed(label);
  }
  async commit(packet){
    const changes=this.changes,errors=this.errors;
    this.send(packet);
    await this.wait(()=>this.changes>changes||this.errors>errors,'valid '+packet.type);
    assert.equal(this.errors,errors,'valid '+packet.type+' was refused');
  }
  play(a){return this.commit(action(this.state.revision,a));}
  async close(){
    if(this.ws.readyState===WebSocket.OPEN)this.ws.close();
    await until(()=>this.ws.readyState===WebSocket.CLOSED,'close',3500,15);
    active.delete(this);
  }
  async leave(){
    if(!['hall','lobby'].includes(this.state?.stage)){
      this.send({type:'leave'});
      await this.wait(()=>['hall','lobby'].includes(this.state.stage),'return to entry');
    }
  }
}
async function peers(n=2,path='/tables'){
  return Promise.all(Array.from({length:n},()=>new Peer(path).connect()));
}
async function closeAll(){
  const list=[...active];
  // Leave explicitly so even a failing test does not strand a private room.
  for(const p of list)if(p.ws.readyState===WebSocket.OPEN){
    try{await p.leave();}catch{p.send({type:'leave'});}
  }
  await Promise.allSettled(list.map(p=>p.close()));
}
async function sync(a,b){
  const revision=a.state.revision;
  await b.wait(()=>b.state?.revision===revision,'second seat sees revision');
  assert(a.state.code===b.state.code&&a.state.game===b.state.game);
  assert.notEqual(a.state.me,b.state.me);
  assert.deepEqual(a.state.players,b.state.players);
  assert.equal(a.state.stage,b.state.stage);
}
async function together(a,b,game,size=2){
  await a.commit(create(game,size));
  assert(a.credential);
  await b.commit(join(a.state.code));
  assert(b.credential&&a.credential!==b.credential);
  await sync(b,a);
}
async function start(a,b){
  await a.commit({type:'start',revision:a.state.revision});
  if(b)await sync(a,b);
  assert.equal(a.state.stage,'play');
}

async function lobby(){
  const [a]=await peers(1);
  for(const key of ['chess','go','crokinole','cribbage','liarsdice','mahjong','bridge','poker','campaign','harbor','wetland']){
    assert(a.state.games.includes(key),'missing game '+key);
  }
  const index=await (await fetch(base+'/games.json')).json();
  const expected=Object.keys(index.games).filter(id=>id!=='freekill').sort();
  assert.deepEqual([...a.state.games].sort(),expected);
  report.games=expected;
  passed('Registry agrees with every playable table adapter');
  await a.reject('not-json','Malformed JSON does not consume a seat');
  await a.reject(null,'Nonobject packet rejected');
  await a.reject({...create('go'),name:'  '},'Empty alias rejected');
  await a.reject({...create('go'),name:'陪练 · 2'},'Bot names cannot be claimed');
  await a.reject(create('unknown'),'Unregistered game rejected');
  await a.reject(create('chess',3),'Invalid player count rejected');
  await a.reject(create('go',2,{size:16}),'Unknown board dimensions rejected');
  await a.reject(create('go',2,{size:true}),'Board size cannot be a boolean');
  await a.reject(create('campaign',2,{free:'yes'}),'Campaign switch must be a boolean');
  await a.reject({...create('chess'),seed:3},'Client cannot choose seed');
  await a.reject({...create('chess'),listed:0},'Listing permission must be a boolean');
  await a.reject(create('chess',2,{board:'custom'}),'Client cannot supply board');
  await a.reject({type:'act',action:move('e2e4')},'Lobby cannot act');
  await a.close();
}

async function nim(){
  const [a,b]=await peers();
  await a.reject(create('nim',2,{misere:1}),'A number cannot replace a Boolean rule');
  await a.commit(create('nim',2,{misere:true}));
  await b.commit(join(a.state.code));await sync(b,a);await start(a,b);
  assert.equal(a.state.position.misere,true);
  await b.reject(action(b.state.revision,{op:'take',pile:3,count:1}),'Nim rejects an out-of-turn take');
  await a.reject(action(a.state.revision,{op:'take',pile:0,count:2}),'Nim rejects taking too many stones');
  for (const pile of [0,1,2,3]){
    const [active,other]=pile%2?[b,a]:[a,b];
    await active.play({op:'take',pile,count:2*pile+1});await sync(active,other);
    assert.deepEqual(a.state.position,b.state.position);
  }
  assert.equal(a.state.stage,'over');assert.equal(b.state.position.winner,1);
  passed('Nim misère awards the game to the player who leaves the last pile');
  await closeAll();
}

async function chess(){
  let [a,b]=await peers();
  await a.commit(create('chess'));
  const code=a.state.code;
  await b.reject(join(code,'甲'),'Duplicate name refused');
  await b.reject({type:'resume',token:a.credential},'Live seat cannot be resumed concurrently');
  await b.commit(join(code.toLowerCase()));
  await sync(b,a);
  await b.reject({type:'start',revision:b.state.revision},'Only host can start');
  await a.reject({type:'start',revision:1},'Start must use current roster revision');
  await a.reject({type:'start',revision:true},'Boolean revision refused');
  await b.reject(action(b.state.revision,move('e7e5')),'Waiting room has no board actions');
  const [observer]=await peers(1);
  assert(!observer.state.rooms.some(r=>r.code===code));
  passed('Private room does not appear in a fresh visitor view');
  await observer.reject(join(code,'丙'),'Full room cannot be joined');
  await start(a,b);
  assert.equal(a.state.position.legal.length,20);
  assert.deepEqual(b.state.position.legal,[]);
  assert.deepEqual(a.state.position.pieces,b.state.position.pieces);
  passed('Only the active side receives chess moves');
  await b.reject(action(b.state.revision,move('e2e4')),'Out of turn move refused');
  await a.reject({...action(a.state.revision,move('e2e4')),me:2},'Envelope cannot override bound identity');
  await a.reject(action(a.state.revision,move('0000')),'Illegal chess move refused');
  await a.reject({type:'rematch',revision:a.state.revision},'No rematch in progress');
  const stale=action(a.state.revision,move('f2f3'));
  await a.commit(stale);await sync(a,b);
  await a.reject(stale,'Replayed move rejected with no position change');
  const key=b.credential, position=b.state.position;
  await b.close();
  await a.wait(()=>a.state.players[1].online===false,'seat offline');
  await observer.reject(join(code,'丙'),'Offline seat cannot be taken');
  [b]=await peers(1);
  await b.commit({type:'resume',token:key});await sync(b,a);
  assert.deepEqual(b.state.position,position);
  assert.equal(b.state.me,2);
  passed('Offline seat restored with identical handoff and legal moves');
  for(const [actor,other,uci] of [[b,a,'e7e5'],[a,b,'g2g4'],[b,a,'d8h4']]){
    await actor.play(move(uci));await sync(actor,other);
  }
  assert.equal(a.state.stage,'over');
  assert.equal(a.state.position.winner,2);
  assert.deepEqual(a.state.position,b.state.position);
  passed('Two independent seats reach the same checkmate');
  await a.reject(action(a.state.revision,{op:'resign'}),'Post-result move rejected');
  await b.reject({type:'rematch',revision:b.state.revision},'Guest cannot start rematch');
  await a.commit({type:'rematch',revision:a.state.revision});await sync(a,b);
  assert.equal(a.state.match,2);assert.equal(a.state.position.ply,0);
  passed('Host rematch starts a fresh board with the same seats');
  await b.leave();
  await a.wait(()=>a.state.players[1].bot,'bot takes retired seat');
  await observer.reject({type:'resume',token:key},'Explicitly retired credential invalidated');
  await a.play(move('e2e4'));
  await a.wait(()=>a.state.position.ply===2,'bot reply after departure');
  assert.equal(a.state.position.turn,1);
  passed('A bot takes over on explicit leave and returns the turn');
  await a.leave();
  await observer.reject(join(code,'丙'),'Last human leaving releases the private room');
  await closeAll();
}

async function go(){
  const [a,b]=await peers();await together(a,b,'go');await start(a,b);
  for(const [actor,other,i] of [[a,b,1],[b,a,0],[a,b,9]]){
    await actor.play({op:'place',i});await sync(actor,other);
  }
  assert.deepEqual(a.state.position.captures,[1,0]);
  await b.reject(action(b.state.revision,{op:'place',i:0}),'Suicide refused after corner capture');
  await b.reject(action(b.state.revision,{op:'place',i:true}),'Invalid point type refused');
  for(const [actor,other] of [[b,a],[a,b]]){
    await actor.play({op:'pass'});await sync(actor,other);
  }
  assert(a.state.position.review);
  const first=a.state.revision;
  await b.play({op:'accept'});await sync(b,a);
  await a.reject(action(first,{op:'accept'}),'Point review cannot reuse a stale vote');
  await a.play({op:'mark',i:1});await sync(a,b);
  assert.deepEqual(b.state.position.accepted,[]);
  await b.play({op:'resume'});await sync(b,a);
  assert.equal(a.state.position.turn,2);
  assert(!a.state.position.review);
  assert.deepEqual(a.state.position.dead,[]);
  for(const [actor,other,op] of [[b,a,'pass'],[a,b,'pass'],[a,b,'accept'],[b,a,'accept']]){
    await actor.play({op});await sync(actor,other);
  }
  assert.equal(a.state.stage,'over');assert.equal(a.state.position.winner,1);
  assert.deepEqual(a.state.position,b.state.position);
  passed('Go capture, two-pass review, marker reset, resumption and bilateral score');
  await closeAll();
}

async function bridge(){
  const all=await peers(4);
  const [a,b,c,d]=all;
  await together(a,b,'bridge',4);
  for(const p of [c,d]){await p.commit(join(a.state.code,p===c?'丙':'丁'));await sync(p,a);}
  await start(a,b);await Promise.all([sync(a,c),sync(a,d)]);
  const v=()=>a.state.position;
  let moves=0,tricks=0;
  async function execute(act){
    const player=all[v().turn-1];
    for(const p of all){
      const view=p.state.position;
      assert.deepEqual(view.scores,v().scores);assert.equal(view.nextSeat,v().nextSeat);
      if(p!==player)assert.deepEqual(view.legal,{});
      for(const seat of view.players){
        const seen=p.state.me===seat.id||view.exposed&&view.dummy===seat.id;
        assert.equal(seat.cards.length,seen?seat.count:0);
      }
    }
    await player.play(act);
    await Promise.all(all.filter(x=>x!==player).map(x=>sync(player,x)));
    moves++;
  }
  await a.reject(action(a.state.revision,{op:'double'}),'Bridge requires an opposing contract before doubling');
  for(let j=1;j<=4;j++){
    const next=v().dealer;
    assert.equal(v().board,j);assert.equal(v().phase,'auction');assert.equal(v().turn,next);
    await execute({op:'bid',bid:['1N','2H','1S','3N'][j-1]});
    if(j===1){
      await b.reject(action(b.state.revision,{op:'bid',bid:'1H'}),'Bridge may not bid below the live call');
      await execute({op:'double'});await execute({op:'redouble'});
    }
    for(let n=0;n<3;n++)await execute({op:'pass'});
    assert.equal(v().declarer,next);assert.equal(v().phase,'play');assert(!v().exposed);
    for(let n=0;n<52;n++){
      const view=all[v().turn-1].state.position;
      assert(view.legal.cards.length);
      await execute({op:'play',card:view.legal.cards[0]});
      if(n===0){
        assert(v().exposed);assert.equal(v().nextSeat,v().dummy);assert.equal(v().turn,v().declarer);
        if(j===1){
          await c.reject(action(c.state.revision,{op:'play',card:c.state.position.players[2].cards[0]}),
            'Visible dummy remains exclusively under declarer control');
        }
      }
    }
    assert.equal(v().log.length,13);tricks+=13;
    assert.equal(v().tricks.NS+v().tricks.EW,13);
    if(j<4)await execute({op:'next'});
  }
  assert.equal(a.state.stage,'over');assert.equal(tricks,52);
  assert(v().winners.length>0);
  for(const p of all)assert.deepEqual(p.state.position.winners,v().winners);
  report.bridgeMoves=moves;
  passed('Four seats, four contracts and 52 tricks with legal bidding, dummy visibility, score agreement');
  await closeAll();
}

async function mahjong(){
  const members=await peers(4);
  const [a,b,c,d]=members;
  await together(a,b,'mahjong',4);
  for(const p of [c,d]){
    await p.commit(join(a.state.code,p===c?'丙':'丁'));
    await sync(p,a);
  }
  await start(a,b);
  await Promise.all([sync(a,c),sync(a,d)]);
  const v=()=>a.state.position;
  const first=members[v().turn-1];
  const other=members.find(s=>s!==first);
  await other.reject(action(other.state.revision,first.state.position.suggested),'Mahjong other seat cannot play for the dealer');
  await first.reject(action(first.state.revision,{op:'discard',tile:-1}),'Mahjong impossible discard rejected');
  let steps=0;
  while(a.state.stage==='play' && steps<700){
    const active=members[v().turn-1];
    for(const p of members){
      const pos=p.state.position;
      assert.deepEqual(pos.scores,v().scores);assert.equal(pos.turn,active.state.me);
      assert.equal(pos.hand.length,pos.seats[p.state.me-1].count);
      assert(!pos.seats.some(t=>'hand' in t||'tiles' in t));
      if(p!==active){
        assert.deepEqual(pos.legal,[]);assert.equal(pos.suggested,null);
        for (const seat of pos.seats) if(seat.id!==p.state.me)
          for(const g of seat.melds) if(g.kind==='an')assert.deepEqual(g,{kind:'an'});
      }
    }
    const choice=active.state.position.suggested;
    assert(choice);
    await active.play(choice);
    await Promise.all(members.filter(p=>p!==active).map(p=>sync(active,p)));
    steps++;
  }
  assert.equal(a.state.stage,'over');assert.equal(v().settlements.length,4);
  assert.equal(v().scores.reduce((s,n)=>s+n,0),0);
  for(const p of members)assert.deepEqual(p.state.position.winners,v().winners);
  report.mahjongMoves=steps;
  passed('Four independent Mahjong seats, concealed kong and hand safety, four hands and zero-sum settlement');
  await closeAll();
}

async function poker(){
  const [a,b]=await peers();await together(a,b,'poker');await start(a,b);
  const v=()=>a.state.position;
  assert.equal(v().turn,1);
  await b.reject(action(b.state.revision,{op:'check'}),'Holdem nonacting player cannot check');
  await a.reject(action(a.state.revision,{op:'raise',to:5}),'Holdem underraise rejected without spending points');
  await a.reject(action(a.state.revision,{op:'raise',to:true}),'Holdem boolean cannot be a stack amount');
  let count=0,showdowns=0,folds=0;
  while(a.state.stage==='play'&&count<80){
    const p=v(),[who,peer]=p.turn===1?[a,b]:[b,a];
    assert.equal(p.players.reduce((n,pl)=>n+pl.stack,0)+p.pot,400);
    assert.deepEqual(p.board,b.state.position.board);
    assert.deepEqual(peer.state.position.legal,{});
    for(const [n,viewer] of [[1,a],[2,b]]){
      for(const seat of viewer.state.position.players){
        assert.equal(seat.cards.length,seat.id===n||seat.shown?2:0);
        if(seat.id!==n&&!seat.shown)assert.equal(seat.rank,'');
      }
    }
    if(p.result){
      if(p.result.showdown)showdowns++;else folds++;
      assert.equal(Object.values(p.result.delta).reduce((n,x)=>n+x,0),0);
    }
    const opts=who.state.position.legal;
    const move=opts.next?{op:'next'}:p.hand===2?{op:'fold'}:opts.check?{op:'check'}:{op:'call'};
    await who.play(move);await sync(who,peer);count++;
  }
  assert.equal(a.state.stage,'over');assert.equal(v().hand,6);
  assert.equal(v().players.reduce((sum,p)=>sum+p.stack,0),400);
  assert.equal(showdowns,4);assert.equal(folds,1);
  assert(v().result.showdown && v().winners.length);
  assert.deepEqual(v(),b.state.position);
  await a.reject(action(a.state.revision,{op:'next'}),'No extra seventh hand after settlement');
  report.pokerMoves=count;
  passed('Six hands of Holdem, including fold privacy, separate showdown, chip conservation and shared ranking');
  await closeAll();
}

async function dice(){
  const [a,b]=await peers();await together(a,b,'liarsdice');await start(a,b);
  const before={1:a.state.position.cup,2:b.state.position.cup};
  for(const peer of [a,b]){
    const v=peer.state.position;
    assert.equal(v.cup.length,5);assert.equal(v.last,null);
    assert.deepEqual(Object.keys(v).sort(),['bid','counts','cup','history','last','over','round','turn','winner']);
  }
  await a.play({op:'bid',count:10,face:6});await sync(a,b);
  await b.reject(action(b.state.revision,{op:'bid',count:10,face:5}),'Bid may not decrease face at equal quantity');
  await b.play({op:'call'});await sync(b,a);
  for(const peer of [a,b]){
    const v=peer.state.position;
    assert.equal(v.round,2);assert.deepEqual(v.last.dice,before);
    assert.equal(v.cup.length,v.counts[peer.state.me]);
    assert.equal(v.last.actual,[...before[1],...before[2]].filter(x=>x===6).length);
  }
  passed('Dice cups remain separate until the challenge reveals the prior round');
  // Bid all dice for a face absent from the bidder's own cup, then challenge.
  // Only the bidder's view determines the bid. The public reveal must explain each loss.
  for(let n=0;a.state.stage==='play'&&n<9;n++){
    const [caller,challenger]=a.state.position.turn===1?[a,b]:[b,a];
    const v=caller.state.position;
    const face=[1,2,3,4,5,6].find(f=>!v.cup.includes(f));
    const count=Object.values(v.counts).reduce((x,y)=>x+y,0);
    await caller.play({op:'bid',face,count});await sync(caller,challenger);
    await challenger.play({op:'call'});await sync(challenger,caller);
    assert.equal(caller.state.position.last.loser,caller.state.me);
    assert.equal(caller.state.position.counts[caller.state.me],v.counts[caller.state.me]-1);
  }
  assert.equal(a.state.stage,'over');
  assert.equal(a.state.position.winner,b.state.position.winner);
  assert.equal(Object.values(a.state.position.counts).filter(Boolean).length,1);
  passed('Repeated challenges eliminate a seat and settle the dice game');
  await closeAll();
}

async function hands(){
  const [a,b]=await peers();await together(a,b,'cribbage');await start(a,b);
  const [first,other]=a.state.position.turn===1?[a,b]:[b,a];
  const cards=first.state.position.hand.slice(), theirs=other.state.position.hand.slice();
  assert.equal(new Set([...cards,...theirs]).size,12);
  await first.reject(action(first.state.revision,{op:'discard',cards:theirs.slice(0,2)}),'Opponent cards cannot be discarded');
  await first.play({op:'discard',cards:cards.slice(0,2)});await sync(first,other);
  assert.deepEqual(first.state.position.discarded,cards.slice(0,2));
  assert.deepEqual(other.state.position.discarded,[]);
  assert.deepEqual(other.state.position.hand,theirs);
  assert.equal(other.state.position.cribCount,2);
  const key=other.credential, old=other.state.position;
  await other.close();await first.wait(()=>first.state.players.some(p=>!p.online),'hidden-hand disconnect');
  const [resumed]=await peers(1);await resumed.commit({type:'resume',token:key});await sync(resumed,first);
  assert.deepEqual(resumed.state.position,old);
  assert.deepEqual(resumed.state.position.discarded,[]);
  passed('Hidden hand and crib ownership survive a real reconnect');
  let plies=1;
  while(first.state.stage==='play'&&plies<510){
    const [actor,opponent]=first.state.me===first.state.position.turn?[first,resumed]:[resumed,first];
    const v=actor.state.position;
    let command;
    switch(v.phase){
      case 'discard':command={op:'discard',cards:v.hand.slice(0,2)};break;
      case 'cut':command={op:'cut',at:20};break;
      case 'peg':command={op:'play',card:v.legal[0]};break;
      case 'show':command={op:'next'};break;
      default:throw Error('Unexpected cribbage phase');
    }
    await actor.play(command);await sync(actor,opponent);
    const av=actor.state.position,ov=opponent.state.position;
    assert.deepEqual(av.scores,ov.scores);
    assert.deepEqual(av.counts,ov.counts);
    assert(av.hand.every(card=>!ov.hand.includes(card)));
    assert.equal(av.hand.length,av.counts[actor.state.me-1]);
    assert.equal(ov.hand.length,ov.counts[opponent.state.me-1]);
    plies++;await pace(20);
  }
  const settled=first.state.position;
  assert.equal(first.state.stage,'over');
  assert(settled.scores[settled.winner-1]>=121);
  assert.equal(settled.winner,resumed.state.position.winner);
  report.cribbageMoves=plies;
  passed('Cribbage reaches 121 after reconnect, using only each seat’s visible hand');
  await closeAll();
}

async function campaign(){
  const [a,b,c]=await peers(3);
  await together(a,b,'campaign',3);await start(a,b);
  await c.commit(join(a.state.code,'丙'));await sync(c,a);await sync(c,b);
  assert.equal(a.state.position.crew.length,3);
  assert(a.state.position.pieces.some(p=>p.hidden));
  assert(b.state.position.board.some(row=>row.includes('?')));
  passed('Ongoing campaign supports new seats; fog and hidden pieces stay hidden');
  for(const op of ['gm','rules','save','load','paint','finish']){
    await b.reject(action(b.state.revision,{op}),'Player cannot issue GM action '+op);
  }
  await b.reject(action(b.state.revision,{op:'move',id:3,x:1,y:1}),'Player cannot move another seat');
  await b.play({op:'roll',dice:'2d6+1',private:true,label:'验收私骰'});await sync(b,a);await sync(b,c);
  const sees=p=>p.state.position.history.some(item=>item.text==='验收私骰');
  assert(sees(a)&&sees(b)&&!sees(c));
  await a.play({op:'gm',notes:'主持私记'});await sync(a,b);await sync(a,c);
  for(const p of [b,c])assert(!JSON.stringify(p.state.position).includes('主持私记'));
  passed('Private roll reaches only GM and player; GM notes never enter other views');
  await c.play({op:'sheet',sheet:{private:'船舱私记'}});await sync(c,a);await sync(c,b);
  assert.equal(a.state.position.crew[2].private,'船舱私记');
  assert.equal(c.state.position.crew[2].private,'船舱私记');
  assert(!JSON.stringify(b.state.position).includes('船舱私记'));
  await b.reject(action(b.state.revision,{op:'move',x:11,y:0}),'Player cannot move into a hidden cell');
  await a.play({op:'paint',x:11,y:0,paint:'reveal'});await sync(a,b);await sync(a,c);
  await b.play({op:'move',x:11,y:0});await sync(b,a);await sync(b,c);
  assert.equal(c.state.position.crew[1].x,11);
  assert.equal(c.state.position.crew[1].y,0);
  passed('Private sheet notes stay scoped; GM can uncover a destination');
  await b.reject(action(b.state.revision,{op:'check',challenge:true}),'Remote challenge requires a nearby character');
  // A scripted deterministic difficulty setting exercises the full real dice and scene path.
  await a.play({op:'rules',rules:{difficulty:-10}});await sync(a,b);await sync(a,c);
  for(let i=0;i<3;i++){
    const [actor,other]=i===1?[c,b]:[b,c];
    const {x,y}=actor.state.position.scene;
    assert(!('hint' in actor.state.position.scene));
    await actor.play({op:'move',x,y});await sync(actor,a);await sync(actor,other);
    await actor.play({op:'check',challenge:true});await sync(actor,a);await sync(actor,other);
    assert.equal(a.state.position.stage,i+1);
  }
  assert.equal(a.state.stage,'over');
  assert(a.state.position.ending.success);
  assert.deepEqual(b.state.position.ending,c.state.position.ending);
  passed('Three-seat scripted campaign, with configured difficulty, completes all three checks');
  await a.leave();
  await Promise.all([b,c].map(p=>p.wait(()=>p.state.stage==='hall','campaign closes')));
  passed('Closing campaign returns all players to lobby without GM transfer');
  await closeAll();
}

async function concurrentChecks(){
  const [a,b,c]=await peers(3);
  await together(a,b,'go');
  await a.leave();
  await b.wait(()=>b.state.host===b.state.me,'host transferred');
  await c.commit(join(b.state.code,'丙'));await sync(c,b);
  await start(b,c);
  assert.equal(b.state.me,1);assert.equal(c.state.me,2);
  assert.equal(b.state.players[0].name,'乙');
  assert.equal(c.state.players[1].name,'丙');
  passed('Vacated waiting seat reused without stealing host authority or names');
  await b.play({op:'pass'});await sync(b,c);
  await c.play({op:'pass'});await sync(c,b);
  const rev=b.state.revision, errors=b.errors+c.errors;
  const request=action(rev,{op:'accept'});
  b.send(request);
  c.send(request);
  await b.wait(()=>b.errors+c.errors>errors&&b.state.revision===rev+1&&c.state.revision===rev+1,'concurrent score votes');
  assert.equal(b.errors+c.errors,errors+1);
  report.expectedErrors++;
  assert.equal(b.state.position.accepted.length,1);
  assert.deepEqual(b.state.position,c.state.position);
  assert.equal(b.state.stage,'play');
  const [second,first]=b.state.position.accepted[0]===1?[c,b]:[b,c];
  await second.play({op:'accept'});await sync(second,first);
  assert.equal(second.state.stage,'over');
  passed('Simultaneous same-revision votes commit exactly once; fresh retry succeeds');
  await closeAll();
}

async function crokinole(){
  const [a,b]=await peers();await together(a,b,'crokinole');await start(a,b);
  const shot={op:'shoot',offset:0,x:0,y:0,power:50};
  await a.reject(action(a.state.revision,{...shot,power:101}),'Out-of-range disc launch refused');
  await a.reject(action(a.state.revision,{...shot,y:12}),'Zero-length aiming vector refused');
  await b.reject(action(b.state.revision,shot),'Disc shot by wrong seat refused');
  // Throttle the replay so it also works on a fast machine with per-seat rate limits.
  for(let i=0;i<64;i++){
    const [actor,other]=a.state.position.turn===1?[a,b]:[b,a];
    await actor.play(shot);await sync(actor,other);
    const v=a.state.position;
    assert(v.last.valid&&v.last.frames.length>=2);
    assert.equal(v.last.id,i+1);
    assert.equal(v.last.roundEnd,(i+1)%16===0);
    assert.deepEqual(v,b.state.position);
    await pace(23);
  }
  const v=a.state.position;
  assert.equal(a.state.stage,'over');
  assert.equal(v.winner,0);
  assert.equal(v.history.length,4);
  assert(v.history.every(r=>r.score[0]===160&&r.score[1]===160));
  assert.deepEqual(v.points,[4,4]);
  passed('64 synchronized shots settle four rounds, with identical trajectories and scoring');
  await closeAll();
}

async function strategy(game){
  const [a,b]=await peers();await together(a,b,game);await start(a,b);
  const harbor=game==='harbor';
  const bad=harbor?{op:'buy',ship:0,to:99,qty:1}:{op:'plant',cell:-1,tile:0};
  const startSide=a.state.position.turn===1?a:b;
  await startSide.reject(action(startSide.state.revision,bad),game+' rejects unavailable placement or destination');
  const steps=harbor?24:16;
  for(let i=0;i<steps;i++){
    const [actor,other]=a.state.position.turn===1?[a,b]:[b,a];
    const p=actor.state.position,v=other.state.position;
    let choice;
    if(harbor){
      assert.equal(v.choices.length,0);
      assert.equal(v.suggest,null);
      choice=p.choices[p.suggest].act;
    }else{
      assert.equal(v.legal.length,0);
      choice={op:'plant',cell:p.legal[0],tile:p.market[0].id,lock:false};
    }
    if(!i)await other.reject(action(other.state.revision,choice),game+' out-of-turn action refused');
    await actor.play(choice);await sync(actor,other);
    assert.equal(a.state.position.turn,b.state.position.turn);
  }
  assert.equal(a.state.stage,'over');
  assert.equal(a.state.position.winner,b.state.position.winner);
  if(harbor){
    assert.equal(a.state.position.round,12);
    assert.deepEqual(a.state.position.traders,b.state.position.traders);
  }else{
    assert.equal(a.state.position.ledger.length,8);
    assert.deepEqual(a.state.position.scores,b.state.position.scores);
  }
  passed(game+' active choices and final results agree across '+steps+' moves');
  await closeAll();
}

async function legacy(){
  const [old]=await peers(1,'/ws'), [current]=await peers(1);
  assert(old.state.modes.length>=4&&old.state.packs.includes('tenyear'));
  await old.commit({type:'create',size:2,mode:'role',pack:'tenyear',name:'旧协议甲'});
  assert.equal(old.state.stage,'room');
  assert.match(old.state.code,/^\d{6}$/);
  await current.reject({type:'resume',token:old.credential},'FreeKill seat cannot resume on tables endpoint');
  await current.commit(create('chess'));
  await old.leave();
  await old.reject({type:'resume',token:current.credential},'Table seat cannot resume on FreeKill endpoint');
  await current.leave();
  passed('FreeKill lobby modes and private six-digit room protocol remain available');
  await closeAll();
}

try{
  assert.equal(process.argv.length,3,'Usage: node tests/tables_protocol.mjs <port>');
  await httpChecks();await lobby();await nim();await chess();await go();await dice();await poker();await mahjong();await bridge();await hands();await campaign();
  await concurrentChecks();await crokinole();await strategy('harbor');await strategy('wetland');await legacy();
  report.pass=true;
}finally{
  await closeAll();
  await mkdir(proof,{recursive:true});
  await writeFile(new URL('tables-protocol-test.json',proof),JSON.stringify(report,null,2)+'\n');
  console.log('Verified',report.checks.length,'checks,',report.expectedErrors,'expected rejections');
}
