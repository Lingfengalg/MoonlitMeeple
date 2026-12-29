// SPDX-License-Identifier: GPL-3.0-or-later
// The server checks each WebSocket independently. Cross-tab notices only
// shorten the time that an old table can remain visible on a shared device.
export function bindAccount(disconnect) {
  if (location.protocol !== 'https:') return () => {};
  let channel, checking=false, leaving=false;
  const destination = location.pathname==='/freekill' ? '/freekill' : '/';
  function expire(){
    if(leaving) return;
    leaving=true;
    try {
      sessionStorage.removeItem('jiangyue.local.seat.v1');
      sessionStorage.removeItem('jy.tables.v1');
    } catch {}
    disconnect();
    document.body.hidden=true;
    location.replace('/account?next='+destination);
  }
  async function check(){
    if(checking || leaving) return;
    checking=true;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),6000);
    try {
      const response=await fetch('/_account/status',{cache:'no-store',credentials:'same-origin',
        redirect:'error', mode:'same-origin',signal:controller.signal});
      if(!response.ok) return;
      const data=await response.json();
      if(data.ok!==true) return;
      if(data.name===null){expire();return;}
      const link=document.getElementById('account-link');
      if(link && typeof data.name==='string' && data.name) {
        link.hidden=false;
        link.title=data.name+' · 管理账号及退出';
        link.setAttribute('aria-label',link.title);
        link.querySelector('span').textContent=data.name;
      }
    } catch {
      // Offline or an installation without the account service.
    } finally {clearTimeout(timer);checking=false;}
  }
  try {
    channel=new BroadcastChannel('jiangyue.session.v1');
    channel.onmessage=event=>{ if(event.data==='logout') expire(); };
  } catch {}
  window.addEventListener('pageshow',event=>{ if(event.persisted) check(); });
  check();
  return event=>{ if(event?.code===4001)expire();else check(); };
}
