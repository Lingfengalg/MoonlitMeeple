# SPDX-License-Identifier: GPL-3.0-or-later
"""Real loopback HTTP, synthetic local model replies, no keys and no external calls."""
from contextlib import redirect_stdout
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch
import io
import json
import os
import threading
import time
import unittest

from tools import local_agent as helper
from tools.example_strategy import choose
from server.registry import GAMES


def position(g,key,rev,recent):
    p=g.view(g.turn)
    if key=="taikyoku":
        return dict({k:p[k] for k in ("turn","board","legal","last","ply","noProgress")},
                    type="think",v=1,game=key,revision=rev,match=1,me=p["turn"],
                    check="",reserves=[],recent=recent,budgetMs=3500)
    return dict({k:p[k] for k in ("turn","board","legal","check","last","ply")},
                type="think",v=1,game=key,revision=rev,match=1,me=p["turn"],
                reserves=p.get("reserves",[]),recent=recent,budgetMs=12000)


def post(s,path,data,origin=None,host=None):
    c=HTTPConnection("127.0.0.1",s.server_port,timeout=15)
    c.request("POST",path,json.dumps(data),headers={"Host":host or s.host,
        "Content-Type":"application/json","Origin":origin or "http://"+s.host})
    r=c.getresponse()
    data=r.read()
    c.close()
    return r.status,json.loads(data) if data else {}


class AgentTest(unittest.TestCase):
    def local(self,script=None):
        s=helper.Local(0,"http://127.0.0.1:8765",script)
        threading.Thread(target=s.serve_forever,kwargs={"poll_interval":.04},daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        with redirect_stdout(io.StringIO()):
            s.issue()
        return s

    def test_http_pair(self):
        for site in ("http://example.com","https://host:123/path","https://name@host",
                     "https://example.com?q=1","file:///a","https://host#x"):
            with self.assertRaises(ValueError):
                helper.origin(site)
        s=self.local()
        pair=dict(code=s.pin)
        c=HTTPConnection("127.0.0.1",s.server_port,timeout=3)
        c.request("GET","/")
        r=c.getresponse()
        self.assertEqual(r.status,200)
        self.assertEqual(r.getheader("Cache-Control"),"no-store")
        self.assertIsNone(r.getheader("Access-Control-Allow-Origin"))
        page=r.read().decode()
        self.assertNotIn(s.pin,page)
        self.assertIn('e.origin!==site',page)
        self.assertIn('e.source!==opener',page)
        c.close()
        self.assertEqual(post(s,"/pair",pair,"https://invalid.example")[0],403)
        self.assertEqual(post(s,"/pair",pair,host="localhost:9999")[0],403)
        self.assertEqual(post(s,"/pair",dict(code="wrong"))[0],400)
        status,auth=post(s,"/pair",pair)
        self.assertEqual(status,200)
        self.assertEqual(post(s,"/pair",pair)[0],400)
        self.assertEqual(post(s,"/draft",dict(**auth,summary="x",key="forged"))[0],400)
        self.assertEqual(post(s,"/draft",dict(session="x",summary="public"))[0],400)
        self.assertEqual(post(s,"/move",dict(**auth,position={}))[0],400)
        with patch.object(helper,"draft",return_value="草稿") as fake:
            self.assertEqual(post(s,"/draft",dict(**auth,summary="public")),(200,{"text":"草稿"}))
            self.assertEqual(post(s,"/draft",dict(**auth,summary="public"))[0],400)
            fake.assert_called_once_with("public")
        with redirect_stdout(io.StringIO()):
            s.issue()
        s.expires=time.monotonic()-1
        self.assertEqual(post(s,"/pair",dict(code=s.pin))[0],400)

    def test_model_is_operator_chosen_and_no_redirect(self):
        env=dict(MOONLIT_DM_BASE_URL="https://model.example/v1",MOONLIT_DM_MODEL="sample")
        with patch.dict(os.environ,env,clear=True), patch.object(helper.http.client,'HTTPSConnection') as client:
            res=client.return_value.getresponse.return_value
            res.status=200
            res.read.return_value=b'{"choices":[{"message":{"content":"draft"}}]}'
            self.assertEqual(helper.draft("public only"),"draft")
            args=client.return_value.request.call_args.args
            self.assertEqual(args[1],"/v1/chat/completions")
            self.assertNotIn('Authorization',args[3])
            self.assertEqual(json.loads(args[2])['messages'][1]['content'],"public only")
            res.status=302
            with self.assertRaises(ValueError):
                helper.draft("test")
            self.assertEqual(client.return_value.request.call_count,2)

    def test_strategy_input(self):
        for key in ("xiangqi","shogi","taikyoku"):
            g=GAMES[key].engine([dict(id=i) for i in (1,2)],1,{"arena":True},seed=1)
            p=position(g,key,1,[])
            helper.validate(p)
            for k,v in (("path","x"),("legal",["bad"]),("board",[]),("budgetMs",100000),
                        ("me",True),("revision",-1),("recent",["x"]),("reserves",[{}])):
                with self.assertRaises(ValueError):
                    helper.validate(dict(p,**{k:v}))
            with patch.object(helper.subprocess,"run") as invoke:
                for answer in (b'-1',b'9999',b'true',b'"0"',b'[]',b'0 1',b'{}'):
                    invoke.return_value.stdout=answer
                    with self.assertRaises(ValueError):
                        helper.compute(Path('local.py'),p)
                invoke.return_value.stdout=b'0'
                self.assertEqual(helper.compute(Path('local.py'),dict(p,budgetMs=3500)),0)
                self.assertEqual(invoke.call_args.kwargs['timeout'],3.5)
                self.assertNotIn('MOONLIT_DM_KEY',invoke.call_args.kwargs['env'])

    def test_taikyoku_connector(self):
        g=GAMES["taikyoku"].engine([dict(id=i) for i in (1,2)],1,{"arena":True})
        p=position(g,"taikyoku",1,[])
        s=self.local(Path("tools/taikyoku_strategy.py").resolve())
        status,auth=post(s,"/pair",dict(code=s.pin))
        self.assertEqual(status,200)
        for bad in (dict(noProgress=1000),dict(board=[True]*1296),dict(board=[302]*1296),
                    dict(check="00"),dict(legal=["abcdA"]),dict(legal=["abcd+zz"])):
            with self.assertRaises(ValueError):
                helper.validate(p | bad)
        helper.validate(p | dict(legal=["wh1hr","abcd+","abcdAef","ababi00","ababI00"]))
        for rev in (1,2):
            p=position(g,"taikyoku",rev,[g.last] if g.last else [])
            if rev==1:
                p["legal"]*=18  # More than 64 KiB on the wire.
            status,reply=post(s,"/move",dict(**auth,position=p))
            self.assertEqual(status,200)
            self.assertEqual(post(s,"/move",dict(**auth,position=p))[0],400)
            g.act(g.turn,{"op":"move","m":p["legal"][reply["index"]]})
        self.assertEqual(g.ply,2)

    def test_local_mirror(self):
        for key,mv in (("xiangqi","ucci"),("shogi","usi")):
            g=GAMES[key].engine([dict(id=i) for i in (1,2)],1,{"arena":True},seed=1)
            recent=[]
            for rev in range(1,650):
                if g.over:
                    break
                p=position(g,key,rev,recent)
                helper.validate(p)
                move=p['legal'][choose(p)]
                recent=recent[-11:]+[move]
                g.act(g.turn,dict(op="move",**{mv:move}))
            self.assertTrue(g.over)
