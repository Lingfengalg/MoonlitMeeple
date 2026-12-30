# SPDX-License-Identifier: GPL-3.0-or-later
"""Resolve FreeKill internal names without evaluating extension code."""
from collections import defaultdict
from functools import lru_cache
import json
from pathlib import Path
import re
import unicodedata

from tools.pack_index import indexed

WEB = Path(__file__).resolve().parents[1] / "web"
EXTENSIONS = {"mobile", "tenyear", "standard", "standard_cards", "maneuvering"}
BLOCKED = {"audio", "sound", "sounds", "music", "voice", "voices", "sfx",
           "bgm", "bgms", "scripts", "script", "node_modules", "fonts", "__macosx"}
SUFFIXES = {".jpg", ".png", ".jpeg", ".webp"}
LANGUAGE = re.compile(r"(?:zh(?:[-_](?:cn|tw|hk|hans|hant))?|en(?:[-_]us)?|ja(?:[-_]jp)?|ko(?:[-_]kr)?)")
DIRECT = {
    "generals": "general", "general": "general", "generals/dual": "dual",
    "avatar": "avatar", "avatars": "avatar", "generals/avatar": "avatar",
    "general/avatar": "avatar", "cards": "card", "card": "card",
    "skills": "skill", "skill": "skill", "skill/icon": "skill",
    "skills/icon": "skill", "skillicon": "skill", "king": "kingdom",
    "kingdom": "kingdom", "equipicon": "equip", "delayedtrick": "judge",
    "suit": "suit", "role": "role", "death": "death", "magatama": "hp",
    "state": "state", "mark": "mark",
}


def normal(value):
    return unicodedata.normalize("NFC", value).lower()


def _read_export(name):
    raw = (WEB / name).read_text(encoding="utf-8").split("export default ", 1)[1]
    return json.loads(raw.strip().removesuffix(";"))


@lru_cache(maxsize=1)
def catalog():
    base = _read_export("roster.js")
    extra = _read_export("mobile-roster.js")
    index = json.loads((WEB / "free-resources.json").read_bytes())
    owners, by_name, blobs, sources = {}, defaultdict(set), defaultdict(set), defaultdict(set)
    keys = set()
    for source, info in index["sources"].items():
        for entry in info["entries"]:
            key = entry["key"]
            if key.startswith("audio:"):
                continue
            keys.add(key)
            blobs[key].add(entry["blob"])
            sources[key].add(source)
    heroes = base["generals"] + extra["generals"]
    groups = {"standard": [], "tenyear": [], "mobile": [], "fusion": []}
    subpacks = defaultdict(list)
    skills = set()
    labels = {}
    cards = []
    for kind, rows in (("general", heroes), ("card", base["cards"])):
        for row in rows:
            name = normal(row["key"])
            pack = row["pack"]
            pkg = "mobile" if pack in extra["packs"] else "tenyear" if pack.startswith("tenyear_") else pack
            key = kind + ":" + name
            labels[key] = [row["name"], pack]
            if kind == "general":
                subpacks[pack].append(key)
                for pool in groups:
                    if pkg in {"standard", pool} or pool == "fusion":
                        groups[pool].append(key)
                for skill in row["skills"]:
                    skill_key = "skill:" + normal(skill["key"])
                    skills.add(skill_key)
                    labels.setdefault(skill_key, [skill["name"], pack])
                    keys.add(skill_key)
                    by_name["skill:" + normal(skill["name"])].add(skill_key)
                for prefix in ("avatar:", "dual:"):
                    keys.add(prefix + name)
                    owners[prefix + name] = pkg
            else:
                cards.append(key)
            keys.add(key)
            owners[key] = pkg
            by_name[kind + ":" + normal(row["name"])].add(key)
    for key, packages in sources.items():
        if key not in owners and len(packages) == 1:
            owners[key] = next(iter(packages))
    aliases = {k: next(iter(v)) if len(v) == 1 else "" for k, v in by_name.items()}
    return dict(keys=keys, aliases=aliases, owners=owners, blobs=blobs, groups=groups,
                subpacks=dict(subpacks), skills=sorted(skills), cards=cards,
                versions={k: v["revision"] for k, v in index["sources"].items()},
                version=index["version"], labels=labels)


# Exact user-supplied UI pieces. No package script, URL or directory wildcard.
DESK_SKINS = {
    "selfarea/choice-button": "take",
    "selfarea/choice-button-gray": "take-muted",
    "selfarea/choice-button-end": "pass",
    "selfarea/choice-button-end-gray": "pass-muted",
    "selfarea/self-equip-slot": "slot",
    "selfarea/self-equip-item": "fitted",
    "selfarea/dashboard-equip": "kit",
    "photo/frame/self/bronze": "seat",
    "photo/frame/others/bronze": "guest",
    "system/topbg": "head",
    "popup/skill-bg": "skill-name",
}


def classify(parts):
    """Return an exact public asset key, precedence and locale, or a rejection reason."""
    names = [normal(s) for s in parts]
    if any(s in BLOCKED for s in names):
        return "excluded"
    pos = max((i for i, s in enumerate(names) if s in {"image", "images"}), default=-1)
    # Skin packs sometimes omit 'image' and start directly with a known directory.
    if pos < 0:
        begin = next((i for i, s in enumerate(names[:-1]) if s in DIRECT or
                      s in {"anim", "photo", "button", "personalmark"}), None)
        if begin is None:
            return "layout"
        pos = begin - 1
    after = names[pos + 1:]
    root = names[:pos + 1]
    langs = [s for s in root if LANGUAGE.fullmatch(s)]
    if len(after) > 2 and LANGUAGE.fullmatch(after[0]):
        langs.append(after.pop(0))
    locale = langs[-1].replace("_", "-") if langs else "neutral"
    language_rank = 0 if not langs else 1 if locale in {"zh", "zh-cn", "zh-hans"} else 2
    if len(after) < 1:
        return "layout"
    directory = "/".join(after[:-1])
    name = after[-1].rsplit(".", 1)[0]
    # One separately named, same-person portrait from a user-owned OL pack.
    # This is not a new general, a roster hit or an alias for a tenyear ID.
    if (root[-3:] == ["packages", "ol", "image"] and
            after == ["generals", "weiguan.jpg"]):
        return ("general:weiguan", ("resource_pak" not in root, language_rank, False), locale)
    # User-supplied QSGS UI package. Each slot has a distinct key so native
    # button states cannot masquerade as per-skill artwork or as voice assets.
    if "lunarltk-qsgs-ui" in root and after[-1].endswith(".png"):
        rank = ("resource_pak" not in root, language_rank, False)
        component = DESK_SKINS.get(directory + "/" + name)
        if component:
            return ("desk:" + component, rank, locale)
        if directory == "photo/kingdom/icon" and name in {
                "god", "jin", "qun", "shu", "unknown", "wei", "west", "wild", "wu"}:
            return ("kingdom:" + name, rank, locale)
        if (re.fullmatch(r"selfarea/skill/(normal|compulsory|frequent|limited|wake|switch)", directory)
                and re.fullmatch(r"[12]-(normal|hover|disabled|down|down-hover)", name)):
            return ("skillbtn:" + after[-2] + "/" + name, rank, locale)
        if directory == "mark" and name in {"@limit-used", "@limit", "@quest-used", "@quest",
                                             "@switch-yin", "@switch", "@wake"}:
            return ("skillmark:" + name[1:], rank, locale)
    # The player-supplied mobile_effect add-on puts its layers directly under image/.
    # Accept only the six named static PNG collections, never QML or arbitrary paths.
    if ("mobile_effect" in root and directory in {"combo", "heal", "mvp", "rampage", "rescue", "violence"}
            and re.fullmatch(r"[a-z0-9_-]{1,72}\.png", after[-1])):
        return ("mobilefx:" + directory + "/" + name, ("resource_pak" not in root, language_rank, False), locale)
    if (directory in {"anim/fire_damage", "anim/thunder_damage"}
            and re.fullmatch(r"[0-9]{1,2}\.png", after[-1])):
        return ("anim:" + directory[5:] + "/" + name, ("resource_pak" not in root, language_rank, False), locale)
    key = indexed("image/" + "/".join(after))
    if not key and directory in DIRECT:
        key = DIRECT[directory] + ":" + name
    info = catalog()
    if key and key not in info["keys"]:
        key = info["aliases"].get(key, key)
        if not key:
            return "ambiguous"
    if key not in info["keys"]:
        return "unknown"
    parent = next((s for s in reversed(root) if s in EXTENSIONS), "")
    owner = info["owners"].get(key, "")
    if key.startswith(("general:", "avatar:", "dual:")) and parent and owner and parent != owner:
        return "wrong-extension"
    # A named skin overlay may override the base pack. Locale and ID still win
    # over arbitrary file order. An unrelated variant is never a substitute.
    overlay = "resource_pak" in root
    return (key, (not overlay, language_rank, bool(owner and owner != parent)), locale)


def totals(found):
    """Never count avatars, generic replacements or index-only paths as portraits."""
    info = catalog()
    def measures(keys):
        hits = [key for key in keys if key in found]
        return {"matched": len(hits), "total": len(keys),
                "upstream": sum(key in info["blobs"] for key in keys),
                "missing": [key for key in keys if key not in found]}
    def pools(keys):
        result = measures(keys)
        result["avatarOnly"] = sum("avatar:" + k[8:] in found for k in result["missing"])
        result["fallback"] = len(result["missing"]) - result["avatarOnly"]
        return result
    return {"pools": {p: pools(v) for p, v in info["groups"].items()},
            "extensions": {p: pools(v) for p, v in info["subpacks"].items()},
            "cards": measures(info["cards"]), "skills": measures(info["skills"])}
