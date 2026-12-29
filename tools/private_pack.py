# SPDX-License-Identifier: GPL-3.0-or-later
"""Offline transfer of explicitly installed, validated media to a private instance.

Never crawls the release ZIP, profiles, settings, archives or game history.
No network code. Only an operator with a verified destination can transport it.
"""
from collections import Counter
import argparse
import hashlib
import json
from pathlib import Path
import re
import stat
import tempfile
import zipfile
import zlib

from tools import local_media as media
from server import local_art as art, local_voice as voice, local_fonts as fonts

PRIVATE = art.DEFAULT.parent
HASH = re.compile(r"[0-9a-f]{64}")
LIMITS = {"picture": (art.MAX_FILES, art.MAX_BYTES),
          "voice": (voice.MAX_FILES, voice.MAX_BYTES), "font": (3, 40 * art.MIB)}
INDEX_LIMIT = 8 * art.MIB
ZIP_LIMIT = 1024 * art.MIB
MAX_ITEMS = sum(n for n, _ in LIMITS.values())


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def private_folder(path):
    require(path.is_absolute() and path.resolve() == path, "私有路径不可经过链接。")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(art.safe_item(path, True) and path.resolve(strict=True) == path, "目录不安全。")
    return path


def file_hash(path):
    require(path.resolve(strict=True) == path and art.safe_item(path)
            and 0 < path.stat().st_size <= ZIP_LIMIT, "请核对私有包路径与容量。")
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_record(row):
    require(isinstance(row, list) and len(row) == 5, "无效条目。")
    kind, key, relative, size, digest = row
    require(all(isinstance(v, str) for v in (kind, key, relative, digest))
            and kind in LIMITS and type(size) is int and HASH.fullmatch(digest), "无效条目标识。")
    parts = media.safe_parts(relative)
    require(parts and parts[0] in ("image", "audio", "packages", "fonts"), "无效资源路径。")
    if parts[0] == "packages":
        require(len(parts) >= 5 and parts[2] in ("image", "audio"), "只接受已核对的包内容。")
    allow = media.approved(parts, True)
    require(allow and (kind, key) == allow[:2] and allow[3].as_posix() == relative
            and 0 < size <= allow[2], "条目未在准入表中。")
    return parts


def inventory(root):
    """Bind the selected logical keys to portable names, with no source prefixes."""
    objects, rows = {}, []
    require(root.is_dir() and root.resolve(strict=True) == root and art.safe_item(root, True),
            "没有可供私有同步的本机目录。")
    for kind, lib in (("picture", art.Library), ("voice", voice.Library), ("font", fonts.Library)):
        bank = lib(root).scan()
        require(not bank.ignored.get("unreadable"), "资源目录有无法读取的项目。")
        for key, item in sorted(bank.selected.items()):
            parts = item.path.relative_to(root).parts
            require(len(parts) >= 3 and re.fullmatch(r"media-[a-f0-9]{24}", parts[0]),
                    "只转移由本项目导入器建立的安装包，未处理其他来源。")
            # Never export a user-selected directory name before the canonical tree.
            if kind == "font":
                key = "font:" + item.path.name.lower()
                parts = ("fonts", item.path.name)
            else:
                folders = [p.lower() for p in parts]
                marker = "packages" if "packages" in folders else ("image" if kind == "picture" else "audio")
                require(marker in folders, "资源缺少标准路径。")
                parts = parts[folders.index(marker):]
                parts = (marker, *parts[1:])
            row = [kind, key, "/".join(parts), item.size, item.digest]
            check_record(row)
            rows.append(row)
            objects.setdefault(item.digest, (kind, item))
    require(rows, "没有已安装素材。")
    return rows, objects


def read_object(root, kind, item):
    if kind == "picture":
        data = art.read_local(root, item.path)
    elif kind == "voice":
        data = voice.read_local(root, item.path, item.size)
    else:
        data = fonts._read(root, item.path, item.size)
    require(len(data) == item.size and hashlib.sha256(data).hexdigest() == item.digest,
            "源文件在扫描后发生变化。")
    return data


def add_item(bundle, name, data, compress=False):
    # Truncate timestamps, modes, comments, filenames and other OS metadata.
    header = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    header.create_system = 3
    header.external_attr = (stat.S_IFREG | 0o600) << 16
    method = zipfile.ZIP_DEFLATED if compress else zipfile.ZIP_STORED
    bundle.writestr(header, data, compress_type=method, compresslevel=3 if compress else None)


def summary(rows):
    sizes = {r[4]: r[3] for r in rows}
    return {**dict(Counter(r[0] for r in rows)), "unique": len(sizes),
            "contentBytes": sum(sizes.values()), "installedBytes": sum(r[3] for r in rows)}


def build(private=PRIVATE):
    root = private / "resource_pak"
    rows, objects = inventory(root)
    out = private_folder(private / "private-transfer")
    index = json.dumps({"v": 1, "items": rows}, ensure_ascii=True, separators=(",", ":")).encode()
    require(len(index) <= INDEX_LIMIT, "私有目录过大。")
    with tempfile.TemporaryDirectory(dir=out, prefix=".building-") as temp:
        draft = Path(temp) / "payload.zip"
        with zipfile.ZipFile(draft, "x") as bundle:
            add_item(bundle, "index.json", index, True)
            for digest, (kind, item) in sorted(objects.items()):
                add_item(bundle, digest, read_object(root, kind, item), kind == "font")
        digest = file_hash(draft)
        final = out / ("media-" + digest + ".zip")
        if final.exists():
            require(file_hash(final) == digest, "同名旧包内容异常。")
        else:
            draft.rename(final)
    return {**summary(rows), "sha256": digest, "zipBytes": final.stat().st_size,
            "archive": final.relative_to(private.parent).as_posix()}


def read_entry(bundle, name, limit):
    meta = bundle.getinfo(name)
    require(0 < meta.file_size <= limit and not meta.flag_bits & 1
            and meta.orig_filename == name and meta.compress_type in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
            and stat.S_IFMT(meta.external_attr >> 16) in (0, stat.S_IFREG)
            and meta.file_size <= 500 * max(1, meta.compress_size), "无效的私有包条目。")
    with bundle.open(meta) as source:
        data = source.read(limit + 1)
    require(len(data) == meta.file_size, "私有包未完整传输。")
    return data


def directory(bundle):
    items = bundle.infolist()
    require(2 <= len(items) <= MAX_ITEMS + 1 and len(items) == len(set(bundle.namelist()))
            and "index.json" in bundle.namelist(), "私有包重复或超限。")
    index = json.loads(read_entry(bundle, "index.json", INDEX_LIMIT))
    require(isinstance(index, dict) and set(index) == {"v", "items"} and index["v"] == 1
            and isinstance(index["items"], list) and 1 <= len(index["items"]) <= MAX_ITEMS, "未知清单版本。")
    files, keys, counts, sizes = set(), set(), Counter(), Counter()
    for row in index["items"]:
        check_record(row)
        kind, key, rel, size, digest = row
        counts[kind] += 1
        sizes[kind] += size
        require(rel.casefold() not in files and key not in keys, "存在歧义路径或重复键。")
        require(counts[kind] <= LIMITS[kind][0] and sizes[kind] <= LIMITS[kind][1], "资源超过运行上限。")
        files.add(rel.casefold())
        keys.add(key)
    require(set(bundle.namelist()) == {"index.json"} | {r[4] for r in index["items"]},
            "包内有缺失或额外文件。")
    return index["items"]


def restore(digest, private=PRIVATE):
    """Publish one verified, immutable generation. Never update a running mount."""
    require(isinstance(digest, str) and HASH.fullmatch(digest), "需要来源端的 SHA-256。")
    archive = private / "private-transfer" / ("media-" + digest + ".zip")
    require(file_hash(archive) == digest, "完整包哈希不一致，拒绝安装。")
    base = private_folder(private / "private-packs")
    final = base / digest
    with zipfile.ZipFile(archive) as bundle:
        rows = directory(bundle)
        if final.exists():
            require(inventory(final)[0] == rows, "旧版本存在且内容不同，已保留。")
        else:
            with tempfile.TemporaryDirectory(dir=base, prefix=".restore-") as temp:
                stage = private_folder(Path(temp) / "snapshot")
                layer = private_folder(stage / ("media-" + digest[:24]))
                for _, _, relative, size, key in rows:
                    data = read_entry(bundle, key, size)
                    require(len(data) == size and hashlib.sha256(data).hexdigest() == key,
                            "文件摘要不匹配。")
                    path = layer / relative
                    require(path.is_relative_to(layer) and path.resolve() == path, "路径不安全。")
                    path.parent.mkdir(parents=True, exist_ok=True)
                    with path.open("xb") as output:
                        output.write(data)
                # Re-run the actual game validators, including pixels, voice
                # duration and font structure, before exposing a new snapshot.
                require(inventory(stage)[0] == rows, "游戏服务重新核对后发现内容不一致。")
                require(not final.exists() and final.resolve() == final, "目标已被占用。")
                stage.rename(final)
    return {**summary(rows), "sha256": digest, "packDir": final.relative_to(private.parent).as_posix()}


def main():
    parser = argparse.ArgumentParser(description="仅准备或恢复私人实例的素材，不连接网络。")
    parser.add_argument("command", choices=("build", "restore"))
    parser.add_argument("sha256", nargs="?")
    args = parser.parse_args()
    if (args.command == "restore") != bool(args.sha256):
        parser.error("build 不需要参数，restore 必须提供来源端的完整 SHA-256。")
    try:
        result = build() if args.command == "build" else restore(args.sha256)
    except (OSError, ValueError, RuntimeError, OverflowError, zipfile.BadZipFile, zlib.error, EOFError) as error:
        parser.error(str(error))
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
