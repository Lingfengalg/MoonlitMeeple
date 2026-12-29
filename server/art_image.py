# SPDX-License-Identifier: GPL-3.0-or-later
"""Validate local static image containers before serving. The browser decodes pixels."""
import re
from struct import unpack_from
from zlib import crc32


def _require(ok):
    if not ok:
        raise ValueError("Invalid or unsupported static image")


def _size(width, height):
    _require(0 < width <= 8192 and 0 < height <= 8192 and width * height <= 16 * 1024**2)
    return width, height


def _png(data):
    _require(data.startswith(b"\x89PNG\r\n\x1a\n"))
    view = memoryview(data)
    pos = 8
    palette = ended = False
    compressed = None
    prefix = b""  # A zlib header may span multiple IDAT chunks.
    while pos + 12 <= len(data):
        n, tag = unpack_from(">I4s", data, pos)
        end = pos + 8 + n
        _require(end + 4 <= len(data) and tag.isalpha() and tag[2:3].isupper())
        _require(crc32(view[pos + 4:end]) == unpack_from(">I", data, end)[0])
        if pos == 8:
            _require(tag == b"IHDR" and n == 13)
            w, h, bits, color, method, filtr, interlace = unpack_from(">IIBBBBB", data, pos + 8)
            _size(w, h)
            depths = {0: (1, 2, 4, 8, 16), 2: (8, 16), 3: (1, 2, 4, 8), 4: (8, 16), 6: (8, 16)}
            _require(bits in depths.get(color, ()) and method == filtr == 0 and interlace <= 1)
        elif tag == b"PLTE":
            _require(not palette and compressed is None and color not in (0, 4))
            _require(0 < n <= 768 and n % 3 == 0 and (color != 3 or n <= 3 << bits))
            palette = True
        elif tag == b"IDAT":
            _require(not ended and (color != 3 or palette))
            compressed = (compressed or 0) + n
            if len(prefix) < 2:
                prefix += view[pos + 8:end][:2 - len(prefix)].tobytes()
        elif tag == b"IEND":
            _require(compressed and compressed >= 6 and not n and end + 4 == len(data))
            _require(prefix[0] & 15 == 8 and prefix[0] < 128 and (prefix[1] & 32) == 0)
            _require(int.from_bytes(prefix) % 31 == 0)
            return
        else:
            _require(tag[:1].islower() and tag not in (b"acTL", b"fcTL", b"fdAT"))
            ended = compressed is not None
        pos = end + 4
    raise ValueError("Incomplete PNG")


# Entropy data may contain escaped FF, restart markers and fill bytes.
_NEXT_MARKER = re.compile(rb"\xff[^\x00\xd0-\xd7\xff]")


def _jpeg(data):
    _require(data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9"))
    pos = 2
    components = 0
    scanned = False
    while pos + 2 <= len(data):
        _require(data[pos] == 0xff)
        while pos < len(data) and data[pos] == 0xff:
            pos += 1
        _require(pos < len(data))
        tag = data[pos]
        pos += 1
        if tag == 0xd9:
            _require(scanned and pos == len(data))
            return
        _require(pos + 2 <= len(data))
        n = unpack_from(">H", data, pos)[0]
        end = pos + n
        _require(n >= 2 and end <= len(data) - 2)
        if tag in (0xc0, 0xc1, 0xc2):
            _require(not components and n >= 11)
            bits, h, w, components = unpack_from(">BHHB", data, pos + 2)
            _size(w, h)
            _require((bits == 8 or (bits == 12 and tag != 0xc0)) and components and n == 8 + 3 * components)
        elif tag == 0xda:
            _require(n >= 8 and 0 < data[pos + 2] <= components and n == 6 + 2 * data[pos + 2])
            marker = _NEXT_MARKER.search(data, end)
            _require(marker and marker.start() > end)
            end = marker.start()
            scanned = True
        else:
            _require(0xe0 <= tag <= 0xef or tag in (0xc4, 0xdb, 0xdd, 0xfe))
        pos = end
    raise ValueError("Incomplete JPEG")


def _webp(data):
    riff, length, magic = unpack_from("<4sI4s", data)
    _require(riff == b"RIFF" and length + 8 == len(data) and magic == b"WEBP")
    pos = 12
    canvas = frame = None
    while pos + 8 <= len(data):
        tag, n = unpack_from("<4sI", data, pos)
        start = pos + 8
        end = start + n
        _require(end + (n & 1) <= len(data) and (n % 2 == 0 or data[end] == 0))
        _require(tag not in (b"ANIM", b"ANMF"))
        if pos == 12:
            _require(tag in (b"VP8X", b"VP8L", b"VP8 "))
        if tag == b"VP8X":
            _require(pos == 12 and n == 10 and (unpack_from("<I", data, start)[0] & ~0x3c) == 0)
            w = int.from_bytes(data[start + 4:start + 7], "little") + 1
            h = int.from_bytes(data[start + 7:end], "little") + 1
            canvas = _size(w, h)
        elif tag == b"VP8L":
            _require(frame is None and n > 5 and data[start] == 0x2f)
            packed = unpack_from("<I", data, start + 1)[0]
            _require(packed >> 29 == 0)
            frame = _size((packed & 16383) + 1, ((packed >> 14) & 16383) + 1)
        elif tag == b"VP8 ":
            _require(frame is None and n > 10 and data[start] & 1 == 0)
            _require(data[start + 3:start + 6] == b"\x9d\x01\x2a")
            w, h = unpack_from("<HH", data, start + 6)
            frame = _size(w & 16383, h & 16383)
        pos = end + (n & 1)
    _require(pos == len(data) and frame and (not canvas or frame == canvas))


_FORMATS = {
    ".png": (_png, "image/png"),
    ".jpg": (_jpeg, "image/jpeg"),
    ".jpeg": (_jpeg, "image/jpeg"),
    ".webp": (_webp, "image/webp"),
}


def inspect_image(data: bytes, suffix: str) -> str:
    """Return the verified MIME type or raise ValueError. Never inflate image data."""
    _require(isinstance(data, bytes) and 16 <= len(data) <= 12 * 1024**2 and isinstance(suffix, str))
    key = suffix.lower()
    _require(key in _FORMATS)
    check, mime = _FORMATS[key]
    check(data)
    return mime
