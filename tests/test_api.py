import os, subprocess, sys, tempfile, time, unittest, json, urllib.request, urllib.error, http.cookiejar
from pathlib import Path
import concurrent.futures
class API(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp=tempfile.TemporaryDirectory(); env=os.environ.copy(); env.update(DCIM_DB=str(Path(cls.tmp.name)/'db.sqlite'),DCIM_ADMIN_PASSWORD='test-password',DCIM_VIEWER_PASSWORD='test-viewer',DCIM_PORT='18947'); cls.proc=subprocess.Popen([sys.executable,'server.py'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        for i in range(50):
            try: urllib.request.urlopen('http://127.0.0.1:18947/api/session'); break
            except OSError: time.sleep(.1)
    @classmethod
    def tearDownClass(cls): cls.proc.terminate(); cls.proc.wait(); cls.tmp.cleanup()
    def client(self):
        client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));client.csrf='';return client
    def call(self,c,path,data=None):
        headers={'Content-Type':'application/json'}
        if c.csrf: headers['X-DCIM-CSRF']=c.csrf
        req=urllib.request.Request('http://127.0.0.1:18947'+path,data=None if data is None else json.dumps(data).encode(),headers=headers)
        try:
            with c.open(req) as res:
                result=json.load(res)
                if path=='/api/login': c.csrf=result['csrf']
                return res.status,result
        except urllib.error.HTTPError as e: return e.code,json.load(e)
    def test_micro_module_import_preview(self):
        admin=self.client(); viewer=self.client()
        self.assertEqual(self.call(admin,'/api/login',{'name':'admin','password':'test-password'})[0],200)
        self.assertEqual(self.call(viewer,'/api/login',{'name':'viewer','password':'test-viewer'})[0],200)
        module={'id':'m','name':'module','layout':{'cabinetW':600,'cabinetD':800,'cabinetH':2000,'coldAisleW':1200,'uHeightMm':44.45},'cabinets':[{'id':'A01','row':'A','index':1,'kind':'rack','label':'A01','capacityU':42,'units':[{'id':'u','name':'server','startU':1,'uHeight':1}]}]}
        self.assertEqual(self.call(viewer,'/api/import-micro-module',{'module':module})[0],403)
        status,p=self.call(admin,'/api/import-micro-module',{'version':1,'module':module})
        self.assertEqual(status,200)
        self.assertIsNone(p['data']['rooms'][0]['racks'][0]['devices'][0]['power'])
        self.assertEqual(self.call(admin,'/api/import-micro-module',{'module':{}})[0],400)
    def test_persistence_permissions_conflict(self):
        admin=self.client(); viewer=self.client()
        self.assertEqual(self.call(admin,'/api/login',{'name':'admin','password':'test-password'})[0],200)
        self.assertEqual(self.call(admin,'/api/validate',{'data':{'rooms':[]}})[0],200)
        self.assertEqual(self.call(admin,'/api/validate',{'data':{'rooms':[{'id':'x','width':1,'depth':1000,'height':1000,'racks':[]}]}})[0],400)
        self.assertEqual(self.call(viewer,'/api/login',{'name':'viewer','password':'test-viewer'})[0],200)
        self.assertEqual(self.call(viewer,'/api/validate',{'data':{'rooms':[]}})[0],403)
        project={'name':'test','id':None,'version':0,'data':{'rooms':[]}}
        status,saved=self.call(admin,'/api/save',project); self.assertEqual(status,200)
        project.update(saved); self.assertEqual(self.call(admin,'/api/save',project)[0],200)
        self.assertEqual(self.call(admin,'/api/save',project)[0],409)
        self.assertEqual(self.call(viewer,'/api/login',{'name':'viewer','password':'test-viewer'})[0],200)
        self.assertEqual(self.call(viewer,'/api/save',project)[0],403)
        self.assertFalse(any(p['id']==project['id'] for p in self.call(viewer,'/api/projects')[1]))
    def test_optional_pdu_socket_round_trip(self):
        admin=self.client()
        self.assertEqual(self.call(admin,'/api/login',{'name':'admin','password':'test-password'})[0],200)
        device={'id':'device','name':'server','start':1,'height':1,'powerConnections':[{'pduId':'PDU-L','socket':None}]}
        rack={'id':'rack','name':'R1','x':0,'y':0,'width':600,'depth':1000,'u':42,'pdus':[{'id':'PDU-L','side':'L','phase':'single','voltage':220,'current':20,'socketCount':24}],'devices':[device]}
        project={'name':'optional socket','id':None,'version':0,'data':{'rooms':[{'id':'room','width':4000,'depth':4000,'height':3000,'racks':[rack]}]}}
        status,saved=self.call(admin,'/api/save',project);self.assertEqual(status,200);project.update(saved)
        fetched=next(p for p in self.call(admin,'/api/projects')[1] if p['id']==project['id'])
        self.assertIsNone(fetched['data']['rooms'][0]['racks'][0]['devices'][0]['powerConnections'][0]['socket'])
        project['data']['rooms'][0]['racks'][0]['devices'][0]['powerConnections'][0]['socket']=7
        status,saved=self.call(admin,'/api/save',project);self.assertEqual(status,200);project.update(saved)
        fetched=next(p for p in self.call(admin,'/api/projects')[1] if p['id']==project['id'])
        self.assertEqual(fetched['data']['rooms'][0]['racks'][0]['devices'][0]['powerConnections'][0]['socket'],7)
    def test_cloud_visibility_lock_fencing_and_history(self):
        admin=self.client();alice=self.client();bob=self.client();viewer=self.client()
        self.assertEqual(self.call(admin,'/api/login',{'name':'admin','password':'test-password'})[0],200)
        for name in ('alice','bob'):
            self.assertEqual(self.call(admin,'/api/users/create',{'name':name,'password':'strong-pass-123','role':'editor'})[0],200)
        for c,name in ((alice,'alice'),(bob,'bob')): self.assertEqual(self.call(c,'/api/login',{'name':name,'password':'strong-pass-123'})[0],200)
        self.assertEqual(self.call(viewer,'/api/login',{'name':'viewer','password':'test-viewer'})[0],200)
        base={'name':'Cloud room','data':{'rooms':[]},'clientId':'client-admin-12345'}
        status,created=self.call(admin,'/api/cloud/upload',base);self.assertEqual(status,200);pid=created['project']['id']
        self.assertTrue(any(p['id']==pid and p['storage']=='cloud' for p in self.call(viewer,'/api/projects')[1]))
        self.assertEqual(self.call(viewer,'/api/cloud/status?id='+str(pid))[1]['lock']['user'],'admin')
        self.assertEqual(self.call(alice,'/api/cloud/acquire',{'id':pid,'clientId':'client-alice-12345'})[0],423)
        self.assertEqual(self.call(bob,'/api/cloud/release-own',{'id':pid})[0],403)
        self.assertEqual(self.call(admin,'/api/save',{'id':pid,'version':1,'name':'bad','data':{'rooms':[]}})[0],403)
        lock={'id':pid,'clientId':base['clientId'],'token':created['token'],'generation':created['generation']}
        self.assertEqual(self.call(alice,'/api/cloud/save',{**lock,'version':1,'name':'bad','data':{'rooms':[]}})[0],423)
        status,saved=self.call(admin,'/api/cloud/save',{**lock,'version':1,'name':'Cloud room updated','data':{'rooms':[]}})
        self.assertEqual((status,saved['version']),(200,2))
        self.assertEqual(self.call(admin,'/api/cloud/save',{**lock,'version':1,'name':'stale','data':{'rooms':[]}})[0],409)
        self.assertEqual(self.call(viewer,'/api/cloud/project?id='+str(pid))[1]['name'],'Cloud room updated')
        self.assertEqual([v['version'] for v in self.call(viewer,'/api/cloud/history?id='+str(pid))[1]],[2,1])
        self.assertEqual(self.call(viewer,'/api/cloud/version?id='+str(pid)+'&version=1')[1]['name'],'Cloud room')
        self.assertEqual(self.call(admin,'/api/cloud/release',lock)[0],200)
        attempts=[(alice,'client-alice-12345'),(bob,'client-bob-123456')]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda pair:self.call(pair[0],'/api/cloud/acquire',{'id':pid,'clientId':pair[1]}),attempts))
        self.assertEqual(sorted(code for code,_ in results),[200,423])
        self.assertEqual(self.call(admin,'/api/cloud/save',{**lock,'version':2,'name':'old owner','data':{'rooms':[]}})[0],423)
        winner=next(i for i,(code,_) in enumerate(results) if code==200);client,client_id=attempts[winner];new=results[winner][1]
        new_lock={'id':pid,'clientId':client_id,'token':new['token'],'generation':new['generation']}
        self.assertGreater(new['generation'],created['generation'])
        self.assertEqual(self.call(client,'/api/cloud/heartbeat',new_lock)[0],200)
        self.assertEqual(self.call(client,'/api/cloud/save',{**new_lock,'version':2,'name':'winner','data':{'rooms':[]}})[0],200)
        self.assertEqual(self.call(client,'/api/cloud/release',new_lock)[0],200)
        self.assertEqual(self.call(viewer,'/api/cloud/acquire',{'id':pid,'clientId':'client-viewer-1234'})[0],403)
        raw=self.client();self.assertEqual(self.call(raw,'/api/login',{'name':'alice','password':'strong-pass-123'})[0],200);raw.csrf=''
        self.assertEqual(self.call(raw,'/api/cloud/acquire',{'id':pid,'clientId':'client-csrf-12345'})[0],403)
    def test_delete_and_restore_projects_respects_permissions_and_locks(self):
        admin=self.client();editor=self.client();viewer=self.client()
        self.assertEqual(self.call(admin,'/api/login',{'name':'admin','password':'test-password'})[0],200)
        self.assertEqual(self.call(admin,'/api/users/create',{'name':'delete-editor','password':'strong-pass-123','role':'editor'})[0],200)
        self.assertEqual(self.call(editor,'/api/login',{'name':'delete-editor','password':'strong-pass-123'})[0],200)
        self.assertEqual(self.call(viewer,'/api/login',{'name':'viewer','password':'test-viewer'})[0],200)
        status,private=self.call(admin,'/api/save',{'name':'Private','id':None,'version':0,'data':{'rooms':[]}});self.assertEqual(status,200)
        self.assertEqual(self.call(editor,'/api/projects/delete',{'id':private['id'],'version':1})[0],403)
        self.assertEqual(self.call(viewer,'/api/projects/delete',{'id':private['id'],'version':1})[0],403)
        self.assertEqual(self.call(admin,'/api/projects/delete',{'id':private['id'],'version':1})[0],200)
        self.assertFalse(any(p['id']==private['id'] for p in self.call(admin,'/api/projects')[1]))
        self.assertTrue(any(p['id']==private['id'] for p in self.call(admin,'/api/projects/trash')[1]))
        self.assertFalse(any(p['id']==private['id'] for p in self.call(editor,'/api/projects/trash')[1]))
        self.assertEqual(self.call(editor,'/api/projects/restore',{'id':private['id']})[0],403)
        self.assertEqual(self.call(admin,'/api/projects/restore',{'id':private['id']})[0],200)
        self.assertTrue(any(p['id']==private['id'] for p in self.call(admin,'/api/projects')[1]))
        _,created=self.call(admin,'/api/cloud/upload',{'name':'Shared delete','data':{'rooms':[]},'clientId':'delete-client-admin'})
        pid=created['project']['id'];lock={'id':pid,'clientId':'delete-client-admin','token':created['token'],'generation':created['generation']}
        self.assertEqual(self.call(editor,'/api/projects/delete',{**lock,'version':1})[0],423)
        self.assertEqual(self.call(admin,'/api/projects/delete',{**lock,'version':2})[0],409)
        self.assertEqual(self.call(admin,'/api/projects/delete',{**lock,'version':1})[0],200)
        self.assertFalse(any(p['id']==pid for p in self.call(viewer,'/api/projects')[1]))
        self.assertEqual(self.call(viewer,'/api/projects/trash')[0],403)
        self.assertEqual(self.call(viewer,'/api/cloud/history?id='+str(pid))[0],404)
        self.assertTrue(any(p['id']==pid for p in self.call(editor,'/api/projects/trash')[1]))
        self.assertEqual(self.call(editor,'/api/projects/restore',{'id':pid})[0],200)
        self.assertEqual(self.call(viewer,'/api/cloud/project?id='+str(pid))[1]['name'],'Shared delete')
        self.assertEqual(self.call(admin,'/api/cloud/save',{**lock,'version':1,'name':'stale','data':{'rooms':[]}})[0],423)
        self.assertEqual(self.call(viewer,'/api/cloud/history?id='+str(pid))[1][0]['version'],1)
if __name__=='__main__': unittest.main()
