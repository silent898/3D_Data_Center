"""Convert a micro-module export into a DCIM project without altering the source."""
import copy
import math
import uuid


class MigrationError(ValueError):
    pass


def _id(module_id, kind, source_id):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"micro-module:{module_id}:{kind}:{source_id}"))


def convert_micro_module(payload, *, room_name=None, source_code=None):
    if not isinstance(payload, dict):
        raise MigrationError('微模块数据必须是 JSON 对象')
    module = payload.get('module', payload)
    if not isinstance(module, dict) or not isinstance(module.get('id'), str) or not module['id']:
        raise MigrationError('微模块缺少有效 ID')
    if not isinstance(module.get('name'), str) or not module['name'].strip():
        raise MigrationError('微模块缺少名称')
    cabinets = module.get('cabinets')
    layout = module.get('layout')
    if not isinstance(cabinets, list) or not isinstance(layout, dict):
        raise MigrationError('微模块缺少机柜或布局')
    def number(key, default=None):
        value = layout.get(key, default)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value <= 0:
            raise MigrationError('布局参数无效：' + key)
        return value
    width, depth, cabinet_height = number('cabinetW'), number('cabinetD'), number('cabinetH')
    aisle, u_height = number('coldAisleW'), number('uHeightMm', 44.45)
    if abs(u_height - 44.45) > 0.001:
        raise MigrationError('当前平台仅支持 44.45 mm/U，无法无损转换该布局')
    if not cabinets:
        raise MigrationError('微模块没有机柜')
    for c in cabinets:
        if not isinstance(c, dict) or not isinstance(c.get('id'),str) or not c['id']:
            raise MigrationError('柜体缺少 ID')
        if c.get('row') not in ('A','B') or not isinstance(c.get('index'),int) or isinstance(c.get('index'),bool) or c['index'] < 1:
            raise MigrationError('柜体排号或位置无效：'+c['id'])
        if c.get('kind') not in ('rack','powerCabinet','ac') or not isinstance(c.get('units'),list):
            raise MigrationError('柜体类型或设备列表无效：'+c['id'])
    if len({c['id'] for c in cabinets}) != len(cabinets):
        raise MigrationError('微模块存在重复柜体 ID')
    if len({(c['row'],c['index']) for c in cabinets}) != len(cabinets):
        raise MigrationError('微模块存在重复排位')
    module_id = module['id']
    margin=1000
    max_index=max(c['index'] for c in cabinets)
    room = {
        'id': _id(module_id,'room','room'), 'name': room_name or module['name'],
        'width': max_index * width + 2*margin, 'depth': 2*depth + aisle + 2*margin,
        'height': max(2500,cabinet_height+500), 'racks': [], 'facilities': [],
        'powerNodes': [], 'coolingUnits': [],
        'reference': {'format':'micro-module.v1','sourceCode':source_code,
                      'module':copy.deepcopy(module)}
    }
    if isinstance(payload.get('module'),dict):
        room['reference']['exportEnvelope']={k:copy.deepcopy(v) for k,v in payload.items() if k!='module'}
    for c in cabinets:
        source_id=c['id']
        object_id=_id(module_id,'cabinet',source_id)
        pos={'id':object_id,'name':str(c.get('label') or source_id),
             'x':margin+(c['index']-1)*width,
             'y':margin+(depth+aisle if c['row']=='B' else 0),
             'width':width,'depth':depth,'physicalHeight':cabinet_height,
             'sourceId':source_id,'sourceRow':c['row'],'sourceIndex':c['index']}
        if c['kind']=='rack':
            cap=c.get('capacityU')
            if not isinstance(cap,int) or isinstance(cap,bool):
                raise MigrationError('机柜容量 U 无效：'+source_id)
            rack={**pos,'u':cap,'devices':[],'pdus':copy.deepcopy(c.get('pdus') or [])}
            for device in c['units']:
                if not isinstance(device,dict) or not isinstance(device.get('id'),str) or not device['id']:
                    raise MigrationError('设备缺少 ID：'+source_id)
                rack['devices'].append({
                    'id':_id(module_id,'device',device['id']),
                    'sourceId':device['id'], 'name':device.get('name'),
                    'start':device.get('startU'), 'height':device.get('uHeight'),
                    'power':device.get('power'), 'weight':device.get('weight'), 'powerFactor':device.get('powerFactor'),
                    'type':device.get('type'), 'vendor':device.get('vendor'),
                    'model':device.get('model'), 'serialNumber':device.get('serialNumber'),
                    'assetTag':device.get('assetTag'), 'ipAddresses':copy.deepcopy(device.get('ipAddresses',[])),
                    'installedAt':device.get('installedAt'), 'notes':device.get('notes'),
                    'color':device.get('color'), 'powerConnections':copy.deepcopy(device.get('powerConnections',[])),
                })
            room['racks'].append(rack)
        else:
            facility={**pos,'kind':c['kind'],'reference':copy.deepcopy(c)}
            room['facilities'].append(facility)
            if c['kind']=='powerCabinet':
                room['powerNodes'].append({'id':_id(module_id,'power',source_id),
                    'name':facility['name'],'kind':'配电','capacity':None,'parent':None,
                    'facilityId':object_id,'breakers':copy.deepcopy(c.get('breakers') or [])})
            else:
                spec=c.get('acSpec')
                if spec is None: spec={}
                if not isinstance(spec,dict): raise MigrationError('空调参数无效：'+source_id)
                state={'running':'运行','standby':'备用','fault':'故障','off':'停用'}.get(spec.get('status'))
                if spec.get('status') is not None and state is None:
                    raise MigrationError('空调状态无效：'+source_id)
                rated=spec.get('coolingCapacityKW')
                if rated is not None and (isinstance(rated,bool) or not isinstance(rated,(int,float)) or not math.isfinite(rated) or rated<0):
                    raise MigrationError('空调制冷量无效：'+source_id)
                room['coolingUnits'].append({'id':_id(module_id,'cooling',source_id),
                    'name':facility['name'],'status':state or '未知',
                    'capacity':None if rated is None else rated*1000,
                    'facilityId':object_id,'acSpec':copy.deepcopy(spec)})
    return {'name':room_name or module['name'], 'data':{'rooms':[room]}}
