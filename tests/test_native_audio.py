# SPDX-License-Identifier: GPL-3.0-or-later
"""Desktop cue gate. No playback, personal media, live directory or network access."""
from hashlib import sha256
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from server import local_voice as voice
from tools import local_media


# Synthetic MPEG-1 Layer III frame with a zero payload. Never played or shipped as media.
FRAME = b"\xff\xfb\x90\0" + bytes(413)
WIN = "audio:system/win"
LOSE = "audio:system/lose"


def pin(data):
    return len(data), sha256(data).hexdigest()


class NativeAudioTest(unittest.TestCase):
    def test_browser_and_server_share_only_the_fourteen_desktop_fingerprints(self):
        ids = {"gamestart", "ready", "win", "lose"}
        ids.update(f"{base}{n}" for base in ("egg", "flower", "fly", "shoe", "wine") for n in (1, 2))
        expected = {"audio:system/" + name for name in ids}
        self.assertEqual(set(voice.NATIVE_EVENTS), expected)
        self.assertTrue(expected.isdisjoint(voice.catalog()))
        self.assertEqual(len(voice.catalog()), 5646)
        js = (Path(__file__).resolve().parents[1] / "web/voice.js").read_text(encoding="utf-8")
        records = re.findall(r"\['(audio:system/[a-z0-9]+)',(\d+),'([a-f0-9]{64})','[^']+'\]", js)
        self.assertEqual(len(records), 14)
        self.assertEqual({key: (int(size), sha) for key, size, sha in records}, voice.NATIVE_EVENTS)
        self.assertEqual(len({sha for _, sha in voice.NATIVE_EVENTS.values()}), 14)
        for key, (length, _) in voice.NATIVE_EVENTS.items():
            self.assertFalse(voice.native_match(key, bytes(length)))

    def test_filename_alone_remains_insufficient(self):
        for key in voice.NATIVE_EVENTS:
            raw = "audio/" + key.removeprefix("audio:") + ".mp3"
            self.assertIsInstance(voice.classify(raw.split("/")), str)
            for prefix in ("", "FreeKill-release/", "resource_pak/media-123/"):
                parts = (prefix + raw).split("/")
                self.assertEqual(voice.native_candidate(parts), key)
                self.assertEqual(local_media.approved(parts)[0:2], ("voice", key))
            for wrong in (raw.replace(".mp3", ".wav"), raw + ".js", "image/" + raw, "music/" + raw,
                          "packages/standard/" + raw, "scripts/" + raw, "../" + raw, "audio/" + raw):
                self.assertIsNone(voice.native_candidate(wrong.split("/")), wrong)
        for name in ("bgm", "theme", "intro", "win2", "egg3", "gamestart2", "custom"):
            parts = f"audio/system/{name}.mp3".split("/")
            self.assertIsNone(voice.native_candidate(parts))
            self.assertIsNone(local_media.approved(parts))
        self.assertFalse(voice.native_match("audio:system/bgm", FRAME))

    def test_event_identity_integrity_and_container_are_all_required(self):
        changed = FRAME[:-1] + b"\x01"
        with patch.dict(voice.NATIVE_EVENTS, {WIN: pin(FRAME), LOSE: pin(changed)}):
            self.assertTrue(voice.native_match(WIN, FRAME))
            self.assertTrue(voice.native_match(LOSE, changed))
            self.assertFalse(voice.native_match(WIN, changed))
            self.assertFalse(voice.native_match(LOSE, FRAME))
            self.assertFalse(voice.native_match(WIN, FRAME + bytes(1)))
        malformed = b"ID3" + bytes(414)
        with patch.dict(voice.NATIVE_EVENTS, {WIN: pin(malformed)}):
            self.assertFalse(voice.native_match(WIN, malformed))

    def test_ordinary_library_ignores_music_and_rejects_wrong_size_before_reading(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp).resolve() / "audio"
            (root / "system").mkdir(parents=True)
            for name in ("win.mp3", "lose.mp3", "bgm.mp3", "ready.wav", "wine3.mp3", "theme.mp3"):
                (root / "system" / name).write_bytes(FRAME)
            with patch.dict(voice.NATIVE_EVENTS, {WIN: pin(FRAME)}), \
                    patch.object(voice, "read_local", wraps=voice.read_local) as read:
                bank = voice.Library(root).scan()
            self.assertEqual([call.args[1].name for call in read.call_args_list], ["win.mp3"])
            self.assertEqual(set(bank.selected), {WIN})
            self.assertFalse(bank.selected[WIN].verified)
            manifest = json.loads(bank.manifest()[0])
            self.assertEqual(manifest["sounds"], {WIN: pin(FRAME)[1]})
            self.assertEqual(manifest["verified"], [])
            self.assertEqual(bank.ignored["invalid"], 1)

    def test_folder_and_zip_reject_impostors_before_installing_a_single_valid_clip(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            source, archive = root / "source", root / "source.zip"
            offered = {"audio/system/win.mp3": FRAME, "audio/system/lose.mp3": FRAME,
                       "audio/system/ready.wav": FRAME, "audio/system/bgm.mp3": b"excluded"}
            with ZipFile(archive, "w") as z:
                for rel, data in offered.items():
                    file = source / rel
                    file.parent.mkdir(parents=True, exist_ok=True)
                    file.write_bytes(data)
                    z.writestr(rel, data)
            target = root / "mount"
            for src in [source, archive]:
                with self.assertRaises(ValueError):
                    local_media.install([src], target)
            self.assertFalse(list(target.iterdir()))
            with patch.dict(voice.NATIVE_EVENTS, {WIN: pin(FRAME)}):
                for i, src in enumerate([source, archive]):
                    dest = root / f"approved-{i}"
                    _, made, stats = local_media.install([src], dest)
                    self.assertTrue(made)
                    self.assertEqual((stats["voice"], stats["invalid-voice"]), (1, 1))
                    self.assertEqual(set(voice.Library(dest).scan().selected), {WIN})
                    self.assertEqual([file.name for file in dest.rglob("*") if file.is_file()], ["win.mp3"])


if __name__ == "__main__":
    unittest.main()
