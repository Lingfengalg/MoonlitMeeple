# SPDX-License-Identifier: GPL-3.0-or-later
"""The transfer path must be narrower than the personal workspace."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest
import zipfile

from test_local_media import png, click, sfnt_header, HERO, SECOND, SOUND
from tools import local_media as local
from tools import private_pack as media


class TransferTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.private = self.home / ".local"
        self.target = self.private / "resource_pak"
        source = self.home / "my-private-folder.zip"
        with zipfile.ZipFile(source, "w") as out:
            for key, data in ((HERO, png()), (SECOND, png()), (SOUND, click()),
                              ("fonts/FZLE.ttf", sfnt_header()), ("autorun.js", b"not media")):
                out.writestr(key, data)
        local.install([source], self.target, include_fonts=True)
        (self.private / "game.private").write_text("do-not-share")
        (self.target / "config.ini").write_text("exclude-these-settings")
        self.result = media.build(self.private)
        self.archive = self.home / self.result["archive"]

    def tamper(self, edit):
        path = self.private / "private-transfer" / "draft.zip"
        with zipfile.ZipFile(self.archive) as original:
            files = {n: original.read(n) for n in original.namelist()}
        index = json.loads(files.pop("index.json"))
        edit(index, files)
        with zipfile.ZipFile(path, "x") as bundle:
            media.add_item(bundle, "index.json", json.dumps(index).encode())
            for k, v in files.items():
                media.add_item(bundle, k, v)
        digest = media.file_hash(path)
        path.rename(path.with_name("media-" + digest + ".zip"))
        with self.assertRaises(ValueError):
            media.restore(digest, self.private)
        self.assertFalse(list((self.private / "private-packs").iterdir()))
        self.assertEqual((self.private / "game.private").read_text(), "do-not-share")

    def test_independent_round_trip_dedup_and_repeat(self):
        self.assertEqual(self.result["unique"], 3)
        self.assertEqual(self.result, media.build(self.private))
        self.assertEqual(self.result["picture"], 2)
        with zipfile.ZipFile(self.archive) as f:
            self.assertEqual(len(f.infolist()), 4)
            for value in [b"game.private", b"do-not-share", b"config.ini", b"my-private", b"autorun"]:
                self.assertNotIn(value, f.read("index.json"))
        dest = media.restore(self.result["sha256"], self.private)
        self.assertEqual(dest, media.restore(self.result["sha256"], self.private))
        self.assertEqual(media.inventory(self.home / dest["packDir"])[0], media.inventory(self.target)[0])

    def test_non_media_and_oversized_manifest_rejected(self):
        self.tamper(lambda index, files: files.update({"autorun.txt": b"cannot import"}))
        self.tamper(lambda index, files: index.update(items=index["items"] * 4000))

    def test_reject_traversal_and_duplicate(self):
        self.tamper(lambda index, files: index["items"][0].__setitem__(2, "../hidden.png"))
        self.tamper(lambda index, files: index["items"].append(index["items"][0]))
        self.assertFalse((self.private / "hidden.png").exists())

    def test_refuse_corruption_before_activation(self):
        def damage(index, files):
            key = index["items"][0][-1]
            files[key] = b"x" * len(files[key])
        self.tamper(damage)
        self.archive.write_bytes(b"bad zip")
        with self.assertRaises(ValueError):
            media.restore(self.result["sha256"], self.private)

    def test_recheck_rejects_forged_file_even_when_checksum_agrees(self):
        def forge(index, files):
            row = next(r for r in index["items"] if r[0] == "voice")
            data = b"x" * row[3]
            del files[row[4]]
            row[4] = media.hashlib.sha256(data).hexdigest()
            files[row[4]] = data
        self.tamper(forge)

    def test_cannot_overwrite_damaged_prior_snapshot(self):
        restored = media.restore(self.result["sha256"], self.private)
        portrait = next((self.home / restored["packDir"]).rglob("caocao.png"))
        portrait.write_bytes(png(3))
        with self.assertRaises(ValueError):
            media.restore(self.result["sha256"], self.private)
        self.assertEqual(portrait.read_bytes(), png(3))

    def test_outside_importer_media_not_included(self):
        extra = self.target / "other" / "image/generals/liubei.png"
        extra.parent.mkdir(parents=True)
        extra.write_bytes(png())
        with self.assertRaises(ValueError):
            media.build(self.private)


if __name__ == "__main__":
    unittest.main()
