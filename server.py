import os, json, sqlite3, hashlib, secrets, hmac, time, re, ssl, threading, socket
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from pathlib import Path
from contextlib import closing
from micro_module import convert_micro_module
import cloud
ROOT = Path(__file__).resolve().parent
DB = os.environ.get('DCIM_DB', str(ROOT / 'data.sqlite3'))
SESSIONS = {}
SESSIONS_LOCK = threading.RLock()
FAILED_LOGINS = {}
LEASE_SECONDS = max(15, int(os.environ.get('DCIM_LEASE_SECONDS', '90')))
PASSWORD_ROUNDS = 200000

class APIError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status

def database_error_message(error):
    # Extended SQLite codes retain the primary result code in the low byte.
    code = getattr(error, 'sqlite_errorcode', 0) & 0xff
    if code == sqlite3.SQLITE_READONLY:
        return '数据库无法写入，请检查服务对数据库文件及所在文件夹的读写权限'
    if code in (sqlite3.SQLITE_PERM, sqlite3.SQLITE_CANTOPEN):
        return '数据库无法访问，请检查数据库路径以及文件和所在文件夹的访问权限'
    if code in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
        return '数据库正被其他操作占用，请稍后重试'
    if code == sqlite3.SQLITE_FULL:
        return '数据库所在磁盘空间不足，请清理空间后重试'
    return '数据库暂时不可用，请检查服务日志后重试'

def password_digest(password, salt):
    return hashlib.pbkdf2_hmac('sha256',password.encode(),bytes.fromhex(salt),PASSWORD_ROUNDS).hex()

def valid_password(password):
    return isinstance(password,str) and 8 <= len(password) <= 128

def token_hash(token):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()
def connect():
    db = sqlite3.connect(DB, timeout=10)
    db.execute('PRAGMA foreign_keys=ON')
    return db
def init():
    with closing(connect()) as db, db:
        db.executescript('''CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, salt TEXT NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS projects (id INTEGER PRIMARY KEY, name TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS project_meta (project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
          visibility TEXT NOT NULL CHECK(visibility IN ('private','cloud')), owner TEXT NOT NULL,
          created_at REAL NOT NULL, updated_at REAL NOT NULL, updated_by TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS project_locks (project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
          session_id TEXT NOT NULL, client_id TEXT NOT NULL, token_hash TEXT NOT NULL, username TEXT NOT NULL,
          expires_at REAL NOT NULL, generation INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS project_history (project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          version INTEGER NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, changed_by TEXT NOT NULL, changed_at REAL NOT NULL,
          PRIMARY KEY(project_id,version));
        CREATE TABLE IF NOT EXISTS project_trash (project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
          deleted_by TEXT NOT NULL,deleted_at REAL NOT NULL);''')
        for name, role, env in [('admin','editor','DCIM_ADMIN_PASSWORD'),('viewer','viewer','DCIM_VIEWER_PASSWORD')]:
            password = os.environ.get(env, 'admin' if name == 'admin' else None)
            if password and not db.execute('SELECT 1 FROM users WHERE name=?',(name,)).fetchone():
                salt = secrets.token_hex(16)
                digest = password_digest(password,salt)
                db.execute('INSERT INTO users VALUES (?,?,?,?)',(name,salt,digest,role))
def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get('rooms'), list): raise ValueError('项目格式无效')
    ids=set()
    def ident(obj):
        if not isinstance(obj,dict): raise ValueError('对象格式无效')
        i=obj.get('id')
        if not isinstance(i,str) or not i or i in ids: raise ValueError('对象 ID 无效或重复')
        ids.add(i)
    def num(v, low, high):
        if isinstance(v,bool) or not isinstance(v,(int,float)) or not low <= v <= high: raise ValueError('数值超出范围')
    builtin_types={'server':'服务器','switch':'交换机','router':'路由器','firewall':'防火墙','patchPanel':'配线架','pdu':'PDU','kvm':'KVM','storage':'存储','ups':'UPS','blank':'盲板','other':'其他'}
    builtin_colors={'#2466ad','#9349b8','#098b87','#ca4f5b','#6d788c','#b95e39','#5a64b1','#bd8018','#a86247','#84949d','#60788b'}
    custom=data.get('customDeviceTypes',[])
    if not isinstance(custom,list): raise ValueError('自定义设备类型列表无效')
    type_names={v.casefold() for v in builtin_types.values()};type_ids=set(builtin_types);type_colors=set(builtin_colors)
    for item in custom:
        ident(item)
        name=item.get('name');color=item.get('color');type_id=item['id']
        if type_id in type_ids: raise ValueError('设备类型 ID 重复')
        if not isinstance(name,str) or not name.strip() or len(name)>60 or name.strip().casefold() in type_names: raise ValueError('设备类型名称无效或重复')
        if not isinstance(color,str) or not re.fullmatch(r'#[0-9a-fA-F]{6}',color) or color.lower() in type_colors: raise ValueError('设备类型颜色无效或重复')
        type_names.add(name.strip().casefold());type_ids.add(type_id);type_colors.add(color.lower())
    models=data.get('deviceModels',[])
    if not isinstance(models,list): raise ValueError('设备模型列表无效')
    for model in models:
        ident(model)
        if not isinstance(model.get('name'),str) or not model['name'].strip() or len(model['name'])>100: raise ValueError('设备模型名称无效')
        if not isinstance(model.get('type'),str) or not model['type'].strip(): raise ValueError('设备模型类型无效')
        num(model.get('height'),1,100)
        if not isinstance(model['height'],int): raise ValueError('设备模型 U 数必须为整数')
        for key,limit in (('power',1000000),('weight',10000)):
            if model.get(key) is not None: num(model[key],0,limit)
        if model.get('powerFactor') is not None:
            num(model['powerFactor'],0,1)
            if model['powerFactor']==0: raise ValueError('功率因数必须大于 0')
        if model.get('color') and (not isinstance(model['color'],str) or not re.fullmatch(r'#[0-9a-fA-F]{6}',model['color'])): raise ValueError('设备模型颜色无效')
    for room in data['rooms']:
        ident(room); num(room.get('width'),1000,100000); num(room.get('depth'),1000,100000); num(room.get('height'),1000,20000)
        for key in ('powerCapacity','coolingCapacity','otherHeat'):
            if room.get(key) is not None: num(room[key],0,1000000000)
        cooling=room.get('coolingUnits',[])
        if not isinstance(cooling,list): raise ValueError('制冷设备列表无效')
        for unit in cooling:
            if not isinstance(unit,dict): raise ValueError('制冷设备无效')
            ident(unit)
            if not isinstance(unit.get('name'),str) or not unit['name'].strip() or len(unit['name'])>100: raise ValueError('制冷设备名称无效')
            if unit.get('status') not in ('运行','备用','停用','故障','未知'): raise ValueError('制冷设备状态无效')
            if unit.get('capacity') is not None: num(unit['capacity'],0,1000000000)
        nodes=room.get('powerNodes',[])
        if not isinstance(nodes,list): raise ValueError('供电节点列表无效')
        by_id={}
        for node in nodes:
            if not isinstance(node,dict): raise ValueError('供电节点无效')
            ident(node)
            if not isinstance(node.get('name'),str) or not node['name'].strip() or len(node['name'])>100: raise ValueError('供电节点名称无效')
            if node.get('kind') not in ('配电','UPS','PDU'): raise ValueError('供电节点类型无效')
            if node.get('capacity') is not None: num(node['capacity'],0,1000000000)
            by_id[node['id']]=node
        for node in nodes:
            seen=set()
            current=node
            while current:
                if current['id'] in seen: raise ValueError('供电路径存在环路')
                seen.add(current['id'])
                parent=current.get('parent')
                if parent is not None and parent not in by_id: raise ValueError('供电上级不存在')
                current=by_id.get(parent)
        facilities=room.get('facilities',[])
        if not isinstance(facilities,list): raise ValueError('设施列表无效')
        for facility in facilities:
            if not isinstance(facility,dict): raise ValueError('设施格式无效')
            ident(facility)
            if facility.get('kind') not in ('ac','powerCabinet'): raise ValueError('设施类型无效')
            for k in ('x','y'): num(facility.get(k),0,100000)
            for k in ('width','depth'): num(facility.get(k),100,3000)
            num(facility.get('physicalHeight'),100,room['height'])
            if facility['x']+facility['width']>room['width'] or facility['y']+facility['depth']>room['depth']: raise ValueError('设施超出房间边界')
        objects=facilities+room.get('racks',[])
        for i, item in enumerate(objects) if facilities else []:
            if not isinstance(item,dict): raise ValueError('空间对象格式无效')
            for old in objects[:i]:
                if item.get('x',0) < old.get('x',0)+old.get('width',0) and old.get('x',0) < item.get('x',0)+item.get('width',0) and item.get('y',0) < old.get('y',0)+old.get('depth',0) and old.get('y',0) < item.get('y',0)+item.get('depth',0): raise ValueError('空间对象重叠：'+str(old.get('name','')))
        racks=room.get('racks')
        if not isinstance(racks,list): raise ValueError('机柜列表无效')
        for r in racks:
            ident(r)
            if r.get('facing') is not None and r['facing'] not in ('north','south','east','west'): raise ValueError('机柜正面方向无效')
            if r.get('powerNode') is not None and r['powerNode'] not in by_id: raise ValueError('机柜供电节点不存在')
            for k in ('x','y'): num(r.get(k),0,100000)
            num(r.get('width'),100,3000); num(r.get('depth'),100,3000); num(r.get('u'),1,100)
            if not isinstance(r['u'],int): raise ValueError('机柜 U 数必须为整数')
            if r.get('physicalHeight') is not None:
                num(r['physicalHeight'], r['u']*44.45, 20000)
                if r['physicalHeight'] > room['height']: raise ValueError('机柜高度超出房间高度')
            if r['x']+r['width']>room['width'] or r['y']+r['depth']>room['depth']: raise ValueError('机柜超出房间边界')
            for other in racks:
                if other is r: break
                if r['x'] < other['x']+other['width'] and other['x'] < r['x']+r['width'] and r['y'] < other['y']+other['depth'] and other['y'] < r['y']+r['depth']: raise ValueError('机柜重叠：'+str(other.get('name','')))
            pdus=r.get('pdus',[])
            if not isinstance(pdus,list): raise ValueError('PDU 列表无效')
            pdu_ids=set()
            for pdu in pdus:
                if not isinstance(pdu,dict) or not isinstance(pdu.get('id'),str) or not pdu['id'] or pdu['id'] in pdu_ids: raise ValueError('PDU ID 无效或重复')
                pdu_ids.add(pdu['id'])
                if pdu.get('side') not in ('L','R') or pdu.get('phase') not in ('single','three'): raise ValueError('PDU 安装侧或相位无效')
                num(pdu.get('voltage'),1,1000); num(pdu.get('current'),1,10000); num(pdu.get('socketCount'),1,1000)
                if not isinstance(pdu['socketCount'],int): raise ValueError('PDU 插孔数必须为整数')
                if pdu.get('socketCurrent') is not None: num(pdu['socketCurrent'],0,1000000000)
            if not isinstance(r.get('devices'),list): raise ValueError('设备列表无效')
            for d in r['devices']:
                ident(d); num(d.get('start'),1,r['u']); num(d.get('height'),1,r['u'])
                if not isinstance(d.get('name'),str) or not d['name'].strip(): raise ValueError('设备名称无效')
                if d.get('power') is not None: num(d['power'],0,1000000)
                if d.get('weight') is not None: num(d['weight'],0,10000)
                if d.get('powerFactor') is not None:
                    num(d['powerFactor'],0,1)
                    if d['powerFactor']==0: raise ValueError('功率因数必须大于 0')
                ips=d.get('ipAddresses',[])
                if ips is not None and (not isinstance(ips,list) or not all(isinstance(x,str) for x in ips)): raise ValueError('设备 IP 地址列表无效')
                links=d.get('powerConnections',[])
                if links is not None and (not isinstance(links,list) or not all(isinstance(x,dict) and isinstance(x.get('pduId'),str) for x in links)): raise ValueError('设备 PDU 接线格式无效')
                if not isinstance(d['start'],int) or not isinstance(d['height'],int) or d['start']+d['height']-1>r['u']: raise ValueError('设备 U 位越界')
                for old in r['devices']:
                    if old is d: break
                    if d['start'] < old['start']+old['height'] and old['start'] < d['start']+d['height']: raise ValueError('U 位冲突：'+str(old.get('name','')))
        modules=room.get('microModules',[])
        if not isinstance(modules,list): raise ValueError('微模块列表无效')
        spatial_ids={o['id'] for o in facilities+racks};grouped=set()
        for module in modules:
            ident(module)
            if not isinstance(module.get('name'),str) or not module['name'].strip() or len(module['name'])>100: raise ValueError('微模块名称无效')
            members=module.get('memberIds')
            if not isinstance(members,list) or len(members)<2 or not all(isinstance(i,str) and i in spatial_ids for i in members) or len(set(members))!=len(members): raise ValueError('微模块成员无效')
            if grouped.intersection(members): raise ValueError('设备不能同时属于多个微模块')
            grouped.update(members)
class ExclusiveHTTPServer(ThreadingHTTPServer):
    # Windows SO_REUSEADDR can let two unrelated services share the same port.
    allow_reuse_address = os.name != 'nt'

    def server_bind(self):
        if os.name == 'nt' and hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        return super().server_bind()


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, obj, cookie=None):
        raw=json.dumps(obj,ensure_ascii=False).encode(); self.send_response(status); self.send_header('Content-Type','application/json; charset=utf-8'); self.send_header('Content-Length',str(len(raw))); self.send_header('Cache-Control','no-store')
        if cookie: self.send_header('Set-Cookie',cookie)
        self.end_headers(); self.wfile.write(raw)
    def session(self):
        cookies=dict(x.strip().split('=',1) for x in self.headers.get('Cookie','').split(';') if '=' in x)
        with SESSIONS_LOCK:
            s=SESSIONS.get(cookies.get('sid'))
            return s if s and s['expires']>time.time() else None
    def require_session(self):
        s=self.session()
        if not s: raise APIError(401,'请登录')
        return s
    def require_editor(self,s):
        if s['role']!='editor': raise APIError(403,'只读用户无权编辑')
    def require_admin(self,s):
        if s['user']!='admin': raise APIError(403,'仅管理员可管理用户')
    def check_csrf(self,s):
        token=self.headers.get('X-DCIM-CSRF','')
        if not hmac.compare_digest(token,s['csrf']): raise APIError(403,'请求验证失败，请刷新后重试')
    def cookie(self,sid,clear=False):
        return 'sid='+sid+'; HttpOnly; SameSite=Strict; Path=/'+('; Secure' if isinstance(self.connection,ssl.SSLSocket) else '')+('; Max-Age=0' if clear else '')
    def query_id(self,query,key='id'):
        values=parse_qs(query).get(key,[])
        if len(values)!=1: raise APIError(400,'参数无效')
        return cloud.project_id(values[0])
    def do_GET(self):
        try:
            parsed=urlparse(self.path);path=parsed.path
            if path=='/api/session':
                s=self.session(); return self.respond(200, {'user':s['user'],'role':s['role'],'csrf':s['csrf'],'isAdmin':s['user']=='admin'} if s else {})
            if path=='/api/projects':
                s=self.require_session()
                with closing(connect()) as db, db:
                    rows=db.execute('''SELECT p.id,p.name,p.version,p.data,m.visibility,m.updated_at,m.updated_by
                        FROM projects p LEFT JOIN project_meta m ON m.project_id=p.id
                        WHERE NOT EXISTS (SELECT 1 FROM project_trash t WHERE t.project_id=p.id)
                        AND (m.visibility='cloud' OR (m.visibility='private' AND m.owner=?) OR (m.project_id IS NULL AND ?='admin'))
                        ORDER BY p.id''',(s['user'],s['user'])).fetchall()
                    result=[{'id':a,'name':b,'version':c,'data':json.loads(d),'storage':'cloud' if vis=='cloud' else 'legacy',
                             'updatedAt':updated,'updatedBy':by,'lock':cloud.lock_info(db,a) if vis=='cloud' else None}
                            for a,b,c,d,vis,updated,by in rows]
                return self.respond(200,result)
            if path in ('/api/cloud/project','/api/cloud/status','/api/cloud/history','/api/cloud/version'):
                self.require_session();pid=self.query_id(parsed.query)
                with closing(connect()) as db, db:
                    if path=='/api/cloud/project': result=cloud.item(db,pid)
                    elif path=='/api/cloud/status':
                        _,version,_,updated,by=cloud.cloud_row(db,pid)
                        result={'id':pid,'version':version,'updatedAt':updated,'updatedBy':by,'lock':cloud.lock_info(db,pid)}
                    elif path=='/api/cloud/history':
                        cloud.cloud_row(db,pid)
                        result=[{'version':v,'name':name,'user':user,'time':changed} for v,name,user,changed in db.execute(
                            'SELECT version,name,changed_by,changed_at FROM project_history WHERE project_id=? ORDER BY version DESC LIMIT 100',(pid,))]
                    else:
                        cloud.cloud_row(db,pid);version=self.query_id(parsed.query,'version')
                        row=db.execute('SELECT name,data FROM project_history WHERE project_id=? AND version=?',(pid,version)).fetchone()
                        if not row: raise APIError(404,'历史版本不存在')
                        result={'name':row[0],'data':json.loads(row[1]),'version':version}
                return self.respond(200,result)
            if path=='/api/projects/trash':
                s=self.require_session();self.require_editor(s)
                with closing(connect()) as db, db:
                    rows=db.execute('''SELECT p.id,p.name,p.version,m.visibility,t.deleted_by,t.deleted_at
                        FROM projects p JOIN project_trash t ON t.project_id=p.id LEFT JOIN project_meta m ON m.project_id=p.id
                        WHERE m.visibility='cloud' OR (m.visibility='private' AND m.owner=?) OR (m.project_id IS NULL AND ?='admin')
                        ORDER BY t.deleted_at DESC''',(s['user'],s['user'])).fetchall()
                return self.respond(200,[{'id':i,'name':name,'version':version,'storage':'cloud' if visibility=='cloud' else 'legacy','deletedBy':by,'deletedAt':when} for i,name,version,visibility,by,when in rows])
            if path=='/api/users':
                s=self.require_session();self.require_admin(s)
                with closing(connect()) as db, db: result=[{'name':name,'role':role} for name,role in db.execute('SELECT name,role FROM users ORDER BY name')]
                return self.respond(200,result)
            files={'/':'index.html','/app.js':'app.js','/catalog.js':'catalog.js','/layout.js':'layout.js','/power-metrics.js':'power-metrics.js','/local-store.js':'local-store.js','/scene.js':'scene.js','/vendor/three.module.min.js':'vendor/three.module.min.js','/style.css':'style.css'}
            if path not in files: return self.respond(404,{'error':'不存在'})
            content_type='text/html; charset=utf-8' if path=='/' else ('text/css; charset=utf-8' if path.endswith('.css') else 'text/javascript; charset=utf-8')
            raw=(ROOT/'static'/files[path]).read_bytes(); self.send_response(200); self.send_header('Content-Type',content_type); self.send_header('Cache-Control','no-cache'); self.send_header('Content-Length',str(len(raw))); self.end_headers(); self.wfile.write(raw)
        except (APIError,cloud.CloudError) as e: return self.respond(e.status,{'error':str(e)})
        except sqlite3.Error as error:
            print('Database error:',getattr(error,'sqlite_errorname','unknown'),flush=True)
            return self.respond(503,{'error':database_error_message(error)})
    def do_POST(self):
        try:
            size=int(self.headers.get('Content-Length','0'))
            if size<0 or size>5000000: return self.respond(413,{'error':'请求过大'})
            body=json.loads(self.rfile.read(size)); path=urlparse(self.path).path
            if not isinstance(body,dict): raise ValueError('请求格式无效')
            if path=='/api/login':
                now=time.monotonic();address=self.client_address[0]
                with SESSIONS_LOCK:
                    attempts=[t for t in FAILED_LOGINS.get(address,[]) if now-t<300];FAILED_LOGINS[address]=attempts
                    if len(attempts)>=8: raise APIError(429,'登录尝试过多，请稍后再试')
                with closing(connect()) as db, db: row=db.execute('SELECT salt,password,role FROM users WHERE name=?',(body.get('name'),)).fetchone()
                if not row or not hmac.compare_digest(password_digest(str(body.get('password','')),row[0]),row[1]):
                    with SESSIONS_LOCK: FAILED_LOGINS.setdefault(address,[]).append(now)
                    return self.respond(401,{'error':'用户名或密码错误'})
                sid=secrets.token_urlsafe(32);csrf=secrets.token_urlsafe(32)
                with SESSIONS_LOCK:
                    FAILED_LOGINS.pop(address,None)
                    SESSIONS[sid]={'sid':sid,'user':body['name'],'role':row[2],'csrf':csrf,'expires':time.time()+28800}
                return self.respond(200,{'user':body['name'],'role':row[2],'csrf':csrf,'isAdmin':body['name']=='admin'},self.cookie(sid))
            s=self.require_session();self.check_csrf(s)
            if path=='/api/logout':
                with closing(connect()) as db, db: db.execute("UPDATE project_locks SET expires_at=0,token_hash='' WHERE session_id=?",(s['sid'],))
                with SESSIONS_LOCK: SESSIONS.pop(s['sid'],None)
                return self.respond(200,{},self.cookie('',True))
            if path=='/api/account/password':
                old=body.get('oldPassword');new=body.get('newPassword')
                if not valid_password(new): raise ValueError('新密码须为 8 至 128 个字符')
                with closing(connect()) as db, db:
                    row=db.execute('SELECT salt,password FROM users WHERE name=?',(s['user'],)).fetchone()
                    if not row or not hmac.compare_digest(password_digest(str(old or ''),row[0]),row[1]): raise APIError(403,'原密码不正确')
                    salt=secrets.token_hex(16);db.execute('UPDATE users SET salt=?,password=? WHERE name=?',(salt,password_digest(new,salt),s['user']))
                with SESSIONS_LOCK:
                    old_sessions=[sid for sid,other in SESSIONS.items() if sid!=s['sid'] and other['user']==s['user']]
                    for sid in old_sessions: SESSIONS.pop(sid,None)
                if old_sessions:
                    with closing(connect()) as db, db:
                        db.executemany("UPDATE project_locks SET expires_at=0,token_hash='' WHERE session_id=?",[(sid,) for sid in old_sessions])
                return self.respond(200,{'updated':True})
            if path=='/api/users/create':
                self.require_admin(s);name=body.get('name');password=body.get('password');role=body.get('role')
                if not isinstance(name,str) or not re.fullmatch(r'[\w.-]{2,40}',name): raise ValueError('用户名须为 2 至 40 位字母、数字、下划线或 . -')
                if not valid_password(password): raise ValueError('密码须为 8 至 128 个字符')
                if role not in ('editor','viewer'): raise ValueError('用户角色无效')
                salt=secrets.token_hex(16)
                with closing(connect()) as db, db:
                    try: db.execute('INSERT INTO users VALUES (?,?,?,?)',(name,salt,password_digest(password,salt),role))
                    except sqlite3.IntegrityError: raise APIError(409,'用户名已存在')
                return self.respond(200,{'name':name,'role':role})
            self.require_editor(s)
            if path=='/api/import-micro-module':
                converted=convert_micro_module(body)
                validate(converted['data'])
                return self.respond(200,converted)
            if path=='/api/validate':
                validate(body.get('data'))
                return self.respond(200,{'valid':True})
            if path=='/api/save':
                name=body.get('name'); data=body.get('data'); version=body.get('version'); pid=body.get('id')
                if not isinstance(name,str) or not name.strip() or len(name)>100: raise ValueError('项目名称无效')
                validate(data); raw=json.dumps(data,ensure_ascii=False,allow_nan=False)
                with closing(connect()) as db, db:
                    db.execute('BEGIN IMMEDIATE')
                    if pid is None:
                        cur=db.execute('INSERT INTO projects(name,version,data) VALUES (?,1,?)',(name,raw)); pid=cur.lastrowid; version=1
                        now=time.time();db.execute('INSERT INTO project_meta VALUES (?,?,?,?,?,?)',(pid,'private',s['user'],now,now,s['user']))
                    else:
                        pid=cloud.project_id(pid)
                        meta=db.execute('SELECT visibility,owner FROM project_meta WHERE project_id=?',(pid,)).fetchone()
                        if db.execute('SELECT 1 FROM project_trash WHERE project_id=?',(pid,)).fetchone(): raise APIError(404,'项目已删除')
                        if (meta and (meta[0]!='private' or meta[1]!=s['user'])) or (not meta and s['user']!='admin'):
                            raise APIError(403,'无权修改此项目，云端项目需要编辑锁')
                        cur=db.execute('UPDATE projects SET name=?,data=?,version=version+1 WHERE id=? AND version=?',(name,raw,pid,version))
                        if cur.rowcount!=1: raise APIError(409,'项目已被其他用户修改或不存在，请重新加载；当前修改未保存')
                        version+=1
                return self.respond(200,{'id':pid,'version':version})
            if path in ('/api/projects/delete','/api/projects/restore'):
                pid=cloud.project_id(body.get('id'))
                with closing(connect()) as db, db:
                    db.execute('BEGIN IMMEDIATE')
                    row=db.execute('''SELECT p.version,m.visibility,m.owner,t.project_id FROM projects p
                        LEFT JOIN project_meta m ON m.project_id=p.id LEFT JOIN project_trash t ON t.project_id=p.id WHERE p.id=?''',(pid,)).fetchone()
                    if not row: raise APIError(404,'项目不存在')
                    version,visibility,owner,trashed=row
                    if visibility!='cloud' and ((visibility=='private' and owner!=s['user']) or (visibility is None and s['user']!='admin')):
                        raise APIError(403,'无权操作此项目')
                    if path=='/api/projects/delete':
                        if trashed is not None: raise APIError(404,'项目已删除')
                        if isinstance(body.get('version'),bool) or not isinstance(body.get('version'),int) or body.get('version')!=version: raise APIError(409,'项目版本已变化，请刷新后重试')
                        if visibility=='cloud':
                            client=cloud.client_id(body.get('clientId'));generation=body.get('generation')
                            if isinstance(generation,bool) or not isinstance(generation,int): raise ValueError('编辑锁标识无效')
                            cloud.require_lock(db,pid,s['user'],s['sid'],client,body.get('token'),generation)
                            db.execute("UPDATE project_locks SET expires_at=0,token_hash='' WHERE project_id=?",(pid,))
                        db.execute('INSERT INTO project_trash VALUES (?,?,?)',(pid,s['user'],time.time()))
                        result={'deleted':True}
                    else:
                        if trashed is None: raise APIError(404,'回收站中没有此项目')
                        db.execute('DELETE FROM project_trash WHERE project_id=?',(pid,));result={'restored':True}
                return self.respond(200,result)
            if path=='/api/cloud/upload':
                name=body.get('name');data=body.get('data');client=cloud.client_id(body.get('clientId'))
                if not isinstance(name,str) or not name.strip() or len(name)>100: raise ValueError('项目名称无效')
                validate(data);raw=json.dumps(data,ensure_ascii=False,allow_nan=False)
                with closing(connect()) as db, db:
                    db.execute('BEGIN IMMEDIATE');result=cloud.create(db,name,raw,s['user'],s['sid'],client,LEASE_SECONDS)
                return self.respond(200,result)
            if path in ('/api/cloud/acquire','/api/cloud/heartbeat','/api/cloud/release','/api/cloud/release-own','/api/cloud/save'):
                pid=cloud.project_id(body.get('id'))
                with closing(connect()) as db, db:
                    db.execute('BEGIN IMMEDIATE')
                    if path=='/api/cloud/release-own': result=cloud.release_own(db,pid,s['user'])
                    else:
                        client=cloud.client_id(body.get('clientId'))
                        if path=='/api/cloud/acquire': result=cloud.acquire(db,pid,s['user'],s['sid'],client,LEASE_SECONDS)
                        else:
                            token=body.get('token');generation=body.get('generation')
                            if isinstance(generation,bool) or not isinstance(generation,int): raise ValueError('编辑锁标识无效')
                            if path=='/api/cloud/heartbeat': result=cloud.renew(db,pid,s['user'],s['sid'],client,token,generation,LEASE_SECONDS)
                            elif path=='/api/cloud/release': result=cloud.release(db,pid,s['user'],s['sid'],client,token,generation)
                            else:
                                name=body.get('name');data=body.get('data')
                                if not isinstance(name,str) or not name.strip() or len(name)>100: raise ValueError('项目名称无效')
                                validate(data);raw=json.dumps(data,ensure_ascii=False,allow_nan=False)
                                result=cloud.save(db,pid,s['user'],s['sid'],client,token,generation,body.get('version'),name,raw)
                return self.respond(200,result)
            return self.respond(404,{'error':'不存在'})
        except (APIError,cloud.CloudError) as e: return self.respond(e.status,{'error':str(e)})
        except (ValueError,TypeError,KeyError,json.JSONDecodeError) as e: return self.respond(400,{'error':str(e)})
        except sqlite3.Error as error:
            print('Database error:',getattr(error,'sqlite_errorname','unknown'),flush=True)
            return self.respond(503,{'error':database_error_message(error)})

def backup_database(label):
    backup_dir=Path(os.environ.get('DCIM_BACKUP_DIR',str(Path(DB).resolve().parent/'backups')))
    backup_dir.mkdir(parents=True,exist_ok=True)
    target=backup_dir/('cloud-'+label+'-'+time.strftime('%Y%m%d-%H%M%S')+'-'+secrets.token_hex(4)+'.sqlite3')
    try:
        with closing(connect()) as source, closing(sqlite3.connect(str(target))) as destination: source.backup(destination)
    except Exception:
        target.unlink(missing_ok=True)
        raise
    return target

def backup_before_cloud_upgrade():
    if not Path(DB).is_file(): return
    with closing(connect()) as db, db:
        tables={row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        needs_backup='projects' in tables and ('project_meta' not in tables or 'project_trash' not in tables) and db.execute('SELECT 1 FROM projects LIMIT 1').fetchone()
    if needs_backup: backup_database('before-upgrade')

def periodic_backups():
    interval=max(60,int(os.environ.get('DCIM_BACKUP_INTERVAL','43200')))
    while True:
        time.sleep(interval)
        try: backup_database('periodic')
        except (OSError,sqlite3.Error) as error: print('Backup failed:',error,flush=True)

def seed_demo_project():
    """Create the fictional shared demo only in a newly initialized, empty database."""
    sample_path = ROOT / 'examples' / 'demo-project.json'
    if not sample_path.is_file():
        print('Example file not found; starting without demo data.', flush=True)
        return False
    with sample_path.open(encoding='utf-8') as file:
        sample = json.load(file)
    if sample.get('format') != 'dcim-project-v1':
        raise ValueError('Example project format is invalid')
    data = sample.get('data')
    name = sample.get('name')
    if not isinstance(name, str) or not name.strip() or len(name) > 100:
        raise ValueError('Example project name is invalid')
    validate(data)
    raw = json.dumps(data, ensure_ascii=False, allow_nan=False)
    with closing(connect()) as db, db:
        db.execute('BEGIN IMMEDIATE')
        if db.execute('SELECT 1 FROM projects LIMIT 1').fetchone():
            return False
        now = time.time()
        project_id = db.execute('INSERT INTO projects(name,version,data) VALUES (?,1,?)', (name,raw)).lastrowid
        db.execute('INSERT INTO project_meta VALUES (?,?,?,?,?,?)', (project_id,'cloud','admin',now,now,'admin'))
        db.execute('INSERT INTO project_history VALUES (?,?,?,?,?,?)', (project_id,1,name,raw,'admin',now))
    print('Created the fictional demo project.', flush=True)
    return True


if __name__=='__main__':
    fresh_database = not Path(DB).exists()
    backup_before_cloud_upgrade()
    init()
    seed_enabled = os.environ.get('DCIM_DEMO_SEED', '0' if 'DCIM_DB' in os.environ else '1') == '1'
    if fresh_database and seed_enabled:
        seed_demo_project()
    host=os.environ.get('DCIM_HOST','127.0.0.1');port=int(os.environ.get('DCIM_PORT','8018'))
    cert=os.environ.get('DCIM_TLS_CERT');key=os.environ.get('DCIM_TLS_KEY');remote=host not in ('127.0.0.1','localhost','::1')
    if bool(cert)!=bool(key): raise SystemExit('HTTPS 需要同时设置 DCIM_TLS_CERT 和 DCIM_TLS_KEY')
    if remote:
        with closing(connect()) as db, db: admin=db.execute("SELECT salt,password FROM users WHERE name='admin'").fetchone()
        if admin and hmac.compare_digest(password_digest('admin',admin[0]),admin[1]): raise SystemExit('局域网访问前请先在本机修改默认管理员密码')
        if not cert and os.environ.get('DCIM_ALLOW_INSECURE_LAN')!='1': raise SystemExit('局域网访问需要配置 HTTPS 证书，或明确设置 DCIM_ALLOW_INSECURE_LAN=1')
    server=ExclusiveHTTPServer((host,port),Handler)
    if cert:
        context=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);context.load_cert_chain(cert,key);server.socket=context.wrap_socket(server.socket,server_side=True)
    threading.Thread(target=periodic_backups,daemon=True).start()
    print('Listening on %s://%s:%s' % ('https' if cert else 'http',host,port),flush=True)
    server.serve_forever()
