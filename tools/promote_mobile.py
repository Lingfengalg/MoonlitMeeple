# SPDX-License-Identifier: GPL-3.0-or-later
"""Verify reviewed candidate modules against pinned upstream Git objects.

Maintainers only. With no arguments, validate the files already in vendor offline.
Promotion only accepts whitelisted GPL code with an existing project pin.
"""
from pathlib import Path, PurePosixPath
import argparse
import hashlib
import json
import re

ROOT=Path(__file__).resolve().parents[1]
VENDOR=ROOT/"vendor"
DOC=ROOT/"docs"/"mobile-modules.json"
SOURCE=ROOT/".local"/"mobile-candidate"
GROUPS={"mobile_lxxh":"mobile","mobile_bingshi":"mobile","derived_cards":"gamemode",
        "kanpo":"shzl","kunfen":"SP","yj_ex":"mobile","yj_ex_skills":"yj",
        "re_zishou":"SP","qiaomeng":"standard_ex","paiyi":"yj",
        "mobile_derived":"mobile","mobile_rare":"mobile","mobile_util":"mobile",
        "god_skills":"shzl","forest_skills":"shzl"}
PACK_IDS={"yj_ex":"m_yj_ex"}
SUPPORT={"mobile_util":"mobile_util.lua"}
def subpackages():
    return [k for k,v in GROUPS.items() if v=="mobile" and k not in SUPPORT]
SKILLS={"kuangbao":["shzl","pkg/god/skills/kuangbao.lua"],
        "shenfen":["shzl","pkg/god/skills/shenfen.lua"],
        "fangzhu":["shzl","pkg/forest/skills/fangzhu.lua"],
        "wansha":["shzl","pkg/forest/skills/wansha.lua"],
        "kanpo":["shzl","pkg/fire/skills/kanpo.lua"],"kunfen":["SP","pkg/sp_jsp/skills/kunfen.lua"],
        "qice":["yj","pkg/yj2012/skills/qice.lua"],
        "buyi":["yj", "pkg/yj2011/skills/buyi.lua"],
        "chunlao":["yj", "pkg/yj2012/skills/chunlao.lua"],
        "fencheng":["yj", "pkg/yj2013/skills/fencheng.lua"],
        "fenli":["yj", "pkg/yj2014/skills/fenli.lua"],
        "jiefan":["yj", "pkg/yj2012/skills/jiefan.lua"],
        "luoying":["yj", "pkg/yj2011/skills/luoying.lua"],
        "nos__faen":["yj", "pkg/yj2014/skills/nos__faen.lua"],
        "paiyi":["yj", "pkg/yj2012/skills/paiyi.lua"],
        "qianju":["yj", "pkg/yj2015/skills/qianju.lua"],
        "qiaomeng":["standard_ex", "pkg/general/skills/qiaomeng.lua"],
        "re__zishou":["SP", "pkg/sp_re/skills/zishou.lua"],
        "shibei":["yj", "pkg/yj2014/skills/shibei.lua"],
        "shizhi":["yj", "pkg/yj2015/skills/shizhi.lua"],
        "xianzhou":["yj", "pkg/yj2014/skills/xianzhou.lua"],
        "yuce":["yj", "pkg/yj2013/skills/yuce.lua"],
        "zhaofu":["yj", "pkg/yj2015/skills/zhaofu.lua"],
        "zhiyan":["yj", "pkg/yj2013/skills/zhiyan.lua"],
        "zhuiyi":["yj", "pkg/yj2012/skills/zhuiyi.lua"]}
def read(p):
    return json.loads(p.read_text("utf8"))
def write(p,d):
    p.write_text(json.dumps(d,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
def require(ok,why):
    if not ok:raise ValueError(why)
def checked(folder,path,digest,extra=None):
    require(path in SUPPORT.values() or re.fullmatch(r"pkg/[\w-]+/(init|skills/[\w-]+)\.lua",path) is not None,path)
    name=folder/PurePosixPath(path)
    require(not name.is_symlink() and name.resolve().is_relative_to(folder.resolve()),path)
    raw=name.read_bytes()
    require(0<len(raw)<1_000_000 and b"\x00" not in raw,path)
    raw.decode("utf-8-sig")
    require(hashlib.sha1(f"blob {len(raw)}\0".encode()+raw).hexdigest()==digest,"Git blob "+path)
    if extra:require(hashlib.sha256(raw).hexdigest()==extra,"SHA-256 "+path)
    return raw

def promote():
    locks={repo:read(VENDOR/(repo+".json")) for repo in set(GROUPS.values())|{"yj"}}
    result={"version":3,"support":SUPPORT,"packages":subpackages(),"packIds":PACK_IDS,"skills":SKILLS,"groups":{}}
    ready={}
    for group,repo in GROUPS.items():
        item=read(SOURCE/(group+".json"))
        lock=locks[repo]
        require(item["package"]==group and item["revision"]==lock["revision"] and
                item["origin"]==lock["origin"] and item["files"]["LICENSE"]==lock["files"]["LICENSE"],group)
        files={k:v for k,v in item["files"].items() if k!="LICENSE"}
        if group in SUPPORT:
            require(list(files)==[SUPPORT[group]],group)
        elif repo not in ("mobile","gamemode"):
            require(files and all([repo,path] in SKILLS.values() for path in files),group)
        else:require("pkg/"+group+"/init.lua" in files and all(k.startswith("pkg/"+group+"/") for k in files),group)
        for rel,oid in files.items():
            raw=checked(SOURCE/"packages"/repo,rel,oid,item["sha256"][rel])
            dest=VENDOR/"packages"/repo/rel
            require(not dest.is_symlink() and dest.resolve().is_relative_to((VENDOR/"packages"/repo).resolve()),rel)
            require(not dest.exists() or dest.read_bytes()==raw,"Local changes in "+rel)
            require(lock["files"].get(rel,oid)==oid,"Pin differs "+rel)
            ready[dest]=raw
            lock["files"][rel]=oid
        result["groups"][group]={"repository":repo,"revision":item["revision"],"files":dict(sorted(files.items()))}
    for dest,raw in ready.items():
        if not dest.exists():
            dest.parent.mkdir(parents=True,exist_ok=True)
            with dest.open("xb") as fh:fh.write(raw)
    for repo in set(GROUPS.values()):
        lock=locks[repo]
        lock["files"]=dict(sorted(lock["files"].items()))
        write(VENDOR/(repo+".json"),lock)
    write(DOC,result)

def verify():
    result=read(DOC)
    require(result["packages"]==subpackages() and result["support"]==SUPPORT,"Package order")
    require(result["packIds"]==PACK_IDS and result["skills"]==SKILLS and set(result["groups"])==set(GROUPS),"Incomplete manifest")
    count=0
    for key,spec in result["groups"].items():
        repo=spec["repository"]
        lock=read(VENDOR/(repo+".json"))
        require(repo==GROUPS[key] and lock["revision"]==spec["revision"],key)
        for path,oid in spec["files"].items():
            require(lock["files"][path]==oid,"Unpinned "+path)
            checked(VENDOR/"packages"/repo,path,oid)
            count+=1
    for repo,path in SKILLS.values():
        checked(VENDOR/"packages"/repo,path,read(VENDOR/(repo+".json"))["files"][path])
    print("Verified",count,"mobile and related GPL scripts plus existing dependencies")
    return result

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--promote",action="store_true",help="materialize already verified local candidates")
    if parser.parse_args().promote:promote()
    verify()
