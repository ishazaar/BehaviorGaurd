"""Cloud-mode checks. The optional database test only uses a disposable local PG cluster."""
import os
import secrets
import socket
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app
from test_app import fixture


class CloudTests(unittest.TestCase):
    def test_unconfigured_deployment_and_preview(self):
        for stage in ["production", "preview"]:
            env = dict(VERCEL_ENV=stage, VERCEL_URL="class.vercel.app")
            if stage=="preview":
                env.update(BG_SECRET=secrets.token_hex(32), BG_ADMIN_PASSWORD=secrets.token_urlsafe(),
                           BG_INVITE_CODE=secrets.token_urlsafe(), DATABASE_URL="invalid")
            with patch.dict(os.environ, env, clear=True):
                c = app.create_app(cloud=True,testing=True).test_client()
                base="https://class.vercel.app"
                r=c.get("/",base_url=base)
                self.assertIn(b"Demo mode",r.data)
                self.assertFalse(r.headers.get("Set-Cookie"))
                self.assertIn(b'id="testerName"',r.data)
                self.assertIn(b'id="localConsent" required',r.data)
                self.assertIn(b'data-kind="identify"',r.data)
                for asset in ["identifier.js","hybrid.js","recognise.js","people.js","people.css","lab.js"]:
                    with c.get("/static/"+asset,base_url=base) as response:
                        self.assertEqual(response.status_code,200)
                self.assertEqual(c.get("/practice",base_url=base).data,r.data)
                for path in ["/register", "/login", "/admin", "/verify"]:
                    self.assertEqual(c.get(path,base_url=base).status_code,404)
                self.assertEqual(c.post("/submit",base_url=base,json={}).status_code,404)
                self.assertEqual(c.get("/",base_url="https://invalid.example").status_code,400)

    def test_postgres_persistence_and_verification(self):
        try:
            from pgserver import initdb, pg_ctl
        except ImportError:
            self.skipTest("Install pgserver on Linux to run the PostgreSQL integration test")
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "pgdata"
            pw = secrets.token_hex(24)
            pw_file = Path(tmp) / "password"
            pw_file.write_text(pw)
            initdb(["-E","UTF8","--locale=C","-U","postgres","-A","scram-sha-256",
                    "--pwfile="+str(pw_file)], pgdata=folder)
            with socket.socket() as sock:
                sock.bind(("127.0.0.1",0))
                port=sock.getsockname()[1]
            pg_ctl(["-o",f"-h 127.0.0.1 -p {port} -c unix_socket_directories=''","-w","start"],pgdata=folder)
            try:
                self.exercise(f"postgresql://postgres:{pw}@127.0.0.1:{port}/postgres")
            finally:
                pg_ctl(["-m","fast","-w","stop"],pgdata=folder)

    def exercise(self,url):
        pwd, code = secrets.token_urlsafe(22), secrets.token_urlsafe(16)
        env=dict(VERCEL_ENV="production", VERCEL_PROJECT_PRODUCTION_URL="localhost",
                 DATABASE_URL=url, BG_SECRET=secrets.token_hex(32),
                 BG_ADMIN_PASSWORD=pwd, BG_INVITE_CODE=code)
        with patch.dict(os.environ,env):
            first=app.create_app(cloud=True,testing=True)
            second=app.create_app(cloud=True,testing=True)
        base="https://localhost"
        c=first.test_client()

        def get(path):
            return c.get(path,base_url=base)

        def post(path,body=None,**form):
            with c.session_transaction(base_url=base) as session:
                csrf=session["csrf"]
            if body is not None:
                return c.post(path,base_url=base,json=body,headers={"X-CSRF-Token":csrf})
            return c.post(path,base_url=base,data={"_csrf":csrf,**form})

        def sample(person,n,mode):
            r=post("/challenge",{"mode":mode})
            nonce=r.json["nonce"]
            with first.app_context():
                app.sql("UPDATE sessions SET issued=issued-60 WHERE challenge=?", (nonce,))
            return post("/submit",{"mode":mode,"nonce":nonce,"features":fixture(person,n)})

        initial = get("/login")
        self.assertEqual(initial.status_code,200)
        self.assertIn("Secure",initial.headers["Set-Cookie"])
        for i,name in enumerate(["alice","bob"]):
            signup=dict(username=name,password=pwd,confirm=pwd)
            get("/register")
            self.assertIn(b"invitation code",post("/register",**signup).data)
            self.assertEqual(post("/register",invite=code,**signup).status_code,302)
            post("/enrol",agree="yes")
            for j in range(3):
                if j:
                    get("/login")
                    self.assertEqual(post("/login",username=name.upper(),password=pwd).location,"/")
                for k in range(3):
                    r=sample(i,j*3+k,"enrol")
                    self.assertEqual(r.json["saved"],k+1)
                post("/logout")

        c=second.test_client()
        get("/login")
        post("/login",username="labadmin",password=pwd)
        self.assertIn(b"Train &amp; activate",get("/admin").data)
        self.assertEqual(post("/admin/train/2").location,"/models/2")
        self.assertIn(b"Confusion matrices",get("/models/2").data)
        post("/logout")
        c=first.test_client()
        get("/login")
        self.assertEqual(post("/login",username="alice",password=pwd).location,"/verify")
        self.assertFalse(sample(1,16,"verify").json["passed"])
        self.assertEqual(sample(0,18,"verify").json["redirect"],"/")
        self.assertIn(b"Trained authentication",get("/").data)
        self.assertIn(b"hold_ms",post("/export").data)
        self.assertIn(b"Behaviour check declined",get("/activity").data)
        self.assertEqual(post("/withdraw",password=pwd,confirm="yes").status_code,302)
        with second.app_context():
            self.assertEqual(app.one("SELECT count(*) FROM models")[0],0)
