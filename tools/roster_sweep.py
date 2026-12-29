# SPDX-License-Identifier: GPL-3.0-or-later
"""Check each eligible general in a real, paired game using FreeKill's own AI.
Usage: python -B -m tools.roster_sweep [--limit 5] [--start 0] [--steps 300]
Runs one isolated room at a time. No networking or simulated match outcomes.
"""
from collections import Counter
from pathlib import Path
from server.engine import BASE, Engine
import argparse
import gc
import hashlib
import json
import random
import time


def pairs():
    source=(BASE/"web"/"roster.js").read_text("utf8")
    catalog=json.loads(source.split("export default ",1)[1].strip().removesuffix(";"))
    keys=[g["key"] for g in catalog["generals"]]
    assert len(set(keys))==len(keys)
    random.Random(5491).shuffle(keys)
    if len(keys)%2:keys.append("caocao" if keys[-1]!="caocao" else "liubei")
    return list(zip(keys[::2],keys[1::2]))


def check(index,pair,max_steps,manual=None,*,pack='tenyear'):
    game=None
    data=dict(index=index,pair=pair,seed=8600+index,started=False,finished=False)
    prompts=Counter()
    fallback=Counter()
    errors=[]
    try:
        game=Engine([dict(id=i,name=f"席{i}",ai=False) for i in (1,2)],
                    seed=data["seed"],pack=pack,mode="role",free=True,timeout=180)
        chosen={}
        for key in pair:
            game.advance()
            pid=next(iter(game.h.pending.keys()))
            req=game.snapshot(pid)["request"]
            assert req["command"]=="AskForGeneral" and req.get("free"), req["command"]
            assert game.act(pid,req["id"],"pick",key),key
            req=game.snapshot(pid)["request"]
            assert req["ok"] and game.act(pid,req["id"],"ok")
            chosen[pid]=key
        actors={p[0]:p[1] for p in game.describe()["players"]}
        data["assigned"]=actors==chosen
        if actors!=chosen:data["actual"]=actors
        for n in range(max_steps+1):
            game.advance()
            if game.h.over or n==max_steps:break
            pid=next(iter(game.h.pending.keys()))
            state=game.snapshot(pid)
            req=state["request"]
            data["started"] |= state["round"]>0
            prompts[req["command"]]+=1
            if req.get("fallback"):fallback[req["command"]]+=1
            if manual and manual(game,state,data):continue
            assert game.act(pid,req["id"],"auto")
        final=game.snapshot(1)
        data.update(finished=final["stage"]=="over",round=final["round"],winners=final["winners"],
                    steps=n,metrics=dict(game.h.metrics),prompts=dict(prompts))
        if fallback:data["fallback"]=dict(fallback)
        if data["finished"] and not final["winners"]:errors.append("No winners recorded")
    except Exception as exc:
        errors.append(f"{type(exc).__name__}: {str(exc)[:480]}")
    if game:
        for level,msg in game.records:
            if level not in ("info","debug"):
                entry=level+" "+msg[:400]
                if entry not in errors:errors.append(entry)
    if errors:data["issues"]=errors[:6]
    return data


def totals(records):
    return {k:sum(bool(d.get(k)) for d in records)
            for k in ("assigned","started","finished","fallback","issues")}


def run():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start",type=int,default=0)
    parser.add_argument("--limit",type=int,default=0)
    parser.add_argument("--steps",type=int,default=300)
    parser.add_argument("--indices",help="Only the given zero-based match numbers, comma separated")
    parser.add_argument("--report",default="roster-sweep.json")
    args=parser.parse_args()
    assert args.start>=0 and args.limit>=0 and args.steps>0
    assert Path(args.report).name==args.report and args.report.endswith(".json")
    output=BASE/"evidence"/args.report
    output.parent.mkdir(exist_ok=True)
    from server.engine import ADAPTERS
    records=[]
    provenance=dict(version=(BASE/"VERSION").read_text("utf8").strip(),
      sources={p.stem:json.loads(p.read_text("utf8"))["revision"] for p in sorted((BASE/"vendor").glob("*.json"))},
      adapters={name:hashlib.sha256(body.encode("utf-8")).hexdigest() for name,body in ADAPTERS.items()},
      python={f:hashlib.sha256((BASE/"server"/f).read_bytes()).hexdigest() for f in ["engine.py","patches.py"]})
    plan=list(enumerate(pairs()))
    if args.indices:
        indices=set(map(int,args.indices.split(",")))
        plan=[row for row in plan if row[0] in indices]
    plan=plan[args.start:][:args.limit or None]
    assert plan
    start=time.monotonic()
    for n,(index,pair) in enumerate(plan,1):
        record=check(index,pair,args.steps)
        records.append(record)
        gc.collect()
        if record.get("issues") or not record["started"] or not record.get("assigned"):
            print(index,pair,record.get("actual"),str(record.get("issues"))[:300],flush=True)
        if n==1 or n%10==0 or n==len(plan):
            count=totals(records)
            summary=dict(provenance=provenance,stepLimit=args.steps,matches=n,unique=len(set(k for d in records for k in d["pair"])),
                         **count,records=records)
            output.write_text(json.dumps(summary,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf8")
            print(f"{n}/{len(plan)}",count,round(time.monotonic()-start,1),"s",flush=True)
        time.sleep(.07)  # one low-intensity worker with a short break between rooms


if __name__=="__main__":run()
