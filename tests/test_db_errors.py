import sqlite3
import tempfile
import threading
import unittest
import json
import http.cookiejar
import urllib.error
import urllib.request
from contextlib import closing
from pathlib import Path
from unittest import mock

import server
from server import database_error_message


class DatabaseErrors(unittest.TestCase):
    def test_read_only_database_has_actionable_message(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'test.sqlite'
            with closing(sqlite3.connect(path)) as db:
                db.execute('CREATE TABLE item (id INTEGER PRIMARY KEY)')
                db.commit()
            with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)) as db:
                with self.assertRaises(sqlite3.OperationalError) as caught:
                    db.execute('INSERT INTO item VALUES (1)')
                self.assertIn('无法写入', database_error_message(caught.exception))
                self.assertIn('权限', database_error_message(caught.exception))

    def test_locked_database_is_reported_separately(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'test.sqlite'
            with closing(sqlite3.connect(path)) as owner, closing(sqlite3.connect(path, timeout=0)) as other:
                owner.execute('CREATE TABLE item (id INTEGER PRIMARY KEY)')
                owner.commit()
                owner.execute('BEGIN EXCLUSIVE')
                try:
                    with self.assertRaises(sqlite3.OperationalError) as caught:
                        other.execute('INSERT INTO item VALUES (1)')
                    self.assertIn('占用', database_error_message(caught.exception))
                finally:
                    owner.rollback()

    def test_legacy_delete_reports_read_only_database_without_changing_project(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(server, 'DB', str(Path(tmp) / 'test.sqlite')), mock.patch.dict('os.environ', {'DCIM_ADMIN_PASSWORD': 'test-password'}):
            server.init()
            with closing(server.connect()) as db:
                db.execute('INSERT INTO projects(name,version,data) VALUES (?,1,?)', ('Legacy', '{"rooms":[]}'))
                db.commit()
            normal_connect = server.connect

            def read_only_connection():
                db = normal_connect()
                db.execute('PRAGMA query_only=ON')
                return db

            class QuietHandler(server.Handler):
                def log_message(self, *args):
                    pass

            with mock.patch.object(server, 'connect', read_only_connection):
                httpd = server.ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler)
                thread = threading.Thread(target=httpd.serve_forever, daemon=True)
                thread.start()
                client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
                base = 'http://127.0.0.1:' + str(httpd.server_port)
                try:
                    request = urllib.request.Request(base + '/api/login', data=json.dumps({'name':'admin','password':'test-password'}).encode(), headers={'Content-Type':'application/json'})
                    with client.open(request) as response:
                        csrf = json.load(response)['csrf']
                    request = urllib.request.Request(base + '/api/projects/delete', data=json.dumps({'id':1,'version':1}).encode(), headers={'Content-Type':'application/json','X-DCIM-CSRF':csrf})
                    with self.assertRaises(urllib.error.HTTPError) as caught:
                        client.open(request)
                    self.assertEqual(caught.exception.code, 503)
                    self.assertIn('无法写入', json.load(caught.exception)['error'])
                finally:
                    httpd.shutdown()
                    httpd.server_close()
                    thread.join()
            with closing(server.connect()) as db:
                self.assertEqual(db.execute('SELECT name,version,data FROM projects').fetchone(), ('Legacy',1,'{"rooms":[]}'))
                self.assertEqual(db.execute('SELECT count(*) FROM project_trash').fetchone()[0], 0)


if __name__ == '__main__':
    unittest.main()
