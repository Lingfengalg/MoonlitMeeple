# SPDX-License-Identifier: GPL-3.0-or-later
"""Install only locally supplied, validated FreeKill media into the private mount."""
import argparse
from collections import Counter
import hashlib
import os
from pathlib import Path
import re
import stat
import tempfile
import zipfile
import zlib

from server import local_art as art, local_voice as voice, local_fonts as fonts
from server.art_catalog import classify, normal
from server.art_image import inspect_image

# Bound both inspected entries and decoded media. A large ZIP of many packages
# is handled one selected object at a time. No call to extract()/extractall().
MAX_ZIP = 4 * 1024**3
MAX_PATHS = 50000
MAIN = {'tenyear', 'mobile', 'standard', 'standard_cards', 'maneuvering', 'mobile_effect'}
SHARED = {'shzl', 'ol', 'sp', 'standard_ex', 'yj'}
FONTS = {'fzlbgbk.ttf': 'FZLBGBK.ttf', 'fzle.ttf': 'FZLE.ttf', 'simli.ttf': 'simli.ttf'}
WINDOWS_DEVICE = re.compile(r'(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])(?:\..*)?', re.I)
BASE = art.DEFAULT


def safe_parts(raw):
    if not raw or len(raw) > 560 or raw.startswith(('/', '\\')) or '\\' in raw:
        return None
    parts = raw.split('/')
    if not 2 <= len(parts) <= 18:
        return None
    for s in parts:
        if (not s or len(s) > 128 or s.startswith('.') or s.endswith((' ', '.'))
                or art.INVALID.search(s) or any(x in s for x in '<>"|?*')
                or WINDOWS_DEVICE.fullmatch(s) or normal(s) in {'__macosx', 'node_modules'}):
            return None
    return tuple(parts)


def approved(parts, include_fonts=False):
    lower = tuple(map(normal, parts))
    ext = Path(parts[-1]).suffix.lower()
    package = ''
    if 'packages' in lower:
        here = lower.index('packages')
        if len(parts) < here + 4:
            return
        package = lower[here + 1]
    if include_fonts and lower[-2] == 'fonts' and lower[-1] in FONTS:
        return 'font', 'font:' + lower[-1], 16 * art.MIB, Path('fonts', FONTS[lower[-1]])
    if ext in art.SUFFIXES:
        if package == 'ol':
            if lower[here:] != ('packages', 'ol', 'image', 'generals', 'weiguan.jpg'):
                return
        elif package and package not in MAIN:
            if package != 'lunarltk-qsgs-ui':
                return
        result = classify(parts)
        if isinstance(result, str):
            return
        if package == 'lunarltk-qsgs-ui' and not result[0].startswith((
                'kingdom:', 'skillbtn:', 'skillmark:', 'desk:', 'anim:fire_damage/', 'anim:thunder_damage/')):
            return
        return 'picture', result[0], art.LIMIT, Path(*parts)
    if ext in voice.MIMES and 'audio' in lower:
        if package and package not in MAIN | SHARED:
            return
        result = voice.classify(parts)
        key = voice.native_candidate(parts) if isinstance(result, str) else result[0]
        if not key:
            return
        if package in SHARED:
            # No substitution based on a human-readable name or variant prefix.
            if not key.startswith('audio:skill/') or key in voice.catalog():
                return
            skill = re.sub(r'[0-9]{1,2}$', '', key.split('/')[-1])
            if 'skill:' + skill not in voice.skill_names():
                return
        return 'voice', key, voice.LIMIT, Path(*parts)


def from_zip(source, include_fonts, stats):
    if not art.safe_item(source) or source.stat().st_size > MAX_ZIP:
        raise ValueError('请仅选择普通的本地 ZIP，大小至多 4 GiB。')
    with zipfile.ZipFile(source) as archive:
        rows = archive.infolist()
        if len(rows) > MAX_PATHS:
            raise ValueError('压缩包条目过多，请按扩展拆分。')
        for entry in rows:
            if entry.is_dir():
                continue
            parts = safe_parts(entry.orig_filename)
            mode = stat.S_IFMT(entry.external_attr >> 16)
            if not parts or entry.orig_filename != entry.filename or mode not in (0, stat.S_IFREG):
                stats['ignored-path'] += 1
                continue
            allow = approved(parts, include_fonts)
            if not allow:
                continue
            kind, key, limit, relative = allow
            if (not 0 < entry.file_size <= limit or entry.flag_bits & 1
                    or entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    or entry.file_size > max(1, entry.compress_size) * 500):
                stats['ignored-encoding'] += 1
                continue
            try:
                with archive.open(entry) as handle:
                    data = handle.read(limit + 1)
            except (EOFError, zlib.error) as error:
                raise ValueError('压缩数据损坏，未写入本次选择。') from error
            if len(data) != entry.file_size:
                raise ValueError('资源长度异常，未写入。')
            yield kind, key, relative, data


def from_folder(source, stats, include_fonts=False):
    # Validate the exact same relative names BEFORE resolving duplicate keys.
    # An unapproved package must never shadow an eligible one. Don't walk links.
    prefix = ('packages', source.name) if normal(source.parent.name) == 'packages' else (source.name,)
    stack, visited = [(source, prefix)], 0
    while stack:
        folder, parents = stack.pop()
        if not art.safe_item(folder, True) or folder.resolve(strict=True) != folder:
            stats['ignored-path'] += 1
            continue
        candidates = []
        with os.scandir(folder) as children:
            for child in children:
                visited += 1
                if visited > MAX_PATHS:
                    raise ValueError('目录条目过多，请按扩展拆分。')
                parts = (*parents, child.name)
                if not safe_parts('/'.join(parts)):
                    stats['ignored-path'] += 1
                    continue
                if child.is_dir(follow_symlinks=False):
                    if len(parts) < 18 and art.safe_item(folder / child.name, True):
                        candidates.append((child.name, parts, None))
                    else:
                        stats['ignored-path'] += 1
                    continue
                allow = approved(parts, include_fonts)
                if allow:
                    candidates.append((child.name, parts, allow))
        subfolders = []
        for name, parts, allow in sorted(candidates, key=lambda row: (normal(row[0]), row[0])):
            path = folder / name
            if allow is None:
                subfolders.append((path, parts))
                continue
            kind, key, limit, relative = allow
            if not art.safe_item(path) or path.resolve(strict=True) != path:
                stats['ignored-path'] += 1
                continue
            size = path.stat().st_size
            if not 0 < size <= limit:
                stats['ignored-encoding'] += 1
                continue
            with path.open('rb') as stream:
                data = stream.read(limit + 1)
            if len(data) != size or not art.safe_item(path) or path.resolve(strict=True) != path:
                raise ValueError('读取过程中原包发生变化。')
            yield kind, key, relative, data
        stack.extend(reversed(subfolders))


def check_tree_limits(target, new):
    """Only metadata, bounded to the runtime mounts' combined entry limits."""
    entries, top = 1, 1  # include the new media-... wrapper
    stack = [target, new]
    while stack:
        folder = stack.pop()
        if not art.safe_item(folder, True) or folder.resolve(strict=True) != folder:
            raise ValueError('资源目录发生变化。')
        with os.scandir(folder) as children:
            for child in children:
                entries += 1
                if folder == target:
                    top += 1
                if top > 4096 or entries > min(art.MAX_NAMES, voice.MAX_NAMES):
                    raise ValueError('安装后目录项将超出本机读取限制，本次未写入。')
                if child.is_dir(follow_symlinks=False) and art.safe_item(folder / child.name, True):
                    stack.append(folder / child.name)


def install(sources, target=BASE, *, include_fonts=False):
    """One atomic new directory per selection. Existing libraries are never replaced."""
    target = Path(target).absolute()
    inputs = [Path(path).absolute() for path in sources]
    if not 1 <= len(inputs) <= 12:
        raise ValueError('每次选择 1 至 12 个目录或 ZIP。')
    if target.resolve() != target:
        raise ValueError('本机目录不可经过链接。')
    for path in inputs:
        if (str(path).startswith(('\\\\', '//')) or path.resolve() != path
                or path.anchor == str(path) or path.is_relative_to(target)
                or target.is_relative_to(path) or not path.exists()):
            raise ValueError('请选择另一处普通本机目录或 ZIP，不可与安装位置重叠。')
        if not path.is_dir() and path.suffix.lower() != '.zip':
            raise ValueError('必须选择目录或 ZIP。')
    target.mkdir(parents=True, exist_ok=True)
    if not art.safe_item(target.parent, True) or not art.safe_item(target, True):
        raise ValueError('资源目录不可为链接。')
    stats, weight = Counter(), Counter()
    # A later larger selection (or an operator retry) must not double the
    # collection. Keep installed variants intact and report conflicting keys.
    found, existing = {}, {}
    prior_count, prior_bytes = Counter(), Counter()
    for kind, bank in (('picture', art.Library(target).scan()),
                       ('voice', voice.Library(target).scan()),
                       ('font', fonts.Library(target).scan())):
        if bank.ignored.get('unreadable'):
            raise ValueError('旧包部分文件不可读，未改动任何资源。')
        prior_count[kind] = getattr(bank, 'scanned', len(bank.selected))
        prior_bytes[kind] = getattr(bank, 'byte_count', sum(row.size for row in bank.selected.values()))
        for old_key, old in bank.selected.items():
            k = 'font:' + old.path.name.lower() if kind == 'font' else old_key
            existing[k] = (old.digest, old.path.relative_to(target).parts[0])
    previous = set()
    added = Counter()
    limits = {'picture': (art.MAX_FILES, art.MAX_BYTES), 'voice': (voice.MAX_FILES, voice.MAX_BYTES),
              'font': (3, 40 * art.MIB)}
    with tempfile.TemporaryDirectory(dir=target.parent, prefix='.media-stage-') as temp:
        stage = Path(temp).resolve()
        if stage.parent != target.parent:
            raise ValueError('请核对私有目录。')
        new = stage / 'media'
        new.mkdir()
        for source in inputs:
            rows = from_folder(source, stats, include_fonts) if source.is_dir() else from_zip(source, include_fonts, stats)
            for kind, key, relative, data in rows:
                n, size = limits[kind]
                stats['checked-' + kind] += 1
                weight[kind] += len(data)
                if stats['checked-' + kind] > n or weight[kind] > size:
                    raise ValueError('累计数据量过大，已取消本次操作。')
                ext = relative.suffix.lower()
                try:
                    if kind == 'picture':
                        # One optional QSGS quest mark contains a complete PNG followed
                        # by a stale 40-byte encoder tail. Import only the intact image
                        # record. The validator still requires every chunk's CRC, all
                        # normal size checks and a true IEND with no trailing bytes.
                        iend = bytes.fromhex('0000000049454e44ae426082')
                        if (key == 'skillmark:quest' and ext == '.png'
                                and data[-52:-40] == iend and data.endswith(iend)):
                            data = data[:-40]
                            stats['bounded-png'] += 1
                        inspect_image(data, ext)
                    elif kind == 'voice':
                        valid = voice.native_match(key, data) if key in voice.NATIVE_EVENTS else voice.valid_audio(data, ext)
                        if not valid:
                            raise ValueError('invalid sound')
                    elif kind == 'font':
                        if not fonts.valid_font(data):
                            raise ValueError('invalid font')
                except (ValueError, IndexError, OverflowError):
                    stats['invalid-' + kind] += 1
                    continue
                digest = hashlib.sha256(data).hexdigest()
                if key in existing:
                    current, location = existing[key]
                    stats['already' if current == digest else 'kept-original'] += 1
                    previous.add(location)
                    continue
                if key in found:
                    stats['duplicate' if found[key][0] == digest else 'conflict'] += 1
                    continue
                added[kind] += len(data)
                if prior_count[kind] + stats[kind] + 1 > n or prior_bytes[kind] + added[kind] > size:
                    raise ValueError('本机已有包与新包合计超出限制，未写入本次选择。')
                dest = new / relative
                if not dest.is_relative_to(new) or dest.resolve() != dest:
                    raise ValueError('不安全的介质文件名。')
                dest.parent.mkdir(parents=True, exist_ok=True)
                with dest.open('xb') as out:
                    out.write(data)
                found[key] = (digest, relative)
                stats[kind] += 1
                stats['bytes'] += len(data)
        if not found and previous:
            return next(iter(previous)) if len(previous) == 1 else '本机目录', False, dict(stats)
        if not found:
            raise ValueError('未找到匹配的静态图片、授权字体或短音效。原文件没有改动。')
        identity = hashlib.sha256()
        for key, (digest, _) in sorted(found.items()):
            identity.update((key + '=' + digest + '\n').encode())
        final = target / ('media-' + identity.hexdigest()[:24])
        if final.exists():
            if final.resolve() != final or not art.safe_item(final, True):
                raise ValueError('目标不是普通目录。')
            for digest, rel in found.values():
                path = final / rel
                if (not path.is_file() or not art.safe_item(path) or path.resolve() != path
                        or path.stat().st_size > 16 * art.MIB or
                        hashlib.sha256(path.read_bytes()).hexdigest() != digest):
                    raise ValueError('已存在的包内容有改动，未覆盖。')
            return final.name, False, dict(stats)
        if target.resolve() != target or new.resolve().parent != stage:
            raise ValueError('资源目录发生变化。')
        check_tree_limits(target, new)
        new.rename(final)
        return final.name, True, dict(stats)


def main():
    parser = argparse.ArgumentParser(description='将本人提供的原始媒体装入本机私有目录，不执行扩展代码。')
    parser.add_argument('sources', nargs='+', type=Path, help='本机包目录或 ZIP')
    parser.add_argument('--include-fonts', action='store_true', help='同时接受输入包内三款已识别的本机字体')
    args = parser.parse_args()
    try:
        name, made, stats = install(args.sources, include_fonts=args.include_fonts)
    except (OSError, OverflowError, RuntimeError, ValueError, zipfile.BadZipFile) as error:
        parser.error(str(error))
    print('已安装' if made else '已存在', name,
          '图片', stats.get('picture', 0), '短音效', stats.get('voice', 0),
          '字体', stats.get('font', 0), '字节', stats.get('bytes', 0))
    print('核对结果', stats)
    print('http://127.0.0.1:8765/freekill  本机资源 → 画面 → 重新检查')


if __name__ == '__main__':
    main()
