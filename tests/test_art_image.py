# SPDX-License-Identifier: GPL-3.0-or-later
"""Self-contained static container checks. No personal files or media downloads."""
import unittest
from pathlib import Path
from struct import pack
from zlib import compress, crc32

from server.art_image import inspect_image


def chunk(tag, body=b""):
    return pack(">I", len(body)) + tag + body + pack(">I", crc32(tag + body))


def png(w=1, h=1, extra=b""):
    header = pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0)
    row = compress(bytes(w + 1))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + extra
            + chunk(b"IDAT", row[:1]) + chunk(b"IDAT", row[1:]) + chunk(b"IEND"))


def riff(tag, body):
    return tag + pack("<I", len(body)) + body + bytes(len(body) & 1)


def webp(*chunks):
    return riff(b"RIFF", b"WEBP" + b"".join(chunks))


# One 1x1 black VP8L pixel. Simple, single-symbol Huffman codes for G, R, B, A, distance.
PIXEL = riff(b"VP8L", b"/" + bytes(4) + bytes.fromhex("88 88 fe 07"))


class ArtImageTests(unittest.TestCase):
    def reject(self, suffix, *images):
        for i, image in enumerate(images):
            with self.subTest(suffix=suffix, sample=i), self.assertRaises(ValueError):
                inspect_image(image, suffix)

    def test_project_jpegs(self):
        web = Path(__file__).resolve().parents[1] / "web"
        for name, ext in (("rivers.jpg", ".JPG"), ("crokinole.jpg", ".jpeg")):
            data = (web / name).read_bytes()
            self.assertEqual(inspect_image(data, ext), "image/jpeg")
            self.reject(ext, data[:-1], data + b"junk", data + data, data[:4] + b"\0\0" + data[6:])
        frame = data.rindex(b"\xff\xc0")  # Skip the embedded EXIF thumbnail.
        self.reject(".jpg", data[:frame + 5] + b"\xff\xff" + data[frame + 7:],
                    data[:frame + 19] + b"\xff\xd9", b"\xff\xd8" + b"\xff" * 30 + b"\xd9")

    def test_png(self):
        data = png()
        self.assertEqual(inspect_image(data, ".PNG"), "image/png")
        self.assertEqual(inspect_image(png(8192), ".png"), "image/png")
        self.reject(".png", png(0), png(8193), png(1, 8193), png(4097, 4096), data + b"junk",
                    data[:32] + bytes([data[32] ^ 1]) + data[33:], data[:33] + chunk(b"IEND"),
                    png(extra=data[8:33]), png(extra=chunk(b"ABCD")), png(extra=chunk(b"IDAT", b"bad")))
        for name in (b"acTL", b"fcTL", b"fdAT"):
            self.reject(".png", png(extra=chunk(name, bytes(8))))

    def test_webp(self):
        header = riff(b"VP8X", bytes(10))
        for image in (webp(PIXEL), webp(header, PIXEL)):
            self.assertEqual(inspect_image(image, ".webp"), "image/webp")
        # Exercise the lossy key-frame header separately from pixel decoding.
        lossy = riff(b"VP8 ", bytes.fromhex("10 00 00 9d 01 2a 01 00 01 00 00"))
        self.assertEqual(inspect_image(webp(lossy), ".WEBP"), "image/webp")
        self.reject(".webp", webp(header), webp(PIXEL, PIXEL), webp(PIXEL) + b"junk",
                    webp(riff(b"VP8X", b"\2" + bytes(9)), PIXEL),
                    webp(riff(b"VP8X", bytes(4) + b"\1" + bytes(5)), PIXEL),
                    webp(riff(b"VP8L", b"/" + b"\xff" * 3 + bytes(5))),
                    webp(riff(b"VP8 ", bytes(11))), webp(PIXEL[:-1] + b"\x01"))
        for tag in (b"ANIM", b"ANMF"):
            self.reject(".webp", webp(header, PIXEL, riff(tag, bytes(8))))

    def test_disguises_and_truncation(self):
        data = png()
        for suffix in (".jpg", ".jpeg", ".webp", ".svg", ".png.exe", "test.png", "", None):
            self.reject(suffix, data)
        self.reject(".png", None, b"<svg onload='bad'/>", webp(PIXEL), bytes(12 * 1024**2 + 1))
        for ext, image in ((".png", data), (".webp", webp(PIXEL))):
            for stop in range(len(image)):
                self.assertRaises(ValueError, inspect_image, image[:stop], ext)


if __name__ == "__main__":
    unittest.main()
