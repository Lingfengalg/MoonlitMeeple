# SPDX-License-Identifier: GPL-3.0-or-later
"""One pinned FreeKill Lua 5.4 runtime per in-memory game."""
from __future__ import annotations
from functools import lru_cache
from pathlib import Path
import hashlib
import json
import time
import secrets
from lupa.lua54 import LuaRuntime
from .patches import apply_patches

BASE = Path(__file__).resolve().parents[1]
SERVER = BASE / "server"
VENDOR = BASE / "vendor"
# Read matching host/UI Lua adapters once per process so edits never mix live versions.
ADAPTERS = {n:(SERVER/(n+".lua")).read_text("utf8") for n in ("host","choices","view","widgets","dialogs","arrange","visibility")}

def deny_attr(obj, name, writing):
    raise AttributeError('No Python attributes in Lua')

@lru_cache(maxsize=12)
def sources(package):
    lock = json.loads((VENDOR / (package + ".json")).read_text("utf-8"))
    result = {}
    folder = VENDOR / "packages" / package
    for name, digest in lock["files"].items():
        if not name.endswith(".lua") or name.endswith(("debugger.lua", "vscode-debug-attacher.lua")):
            continue
        path = (folder / name).resolve()
        if not path.is_relative_to(folder):
            raise ValueError("Invalid module path")
        data = path.read_bytes()
        if hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest() != digest:
            raise ValueError("Invalid source: " + name)
        result["packages/"+package+"/"+name] = data.decode("utf-8-sig")
    return result

@lru_cache(maxsize=8)
def package_bundle(pack,brawl):
    """Freeze package and dependency metadata together for this process."""
    if pack not in ("standard","tenyear","mobile","fusion"):
        raise ValueError("Unsupported general pack")
    scripts={}
    year=pack in ("tenyear","fusion")
    mobile=pack in ("mobile","fusion")
    for mod in ["freekill-core","gamemode"] + (["tenyear","utility"] if year else ["utility"] if brawl or mobile else []):
        for key,source in sources(mod).items():
            if mobile or not key.startswith("packages/gamemode/pkg/derived_cards/"):
                scripts[key]=source
    dependencies=[]
    if year:
        manifest=json.loads((BASE/"docs"/"tenyear-dependencies.json").read_text("utf8"))
        extra=json.loads((BASE/"docs"/"dynamic-deps.json").read_text("utf8"))
        for name,spec in extra["repositories"].items():
            manifest["repositories"][name]["files"].update(spec["files"])
        for name,spec in sorted(manifest["repositories"].items()):
            available=sources(name)
            for path,meta in sorted(spec["files"].items()):
                full="packages/"+name+"/"+path
                if meta.get("kind")=="general-declaration":
                    # Pinned yj2017 module, only its original Xu Shi declaration.
                    declaration=available[full].splitlines()[meta["declarationLine"]-1]
                    if not declaration.startswith('General:new(extension, "xushi",'):
                        raise ValueError("Upstream general declaration changed")
                    scripts["packages/dependencies/xushi.lua"]="return function(extension)\n"+declaration+"\nend"
                    continue
                scripts[full]=available[full]
                dependencies.append(dict(name=meta["expectedSkill"],module=full[:-4].replace("/",".")))
        apply_patches(scripts)
    if mobile:
        # Scoped to the exact reviewed sub-packages, never discover and execute
        # other folders in vendor/mobile or read code from user resource packs.
        allowed=json.loads((BASE/"docs"/"mobile-modules.json").read_text("utf8"))
        names=allowed["packages"]
        for rel in allowed.get("support",{}).values():
            if rel!="mobile_util.lua":raise ValueError("Unexpected support module")
            module="packages/mobile/"+rel
            scripts[module]=sources("mobile")[module]
        for group in names:
            spec=allowed["groups"][group]
            if not group.isidentifier() or spec["repository"]!="mobile":
                raise ValueError("Unexpected mobile package")
            for path in spec["files"]:
                if not path.startswith("pkg/"+group+"/"):raise ValueError("Wrong module")
                key="packages/mobile/"+path
                scripts[key]=sources("mobile")[key]
        # A full mobile package may already register a former single-skill dependency.
        dependencies=[d for d in dependencies if not any(
            d["module"].startswith("packages.mobile.pkg."+group+".") for group in names)]
        scripts["packages/mobile/init.lua"]="return {" + ",".join(
            "(require 'packages.mobile.pkg."+group+"')" for group in names) + "}"
        for name,(package,path) in allowed["skills"].items():
            if any(d["name"]==name for d in dependencies):continue
            key="packages/"+package+"/"+path
            scripts[key]=sources(package)[key]
            dependencies.append(dict(name=name,module=key[:-4].replace("/",".")))
    return scripts,dependencies

def now_us():
    return time.time_ns() // 1000

class Engine:
    def __init__(self, players, *, pack="standard", mode="role", seed=None, timeout=180, free=False, practice=False):
        self.records=records=[]
        self.lua=lua=LuaRuntime(register_eval=False, register_builtins=False, attribute_filter=deny_attr,
                                unpack_returned_tuples=True, max_memory=128*1024*1024)
        scripts,dependencies=package_bundle(pack,mode=="brawl")
        def record(level, msg):
            if len(records)<100:
                records.append((level,msg[:2000]))
        opts=dict(dependencies=dependencies,free=free,practice=practice,players=players,pack=pack,mode=mode,timeout=timeout,seed=seed,entropy=secrets.randbits(52))
        self.h=lua.execute(ADAPTERS["host"], lua.table_from(scripts), now_us, record,
                           lua.table_from(opts, recursive=True), name="@server/host.lua",mode="t")
        for module in ("choices","view","widgets","dialogs","arrange","visibility"):
            lua.execute(ADAPTERS[module], self.h,name="@server/"+module+".lua",mode="t")
        self.h.step()
    def advance(self, limit=300):
        for i in range(limit):
            if self.h.over or (self.h.delay is None and len(list(self.h.pending.keys()))):
                return
            self.h.step("delay_done" if self.h.delay is not None else "reply")
        raise RuntimeError("Too many automatic steps")
    def snapshot(self,pid):
        return json.loads(self.h.snapshot(pid))
    def act(self,pid,request_id,kind,value=None):
        return self.h.act(pid,request_id,kind,value)
    def describe(self):
        return json.loads(self.h.diagnose())
