"""Shared project storage. Call mutations inside a SQLite write transaction."""
import hashlib
import hmac
import json
import secrets
import time


class CloudError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def project_id(value):
    if isinstance(value, bool):
        raise CloudError(400, '项目编号无效')
    try:
        result = int(value)
    except (TypeError, ValueError):
        raise CloudError(400, '项目编号无效')
    if result <= 0 or str(value) != str(result):
        raise CloudError(400, '项目编号无效')
    return result


def client_id(value):
    if not isinstance(value, str) or not 12 <= len(value) <= 128 or not all(c.isalnum() or c in '-_' for c in value):
        raise CloudError(400, '浏览器会话标识无效')
    return value


def digest(token):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def cloud_row(db, pid):
    row = db.execute('''SELECT p.name,p.version,p.data,m.updated_at,m.updated_by
        FROM projects p JOIN project_meta m ON m.project_id=p.id
        WHERE p.id=? AND m.visibility='cloud'
        AND NOT EXISTS (SELECT 1 FROM project_trash t WHERE t.project_id=p.id)''', (pid,)).fetchone()
    if not row:
        raise CloudError(404, '云端项目不存在')
    return row


def lock_info(db, pid, now=None):
    now = time.time() if now is None else now
    row = db.execute('SELECT username,expires_at FROM project_locks WHERE project_id=? AND expires_at>?', (pid,now)).fetchone()
    return {'user':row[0], 'expiresAt':row[1]} if row else None


def item(db, pid):
    name,version,raw,updated_at,updated_by = cloud_row(db,pid)
    return {'id':pid,'name':name,'version':version,'data':json.loads(raw),'storage':'cloud',
            'updatedAt':updated_at,'updatedBy':updated_by,'lock':lock_info(db,pid)}


def create(db, name, raw, user, session, client, lease_seconds):
    now=time.time(); token=secrets.token_urlsafe(32)
    pid=db.execute('INSERT INTO projects(name,version,data) VALUES (?,1,?)',(name,raw)).lastrowid
    db.execute('INSERT INTO project_meta VALUES (?,?,?,?,?,?)',(pid,'cloud',user,now,now,user))
    db.execute('INSERT INTO project_history VALUES (?,?,?,?,?,?)',(pid,1,name,raw,user,now))
    db.execute('INSERT INTO project_locks VALUES (?,?,?,?,?,?,?)',(pid,session,client,digest(token),user,now+lease_seconds,1))
    return {'project':item(db,pid),'token':token,'generation':1,'expiresAt':now+lease_seconds,'leaseSeconds':lease_seconds}


def acquire(db, pid, user, session, client, lease_seconds):
    cloud_row(db,pid); now=time.time()
    old=db.execute('SELECT username,expires_at,generation FROM project_locks WHERE project_id=?',(pid,)).fetchone()
    if old and old[1]>now:
        raise CloudError(423,'项目正在由 '+old[0]+' 编辑')
    token=secrets.token_urlsafe(32); generation=(old[2]+1) if old else 1
    db.execute('''INSERT INTO project_locks VALUES (?,?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET
        session_id=excluded.session_id,client_id=excluded.client_id,token_hash=excluded.token_hash,
        username=excluded.username,expires_at=excluded.expires_at,generation=excluded.generation''',
        (pid,session,client,digest(token),user,now+lease_seconds,generation))
    return {'project':item(db,pid),'token':token,'generation':generation,'expiresAt':now+lease_seconds,'leaseSeconds':lease_seconds}


def require_lock(db,pid,user,session,client,token,generation,allow_expired=False):
    cloud_row(db,pid)
    row=db.execute('SELECT session_id,client_id,token_hash,username,expires_at,generation FROM project_locks WHERE project_id=?',(pid,)).fetchone()
    if (not row or not isinstance(token,str) or not hmac.compare_digest(row[2],digest(token)) or
        row[0]!=session or row[1]!=client or row[3]!=user or row[5]!=generation or (not allow_expired and row[4]<=time.time())):
        raise CloudError(423,'编辑锁已失效，请重新获取；未同步修改需要保留为本地草稿')


def renew(db,pid,user,session,client,token,generation,lease_seconds):
    require_lock(db,pid,user,session,client,token,generation)
    expires=time.time()+lease_seconds
    db.execute('UPDATE project_locks SET expires_at=? WHERE project_id=?',(expires,pid))
    return {'expiresAt':expires,'leaseSeconds':lease_seconds}


def release(db,pid,user,session,client,token,generation):
    require_lock(db,pid,user,session,client,token,generation,allow_expired=True)
    db.execute("UPDATE project_locks SET expires_at=0,token_hash='' WHERE project_id=?",(pid,))
    return {'released':True}


def release_own(db,pid,user):
    cloud_row(db,pid)
    row=db.execute('SELECT username FROM project_locks WHERE project_id=? AND expires_at>?',(pid,time.time())).fetchone()
    if row and row[0]!=user:
        raise CloudError(403,'只能结束自己占用的编辑锁')
    db.execute("UPDATE project_locks SET expires_at=0,token_hash='' WHERE project_id=?",(pid,))
    return {'released':True}


def save(db,pid,user,session,client,token,generation,version,name,raw):
    require_lock(db,pid,user,session,client,token,generation)
    if isinstance(version,bool) or not isinstance(version,int) or version<1:
        raise CloudError(400,'版本无效')
    changed=db.execute('UPDATE projects SET name=?,data=?,version=version+1 WHERE id=? AND version=?',(name,raw,pid,version))
    if changed.rowcount!=1:
        raise CloudError(409,'云端版本已变化；未同步修改需要保留为本地草稿')
    now=time.time(); version+=1
    db.execute('UPDATE project_meta SET updated_at=?,updated_by=? WHERE project_id=?',(now,user,pid))
    db.execute('INSERT INTO project_history VALUES (?,?,?,?,?,?)',(pid,version,name,raw,user,now))
    return {'id':pid,'version':version,'updatedAt':now,'updatedBy':user}
