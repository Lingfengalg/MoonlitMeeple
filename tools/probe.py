"""Developer diagnostic. No HTTP server or credentials."""
import sys
from server.engine import Engine
count=int(sys.argv[1]) if len(sys.argv)>1 else 2
pack=sys.argv[2] if len(sys.argv)>2 else "standard"
mode=sys.argv[3] if len(sys.argv)>3 else "role"
size=int(sys.argv[4]) if len(sys.argv)>4 else 2
humans=int(sys.argv[5]) if len(sys.argv)>5 else 2
g=Engine([dict(id=i,name="来客"+str(i),ai=i>humans) for i in range(1,size+1)],seed=1234,pack=pack,mode=mode)
try:
    for i in range(count):
        g.advance()
        d=g.describe()
        if i<8 or g.h.over:print(i,str(d)[:1100])
        if g.h.over:break
        pid=next(iter(g.h.pending.keys()))
        g.h.auto(pid)
    print("steps",i+1,"memory(MiB)", round(g.lua.get_memory_used()/1048576,2),"end",g.h.over,"winner",list(g.h.winners.values()))
finally:
    for level,s in g.records:
        if level in ("warn","error"):print(level,s[:1100])
