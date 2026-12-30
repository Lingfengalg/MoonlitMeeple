# SPDX-License-Identifier: GPL-3.0-or-later
"""Optional loopback-only read-only mount for an explicitly supplied FreeKill client."""
from collections import Counter
from hashlib import sha256
from pathlib import Path

from tools.local_media import MAIN, SHARED, from_folder
from . import local_art as art, local_fonts as fonts, local_voice as voice


def quest_icon(data):
    # Match the bounded repair already performed in tools/local_media.py.
    # Always run inspect_image (including chunk CRCs) before accepting a face.
    end = bytes.fromhex("0000000049454e44ae426082")
    if data[-52:-40] == end and data.endswith(end):
        return data[:-40]
    return data


class ClientPictures(art.Library):
    def read_picture(self, picture):
        data = super().read_picture(picture)
        if self.selected.get("skillmark:quest") is picture:
            return quest_icon(data)
        return data


def read_client(path):
    root = Path(path).absolute()
    if (str(root).startswith(("\\\\", "//")) or root == root.parent
            or not art.safe_item(root, True) or root.resolve(strict=True) != root
            or not art.safe_item(root / "packages", True)):
        raise ValueError("请选择完整的本机客户端目录，不能使用链接或网络共享。")
    pictures, clips, letters = ClientPictures(root), voice.Library(root), fonts.Library(root)
    limits = {"picture": (art.MAX_FILES, art.MAX_BYTES), "font": (3, 64*art.MIB),
              "voice": (voice.MAX_FILES, voice.MAX_BYTES)}
    counts, sizes, skipped = Counter(), Counter(), Counter()
    picked = set()
    sources = [root / n for n in ("image", "audio", "fonts")]
    sources += [root / "packages" / n for n in sorted(MAIN | SHARED | {"lunarltk-qsgs-ui"})]
    for folder in sources:
        if not folder.is_dir():
            continue
        for kind, key, rel, data in from_folder(folder, skipped, include_fonts=True):
            counts[kind] += 1
            sizes[kind] += len(data)
            maximum, weight = limits[kind]
            if counts[kind] > maximum or sizes[kind] > weight:
                raise ValueError("客户端素材超过单个库的容量限制。")
            if (kind, key) in picked:
                continue
            file = root / rel
            if not file.is_relative_to(root) or not file.is_file():
                continue
            ext = file.suffix.lower()
            try:
                if kind == "picture":
                    if key == "skillmark:quest" and ext == ".png":
                        data = quest_icon(data)
                    pictures.add(file, art.classify(rel.parts), data)
                elif kind == "voice":
                    valid = voice.native_match(key, data) if key in voice.NATIVE_EVENTS else voice.valid_audio(data, ext)
                    if not valid:
                        clips.ignored["invalid"] += 1
                        continue
                    verified = voice._git_blob(data) == voice.catalog().get(key, ("", ""))[1]
                    clips.selected[key] = voice.Clip(file, sha256(data).hexdigest(), len(data), verified, voice.MIMES[ext], ())
                elif kind == "font":
                    if not fonts.valid_font(data):
                        letters.ignored["invalid"] += 1
                        continue
                    letters.selected[file.stem.lower()] = fonts.Face(file, sha256(data).hexdigest(), len(data))
                picked.add((kind, key))
            except (ValueError, IndexError, OverflowError, RuntimeError, OSError):
                {"picture": pictures, "voice": clips, "font": letters}[kind].ignored["invalid"] += 1
    for bank in (pictures, clips, letters):
        bank.objects = {item.digest:item for item in bank.selected.values()}
    return pictures, clips, letters
