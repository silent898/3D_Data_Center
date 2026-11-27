// PDU-level planning comparison only; does not establish upstream independence.
(function(root){
 // Placeholder figures are for planning only; the original records are never changed.
 const DEFAULT_DEVICE_W={server:500,switch:250,router:250,firewall:250,storage:500,ups:200,pdu:10,kvm:20,patchPanel:0,blank:0,other:200};
 const DEFAULT_COOLING_W=20000,DEFAULT_PATH_VA=220*20;
 function prepareConnections(pdus,devices,device,existing,requested){
  const connections=[];
  for(const {pduId,socket} of requested){
   if(!pduId){if(socket!=null)throw Error('请为填写的插孔选择 PDU');continue}
   const p=pdus.find(item=>item.id===pduId);
   if(!p)throw Error('所选 PDU 不存在');
   if(socket!=null&&(!Number.isInteger(socket)||socket<1||socket>p.socketCount))throw Error('PDU 插孔编号无效');
   if(connections.some(c=>c.pduId===p.id))throw Error('两路电源不能连接同一个 PDU');
   if(socket!=null&&devices.some(d=>d!==device&&(d.powerConnections||[]).some(c=>c.pduId===p.id&&c.socket===socket)))throw Error('PDU 插孔已被其他设备占用');
   const old=existing.find(c=>c.pduId===p.id);
   connections.push({...old,pduId:p.id,socket:socket??null});
  }
  return connections;
 }
 function rackUSummary(rack){
  const total=Math.max(0,Number.isInteger(rack.u)?rack.u:0),devices=Array.isArray(rack.devices)?rack.devices:[],occupied=new Set(),reserved=new Set();
  for(const d of devices)for(let u=Math.max(1,d.start);u<=Math.min(total,d.start+d.height-1);u++)occupied.add(u);
  for(const d of devices)for(const u of [d.start-1,d.start+d.height])if(u>=1&&u<=total&&!occupied.has(u))reserved.add(u);
  const sorted=devices.slice().sort((a,b)=>a.start-b.start);let spacingIssues=0;
  for(let i=1;i<sorted.length;i++)if(sorted[i].start<=sorted[i-1].start+sorted[i-1].height)spacingIssues++;
  return {total,used:occupied.size,reserved:reserved.size,available:Math.max(0,total-occupied.size-reserved.size),spacingIssues};
 }
 function roomOverview(room){
  const racks=Array.isArray(room.racks)?room.racks:[],devices=racks.flatMap(r=>r.devices||[]),u=racks.map(rackUSummary).reduce((a,b)=>({total:a.total+b.total,used:a.used+b.used,reserved:a.reserved+b.reserved,available:a.available+b.available,spacingIssues:a.spacingIssues+b.spacingIssues}),{total:0,used:0,reserved:0,available:0,spacingIssues:0});
  let knownPower=0,assumedPower=0,estimatedDevices=0;const estimatesByType={};
  for(const d of devices){
   if(typeof d.power==='number'&&Number.isFinite(d.power)&&d.power>=0)knownPower+=d.power;
   else{const type=Object.hasOwn(DEFAULT_DEVICE_W,d.type)?d.type:'other',amount=DEFAULT_DEVICE_W[type];assumedPower+=amount;estimatedDevices++;estimatesByType[type]=(estimatesByType[type]||0)+1}
  }
  const raw=planningRoomPower(room),fallbackRacks=raw.racks.filter(r=>r.capacity==null).length;
  const powerCapacity=raw.capacity!=null?raw.capacity:(racks.length?raw.racks.reduce((sum,r)=>sum+(r.capacity??DEFAULT_PATH_VA),0):DEFAULT_PATH_VA);
  const power={used:knownPower+assumedPower,known:knownPower,assumed:assumedPower,estimatedDevices,estimatesByType,capacity:powerCapacity,
   estimatedCapacity:raw.approximateCapacity||raw.capacity==null,fallbackRacks,emptyRoomFallback:!racks.length&&raw.capacity==null,
   status:powerStatus(knownPower+assumedPower,powerCapacity,estimatedDevices+raw.missingFactor),source:raw.source};
  const units=Array.isArray(room.coolingUnits)?room.coolingUnits:[],facilities=(room.facilities||[]).filter(f=>f.kind==='ac');
  const missingUnits=facilities.filter(f=>!units.some(u=>u.facilityId===f.id)).length;
  let coolingCapacity=0,estimatedUnits=0,assumedRunning=0,capacitySource='units';
  if(typeof room.coolingCapacity==='number'&&Number.isFinite(room.coolingCapacity)&&room.coolingCapacity>=0){coolingCapacity=room.coolingCapacity;capacitySource='room'}
  else if(units.length||facilities.length){
   for(const unit of units){
    if(unit.status==='备用'||unit.status==='停用'||unit.status==='故障')continue;
    if(unit.status!=='运行')assumedRunning++;
    if(typeof unit.capacity==='number'&&Number.isFinite(unit.capacity)&&unit.capacity>=0)coolingCapacity+=unit.capacity;
    else{coolingCapacity+=DEFAULT_COOLING_W;estimatedUnits++}
   }
   coolingCapacity+=missingUnits*DEFAULT_COOLING_W;estimatedUnits+=missingUnits;assumedRunning+=missingUnits;
  }else{coolingCapacity=Math.max(5280,powerCapacity*1.2);capacitySource='fallback'}
  const assumedOtherHeat=room.otherHeat==null,otherHeat=assumedOtherHeat?power.used*.1:room.otherHeat,usedCooling=power.used+otherHeat;
  const cooling={used:usedCooling,capacity:coolingCapacity,otherHeat,assumedOtherHeat,estimatedUnits,assumedRunning,capacitySource,
   estimatedCapacity:capacitySource==='fallback'||estimatedUnits>0||assumedRunning>0,status:powerStatus(usedCooling,coolingCapacity,estimatedDevices+(assumedOtherHeat?1:0))};
  return {deviceCount:devices.length,u,power,cooling};
 }
 // A/B paths are redundant: one path must carry the load if the other fails.
 // V*A is VA; watts need a power factor, which is explicitly marked when assumed.
 function planningRackPower(rack){
  const pdus=Array.isArray(rack.pdus)?rack.pdus:[],devices=Array.isArray(rack.devices)?rack.devices:[];
  let assumedPaths=0,ambiguousPaths=0;
  const ratings=['L','R'].map(side=>{
   const group=pdus.filter(p=>p.side===side);
   if(!group.length){assumedPaths++;return DEFAULT_PATH_VA}
   if(group.length!==1){ambiguousPaths++;return null}
   const p=group[0];if(!['single','three'].includes(p.phase)||!(p.voltage>0)||!(p.current>0))return null;
   return p.voltage*p.current*(p.phase==='three'?Math.sqrt(3):1);
  });
  let known=0,knownVA=0,missingPower=0,missingFactor=0;
  for(const d of devices){
   if(d.power==null||!Number.isFinite(d.power)||d.power<0){missingPower++;continue}
   known+=d.power;
   const factor=d.powerFactor>0&&d.powerFactor<=1?d.powerFactor:1;
   if(d.power>0&&factor===1&&d.powerFactor!==1)missingFactor++;
   knownVA+=d.power/factor;
  }
  const limitVA=ratings.every(n=>n!=null)?Math.min(...ratings):null;
  const equivalentFactor=knownVA>0?known/knownVA:1;
  const capacity=limitVA==null?null:limitVA*equivalentFactor;
  return {known,missingPower,missingFactor,knownVA,ratings,limitVA,capacity,assumedPaths,ambiguousPaths,approximateCapacity:true,
   status:powerStatus(known,capacity,missingPower+missingFactor),assumedFactor:missingFactor>0||knownVA===0};
 }
 function powerStatus(known,capacity,missingPower=0){
  if(capacity==null||!Number.isFinite(capacity)||capacity<0)return 'unknown';
  if(known>capacity)return 'danger';
  if(known>capacity*.8)return 'warning';
  return missingPower?'unknown':'normal';
 }
 function planningRoomPower(room){
  const racks=(room.racks||[]).map(planningRackPower),known=racks.reduce((sum,r)=>sum+r.known,0),missingPower=racks.reduce((sum,r)=>sum+r.missingPower,0);
  const explicit=room.powerCapacity!=null&&Number.isFinite(room.powerCapacity)&&room.powerCapacity>=0;
  const capacity=explicit?room.powerCapacity:(racks.length&&racks.every(r=>r.capacity!=null)?racks.reduce((sum,r)=>sum+r.capacity,0):null);
  const missingFactor=racks.reduce((sum,r)=>sum+r.missingFactor,0);
  return {known,missingPower,missingFactor,capacity,status:powerStatus(known,capacity,missingPower+(explicit?0:missingFactor)),source:explicit?'room':'racks',racks,approximateCapacity:!explicit,
   assumedFactor:!explicit&&racks.some(r=>r.assumedFactor),assumedPaths:explicit?0:racks.reduce((sum,r)=>sum+r.assumedPaths,0)};
 }
 function assessRackPdu(rack){
  const pdus=Array.isArray(rack.pdus)?rack.pdus:[],devices=Array.isArray(rack.devices)?rack.devices:[],reasons=[];
  const groups=['L','R'].map(side=>pdus.filter(p=>p.side===side));
  if(groups.some(g=>g.length!==1))reasons.push('每侧需要且仅能有一个 PDU');
  const limits=groups.map(g=>{const p=g[0];if(g.length!==1||!p||!['single','three'].includes(p.phase)||!(p.voltage>0)||!(p.current>0))return null;return Math.round(p.voltage*p.current*(p.phase==='three'?Math.sqrt(3):1)*0.8)});
  if(limits.some((v,i)=>v==null&&groups[i].length===1))reasons.push('PDU 额定参数不完整');
  const slots=new Map();
  for(const d of devices)for(const c of d.powerConnections||[]){const key=c.pduId+'|'+c.socket;slots.set(key,(slots.get(key)||0)+1)}
  let incomplete=0,missingPower=0,missingFactor=0,load=0;
  for(const d of devices){
   const sides=new Set();
   for(const c of d.powerConnections||[]){const p=pdus.find(p=>p.id===c.pduId);if(p&&Number.isInteger(c.socket)&&c.socket>=1&&c.socket<=p.socketCount&&slots.get(c.pduId+'|'+c.socket)===1)sides.add(p.side)}
   if(!sides.has('L')||!sides.has('R'))incomplete++;
   if(d.power==null||!Number.isFinite(d.power)||d.power<0)missingPower++;
   else if(d.power>0&&(!(d.powerFactor>0)||d.powerFactor>1))missingFactor++;
   else load+=d.power===0?0:d.power/d.powerFactor;
  }
  if(!devices.length)reasons.push('没有上架设备');
  if(incomplete)reasons.push(incomplete+' 台设备缺少有效 L/R 接线');
  if(missingPower)reasons.push(missingPower+' 台设备功率未知');
  if(missingFactor)reasons.push(missingFactor+' 台设备功率因数未知');
  const complete=limits.every(x=>x!=null)&&reasons.length===0;
  return {limits,load:missingPower||missingFactor?null:load,
   decision:complete?(load>Math.min(...limits)?'超出单路折算容量':'未超出单路折算容量'):'未校核',reasons};
 }
 root.DCIMMetrics={assessRackPdu,planningRackPower,planningRoomPower,powerStatus,rackUSummary,roomOverview,prepareConnections,DEFAULT_DEVICE_W,DEFAULT_COOLING_W};
 if(typeof module!=='undefined'&&module.exports)module.exports=root.DCIMMetrics;
})(globalThis);
