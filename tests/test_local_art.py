# SPDX-License-Identifier: GPL-3.0-or-later
"""Run with 'python -m tools.offline'. All files here are disposable test data."""
import gzip
import hashlib
import json
from pathlib import Path
from struct import pack
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from zlib import compress, crc32

from websockets.datastructures import Headers

from server.app import Hub
from server.art_catalog import catalog, classify, totals
from server.local_art import Library, PREFIX, load


def chunk(tag, data):
    return pack(">I", len(data)) + tag + data + pack(">I", crc32(tag+data))


def swatch(variant=0):
    # Abstract test pattern only. No photos, existing art or audio.
    w, h = 64, 80
    data = bytearray()
    for y in range(h):
        data.append(0)
        for x in range(w):
            rim = min(x, w-1-x, y, h-1-y)
            line = 15 <= abs(x-w//2) + abs(y-h//2) <= 17
            data.extend((245, 210, 154) if line or rim in (2, 4) else
                        ((32+variant*41)%200, 70+y, 76+(x+y)%36))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", compress(data)) + chunk(b"IEND", b""))


def put(root, name, data):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path


def fixture(root):
    """Generate no files in the user's default pack directory."""
    base = "packages/standard/image/generals/"
    for number, name in enumerate(["caocao", "zhangfei", "liubei", "guanyu", "zhaoyun"]):
        put(root, base + name + ".png", swatch(number))
    put(root, base + "avatar/liubei.png", swatch(15))
    put(root, base + "avatar/lvbu.png", swatch(19))
    put(root, "packages/mobile/image/generals/m_ex__bulianshi.png", swatch(7))
    put(root, "packages/tenyear/image/generals/ty_ex__guohuai.png", swatch(8))
    put(root, "packages/tenyear/image/generals/dual/caimaozhangyun.png", swatch(9))
    for number, key in enumerate(["rende", "paoxiao", "jianxiong", "m_ex__anxu"]):
        put(root, "image/skill/" + key + ".png", swatch(21+number))
    for number, key in enumerate(catalog()["cards"]):
        put(root, "image/card/" + key[5:] + ".png", swatch(32 + number))
    for i in range(3):
        put(root, f"image/anim/damage/{i}.png", swatch(76+i))


class DirectoryTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name).resolve()
        self.hub = Hub()

    def request(self, name, **headers):
        headers.setdefault("Host", "127.0.0.1:8765")
        return self.hub.http(None, SimpleNamespace(path=PREFIX + name, headers=Headers(headers)))

    def test_raw_and_qualified_ids_and_language(self):
        def match(path):
            return classify(path.split("/"))
        self.assertEqual(match("tenyear/image/generals/ty_ex__guohuai.jpg")[0], "general:ty_ex__guohuai")
        self.assertEqual(match("mobile/image/generals/m_shi2__zhouyu.jpg")[0], "general:m_shi2__zhouyu")
        self.assertEqual(match("image/generals/tymou2__zhouyu.jpg")[0], "general:tymou2__zhouyu")
        self.assertEqual(match("image/generals/ty_sp__guanyu.png")[0], "general:ty_sp__guanyu")
        self.assertEqual(match("image/generals/关羽.png"), "ambiguous")
        self.assertEqual(match("packages/tenyear/image/generals/m_ex__bulianshi.jpg"), "wrong-extension")
        self.assertEqual(match("resource_pak/美化/packages/mobile/image/zh_CN/generals/m_ex__bulianshi.png")[2], "zh-cn")
        self.assertEqual(match("image/skill/icon/rende.webp")[0], "skill:rende")
        self.assertEqual(match("audio/image/generals/caocao.jpg"), "excluded")
        self.assertEqual(match("image/generals/randomsecret.png"), "unknown")
        self.assertEqual(match("image/generals/dual/caimaozhangyun.png")[0], "dual:caimaozhangyun")

    def test_real_counts_and_no_inflation(self):
        expected = {"standard": (25, 25), "mobile": (152, 143),
                    "tenyear": (618, 606), "fusion": (745, 724)}
        empty = totals({})
        for pool, (total, upstream) in expected.items():
            section = empty["pools"][pool]
            self.assertEqual((section["matched"], section["total"], section["upstream"]), (0, total, upstream))
        fixture(self.folder)
        bank = Library(self.folder).scan()
        coverage = bank.report()
        self.assertEqual(coverage["cards"]["matched"], 43)
        self.assertEqual(coverage["skills"]["matched"], 4)
        self.assertEqual(coverage["pools"]["fusion"]["matched"], 7)
        self.assertEqual(coverage["pools"]["fusion"]["avatarOnly"], 1)
        self.assertEqual(coverage["pools"]["fusion"]["fallback"], 737)
        self.assertEqual(coverage["pools"]["mobile"]["matched"], 6)
        self.assertEqual(coverage["pools"]["tenyear"]["matched"], 6)
        self.assertFalse(coverage["matchedBlob"])
        self.assertEqual(len(bank.selected), 60)

    def test_overlay_precedence_corruption_and_bounds(self):
        one, two = swatch(1), swatch(2)
        put(self.folder, "packages/standard/image/generals/caocao.png", one)
        for prefix in ["resource_pak/01", "resource_pak/02"]:
            put(self.folder, prefix+"/packages/standard/image/generals/caocao.png", two)
        put(self.folder, "resource_pak/00/packages/standard/image/zh_TW/generals/caocao.png", one)
        put(self.folder, "packages/mobile/image/generals/caocao.png", one)
        put(self.folder, "image/generals/guanyu.png", b"not a picture")
        put(self.folder, "image/generals/ty_ex__guohuai.jpg", one)
        put(self.folder, "image/generals/secret.png", two)
        put(self.folder, "audio/image/generals/zhaoyun.png", two)
        bank = Library(self.folder).scan()
        self.assertEqual(set(bank.selected), {"general:caocao"})
        self.assertEqual(bank.selected["general:caocao"].digest, hashlib.sha256(two).hexdigest())
        self.assertEqual(bank.ignored["invalid"], 2)
        self.assertEqual(bank.ignored["wrong-extension"], 1)
        self.assertEqual(bank.ignored["duplicate"] + bank.ignored["conflict"], 3)
        with patch("server.local_art.MAX_NAMES", 2):
            self.assertEqual(load(self.folder).ignored["mount"], 1)
        with patch("server.local_art.MAX_BYTES", 2):
            self.assertEqual(load(self.folder).ignored["mount"], 1)

    def test_manifest_is_private_and_by_content_only(self):
        fixture(self.folder)
        self.hub.art = Library(self.folder).scan()
        auth = {"X-Moonlit-Art": "1", "Sec-Fetch-Site": "same-origin"}
        self.assertEqual(self.request("manifest").status_code, 403)
        for key, value in [("Host", "untrusted.invalid"), ("Origin", "https://untrusted.invalid"),
                           ("Sec-Fetch-Site", "cross-site"), ("Sec-Fetch-Site", "same-site")]:
            self.assertEqual(self.request("manifest", **{**auth, key: value}).status_code, 403)
        self.assertEqual(self.request("lobby").status_code,403)
        self.assertEqual(self.request("lobby", **{**auth,"Sec-Fetch-Site":"same-site"}).status_code,403)
        lobby = self.request("lobby", **auth)
        self.assertTrue(json.loads(lobby.body)["partial"])
        self.assertNotIn(b"general:", lobby.body)
        self.assertLess(len(lobby.body),1024)
        self.assertEqual(self.request("lobby", **{**auth,"If-None-Match":lobby.headers["ETag"]}).status_code,304)
        raw = self.request("manifest", **auth)
        self.assertEqual(raw.status_code, 200)
        self.assertNotIn(b"packages", raw.body)
        self.assertNotIn(self.folder.name.encode(), raw.body)
        zipped = self.request("manifest", **{**auth, "Accept-Encoding": "gzip"})
        self.assertEqual(gzip.decompress(zipped.body), raw.body)
        self.assertIn("private", zipped.headers["Cache-Control"])
        self.assertIn("X-Moonlit-Art", zipped.headers["Vary"])
        tag = zipped.headers["ETag"]
        check = {**auth, "Accept-Encoding": "gzip", "If-None-Match": 'W/' + tag}
        warm = self.request("manifest", **check)
        self.assertEqual((warm.status_code, warm.body), (304, b""))
        self.assertNotIn("Content-Length", warm.headers)
        self.assertEqual(self.request("manifest", **{**check,"X-Moonlit-Art":"0"}).status_code,403)
        self.assertEqual(self.request("manifest", **{**check,"X-Moonlit-Rescan":"1"}).status_code,200)
        self.assertEqual(self.request("manifest", **{**auth,"If-None-Match":tag}).status_code,200)
        key = json.loads(raw.body)["images"]["general:liubei"]
        for path in ["../start.py", "manifest?test=1", "image/generals/caocao.png", key + "%2F"]:
            self.assertEqual(self.request(path, **auth).status_code, 404)
        response = self.request(key)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Content-Type"], "image/png")
        self.assertEqual(hashlib.sha256(response.body).hexdigest(), key)
        self.assertEqual(response.headers["Cross-Origin-Resource-Policy"], "same-origin")
        self.assertEqual(self.request(key, **{"Sec-Fetch-Site":"cross-site"}).status_code, 403)
        self.assertEqual(self.request(key, **{"If-None-Match":response.headers["ETag"]}).status_code, 304)
        self.hub.art.selected["general:liubei"].path.write_bytes(swatch(14))
        self.assertEqual(self.request(key).status_code, 404)

    def test_copy_filters_media_and_never_overwrites(self):
        from tools.local_art import install
        src = self.folder / "original"
        dst = self.folder / "private" / "resource_pak"
        packet = "resource_pak/sk01/packages/standard/image/generals/caocao.png"
        put(src, packet, swatch(0))
        put(src, "resource_pak/sk01/icon.png", swatch(1))
        put(src, "resource_pak/sk01/init.lua", b"-- must never execute")
        put(src, "audio/death/caocao.mp3", b"not audio")
        put(src, "image/card/unknown-script.png", b"not an image")
        self.assertEqual(Library(src).scan().native_packs, 1)
        first, changed = install(src, dst)
        self.assertTrue(changed)
        self.assertEqual((dst/first/packet).read_bytes(), swatch(0))
        self.assertEqual(sum(p.is_file() for p in dst.rglob("*")), 1)
        self.assertEqual(install(src, dst), (first, False))
        self.assertTrue((src/"resource_pak/sk01/icon.png").is_file())
        put(src, packet, swatch(1))
        second, changed = install(src, dst)
        self.assertTrue(changed)
        self.assertNotEqual(first, second)
        self.assertEqual((dst/first/packet).read_bytes(), swatch(0))
        self.assertEqual(Library(dst).scan().ignored["conflict"], 1)
        with self.assertRaises(ValueError):
            install(dst, dst)

    def test_index_consistency(self):
        catalog_path = Path(__file__).resolve().parents[1] / "web/free-resources.json"
        count = 0
        for source, data in json.loads(catalog_path.read_bytes())["sources"].items():
            for item in data["entries"]:
                if item["key"].startswith("audio:"):
                    continue
                resolved = classify(item["path"].split("/"))
                self.assertIsInstance(resolved, tuple, (source, item["path"], resolved))
                self.assertEqual(resolved[0], item["key"])
                count += 1
        self.assertEqual(count, 2098)


if __name__ == "__main__":
    unittest.main()
