# SPDX-License-Identifier: GPL-3.0-or-later
"""Local, explicitly selected TrueType faces. Never install or serve a path."""
from collections import Counter
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
from struct import unpack_from

from .assets import private_object
from .local_art import DEFAULT, MIB, safe_item, safe_name

PREFIX = "/_local/fonts/"
NAMES = {"fzlbgbk": "FZLBGBK.ttf", "fzle": "FZLE.ttf", "simli": "simli.ttf"}
MAX_SIZE = 14 * MIB
LOOPBACK = re.compile(r"(?:127\.0\.0\.1|localhost)(?::[1-9][0-9]{0,4})?")
REQUIRED = {b"head": 54, b"maxp": 32, b"hhea": 36, b"hmtx": 4, b"cmap": 12,
            b"loca": 4, b"glyf": 10, b"name": 18, b"OS/2": 78, b"post": 32}


def valid_font(data):
    """Bound sfnt directories and core tables. The browser must still decode the face."""
    if not isinstance(data, (bytes, bytearray)) or not 256 <= len(data) <= MAX_SIZE:
        return False
    magic, count, search, shift, rem = unpack_from(">I4H", data)
    if magic != 0x10000 or not len(REQUIRED) <= count <= 64 or 12 + 16 * count > len(data):
        return False
    if (shift != count.bit_length() - 1 or search != 16 << shift or rem != 16 * count - search):
        return False
    tables = {}
    for i in range(count):
        key, offset, size = unpack_from(">4s4xII", data, 12 + 16 * i)
        if (key in tables or not all(32 <= b < 127 for b in key)
                or offset % 4 or offset < 12 + 16 * count or offset + size > len(data)
                or size < REQUIRED.get(key, 1)):
            return False
        tables[key] = (offset, size)
    if not REQUIRED.keys() <= tables.keys():
        return False
    end = 0
    for first, size in sorted(tables.values()):
        if first < end:
            return False
        end = first + size
    if len(data) - end > 3:
        return False

    def field(table, off, fmt="H"):
        return unpack_from(">" + fmt, data, tables[table][0] + off)[0]

    if (field(b"head", 12, "I") != 0x5F0F3CF5 or not 16 <= field(b"head", 18) <= 16384
            or field(b"maxp", 0, "I") != 0x10000 or field(b"head", 50) not in (0, 1)):
        return False
    count = field(b"maxp", 4)
    metrics = field(b"hhea", 34)
    wide = field(b"head", 50)
    if (not 1 <= metrics <= count or tables[b"hmtx"][1] < 2 * (metrics + count)
            or tables[b"loca"][1] < (4 if wide else 2) * (count + 1)):
        return False
    names = field(b"name", 2)
    start = field(b"name", 4)
    if not names or not 6 + 12 * names <= start < tables[b"name"][1]:
        return False
    for i in range(names):
        length, pos = unpack_from(">HH", data, tables[b"name"][0] + 14 + 12 * i)
        if start + length + pos > tables[b"name"][1]:
            return False
    records = field(b"cmap", 2)
    if field(b"cmap", 0) or not 1 <= records <= 64 or 4 + 8 * records > tables[b"cmap"][1]:
        return False
    for i in range(records):
        if not 4 + 8 * records <= field(b"cmap", 8 + 8 * i, "I") <= tables[b"cmap"][1] - 4:
            return False
    return True


@dataclass(frozen=True, slots=True)
class Face:
    path: Path
    digest: str
    size: int


def _read(root, path, size):
    if (not 256 <= size <= MAX_SIZE or not path.is_relative_to(root)
            or not all(safe_item(p, True) for p in (root, path.parent.parent, path.parent))
            or not safe_item(path) or path.resolve(strict=True) != path):
        raise ValueError("invalid font location")
    before = path.lstat()
    with path.open("rb") as stream:
        current = os.fstat(stream.fileno())
        if (not os.path.samestat(before, current) or current.st_nlink != 1
                or before.st_size != size or current.st_size != size):
            raise ValueError("font changed")
        data = stream.read(size + 1)
    if len(data) != size:
        raise ValueError("invalid font length")
    return data


class Library:
    def __init__(self, root=DEFAULT):
        self.root = Path(root).absolute()
        self.selected = {}
        self.objects = {}
        self.ignored = Counter()

    def scan(self):
        if not self.root.exists():
            return self
        if (self.root.parent == self.root or not safe_item(self.root, True)
                or self.root.resolve() != self.root):
            raise ValueError("invalid font root")
        folders = []
        with os.scandir(self.root) as contents:
            for i, entry in enumerate(contents):
                if i >= 4096:
                    raise OverflowError("too many top-level packages")
                if safe_name(entry.name) and entry.is_dir(follow_symlinks=False):
                    folders.append(Path(entry.path))
        read_bytes = 0
        for folder in sorted(folders):
            container = folder / "fonts"
            if not safe_item(folder, True) or not container.exists() or not safe_item(container, True):
                continue
            for key, filename in NAMES.items():
                path = container / filename
                try:
                    size = path.lstat().st_size
                except FileNotFoundError:
                    continue
                if key in self.selected:
                    self.ignored["duplicate"] += 1
                    continue
                if 256 <= size <= MAX_SIZE:
                    read_bytes += size
                    if read_bytes > 64 * MIB:
                        raise OverflowError("font scan exceeds budget")
                try:
                    data = _read(self.root, path, size)
                    if not valid_font(data):
                        raise ValueError("invalid font")
                except (ValueError, OSError, RuntimeError):
                    self.ignored["invalid"] += 1
                    continue
                digest = hashlib.sha256(data).hexdigest()
                face = Face(path, digest, size)
                self.selected[key] = self.objects[digest] = face
        return self

    def response(self, resource, request, respond):
        values = request.headers.get_all
        hosts, origin, site = values("Host"), values("Origin"), values("Sec-Fetch-Site")
        if (len(hosts) != 1 or not LOOPBACK.fullmatch(hosts[0]) or values("Upgrade")
                or getattr(request, "method", "GET") != "GET" or values("X-Moonlit-Fonts") != ["1"]
                or (origin and origin != ["http://" + hosts[0]]) or (site and site != ["same-origin"])):
            return respond(403)
        if resource == "manifest":
            fonts = {k: {"id": f.digest, "bytes": f.size} for k, f in self.selected.items()}
            data = json.dumps({"v": 1, "fonts": fonts, "issues": self.ignored},
                              separators=(",", ":")).encode()
            return respond(200, data, "application/json; charset=utf-8", {"Cache-Control": "no-store"})
        face = self.objects.get(resource)
        if face is None:
            return respond(404)
        try:
            data = _read(self.root, face.path, face.size)
        except (OSError, RuntimeError, ValueError):
            return respond(404)
        if hashlib.sha256(data).hexdigest() != face.digest:
            return respond(404)
        return private_object(request, respond, data, "font/ttf", face.digest, "X-Moonlit-Fonts")


def load(root=DEFAULT):
    try:
        return Library(root).scan()
    except (OverflowError, OSError, ValueError, RuntimeError):
        bank = Library(root)
        bank.ignored["mount"] += 1
        return bank
