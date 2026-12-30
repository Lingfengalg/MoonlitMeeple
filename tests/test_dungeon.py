# SPDX-License-Identifier: GPL-3.0-or-later
"""No external service or user data. Two real loopback servers, a fixed map fixture."""
import contextlib
import io
import json
import os
from copy import deepcopy
from http.server import BaseHTTPRequestHandler, HTTPServer
import threading
import unittest
from unittest.mock import patch

from tests.test_local_agent import post
from tests.test_campaign import start, dump
from tools import local_agent as link


def snapshot():
    return dict(id="demo-map",notes="not-returned",image="not-returned",
                grid=dict(offsetX=8,offsetY=4,columnWidth=48,columnHeight=32,other="not-returned"),
                tokens=[dict(id="guard-real-id",x=128.5,y=116,label="守卫",
                             isVisibleForPlayers=True,notes="not-returned"),
                        dict(id="den-real-id",x=32,y=20,label="藏身处",isVisibleForPlayers=False)])


class MapTest(unittest.TestCase):
    def serve(self,server):
        self.addCleanup(server.server_close)
        t=threading.Thread(target=server.serve_forever,kwargs={"poll_interval":.02},daemon=True)
        t.start()
        self.addCleanup(server.shutdown)
        return server

    def test_read_only_one_use_and_privacy(self):
        seen=[]
        class Upstream(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def do_GET(self):
                seen.append((self.path,self.headers.get("Authorization")))
                data=json.dumps(dict(data=snapshot())).encode()
                self.send_response(200)
                self.send_header("Content-Type","application/json; charset=utf-8")
                self.send_header("Content-Length",str(len(data)))
                self.end_headers();self.wfile.write(data)
        src=self.serve(HTTPServer(("127.0.0.1",0),Upstream))
        s=self.serve(link.Local(0,"http://127.0.0.1:8765",dr_map="demo-map",dr_port=src.server_port))
        self.assertEqual(s.mode,"map")
        with contextlib.redirect_stdout(io.StringIO()),patch.dict(os.environ,{"MOONLIT_DR_KEY":"local-fixture"}):
            for hidden in (False,True):
                s.issue()
                status,auth=post(s,"/pair",dict(code=s.pin))
                self.assertEqual(status,200)
                args=dict(**auth,hidden=hidden)
                for fake in (dict(args,port=8080),dict(args,hidden=1),dict(args,url="ignored")):
                    self.assertEqual(post(s,"/read-map",fake)[0],400)
                self.assertEqual(post(s,"/read-map",args,origin="https://else.invalid")[0],403)
                self.assertEqual(post(s,"/draft",dict(**auth,summary="x"))[0],400)
                status,data=post(s,"/read-map",args)
                self.assertEqual(status,200)
                out=dump(data)
                for private in ("not-returned","real-id","local-fixture","demo-map"):
                    self.assertNotIn(private,out)
                self.assertEqual("藏身处" in out,hidden)
                self.assertEqual(len(data["board"]["tokens"]),2 if hidden else 1)
                self.assertEqual(post(s,"/read-map",args)[0],400)
        self.assertEqual(seen,[("/api/map/demo-map","Bearer local-fixture")]*2)

    def test_compatibility_and_bounds(self):
        board=snapshot()
        board["grid"]=dict(x=8,y=4,sideLength=48)
        model=link.project_map(board,"demo-map",True)
        self.assertEqual(model["grid"],dict(offsetX=8,offsetY=4,columnWidth=48,columnHeight=48))
        self.assertEqual(model["tokens"][1]["id"],"2")
        for bad in (None,True,"/bad","x#"," .. ","x/y","https://example.net/map","a"*81):
            with self.assertRaises(ValueError):
                link.map_id(bad)
        for field,value in (("offsetX",False),("columnWidth",0),("columnHeight",float('inf'))):
            m=snapshot();m["grid"][field]=value
            with self.assertRaises(ValueError):
                link.project_map(m,"demo-map")
        for key,value in (("id","den-real-id"),("y",float("nan")),("x",7.99),("x",584),
                          ("y",292),("x",True),("label","X"*17),("label","A\u202eB")):
            m=snapshot();m["tokens"][0][key]=value
            with self.assertRaises(ValueError):
                link.project_map(m,"demo-map")
        for key in ("grid","tokens","id"):
            m=snapshot();del m[key]
            with self.assertRaises(ValueError):
                link.project_map(m,"demo-map")
        with self.assertRaises(ValueError):
            link.project_map(snapshot(),"wrong")
        for code,kind,body in ((302,"application/json",b"{}"),(200,"text/html",b"{}"),
                               (200,"application/json",b"x"*262145),
                               (200,"application/json",b'{"error":"private"}')):
            with patch.object(link.http.client,"HTTPConnection") as cls:
                r=cls.return_value.getresponse.return_value
                r.status=code;r.read.return_value=body;r.getheader.return_value=kind
                with self.assertRaises(ValueError):
                    link.local_map(3000,"demo-map",False)
                self.assertEqual(cls.call_count,1)
                cls.return_value.close.assert_called_once()

    def test_gm_only_atomic(self):
        g=start()
        rows=[["守卫",2,3,True],["藏身处",0,0,False]]
        msg=dict(op="import_tokens",tokens=rows)
        before=dump(g.view(1))
        original=deepcopy(g.pieces)
        for seat,request in [(2,msg),(1,dict(msg,tokens=rows+[["X",12,3,True]])),
                             (1,dict(msg,tokens=rows+[["X",2,0,1]])),
                             (1,dict(msg,tokens=rows*17)),(1,dict(msg,extra="x"))]:
            with self.assertRaises(ValueError):
                g.act(seat,deepcopy(request))
            self.assertEqual(before,dump(g.view(1)))
        g.act(1,msg)
        self.assertIn("藏身处",dump(g.view(1)))
        self.assertNotIn("藏身处",dump(g.view(2)))
        self.assertNotIn("藏身处",dump(g.view(3)))
        self.assertEqual(len(g.pieces),len(original)+2)
        self.assertEqual(g.pieces[:-2],original)
        self.assertTrue(g.pieces[-1]["hidden"])
        self.assertFalse(g.pieces[-2]["hidden"])
