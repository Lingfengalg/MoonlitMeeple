# SPDX-License-Identifier: GPL-3.0-or-later
"""Desktop pointer boundary tests. No audio assets or playback."""
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest

from websockets.datastructures import Headers
from server import desktop_music as music
from server.app import Hub


class DesktopMediaTest(unittest.TestCase):
    def setUp(self):
        tmp=self.enterContext(TemporaryDirectory())
        self.root=Path(tmp).resolve()
        self.path=self.root/"audio"/"system"/"bgm.mp3"
        self.path.parent.mkdir(parents=True)
        self.config=self.root/"private"/"client-track.json"
        self.path.write_bytes(b"ID3"+bytes(80))
        self.headers={"Host":"127.0.0.1:8765","X-Moonlit-Desktop":"1","Sec-Fetch-Site":"same-origin"}

    def get(self,headers=None,path=music.ROUTE):
        req=SimpleNamespace(path=path,headers=Headers(headers or self.headers))
        return music.response(req,lambda status,*args:status,self.config)

    def test_only_owner_selected_unchanged_file(self):
        self.assertEqual(self.get(),404)
        music.remember(self.path,self.config)
        music.remember(self.path,self.config)
        self.assertEqual(self.get(),200)
        self.path.write_bytes(b"ID3"+bytes(81))
        self.assertEqual(self.get(),404)
        with self.assertRaises(ValueError):
            music.remember(self.path,self.config)

    def test_only_same_origin_and_exact_route(self):
        music.remember(self.path,self.config)
        for h in ({"Host":self.headers["Host"]},dict(self.headers,Origin="https://example.invalid"),
                  {**self.headers,"Sec-Fetch-Site":"cross-site"}):
            self.assertEqual(self.get(h),403)
        self.assertEqual(self.get(path=music.ROUTE+"?file=other"),403)
        other=self.root/"other.mp3"
        other.write_bytes(self.path.read_bytes())
        with self.assertRaises(ValueError):
            music.remember(other,self.config)

    def test_turned_off_in_unconfigured_hub(self):
        req=SimpleNamespace(path=music.ROUTE,headers=Headers(self.headers))
        self.assertEqual(Hub().http(None,req).status_code,404)
