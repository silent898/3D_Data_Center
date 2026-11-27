import copy
from contextlib import closing
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from micro_module import convert_micro_module, MigrationError
from migrate_reference import prepare, apply
from server import validate


def fixture():
    return {'id':'source','name':'Micro','layout':{'cabinetW':600,'cabinetD':800,
            'cabinetH':2000,'coldAisleW':1200,'uHeightMm':44.45},'cabinets':[
        {'id':'A01','row':'A','index':1,'kind':'powerCabinet','label':'Power',
         'capacityU':0,'units':[],'breakers':[{'id':'b','kind':'outgoing','targetCabinetId':'A02','targetPduSide':'L'}]},
        {'id':'A02','row':'A','index':2,'kind':'rack','label':'Rack',
         'capacityU':42,'pdus':[{'id':'p','side':'L','phase':'single','voltage':220,'current':32,'socketCount':24}],
         'units':[{'id':'u1','name':'Host','startU':10,'uHeight':2,'type':'server','vendor':'Example',
                   'powerConnections':[{'pduId':'p','socket':2}], 'assetTag':'asset-1'}]},
        {'id':'B02','row':'B','index':2,'kind':'ac','label':'AC','capacityU':0,'units':[],
         'acSpec':{'coolingCapacityKW':35,'status':'running','shr':0.93}}
    ]}


class MigrationTests(unittest.TestCase):
    def test_conversion_preserves_source_and_maps_positions(self):
        source=fixture();before=copy.deepcopy(source)
        p=convert_micro_module({'version':1,'exportedAt':'2026-11-13','module':source},room_name='Room')
        validate(p['data'])
        room=p['data']['rooms'][0]
        self.assertEqual(source,before)
        self.assertEqual(room['reference']['module'],before)
        self.assertEqual(room['reference']['exportEnvelope'],{'version':1,'exportedAt':'2026-11-13'})
        rack=room['racks'][0];dev=rack['devices'][0]
        self.assertEqual((rack['x'],rack['y']),(1600,1000))
        self.assertEqual((dev['start'],dev['height'],dev['power'],dev['weight']),(10,2,None,None))
        self.assertEqual(dev['powerConnections'],[{'pduId':'p','socket':2}])
        self.assertEqual(dev['assetTag'],'asset-1')
        self.assertEqual(room['coolingUnits'][0]['capacity'],35000)
        self.assertEqual(len(room['facilities']),2)
        self.assertEqual(convert_micro_module(source)['data']['rooms'][0]['racks'][0]['id'],rack['id'])

    def test_invalid_positions_and_u_height_are_rejected(self):
        source=fixture()
        source['cabinets'][1]['index']=1
        with self.assertRaises(MigrationError): convert_micro_module(source)
        source=fixture();source['layout']['uHeightMm']=40
        with self.assertRaises(MigrationError): convert_micro_module(source)

    def test_missing_ac_state_is_unknown(self):
        source=fixture();source['cabinets'][2].pop('acSpec')
        p=convert_micro_module(source)
        validate(p['data'])
        unit=p['data']['rooms'][0]['coolingUnits'][0]
        self.assertEqual(unit['status'],'未知')
        self.assertIsNone(unit['capacity'])

    def test_apply_backup_and_idempotency(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'db.sqlite'
            with closing(sqlite3.connect(path)) as db:
                db.execute('CREATE TABLE projects (id INTEGER PRIMARY KEY,name TEXT,version INTEGER,data TEXT)')
                db.execute('INSERT INTO projects VALUES (1,?,1,?)',('existing','{"rooms":[]}')); db.commit()
            project,summary=prepare({'data':fixture(),'updatedAt':123},'Room','ROOM')
            self.assertEqual(summary['devices'],1)
            self.assertEqual(summary['unknownPower'],1)
            result=apply(project,path)
            self.assertEqual(result['status'],'created')
            self.assertTrue(Path(result['backup']).is_file())
            with closing(sqlite3.connect(result['backup'])) as backup:
                self.assertEqual(backup.execute('SELECT count(*) FROM projects').fetchone()[0],1)
            self.assertEqual(apply(project,path)['status'],'already-imported')
            with closing(sqlite3.connect(path)) as db:
                self.assertEqual(db.execute('SELECT count(*) FROM projects').fetchone()[0],2)
                raw=db.execute('SELECT data FROM projects WHERE id=?',(result['projectId'],)).fetchone()[0]
                self.assertEqual(json.loads(raw)['rooms'][0]['reference']['module'],fixture())


if __name__=='__main__':
    unittest.main()
