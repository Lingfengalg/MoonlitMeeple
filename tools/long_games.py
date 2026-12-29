# SPDX-License-Identifier: GPL-3.0-or-later
"""Keep all capped matches visible. Probe them with larger budgets and new opponents."""
import json
import gc
from server.engine import BASE
from tools.roster_sweep import check, pairs


def use_switch_once(game,state,record):
    """Player input via the normal skill button. Does not change the AI or game state directly."""
    pid=state["me"]
    req=state["request"]
    player=next(p for p in state["players"] if p["id"]==pid)
    if req["command"]!="PlayCard" or record.get("input") or player["general"]["key"]!="luyi":
        return False
    def skill(s):
        return next(a for p in s["players"] if p["id"]==pid for a in p["skills"] if a["key"]=="shoutan")
    assert skill(state)["enabled"]
    assert game.act(pid,req["id"],"skill","shoutan")
    picked=game.snapshot(pid)["request"]
    assert picked["ok"] and game.act(pid,picked["id"],"ok")
    game.advance()
    after=game.snapshot(pid)
    before_state=skill(state)["switchState"]
    after_state=skill(after)["switchState"]
    assert before_state!=after_state
    record["input"]=dict(round=state["round"],skill="shoutan",before=before_state,after=after_state,
                         slashBefore=any(c["enabled"] and c["key"]=="slash" for c in state["hand"]),
                         slashAfter=any(c["enabled"] and c["key"]=="slash" for c in after["hand"]))
    return True


def run():
    folder=BASE/"evidence"
    full=json.loads((folder/"roster-sweep-full.json").read_text("utf8"))
    assert full["matches"]==len(pairs())
    original=[r for r in full["records"] if not r["finished"]]
    supplemental=[]
    for record in original:
        i=record["index"]
        pair=record["pair"]
        assert tuple(pair)==pairs()[i]
        result=check(i,pair,2100)
        result["reason"]="same-seed-longer-budget"
        supplemental.append(result)
        print(i,pair,result["finished"],result.get("steps"),result.get("issues"),flush=True)
        gc.collect()
        if not result["finished"]:
            if "luyi" in pair:
                manual=check(i,pair,1000,manual=use_switch_once)
                manual["reason"]="same-seed-one-player-skill-click-and-confirm"
                supplemental.append(manual)
                print(i,manual.get("input"),manual["finished"],manual.get("steps"),flush=True)
                gc.collect()
                if manual["finished"] and not manual.get("issues"):continue
            for side,key in enumerate(pair):
                for attempt,rival in enumerate(("zhangfei","machao","guanyu")):
                    if key==rival:continue
                    # A new opponent and seed. No modification to heroes, cards or HP.
                    index=10000+10*i+side*4+attempt
                    retry=check(index,[key,rival],800)
                    retry["reason"]="different-opponent"
                    retry["originalIndex"]=i
                    supplemental.append(retry)
                    print(i,key,rival,retry["finished"],retry.get("steps"),retry.get("issues"),flush=True)
                    gc.collect()
                    if retry["finished"] and retry.get("winners") and not retry.get("issues"):break
    all_games=full["records"]+supplemental
    complete={k for r in all_games if r["finished"] and r.get("winners") and r.get("assigned")
              and not r.get("issues") for k in r["pair"]}
    report=dict(originallyCapped=len(original),followUpMatches=len(supplemental),
                allGeneralsFinishingAtLeastOneGame=len(complete),
                unverified=sorted(set(k for pair in pairs() for k in pair)-complete),
                records=supplemental)
    (folder/"roster-followup.json").write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
    print({k:v for k,v in report.items() if k!="records"})


if __name__=="__main__":run()
