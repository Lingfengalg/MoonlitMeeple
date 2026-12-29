# SPDX-License-Identifier: GPL-3.0-or-later
"""Isolated mount and HTTP contract tests. No player directories or external media."""
from collections import Counter
import gzip
import hashlib
import json
import os
from pathlib import Path
from struct import pack
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from websockets.datastructures import Headers

from server import local_voice as voice


def noise(seed=1, channels=1, samples=240):
    """Tiny synthetic, rapidly decaying noise impulse, unsigned 8-bit PCM."""
    signal = bytes(128 + ((i * 73 + seed * 37 + i * i) % 101 - 50) // (1 + i // 24)
                   for i in range(240))
    signal = (signal[:samples] + b"\x80" * max(0, samples - 240)) * channels
    fmt = pack("<HHIIHH", 1, channels, 8000, 8000 * channels, channels, 8)
    return (b"RIFF" + pack("<I", 36 + len(signal)) + b"WAVEfmt " + pack("<I", 16) + fmt
            + b"data" + pack("<I", len(signal)) + signal)


def put(root, name, payload):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(payload)
    return path


def status(code, body=b"", mime="", headers=None):
    return SimpleNamespace(code=code, body=body, mime=mime, headers=headers or {})


def fetch(bank, resource="manifest", method="GET", **options):
    values = {"Host": "127.0.0.1:8765", "X-Moonlit-Voice": "1", "Sec-Fetch-Site": "same-origin"}
    headers = Headers()
    for name, value in {**values, **options}.items():
        if value is not None:
            for item in value if isinstance(value, list) else [value]:
                headers[name] = item
    request = SimpleNamespace(method=method, headers=headers)
    return bank.response(resource, request, status)


class IndexTest(unittest.TestCase):
    def test_all_frozen_paths_and_alternative_encoding(self):
        rows = json.loads(voice.OUTPUT.read_bytes())["sources"]
        counts = Counter()
        for source, group in rows.items():
            for item in group["entries"]:
                key = item["key"]
                if not key.startswith("audio:"):
                    continue
                counts[key.partition("/")[0]] += 1
                self.assertEqual(voice.catalog()[key], (source, item["blob"]))
                path = item["path"]
                self.assertEqual(voice.classify(path.split("/"))[0], key)
                local = "resource_pak/自用/" + source + "/" + path[:-4] + ".WAV"
                self.assertEqual(voice.classify(local.split("/"))[0], key)
        self.assertEqual(len(voice.catalog()), 5646)
        self.assertEqual(counts, {"audio:skill": 4522, "audio:death": 986,
                                 "audio:card": 67, "audio:win": 58, "audio:system": 13})

    def test_only_known_paths_and_roster_variants(self):
        def match(p):
            return voice.classify(p.split("/"))
        for name in ["system/draw", "system/damage2", "death/caocao", "win/caocao",
                     "skill/jianxiong", "skill/jianxiong1", "skill/jianxiong99", "card/slash",
                     "card/female/slash", "card/male/slash", "card/common/armor"]:
            for ext in voice.MIMES:
                self.assertEqual(match("audio/" + name + ext)[0], "audio:" + name)
        self.assertEqual(match("packages/mobile/audio/death/caocao.wav"), "wrong-extension")
        for path in ["audio/system/win.mp3", "audio/system/lose.mp3", "audio/system/draw.js",
                     "audio/music/draw.mp3", "music/audio/skill/jianxiong1.wav",
                     "audio/skill/jianxiong100.wav", "audio/card/common/slash.wav",
                     "audio/unknown/caocao.wav", "audio/skill/unspecified.wav",
                     "audio/death/caocao.exe.mp3", "audio/death/caocao.mp3:stream",
                     "audio/death/caocao.svg", "/audio/death/caocao.wav", "audio/../death/caocao.wav",
                     "image/audio/system/draw.wav", "audio/audio/system/draw.wav",
                     "soundtrack/audio/system/draw.wav", "音乐/audio/system/draw.wav",
                     "audio/card/common/../slash.mp3", "audio/skill/ji\u202ex.wav"]:
            self.assertIsInstance(match(path), str, path)

    def test_local_effect_keys_do_not_claim_upstream_status(self):
        for n in range(1, 13):
            key = f"audio:skill/mobile_effect{n}"
            path = f"packages/mobile_effect/audio/skill/mobile_effect{n}.mp3"
            self.assertEqual(voice.classify(path.split("/"))[0], key)
            self.assertNotIn(key, voice.catalog())
        for suffix in ("0", "01", "13", "-1", "100", ""):
            path = f"audio/skill/mobile_effect{suffix}.mp3"
            self.assertEqual(voice.classify(path.split("/")), "unknown")

    def test_pcm_bounds_and_disguised_files(self):
        for raw in [noise(), noise(channels=2), noise(samples=120000)]:
            self.assertTrue(voice.valid_audio(raw, ".wav"))
            for ext in [".mp3", ".ogg", ".opus", ".svg"]:
                self.assertFalse(voice.valid_audio(raw, ext))
        for raw in [noise(channels=3), noise(samples=120001), noise()[:-1], noise() + b"trailing",
                    noise()[:12] + bytes(400), b"<script>" * 10, b"ID3" + bytes(100), b""]:
            self.assertFalse(voice.valid_audio(raw, ".wav"))
        for raw in [b"OggS" + bytes(100), b"ID3" + bytes(100), b"\xff\xfb\x90" * 12]:
            for ext in voice.MIMES:
                self.assertFalse(voice.valid_audio(raw, ext))

    def test_compressed_container_boundaries_only(self):
        # Structural headers, not playable fixtures. The browser still must decode real clips.
        frame = b"\xff\xfb\x90\x00" + bytes(413)
        self.assertTrue(voice.valid_audio(frame * 2, ".mp3"))
        self.assertTrue(voice.valid_audio(b"ID3\x04" + bytes(6) + frame, ".mp3"))
        self.assertFalse(voice.valid_audio(frame[:-1], ".mp3"))
        self.assertFalse(voice.valid_audio(frame * 600, ".mp3"))

        # Pinned encoder metadata exceptions never apply to arbitrary uploads.
        tag = b"ID3\x03\x00\x00\x00\x00\x00\x16TENC" + bytes(18) + b" version " + bytes(26)
        for variant in (tag + frame, frame + b"abcd\0\0x"):
            self.assertFalse(voice.valid_audio(variant, ".mp3"))
            with patch.dict(voice.catalog(), {"audio:skill/test": ("test", voice._git_blob(variant))}):
                self.assertTrue(voice.valid_audio(variant, ".mp3"))
                self.assertFalse(voice.valid_audio(variant + b"x", ".mp3"))

        def page(blob, index=0, end=0):
            header = pack("<4sBBQIIIBB", b"OggS", 0, 4 if index else 2, end, 1, index, 0, 1, len(blob))
            return header + blob
        opus = page(b"OpusHead\x01\x01" + bytes(9))
        vorbis = page(b"\x01vorbis" + bytes(4) + b"\x02" + pack("<I", 44100) + bytes(14))
        tail = page(bytes(16), 1, 1200)
        self.assertTrue(voice.valid_audio(opus + tail, ".opus"))
        self.assertTrue(voice.valid_audio(vorbis + tail, ".ogg"))
        self.assertFalse(voice.valid_audio(vorbis + tail, ".opus"))
        self.assertFalse(voice.valid_audio(opus + tail[:-1], ".ogg"))
        self.assertFalse(voice.valid_audio(opus + page(bytes(16), 1, 720001), ".opus"))


class MountTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve() / "resource_pak"
        self.root.mkdir()

    def test_layout_no_unrelated_reads_or_wrong_keys(self):
        allowed = {
            "packages/mobile/audio/win/godguojia.wav": "audio:win/godguojia",
            "packages/tenyear/audio/skill/aishou1.wav": "audio:skill/aishou1",
            "packages/standard/audio/death/caocao.wav": "audio:death/caocao",
            "audio/card/slash.wav": "audio:card/slash",
            "audio/card/female/slash.wav": "audio:card/female/slash",
            "audio/system/draw.wav": "audio:system/draw",
        }
        for idx, name in enumerate(allowed):
            put(self.root, name, noise(idx))
        for name in ["audio/music/draw.wav", "audio/system/win.wav", "audio/system/bgm.wav",
                     "audio/system/lose.wav", "audio/system/draw.js", "audio/skill/unknown.wav",
                     "music/audio/death/caocao.wav", "audio/death/caocao.lua", "script/audio/system/draw.wav",
                     "audio/card/male/song.mp3", "extra/image/audio/system/draw.wav",
                     "packages/mobile/audio/death/caocao.wav", "audio/system/draw.svg", "draw.wav"]:
            put(self.root, name, noise())
        with patch.object(voice, "read_local", wraps=voice.read_local) as opened:
            bank = voice.Library(self.root).scan()
        self.assertEqual(set(bank.selected), set(allowed.values()))
        self.assertEqual({call.args[1].relative_to(self.root).as_posix() for call in opened.call_args_list},
                         set(allowed))
        self.assertEqual(bank.scanned, len(allowed))
        self.assertEqual(bank.ignored["wrong-extension"], 1)
        self.assertEqual(set(voice.load(self.root / "audio").selected),
                         {"audio:system/draw", "audio:card/slash", "audio:card/female/slash"})

    def test_overlay_conflicts_and_provenance(self):
        data = noise(4)
        filename = "audio/death/caocao.wav"
        put(self.root.parent, "packages/standard/" + filename, noise(5))
        put(self.root, "01/packages/standard/" + filename, data)
        put(self.root, "02/packages/standard/" + filename, data)
        put(self.root, "00/zh_TW/packages/standard/" + filename, noise(6))
        key = "audio:death/caocao"
        entry = voice.Library(self.root.parent).scan().selected[key]
        self.assertEqual(entry.path, self.root / "01/packages/standard" / filename)
        self.assertFalse(entry.verified)
        self.assertEqual((entry.size, entry.digest), (len(data), hashlib.sha256(data).hexdigest()))
        git = hashlib.sha1(f"blob {len(data)}\0".encode() + data, usedforsecurity=False).hexdigest()
        with patch.dict(voice.catalog(), {key: ("standard", git)}):
            bank = voice.load(self.root)
            self.assertTrue(bank.selected[key].verified)
            self.assertEqual(json.loads(fetch(bank).body)["verified"], [key])
            self.assertEqual(bank.ignored["duplicate"] + bank.ignored["conflict"], 2)

    def test_private_manifest_and_object_access(self):
        for i, key in enumerate(("draw", "chain", "losehp", "losemaxhp", "recast", "recover", "damage")):
            put(self.root, "audio/system/" + key + ".wav", noise(i))
        bank = voice.load(self.root)
        reply = fetch(bank)
        self.assertEqual(reply.code, 200)
        self.assertNotIn(self.root.name.encode(), reply.body)
        self.assertNotIn(b".wav", reply.body)
        response = json.loads(reply.body)
        self.assertEqual(set(response), {"v", "sounds", "verified", "issues"})
        self.assertEqual((response["v"], response["verified"], response["issues"]), (1, [], {}))
        digest = response["sounds"]["audio:system/draw"]
        self.assertEqual(digest, hashlib.sha256(noise(0)).hexdigest())
        self.assertEqual(gzip.decompress(fetch(bank, **{"Accept-Encoding": "gzip"}).body), reply.body)
        clip = fetch(bank, digest, Host="localhost:8765", Origin="http://localhost:8765")
        self.assertEqual((clip.code, clip.mime, clip.body), (200, "audio/wav", noise(0)))
        self.assertIn("no-store", clip.headers["Cache-Control"])
        self.assertEqual(fetch(bank, **{"If-None-Match":reply.headers["ETag"]}).code, 304)
        self.assertEqual(fetch(bank, **{"If-None-Match":"*", "X-Moonlit-Voice":None}).code, 403)
        cache = {"X-Moonlit-Cache":"1"}
        saved = fetch(bank, digest, **cache)
        self.assertEqual(saved.body, noise(0))
        self.assertIn("private, max-age=604800, immutable", saved.headers["Cache-Control"])
        self.assertIn("X-Moonlit-Voice", saved.headers["Vary"])
        cache["If-None-Match"] = saved.headers["ETag"]
        self.assertEqual(fetch(bank, digest, **cache).code, 304)
        self.assertEqual(fetch(bank, digest, **{**cache,"X-Moonlit-Voice":None}).code, 403)
        for resource in ["manifest", digest]:
            for field, value in [("Host", None), ("Host", "example.test"), ("Host", "127.0.0.1.test"),
                                 ("Origin", "http://localhost:9999"), ("Sec-Fetch-Site", "same-site"),
                                 ("Sec-Fetch-Site", "cross-site"), ("X-Moonlit-Voice", None),
                                 ("X-Moonlit-Voice", "0"), ("X-Moonlit-Voice", ["1", "1"]),
                                 ("Upgrade", "websocket"), ("method", "POST")]:
                self.assertEqual(fetch(bank, resource, **{field: value}).code, 403)
        for resource in [digest + "?arg", digest.upper(), "manifest?x", "audio/system/draw.wav",
                         "../start.py", "%2e%2e%2f", "file:///private", "/"]:
            self.assertEqual(fetch(bank, resource).code, 404)

    def test_replaced_deleted_or_newly_linked_clip_is_not_served(self):
        path = put(self.root, "audio/system/draw.wav", noise())
        bank = voice.load(self.root)
        digest = next(iter(bank.objects))
        path.write_bytes(noise(2))
        self.assertEqual(fetch(bank, digest).code, 404)
        path.unlink()
        self.assertEqual(fetch(bank, digest).code, 404)
        outside = put(self.root.parent, "other.wav", noise())
        os.link(outside, path)
        self.assertEqual(fetch(bank, digest).code, 404)
        with patch.object(voice, "read_local", side_effect=AssertionError("linked file opened")):
            self.assertFalse(bank.scan().selected)
        self.assertEqual(bank.ignored["link"], 1)
        self.assertNotIn(digest.encode(), fetch(bank).body)

    def test_no_traversal_through_linked_directories(self):
        folder = self.root / "audio/system"
        put(folder, "draw.wav", noise())
        bank = voice.load(self.root)
        digest = next(iter(bank.objects))

        # Emulate the same safe_item=False result as Windows junctions without
        # creating links that could require Developer Mode or elevated privileges.
        original = voice.safe_item
        def check(path, folder_flag=False):
            return False if path == folder else original(path, folder_flag)
        with patch.object(voice, "safe_item", side_effect=check):
            self.assertEqual(fetch(bank, digest).code, 404)
            with patch.object(voice, "read_local", side_effect=AssertionError("opened linked path")):
                bank.scan()
            self.assertFalse(bank.selected)
            self.assertEqual(bank.ignored["link"], 1)

    def test_actual_hub_http_routing_without_a_listener(self):
        from server.app import Hub
        put(self.root, "packages/mobile_effect/audio/skill/mobile_effect1.wav", noise())
        hub = Hub(port=8765)
        hub.voice = voice.load(self.root)

        def request(resource, host="127.0.0.1:8765"):
            headers = Headers({"Host": host, "X-Moonlit-Voice": "1", "Sec-Fetch-Site": "same-origin"})
            return hub.http(None, SimpleNamespace(path=voice.PREFIX + resource, headers=headers))

        route = request("manifest")
        self.assertEqual(route.status_code, 200)
        self.assertEqual(request("manifest", "127.0.0.1:8766").status_code, 403)
        index = json.loads(route.body)
        self.assertEqual(index["verified"], [])
        clip = request(index["sounds"]["audio:skill/mobile_effect1"])
        self.assertEqual(clip.status_code, 200)
        self.assertEqual(clip.body, noise())
        self.assertEqual(clip.headers["Content-Type"], "audio/wav")
        self.assertEqual(clip.headers["Cross-Origin-Resource-Policy"], "same-origin")
        self.assertEqual(clip.headers["X-Content-Type-Options"], "nosniff")

    def test_invalid_and_over_budget_mount(self):
        put(self.root, "audio/death/caocao.wav", noise())
        put(self.root, "audio/system/draw.mp3", noise())
        put(self.root, "audio/system/chain.ogg", bytes(voice.LIMIT + 1))
        bank = voice.load(self.root)
        self.assertEqual(bank.ignored["invalid"], 2)
        self.assertEqual(len(bank.selected), 1)
        for limit in ("MAX_NAMES", "MAX_FILES", "MAX_BYTES"):
            with patch.object(voice, limit, 1):
                rejected = voice.load(self.root)
                self.assertEqual(rejected.ignored["mount"], 1)
                self.assertFalse(rejected.selected or rejected.objects)
        self.assertFalse(voice.load(self.root / "absent").selected)
        self.assertEqual(voice.load(self.root / "audio/death/caocao.wav").ignored["mount"], 1)
        with self.assertRaises(ValueError):
            voice.read_local(self.root, self.root.parent / "outside.wav")


if __name__ == "__main__":
    unittest.main()
