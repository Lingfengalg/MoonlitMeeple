// SPDX-License-Identifier: GPL-3.0-or-later
// Only opaque, same-origin image identifiers are accepted. No filesystem path
// comes from a room, the wire protocol, a pack manifest or localStorage.
const root='/_local/art/';
let images=new Map(), issues={}, broken=new Set(), available=false;
export async function readMount(rescan=false,lobby=false) {
  if(typeof window==='undefined') return;
  const response=await fetch(root+(lobby?'lobby':'manifest'),{
    mode:'same-origin',redirect:'error',cache:rescan?'no-store':'no-cache',
    headers:{'X-Moonlit-Art':'1',...(rescan?{'X-Moonlit-Rescan':'1'}:{})}
  });
  if(response.status===409)throw Error('当前直接读取原生客户端，换包后请重启本机预览。');
  if(response.status===429)throw Error('正在核对本机目录，请稍后再试。');
  if(response.status===422)throw Error('目录无效或内容超出限制，保留原来的图像。');
  if(!response.ok)throw Error('未连接本机图像服务，可直接选择文件夹或 ZIP。');
  const info=await response.json();
  const entries=Object.entries(info.images||{});
  if(info.v!==1 || entries.length>6000 || !Array.isArray(info.verified))throw Error('图像清单格式不符。');
  const verified=new Set(info.verified);
  const next=new Map();
  for(const [key,digest] of entries) {
    if(!/^[a-z]+:[a-z0-9_@#&!+./-]{1,380}$/.test(key) || key.startsWith('audio:') ||
       typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)) continue;
    next.set(key,{key,url:root+digest,pack:'@directory',path:'本机目录 · '+key,
      verified:verified.has(key),mounted:true});
  }
  available=true;
  issues=info.issues||{};
  images=next;
  broken=new Set();
  return lobby&&info.partial===true;
}
export function mergeMount(active) {
  for (const [key,item] of images) if(!active.has(key)&&!broken.has(item.url))active.set(key,item);
}
export function markBroken(url) {
  if(!url.startsWith(root)||broken.has(url))return false;
  broken.add(url);
  // One image can be used on several cards. Retire the content ID as a unit.
  return true;
}
// Display-only links checked against the roster and FreeKill General.trueName.
// A matching spelling alone never authorizes a new link. Do not insert aliases
// into the mounted map: reports and the upstream index must count exact IDs.
const editions=new Map([
  ['tymou__kongrong',     ['ty__kongrong','孔融']],
  ['tymou__liubiao',      ['ty_ex__liubiao','界刘表']],
  ['tymou__menghuo',      ['ty_sp__menghuo','孟获']],
  ['tymou__weiguan',      ['weiguan','卫瓘']],
  ['tymou__wutugu',       ['ty__wutugu','兀突骨']],
  ['tystar__dianwei',     ['tymou__dianwei','谋典韦']],
  ['tystar__liru',        ['ty_ex__liru','界李儒']],
  ['tystar__wangyun',     ['ty__wangyun','王允']],
  ['ty_wei__zhurong',     ['ty_sp__zhurong','祝融']],
  ['ty_ex__zhangliang',   ['zhangliang','张梁']],
  ['m_shi__chenjiao',     ['chenjiao','陈矫']],
  ['m_shi__gaoxiang',     ['gaoxiang','高翔']],
  ['m_shi__wenchou',      ['tystar__wenchou','星文丑']],
  ['m_shi__yanliang',     ['tystar__yanliang','星颜良']],
  ['m_shi__zhangren',     ['ty__zhangren','张任']],
  ['m_battlefield__lukang', ['wm__lukang','武陆抗']],
  ['m_battlefield__wangjun',['ty__wangjun','王濬']],
  ['m_battlefield__yanghu', ['ty__yanghu','羊祜']]
]);

// Resolve in memory before creating an image. A missing target never causes a
// network probe and a new exact image wins as soon as the user updates a pack.
export function portraitSource(key,has,small=false) {
  if(!key?.startsWith('general:'))return null;
  const id=key.slice(8), icon='avatar:'+id;
  if(small&&has(icon))return {key:icon,art:'avatar'};
  if(has(key))return {key,art:'picture'};
  if(!small&&has(icon))return {key:icon,art:'avatar'};
  const other=editions.get(id);
  if(!other)return null;
  const source='general:'+other[0];
  return has(source)?{key:source,art:'alternate',name:other[1]}:null;
}

export function portraitCoverage(heroes,has) {
  const counts={picture:0,avatar:0,alternate:0,fallback:0};
  for(const hero of heroes){
    const match=portraitSource('general:'+hero.key,has);
    counts[match?.art||'fallback']++;
  }
  return counts;
}

export function mountStats() {
  let count=0,verified=0;
  for(const item of images.values())if(!broken.has(item.url)){count++;if(item.verified)verified++;}
  return {available,count,verified,issues,broken:broken.size};
}
