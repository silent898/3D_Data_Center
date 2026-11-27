import hashlib, http.cookiejar, json, os, sqlite3, subprocess, sys, tempfile, time, unittest, urllib.error, urllib.request
from contextlib import closing
from pathlib import Path

class CloudUpgrade(unittest.TestCase):
    def test_upgrade_keeps_legacy_data_private_and_creates_valid_backup(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'legacy.sqlite';raw=json.dumps({'rooms':[]},ensure_ascii=False)
            with closing(sqlite3.connect(path)) as db:
                with db:
                    db.execute('CREATE TABLE projects (id INTEGER PRIMARY KEY,name TEXT,version INTEGER,data TEXT)')
                    db.execute('INSERT INTO projects VALUES (1,?,?,?)',('old project',7,raw))
            env=os.environ.copy();env.update(DCIM_DB=str(path),DCIM_PORT='18954',DCIM_ADMIN_PASSWORD='test-password',DCIM_VIEWER_PASSWORD='test-viewer')
            proc=subprocess.Popen([sys.executable,'server.py'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            try:
                for _ in range(80):
                    try: urllib.request.urlopen('http://127.0.0.1:18954/api/session',timeout=.5);break
                    except OSError: time.sleep(.1)
                else: self.fail('server failed to start')
                backups=list((Path(tmp)/'backups').glob('cloud-before-upgrade-*.sqlite3'));self.assertEqual(len(backups),1)
                with closing(sqlite3.connect(path)) as db: original=db.execute('SELECT name,version,data FROM projects WHERE id=1').fetchone()
                with closing(sqlite3.connect(backups[0])) as db:
                    saved=db.execute('SELECT name,version,data FROM projects WHERE id=1').fetchone()
                    self.assertIsNone(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_meta'").fetchone())
                self.assertEqual(original,saved);self.assertEqual(hashlib.sha256(original[2].encode()).hexdigest(),hashlib.sha256(raw.encode()).hexdigest())
                clients={}
                for user,password,expected in [('admin','test-password',True),('viewer','test-viewer',False)]:
                    client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
                    req=urllib.request.Request('http://127.0.0.1:18954/api/login',data=json.dumps({'name':user,'password':password}).encode(),headers={'Content-Type':'application/json'})
                    with client.open(req) as response:
                        self.assertEqual(response.status,200)
                        csrf=json.load(response)['csrf']
                    with client.open('http://127.0.0.1:18954/api/projects') as response: projects=json.load(response)
                    self.assertEqual(any(p['id']==1 and p['storage']=='legacy' for p in projects),expected)
                    clients[user]=(client,csrf)
                def post(user,path,body):
                    client,csrf=clients[user]
                    req=urllib.request.Request('http://127.0.0.1:18954'+path,data=json.dumps(body).encode(),headers={'Content-Type':'application/json','X-DCIM-CSRF':csrf})
                    try:
                        with client.open(req) as response: return response.status,json.load(response)
                    except urllib.error.HTTPError as error: return error.code,json.load(error)
                self.assertEqual(post('viewer','/api/projects/delete',{'id':1,'version':7})[0],403)
                self.assertEqual(post('admin','/api/projects/delete',{'id':1,'version':6})[0],409)
                self.assertEqual(post('admin','/api/projects/delete',{'id':1,'version':7})[0],200)
                admin=clients['admin'][0]
                with admin.open('http://127.0.0.1:18954/api/projects') as response: self.assertFalse(any(p['id']==1 for p in json.load(response)))
                with admin.open('http://127.0.0.1:18954/api/projects/trash') as response: self.assertTrue(any(p['id']==1 and p['storage']=='legacy' for p in json.load(response)))
                self.assertEqual(post('admin','/api/projects/restore',{'id':1})[0],200)
                with closing(sqlite3.connect(path)) as db: self.assertEqual(db.execute('SELECT name,version,data FROM projects WHERE id=1').fetchone(),original)
            finally:
                proc.terminate();proc.wait()

if __name__=='__main__': unittest.main()
