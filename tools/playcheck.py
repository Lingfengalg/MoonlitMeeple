"""Smoke-test the same seat views and input checks as the WebSocket client."""
from server.engine import Engine
from collections import Counter
import sys

def one(mode='role',pack='standard',seed=1234,size=2,humans=2,verbose=False):
    game=Engine([dict(id=i,name=f"客{i}",ai=i>humans) for i in range(1,size+1)],
                seed=seed,pack=pack,mode=mode)
    count=Counter()
    for step in range(1200):
        game.advance()
        if game.h.over:break
        pid=next(iter(game.h.pending.keys()))
        view=game.snapshot(pid)
        req=view['request']
        cmd=req["command"]
        count[cmd]+=1
        if req.get("fallback"):count["fallback:"+cmd]+=1
        if verbose and step<8:print(cmd,req['prompt'],req['ok'],req['cancel'],[(c['key'],c['name']) for c in req['choices'][:6]],[(c['name'],c['enabled']) for c in view['hand']],view['log'][-2:])
        kind='auto'
        value=None
        if cmd=='AskForGeneral':
            if not req['ok']:
                kind='choice'
                value=next(c['key'] for c in req['choices'] if not c['selected'])
            else:
                kind='ok'
        if not game.act(pid,req['id'],kind,value):
            raise RuntimeError((pid, req['id'],kind,value,game.records[-3:]))
    end=game.snapshot(1)
    print(mode,pack,'steps',step,'result',end['winners'],end['round'],'rounds',dict(game.h.metrics),dict(count))
    issues=[(a,b) for a,b in game.records if a not in ('info','debug')]
    if issues:print('issues',len(issues),issues[:3])
    assert end['stage']=='over'
    return game

if __name__=='__main__':
    if len(sys.argv)>1:one(sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5]),True)
    else:
        for mode,size in [('role',2),('role',5),('duo',4),('landlord',3),('brawl',3)]:
            one(mode=mode,size=size)
