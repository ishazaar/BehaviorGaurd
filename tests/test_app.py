"""Isolated SOFTWARE TESTS ONLY. No real participants or publishable results.
Every test creates and discards a temporary database. These fixtures exercise
program branches, never seed the app, and cannot measure real-world accuracy.
"""
import json
import secrets
import tempfile
import unittest
from unittest.mock import patch

from werkzeug.security import check_password_hash
from app import create_app, one, sql
import learning


def fixture(person, index):
    # Artificial, intentionally separable numerical inputs for interface tests.
    shift = person * 60 + index / 10
    return dict(hold_ms=60+shift, hold_sd=10+shift, flight_ms=40+shift,
                flight_sd=15+shift, interval_ms=100+2*shift, interval_sd=18+shift,
                typing_ms=4300+84*shift, corrections=person, speed=250+shift,
                acceleration=500+shift, efficiency=.97-shift/500, click_ms=70+shift,
                click_sd=5+shift, between_ms=250+shift, between_sd=20+shift,
                offset_px=3+shift/8, mouse_ms=1570+7*shift)


class AppTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.app = create_app(directory.name, True)
        self.c = self.app.test_client()
        self.password = secrets.token_urlsafe(20)
        self.c.get('/login')

    def form(self, url, **args):
        with self.c.session_transaction() as s:
            args['_csrf'] = s['csrf']
        return self.c.post(url, data=args)

    def api(self, url, **data):
        with self.c.session_transaction() as s:
            token = s['csrf']
        return self.c.post(url, json=data, headers={'X-CSRF-Token':token})

    def register(self, name):
        result = self.form('/register',username=name,password=self.password,
                           confirm=self.password,admin='1')
        self.assertEqual(result.status_code,302)
        self.assertIn(b'password only', self.c.get('/').data)

    def logout(self):
        self.form('/logout')
        self.c.get('/login')

    def login(self, name):
        return self.form('/login',username=name,password=self.password)

    def operator(self):
        result = self.app.test_cli_runner().invoke(args=['create-admin','operator'],
            input=f'{self.password}\n{self.password}\n')
        self.assertEqual(result.exit_code,0,result.output)
        self.login('operator')
        self.assertEqual(self.c.get('/admin').status_code,200)

    def challenge(self, mode='enrol'):
        response = self.api('/challenge',mode=mode)
        self.assertEqual(response.status_code,200, response.data)
        # Advance the test clock relative to issue, without waiting for a person.
        with self.app.app_context():
            sql('UPDATE sessions SET issued=issued-60 WHERE challenge=?',(response.json['nonce'],))
        return response.json['nonce']

    def send(self, data, mode='enrol'):
        return self.api('/submit', mode=mode, nonce=self.challenge(mode),features=data)

    def prepare_models(self):
        for i,name in enumerate(['first','second']):
            self.register(name)
            self.form('/enrol',agree='yes')
            for j in range(3):
                if j:
                    self.login(name)
                self.assertIn(b'data-mode="enrol"', self.c.get('/enrol').data)
                for k in range(3):
                    r = self.send(fixture(i, j*3+k))
                    self.assertEqual(r.json['saved'],k+1)
                self.assertIn(b'Session complete',self.c.get('/enrol').data)
                self.assertEqual(self.api('/challenge',mode='enrol').status_code,403)
                self.logout()
        self.operator()
        r = self.form('/admin/train/1')
        self.assertEqual(r.location,'/models/1')
        self.assertIn(b'Confusion matrices', self.c.get('/models/1').data)
        with self.app.app_context():
            r = json.loads(one('SELECT report FROM models WHERE uid=1')[0])
            self.assertEqual((r['fit'],r['test'],r['people']), (12,6,2))
            self.assertEqual(set(r['metrics']),{'Hybrid Transformer-CNN','Random Forest baseline','SVM baseline'})
        self.logout()

    def test_register_auth_and_privileges(self):
        self.assertEqual(self.c.post('/register').status_code,400)
        self.register('student')
        self.assertEqual(self.c.get('/admin').status_code,403)
        self.assertEqual(self.form('/admin/train/1').status_code,403)
        self.assertIn(b'Waiting for training',self.c.get('/models/1').data)
        self.assertEqual(self.c.get('/models/2').status_code,403)
        self.assertEqual(self.c.get('/my-data').status_code,200)
        with self.app.app_context():
            u = one('SELECT * FROM users')
            self.assertFalse(u['admin'])
            self.assertTrue(check_password_hash(u['password'], self.password))
        old = self.c.get_cookie('bg_session').value
        self.logout()
        self.c.set_cookie('bg_session',old)
        self.assertEqual(self.c.get('/').location,'/login')

    def test_no_demo_storage_and_consent(self):
        self.register('student')
        self.assertIn(b'Demo mode',self.c.get('/practice').data)
        self.assertEqual(self.api('/challenge',mode='enrol').status_code,403)
        self.assertIn(b'Before you enrol',self.c.get('/enrol').data)
        self.form('/enrol',agree='yes')
        self.assertEqual(self.api('/challenge',mode='practice').status_code,403)
        self.assertEqual(self.api('/challenge',mode='verify').status_code,403)
        self.assertEqual(self.send({'bad':1}).status_code,400)
        self.assertEqual(self.send(dict(fixture(0,0),hold_sd=float('nan'))).status_code,400)
        self.assertEqual(self.send(dict(fixture(0,0),click_ms=True)).status_code,400)
        n = self.challenge()
        self.assertEqual(self.api('/submit',mode='enrol',nonce=n,features=fixture(0,0)).status_code,200)
        self.assertEqual(self.api('/submit',mode='enrol',nonce=n,features=fixture(0,0)).status_code,400)
        self.assertEqual(self.send(fixture(0,0)).status_code,400)
        exported = self.form('/export').data
        self.assertIn(b'hold_ms',exported)
        self.assertEqual(len(exported.splitlines()),2)
        self.assertNotIn(self.password.encode(),exported)
        self.logout()
        self.operator()
        self.assertEqual(self.form('/admin/train/1').location,'/admin')
        with self.app.app_context():
            self.assertEqual(one('SELECT COUNT(*) FROM models')[0],0)

    def test_login_limit_and_alerts(self):
        self.register('student')
        self.logout()
        for _ in range(7):
            self.assertEqual(self.form('/login',username='Student',password='wrong').status_code,401)
        self.assertEqual(self.login('student').status_code,429)
        self.operator()
        self.assertIn(b'Incorrect password',self.c.get('/activity?filter=alerts').data)
        self.form('/review')
        self.assertIn(b'Reviewed',self.c.get('/activity').data)
        with self.app.app_context():
            row = one('SELECT * FROM events WHERE alert=1')
            self.assertTrue(row['reviewed'])
            self.assertFalse(row['seen'])

    def test_train_challenge_and_recovery(self):
        self.prepare_models()
        self.assertEqual(self.login('first').location,'/verify')
        self.assertEqual(self.c.get('/').location,'/verify')
        self.assertEqual(self.c.get('/my-data').location,'/verify')
        self.assertIn(b'data-mode="verify"', self.c.get('/verify').data)
        self.assertEqual(self.api('/challenge',mode='enrol').status_code,403)
        wrong = self.send(fixture(1,10),'verify')
        self.assertFalse(wrong.json['passed'])
        self.assertEqual(self.c.get('/activity').location,'/verify')
        ok = self.send(fixture(0,10),'verify')
        self.assertEqual(ok.json['redirect'],'/')
        self.assertIn(b'Trained authentication',self.c.get('/').data)
        self.assertIn(b'Behaviour check declined',self.c.get('/activity?filter=alerts').data)
        self.assertEqual(self.c.get('/enrol').status_code,403)
        with self.app.app_context():
            self.assertEqual(one('SELECT count(*) FROM samples')[0],18)
        self.logout()
        self.login('first')
        for n in [2,1,0]:
            self.assertEqual(self.send(fixture(1,10),'verify').json['remaining'],n)
        self.assertEqual(self.c.get('/').location,'/login')
        self.c.get('/login')
        self.login('second')
        self.form('/withdraw',confirm='yes',password=self.password)
        self.c.get('/login')
        self.assertEqual(self.login('first').status_code,403)
        with self.app.app_context():
            self.assertEqual(one('SELECT count(*) FROM samples')[0],9)
            self.assertEqual(one('SELECT count(*) FROM models')[0],0)
        result = self.app.test_cli_runner().invoke(args=['reset-profile','first','--yes'])
        self.assertEqual(result.exit_code,0)
        self.assertEqual(self.login('first').location,'/')

    def test_legacy_verifier_pauses_access_until_retrained(self):
        self.prepare_models()
        with self.app.app_context():
            sql("UPDATE models SET version='previous'")
        self.assertEqual(self.login('first').status_code, 403)
        self.assertNotIn(b'Trained authentication', self.c.get('/').data)

    def test_model_tamper_rejected_before_deserialization(self):
        self.prepare_models()
        self.login('first')
        with self.app.app_context():
            sql("UPDATE models SET mac='wrong'")
        with patch.object(learning.joblib, 'load') as load, self.assertLogs(self.app.logger,level='ERROR'):
            self.assertEqual(self.send(fixture(0,9),'verify').status_code,503)
            load.assert_not_called()
        self.assertEqual(self.c.get('/').location,'/login')

    def test_metric_definitions(self):
        metrics = learning.measure([1,1,0,0,0],[1,0,1,0,0])
        self.assertEqual(metrics['frr'],.5)
        self.assertAlmostEqual(metrics['far'],1/3)
        self.assertIsNone(learning.measure([0,1],[0,0])['precision'])


if __name__ == '__main__':
    unittest.main()
