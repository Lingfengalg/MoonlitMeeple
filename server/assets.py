# SPDX-License-Identifier: GPL-3.0-or-later
"""Bounded cache for reviewed, public web assets only. Session data never goes here."""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
import gzip
import hashlib
import re

# Keep private responses separate. Revalidate names on every navigation so a
# changed script and its dependent styles can never be mixed across releases.
TEXT = frozenset({".html",".css",".js",".json",".svg"})
EMPTY = b""
_QUALITY = re.compile(r"(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)")


def allows_gzip(offers):
    if not offers:
        return False
    accepts = {}
    for item in ",".join(offers).lower().split(","):
        name, *args = (s.strip() for s in item.split(";"))
        if name not in ("gzip", "*"):
            continue
        q = 1.0
        for arg in args:
            k, eq, value = arg.partition("=")
            if not eq or k.strip() != "q" or not _QUALITY.fullmatch(value.strip()):
                q = 0.0
                break
            q = float(value.strip())
        accepts[name] = q
    return accepts.get("gzip", accepts.get("*",0)) > 0


@dataclass(frozen=True, slots=True)
class Asset:
    body: bytes
    etag: str
    encoding: str


def create_asset(path, compress):
    data = path.read_bytes()
    encoding = ""
    if compress and len(data)>=512:
        encoded = gzip.compress(data, compresslevel=6, mtime=0)
        if len(encoded) + 48 < len(data):
            data, encoding = encoded, "gzip"
    return Asset(data, '"' + hashlib.sha256(data).hexdigest() + '"', encoding)


@lru_cache(maxsize=48)
def _cached(path, modified, size, compress):
    # Only small assets go through this in-memory cache. A changed mtime or
    # size forces a fresh read. The same bytes never depend on cookies.
    return create_asset(path,compress)


def serve_asset(path, request_headers):
    stat = path.stat()
    compress = path.suffix in TEXT and allows_gzip(request_headers.get_all("Accept-Encoding"))
    if stat.st_size <= 512 * 1024:
        asset = _cached(path,stat.st_mtime_ns,stat.st_size,compress)
    else:
        asset = create_asset(path,compress)
    validators = ",".join(request_headers.get_all("If-None-Match")).split(",")
    same = any(x.strip().removeprefix("W/") in ("*",asset.etag) for x in validators)
    headers = {"ETag":asset.etag, "Cache-Control":"private, no-cache"}
    if path.suffix in TEXT:
        headers["Vary"]="Accept-Encoding"
    if asset.encoding:
        headers["Content-Encoding"]=asset.encoding
    return (304 if same else 200), (EMPTY if same else asset.body), headers
