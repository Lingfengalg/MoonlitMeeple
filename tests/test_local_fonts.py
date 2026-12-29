# SPDX-License-Identifier: GPL-3.0-or-later
"""Synthetic sfnt directory tests. No bundled font, network, or operating system install."""
import json
from pathlib import Path
from struct import pack, pack_into
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest

from websockets.datastructures import Headers
from server import local_fonts as fonts


def fake_face(value=65):
    # Non-renderable, tiny structural fixture with no usable glyphs.
    tables = {tag: bytearray(length) for tag, length in fonts.REQUIRED.items()}
    pack_into(">I", tables[b"head"], 12, 0x5F0F3CF5)
    pack_into(">H", tables[b"head"], 18, 256)
    pack_into(">IH", tables[b"maxp"], 0, 0x10000, 1)
    pack_into(">H", tables[b"hhea"], 34, 1)
    tables[b"name"] = bytearray(pack(">10H", 0, 1, 18, 3, 1, 2052, 1, 2, 0, value))
    tables[b"cmap"] = bytearray(pack(">4HI2H", 0, 1, 3, 1, 12, 4, 4))
    n = len(tables)
    depth = n.bit_length() - 1
    result = bytearray(pack(">I4H", 0x10000, n, 16 << depth, depth, 16*n-(16 << depth)))
    result.extend(bytes(16*n))
    for i, (key, raw) in enumerate(tables.items()):
        pack_into(">4sIII", result, 12 + 16*i, key, 0, len(result), len(raw))
        result.extend(raw)
        result.extend(bytes(-len(result) % 4))
    return bytes(result)


def fetch(lib, key="manifest", method="GET", **overrides):
    headers = Headers()
    defaults = {"X-Moonlit-Fonts": "1", "Host": "127.0.0.1:8765", "Sec-Fetch-Site": "same-origin"}
    for field, raw in {**defaults, **overrides}.items():
        if raw is not None:
            for item in raw if isinstance(raw, list) else [raw]:
                headers[field] = item
    request = SimpleNamespace(headers=headers, method=method)
    return lib.response(key, request, lambda code, body=b"", mime="", extra=None:
                        SimpleNamespace(code=code, body=body, mime=mime, extra=extra))


class LocalFontTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.files = self.root / "pack" / "fonts"
        self.files.mkdir(parents=True)
        self.path = self.files / "FZLE.ttf"
        self.path.write_bytes(fake_face())

    def test_bounds(self):
        data = self.path.read_bytes()
        self.assertTrue(fonts.valid_font(data))
        for n in (0, 12, 255, len(data)-4):
            self.assertFalse(fonts.valid_font(data[:n]))
        self.assertFalse(fonts.valid_font(data+b"trailer"))
        for start, value in ((0, b"ttcf"), (4, b"\xff\xff"), (12, b"name"),
                             (20, b"\xff\xff\xff\xff"), (24, bytes(4))):
            changed = bytearray(data)
            changed[start:start+len(value)] = value
            self.assertFalse(fonts.valid_font(changed))
        for magic in (b"\x5f\x0f\x3c\xf5",):
            self.assertFalse(fonts.valid_font(data.replace(magic, bytes(4))))

    def test_only_exact_paths(self):
        (self.files / "unknown.ttf").write_bytes(fake_face())
        (self.files / "FZLBGBK.ttf").write_bytes(b"bad")
        (self.files / "simli.ttf").write_bytes(fake_face(66))
        (self.root / "FZLBGBK.ttf").write_bytes(fake_face())
        (self.files.parent / "FZLBGBK.ttf").write_bytes(fake_face())
        lib = fonts.Library(self.root).scan()
        result = fetch(lib)
        self.assertEqual(result.code, 200)
        self.assertEqual(set(json.loads(result.body)["fonts"]), {"fzle", "simli"})
        self.assertNotIn(b".ttf", result.body)
        self.assertNotIn(str(self.root).encode(), result.body)
        self.assertEqual(lib.ignored["invalid"], 1)
        digest = lib.selected["fzle"].digest
        obj = fetch(lib, digest)
        self.assertEqual((obj.code, obj.mime, obj.body), (200, "font/ttf", fake_face()))
        self.assertIn("no-store", obj.extra["Cache-Control"])
        cached = fetch(lib, digest, **{"X-Moonlit-Cache":"1"})
        self.assertIn("private, max-age=604800", cached.extra["Cache-Control"])
        self.assertIn("X-Moonlit-Fonts", cached.extra["Vary"])
        self.assertEqual(fetch(lib, digest, **{"X-Moonlit-Cache":"1", "If-None-Match":cached.extra["ETag"]}).code,304)
        for bad in (digest+"?x", "/"+digest, "FZLE.ttf", "../pack/fonts/FZLE.ttf"):
            self.assertEqual(fetch(lib, bad).code, 404)

    def test_scope_and_header_checks(self):
        lib = fonts.load(self.root)
        for key in ("manifest", lib.selected["fzle"].digest):
            for change in ({"X-Moonlit-Fonts": None}, {"X-Moonlit-Fonts": ["1", "1"]},
                           {"Origin": "http://localhost:8765"}, {"Host": "host.example"},
                           {"Host": ["127.0.0.1", "127.0.0.1"]}, {"Upgrade": "websocket"},
                           {"Sec-Fetch-Site": "cross-site"}, {"method": "POST"}):
                self.assertEqual(fetch(lib, key, **change).code, 403)
            self.assertEqual(fetch(lib, key, Origin="http://127.0.0.1:8765").code, 200)

    def test_changed_content_and_duplicate(self):
        other = self.root / "second" / "fonts" / "FZLE.ttf"
        other.parent.mkdir(parents=True)
        other.write_bytes(fake_face(70))
        lib = fonts.load(self.root)
        self.assertEqual(lib.ignored["duplicate"], 1)
        self.assertEqual(lib.selected["fzle"].path, self.path)
        digest = lib.selected["fzle"].digest
        self.path.write_bytes(fake_face(71))
        self.assertEqual(fetch(lib, digest).code, 404)
        self.path.unlink()
        self.assertEqual(fetch(lib, digest).code, 404)
        self.assertNotIn(digest, fonts.load(self.root).objects)

    def test_hardlink_after_scan(self):
        lib = fonts.load(self.root)
        try:
            (self.root / "alias").hardlink_to(self.path)
        except OSError as e:
            self.skipTest(str(e))
        self.assertEqual(fetch(lib, lib.selected["fzle"].digest).code, 404)
        self.assertFalse(fonts.load(self.root).selected)

    def test_missing_or_invalid_mount(self):
        self.assertFalse(fonts.load(self.root / "absent").selected)
        self.assertTrue(fonts.load(self.path).ignored["mount"])


if __name__ == "__main__":
    unittest.main()
