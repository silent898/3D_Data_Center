"""Read a micro-module collaboration room and create a server-side legacy project.

By default this is a dry run. --apply inserts a new project after validation and
an SQLite online backup. It never updates or deletes a source or local project.
"""
import argparse
import datetime
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import urllib.parse
import urllib.request

from micro_module import convert_micro_module
from server import validate


def fingerprint(module):
    return hashlib.sha256(json.dumps(module, ensure_ascii=False, sort_keys=True,
                                     separators=(',', ':')).encode('utf-8')).hexdigest()


def migration_summary(room):
    devices=[d for r in room['racks'] for d in r['devices']]
    missing=[]
    for rack in room['racks']:
        pdu_ids={p.get('id') for p in rack.get('pdus',[])}
        for device in rack['devices']:
            for conn in device.get('powerConnections',[]):
                if conn.get('pduId') not in pdu_ids:
                    missing.append({'rack':rack['sourceId'],'device':device['sourceId'],
                                    'pdu':conn.get('pduId'),'socket':conn.get('socket')})
    return {'racks':len(room['racks']),'facilities':len(room['facilities']),
            'devices':len(devices),'pdus':sum(len(r.get('pdus',[])) for r in room['racks']),
            'breakers':sum(len(f.get('reference',{}).get('breakers',[])) for f in room['facilities']),
            'coolingUnits':len(room['coolingUnits']),
            'unknownPower':sum(d['power'] is None for d in devices),
            'unknownWeight':sum(d['weight'] is None for d in devices),
            'missingConnections':missing}


def prepare(source, name=None, code=None):
    module=source.get('data',source)
    project=convert_micro_module(module,room_name=name,source_code=code)
    validate(project['data'])
    room=project['data']['rooms'][0]
    room['reference']['sourceHash']=fingerprint(module)
    room['reference']['sourceUpdatedAt']=source.get('updatedAt')
    return project, migration_summary(room)


def apply(project, database):
    database=Path(database).resolve()
    if not database.is_file():
        raise ValueError('数据库不存在，请先启动平台初始化数据库')
    db=sqlite3.connect(str(database),timeout=10)
    try:
        source=project['data']['rooms'][0]['reference']
        for project_id,raw in db.execute('SELECT id,data FROM projects'):
            try:
                old=json.loads(raw)
                if any(r.get('reference',{}).get('sourceCode')==source['sourceCode']
                       and r.get('reference',{}).get('sourceHash')==source['sourceHash']
                       for r in old.get('rooms',[])):
                    return {'status':'already-imported','projectId':project_id}
            except (ValueError,TypeError,AttributeError):
                continue
        backup_dir=database.parent/'backups'
        backup_dir.mkdir(exist_ok=True)
        stamp=datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')
        backup_path=backup_dir/('before-micro-module-'+stamp+'.sqlite3')
        with closing(sqlite3.connect(str(backup_path))) as backup:
            db.backup(backup)
        with db:
            cur=db.execute('INSERT INTO projects(name,version,data) VALUES (?,1,?)',
                           (project['name']+'（微模块迁移）',
                            json.dumps(project['data'],ensure_ascii=False,allow_nan=False)))
            project_id=cur.lastrowid
        return {'status':'created','projectId':project_id,'backup':str(backup_path)}
    finally:
        db.close()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url',required=True,help='参考系统 URL')
    parser.add_argument('--room',required=True,help='协作房间代码')
    parser.add_argument('--database',default=os.environ.get('DCIM_DB','data.sqlite3'))
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    parsed=urllib.parse.urlsplit(args.url)
    if parsed.scheme not in ('http','https') or not parsed.netloc:
        parser.error('请输入 HTTP(S) 参考系统地址')
    url=args.url.rstrip('/')+'/api/rooms/'+urllib.parse.quote(args.room,safe='')
    req=urllib.request.Request(url,headers={'Accept':'application/json'})
    with urllib.request.urlopen(req,timeout=15) as response:
        source=json.load(response)
    if source.get('code') != args.room:
        raise ValueError('源房间代码不匹配')
    project,summary=prepare(source,source.get('name'),args.room)
    print(json.dumps({'name':project['name'],'sourceHash':project['data']['rooms'][0]['reference']['sourceHash'],
                      'summary':summary},ensure_ascii=False,indent=2))
    if args.apply:
        print(json.dumps(apply(project,args.database),ensure_ascii=False,indent=2))
    else:
        print('仅试运行，未写入数据库。')


if __name__=='__main__':
    main()
