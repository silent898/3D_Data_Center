const test=require('node:test'),assert=require('node:assert/strict');
const {assessRackPdu,planningRackPower,planningRoomPower,rackUSummary,roomOverview,prepareConnections}=require('../static/power-metrics.js');
const rack=()=>({
 pdus:[{id:'L',side:'L',phase:'single',voltage:220,current:32,socketCount:24},
       {id:'R',side:'R',phase:'single',voltage:220,current:32,socketCount:24}],
 devices:[{id:'a',power:4000,powerFactor:.8,powerConnections:[{pduId:'L',socket:1},{pduId:'R',socket:1}]}]
});
test('complete dual connections compare apparent load to each PDU, not summed capacity',()=>{
 const result=assessRackPdu(rack());
 assert.deepEqual(result.limits,[5632,5632]);assert.equal(result.load,5000);
 assert.equal(result.decision,'未超出单路折算容量');
});
test('overload and three phase rating',()=>{
 const r=rack();r.devices[0].power=6000;r.pdus[1].phase='three';r.pdus[1].voltage=380;r.pdus[1].current=32;
 const result=assessRackPdu(r);assert.equal(result.decision,'超出单路折算容量');
 assert.equal(result.limits[1],Math.round(Math.sqrt(3)*380*32*.8));
});
test('missing data and duplicate sockets never produce a passing result',()=>{
 const r=rack();r.devices[0].powerFactor=null;
 let result=assessRackPdu(r);assert.equal(result.decision,'未校核');assert.equal(result.load,null);
 r.devices[0].powerFactor=.8;r.devices.push({id:'b',power:100,powerFactor:1,powerConnections:[{pduId:'L',socket:1},{pduId:'R',socket:2}]});
 result=assessRackPdu(r);assert.equal(result.decision,'未校核');assert.match(result.reasons.join(' '),/接线/);
});
test('an empty rack and missing PDU remain unassessed',()=>{
 const r=rack();r.devices=[];r.pdus.pop();const result=assessRackPdu(r);
 assert.equal(result.decision,'未校核');assert.equal(result.limits[1],null);
});
test('default redundant circuits use one 220 V / 20 A path and threshold colors',()=>{
 const r={devices:[{power:3520,powerFactor:1}]};let result=planningRackPower(r);
 assert.equal(result.capacity,4400);assert.equal(result.assumedPaths,2);assert.equal(result.status,'normal');
 r.devices[0].power=3521;assert.equal(planningRackPower(r).status,'warning');r.devices[0].power=4400;assert.equal(planningRackPower(r).status,'warning');
 r.devices[0].power=4401;assert.equal(planningRackPower(r).status,'danger');
});
test('configured ratings and power factor determine the equivalent single-path ceiling',()=>{
 const r=rack();r.devices[0].power=4000;const result=planningRackPower(r);
 assert.equal(result.limitVA,7040);assert.equal(result.capacity,5632);assert.equal(result.knownVA,5000);assert.equal(result.status,'normal');
 r.devices[0].powerFactor=null;const estimate=planningRackPower(r);assert.equal(estimate.capacity,7040);assert.equal(estimate.assumedFactor,true);assert.equal(estimate.status,'unknown');
});
test('unknown load is not marked safe and a known overload remains an alert',()=>{
 const r={devices:[{power:null},{power:1000,powerFactor:1}]};assert.equal(planningRackPower(r).status,'unknown');
 r.devices[1].power=4500;assert.equal(planningRackPower(r).status,'danger');
 r.pdus=[{side:'L',phase:'single',voltage:220,current:20},{side:'L',phase:'single',voltage:220,current:20}];assert.equal(planningRackPower(r).capacity,null);
});
test('a missing power value does not imply that known power factors were assumed',()=>{
 const result=planningRackPower({devices:[{power:1000,powerFactor:.8},{power:null}]});
 assert.equal(result.capacity,3520);assert.equal(result.assumedFactor,false);assert.equal(result.status,'unknown');
});
test('room capacity uses its recorded limit or the sum of rack single-path ceilings',()=>{
 const room={racks:[{devices:[{power:3000,powerFactor:1}]},{devices:[{power:500,powerFactor:1}]}]};
 assert.equal(planningRoomPower(room).capacity,8800);assert.equal(planningRoomPower(room).known,3500);
 room.powerCapacity=4000;assert.equal(planningRoomPower(room).capacity,4000);assert.equal(planningRoomPower(room).status,'warning');assert.equal(planningRoomPower(room).assumedPaths,0);
});
test('usable U space excludes occupied slots and one free slot next to each device without double counting',()=>{
 const result=rackUSummary({u:10,devices:[{start:2,height:2},{start:5,height:1}]});
 assert.deepEqual(result,{total:10,used:3,reserved:3,available:4,spacingIssues:0});
 assert.deepEqual(rackUSummary({u:4,devices:[{start:1,height:1},{start:2,height:1}]}),{total:4,used:2,reserved:1,available:1,spacingIssues:1});
 assert.deepEqual(rackUSummary({u:4,devices:[]}),{total:4,used:0,reserved:0,available:4,spacingIssues:0});
});
test('overview estimates missing device power and cooling without changing project data',()=>{
 const room={racks:[{u:42,devices:[{start:1,height:1,type:'server',power:null},{start:4,height:1,type:'switch',power:null},{start:7,height:1,type:'server',power:1000}]}],facilities:[]};
 const before=JSON.stringify(room),s=roomOverview(room);
 assert.equal(s.deviceCount,3);assert.equal(s.power.known,1000);assert.equal(s.power.assumed,750);assert.equal(s.power.used,1750);assert.equal(s.power.estimatedDevices,2);
 assert.equal(s.cooling.used,1925);assert.equal(s.cooling.capacity,5280);assert.equal(s.cooling.capacitySource,'fallback');assert.equal(JSON.stringify(room),before);
});
test('cooling totals preserve recorded units and clearly identify estimates and assumed operating status',()=>{
 const room={racks:[],facilities:[{id:'a',kind:'ac'},{id:'b',kind:'ac'},{id:'c',kind:'ac'}],coolingUnits:[{facilityId:'a',status:'运行',capacity:12000},{facilityId:'b',status:'备用',capacity:30000}]};
 let s=roomOverview(room);assert.equal(s.cooling.capacity,32000);assert.equal(s.cooling.estimatedUnits,1);assert.equal(s.cooling.assumedRunning,1);
 room.coolingUnits.push({facilityId:'c',status:'运行',capacity:8000});s=roomOverview(room);assert.equal(s.cooling.capacity,20000);assert.equal(s.cooling.estimatedCapacity,false);
 room.coolingCapacity=15000;s=roomOverview(room);assert.equal(s.cooling.capacity,15000);assert.equal(s.cooling.capacitySource,'room');
 room.coolingUnits=[];room.facilities=[];room.coolingCapacity=15000;s=roomOverview(room);assert.equal(s.cooling.capacity,15000);assert.equal(s.cooling.capacitySource,'room');
});
test('PDU connections may omit sockets without claiming a complete assessment',()=>{
 const r=rack(),d=r.devices[0];d.powerConnections=[{pduId:'L',socket:1,label:'feed A'},{pduId:'R',socket:2}];
 d.powerConnections=prepareConnections(r.pdus,r.devices,d,d.powerConnections,[{pduId:'L',socket:null},{pduId:'R',socket:2}]);
 assert.deepEqual(d.powerConnections,[{pduId:'L',socket:null,label:'feed A'},{pduId:'R',socket:2}]);
 assert.equal(assessRackPdu(r).decision,'未校核');
 d.powerConnections=prepareConnections(r.pdus,r.devices,d,d.powerConnections,[{pduId:'L',socket:3},{pduId:'R',socket:2}]);
 assert.equal(d.powerConnections[0].label,'feed A');assert.equal(assessRackPdu(r).decision,'未超出单路折算容量');
});
test('blank sockets do not conflict; specified sockets retain validation',()=>{
 const r=rack(),d=r.devices[0],other={powerConnections:[{pduId:'L',socket:null},{pduId:'R',socket:7}]};r.devices.push(other);
 assert.deepEqual(prepareConnections(r.pdus,r.devices,d,[],[{pduId:'L',socket:null}]),[{pduId:'L',socket:null}]);
 assert.throws(()=>prepareConnections(r.pdus,r.devices,d,[],[{pduId:'L',socket:null},{pduId:'L',socket:null}]),/同一个 PDU/);
 assert.throws(()=>prepareConnections(r.pdus,r.devices,d,[],[{pduId:'R',socket:7}]),/占用/);
 assert.throws(()=>prepareConnections(r.pdus,r.devices,d,[],[{pduId:'L',socket:0}]),/编号无效/);
 assert.throws(()=>prepareConnections(r.pdus,r.devices,d,[],[{pduId:null,socket:1}]),/选择 PDU/);
});
