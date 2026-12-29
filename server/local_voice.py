# SPDX-License-Identifier: GPL-3.0-or-later
"""Opt-in, read-only FreeKill voice/effect mount. No decoder, network or ZIP traversal."""
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import stat
from struct import unpack_from

from tools.pack_index import BUNDLE_SHA256, OUTPUT, indexed
from .art_catalog import EXTENSIONS, LANGUAGE, catalog as roster, normal
from .assets import manifest_response, private_object
from .local_art import DEFAULT, MIB, safe_item, safe_name

PREFIX = "/_local/voice/"
MAX_FILES, MAX_NAMES, MAX_BYTES = 8000, 50000, 512 * MIB
LIMIT, SECONDS = 2 * MIB, 15
MIMES = {".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".opus": "audio/ogg"}
KINDS = {"card", "death", "skill", "system", "win"}
SUBFOLDERS = {"common", "male", "female"}
# Local mobile_effect add-on, separate from the frozen upstream blob list.
MOBILE_EFFECT = frozenset(f"audio:skill/mobile_effect{n}" for n in range(1, 13))
# Additional user-supplied desktop effects. Names alone do not admit a file.
# These per-file fingerprints are independent of the locked Git resource index.
NATIVE_EVENTS = {
    "audio:system/egg1": (11667, "db163f487efaa01232219c675b74e86852ddec654dcd76112fb7633daa89a0bc"),
    "audio:system/egg2": (9160, "9d55defa1aa754a7eb6e05329c5840bfb5bc7d89bb49fc82bfac1fd76b3a5e85"),
    "audio:system/flower1": (30894, "fdbc2a1094da5151253d7d000d3e83a673ead24c65d8c83ba90302dfed01f9af"),
    "audio:system/flower2": (35491, "9289f26f8ba6cd9fbcfbb1d09e22ec80cf1ddd5ba96aa27a3f7b2e35472992b5"),
    "audio:system/fly1": (5816, "861f68ec4d59c17c2a28b3e209e372e8a644b71eb245f6183d3d257ceda9b5ec"),
    "audio:system/fly2": (6652, "741821cd55de3acc9395ca417d49a50b90aedf29b0c3ed905790068dbdaa39ac"),
    "audio:system/gamestart": (42130, "603269589320f52fd88fdc9f661415cd1584f42059fc8de5e80a90b4eb6839f0"),
    "audio:system/lose": (27617, "6dc181ca36859246719917d38aa90a307e51eec687c3b40ee7e3012f7511e29a"),
    "audio:system/ready": (16054, "aaa3c8e0975cb9cc0b88161b7804f6f084a71f7a7ca33fe72a421d18a4eaf2f6"),
    "audio:system/shoe1": (6949, "8138c317bc4cf6e992b20f9ef8d8db8a3f6cfec2f7832b36b7913da5c9a36d5d"),
    "audio:system/shoe2": (6181, "a9458a53c9cf6ed998c3792e12d26eb332eec6f125c18a31fec9cc409d8c32c3"),
    "audio:system/win": (26990, "af13fa377421019215b39a6dcc62c4d8947119550bf25655140c04812efc02ae"),
    "audio:system/wine1": (56359, "d04bda8573a87be2ad7c1b8e0c688efc3eeb0028b47c62ba9e06f386b2e9b37f"),
    "audio:system/wine2": (42149, "ce707953159dd84838cd56d8a91903883dc6c2ad29a15bfd493331606426fd19"),
}
EXCLUDE = re.compile(r"bgm|music|soundtrack|theme|背景乐|音乐|原声|片头曲|片尾曲")
LOOPBACK = re.compile(r"(?:127\.0\.0\.1|localhost)(?::[1-9][0-9]{0,4})?")


@lru_cache(maxsize=1)
def catalog():
    """Only public path metadata. A new index needs an explicit lock update."""
    raw = OUTPUT.read_bytes()
    if hashlib.sha256(raw).hexdigest() != BUNDLE_SHA256:
        raise ValueError("audio index checksum")
    return {item["key"]: (source, item["blob"])
            for source, pack in json.loads(raw)["sources"].items()
            for item in pack["entries"] if item["key"].startswith("audio:")}


def allowed(part):
    name = normal(part)
    return (name in {"audio", "sound", "sounds", "voice", "voices", "sfx"}
            or (safe_name(part) and name not in {"image", "images"} and not EXCLUDE.search(name)))


def native_candidate(parts):
    """Return only a candidate. Call native_match before importing or mounting."""
    if (not 3 <= len(parts) <= 24 or sum(map(len, parts)) + len(parts) > 721
            or not all(map(allowed, parts))):
        return None
    *prefix, audio, group, filename = map(normal, parts)
    if (audio != "audio" or group != "system" or not filename.endswith(".mp3")
            or any(p in {"audio", "packages", "mobile_effect"} or p in EXTENSIONS for p in prefix)):
        return None
    key = "audio:system/" + filename[:-4]
    return key if key in NATIVE_EVENTS else None


def native_match(key, data):
    """Pin the exact byte count and content to this event, then validate MP3 framing."""
    expected = NATIVE_EVENTS.get(key)
    return bool(expected and len(data) == expected[0]
                and hashlib.sha256(data).hexdigest() == expected[1] and valid_audio(data, ".mp3"))


@lru_cache(maxsize=1)
def skill_names():
    return frozenset(roster()["skills"])


def roster_key(key):
    """Mirror voice.js supported() for player-supplied local variants only."""
    kind, _, name = key.partition("/")
    if kind in {"audio:death", "audio:win"}:
        return "general:" + name in roster()["owners"]
    if kind == "audio:card":
        return "card:" + re.sub(r"^(male|female)/", "", name) in roster()["cards"]
    if kind == "audio:skill":
        return key in MOBILE_EFFECT or any("skill:" + candidate in skill_names() for candidate in (
            name, re.sub(r"[0-9]{1,2}$", "", name)))
    return False


def classify(parts):
    """Exact upstream key and deterministic precedence, without basename fallbacks."""
    if sum(map(len, parts)) + len(parts) > 721 or not all(map(allowed, parts)):
        return "excluded"
    names = [normal(part) for part in parts]
    if names.count("audio") != 1:
        return "layout"
    pos = names.index("audio")
    prefix, tail = names[:pos], names[pos:]
    stem, _, suffix = tail[-1].rpartition(".")
    if "." + suffix not in MIMES:
        return "format"
    # Reuse the upstream path grammar for all four encodings.
    key = indexed("/".join([*tail[:-1], stem + ".mp3"]))
    if tail[:-1] == ["audio", "system"] and stem in {
            "damage", "damage2", "turn", "judgegood", "judgebad", "dying", "recover"}:
        key = "audio:system/" + stem
    elif not key or (key not in catalog() and not roster_key(key)):
        return "unknown"
    owner = catalog().get(key, ("", ""))[0]
    package = next((n for n in reversed(prefix) if n in EXTENSIONS), "")
    if "mobile_effect" in prefix and key not in MOBILE_EFFECT:
        return "wrong-extension"
    if package and owner and package != owner:
        return "wrong-extension"
    locale = next((n for n in reversed(prefix) if LANGUAGE.fullmatch(n)), "")
    language = 0 if not locale else 1 if locale.replace("_", "-") in {"zh", "zh-cn", "zh-hans"} else 2
    return key, ("resource_pak" not in prefix, language, owner != package)


# These are bounded structural checks, not a substitute for decoding. The browser
# must still reject failed decodes, more than two channels or more than 15 seconds.
def _wave(data):
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE" or unpack_from("<I", data, 4)[0] != len(data) - 8:
        return False
    length = align = rate = 0
    pos = 12
    for _ in range(128):
        if pos == len(data):
            return bool(length and align and length % align == 0 and length <= SECONDS * rate * align)
        if pos + 8 > len(data):
            return False
        tag, size = unpack_from("<4sI", data, pos)
        pos += 8
        end = pos + size
        if end > len(data):
            return False
        if tag == b"fmt ":
            if size < 16 or align:
                return False
            codec, channels, rate, speed, align, bits = unpack_from("<HHIIHH", data, pos)
            if codec == 65534 and size >= 40:
                codec = unpack_from("<I", data, pos + 24)[0]
            if (channels not in (1, 2) or not 8000 <= rate <= 192000 or codec not in (1, 3)
                    or bits not in (8, 16, 24, 32) or align != channels * bits // 8 or speed != rate * align):
                return False
        elif tag == b"data":
            if length or not align:
                return False
            length = size
        pos = end + (size % 2 if end < len(data) else 0)
    return False


def _git_blob(data):
    # Git IDs are provenance hints. Object access still requires a fresh SHA-256.
    sha = hashlib.sha1(usedforsecurity=False)
    sha.update(f"blob {len(data)}\0".encode("ascii"))
    sha.update(data)
    return sha.hexdigest()


def _indexed_bytes(data):
    # Only needed for uncommon metadata in a few upstream encodes.
    digest = _git_blob(data)
    return any(digest == blob for _, blob in catalog().values())


def _mp3(data):
    """Reject ID3-only files and truncated or excessively long Layer III streams."""
    pos = samples = rate = 0
    end = len(data)
    if data.startswith(b"ID3"):
        if data[3] not in (2, 3, 4) or any(n >= 128 for n in data[6:10]):
            return False
        for n in data[6:10]:
            pos = pos * 128 + n
        pos += 20 if data[3] == 4 and data[5] & 16 else 10
        # Some v2.3 writers pad a blank tag to an even byte count. Only skip a
        # single zero, only after an entirely empty tag, followed by Layer III.
        if (data[3] == 3 and pos % 2 and 10 < pos <= 4095 and pos + 3 < end
                and not any(data[10:pos + 1]) and data[pos + 1] == 255
                and data[pos + 2] & 0xe6 == 0xe2):
            pos += 1
        # Nine pinned v2.3 TENC tags exclude 35 bytes of encoder description
        # from the declared length. Never search for arbitrary sync markers.
        if (pos == 32 and data[10:14] == b"TENC" and b"version " in data[pos:pos + 35]
                and _indexed_bytes(data)):
            pos += 35
    if data[-128:-125] == b"TAG":
        end -= 128
    while pos + 4 <= end:
        # Six pinned recordings have a seven-byte non-frame trailer.
        if (samples and end - pos == 7 and data[pos + 4:pos + 6] == b"\0\0"
                and _indexed_bytes(data)):
            return True
        marker, flags, info = data[pos:pos + 3]
        ver, bitrate, freq = (flags >> 3) & 3, info >> 4, (info >> 2) & 3
        if (marker != 255 or flags & 0xe6 != 0xe2 or ver == 1 or freq == 3
                or bitrate in (0, 15)):
            return False
        hz = (44100, 48000, 32000)[freq] // (1 if ver == 3 else 2 if ver == 2 else 4)
        if rate and rate != hz:
            return False
        rate = hz
        if ver == 3:
            kbps = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)[bitrate]
            samples += 1152
            pos += 144000 * kbps // hz
        else:
            kbps = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160)[bitrate]
            samples += 576
            pos += 72000 * kbps // hz
        pos += (info >> 1) & 1
        if samples > SECONDS * rate:
            return False
    return samples > 0 and pos == end


def _ogg(data, opus_only):
    pos = rate = skip = serial = 0
    for seq in range(4096):
        if pos + 27 > len(data) or data[pos:pos + 5] != b"OggS\0":
            return False
        flags, granule, stream, number = unpack_from("<BQII", data, pos + 5)
        start = pos + 27 + data[pos + 26]
        end = start + sum(data[pos + 27:start])
        if end > len(data) or seq != number:
            return False
        if seq == 0:
            if flags != 2:
                return False
            serial = stream
            if data.startswith(b"OpusHead", start) and end >= start + 19:
                channels, skip = unpack_from("<BH", data, start + 9)
                rate = 48000
            elif not opus_only and data.startswith(b"\x01vorbis", start) and end >= start + 30:
                channels, rate = unpack_from("<BI", data, start + 11)
            else:
                return False
            if channels not in (1, 2) or not 8000 <= rate <= 192000:
                return False
        elif serial != stream or flags & 2:
            return False
        if flags & 4:
            return end == len(data) and skip < granule <= rate * SECONDS + skip
        pos = end
    return False


def valid_audio(data, ext):
    if not 30 <= len(data) <= LIMIT:
        return False
    if ext == ".mp3":
        return _mp3(data)
    if ext == ".wav":
        return _wave(data)
    return ext in (".ogg", ".opus") and _ogg(data, ext == ".opus")


def read_local(root, path, expected_size=None):
    """Recheck location and file identity each time, including after the scan."""
    relative = path.relative_to(root)
    parent = root
    if not safe_item(root, True):
        raise ValueError("invalid mount")
    for part in relative.parts[:-1]:
        parent /= part
        if not safe_item(parent, True):
            raise ValueError("linked folder")
    before = path.lstat()
    if (not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or not 30 <= before.st_size <= LIMIT
            or (expected_size is not None and before.st_size != expected_size)
            or getattr(before, "st_file_attributes", 0) & 0x400 or path.resolve(strict=True) != path):
        raise ValueError("invalid file")
    with path.open("rb") as stream:
        current = os.fstat(stream.fileno())
        if (not os.path.samestat(before, current) or current.st_nlink != 1
                or current.st_size != before.st_size):
            raise ValueError("changed file")
        data = stream.read(before.st_size + 1)
    if len(data) != before.st_size:
        raise ValueError("changed size")
    return data


@dataclass(frozen=True, slots=True)
class Clip:
    path: Path
    digest: str
    size: int
    verified: bool
    mime: str
    rank: tuple


class Library:
    def __init__(self, root=DEFAULT):
        self.root = Path(root).absolute()
        self.selected = {}
        self.objects = {}
        self.ignored = Counter()
        self.scanned = self.byte_count = 0
        self._wire = None

    def _candidates(self):
        # Before 'audio' allow extension and skin wrappers. Inside, traverse
        # only the five categories and the three exact card subdirectories.
        stack = [(self.root, () if normal(self.root.name) != "audio" else ("audio",), 0)]
        count = 0
        while stack:
            directory, audio, depth = stack.pop()
            try:
                if not safe_item(directory, True) or directory.resolve(strict=True) != directory:
                    self.ignored["link"] += 1
                    continue
                with os.scandir(directory) as entries:
                    for child in entries:
                        count += 1
                        if count > MAX_NAMES:
                            raise OverflowError("too many names")
                        if not allowed(child.name):
                            continue
                        name, path = normal(child.name), directory / child.name
                        if child.is_dir(follow_symlinks=False):
                            if depth >= 20:
                                self.ignored["depth"] += 1
                            elif not audio:
                                stack.append((path, ("audio",) if name == "audio" else (), depth + 1))
                            elif ((audio == ("audio",) and name in KINDS)
                                  or (audio == ("audio", "card") and name in SUBFOLDERS)):
                                stack.append((path, (*audio, name), depth + 1))
                        elif child.is_symlink():
                            self.ignored["link"] += 1
                        elif len(audio) >= 2 and path.suffix.lower() in MIMES:
                            yield path
            except (OSError, RuntimeError):
                self.ignored["unreadable"] += 1

    def _add(self, path, key, priority):
        if not safe_item(path):
            self.ignored["link"] += 1
            return
        size = path.lstat().st_size
        native = NATIVE_EVENTS.get(key)
        if not 30 <= size <= LIMIT or (native and size != native[0]):
            self.ignored["invalid"] += 1
            return
        self.scanned += 1
        self.byte_count += size
        if self.scanned > MAX_FILES or self.byte_count > MAX_BYTES:
            raise OverflowError("too much audio")
        data = read_local(self.root, path, size)
        ext = path.suffix.lower()
        valid = native_match(key, data) if native else valid_audio(data, ext)
        if len(data) != size or not valid:
            self.ignored["invalid"] += 1
            return
        digest = hashlib.sha256(data).hexdigest()
        verified = _git_blob(data) == catalog().get(key, ("", ""))[1]
        rel = path.relative_to(self.root).as_posix()
        rank = (*priority, normal(rel), rel)
        previous = self.selected.get(key)
        if previous:
            self.ignored["duplicate" if previous.digest == digest else "conflict"] += 1
            if previous.rank <= rank:
                return
        self.selected[key] = Clip(path, digest, size, verified, MIMES[ext], rank)

    def scan(self):
        self.__init__(self.root)
        if str(self.root).startswith(("\\\\", "//")) or self.root.anchor == str(self.root):
            raise ValueError("select a local package directory")
        if not self.root.exists():
            return self
        if (not allowed(self.root.name) or not safe_item(self.root, True)
                or self.root.resolve(strict=True) != self.root):
            raise ValueError("invalid package directory")
        for path in self._candidates():
            parts = (self.root.name, *path.relative_to(self.root).parts)
            match = classify(parts)
            if isinstance(match, str):
                key = native_candidate(parts)
                if key is None:
                    self.ignored[match] += 1
                    continue
                match = (key, (False, 0, False))
            try:
                self._add(path, *match)
            except (ValueError, OSError, RuntimeError):
                self.ignored["unreadable"] += 1
        self.objects = {item.digest: item for item in self.selected.values()}
        return self

    def manifest(self):
        if self._wire is None:
            content = {"v": 1, "sounds": {k: c.digest for k, c in sorted(self.selected.items())},
                       "verified": sorted(k for k, c in self.selected.items() if c.verified),
                       "issues": dict(self.ignored)}
            raw = json.dumps(content, separators=(",", ":")).encode("utf-8")
            self._wire = raw, gzip.compress(raw, compresslevel=4, mtime=0)
        return self._wire

    def response(self, resource, request, respond):
        # Hub already enforces the configured host/port. Both requests require
        # a custom header, including raw bytes. Never accept a filename or URI.
        values = request.headers.get_all
        hosts, origin, site = values("Host"), values("Origin"), values("Sec-Fetch-Site")
        if (len(hosts) != 1 or not LOOPBACK.fullmatch(hosts[0]) or values("Upgrade")
                or getattr(request, "method", "GET") != "GET" or values("X-Moonlit-Voice") != ["1"]
                or (origin and origin != ["http://" + hosts[0]]) or (site and site != ["same-origin"])):
            return respond(403)
        if resource == "manifest":
            return manifest_response(self.manifest(), request, respond, "X-Moonlit-Voice")
        clip = self.objects.get(resource)
        if clip is None:
            return respond(404)
        try:
            data = read_local(self.root, clip.path, clip.size)
        except (ValueError, OSError, RuntimeError):
            return respond(404)
        if hashlib.sha256(data).hexdigest() != clip.digest:
            return respond(404)
        return private_object(request, respond, data, clip.mime, clip.digest, "X-Moonlit-Voice")


def load(root=DEFAULT):
    try:
        return Library(root).scan()
    except (OverflowError, OSError, ValueError, RuntimeError):
        bank = Library(root)
        bank.ignored["mount"] += 1
        return bank
