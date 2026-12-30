# SPDX-License-Identifier: GPL-3.0-or-later
"""Read-only, loopback FreeKill art. No URI is ever treated as a filesystem path."""
from collections import Counter
from dataclasses import dataclass
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import stat

from .art_catalog import BLOCKED, SUFFIXES, catalog, classify, normal, totals
from .art_image import inspect_image
from .assets import manifest_response, private_object

BASE = Path(__file__).resolve().parents[1]
DEFAULT = BASE / ".local" / "resource_pak"
PREFIX = "/_local/art/"
MIB = 1024 * 1024
LIMIT = 12 * MIB
MAX_FILES, MAX_NAMES, MAX_BYTES = 6000, 50000, 384 * MIB
INVALID = re.compile(r"[:/\\\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]")


def safe_name(part):
    return (bool(part) and len(part) <= 200 and not part.startswith(".")
            and not part.endswith((" ", ".")) and not INVALID.search(part)
            and normal(part) not in BLOCKED)


def safe_item(path, folder=False):
    meta = path.lstat()
    check = stat.S_ISDIR if folder else stat.S_ISREG
    return (check(meta.st_mode) and not (getattr(meta, "st_file_attributes", 0) & 0x400)
            and (folder or meta.st_nlink == 1))


def read_local(root, path):
    if (not safe_item(root, True) or not safe_item(path)
            or path.resolve(strict=True) != path or not path.is_relative_to(root)):
        raise ValueError("invalid resource location")
    with path.open("rb") as source:
        if not 0 < os.fstat(source.fileno()).st_size <= LIMIT:
            raise ValueError("invalid resource size")
        data = source.read(LIMIT + 1)
    if not 0 < len(data) <= LIMIT:
        raise ValueError("invalid resource data")
    return data


@dataclass(frozen=True, slots=True)
class Picture:
    path: Path
    digest: str
    mime: str
    rank: tuple
    locale: str
    verified: bool
    size: int


class Library:
    """A snapshot. Only validated image IDs enter the public response."""
    def __init__(self, root=DEFAULT):
        self.root = Path(root).absolute()
        self.selected = {}
        self.objects = {}
        self.ignored = Counter()
        self.examples = []
        self.scanned = self.byte_count = 0
        self.native_packs = 0
        self._wire = self._lobby = None

    def note(self, reason, detail=""):
        self.ignored[reason] += 1
        if detail and len(self.examples) < 150:
            self.examples.append([reason, detail])

    def add(self, path, match, data):
        key, priority, locale = match
        mime = inspect_image(data, path.suffix.lower())
        digest = hashlib.sha256(data).hexdigest()
        # Compare to pinned Git tree IDs for provenance, never for access control.
        sha = hashlib.sha1(usedforsecurity=False)
        sha.update(f"blob {len(data)}\0".encode("ascii"))
        sha.update(data)
        same = sha.hexdigest() in catalog()["blobs"].get(key, ())
        rel = path.relative_to(self.root).as_posix()
        rank = (*priority, normal(rel), rel)
        old = self.selected.get(key)
        if old:
            self.note("duplicate" if old.digest == digest else "conflict", key)
            if old.rank <= rank:
                return
        self.selected[key] = Picture(path, digest, mime, rank, locale, same, len(data))

    def scan(self):
        if not self.root.exists():
            return self
        if (not safe_item(self.root, True) or self.root.resolve() != self.root
                or self.root.anchor == str(self.root)):
            raise ValueError("select an ordinary folder, not a drive or link")
        stack = [(self.root, 0)]
        viewed = 0
        while stack:
            folder, depth = stack.pop()
            try:
                with os.scandir(folder) as children:
                    names = []
                    for child in children:
                        viewed += 1
                        if viewed > MAX_NAMES:
                            raise ValueError("too many resource names")
                        if safe_name(child.name):
                            names.append(child.name)
            except OSError:
                self.note("unreadable")
                continue
            # Native skin packages place an icon.png at the package root. This
            # is a layout marker only, never an authorization or a portrait.
            marker = (normal(folder.parent.name) == "resource_pak" or depth == 0)
            for name in sorted(names, key=lambda s: (normal(s), s)):
                path = folder / name
                try:
                    if safe_item(path, True):
                        if depth < 22:
                            stack.append((path, depth + 1))
                        else:
                            self.note("depth")
                        continue
                    if path.suffix.lower() not in SUFFIXES:
                        if path.suffix.lower() == ".zip":
                            self.note("zip")
                        continue
                    if not safe_item(path):
                        self.note("link")
                        continue
                    if marker and normal(name) == "icon.png":
                        self.native_packs += 1
                        continue
                    match = classify((self.root.name, *path.relative_to(self.root).parts))
                    if isinstance(match, str):
                        self.note(match, path.stem[:80] if match in {"ambiguous", "wrong-extension"} else "")
                        continue
                    size = path.stat().st_size
                    if not 0 < size <= LIMIT:
                        self.note("invalid", match[0])
                        continue
                    self.scanned += 1
                    self.byte_count += size
                    if self.scanned > MAX_FILES or self.byte_count > MAX_BYTES:
                        raise OverflowError("resource pack too large")
                    try:
                        self.add(path, match, read_local(self.root, path))
                    except ValueError:
                        self.note("invalid", match[0])
                except OSError:
                    self.note("unreadable")
        self.objects = {pic.digest: pic for pic in self.selected.values()}
        return self

    def report(self):
        versions = catalog()
        return {
            "catalog": versions["version"], "upstreamRevisions": versions["versions"],
            "localRevision": "not inferred from a folder name or a matching file",
            "scanned": self.scanned, "nativePackMarkers": self.native_packs,
            "selected": len(self.selected), "uniqueImages": len(self.objects),
            "bytes": sum(p.size for p in self.objects.values()),
            "kinds": dict(Counter(k.split(":", 1)[0] for k in self.selected)),
            "locales": dict(Counter(p.locale for p in self.selected.values())),
            "issues": dict(self.ignored), "issueExamples": sorted(self.examples),
            "matchedBlob": sorted(k for k, p in self.selected.items() if p.verified),
            "otherLocal": sorted(k for k, p in self.selected.items() if not p.verified),
            **totals(self.selected),
        }

    def manifest(self):
        if self._wire is None:
            content = {"v": 1, "images": {k: p.digest for k, p in sorted(self.selected.items())},
                       "verified": sorted(k for k, p in self.selected.items() if p.verified),
                       "issues": dict(self.ignored)}
            raw = json.dumps(content, separators=(",", ":")).encode("utf-8")
            # Publish a complete pair even if two initial page loads race.
            self._wire = (raw, gzip.compress(raw, compresslevel=4, mtime=0))
        return self._wire

    def lobby(self):
        # A cover and the two waiting-room badges are enough before joining.
        # A private lobby request never enumerates a collection of portraits.
        if self._lobby is None:
            keys = ("ui:lobby", "ui:owner", "ui:ready")
            items = {k: self.selected[k] for k in keys if k in self.selected}
            content = {"v": 1, "partial": len(items) != len(self.selected),
                       "images": {k: p.digest for k, p in items.items()},
                       "verified": [k for k, p in items.items() if p.verified],
                       "issues": dict(self.ignored)}
            raw = json.dumps(content, separators=(",", ":")).encode("utf-8")
            self._lobby = raw, gzip.compress(raw, compresslevel=4, mtime=0)
        return self._lobby

    def read_picture(self, picture):
        return read_local(self.root, picture.path)

    def response(self, resource, request, respond):
        # Host/Upgrade have already been checked by Hub. A web page on another
        # port, a cross-site image tag and untrusted Origins cannot read art.
        headers = request.headers
        site = headers.get_all("Sec-Fetch-Site")
        origin = headers.get_all("Origin")
        if ((site and site != ["same-origin"]) or
                (origin and origin != ["http://" + headers["Host"]])):
            return respond(403)
        if resource in ("manifest", "lobby"):
            if headers.get_all("X-Moonlit-Art") != ["1"]:
                return respond(403)
            pair = self.lobby() if resource == "lobby" else self.manifest()
            return manifest_response(pair, request, respond, "X-Moonlit-Art")
        picture = self.objects.get(resource)
        if picture is None:
            return respond(404)
        try:
            data = self.read_picture(picture)
        except (ValueError, OSError):
            return respond(404)
        if hashlib.sha256(data).hexdigest() != picture.digest:
            return respond(404)
        return private_object(request, respond, data, picture.mime, picture.digest)


def load(root=DEFAULT):
    try:
        return Library(root).scan()
    except (OverflowError, OSError, ValueError, RuntimeError):
        bank = Library(root)
        bank.note("mount")
        return bank
