# SPDX-License-Identifier: GPL-3.0-or-later
"""Exercise the real offline installer using only disposable, synthetic data."""
from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
from io import StringIO
import os
from pathlib import Path
import stat
from struct import pack, pack_into
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import BadZipFile, ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED
from zlib import compress, crc32

from tools import local_media as media

HERO = "packages/standard/image/generals/caocao.png"
SECOND = "packages/standard/image/generals/guanyu.png"
SOUND = "packages/standard/audio/skill/jianxiong1.wav"
EFFECT = "packages/mobile_effect/audio/skill/mobile_effect12.wav"
MARK = "packages/lunarltk-qsgs-ui/image/mark/@quest.png"


def png(value=91):
    """A single pixel generated here, with standard PNG CRCs."""
    def block(tag, body=b""):
        return pack(">I", len(body)) + tag + body + pack(">I", crc32(tag + body))
    return (b"\x89PNG\r\n\x1a\n" + block(b"IHDR", pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + block(b"IDAT", compress(bytes((0, value, 72, 36)))) + block(b"IEND"))


def click():
    """A few milliseconds of non-musical transient noise."""
    signal = bytes(128 + ((13 + i * i * 17) % 67 - 33) // (1 + i // 8) for i in range(96))
    return (b"RIFF" + pack("<I", 36 + len(signal)) + b"WAVEfmt "
            + pack("<IHHIIHH", 16, 1, 1, 8000, 8000, 1, 8) + b"data"
            + pack("<I", len(signal)) + signal)


def sfnt_header():
    """Synthetic table bounds only. No external fonts, glyph outlines or browser rendering."""
    sizes = {**media.fonts.REQUIRED, b"name": 20, b"cmap": 16}
    tables = {tag: bytearray(n) for tag, n in sizes.items()}
    pack_into(">I", tables[b"head"], 12, 0x5F0F3CF5)
    pack_into(">H", tables[b"head"], 18, 1024)
    pack_into(">IH", tables[b"maxp"], 0, 0x10000, 1)
    pack_into(">H", tables[b"hhea"], 34, 1)
    pack_into(">HH", tables[b"name"], 2, 1, 18)
    pack_into(">H", tables[b"cmap"], 2, 1)
    pack_into(">I", tables[b"cmap"], 8, 12)
    n = len(tables)
    shift = n.bit_length() - 1
    result = bytearray(12 + n * 16)
    pack_into(">I4H", result, 0, 0x10000, n, 16 << shift, shift, n * 16 - (16 << shift))
    for index, (tag, payload) in enumerate(sorted(tables.items())):
        result.extend(bytes(-len(result) % 4))
        pack_into(">4s4xII", result, 12 + index * 16, tag, len(result), len(payload))
        result.extend(payload)
    return bytes(result)


def snapshot(root):
    return {p.relative_to(root).as_posix(): sha256(p.read_bytes()).hexdigest()
            for p in root.rglob("*") if p.is_file()}


class InstallerTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.target = self.home / "private" / "resource_pak"

    def tearDown(self):
        # A rejected input or interrupted final rename must not leave staged data.
        self.assertEqual(list(self.target.parent.glob(".media-stage-*")), [])

    def archive(self, rows, name="source.zip", encoding=ZIP_DEFLATED):
        path = self.home / name
        with ZipFile(path, "w", compression=encoding) as out:
            for entry, data in rows:
                out.writestr(entry, data)
        return path

    def folder(self, rows, name="source"):
        root = self.home / name
        for entry, data in rows:
            file = root / entry
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
        return root

    def install(self, *sources, **options):
        return media.install(sources, self.target, **options)

    def test_zip_repeat_then_incremental_and_cross_source_dedup(self):
        rows = [(HERO, png()), (SOUND, click())]
        archive = self.archive(rows)
        original = archive.read_bytes()
        first, made, stats = self.install(archive)
        self.assertTrue(made)
        self.assertRegex(first, r"^media-[0-9a-f]{24}$")
        self.assertEqual((stats["picture"], stats["voice"], stats["bytes"]), (1, 1, len(png()) + len(click())))
        before = snapshot(self.target)
        self.assertEqual(len(before), 2)
        for source in [archive, self.folder(rows), self.archive(rows[::-1], "reverse.zip")]:
            name, made, stats = self.install(source)
            self.assertEqual((name, made, stats["already"]), (first, False, 2))
            self.assertEqual(snapshot(self.target), before)
        update = self.archive(rows + [(SECOND, png(2)), (EFFECT, click())], "update.zip")
        second, made, stats = self.install(update)
        self.assertTrue(made)
        self.assertNotEqual(first, second)
        self.assertEqual((stats["already"], stats["picture"], stats["voice"]), (2, 1, 1))
        self.assertEqual(len(snapshot(self.target / second)), 2)
        self.assertEqual(set(media.art.Library(self.target).scan().selected), {"general:caocao", "general:guanyu"})
        self.assertEqual(set(media.voice.Library(self.target).scan().selected),
                         {"audio:skill/jianxiong1", "audio:skill/mobile_effect12"})
        self.assertEqual(archive.read_bytes(), original)
        full = snapshot(self.target)
        _, made, stats = self.install(update)
        self.assertEqual((made, stats["already"], len(full)), (False, 4, 4))
        self.assertEqual(snapshot(self.target), full)

    def cli(self, archive):
        real_install = media.install
        def isolated(sources, **options):
            return real_install(sources, self.target, **options)
        output = StringIO()
        with patch.object(media, "install", side_effect=isolated), redirect_stdout(output), \
                patch("sys.argv", ["tools.local_media", str(archive)]):
            media.main()
        return output.getvalue()

    def test_cli_repeat_reports_zero_new_bytes_without_touching_default(self):
        archive = self.archive([(HERO, png())])
        self.install(archive)
        output = self.cli(archive)
        self.assertIn("已存在", output)
        self.assertIn("字节 0", output)

    def test_conflicts_never_replace_existing_or_first_selected_record(self):
        one = self.archive([(HERO, png()), ("skin/" + HERO, png()), ("other/" + HERO, png(2))])
        name, _, stats = self.install(one)
        self.assertEqual((stats["duplicate"], stats["conflict"], stats["picture"]), (1, 1, 1))
        self.assertEqual((self.target / name / HERO).read_bytes(), png())
        before = snapshot(self.target)
        two = self.archive([(HERO, png(3))], "changed.zip")
        old, made, stats = self.install(two)
        self.assertEqual((old, made, stats["kept-original"]), (name, False, 1))
        self.assertEqual(snapshot(self.target), before)

    def test_folder_preserves_top_level_audio_and_image(self):
        folder = self.folder([("audio/system/draw.wav", click()), ("image/generals/caocao.png", png())])
        name, made, stats = self.install(folder / "audio", folder / "image")
        self.assertEqual((made, stats["picture"], stats["voice"]), (True, 1, 1))
        self.assertEqual((self.target / name / "audio/system/draw.wav").read_bytes(), click())
        self.assertEqual((self.target / name / "image/generals/caocao.png").read_bytes(), png())

    def test_zip_and_folder_follow_the_same_package_selection(self):
        rows = [("packages/unlisted/image/generals/guanyu.png", png()),
                ("packages/unlisted/audio/skill/jianxiong1.wav", click()),
                ("packages/lunarltk-qsgs-ui/image/generals/caocao.png", png())]
        for src in (self.archive(rows), self.folder(rows)):
            with self.subTest(kind=src.suffix or "folder"):
                with self.assertRaises(ValueError):
                    self.install(src)
                self.assertEqual(snapshot(self.target), {})

    def test_mixed_approved_and_rejected_sources_mount_identical_keys(self):
        rows = [("packages/aaa/image/generals/caocao.png", png(17)),
                ("packages/shzl/audio/skill/jianxiong1.wav", click()),
                ("packages/shzl/audio/skill/jianxiong.wav", click()),
                ("packages/lunarltk-qsgs-ui/image/generals/guanyu.png", png()),
                ("packages/mobile_effect/image/combo/layer_1.png", png(19)),
                (HERO, png()), (EFFECT, click()), (MARK, png())]
        results = []
        for source, target in [(self.archive(rows), self.target), (self.folder(rows), self.home / "other")]:
            name, made, stats = media.install([source], target)
            self.assertEqual((made, stats["picture"], stats["voice"]), (True, 3, 2))
            pictures = media.art.Library(target).scan().selected
            sounds = media.voice.Library(target).scan().selected
            self.assertEqual(set(pictures), {"general:caocao", "skillmark:quest", "mobilefx:combo/layer_1"})
            self.assertEqual(set(sounds), {"audio:skill/jianxiong", "audio:skill/mobile_effect12"})
            self.assertEqual(pictures["general:caocao"].path.read_bytes(), png())
            results.append((name, {key: item.digest for key, item in {**pictures, **sounds}.items()}))
        self.assertEqual(results[0], results[1])

    def test_raw_paths_links_scripts_and_unselected_media_never_open(self):
        # Test absolute/drive paths as pure strings, never as filesystem destinations.
        for raw in ["", "a.png", "/image/card/slash.png", "Z:/image/card/slash.png",
                    "image\\card\\slash.png", "image//card/slash.png", "image/card/slash.png:stream",
                    "nul.txt/image/card/slash.png", "con/image/card/slash.png", "lpt2/image/card/slash.png",
                    ".git/image/card/slash.png", "image/card/slash.png ", "x/" * 19 + HERO,
                    "../" + HERO, "dir./" + HERO, "dir\u202e/" + HERO]:
            self.assertIsNone(media.safe_parts(raw), raw)
        link = ZipInfo("image/generals/guanyu.png")
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        source = self.archive([(link, png()), ("../" + SECOND, png()), ("skin/../" + SECOND, png()),
                               ("CON/" + SECOND, png()), ("node_modules/" + SECOND, png()),
                               ("packages/standard/init.lua", b"-- inert script fixture"),
                               ("packages/standard/image/generals/caocao.png.js", b"/* inert */"),
                               ("image/generals/caocao.svg", b"<svg/>"), ("audio/music/title.wav", click()),
                               ("audio/system/win.wav", click()), ("fonts/FZLE.ttf", sfnt_header()),
                               ("other.zip", b"nested"), (HERO, png())])
        real_open, opened = ZipFile.open, []
        def observe(archive, entry, *args, **kwargs):
            opened.append(entry.filename)
            return real_open(archive, entry, *args, **kwargs)
        with patch.object(ZipFile, "open", observe):
            _, _, stats = self.install(source)
        self.assertEqual(opened, [HERO])
        self.assertGreaterEqual(stats["ignored-path"], 5)
        self.assertEqual(len(snapshot(self.target)), 1)
        self.assertFalse((self.home / SECOND).exists())

    def test_bad_containers_and_only_the_bounded_quest_tail(self):
        suffix = bytes(28) + png()[-12:]
        rows = [(HERO, png() + suffix), (SECOND, png()[:-1] + b"\0"), (MARK, png() + suffix),
                ("image/generals/liubei.jpg", png()), (SOUND, b"ID3" + bytes(120)),
                ("audio/system/draw.wav", png()), (EFFECT, click()), ("fonts/FZLE.ttf", png())]
        name, made, stats = self.install(self.archive(rows), include_fonts=True)
        self.assertTrue(made)
        self.assertEqual((stats["invalid-picture"], stats["invalid-voice"], stats["invalid-font"]),
                         (3, 2, 1))
        self.assertEqual(stats["bounded-png"], 1)
        self.assertEqual((self.target / name / MARK).read_bytes(), png())
        self.assertEqual(set(snapshot(self.target / name)), {MARK, EFFECT})
        self.assertEqual(stats["bytes"], len(png()) + len(click()))
        invalid = self.archive([(HERO, png()[:-1]), (SOUND, png())], "invalid.zip")
        before = snapshot(self.target)
        with self.assertRaises(ValueError):
            self.install(invalid)
        self.assertEqual(snapshot(self.target), before)

    def test_optional_fonts_are_scoped_and_canonicalized_for_both_sources(self):
        header = sfnt_header()
        rows = [("fonts/fzle.ttf", header), ("fonts/arbitrary.ttf", header)]
        for source in (self.archive(rows), self.folder(rows)):
            with self.assertRaises(ValueError):
                self.install(source)
        first, made, stats = self.install(self.folder(rows), include_fonts=True)
        self.assertEqual((made, stats["font"]), (True, 1))
        self.assertEqual(set(snapshot(self.target / first)), {"fonts/FZLE.ttf"})
        self.assertEqual(set(media.fonts.Library(self.target).scan().selected), {"fzle"})
        name, made, stats = self.install(self.archive(rows), include_fonts=True)
        self.assertEqual((name, made, stats["already"]), (first, False, 1))

    def test_disallowed_earlier_folder_and_hard_links_do_not_shadow_real_record(self):
        unknown = "packages/aaa/image/generals/caocao.png"
        source = self.folder([(unknown, png(1)), (HERO, png(2)), ("other.png", png(3))])
        os.link(source / "other.png", source / SECOND)
        name, _, stats = self.install(source)
        self.assertEqual(stats["picture"], 1)
        self.assertEqual(set(snapshot(self.target / name)), {"source/" + HERO})
        self.assertEqual((self.target / name / "source" / HERO).read_bytes(), png(2))
        with self.assertRaises(ValueError):
            self.install(source / "packages/aaa")

    def test_ratio_and_individual_size_limits_precede_content_reads(self):
        # A 64 KiB zero buffer exceeds the ratio cap without allocating a big archive.
        source = self.archive([(HERO, bytes(65536)), (SECOND, png()), (SOUND, click())])
        with ZipFile(source) as z:
            entry = z.getinfo(HERO)
            self.assertGreater(entry.file_size, 500 * entry.compress_size)
        original, opened = ZipFile.open, []
        def track(archive, entry, *args, **kwargs):
            opened.append(entry.filename)
            return original(archive, entry, *args, **kwargs)
        with patch.object(media.voice, "LIMIT", len(click()) - 1), patch.object(ZipFile, "open", track):
            name, _, stats = self.install(source)
        self.assertEqual(opened, [SECOND])
        self.assertEqual(stats["ignored-encoding"], 2)
        self.assertEqual(set(snapshot(self.target / name)), {SECOND})

    def test_input_overlap_wrong_kind_count_and_path_budgets(self):
        folder = self.folder([(HERO, png())])
        source = self.archive([(HERO, png()), (SECOND, png(2))])
        for chosen in [(), (self.home,), (self.target,), (self.target / "child",),
                       (self.home / "absent",), (folder / HERO,), (source,) * 13]:
            with self.subTest(arguments=len(chosen)), self.assertRaises(ValueError):
                self.install(*chosen)
        with patch.object(media, "MAX_ZIP", source.stat().st_size - 1), self.assertRaises(ValueError):
            self.install(source)
        with patch.object(media, "MAX_PATHS", 1):
            for item in [source, folder]:
                with self.assertRaises(ValueError):
                    self.install(item)
        self.assertEqual(snapshot(self.target), {})

    def test_aggregate_limits_abort_both_empty_and_existing_imports(self):
        two = self.archive([(HERO, png()), (SECOND, png(2))])
        limits = [("MAX_FILES", 1), ("MAX_BYTES", len(png()) + len(png(2)) - 1)]
        for key, value in limits:
            with patch.object(media.art, key, value), self.assertRaises(ValueError):
                self.install(two)
            self.assertEqual(snapshot(self.target), {})
        self.install(self.archive([(HERO, png())], "first.zip"))
        before = snapshot(self.target)
        update = self.archive([(SOUND, click()), (SECOND, png(2))], "update.zip")
        for key, value in limits:
            with patch.object(media.art, key, value), self.assertRaises(ValueError):
                self.install(update)
            self.assertEqual(snapshot(self.target), before)

    def test_runtime_tree_budget_counts_implicit_directories_and_existing_mount(self):
        # Each ZIP row creates several directories plus the media-... wrapper.
        # A single row can exceed the *mounted* entry budget independently of MAX_PATHS.
        first = self.archive([(HERO, png())])
        count = 1 + len(Path(HERO).parts)
        with patch.object(media.art, "MAX_NAMES", count - 1), self.assertRaises(ValueError):
            self.install(first)
        self.assertEqual(snapshot(self.target), {})
        with patch.object(media.art, "MAX_NAMES", count):
            self.assertTrue(self.install(first)[1])
            self.assertEqual(len(media.art.Library(self.target).scan().selected), 1)
        before = snapshot(self.target)
        update = self.archive([(SECOND, png(33))], "next.zip")
        with patch.object(media.voice, "MAX_NAMES", 2 * count - 1), self.assertRaises(ValueError):
            self.install(update)
        self.assertEqual(snapshot(self.target), before)
        with patch.object(media.art, "MAX_NAMES", 2 * count):
            self.assertTrue(self.install(update)[1])
            self.assertEqual(len(media.art.Library(self.target).scan().selected), 2)

    def test_crc_failure_after_first_input_preserves_existing_install(self):
        self.install(self.archive([(HERO, png())]))
        before = snapshot(self.target)
        good = self.archive([(SOUND, click())], "good.zip")
        corrupt = self.archive([(SECOND, png(12))], "bad.zip", ZIP_STORED)
        contents = bytearray(corrupt.read_bytes())
        contents[contents.index(png(12)) + 15] ^= 1
        corrupt.write_bytes(contents)
        with self.assertRaises(BadZipFile):
            self.install(good, corrupt)
        self.assertEqual(snapshot(self.target), before)

    def test_malformed_deflate_stream_reports_cli_error_with_no_partial_files(self):
        self.install(self.archive([(HERO, png())]))
        before = snapshot(self.target)
        source = self.archive([(SECOND, png(3)), (SOUND, click())], "broken-stream.zip")
        with ZipFile(source) as z:
            entry = z.getinfo(SOUND)
            offset = entry.header_offset + 30 + len(entry.filename.encode()) + len(entry.extra)
        raw = bytearray(source.read_bytes())
        raw[offset] |= 0x06  # Reserved DEFLATE block type, distinct from a CRC mismatch.
        source.write_bytes(raw)
        diagnostic = StringIO()
        with redirect_stderr(diagnostic), self.assertRaises(SystemExit) as failure:
            self.cli(source)
        self.assertEqual(failure.exception.code, 2)
        self.assertNotIn("Traceback", diagnostic.getvalue())
        self.assertEqual(snapshot(self.target), before)

    def test_interrupted_final_rename_and_changed_existing_directory(self):
        archive = self.archive([(HERO, png())])
        first, _, _ = self.install(archive)
        before = snapshot(self.target)
        update = self.archive([(SOUND, click()), (SECOND, png(2))], "update.zip")
        with patch.object(Path, "rename", side_effect=PermissionError("simulated locked directory")), \
                self.assertRaises(PermissionError):
            self.install(update)
        self.assertEqual(snapshot(self.target), before)
        self.assertEqual(list(self.target.iterdir()), [self.target / first])
        original = self.target / first / HERO
        original.write_bytes(b"tampered test file")
        with self.assertRaises(ValueError):
            self.install(archive)
        self.assertEqual(original.read_bytes(), b"tampered test file")


if __name__ == "__main__":
    unittest.main()
