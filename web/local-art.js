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
export function mountStats() {
  let count=0,verified=0;
  for(const item of images.values())if(!broken.has(item.url)){count++;if(item.verified)verified++;}
  return {available,count,verified,issues,broken:broken.size};
}
