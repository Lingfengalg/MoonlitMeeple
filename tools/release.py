# SPDX-License-Identifier: GPL-3.0-or-later
"""Export reviewed source, or bundle source and selected private test evidence."""
from pathlib import Path
import hashlib
import sys
import zipfile
import re
import json

ROOT=Path(__file__).resolve().parents[1]
TOP={"LICENSE","README.md","start.py","start.cmd","stop.cmd","import-art.cmd","import-pack.cmd","requirements-win.lock",
     "NOTICE.md","requirements-linux.lock",".gitignore",".gitattributes","CONTRIBUTING.md","SECURITY.md","CHANGELOG.md","VERSION"}
FOLDERS={"docs","vendor","server","web","tools","tests","evidence","proof",".github"}
KEEP={".py",".lua",".mjs",".js",".svg",".html",".css",".md",".txt",".tsv",".json",".png",".csv",".cmd",".jpg",".yml",".yaml"}
# Keep the main round and selected cross-mode, narrow-screen and opening evidence.
SHOTS=set("""opening-6-standard-mobile-host-06-table.png
opening-6-standard-06-table.png
opening-6-standard-07-table-mobile.png
opening-8-standard-06-table-1366.png
opening-8-standard-scaled-06-table.png
opening-2-tenyear-free-kingdom-01-generals-desktop.png
opening-2-tenyear-free-kingdom-01-cards-mobile.png
opening-2-tenyear-free-kingdom-05-kingdom-mobile.png
opening-2-tenyear-free-kingdom-05-kingdom-desktop.png
opening-2-standard-free-guanxing-desktop-09-guanxing-split.png
opening-2-standard-free-guanxing-mobile-10-guanxing-reordered.png
game-3-standard-brawl-04-skills-desktop.png
game-3-standard-brawl-04-skills-mobile.png
game-3-standard-landlord-12-result.png
game-4-standard-duo-07-indicators-mobile.png
game-4-standard-duo-06-table.png
game-5-standard-06-table.png
game-5-standard-07-table-mobile.png
game-2-tenyear-12-result.png
game-2-tenyear-06-table.png
game-2-mobile-free-06-table.png
game-2-mobile-free-07-table-mobile.png
game-2-fusion-free-06-table.png
game-2-fusion-free-12-result.png
opening-2-standard-01-lobby.png""".splitlines())


def evidence_file(p):
    n=p.name
    if p.suffix.lower()==".png":
        return n in SHOTS or bool(re.fullmatch(r"[0-9]{2}-[a-z0-9-]+\.png",n))
    return n.endswith("-test.json") or n in {
        "roster.tsv","roster-sweep-full.json","roster-followup.json","validation.json"
    }


def proof_files():
    """Only named reports and their own test captures enter a private ZIP."""
    selected=set()
    for report in (ROOT/"proof").glob("*.json"):
        if not (report.name.endswith("-test.json") or
                report.name in {"freekill-effects.json","mobile-sweep-all.json"}):
            continue
        result=json.loads(report.read_bytes())
        if result.get("pass",result.get("passAll")) is not True:
            raise ValueError("Unsuccessful report "+report.name)
        selected.add(report.name)
        for shot in result.get("shots",result.get("screenshots",[])):
            key=shot if isinstance(shot,str) else next((shot[k] for k in ("file","name","filename","png") if k in shot),None)
            if not key or not re.fullmatch(r"[a-z0-9-]+[.]png",key) or key.startswith("debug-"):
                raise ValueError("Unrecognized capture name in "+report.name)
            if not (ROOT/"proof"/key).is_file():
                raise FileNotFoundError(key)
            selected.add(key)
    return selected


def files(phase):
    selected=set() if phase else proof_files()
    for f in sorted(ROOT.iterdir()):
        if f.name in TOP and f.is_file():
            if f.is_symlink() or f.resolve().parent!=ROOT:
                raise ValueError("Unexpected root link")
            yield f
        if f.name not in FOLDERS or not f.is_dir():continue
        if phase and f.name in {"evidence","proof"}:continue
        if f.is_symlink() or f.resolve().parent!=ROOT:raise ValueError("Unexpected root path")
        for p in sorted(f.rglob("*")):
            if not p.is_file() or "__pycache__" in p.parts:continue
            if f.name=="evidence" and not evidence_file(p):continue
            if f.name=="proof" and (p.parent!=f or p.name not in selected):continue
            if p.relative_to(ROOT).as_posix()=="web/table-foley.mp3":
                if p.is_symlink() or p.resolve()!=p or hashlib.sha256(p.read_bytes()).hexdigest()!="928c2f8764a1c6cff25fdcbd5ab38857fee257e151cd5a53e040a50403430a8e":
                    raise ValueError("Unreviewed sound")
            elif p.suffix.lower() not in KEEP and p.name not in {"LICENSE","COPYING"}:continue
            if p.is_symlink() or not p.resolve().is_relative_to(f):
                raise ValueError("Unexpected link")
            if f.name not in {"evidence","proof"} and p.suffix.lower() in {".png",".jpg"}:
                if p.relative_to(ROOT).as_posix() not in {"docs/showcase.png","web/rivers.jpg","web/crokinole.jpg"}:
                    raise ValueError("Unreviewed picture "+p.name)
            yield p


def export():
    """Create a fresh source tree, without Git history, credentials or local play evidence."""
    dest=ROOT/"dist"/"MoonlitMeeple"
    if not dest.resolve().is_relative_to(ROOT/"dist") or (ROOT/"dist").is_symlink():
        raise ValueError("Unsafe output tree")
    if dest.exists():
        raise FileExistsError("Use a new checkout. An existing export is never overwritten.")
    sources=list(files(True))
    paths={p.relative_to(ROOT).as_posix() for p in sources}
    if any(not (ROOT/n).is_file() for n in TOP):
        raise RuntimeError("Missing root files")
    if any(p.startswith(("proof/","evidence/",".local/","dist/","node_modules/")) for p in paths):
        raise ValueError("Unexpected private path")
    dest.mkdir(parents=True)
    for p in sources:
        dst=dest/p.relative_to(ROOT)
        dst.parent.mkdir(exist_ok=True,parents=True)
        content=p.read_bytes()
        with dst.open("xb") as out:
            out.write(content)
        if dst.read_bytes()!=content:raise ValueError("Verification failed for "+p.name)
    print(len(paths),"source files verified,",sum(p.stat().st_size for p in sources),"bytes")


def build(name,source_only=False):
    if not re.fullmatch("[-a-zA-Z0-9_.]+",name):raise ValueError("Invalid archive name")
    stage=name.startswith("phase")
    dest=ROOT/(".local/milestones" if stage else "dist")
    dest.mkdir(parents=True,exist_ok=True)
    archive=dest/(name+".zip")
    if source_only and any(not (ROOT/n).is_file() for n in TOP):
        raise ValueError("Source files incomplete")
    if not stage and not source_only:
        missing=SHOTS-{p.name for p in (ROOT/"evidence").glob("*.png")}
        if missing:raise ValueError("Missing selected captures: "+str(sorted(missing)))
    with zipfile.ZipFile(archive,mode="x",compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for path in files(stage or source_only):
            key=path.relative_to(ROOT).as_posix()
            z.write(path,("MoonlitMeeple/" if source_only else "FreeKill-Web/")+key)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        print(len(z.namelist()),"verified ZIP entries")
    with archive.open("rb") as src:
        digest=hashlib.file_digest(src,"sha256").hexdigest()
    archive.with_suffix(".sha256").write_text(digest+"  "+archive.name+"\n",encoding="ascii")
    print(archive,archive.stat().st_size,digest)
if __name__=='__main__':
    if len(sys.argv)==2 and sys.argv[1]=="--export":
        export()
    elif len(sys.argv)==3 and sys.argv[1]=="--source":
        build(sys.argv[2],source_only=True)
    elif len(sys.argv)==2 and not sys.argv[1].startswith("-"):
        build(sys.argv[1])
    else:
        raise SystemExit("Usage: python -m tools.release --export | --source NAME | NAME")
