// Selection and transactional layout operations use existing room coordinates in millimetres.
const layoutBar=document.createElement('div');layoutBar.id='layoutBatchBar';layoutBar.className='layout-batch-bar';layoutBar.hidden=true;$('.scene-tools').after(layoutBar);
const modulePicker=document.createElement('select');modulePicker.id='modulePicker';modulePicker.setAttribute('aria-label','选择微模块');modulePicker.hidden=true;$('#sceneFeedback').before(modulePicker);
const alignmentDialog=document.createElement('dialog');alignmentDialog.id='alignmentDialog';alignmentDialog.className='alignment-dialog';document.body.appendChild(alignmentDialog);

function spatialObjects(){return room?[...room.racks,...(room.facilities||[])]:[]}
function selectedSpatialObjects(){return spatialObjects().filter(o=>sceneSelection.has(o.id))}
function moduleFor(id){return (room?.microModules||[]).find(m=>m.memberIds.includes(id))||null}
function spatialUnit(object){const module=moduleFor(object.id);return module?module.memberIds:[object.id]}
function setSpatialFocus(item){rack=item&&!item.kind?item:null;facility=item?.kind?item:null}
function matchingSelectedModule(){return (room?.microModules||[]).find(m=>m.memberIds.length===sceneSelection.size&&m.memberIds.every(id=>sceneSelection.has(id)))||null}
function pruneModules(){if(!room)return;const valid=new Set(spatialObjects().map(o=>o.id));room.microModules=(room.microModules||[]).map(m=>({...m,memberIds:m.memberIds.filter(id=>valid.has(id))})).filter(m=>m.memberIds.length>=2);if(selectedModuleId&&!room.microModules.some(m=>m.id===selectedModuleId))selectedModuleId=null}
function selectSpatial(object,{toggle=false,device=null,focus=true}={}){
 if(!object){sceneSelection.clear();selectedModuleId=null;rack=facility=null;focusedDeviceId=null}
 else{
  const ids=spatialUnit(object),remove=toggle&&ids.every(id=>sceneSelection.has(id));
  if(!toggle)sceneSelection.clear();for(const id of ids)remove?sceneSelection.delete(id):sceneSelection.add(id);
  const selected=selectedSpatialObjects(),focused=remove?(selected.length===1?selected[0]:null):object;
  setSpatialFocus(focused);selectedModuleId=matchingSelectedModule()?.id||null;
  focusedDeviceId=focused===object?device?.id||null:null;
 }
 render();if(device&&focusedDeviceId)requestAnimationFrame(()=>scrollDeviceIntoView(device.id));if(focus&&sceneSelection.size)focusDetailsIfNarrow();
}
function selectSpatialMany(ids,{add=false}={}){
 const valid=new Set(spatialObjects().map(o=>o.id));if(!add)sceneSelection.clear();for(const id of ids)if(valid.has(id)){const item=spatialObjects().find(o=>o.id===id);for(const member of spatialUnit(item))sceneSelection.add(member)}
 selectedModuleId=matchingSelectedModule()?.id||null;const selected=selectedSpatialObjects();setSpatialFocus(selected.length===1?selected[0]:null);focusedDeviceId=null;render();
}
function selectModule(id){
 const module=(room?.microModules||[]).find(m=>m.id===id);if(!module)return;
 sceneSelection=new Set(module.memberIds);selectedModuleId=module.id;rack=facility=null;focusedDeviceId=null;render();
}
function createModule(){
 const selected=selectedSpatialObjects();if(selected.length<2)return notifyUser('请选择至少两个机柜或设施');
 const grouped=selected.find(o=>moduleFor(o.id));if(grouped)return notifyUser(grouped.name+' 已属于微模块，请先移出原微模块');
 form('创建微模块',[str('name','微模块名称','微模块 '+((room.microModules||[]).length+1))],v=>{room.microModules??=[];if(room.microModules.some(m=>m.name.trim().toLocaleLowerCase()===v.name.trim().toLocaleLowerCase()))throw Error('微模块名称已存在');const module={id:uid(),name:v.name,memberIds:selected.map(o=>o.id)};room.microModules.push(module);selectedModuleId=module.id;rack=facility=null});
}
function addSelectionToModule(){
 const selected=selectedSpatialObjects(),modules=room?.microModules||[];if(!selected.length||!modules.length)return;
 form('加入微模块',[{key:'target',label:'目标微模块',value:1,type:'number',options:modules.map(m=>m.name)}],v=>{
  const target=modules[v.target-1];if(!target)throw Error('请选择微模块');
  const conflict=selected.find(o=>moduleFor(o.id)&&moduleFor(o.id)!==target);if(conflict)throw Error(conflict.name+' 已属于其他微模块');
  target.memberIds=[...new Set([...target.memberIds,...selected.map(o=>o.id)])];sceneSelection=new Set(target.memberIds);selectedModuleId=target.id;rack=facility=null;
 });
}
function removeSelectionFromModules(){
 const focused=rack||facility,module=focused&&moduleFor(focused.id);if(!module)return;
 module.memberIds=module.memberIds.filter(id=>id!==focused.id);pruneModules();sceneSelection=new Set([focused.id]);selectedModuleId=null;changed();render();
}
function dissolveModule(){const module=(room?.microModules||[]).find(m=>m.id===selectedModuleId);if(!module)return;room.microModules=room.microModules.filter(m=>m!==module);selectedModuleId=null;changed();render()}
function renameModule(){const module=(room?.microModules||[]).find(m=>m.id===selectedModuleId);if(module)form('重命名微模块',[str('name','名称',module.name)],v=>{if((room.microModules||[]).some(m=>m!==module&&m.name.trim().toLocaleLowerCase()===v.name.trim().toLocaleLowerCase()))throw Error('微模块名称已存在');module.name=v.name})}

function spatialBounds(objects,positions=null){
 if(!objects.length)return null;const xy=o=>positions?.get(o.id)||o;
 return {minX:Math.min(...objects.map(o=>xy(o).x)),minY:Math.min(...objects.map(o=>xy(o).y)),maxX:Math.max(...objects.map(o=>xy(o).x+o.width)),maxY:Math.max(...objects.map(o=>xy(o).y+o.depth))};
}
function validateSpatialPositions(positions){
 const all=spatialObjects(),get=o=>positions.get(o.id)||o;
 for(const item of all){const p=get(item);if(p.x<0||p.y<0||p.x+item.width>room.width||p.y+item.depth>room.depth)return item.name+' 超出机房边界'}
 for(let i=0;i<all.length;i++)for(let j=0;j<i;j++){
  const a=all[i],b=all[j];if(!positions.has(a.id)&&!positions.has(b.id))continue;const x=get(a),y=get(b);
  if(x.x<y.x+b.width&&y.x<x.x+a.width&&x.y<y.y+b.depth&&y.y<x.y+a.depth)return a.name+' 与 '+b.name+' 重叠';
 }
 return '';
}
function selectionUnits(preserveModules){
 const selected=selectedSpatialObjects(),map=new Map(selected.map(o=>[o.id,o])),used=new Set(),units=[];
 if(preserveModules)for(const module of room?.microModules||[]){if(module.memberIds.every(id=>map.has(id))){const members=module.memberIds.map(id=>map.get(id));members.forEach(o=>used.add(o.id));units.push({name:module.name,members,bounds:spatialBounds(members)})}}
 for(const item of selected)if(!used.has(item.id))units.push({name:item.name,members:[item],bounds:spatialBounds([item])});
 return units;
}
function alignmentPositions(mode,preserveModules){
 const units=selectionUnits(preserveModules),objects=selectedSpatialObjects();if(units.length<2)throw Error('至少选择两个可独立对齐的对象；可改为按成员对齐');
 const bounds=spatialBounds(objects),moves=new Map();
 if(mode.startsWith('distribute')){
  if(units.length<3)throw Error('等间距排列需要至少三个对象');
  const isX=mode==='distributeX',low=isX?'minX':'minY',high=isX?'maxX':'maxY';units.sort((a,b)=>a.bounds[low]-b.bounds[low]);
  const total=units.reduce((n,u)=>n+u.bounds[high]-u.bounds[low],0),gap=(Math.max(...units.map(u=>u.bounds[high]))-Math.min(...units.map(u=>u.bounds[low]))-total)/(units.length-1);
  if(gap<0)throw Error('当前对象跨度不足，无法等间距排列');let cursor=units[0].bounds[low];
  for(const unit of units){const delta=Math.round((cursor-unit.bounds[low])/10)*10;for(const o of unit.members)moves.set(o.id,{x:o.x+(isX?delta:0),y:o.y+(isX?0:delta)});cursor+=unit.bounds[high]-unit.bounds[low]+gap}
 }else for(const unit of units){
  const b=unit.bounds;let dx=0,dy=0;
  if(mode==='left')dx=bounds.minX-b.minX;else if(mode==='right')dx=bounds.maxX-b.maxX;else if(mode==='top')dy=bounds.minY-b.minY;else if(mode==='bottom')dy=bounds.maxY-b.maxY;
  else if(mode==='centerX')dx=(bounds.minX+bounds.maxX-b.minX-b.maxX)/2;else if(mode==='centerY')dy=(bounds.minY+bounds.maxY-b.minY-b.maxY)/2;
  dx=Math.round(dx/10)*10;dy=Math.round(dy/10)*10;for(const o of unit.members)moves.set(o.id,{x:o.x+dx,y:o.y+dy});
 }
 const error=validateSpatialPositions(moves);return {moves,error};
}
function openAlignment(){
 if(!window.isLayoutEditing?.()||selectedSpatialObjects().length<2)return;
 alignmentDialog.innerHTML='<h2>对齐与排列</h2><p class="muted">预览所有对象的新位置；发生重叠或越界时无法应用。</p><div class="alignment-fields"><label>操作<select id="alignMode"><option value="top">Y 起始边对齐</option><option value="bottom">Y 末端边对齐</option><option value="left">X 起始边对齐</option><option value="right">X 末端边对齐</option><option value="centerX">X 中心对齐</option><option value="centerY">Y 中心对齐</option><option value="distributeX">X 方向等间距</option><option value="distributeY">Y 方向等间距</option></select></label><label>对象处理<select id="alignScope"><option value="groups">微模块保持整体</option><option value="members">按各个成员对齐</option></select></label></div><div id="alignPreview" class="alignment-preview"></div><div class="dialog-actions"><button id="alignCancel" type="button">取消</button><button id="alignApply" type="button" class="primary">应用位置</button></div>';
 let candidate=null;
 function preview(){
  try{candidate=alignmentPositions($('#alignMode').value,$('#alignScope').value==='groups');const changes=selectedSpatialObjects().map(o=>{const p=candidate.moves.get(o.id)||o;return o.name+'：'+p.x+', '+p.y+' mm'});$('#alignPreview').textContent=(candidate.error?'无法应用：'+candidate.error+'\n':'位置预览\n')+changes.join('\n');$('#alignApply').disabled=!!candidate.error;window.previewSpatialPositions?.(candidate.moves,!!candidate.error)}
  catch(error){candidate=null;$('#alignPreview').textContent=error.message;$('#alignApply').disabled=true;window.clearSpatialPreview?.()}
 }
 $('#alignMode').onchange=preview;$('#alignScope').onchange=preview;$('#alignCancel').onclick=()=>alignmentDialog.close();
 $('#alignApply').onclick=()=>{if(!candidate||candidate.error)return;for(const o of selectedSpatialObjects()){const p=candidate.moves.get(o.id);if(p){o.x=p.x;o.y=p.y}}alignmentDialog.close();changed();render()};
 alignmentDialog.addEventListener('close',()=>window.clearSpatialPreview?.(),{once:true});alignmentDialog.showModal();preview();
}
async function removeSpatialObjects(selected){
 if(effectiveRole()!=='editor'||!room||!selected.length)return;
 const targetProject=project,targetRoom=room,revision=changeRevision;
 const ids=new Set(selected.map(o=>o.id)),nodes=room.powerNodes||[],nodeIds=new Set(nodes.filter(n=>ids.has(n.facilityId)).map(n=>n.id));
 const count=selected.filter(o=>Array.isArray(o.devices)).reduce((n,o)=>n+o.devices.length,0);
 const selectedRacks=selected.filter(o=>Array.isArray(o.devices)),linked=(room.facilities||[]).filter(f=>!ids.has(f.id)).flatMap(f=>(f.reference?.breakers||[]).filter(b=>selectedRacks.some(r=>breakerTargetsRack(b,r))).map(b=>({f,b})));
 const affectedNodes=nodes.filter(n=>!nodeIds.has(n.id)&&nodeIds.has(n.parent)),affectedRacks=room.racks.filter(r=>!ids.has(r.id)&&nodeIds.has(r.powerNode));
 const impact=(linked.length?'将解除 '+linked.length+' 条断路器目标关联。':'')+(affectedNodes.length||affectedRacks.length?'将解除 '+affectedNodes.length+' 个下级供电节点及 '+affectedRacks.length+' 个机柜的供电关联。':'');
 if(!await confirmAction('删除选中的 '+selected.length+' 个对象及其 '+count+' 台上架设备？相关设施的制冷或供电记录也会删除。'+impact,{title:'删除机柜或设施',action:'确认删除',danger:true}))return;
 if(project!==targetProject||room!==targetRoom||effectiveRole()!=='editor'||revision!==changeRevision){notifyUser('项目状态已变化，请重新检查后操作');return}
 for(const {b} of linked){delete b.targetRackId;delete b.targetCabinetId;delete b.targetPduSide}for(const f of new Set(linked.map(x=>x.f))){const node=nodes.find(n=>n.facilityId===f.id);if(node)node.breakers=structuredClone(f.reference.breakers)}
 for(const node of affectedNodes)node.parent=null;for(const item of affectedRacks)item.powerNode=null;
 room.racks=room.racks.filter(r=>!ids.has(r.id));room.facilities=(room.facilities||[]).filter(f=>!ids.has(f.id));room.powerNodes=nodes.filter(n=>!ids.has(n.facilityId));room.coolingUnits=(room.coolingUnits||[]).filter(u=>!ids.has(u.facilityId));
 sceneSelection.clear();selectedModuleId=null;rack=facility=null;pruneModules();changed();render();return true;
}
function deleteSelectedSpatial(){removeSpatialObjects(selectedSpatialObjects())}
function spatialSelectionDetails(){
 const selected=selectedSpatialObjects(),bounds=spatialBounds(selected),racks=selected.filter(o=>Array.isArray(o.devices)),facilities=selected.filter(o=>o.kind),devices=racks.flatMap(r=>r.devices),known=devices.reduce((n,d)=>n+(d.power??0),0),missing=devices.filter(d=>d.power==null).length,module=(room.microModules||[]).find(m=>m.id===selectedModuleId);
 const ac=facilities.filter(f=>f.kind==='ac'),units=ac.map(f=>(room.coolingUnits||[]).find(u=>u.facilityId===f.id)),unknown=units.some(u=>!u||u.status==='未知'||(u.status==='运行'&&u.capacity==null)),cooling=!ac.length?'未选择空调':unknown?'未知':units.filter(u=>u.status==='运行').reduce((n,u)=>n+u.capacity,0).toLocaleString('zh-CN')+' W';
 return '<div class="detail-header"><span class="eyebrow">LAYOUT SELECTION</span><h2>'+esc(module?.name||'已选对象')+'</h2><p class="muted">'+racks.length+' 个机柜 · '+facilities.length+' 个设施</p></div><div class="stats"><div class="stat"><strong>'+known.toLocaleString('zh-CN')+' W</strong>已知设备功率'+(missing?' · '+missing+' 台未知':'')+'</div><div class="stat"><strong>'+esc(cooling)+'</strong>运行空调制冷量</div></div><div class="selection-coordinates"><strong>选择范围</strong><span>X '+bounds.minX+'–'+bounds.maxX+' mm</span><span>Y '+bounds.minY+'–'+bounds.maxY+' mm</span></div><details class="detail-disclosure"><summary>查看所选对象与坐标 · '+selected.length+' 项</summary><div class="selected-spatial-list">'+selected.map(o=>'<div><span>'+esc(o.name)+'</span><small>X '+o.x+' · Y '+o.y+' mm</small></div>').join('')+'</div></details>';
}
function fitLayoutScene(){
 const canvas=$('#scene'),panel=$('.center-panel');
 if(!room||window.innerWidth<=950||$('.layout').classList.contains('scene-expanded')){canvas.style.removeProperty('height');return}
 const p=panel.getBoundingClientRect(),c=canvas.getBoundingClientRect(),caption=$('.scene-caption');
 const sceneOffset=c.top-p.top+panel.scrollTop,panelDocumentTop=p.top+window.scrollY,available=window.innerHeight-Math.max(0,panelDocumentTop)-sceneOffset-caption.offsetHeight-24;
 const ordinary=Math.min(700,Math.max(340,window.innerHeight-300));canvas.style.height=Math.max(210,Math.min(ordinary,available))+'px';
}
function positionSceneTools(){const bar=$('#layoutBatchBar');if(!$('.layout').classList.contains('scene-expanded')){bar.style.removeProperty('top');return}const tools=$('.scene-tools');bar.style.top=(tools.offsetTop+tools.offsetHeight+6)+'px'}
window.addEventListener('resize',()=>{fitLayoutScene();requestAnimationFrame(positionSceneTools)});
function renderLayoutControls(){
 requestAnimationFrame(()=>{fitLayoutScene();positionSceneTools()});
 const selected=selectedSpatialObjects(),modules=room?.microModules||[],editing=role==='editor'&&window.isLayoutEditing?.()&&viewMode==='overview';
 modulePicker.hidden=!room||!modules.length;modulePicker.innerHTML='<option value="">选择微模块</option>'+modules.map(m=>'<option value="'+esc(m.id)+'" '+(m.id===selectedModuleId?'selected':'')+'>'+esc(m.name)+'</option>').join('');modulePicker.onchange=e=>{if(e.target.value)selectModule(e.target.value)};
 const grouped=selected.some(o=>moduleFor(o.id));layoutBar.hidden=!editing||!selected.length;
 if(layoutBar.hidden){layoutBar.innerHTML='';return}
 const bounds=spatialBounds(selected),module=modules.find(m=>m.id===selectedModuleId);
 const focused=rack||facility;
 layoutBar.innerHTML='<span class="layout-selection-summary">'+(module?esc(module.name)+' · ':'')+'已选 '+selected.length+' 项 · X '+bounds.minX+'–'+bounds.maxX+' · Y '+bounds.minY+'–'+bounds.maxY+' mm'+(focused?' · 当前 '+esc(focused.name):'')+'</span>'+(selected.length>=2&&!grouped?'<button id="createModule">组合微模块</button>':'')+(modules.length?'<button id="addToModule">加入微模块</button>':'')+(focused&&moduleFor(focused.id)?'<button id="removeFromModule">移出当前对象</button>':'')+(module?'<button id="renameModule">重命名</button><button id="dissolveModule">解除组合</button>':'')+'<button id="clearSpatialSelection">清空选择</button><button id="deleteSpatialSelection" class="danger-text">删除</button>';
 if($('#createModule'))$('#createModule').onclick=createModule;if($('#addToModule'))$('#addToModule').onclick=addSelectionToModule;if($('#removeFromModule'))$('#removeFromModule').onclick=removeSelectionFromModules;if($('#renameModule'))$('#renameModule').onclick=renameModule;if($('#dissolveModule'))$('#dissolveModule').onclick=dissolveModule;
 $('#clearSpatialSelection').onclick=()=>selectSpatial(null,{focus:false});$('#deleteSpatialSelection').onclick=deleteSelectedSpatial;
}
function bindModuleDetail(){
 const selected=rack||facility;if(!selected)return;const module=moduleFor(selected.id);if(!module)return;
 const link=document.createElement('button');link.type='button';link.className='module-detail-link';link.textContent='所属微模块：'+module.name+' · 选择整体';link.onclick=()=>selectModule(module.id);
 const header=$('#details .detail-header');if(header)header.after(link);else $('#details').prepend(link);
}
