# SPDX-License-Identifier: GPL-3.0-or-later
"""Audit saved evidence, browser layout metrics, pinned engine and selected screenshots."""
from pathlib import Path
import json
import hashlib
import struct
import re
from xml.etree import ElementTree
from .release import evidence_file,SHOTS
from server.engine import BASE,ADAPTERS

E=BASE/"evidence"
def read(name):
    return json.loads((E/name).read_text("utf8"))

def platform_checks():
    from server.registry import GAMES
    from .release import proof_files
    directory=BASE/"proof"
    names=proof_files()
    reports={name:json.loads((directory/name).read_bytes()) for name in names if name.endswith(".json")}
    for name,item in reports.items():
        assert item.get("pass",item.get("passAll")) is True and not item.get("errors"),name
        if "url" in item:
            assert re.fullmatch(r"http://127[.]0[.]0[.]1:[0-9]{4,5}",item["url"]),name
    captures=[directory/n for n in names if n.endswith(".png")]
    for p in captures:
        assert p.is_file() and not p.is_symlink() and p.resolve().parent==directory,p.name
        data=p.read_bytes()
        assert data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b'IEND\xaeB\x60\x82'),p.name
        w,h=struct.unpack(">II",data[16:24])
        assert 180<=w<=5120 and 120<=h<=25000,p.name
    old=reports["boards-test.json"]["modules"]
    ready=set(old)
    for name in GAMES:
        if name not in ready:
            direct=reports.get(name+"-test.json",reports.get("full-"+name+"-test.json"))
            assert direct and direct.get("shots",direct.get("screenshots")),name
            ready.add(name)
    assert ready==set(GAMES)
    network=reports["tables-protocol-test.json"]
    assert set(network["games"])==set(GAMES) and len(network["checks"])>=96 and network["expectedErrors"]>=66
    light=reports["light-test.json"]
    ranking=json.loads((BASE/"web/rankings.json").read_bytes())
    facts=ranking["entries"]
    ranked={e["game"] for e in facts if e["game"]}
    assert ranked<=ready and len(ranked)>=15
    assert light["ranking"]=={"entries":len(facts),"ranked":len(ranked),"pending":len(facts)-len(ranked)}
    assert len(light["samples"])==2 and max(row["bytes"] for row in light["samples"])<=64*1024
    budget=reports["bandwidth-test.json"]
    assert budget["withinBudget"] and budget["opening"] and not budget["observe"] and not budget["nonLocal"]
    wire=reports["wire-test.json"]
    assert wire["matchingTraces"] and wire["legacy"]["bytes"]>wire["current"]["bytes"]
    assert reports["full-campaign-test.json"]["episodes"]==3
    assert len(reports["handheld-test.json"]["matches"])>=3
    assert len(reports["freekill-effects.json"]["checks"])>=8
    offline=reports["offline-test.json"]
    assert offline["count"]==sum(offline["passedBySuite"].values()) and offline["count"]>200
    adapters=reports["adapters-test.json"]["adapters"]
    assert {row["game"] for row in adapters}==ready and len(adapters)==len(ready)
    assert all(row["finished"] for row in adapters if row["game"]!="campaign")
    assert all(row["first"]<=16384 and row["jsCss"]<=131072 for row in adapters)
    mobile=reports["mobile-sweep-all.json"]
    assert mobile["packPin"]==json.loads((BASE/"vendor/mobile.json").read_bytes())["revision"]
    for name,digest in mobile["sources"].items():
        path=BASE/("docs" if name=="mobile-modules.json" else "server")/name
        assert hashlib.sha256(path.read_bytes()).hexdigest()==digest,name
    assert mobile["eligible"]==mobile["settled"]==127
    assert mobile["totals"]==dict(assigned=254,started=254,finished=254,issues=0,fallback=0)
    for pool in ("mobile","fusion"):
        rows=[x for x in mobile["rooms"] if x["pack"]==pool]
        assert len(rows)==127 and len({x["pair"][0] for x in rows})==127
        assert all(x["started"] and x["finished"] and x["assigned"] and x["winners"] for x in rows)
    return dict(proofReports=len(reports),proofScreenshots=len(captures),offlineTests=offline["count"],
                tableProtocolChecks=len(network["checks"]),expectedRejections=network["expectedErrors"],
                tableAdapters=len(ready),modules=len(ready)+1,rankedGames=len(ranked),
                pending=len(facts)-len(ranked),mobileSweep=len(mobile["rooms"]),
                completedBotGames=sum(row["finished"] for row in adapters),
                webSocketSavingsPercent=wire["reductionPercent"])


def inspect_reports(all_images):
    full=read("roster-sweep-full.json")
    more=read("roster-followup.json")
    assert full["provenance"]["version"]==(BASE/"VERSION").read_text().strip()
    for name,source in ADAPTERS.items():
        assert hashlib.sha256(source.encode("utf8")).hexdigest()==full["provenance"]["adapters"][name],name
    for name,digest in full["provenance"]["python"].items():
        assert hashlib.sha256((BASE/"server"/name).read_bytes()).hexdigest()==digest,name
    for pkg,rev in full["provenance"]["sources"].items():
        assert rev==json.loads((BASE/"vendor"/(pkg+".json")).read_text("utf8"))["revision"]
    assert full["matches"]==full["assigned"]==full["started"]==309
    assert not full["issues"]
    assert full["unique"]==618 and not more["unverified"]
    all_records=full["records"]+more["records"]
    played={key for r in all_records if r["finished"] and r["winners"] and r["assigned"] and not r.get("issues")
            for key in r["pair"]}
    web=(BASE/"web"/"roster.js").read_text("utf8")
    index=json.loads(web.split("export default ",1)[1].strip().removesuffix(";"))
    assert played=={g["key"] for g in index["generals"]}
    assert index["version"]==full["provenance"]["version"] and len(index["cards"])==43
    assert not any(not s["desc"] for g in index["generals"] for s in g["skills"])
    reports={}
    for report in sorted(E.glob("*test.json")):
        d=read(report.name)
        assert d["pass"] is True,report.name
        reports[report.name]=d
    for key in ("roster","engine","widgets","dialogs","brawl","visibility","bundle","protocol"):
        assert key+"-test.json" in reports,key
    protocol=reports["protocol-test.json"]
    assert protocol["repeat"] and protocol["replay"] and len(protocol["checks"])>=57
    browsed={name:r for name,r in reports.items() if name.endswith("browser-test.json")}
    complete=[r for r in browsed.values() if r["result"]]
    assert len(complete)>=6 and {r["mode"] for r in complete}=={"role","landlord","brawl","duo"}
    assert any(r["url"]=="http://127.0.0.1:8765" for r in browsed.values())
    observed=set()
    for name,r in browsed.items():
        assert not r["errors"] and r["synchronizedHands"] and r["returnedToLobby"],name
        assert r["openingOnly"] or (r["result"] and r["rounds"] and r["winnerCount"]),name
        for shot in r["screenshots"]:
            key=shot["png"]
            assert Path(key).name==key and key not in observed,key
            observed.add(key)
            assert not (shot["offscreenActions"] or shot["strayText"] or shot["media"]
                        or shot["brokenImages"] or shot["docWidth"]>shot["width"]),key
            if not all_images and not evidence_file(E/key):continue
            data=(E/key).read_bytes()
            assert data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b'IEND\xaeB\x60\x82'),key
            w,h=struct.unpack(">II",data[16:24])
            assert abs(w-shot["width"]*shot.get("dpr",1))<=1 and abs(h-shot["height"]*shot.get("dpr",1))<=1,key
    assert SHOTS<=observed
    sizes=[f.stat().st_size for f in E.glob("*.png") if evidence_file(f)]
    if all_images:assert observed=={p.name for p in E.glob("*.png")}
    for f in (BASE/"web").glob("*.svg"):
        root=ElementTree.parse(f).getroot()
        ids=[element.attrib["id"] for element in root.iter() if "id" in element.attrib]
        assert len(ids)==len(set(ids)),f
        assert not any(item.tag.split("}")[-1] in ("script","audio","video","image") for item in root.iter()),f
    for f in [*BASE.glob("*.md"),*(BASE/"docs").glob("*.md")]:
        for link in re.findall(r"\]\(([^)\s]+)\)",f.read_text("utf8")):
            if link.startswith(("https://","http://","#")):continue
            target=(f.parent/link.split("#",1)[0]).resolve()
            assert target.is_relative_to(BASE) and target.exists(),(f.name,link)
            if target.suffix==".png":assert target==BASE/"docs/showcase.png" or evidence_file(target),target
    return dict(version=index["version"],browserReports=len(browsed),fullGames=len(complete),
      openingChecks=len(browsed)-len(complete),browserActions=sum(sum(r["actions"].values()) for r in complete),
      autoClicks=sum(r["actions"].get("trust",0) for r in complete),rounds=sum(r["rounds"] for r in complete),
      screenshotsRecorded=len(observed),screenshotsInZip=len(sizes),protocol=len(protocol["checks"]),
      ruleAndAdapterChecks=sum(reports[k+"-test.json"]["count"] for k in ("engine","visibility","widgets","dialogs")),
      adapterGames=sum(len(reports[k+"-test.json"]["games"]) for k in ("brawl","widgets","dialogs")),
      sweepMatches=full["matches"],sweepFinished=full["finished"],sweepIssues=full["issues"],
      followUps=len(more["records"]),generalsInCompletedMatches=len(played),allImagesChecked=all_images,
      passed=True,**platform_checks())


if __name__=="__main__":
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument("--all-images",action="store_true",help="Use in the full development workspace")
    args=parser.parse_args()
    result=inspect_reports(args.all_images)
    body=json.dumps(result,ensure_ascii=False,indent=2)
    if args.all_images:(E/"validation.json").write_text(body+"\n",encoding="utf8")
    print(body)
