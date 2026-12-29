# SPDX-License-Identifier: GPL-3.0-or-later
"""Validate the offline FreeKill name index or rebuild from local Git tree metadata.

No source media, external URLs, checkout, credential or object downloads are used.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "web/free-resources.json"
VERSION = "free-resources/2026-12-29.2"
UPSTREAM = "https://github.com/Qsgs-Fans/FreeKill.git"
FREEKILL = "90a199780781b774025c07bf9446c6a127375f71"  # v0.5.27
LEGACY_SHA256 = "a7644840aa94f789526814e5545078f3e059c3c728ee0c665476b3df83d1b3c3"
BUNDLE_SHA256 = "8dcd2ccb4116a8f6fc179c4c843b95daf682334860ce045f62a3b64f513266ce"
SOURCES = {
    "tenyear": ("8a881b9ee3c622170be4c1b98fd511731ebc21a1",
                {"image": 651, "skill": 2411, "death": 584}),
    "mobile": ("2f21f423486d155b83ab0dcc1de2e6400f1ff6da",
               {"image": 439, "skill": 1989, "death": 377, "card": 6, "win": 58}),
    "freekill": (FREEKILL, {"image": 395, "card": 3, "system": 13}),
    "standard": (FREEKILL, {"image": 29, "skill": 122, "death": 25}),
    "standard_cards": (FREEKILL, {"image": 382, "card": 41}),
    "maneuvering": (FREEKILL, {"image": 202, "card": 17}),
}
LEGACY = ("tenyear", "mobile")
SYSTEM = {"chain", "draw", "losehp", "losemaxhp", "recast"} | {
    element + "_damage" + suffix
    for element in ("fire", "ice", "normal", "thunder") for suffix in ("", "2")
}
COMMON = {"armor", "horse", "weapon"}
TYPES = {
    "image/generals": "general:",
    "image/generals/dual": "dual:",
    "image/generals/avatar": "avatar:",
    "image/card": "card:",
    "image/card/equipicon": "equip:",
    "image/card/delayedtrick": "judge:",
    "image/card/suit": "suit:",
    "image/kingdom": "kingdom:",
    "image/personalmark/qianlong": "mark:qianlong/",
    "image/photo/back": "photo:",
    "image/photo/death": "death:",
    "image/photo/role": "role:",
    "image/photo/magatama": "hp:",
    "image/photo/skill": "status:",
    "image/photo/state": "state:",
    "image/mark": "mark:",
    "audio/skill": "audio:skill/",
    "audio/death": "audio:death/",
    "audio/win": "audio:win/",
    "audio/card": "audio:card/",
    "audio/card/male": "audio:card/male/",
    "audio/card/female": "audio:card/female/",
}
SPECIAL = {
    "background": "lobby", "gamebg": "game", "card/card-back": "back",
    "card/unknown": "unknown", "card/chosen": "chosen", "card/general/border": "border",
    "card/general/card-back": "generalback", "photo/chain": "chain", "photo/handcard": "hand",
    "photo/faceturned": "turned", "photo/owner": "owner", "photo/ready": "ready",
    "photo/notready": "notready", "photo/equipbg": "equipbg", "photo/disable": "disable",
    "photo/control/timebar": "timebar", "photo/control/timebar_bg": "timebarbg",
}


def require(ok, why):
    if not ok:
        raise ValueError(why)


def prefix(source):
    return "" if source in (*LEGACY, "freekill") else "packages/" + source + "/"


def indexed(path, source="freekill"):
    """Return exactly the supported pack.js / voice.js key for this pinned path."""
    start = prefix(source)
    if not path.startswith(start):
        return None
    local = path[len(start):].lower()
    if (not re.fullmatch(r"[a-z0-9_#@&.+!/\-]{1,380}", local) or
            any(not p or p.startswith(".") or len(p) > 128 for p in local.split("/")) or
            re.search(r"bgm|music|soundtrack|theme|logo|branding|trademark", local)):
        return None
    folder, _, name = local.rpartition("/")
    file = PurePosixPath(name)
    stem = file.stem
    if local.startswith("audio/"):
        if file.suffix != ".mp3" or not re.fullmatch(r"[a-z0-9_+\-]+", stem):
            return None
        if folder == "audio/system" and stem in SYSTEM and source == "freekill":
            return "audio:system/" + stem
        if folder == "audio/card/common" and stem in COMMON and source == "freekill":
            return "audio:card/common/" + stem
        return TYPES[folder] + stem if folder in TYPES else None
    if not local.startswith("image/") or file.suffix not in {".png", ".jpg", ".jpeg", ".webp"}:
        return None
    rel = local[len("image/"):-len(file.suffix)]
    if rel in SPECIAL:
        return "ui:" + SPECIAL[rel]
    if folder == "image/card/general":
        return ("kingdom:" if stem.endswith("-magatama") else "frame:") + stem
    if folder in {"image/card/number/black", "image/card/number/red"}:
        return "number:" + rel.removeprefix("card/number/")
    if folder in {"image/button/skill", "image/button/skill/active", "image/button/skill/prelight"}:
        return "button:" + rel.removeprefix("button/skill/")
    if rel.startswith("anim/") and len(rel.split("/")) in (3, 4):
        return "anim:" + rel.removeprefix("anim/")
    return TYPES[folder] + stem if folder in TYPES else None


def lock(key):
    if key not in LEGACY:
        return {"origin": UPSTREAM, "revision": FREEKILL}
    meta = json.loads((ROOT / "vendor" / (key + ".json")).read_text("utf8"))
    require(meta["origin"] == f"https://gitee.com/qsgs-fans/{key}.git", "Source changed")
    require(meta["revision"] == SOURCES[key][0], "Unexpected revision")
    return {"origin": meta["origin"], "revision": meta["revision"]}


def allowed_paths(key):
    root = prefix(key)
    if key == "freekill":
        return (["image"] + ["audio/system/" + name + ".mp3" for name in sorted(SYSTEM)] +
                ["audio/card/common/" + name + ".mp3" for name in sorted(COMMON)])
    kinds = ("image", "audio/skill", "audio/death", "audio/win", "audio/card")
    return [root + p for p in kinds if p.split("/")[-1] in SOURCES[key][1]]


def tree(key):
    source = lock(key)
    directory = ROOT / ".local" / (key if key in LEGACY else "freekill-index")
    require(directory.resolve() == directory and directory.is_dir(), "Missing or linked local tree")
    # Only read metadata for the exact commit. --no-lazy-fetch forbids object downloads.
    raw = subprocess.check_output([
        "git", "--no-lazy-fetch", "-c", "safe.directory=" + directory.as_posix(),
        "-C", str(directory), "ls-tree", "-rz", source["revision"], "--", *allowed_paths(key)
    ], timeout=15)
    entries = []
    for row in raw.split(b"\0"):
        if not row:
            continue
        meta, path = row.decode("utf-8").split("\t", 1)
        mode, obj, blob = meta.split()
        if mode not in ("100644", "100755") or obj != "blob":
            continue
        kind = indexed(path, key)
        if kind:
            entries.append({"key": kind, "path": path, "blob": blob})
    return {**source, "counts": SOURCES[key][1], "entries": entries}


def encode(data):
    return (json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n").encode()


def check(index):
    require(set(index) == {"version", "sources"} and index["version"] == VERSION, "Wrong version")
    require(set(index["sources"]) == set(SOURCES), "Source list changed")
    legacy = {"version": "free-resources/2026-12-29.1",
              "sources": {name: index["sources"][name] for name in LEGACY}}
    require(hashlib.sha256(encode(legacy)).hexdigest() == LEGACY_SHA256, "Original 6515 entries differ")
    report = dict(images=0, framePaths=0, audioReferences=0, sources={})
    for key, value in index["sources"].items():
        require(set(value) == {"origin", "revision", "counts", "entries"}, "Bad metadata")
        require({k: value[k] for k in ("origin", "revision")} == lock(key), "Source mismatch")
        counts, paths = Counter(), set()
        for row in value["entries"]:
            require(set(row) == {"path", "blob", "key"}, "Extra fields")
            path, name = row["path"], row["key"]
            require(indexed(path, key) == name and name, "Unknown path or key: " + path)
            require(path not in paths and re.fullmatch(r"[0-9a-f]{40}", row["blob"]), "Duplicate or bad ID")
            paths.add(path)
            counts[name.split("/")[0][6:] if name.startswith("audio:") else "image"] += 1
            report["framePaths"] += name.startswith("anim:")
        require(dict(counts) == value["counts"] == SOURCES[key][1], f"{key} counts: {counts}")
        report["sources"][key] = dict(counts)
        report["images"] += counts["image"]
        report["audioReferences"] += len(paths) - counts["image"]
    return report


def main():
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--from-git", action="store_true", help="Rebuild the verified name index")
    mode.add_argument("--verify-git", action="store_true", help="Cross-check local tree metadata only")
    args = parser.parse_args()
    if args.from_git or args.verify_git:
        data = {"version": VERSION, "sources": {k: tree(k) for k in SOURCES}}
        result = check(data)
        raw = encode(data)
    else:
        raw = OUTPUT.read_bytes()
        result = check(json.loads(raw))
    digest = hashlib.sha256(raw).hexdigest()
    require(digest == BUNDLE_SHA256, "Index digest mismatch")
    if args.verify_git:
        require(OUTPUT.read_bytes() == raw, "Local index differs from pinned Git trees: " + digest)
    elif args.from_git:
        OUTPUT.write_bytes(raw)
    print(json.dumps(dict(**result, entries=result["images"] + result["audioReferences"],
                          bytes=len(raw), sha256=digest)))


if __name__ == "__main__":
    main()
