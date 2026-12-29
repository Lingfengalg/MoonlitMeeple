// SPDX-License-Identifier: GPL-3.0-or-later
// The chosen font loads on demand from the private origin. Content hashes isolate versions.
const prefix='/_local/fonts/', preference='jiangyue.local-font.v1';
const labels=new Map([['fzlbgbk','方正隶变'],['fzle','方正隶二简体'],['simli','隶书']]);
const limit=14*1048576;
let manifest, active=null, wanted='', pending=false, error='', controller, revision=0, original;
const observers=new Set();
function announce(){ for(const refresh of observers)refresh(); }
function saved(){
  try {const id=localStorage.getItem(preference);return labels.has(id)?id:'';}
  catch{return '';}
}
function remember(key){
  try {if(key)localStorage.setItem(preference,key);else localStorage.removeItem(preference);}
  catch{} // Private windows can still use a face for this page.
}
function get(resource,signal){
  return fetch(prefix+resource,{mode:'same-origin',redirect:'error',credentials:'same-origin',cache:resource==='manifest'?'no-store':'default',
    headers:{'X-Moonlit-Fonts':'1','X-Moonlit-Cache':'1'},signal});
}
async function list(){
  const r=await get('manifest');
  if(!r.ok)throw Error();
  const data=await r.json(), entries=new Map();
  if(data?.v!==1||!data.fonts||typeof data.fonts!=='object')throw Error();
  for(const key of labels.keys()){
    const row=data.fonts[key];
    if(typeof row?.id==='string'&&/^[0-9a-f]{64}$/.test(row.id)&&Number.isInteger(row.bytes)
      &&row.bytes>=256&&row.bytes<=limit)entries.set(key,row);
  }
  return entries;
}
function available(){
  if(!manifest)manifest=list().catch(e=>{manifest=undefined;throw e;});
  return manifest;
}
function revert(){
  if(!active)return;
  const root=document.documentElement;
  if(original.value)root.style.setProperty('--ink-font',original.value,original.priority);
  else root.style.removeProperty('--ink-font');
  delete root.dataset.localFont;
  document.fonts.delete(active.face);
  active=null;
}
async function choose(key,save){
  const turn=++revision;
  controller?.abort();
  controller=undefined;
  pending=false;error='';wanted=key;
  if(!key){
    revert();
    if(save)remember('');
    announce();return;
  }
  const signal=(controller=new AbortController()).signal;
  pending=true;announce();
  try{
    const entry=(await available()).get(key);
    if(turn!==revision)return;
    if(!entry||typeof FontFace!=='function'||!document.fonts)throw Error();
    if(active?.key!==key||active.digest!==entry.id){
      const r=await get(entry.id,signal);
      if(!r.ok||r.headers.get('Content-Type')!=='font/ttf'||Number(r.headers.get('Content-Length'))!==entry.bytes)
        throw Error();
      const bytes=await r.arrayBuffer();
      if(bytes.byteLength!==entry.bytes||turn!==revision)throw Error();
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      if(Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')!==entry.id)throw Error();
      if(turn!==revision)return;
      const name='JiangyueLocal_'+key;
      const face=await new FontFace(name,bytes).load();
      if(turn!==revision)return;
      const root=document.documentElement, style=root.style;
      if(!original)original={value:style.getPropertyValue('--ink-font'),
        priority:style.getPropertyPriority('--ink-font'),
        fallback:getComputedStyle(root).getPropertyValue('--ink-font').trim()||'serif'};
      document.fonts.add(face);
      if(active)document.fonts.delete(active.face);
      style.setProperty('--ink-font','"'+name+'", '+original.fallback);
      root.dataset.localFont=key;
      active={key,face,digest:entry.id};
    }
    if(save)remember(key);
  }catch{
    if(turn!==revision)return;
    wanted=active?.key||'';
    if(!save)remember('');
    error='字体未能载入，保留原字形。请重新检查本机目录。';
  }finally{
    if(turn===revision){pending=false;controller=undefined;announce();}
  }
}

export async function restoreFont(){
  const key=saved();
  if(!revision&&key)await choose(key,false);
}

export async function mountFonts(root){
  if(!root)return;
  const block=document.createElement('div'), line=document.createElement('div');
  block.className='pack-disk';line.className='pack-line';
  const label=document.createElement('b'), select=document.createElement('select'), note=document.createElement('p');
  label.textContent='题字';select.className='pack-control';
  select.setAttribute('aria-label','标题和武将名字体');select.dataset.testid='pack-font-select';
  note.setAttribute('role','status');note.dataset.testid='pack-font-status';
  line.append(label,select);block.append(line,note);
  root.replaceChildren(block);
  let entries=new Map(), failed=false, serial=0;
  function redraw(){
    select.replaceChildren(new Option('江月默认',''));
    for(const [key,row] of entries){
      const option=new Option(labels.get(key),key);
      option.title=(row.bytes/1048576).toFixed(1)+' MiB';select.add(option);
    }
    select.value=wanted;
    select.disabled=!entries.size&&!active&&!pending;
    const size=entries.get(wanted)?.bytes;
    note.textContent=failed?'本机字体服务暂不可用。':error||(pending?'正在载入所选字形…':
      size?'标题与将名 · '+labels.get(wanted)+' · '+(size/1048576).toFixed(1)+' MiB':
      entries.size?'可选 '+entries.size+' 款本机字体，选择后加载。':'未在本机包中找到支持的字体。');
  }
  async function refresh(){
    const id=++serial;
    try{
      const rows=await available();
      if(id!==serial)return;
      entries=rows;failed=false;
      if(active&&!pending&&entries.get(active.key)?.id!==active.digest)await choose('',true);
    }catch{if(id!==serial)return;failed=true;}
    redraw();
  }
  select.onchange=()=>choose(select.value,true);
  root.closest('dialog')?.addEventListener('close',()=>{
    observers.delete(redraw);window.removeEventListener('jiangyue-pack-refreshed',refresh);
  },{once:true});
  observers.add(redraw);
  window.addEventListener('jiangyue-pack-refreshed',refresh);
  await refresh();
}
if(typeof window!=='undefined'){
  window.addEventListener('jiangyue-pack-refreshed',()=>{manifest=undefined;});
}
