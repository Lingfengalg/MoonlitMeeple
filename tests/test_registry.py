# SPDX-License-Identifier: GPL-3.0-or-later
"""Tests shared by all tabletop adapters, including PR submissions."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from tools.check_game import client_files, size_report
from server.registry import GAMES, WEB, parse, validate_options

SOURCE = json.loads((WEB/"games.json").read_bytes())


def encode(value):
    return json.dumps(value,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode()


class Directory(unittest.TestCase):
    def test_clients_and_sizes(self):
        for game,defn in SOURCE["games"].items():
            if game=="freekill":
                continue
            with self.subTest(game=game):
                client=defn.get("client",game)
                files=[WEB/(client+ext) for ext in (".js",".css")]
                for f in files:
                    self.assertTrue(f.is_file(),f.name)
                    self.assertFalse(f.is_symlink())
                self.assertLessEqual(sum(p.stat().st_size for p in files),128*1024)
                self.assertIn("export ",files[0].read_text("utf8"))
                self.assertNotIn("eval(",files[0].read_text("utf8"))
                self.assertNotIn("new WebSocket(",files[0].read_text("utf8"))
                self.assertNotIn("@import",files[1].read_text("utf8"))

    def test_contribution_gate(self):
        self.assertIn(WEB/"discs.js",client_files("boards"))
        for key,spec in GAMES.items():
            with self.subTest(game=key):
                row=size_report(key,spec.low,1234)
                self.assertTrue(0<row["gzip"]<=row["jsCss"]<=128*1024)
        self.assertTrue(size_report("nim",2,1234,50)["finished"])
        with self.assertRaises(ValueError):
            size_report("nim",3,1234)

    def test_per_seat_views(self):
        for game,spec in GAMES.items():
            for count in {spec.low,spec.high}:
                with self.subTest(game=game,count=count):
                    members=[dict(id=i,name=f"玩家{i}",bot=False,online=True) for i in range(1,count+1)]
                    engine=spec.engine(members,1,validate_options(game,{}),seed=1234)
                    self.assertFalse(engine.over)
                    for actor in range(1,count+1):
                        snapshot=engine.view(actor)
                        self.assertIs(type(snapshot),dict)
                        self.assertFalse({"password","token","hands","deck","seed"} & set(snapshot))
                        self.assertLessEqual(len(encode(snapshot)),16*1024)
                        self.assertEqual(snapshot,engine.view(actor))
                    if game!="campaign" and spec.bot:
                        self.assertIn(engine.turn,range(1,count+1))
                        action=engine.bot_action()
                        self.assertIs(type(action),dict)
                        self.assertLess(len(encode(action)),4000)
                        engine.act(engine.turn,action)
                        self.assertLess(len(encode(engine.view(1))),32*1024)
                    elif game!="campaign":
                        self.assertIn(engine.turn,range(1,count+1))
                        with self.assertRaises(ValueError):
                            engine.bot_action()

    def test_options(self):
        for key,spec in GAMES.items():
            self.assertEqual(validate_options(key,{}),{k:d for k,_,d in spec.options})
            for k,values,_ in spec.options:
                for v in values:
                    self.assertEqual(validate_options(key,{k:v})[k],v)
            for invalid in (None,[],{"__proto__":1},{"constructor":"game"}):
                with self.assertRaises(ValueError):
                    validate_options(key,invalid)
        for invalid in [0,1,"false",None]:
            with self.assertRaises(ValueError):
                validate_options("nim",{"misere":invalid})
        self.assertTrue(validate_options("nim",{"misere":True})["misere"])

    def test_registry_rejects_drift(self):
        for field,value in [("client","../escape"),("client","https://example.invalid"),
                            ("suggested",5),("seats",[2,1]),("delay",0),("bot",1),("bot","false"),("help",[])]:
            e=deepcopy(SOURCE)
            e["games"]["nim"][field]=value
            with self.assertRaises(ValueError):
                parse(json.dumps(e))
        for name in ("extra","removed"):
            e=deepcopy(SOURCE)
            if name=="extra":
                e["games"]["unknown"]=e["games"]["go"]
            else:
                del e["games"]["go"]
            with self.assertRaises(ValueError):
                parse(json.dumps(e))
        with self.assertRaises(ValueError):
            parse('{"version":1,"version":1}')

    def test_rank_facts(self):
        snapshot=json.loads((WEB/"rankings.json").read_bytes())
        rows=snapshot["entries"]
        ranks=[e["rank"] for e in rows]
        self.assertEqual(ranks,sorted(set(ranks)))
        self.assertEqual(len({e["bggId"] for e in rows}),len(rows))
        self.assertEqual(ranks[:121],list(range(1,122)))
        playing={}
        for e in rows:
            self.assertEqual(e["date"],snapshot["asOf"])
            self.assertTrue(e["reason"])
            self.assertTrue(e["source"].endswith("/"+str(e["bggId"])))
            if e["game"]:
                self.assertIn(e["game"],GAMES)
                self.assertNotIn(e["game"],playing)
                playing[e["game"]]=e["rank"]
        self.assertEqual(playing,{k:v["rank"] for k,v in SOURCE["games"].items() if "rank" in v})


if __name__=="__main__":
    unittest.main()
