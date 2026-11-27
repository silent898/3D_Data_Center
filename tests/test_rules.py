import copy, unittest
from server import validate

def fixture():
    return {'rooms':[{'id':'room','width':12000,'depth':8000,'height':3000,'racks':[{'id':'rack','name':'R1','x':0,'y':0,'width':600,'depth':1000,'u':42,'devices':[{'id':'a','name':'server','start':10,'height':2,'power':500,'weight':15}]}]}]}
class Rules(unittest.TestCase):
    def test_valid(self): validate(fixture())
    def test_capacity_fields(self):
        p=fixture(); p['rooms'][0].update(powerCapacity=10000, coolingCapacity=12000, otherHeat=1000)
        validate(p)
        p['rooms'][0]['coolingCapacity']=-1
        with self.assertRaises(ValueError): validate(p)
        p['rooms'][0]['coolingCapacity']=None
        validate(p)
    def test_device_power_factor(self):
        p=fixture(); d=p['rooms'][0]['racks'][0]['devices'][0]
        for value in (0.5,1,None):
            d['powerFactor']=value
            validate(p)
        for value in (0,1.01,-0.1):
            d['powerFactor']=value
            with self.assertRaises(ValueError): validate(p)
    def test_rack_physical_height(self):
        p=fixture(); r=p['rooms'][0]['racks'][0]; r['physicalHeight']=2000
        validate(p)
        for height in (1000, 3100):
            r['physicalHeight']=height
            with self.assertRaises(ValueError): validate(p)
    def test_rack_facing(self):
        p=fixture(); r=p['rooms'][0]['racks'][0]
        for direction in ('north','south','east','west',None):
            r['facing']=direction
            validate(p)
        r['facing']='diagonal'
        with self.assertRaisesRegex(ValueError,'方向'): validate(p)
    def test_micro_module_membership(self):
        p=fixture();r=p['rooms'][0];r['facilities']=[{'id':'ac','name':'AC','kind':'ac','x':600,'y':0,'width':600,'depth':1000,'physicalHeight':2000}]
        r['microModules']=[{'id':'module','name':'M1','memberIds':['rack','ac']}];validate(p)
        r['microModules'].append({'id':'module2','name':'M2','memberIds':['rack','ac']})
        with self.assertRaisesRegex(ValueError,'多个微模块'): validate(p)
        r['microModules'].pop();r['microModules'][0]['memberIds']=['rack','missing']
        with self.assertRaisesRegex(ValueError,'成员'): validate(p)
    def test_custom_type_and_model_validation(self):
        p=fixture();p['customDeviceTypes']=[{'id':'custom','name':'测试设备','color':'#a040b0'}]
        p['deviceModels']=[{'id':'model','name':'标准设备','type':'custom','height':2,'power':450,'weight':12,'powerFactor':.95}];validate(p)
        p['customDeviceTypes'].append({'id':'custom2','name':'另一类型','color':'#a040b0'})
        with self.assertRaisesRegex(ValueError,'颜色'): validate(p)
        p['customDeviceTypes'].pop();p['deviceModels'][0]['height']=0
        with self.assertRaises(ValueError): validate(p)
    def test_cooling_units(self):
        p=fixture(); p['rooms'][0]['coolingUnits']=[{'id':'ac','name':'AC','status':'运行','capacity':2000}]
        validate(p)
        p['rooms'][0]['coolingUnits'][0]['status']='bad'
        with self.assertRaises(ValueError): validate(p)
        p['rooms'][0]['coolingUnits'][0]['status']='备用'
        p['rooms'][0]['coolingUnits'][0]['capacity']=-1
        with self.assertRaises(ValueError): validate(p)
    def test_power_topology(self):
        p=fixture(); room=p['rooms'][0]
        room['powerNodes']=[{'id':'ups','name':'UPS','kind':'UPS','capacity':1000,'parent':None},{'id':'pdu','name':'PDU','kind':'PDU','capacity':700,'parent':'ups'}]
        room['racks'][0]['powerNode']='pdu'
        validate(p)
        room['powerNodes'][0]['parent']='pdu'
        with self.assertRaisesRegex(ValueError,'环路'): validate(p)
        room['powerNodes'][0]['parent']=None
        room['racks'][0]['powerNode']='missing'
        with self.assertRaisesRegex(ValueError,'供电节点不存在'): validate(p)
        room['racks'][0]['powerNode']='pdu'
        room['powerNodes'][1]['capacity']=-1
        with self.assertRaises(ValueError): validate(p)
    def test_u_overlap(self):
        p=fixture(); d=copy.deepcopy(p['rooms'][0]['racks'][0]['devices'][0]); d['id']='b'; d['start']=11; p['rooms'][0]['racks'][0]['devices'].append(d)
        with self.assertRaisesRegex(ValueError,'U 位冲突'): validate(p)
    def test_u_bounds(self):
        p=fixture(); p['rooms'][0]['racks'][0]['devices'][0]['start']=42
        with self.assertRaisesRegex(ValueError,'越界'): validate(p)
    def test_rack_overlap(self):
        p=fixture(); r=copy.deepcopy(p['rooms'][0]['racks'][0]); r['id']='rack2'; r['devices']=[]; p['rooms'][0]['racks'].append(r)
        with self.assertRaisesRegex(ValueError,'重叠'): validate(p)
    def test_rack_outside(self):
        p=fixture(); p['rooms'][0]['racks'][0]['x']=11900
        with self.assertRaisesRegex(ValueError,'边界'): validate(p)
if __name__=='__main__': unittest.main()
