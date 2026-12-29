# SPDX-License-Identifier: GPL-3.0-or-later
"""Run local engine regression tests and capture JSON reports. Does not need a server."""
from pathlib import Path
import json
import subprocess
import sys
import re

BASE=Path(__file__).resolve().parents[1]
OUT=BASE/"evidence"
OUT.mkdir(exist_ok=True)


def run(*args):
    p=subprocess.run([sys.executable,"-B","-E","-s","-X","utf8",*args],
                     cwd=BASE,capture_output=True,timeout=180)
    if p.returncode:
        print(p.stdout.decode("utf-8","replace"))
        print(p.stderr.decode("utf-8","replace"),file=sys.stderr)
        raise RuntimeError(f"Failed to verify {args[0]}")
    return p.stdout.decode("utf-8"),p.stderr.decode("utf-8")


def write(file,report):
    assert report["pass"] is True
    (OUT/file).write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")


def main():
    _,log=run("tests/engine_test.py")
    log=log.replace("\r","")
    names=re.findall(r"^(test_\w+) .*?\.\.\. ok$",log,re.M)
    assert len(names)>=13 and log.rstrip().endswith("OK"),log
    write("engine-test.json",{"pass":True,"count":len(names),"checks":names})
    print("engine",len(names),"passed",flush=True)
    for key in ("widgets","dialogs","visibility","brawl"):
        flags=["--games"] if key in ("widgets","dialogs") else []
        out,err=run("tests/"+key+".py",*flags)
        results=json.loads(out)
        assert all(game.get("finished",False) for game in results.get("games",[])),out
        write(key+"-test.json",results)
        print(key,results.get("count",0),"checks,",len(results.get("games",[])),"games passed",flush=True)
    run("tests/roster.py")
    roster=json.loads((OUT/"roster-test.json").read_text("utf8"))
    assert roster["pass"] and roster["rosters"]["tenyear"]["eligible"]==618
    print("roster",len(roster["openings"]),"openings passed",flush=True)
    run("tests/bundle.py","--report")
    print("manifest and license audit passed",flush=True)


if __name__=="__main__":main()
