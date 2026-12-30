# SPDX-License-Identifier: GPL-3.0-or-later
"""HTTP and resource ceilings. No network or personal configuration is needed."""
import gzip
import unittest
from types import SimpleNamespace
from websockets.datastructures import Headers
from server.assets import allows_gzip, _cached
from server.app import Hub, HOST


class Assets(unittest.TestCase):
    def request(self, path="/", hub=None, **headers):
        hub = hub or Hub()
        h = Headers({"Host":"127.0.0.1:8765",**headers})
        return hub.http(None, SimpleNamespace(path=path,headers=h))

    def test_quality(self):
        for yes in ("gzip","GZIP ; q=0.9","deflate, *;q=1","br, gzip;q=0.011"):
            self.assertTrue(allows_gzip([yes]))
        for no in ("","br","gzip;q=0,*;q=1","gzip;q=1.01","gzip;q=bad","gzip;q=0.000"):
            self.assertFalse(allows_gzip([no]))
        self.assertFalse(allows_gzip([]))

    def test_same_contents(self):
        for path in ["/","/freekill","/web-missing.css","/games.json","/table.css","/roster.js"]:
            plain = self.request(path)
            gz = self.request(path,**{"Accept-Encoding":"gzip"})
            if path == "/web-missing.css":
                self.assertEqual(gz.status_code,404)
                self.assertEqual(gz.headers["Cache-Control"],"no-store")
                continue
            self.assertEqual(gzip.decompress(gz.body),plain.body)
            self.assertNotEqual(gz.headers["ETag"],plain.headers["ETag"])
            self.assertEqual(gz.headers["Vary"],"Accept-Encoding")
            self.assertLess(len(gz.body),len(plain.body))
            self.assertEqual(int(gz.headers["Content-Length"]),len(gz.body))
            cached = self.request(path,**{"Accept-Encoding":"gzip",
                "If-None-Match":'"old", W/'+gz.headers["ETag"]})
            self.assertEqual((cached.status_code,cached.body),(304,b""))
            self.assertNotIn("Content-Length",cached.headers)
            self.assertEqual(cached.headers["ETag"],gz.headers["ETag"])
        self.assertEqual(_cached.cache_parameters()["maxsize"],48)

    def test_images_and_strings(self):
        p=self.request("/rivers.jpg?view=1",**{"Accept-Encoding":"gzip"})
        self.assertEqual(p.status_code,200)
        self.assertNotIn("Content-Encoding",p.headers)
        for bad in ["/.local/saves","/server/app.py","/../web/portal.html","/vendor/tenyear.json","/tests/wire.py"]:
            self.assertEqual(self.request(bad).status_code,404)
        self.assertEqual(self.request("/",Host="example.invalid").status_code,403)

    def test_light_mode(self):
        self.assertEqual(HOST,"127.0.0.1")
        regular,light=Hub(),Hub(light=True)
        self.assertEqual((regular.max_clients,regular.max_rooms,regular.tables.max_rooms),(24,4,10))
        self.assertEqual((light.max_clients,light.max_rooms,light.tables.max_rooms),(24,3,4))
        for instance,mode in [(light,"light"),(regular,"normal")]:
            fresh=self.request("/games.json",instance)
            warm=self.request("/games.json",instance,**{"If-None-Match":fresh.headers["ETag"]})
            self.assertEqual(warm.status_code,304)
            for r in fresh,warm:
                self.assertEqual(r.headers["X-Moonlit-Mode"],mode)
        light.clients.update(range(24))
        for endpoint in ("/ws","/tables"):
            self.assertEqual(self.request(endpoint,light,Origin="http://127.0.0.1:8765").status_code,503)
            self.assertEqual(self.request(endpoint,light,Origin="http://example.invalid").status_code,403)


if __name__=="__main__":
    unittest.main()
