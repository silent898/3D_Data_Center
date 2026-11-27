import os, socket, sqlite3, subprocess, sys, tempfile, time, unittest, urllib.request
from contextlib import closing
from pathlib import Path
import server

ROOT = Path(__file__).resolve().parents[1]

class DemoSeed(unittest.TestCase):
    def start(self, database, seed=None):
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0)); port=sock.getsockname()[1]
        env=os.environ.copy()
        env.update(DCIM_DB=str(database), DCIM_HOST='127.0.0.1', DCIM_PORT=str(port), DCIM_ADMIN_PASSWORD='test-password')
        env.pop('DCIM_DEMO_SEED',None)
        if seed is not None: env['DCIM_DEMO_SEED']=seed
        proc=subprocess.Popen([sys.executable,'server.py'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        for _ in range(100):
            if proc.poll() is not None: self.fail('demo server exited during startup')
            try:
                with urllib.request.urlopen('http://127.0.0.1:'+str(port)+'/api/session',timeout=.3): return proc
            except OSError: time.sleep(.1)
        proc.terminate();proc.wait();self.fail('demo server did not start')

    def stop(self, proc):
        proc.terminate();proc.wait(timeout=10)

    def test_port_cannot_be_shared_with_another_server(self):
        first=server.ExclusiveHTTPServer(('127.0.0.1',0),server.Handler)
        try:
            with self.assertRaises(OSError):
                server.ExclusiveHTTPServer(first.server_address,server.Handler)
        finally:
            first.server_close()

    def test_first_boot_creates_demo_and_later_boot_preserves_changes(self):
        with tempfile.TemporaryDirectory(prefix='dcim-seed-test-') as tmp:
            database=Path(tmp)/'demo.sqlite3'
            proc=self.start(database,'1');self.stop(proc)
            with closing(sqlite3.connect(database)) as db:
                project=db.execute('SELECT id,name,version,data FROM projects').fetchone()
                self.assertIsNotNone(project)
                self.assertEqual(db.execute('SELECT visibility FROM project_meta WHERE project_id=?',(project[0],)).fetchone()[0],'cloud')
                self.assertEqual(db.execute('SELECT count(*) FROM project_history').fetchone()[0],1)
                db.execute('UPDATE projects SET name=? WHERE id=?',('Edited by user',project[0]))
                db.execute('INSERT INTO project_trash VALUES (?,?,?)',(project[0],'admin',123))
                db.commit()
            proc=self.start(database,'1');self.stop(proc)
            with closing(sqlite3.connect(database)) as db:
                self.assertEqual(db.execute('SELECT count(*) FROM projects').fetchone()[0],1)
                self.assertEqual(db.execute('SELECT name FROM projects').fetchone()[0],'Edited by user')
                self.assertEqual(db.execute('SELECT count(*) FROM project_trash').fetchone()[0],1)

    def test_custom_database_without_opt_in_remains_empty(self):
        with tempfile.TemporaryDirectory(prefix='dcim-seed-test-') as tmp:
            database=Path(tmp)/'custom.sqlite3'
            proc=self.start(database);self.stop(proc)
            with closing(sqlite3.connect(database)) as db:
                self.assertEqual(db.execute('SELECT count(*) FROM projects').fetchone()[0],0)

if __name__=='__main__': unittest.main()
