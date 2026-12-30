// SPDX-License-Identifier: GPL-3.0-or-later
// Pair only after a deliberate click. The local code is typed on loopback, never here.
export function connectLocal(mode,port,receive,fail){
  if(!['strategy','dm','map'].includes(mode)||!/^879[0-9]$/.test(String(port)))throw Error('请输入 8790 至 8799 的本机端口');
  const target='http://127.0.0.1:'+port;
  const popup=window.open(target+'/', '_blank','popup,width=480,height=600');
  if(!popup)throw Error('请允许本页打开本机配对窗口');
  let connected=false,closed=false;
  const channel=new MessageChannel();
  const close=()=>{
    if(closed)return;
    closed=true;
    clearTimeout(limit);clearInterval(watch);
    window.removeEventListener('message',hello);
    window.removeEventListener('pagehide',close);
    channel.port1.close();
    try{if(!popup.closed)popup.close();}catch{}
  };
  const stop=msg=>{if(!closed){close();fail(msg);}};
  function hello(e){
    if(e.origin!==target||e.source!==popup||e.data?.type!=='moonlit-hello')return;
    if(e.data.mode!==mode)return stop('本机工具模式不符，请检查启动命令');
    window.removeEventListener('message',hello);
    popup.postMessage({type:'moonlit-pair',mode},target,[channel.port2]);
  }
  const watch=setInterval(()=>{if(popup.closed)stop('本机窗口已断开');},750);
  const limit=setTimeout(()=>stop('配对已超时，请检查本机工具和来源地址'),90000);
  window.addEventListener('message',hello);
  window.addEventListener('pagehide',close,{once:true});
  channel.port1.onmessage=({data})=>{
    if(!data||closed)return;
    if(data.type==='failed')return stop(mode==='map'?'未能读取本机地图，请检查工具和权限':mode==='strategy'?'本机策略出错或超时，比赛暂停':'没有生成草稿，请检查本机工具');
    if(!connected&&data.type==='paired'){
      connected=true;clearTimeout(limit);
    }else if(!connected||data.type==='paired')return;
    receive(data);
  };
  channel.port1.onmessageerror=()=>stop('无法读取本机回复');
  return {close,send:data=>{if(connected&&!closed)channel.port1.postMessage(data);}};
}

export function helperCommand(mode,port,game){
  const script=game==='taikyoku'?'tools/taikyoku_strategy.py':'tools/example_strategy.py';
  return 'python tools/local_agent.py --site '+location.origin+' --port '+port+
    (mode==='map'?' --dr-map MAP_ID --dr-port 3000':mode==='dm'?' --dm':' --strategy '+script);
}
