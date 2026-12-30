# SPDX-License-Identifier: GPL-3.0-or-later
"""Offline integrity audit. Run from the project root with or without a release ZIP."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import stat
import re
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PINS = {
    "freekill-core": "61969e9ea932a208682e722b042190176641ef7d",
    "utility": "eb79e51e5c597d37f1650de5b3ef78aa11ddf888",
    "gamemode": "e1fcc5570973d81077576591046858758fbb7b65",
    "tenyear": "8a881b9ee3c622170be4c1b98fd511731ebc21a1",
    "SP": "197491d683712336444cd5b76c8f09865e6934c9",
    "mobile": "2f21f423486d155b83ab0dcc1de2e6400f1ff6da",
    "ol": "619c63889cae7033ef752e4c95e356da16f439f9",
    "shzl": "20e0628108ab1a4f17f8f8b7694b5e36e8a01af5",
    "standard_ex": "23220132669228bc6a42d8b9ecc1753e3671d42e",
    "yj": "f704d22aea70558d247ad57bf28e96bb33dcf8ce",
}
EXCLUDED = {
    ".git", ".local", ".venv", "node_modules", "__pycache__", ".pytest_cache",
    ".env", ".npmrc", "cookies", "storage-state.json", "storagestate.json",
}
DISALLOWED = {
    ".mp3", ".ogg", ".opus", ".flac", ".m4a", ".wav", ".mid", ".midi", ".aac",
    ".wma", ".mp4", ".mkv", ".webm", ".mov", ".avi", ".zip", ".7z", ".rar",
    ".exe", ".dll", ".pyd", ".pyc", ".whl", ".dylib", ".so", ".log", ".env",
    ".db", ".sqlite", ".sqlite3", ".har", ".pfx", ".pem", ".key",
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


# Compare the lock to the wheel hashes published for these exact releases.
WIN_WHEELS = {
    "lupa==2.9": {"401b21bf9fe9ffb8f2a2f071b9c6495a68e956be4fea2fb643d496a1f740f612"},
    "websockets==17.1": {
        "2a4dc6ef83f4559e0d05f313a375cb38f63c986096a9da99fe94fdd779d313e5",
        "f221081107b8c48184d99f7019604486376e7ef826037e70aad6b02540732c23",
    },
}


def check_lock(blob):
    found = {}
    for line in blob.decode("utf-8-sig").splitlines():
        content = line.partition("#")[0].strip()
        if not content:
            continue
        name, *digests = content.split()
        require(name not in found and digests and all(x.startswith("--hash=sha256:") for x in digests),
                "Unexpected requirement format")
        found[name] = {x.removeprefix("--hash=sha256:") for x in digests}
    require(found == WIN_WHEELS, "Windows wheel lock does not match audited files")


def check_reports(entries):
    # Do not print the offending content. Keep credentials out of error reports.
    path_pattern = re.compile(rb"(?i)\b[a-z]:[\\/]|[\\/](?:users|home)[\\/]")
    field_pattern = re.compile(rb'(?i)"(?:token|session|password|cookie|authorization|secret|api_key|private_key)"\s*:')
    for name, body in entries:
        require(not path_pattern.search(body), "Unexpected machine path in " + name)
        require(not field_pattern.search(body), "Unexpected private report field in " + name)


def pathcheck(name):
    parts = name.rstrip("/").split("/")
    require("\\" not in name and ":" not in name, "Unexpected path syntax")
    require(all(p and p not in {".", ".."} and p == p.rstrip(" .") for p in parts),
            "Unsafe relative path")
    require(all(p.lower() not in EXCLUDED and not p.lower().startswith(".env.") for p in parts),
            "Cache or private file present")
    if name in {"web/table-foley.mp3","MoonlitMeeple/web/table-foley.mp3"}:
        return  # Its exact public Foley hash is checked in check_sources below.
    require(PurePosixPath(name).suffix.lower() not in DISALLOWED, "Unexpected binary or media file")


REVIEWED = {
    "web/table-foley.mp3":"928c2f8764a1c6cff25fdcbd5ab38857fee257e151cd5a53e040a50403430a8e",
    "requirements-linux.lock":"36bd8b0d39416493390d3b22b46fdc3b869513bd90bb3690280a3062018b22f5",
    "docs/showcase.png":"6a6fb1609ab8a8d8e8e91f8993b9eb315679065488c42c3aa07c8cecc26f1633",
    "docs/adwaita-manifest.json":"8177ba00e695cb945939fac518a4480420097f2f6396472c27a2152ccddafadd",
    "docs/mobile-modules.json":"ab65b2d893a3de662be53011ca2f5d2f2278d3dea685b2b51d71df7adf0fc7d8",
    "web/free-resources.json":"8dcd2ccb4116a8f6fc179c4c843b95daf682334860ce045f62a3b64f513266ce",
    "server/_chess/__init__.py":"1fde6a8e932508d14b31f6a584497b49c2969fc3c7cdc675347f819f0d667a5b",
    "server/_chess/LICENSE.txt":"8ceb4b9ee5adedde47b31e975c1d90c73ad27b6b165a1dcd80c7c545eb65b903",
    "web/rivers.jpg":"de36bf6b21dae745a27d927eac9b1445b1c3338333ddfb0d28d7b07c49424c63",
    "web/crokinole.jpg":"d1a0a613c97cc2019b55b168ca9a9edc9b24aafcc884d6d1ecd2a918d65901a0",
}

def check_sources(read, vendor_names):
    for name,digest in REVIEWED.items():
        require(hashlib.sha256(read(name)).hexdigest()==digest, "Reviewed file differs "+name)
    icons=json.loads(read("docs/adwaita-manifest.json"))
    require(len(icons['icons'])==16 and len(icons['notices'])==4,"Icon declaration incomplete")
    for group in ['icons','notices']:
        for item in icons[group]:
            name=item['file']
            path='web/'+name if group=='icons' else 'docs/adwaita-'+name+'.txt'
            require(hashlib.sha256(read(path)).hexdigest()==item['sha256'], "Different icon file "+name)
            if group=='icons':
                require(item['gitBlob']==item['freeKillBlob'] and not item['modified'],"Different icon blob")
    mobile=json.loads(read("docs/mobile-modules.json"))
    additions={}
    for item in mobile['groups'].values():
        repo=item['repository']
        require(PINS.get(repo)==item['revision'],"Mobile revision mismatch")
        for rel,oid in item['files'].items():
            require(rel.endswith(".lua") and re.fullmatch(r"[0-9a-f]{40}",oid),"Bad mobile dependency")
            target=additions.setdefault(repo,{})
            require(target.get(rel,oid)==oid,"Mobile dependency collision")
            target[rel]=oid
    require(sum(map(len,additions.values()))==320,"Incomplete mobile manifest")
    dependency_index = json.loads(read("docs/tenyear-dependencies.json"))
    dynamic = json.loads(read("docs/dynamic-deps.json"))
    require(dynamic["source"] == {key: PINS[key] for key in ("tenyear", "freekill-core")},
            "Dynamic dependency sources have changed")
    require(set(dynamic["repositories"]) <= set(dependency_index["repositories"]),
            "Unexpected dynamic source repository")
    expected = set()
    counts = {}
    for pkg, revision in PINS.items():
        index_name = f"vendor/{pkg}.json"
        metadata = json.loads(read(index_name))
        require(metadata["revision"] == revision, "Unexpected revision for " + pkg)
        require(metadata["origin"] == f"https://gitee.com/qsgs-fans/{pkg}.git",
                "Unexpected source for " + pkg)
        entries = metadata["files"]
        for rel,oid in additions.get(pkg,{}).items():
            require(entries.get(rel)==oid,"Required mobile source missing from "+pkg)
        if pkg in dependency_index["repositories"]:
            snapshot = dependency_index["repositories"][pkg]
            require(snapshot["revision"] == revision, "Dependency audit has drifted for " + pkg)
            allowed = {k: v["blob"] for k, v in snapshot["files"].items()}
            allowed.update({v["path"]: v["blob"] for v in dependency_index.get("alternatives", [])
                            if v["repo"] == pkg})
            allowed["LICENSE"] = snapshot["licenseBlob"]
            if pkg in dynamic["repositories"]:
                extra = dynamic["repositories"][pkg]
                require(extra["revision"] == revision and extra["origin"] == metadata["origin"]
                        and extra["licenseBlob"] == snapshot["licenseBlob"],
                        "Dynamic dependency metadata has drifted for " + pkg)
                for rel, data in extra["files"].items():
                    require(rel not in allowed or allowed[rel] == data["blob"],
                            "Conflicting dependency " + rel)
                    allowed[rel] = data["blob"]
            for rel,oid in additions.get(pkg,{}).items():
                require(allowed.get(rel,oid)==oid,"Conflicting mobile dependency "+rel)
                allowed[rel]=oid
            require(allowed == entries, "Unexpected dependency contents for " + pkg)
        require("LICENSE" in entries, "Missing license for " + pkg)
        count = 0
        for rel, oid in entries.items():
            pathcheck(rel)
            require(rel.endswith(".lua") or PurePosixPath(rel).name in {"README.md", "COPYING", "LICENSE"},
                    "Unexpected upstream asset")
            name = f"vendor/packages/{pkg}/{rel}"
            expected.add(name)
            blob = read(name)
            require(len(blob) <= 1_000_000 and b"\x00" not in blob, "Unexpected upstream binary")
            git_header = ("blob " + str(len(blob)) + "\0").encode("ascii")
            actual = hashlib.sha1(git_header + blob, usedforsecurity=False).hexdigest()
            require(actual == oid, "Git object mismatch for " + name)
            if rel == "LICENSE":
                require(b"GNU GENERAL PUBLIC LICENSE" in blob[:100] and b"Version 3" in blob[:160],
                        "Unexpected upstream license for " + pkg)
            count += int(rel.endswith(".lua"))
        counts[pkg] = {"files": len(entries), "lua": count}
    require(expected == vendor_names, "Vendor package contents differ from their manifests")
    return counts


def check_workspace():
    check_lock((ROOT / "requirements-win.lock").read_bytes())
    check_reports((p.name, p.read_bytes()) for p in (ROOT / "evidence").glob("*")
                  if p.is_file() and not p.is_symlink() and p.suffix.lower() in {".json", ".tsv", ".md"})
    check_reports((p.name, p.read_bytes()) for p in (ROOT / "proof").glob("*.json")
                  if p.is_file() and not p.is_symlink() and not p.name.startswith("debug"))
    directory = ROOT / "vendor" / "packages"
    files = {p.relative_to(ROOT).as_posix() for p in directory.rglob("*") if p.is_file()}

    def read(name):
        path = ROOT / name
        icon = re.fullmatch(r"web/[a-z-]+-symbolic[.]svg|docs/adwaita-(?:COPYING(?:_LGPL|_CCBYSA3)?|AUTHORS)[.]txt",name)
        require(((name in REVIEWED or icon) and path.resolve()==path and path.is_relative_to(ROOT)) or
                path.resolve().is_relative_to(ROOT / "vendor") or
                path.resolve() in {ROOT / "docs" / "tenyear-dependencies.json",
                                   ROOT / "docs" / "dynamic-deps.json"}, "Link outside audit scope")
        return path.read_bytes()

    return {"source": "workspace", "packages": check_sources(read, files)}


def check_archive(path):
    require(path.is_file() and path.suffix.lower() == ".zip", "Expected a release .zip")
    require(path.stat().st_size < 128 * 1024 * 1024, "Unexpected archive size")
    with zipfile.ZipFile(path) as archive:
        infos = archive.infolist()
        require(0 < len(infos) <= 20000, "Unexpected entry count")
        total = sum(i.file_size for i in infos)
        require(total < 192 * 1024 * 1024, "Unexpected uncompressed size")
        canonical = set()
        for i in infos:
            pathcheck(i.filename)
            require(not stat.S_ISLNK(i.external_attr >> 16), "Symlink in release")
            require(not (i.flag_bits & 1), "Encrypted entry cannot be verified")
            key = i.filename.rstrip("/").casefold()
            require(key not in canonical, "Duplicate entry or Windows filename collision")
            canonical.add(key)
        names = [i.filename for i in infos if not i.is_dir()]
        prefix = ""
        if "README.md" not in names:
            folder = {n.split("/", 1)[0] for n in names}
            require(len(folder) == 1, "Expected one project root")
            prefix = next(iter(folder)) + "/"
        files = {n.removeprefix(prefix) for n in names}
        must_have = {"README.md", "LICENSE", "web/index.html", "docs/safety.md",
                     "tests/browser.mjs", "tests/protocol.mjs", "tests/local.mjs",
                     "tools/sources.py", "requirements-win.lock", "tests/bundle.py",
                     "tests/roster.py", "start.py", "start.cmd", "stop.cmd", "import-art.cmd",
                     "server/art_catalog.py", "server/art_image.py", "server/local_art.py",
                     "server/local_voice.py", "server/local_fonts.py", "server/private_socket.py",
                     "import-pack.cmd", "tools/local_media.py", "tools/private_pack.py",
                     "tests/test_private_pack.py", "tests/test_private_socket.py", "tests/ssh_probe.py",
                     "tests/test_local_media.py", "tests/test_local_fonts.py", "tests/test_local_voice.py",
                     "tests/media_performance.mjs", "tests/media_ui.mjs", "tests/media_decode.mjs",
                     "tests/clip-cache.mjs", "tests/mobile-effects.mjs", "web/clip-cache.js", "web/local-fonts.js",
                     "web/music.js", "web/music.css", "web/mobile-effects.js", "web/mobile-effects.css",
                     "web/effect-gallery.js", "web/effect-gallery.css", "docs/media-cache.md",
                     "docs/private-trial.md",
                     "tools/local_art.py", "tests/test_art_image.py", "tests/test_local_art.py",
                     "tests/local_art.mjs", "web/local-art.js", "docs/tenyear-dependencies.json",
                     "docs/dynamic-deps.json","NOTICE.md","web/portal.html","web/portal.js","server/tables.py",
                     "web/mobile-roster.js","web/rosters.js","web/rankings.json","tests/tables_protocol.mjs",
                     "proof/tables-protocol-test.json","proof/mobile-sweep-all.json","tools/mobile_sweep.py",
                     "CONTRIBUTING.md","SECURITY.md","CHANGELOG.md","requirements-linux.lock",
                     ".gitattributes",".github/PULL_REQUEST_TEMPLATE.md","server/registry.py","server/assets.py",
                     "web/games.json","web/games.js","web/audio-bridge.js","web/glyphs.css",
                     "tests/tablekit.mjs","tests/nim.mjs","proof/handheld-test.json",
                     "proof/wire-test.json","proof/bandwidth-test.json","proof/offline-test.json",
                     "web/pack.js","web/voice.js","web/effects.js","web/effects.css","web/phone.js"}|set(REVIEWED)
        must_have.update({"CHANGELOG.md", "SECURITY.md", "CONTRIBUTING.md", "docs/hosting.md",
                          "docs/rankings.md", "tools/check_game.py", "server/registry.py", "tests/light.mjs",
                          "tests/test_registry.py", "docs/coverage.md", ".github/PULL_REQUEST_TEMPLATE.md"})
        must_have.update({
            "docs/invited-hosting.md","docs/portrait-variants.md","tools/issue_invite.py",
            "server/account_gate.py","server/account_store.py","server/account_service.py","server/desktop_music.py",
            "server/room_chat.py","web/room-chat.js","web/room-chat.css","web/equipment.css","web/account.html",
            "web/account.js","web/account.css","web/account-session.js","tests/portrait-variants.mjs",
            "tests/test_account_store.py","tests/test_account_gate.py","tests/test_account_service.py",
            "tests/test_desktop_music.py","tests/test_room_chat.py","tests/test_native_audio.py",
            "tests/test_skill_actions.py","tests/skill_actions.mjs","tests/equipment.mjs",
            "tests/owner_media.mjs","tests/room_chat.mjs","tests/player_path.mjs"})
        must_have.update({
            "tools/local_agent.py","tools/example_strategy.py","server/arena.py","server/native_client.py",
            "tools/taikyoku_strategy.py","tools/taikyoku_match.py","docs/taikyoku-arena.md","tests/taikyoku-arena.mjs",
            "web/local-pair.js","web/field.css","web/court.css","web/cloud-seal.svg","web/table-foley.mp3",
            "docs/experience-review.md","docs/strategy-arena.md","docs/taikyoku-notices.txt","docs/taikyoku.md",
            "tests/taikyoku.mjs","tests/taikyoku-flow.mjs","tests/test_taikyoku.py","tests/test_taikyoku_room.py",
            "tests/test_dungeon.py","tests/test_native_duel.py","tests/connector-flow.mjs","tests/sound-policy.mjs",
            "tests/decision.mjs","tests/test_table_feedback.py","tests/test_three_tables.py","tests/entry-flow.mjs",
            "tests/test_arena.py","tests/test_local_agent.py","server/taikyoku.py","server/taikyoku_ai.py","server/taikyoku_pieces.json",
            "server/taikyoku_moves.json","server/taikyoku_setup.json","web/taikyoku.css","web/taikyoku.js","web/taikyoku-names.js"})
        private = {n for n in must_have if n.startswith(("evidence/","proof/"))}
        private.update({"proof/adapters-test.json","proof/light-test.json","proof/boards-test.json",
                        "evidence/validation.json","proof/freekill-effects.json"})
        includes_evidence = any(n.startswith(("evidence/","proof/")) for n in files)
        if includes_evidence:
            must_have.update(private)
        else:
            must_have.difference_update(private)
        for kind in ("carrom","hearts","xiangqi","spades","mahjong","poker","bridge","campaign","harbor","wetland","cribbage","nim","backgammon","shogi","euchre"):
            must_have.update({"server/"+kind+".py","web/"+kind+".js","web/"+kind+".css"})
        for name in files:
            if name.startswith("web/") and name.lower().endswith((".jpg",".jpeg",".png",".webp",".gif")):
                require(name in REVIEWED,"Unexpected raster asset "+name)
        require(must_have <= files, "Missing release files: " + ", ".join(sorted(must_have - files)))
        require(any(n.startswith("server/") and n.endswith(".py") for n in files), "Missing server")
        require(archive.testzip() is None, "Damaged ZIP entry")
        check_lock(archive.read(prefix + "requirements-win.lock"))
        check_reports((n, archive.read(prefix + n)) for n in files
                      if n.startswith(("evidence/","proof/")) and n.lower().endswith((".json", ".tsv", ".md")))
        counts = check_sources(lambda n: archive.read(prefix + n),
                               {n for n in files if n.startswith("vendor/packages/")})
    with path.open("rb") as file:
        digest = hashlib.file_digest(file, "sha256").hexdigest()
    return {"source": "release" if includes_evidence else "source-only", "files": len(names), "uncompressedBytes": total,
            "packages": counts, "sha256": digest}


if __name__ == "__main__":
    require(len(sys.argv) <= 2, "Usage: python tests/bundle.py [--report | release.zip]")
    save = sys.argv[1:] == ["--report"]
    result = check_workspace() if save or len(sys.argv) == 1 else check_archive(Path(sys.argv[1]))
    result["vendorFiles"] = sum(x["files"] for x in result["packages"].values())
    result["vendorLua"] = sum(x["lua"] for x in result["packages"].values())
    result["pass"] = True
    body = json.dumps(result, ensure_ascii=False, indent=2)
    if save:
        report = ROOT / "evidence" / "bundle-test.json"
        report.parent.mkdir(exist_ok=True)
        report.write_text(body + "\n", encoding="utf-8")
    print(body)
