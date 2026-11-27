const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const metrics=require('../static/power-metrics.js'),source=fs.readFileSync(path.join(__dirname,'../static/app.js'),'utf8');
function section(start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a,'renderer source is available');return source.slice(a,b)}
function context(){
 const device={id:'device',name:'Server A',type:'server',start:2,height:2,power:null,powerConnections:[{pduId:'PDU-L',socket:null}]};
 const rack={id:'rack',name:'Rack A',u:42,devices:[device],pdus:[{id:'PDU-L',side:'L',phase:'single',voltage:220,current:20,socketCount:24}]};
 const room={racks:[rack],facilities:[],powerCapacity:6000,coolingCapacity:18000,otherHeat:0};
 const ctx=vm.createContext({DCIMMetrics:metrics,room,roomMetrics:{},role:'editor',editIcon:'<svg class="edit-icon" aria-hidden="true"></svg>',uFieldDefinitions:[['power','规划功率'],['connections','PDU 接线']],
  uVisibleFields:new Set(['power']),selectedUs:[],selectedDevices:new Set(),focusedDeviceId:null,deviceSelectionMode:false,uOperationMessage:'',
  esc:value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  canEdit:()=>false,deviceColor:()=>'#2466ad',deviceTypeName:type=>type==='server'?'服务器':type,deviceFieldValue:()=>''});
 vm.runInContext(section('function devicePower(d)','function powerRatio(plan)')+
  section('function powerRatio(plan)','const deviceTypes=')+
  section('function rackDetails(r)','function nextDeviceRange(r)')+
  section('function breakerTargetRack(b)','function facilityDetails(f)')+
  section('function pduDetails(r,powerPlan)','function connectionDetails(r,d)'),ctx);
 return {ctx,rack};
}
test('room overview renders units on both values and uses only custom tooltips',()=>{
 const {ctx}=context();vm.runInContext('renderRoomOverview()',ctx);const html=ctx.roomMetrics.innerHTML;
 assert.match(html,/38 U \/ 42 U/);assert.match(html,/0\.5 kW \/ 6 kW/);assert.doesNotMatch(html,/≈/);
 for(const id of ['uCapacityInfo','powerCapacityInfo','coolingCapacityInfo']){
  const button=html.match(new RegExp('<button[^>]*aria-describedby="'+id+'"[^>]*>'))?.[0];
  assert.ok(button);assert.doesNotMatch(button,/\btitle=/);assert.match(html,new RegExp('id="'+id+'" class="metric-tooltip"'));
 }
 assert.match(html,/含 1 台暂估功率/);
});
test('rack details render one tooltip, direct editing, formulas and an unspecified socket',()=>{
 const {ctx,rack}=context(),html=ctx.rackDetails(rack);
 assert.match(html,/2 U \/ 42 U/);assert.match(html,/<div class="rack-name"><h2[^>]*>Rack A<\/h2><button id="detailRenameRack"[^>]*><svg class="edit-icon"[^>]*><\/svg><span>编辑机柜<\/span><\/button><\/div>/);assert.doesNotMatch(html,/id="editRack"/);
 assert.match(html,/<nav class="rack-section-nav"[^>]*>.*id="rackUSlotShortcut">机柜 U 位图<\/button>.*id="rackPowerShortcut">供电 \/ PDU ↓<\/button><\/nav>/);
 assert.match(html,/id="rackBackToU"[^>]*>↑ 回到机柜 U 位图/);
 assert.doesNotMatch(html,/查看 A \/ B 供电链路|机柜信息、供电与管理|≈/);
 const card=html.match(/<div class="u-device [^>]*data-device-card="device"[^>]*>/)?.[0];assert.ok(card);assert.doesNotMatch(card,/\btitle=/);
 assert.match(html,/最高功率 = min\(L 路视在容量, R 路视在容量\) × 等效功率因数 = 4\.4 kW/);
 assert.match(html,/220 V × 20 A = 4,400 VA/);assert.match(html,/有功功率 = 视在功率 × 功率因数/);
 assert.match(html,/已登记插孔 0 孔 \/ 24 孔/);assert.match(html,/插孔未指定 Server A/);
 ctx.role='viewer';const viewer=ctx.rackDetails(rack);assert.doesNotMatch(viewer,/id="detailRenameRack"/);assert.match(viewer,/id="rackUSlotShortcut"/);assert.match(viewer,/id="rackPowerShortcut"/);
});
test('device editor marks required fields and reopens a PDU connection with no socket',()=>{
 const device={id:'device',name:'Server A',type:'server',start:2,height:2,power:null,powerConnections:[{pduId:'PDU-L',socket:null}]};
 const rack={id:'rack',name:'Rack A',u:42,devices:[device],pdus:[{id:'PDU-L',side:'L',phase:'single',voltage:220,current:20,socketCount:24}]};
 const elements={},ui={'#editorForm':{elements},'#editorHint':{textContent:''},'#clearInvalid':{hidden:true},'#deleteDeviceModal':{hidden:true}};let submit;
 const ctx=vm.createContext({room:{racks:[rack]},rack,DCIMMetrics:metrics,selectedUs:[],lastSelectedU:null,focusedDeviceId:null,
  allDeviceTypes:()=>[{id:'server',name:'服务器'}],arrangeDeviceFields:()=>{},$:selector=>ui[selector],
  document:{createElement:()=>({setAttribute(){}})},showEditorDelete:()=>{},
  str:(key,label,value)=>({key,label,value}),num:(key,label,value)=>({key,label,value,type:'number'}),
  optionalNum:(key,label,value)=>({key,label,value:value??'',type:'number',optional:true}),optstr:(key,label,value)=>({key,label,value:value??'',optional:true}),
  form:(title,fields,done)=>{for(const f of fields)elements[f.key]={required:!f.optional&&!f.options,before(mark){this.mark=mark}};submit=done}});
 vm.runInContext(section('function deviceEditor(d,preferredStart=1,preferredHeight=2)','async function releaseCloudLock'),ctx);
 ctx.deviceEditor(device);
 for(const key of ['name','target','start','height']){assert.equal(elements[key].required,true);assert.equal(elements[key].mark.className,'required-mark')}
 assert.equal(elements.socket1.required,false);assert.equal(ui['#clearInvalid'].hidden,true);
 assert.match(ui['#editorHint'].textContent,/插孔可留空/);
 submit({name:'Server A',typeChoice:2,target:1,start:2,height:2,power:null,powerFactor:null,weight:null,color:'',ipText:'',pdu1:2,socket1:null,pdu2:1,socket2:null});
 assert.deepEqual(device.powerConnections,[{pduId:'PDU-L',socket:null}]);
});

test('breaker targets resolve both native rack IDs and migrated source IDs without inventing links',()=>{
 const {ctx,rack}=context();rack.sourceId='legacy-A';
 const native={targetRackId:rack.id,targetPduSide:'L'},legacy={targetCabinetId:'legacy-A',targetPduSide:'L'},missing={targetCabinetId:'missing',targetPduSide:'L'};
 assert.equal(ctx.breakerTargetRack(native),rack);assert.equal(ctx.breakerTargetRack(legacy),rack);assert.equal(ctx.breakerTargetRack(missing),null);
 assert.equal(ctx.breakerTargetsRack(native,rack),true);assert.equal(ctx.breakerTargetsRack(legacy,rack),true);assert.equal(ctx.breakerTargetsRack({},rack),false);
 assert.match(ctx.breakerTargetLabel(missing),/未匹配.*missing/);rack.name='Rack renamed';assert.equal(ctx.breakerTargetLabel(native),'Rack renamed');
 ctx.room.facilities=[{name:'Power',reference:{breakers:[{...native,label:'native'},{...legacy,label:'legacy'},{label:'unassigned'}]}}];
 const html=ctx.pduDetails(rack,metrics.planningRackPower(rack));assert.match(html,/Power \/ native/);assert.match(html,/Power \/ legacy/);assert.doesNotMatch(html,/Power \/ unassigned/);
});

test('facility details show cooling quantities and preserve unfamiliar imported values',()=>{
 const {ctx}=context(),facility={id:'ac',name:'AC A',kind:'ac',x:0,y:0,width:600,depth:1000,physicalHeight:2000};
 ctx.room.coolingUnits=[{facilityId:'ac',status:'运行',capacity:18000,acSpec:{coolingType:'water',redundancyRole:'custom-role',shr:.9}}];
 vm.runInContext(section('function facilityDetails(f)','function syncBreakers()'),ctx);
 const html=ctx.facilityDetails(facility);assert.match(html,/18 kW/);assert.match(html,/水冷/);assert.match(html,/custom-role/);assert.match(html,/显热制冷量/);
});
