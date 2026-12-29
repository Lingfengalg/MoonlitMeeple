# SPDX-License-Identifier: GPL-3.0-or-later
"""Measure the actual pinned general/skill registry in local FreeKill Lua rooms."""
import gc
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server.engine import Engine

SEED = 1234
# The upstream Name2SkillMapper may omit an unresolved string reference.
# Cross-check raw declarations as well as the resolved method result.
REGISTRY = r"""
local H = ...
H.enter(1)
local rows = {}
for name,g in pairs(Fk.generals) do
  local missing, related, visited, declared = {}, {}, {}, {}
  local function check(key,out)
    if type(key)=="string" and not Fk.skills[key] then
      table.insertIfNeed(out,key)
    end
  end
  local function inspectRelated(key, depth)
    if depth==0 or (visited[key] or 0)>=depth then return end
    visited[key]=depth
    local skel=Fk.skill_skels[key] or (Fk.skills[key] and Fk.skills[key].skeleton)
    if not skel then return end
    for _,group in ipairs({skel.related_skills or {}, skel.add_skills or {}}) do
      for _,child in ipairs(group) do
        if type(child)=="string" then
          check(child,related)
          inspectRelated(child,depth-1)
        end
      end
    end
  end
  for _,key in ipairs(g.other_skills or {}) do check(key,missing) end
  for _,entry in ipairs(g.all_skills or {}) do
    check(entry[1],entry[2] and related or missing)
    if not entry[2] then table.insertIfNeed(declared,entry[1]) end
    inspectRelated(entry[1],2)
  end
  local ok, resolved = pcall(g.getSkillNameList,g,false)
  if ok then
    for _,key in ipairs(resolved) do check(key,missing) end
  else resolved = {} end
  table.sort(missing)
  table.sort(related)
  table.insert(rows,{
    key=name, label=Fk:translate(name), pack=g.package.name, enabled=not not Fk:canUseGeneral(name),
    declared=declared,
    skills=resolved, missing=missing, relatedMissing=related, readError=not ok,
  })
end
table.sort(rows,function(a,b) return a.key < b.key end)
H.leave()
return json.encode(rows)
"""

OPENING = r"""
local H = ...
H.enter(1)
local room=H.room
local out={
  dynamicSkills={},
  mode=room:getSettings('gameMode'), players=#room.players, requests={},
  over=not not H.over, cards=#Fk.cards, modeSkills={}
}
for _,r in pairs(H.pending) do table.insert(out.requests,r.cmd) end
for _,k in ipairs({'m_feiyang','m_bahu','#m_2v2_rule&','#1v2_brawl&'}) do
  out.modeSkills[k] = Fk.skills[k]~=nil
end
for _,k in ipairs({'jueqing','xingshang','wengua','wengua&','fuzhu','chengxiang'}) do
  out.dynamicSkills[k] = Fk.skills[k]~=nil
end
out.chengxiangMethod = Fk.poxi_methods.chengxiang~=nil
table.sort(out.requests)
H.leave()
return json.encode(out)
"""


def inspect(pack, mode, number):
    players = [dict(id=i, name=f"测试{i}", ai=False) for i in range(1, number + 1)]
    engine = Engine(players, pack=pack, mode=mode, seed=SEED)
    engine.advance()
    opening = json.loads(engine.lua.execute(OPENING, engine.h, mode="t"))
    opening["pack"] = pack
    opening["requests"] = list(opening["requests"])
    expected = {"role": "aaa_role_mode", "landlord": "m_1v2_mode", "duo": "m_2v2_mode","brawl": "brawl_mode"}[mode]
    opening["ready"] = (opening["mode"] == expected and number == opening["players"]
                        and bool(opening["requests"]) and not opening["over"])
    if mode == "landlord":
        opening["ready"] &= all(opening["modeSkills"][k] for k in ("m_bahu", "m_feiyang"))
    if mode == "duo":
        opening["ready"] &= opening["modeSkills"]["#m_2v2_rule&"]
    if mode == "brawl":
        opening["ready"] &= opening["modeSkills"]["#1v2_brawl&"]
        opening["ready"] &= opening["requests"].count("CustomDialog") == number
    if mode != "role":
        return opening, None
    rows = json.loads(engine.lua.execute(REGISTRY, engine.h, mode="t"))
    for row in rows:
        for key in ("skills", "missing", "relatedMissing", "declared"):
            row[key] = list(row[key])
    active = [r for r in rows if r["enabled"]]
    package_counts = {}
    for r in rows:
        counts = package_counts.setdefault(r["pack"], {"registered": 0, "eligible": 0})
        counts["registered"] += 1
        counts["eligible"] += int(r["enabled"])
    missing = [r for r in rows if r["missing"] or r["readError"]]
    unresolved = [r for r in missing if r["enabled"]]
    if pack == "tenyear":
        xushi = next((r for r in rows if r["key"] == "xushi"), None)
        opening["xushiHiddenWithSkills"] = bool(xushi and not xushi["enabled"]
                                               and {"wengua", "fuzhu"} <= set(xushi["skills"]))
        opening["ready"] &= (opening["xushiHiddenWithSkills"] and opening["chengxiangMethod"]
                            and all(opening["dynamicSkills"].values()))
        write_tsv(rows)
    return opening, {
        "registered": len(rows), "eligible": len(active),
        "resolvedNonLordSkills": len({k for r in active for k in r["skills"]}),
        "byPackage": dict(sorted(package_counts.items())),
        "eligibleWithMissingSkills": len(unresolved),
        "missingSkillKeys": sorted({k for r in unresolved for k in r["missing"]}),
        "missingGenerals": [r["key"] for r in unresolved],
        "unresolvedDeclarations": missing,
        "excludedForMissing": sorted(r["key"] for r in rows if not r["enabled"] and
                                     (r["missing"] or r["relatedMissing"] or r["readError"])),
        "eligibleWithMissingRelated": sum(bool(r["relatedMissing"]) for r in active),
        "unresolvedRelated": {r["key"]: r["relatedMissing"] for r in rows if r["relatedMissing"]},
        "eligibleSkillNames": {r["key"]: r["skills"] for r in active},
    }


def write_tsv(rows):
    def cell(value):
        text = " ".join(str(value).split())
        return "'" + text if text.startswith(("=", "+", "-", "@")) else text

    lines = ["来源包\t武将 ID\t武将名\t合并身份局可选\t声明技能 ID（含主公技）\t缺少直接引用\t缺少关联引用"]
    for r in sorted(rows, key=lambda v: (v["pack"], v["key"])):
        cells = (r["pack"], r["key"], r["label"], "是" if r["enabled"] else "否",
                 ", ".join(r["declared"]), ", ".join(r["missing"]), ", ".join(r["relatedMissing"]))
        lines.append("\t".join(map(cell, cells)))
    output = ROOT / "evidence" / "roster.tsv"
    output.parent.mkdir(exist_ok=True)
    output.write_text("\n".join(lines) + "\n", encoding="utf-8-sig")


def main():
    revisions = {p.stem: metadata["revision"] for p in sorted((ROOT / "vendor").glob("*.json"))
                 if "revision" in (metadata := json.loads(p.read_text(encoding="utf-8")))}
    data = {"seed": SEED, "revisions": revisions, "openings": [], "rosters": {}}
    for pack, mode, number in (
        ("standard", "role", 4), ("tenyear", "role", 4),
        ("standard", "landlord", 3), ("standard", "duo", 4), ("standard", "brawl", 3),
    ):
        opening, roster = inspect(pack, mode, number)
        gc.collect()
        data["openings"].append(opening)
        print(json.dumps(opening, ensure_ascii=False), flush=True)
        if roster:
            data["rosters"][pack] = roster
            print(json.dumps({k: v for k, v in roster.items() if k not in
                              {"eligibleSkillNames", "unresolvedDeclarations", "unresolvedRelated", "excludedForMissing"}},
                             ensure_ascii=False), flush=True)
    data["pass"] = (all(o["ready"] for o in data["openings"]) and
                    all(r["eligible"] > 0 and r["eligibleWithMissingSkills"] == 0
                        and r["eligibleWithMissingRelated"] == 0
                        for r in data["rosters"].values()))
    output = ROOT / "evidence" / "roster-test.json"
    output.parent.mkdir(exist_ok=True)
    output.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if not data["pass"]:
        raise SystemExit("Missing enabled skills or mode opening. See evidence/roster-test.json.")


if __name__ == "__main__":
    main()
