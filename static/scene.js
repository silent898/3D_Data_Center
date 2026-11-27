import * as THREE from '/vendor/three.module.min.js';

// Room coordinates are millimetres in the data, metres in the renderer.
const canvas = $('#scene');
const labelLayer=document.createElement('div');labelLayer.className='overview-label-layer';
const labelLines=document.createElementNS('http://www.w3.org/2000/svg','svg');labelLines.classList.add('overview-label-lines');labelLines.setAttribute('aria-hidden','true');labelLayer.appendChild(labelLines);canvas.parentElement.appendChild(labelLayer);
const labelNodes=new Map(),labelMeasure=document.createElement('canvas').getContext('2d');
const boxGeometry = new THREE.BoxGeometry(1, 1, 1);
const planeGeometry = new THREE.PlaneGeometry(1, 1);
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const vector = new THREE.Vector3();
let renderer = null, scene = null, camera3d = null, signature = '', objects = new Map(), axisGroup=null,guideX=null,guideY=null,spatialPreview=null;
let reusable = [], textTextures = [], rowGroups = [], anchorRowId = null, anchorPosition = null;
let sceneEditing = false, azimuth = -.8, elevation = .72, overviewZoom = 1, anchorZoom = 1;
let panX = 0, panZ = 0, gesture = null, suppressClick = false, lastRoomId = null;
let feedback = '';
window.sceneFallback = false;
const marquee=document.createElement('div');marquee.className='scene-marquee';marquee.hidden=true;canvas.parentElement.appendChild(marquee);
const sceneHelp=document.createElement('details');sceneHelp.className='action-menu scene-help';sceneHelp.hidden=true;sceneHelp.innerHTML='<summary>操作说明</summary><div class="action-menu-popover"><strong>当前场景操作</strong><p></p><small>布局模式只控制场景拖拽；是否可修改设备由项目编辑权限决定。</small></div>';$('#sceneFeedback').before(sceneHelp);
document.addEventListener('click',event=>{if(sceneHelp.open&&!sceneHelp.contains(event.target))sceneHelp.open=false});sceneHelp.addEventListener('keydown',event=>{if(event.key==='Escape'&&sceneHelp.open){sceneHelp.open=false;sceneHelp.querySelector('summary').focus();event.preventDefault();event.stopPropagation()}});

const normalFor = {
 south: new THREE.Vector3(0, 0, 1), north: new THREE.Vector3(0, 0, -1),
 east: new THREE.Vector3(1, 0, 0), west: new THREE.Vector3(-1, 0, 0)
};
const directionNames = {south:'南', north:'北', east:'东', west:'西'};
const facingOf = r => r.facing || (r.sourceRow === 'A' ? 'south' : r.sourceRow === 'B' ? 'north' : 'south');
const isFacingKnown = r => !!(r.facing || r.sourceRow === 'A' || r.sourceRow === 'B');

function rendererReady(){
 if(renderer) return true;
 if(window.sceneFallback) return false;
 try{
  renderer = new THREE.WebGLRenderer({canvas, antialias:true, alpha:false, powerPreference:'high-performance'});
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  camera3d = new THREE.OrthographicCamera(-1,1,1,-1,.01,500);
  canvas.addEventListener('webglcontextlost', event => {event.preventDefault();showFallback()});
  canvas.addEventListener('webglcontextrestored', () => {window.sceneFallback=false;renderer=null;signature='';drawScene()});
  return true;
 }catch(error){console.warn('3D renderer unavailable:',error);showFallback();return false}
}
function showFallback(){
 window.sceneFallback=true;$('#webglFallback').hidden=false;$('#floorWrap').hidden=!room;
 canvas.classList.add('unavailable');
}
function mat(color,options={}){
 const material = new THREE.MeshStandardMaterial({color,roughness:.8,metalness:.06,...options});
 reusable.push(material);return material;
}
function addBox(parent,material,x,y,z,w,h,d,shadow=true){
 const mesh=new THREE.Mesh(boxGeometry,material);mesh.position.set(x,y,z);mesh.scale.set(w,h,d);
 mesh.castShadow=shadow;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function makeTextTexture(text,power,device){
 const image=document.createElement('canvas');image.width=540;image.height=Math.min(40*device.height,renderer.capabilities.maxTextureSize,4096);
 const ctx=image.getContext('2d'),middle=image.height/2,color=deviceColor(device);ctx.fillStyle=color;ctx.fillRect(0,0,image.width,image.height);
 const shade=ctx.createLinearGradient(0,0,0,image.height);shade.addColorStop(0,'rgba(255,255,255,.72)');shade.addColorStop(1,'rgba(255,255,255,.57)');ctx.fillStyle=shade;ctx.fillRect(0,0,image.width,image.height);
 ctx.fillStyle=color;ctx.fillRect(0,0,8,image.height);ctx.fillStyle='rgba(255,255,255,.65)';ctx.fillRect(8,0,532,2);ctx.fillStyle='rgba(31,58,70,.24)';ctx.fillRect(8,image.height-2,532,2);
 ctx.fillStyle='#183744';ctx.textBaseline='middle';ctx.font='600 36px "Microsoft YaHei", sans-serif';
 let name=String(text);while(name.length>1&&ctx.measureText(name).width>345)name=name.slice(0,-1);if(name!==text)name=name.slice(0,-1)+'…';
 ctx.fillText(name,15,middle);
 ctx.font='500 27px "Microsoft YaHei", sans-serif';ctx.textAlign='right';ctx.fillStyle='#375a68';ctx.fillText(power,528,middle,155);
 const texture=new THREE.CanvasTexture(image);texture.colorSpace=THREE.SRGBColorSpace;
 texture.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),4);textTextures.push(texture);return texture;
}
function makeURailTexture(count,devices){
 const image=document.createElement('canvas'),step=Math.max(1,Math.min(48,Math.floor(Math.min(renderer.capabilities.maxTextureSize,4096)/count)));image.width=128;image.height=count*step;
 const ctx=image.getContext('2d');ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='700 '+Math.max(9,Math.round(step*.73))+'px "Microsoft YaHei", sans-serif';
 for(let row=0;row<count;row++){
  const u=count-row,device=devices.find(d=>u>=d.start&&u<d.start+d.height);
  ctx.fillStyle=device?deviceColor(device):'#304852';ctx.fillRect(0,row*step,128,step);
  if(device){ctx.fillStyle='rgba(255,255,255,.72)';ctx.fillRect(0,row*step,128,step)}
  ctx.fillStyle=device?'#173b48':'#c2d8dd';ctx.fillText(String(u),64,row*step+step/2);
  ctx.fillStyle=device?'rgba(42,73,84,.28)':'rgba(210,231,231,.22)';ctx.fillRect(6,(row+1)*step-1,116,1);
 }
 const texture=new THREE.CanvasTexture(image);texture.colorSpace=THREE.SRGBColorSpace;textTextures.push(texture);return texture;
}
function addFocusBars(group,width,height,depth){
 const highlight=new THREE.Group(),material=new THREE.MeshBasicMaterial({color:'#fff196',depthTest:false});reusable.push(material);
 const thickness=Math.max(.009,Math.min(.016,width*.025)),front=depth/2+.02;
 for(const side of [-1,1]){const bar=addBox(highlight,material,side*(width/2-thickness/2),height/2,front,thickness,height,.01,false);bar.renderOrder=12}
 for(const y of [thickness/2,height-thickness/2]){const bar=addBox(highlight,material,0,y,front,width,thickness,.01,false);bar.renderOrder=12}
 highlight.visible=false;group.add(highlight);return highlight;
}
function makeNameSprite(name){
 const image=document.createElement('canvas');image.width=512;image.height=96;
 const ctx=image.getContext('2d');ctx.fillStyle='rgba(31,48,57,.93)';ctx.roundRect(0,0,512,96,14);ctx.fill();
 ctx.font='600 47px "Microsoft YaHei", sans-serif';ctx.fillStyle='#f1f6f4';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(name,256,48,480);
 const texture=new THREE.CanvasTexture(image);texture.colorSpace=THREE.SRGBColorSpace;textTextures.push(texture);
 const material=new THREE.SpriteMaterial({map:texture,depthTest:false,transparent:true});reusable.push(material);
 const sprite=new THREE.Sprite(material);sprite.scale.set(.72,.135,1);sprite.renderOrder=10;return sprite;
}
function addRack(r){
 const group=new THREE.Group(), direction=facingOf(r),eastWest=direction==='east'||direction==='west';
 const width=(eastWest?r.depth:r.width)/1000,depth=(eastWest?r.width:r.depth)/1000;
 const height=(r.physicalHeight??r.u*44.45)/1000,frame=Math.min(.035,width*.07);
 group.position.set((r.x+r.width/2)/1000,0,(r.y+r.depth/2)/1000);
 group.rotation.y={south:0,north:Math.PI,east:Math.PI/2,west:-Math.PI/2}[direction];
 group.userData.spatial=r;scene.add(group);
 const body=mat(heatEnabled?heatColor(r):'#627986'),edge=mat('#344a55'),inner=mat('#24333b'),base=mat('#536976');
 addBox(group,body,-width/2+frame/2,height/2,0,frame,height,depth);
 addBox(group,body,width/2-frame/2,height/2,0,frame,height,depth);
 addBox(group,body,0,height/2,-depth/2+frame/2,width,height,frame);
 addBox(group,body,0,height-frame/2,0,width,frame,depth);
 addBox(group,base,0,frame/2,0,width,frame,depth);
 addBox(group,inner,0,height/2,depth/2-.035,width-frame*2,height-frame*2,.035,false);
 addBox(group,edge,-width/2+frame/2,height/2,depth/2,width*.035,height,.018,false);
 addBox(group,edge,width/2-frame/2,height/2,depth/2,width*.035,height,.018,false);
 const usedHeight=r.u*.04445,offset=Math.max(.025,(height-usedHeight)/2);
 const railWidth=Math.min(.105,width*.19),railMaterial=new THREE.MeshBasicMaterial({map:makeURailTexture(r.u,r.devices)});reusable.push(railMaterial);
 const rail=new THREE.Mesh(planeGeometry,railMaterial);rail.position.set(-width/2+frame+railWidth/2,offset+usedHeight/2,depth/2+.008);rail.scale.set(railWidth,usedHeight,1);rail.userData.uRail=true;group.add(rail);
 for(const d of r.devices){
  const y=offset+(d.start-1+d.height/2)*.04445,h=d.height*.04445;
  const material=new THREE.MeshBasicMaterial({map:makeTextTexture(d.name,devicePower(d),d)});reusable.push(material);
  const panel=new THREE.Mesh(planeGeometry,material);panel.position.set(railWidth/2,y,depth/2+.006);panel.scale.set(width-frame*2-railWidth-.012,Math.max(.008,h-.003),1);panel.userData.device=d;group.add(panel);
 }
 const selectedGeometry=new THREE.EdgesGeometry(new THREE.BoxGeometry(width+.012,height+.012,depth+.012));reusable.push(selectedGeometry);
 const selectedMaterial=new THREE.LineBasicMaterial({color:'#e8b46e',depthTest:false});reusable.push(selectedMaterial);
 const outline=new THREE.LineSegments(selectedGeometry,selectedMaterial);outline.position.y=height/2;outline.renderOrder=9;group.add(outline);
 const name=makeNameSprite(r.name);name.position.set(0,height+.11,0);group.add(name);
 let unknown=null;
 if(r.devices.some(d=>d.power==null)){
  const geometry=new THREE.SphereGeometry(.035,10,8);reusable.push(geometry);
  unknown=new THREE.Mesh(geometry,mat('#f4f5eb'));unknown.position.set(-width/2+.07,height+.025,depth/2-.07);group.add(unknown);
 }
 const focusBars=addFocusBars(group,width,height,depth);objects.set(r.id,{group,outline,name,unknown,focusBars,object:r,height});
}
function addFacility(f){
 const group=new THREE.Group(),width=f.width/1000,depth=f.depth/1000,height=f.physicalHeight/1000;
 group.position.set((f.x+f.width/2)/1000,0,(f.y+f.depth/2)/1000);group.userData.spatial=f;scene.add(group);
 const ac=f.kind==='ac',body=mat(ac?'#d5dedf':'#88789b'),front=mat(ac?'#9aafb3':'#756287'),detail=mat(ac?'#506c73':'#c2b3cc');
 addBox(group,body,0,height/2,0,width,height,depth);
 for(const side of [-1,1]){
  addBox(group,front,0,height/2,side*(depth/2+.006),width*.88,height*.84,.014,false);
  for(let i=0;i<5;i++)addBox(group,detail,0,height*(.27+i*.08),side*(depth/2+.016),width*.62,.012,.006,false);
  addBox(group,front,side*(width/2+.006),height/2,0,.014,height*.84,depth*.88,false);
  for(let i=0;i<5;i++)addBox(group,detail,side*(width/2+.016),height*(.27+i*.08),0,.006,.012,depth*.62,false);
 }
 const selectedGeometry=new THREE.EdgesGeometry(new THREE.BoxGeometry(width+.012,height+.012,depth+.012));reusable.push(selectedGeometry);
 const selectedMaterial=new THREE.LineBasicMaterial({color:'#e8b46e',depthTest:false});reusable.push(selectedMaterial);
 const outline=new THREE.LineSegments(selectedGeometry,selectedMaterial);outline.position.y=height/2;outline.renderOrder=9;group.add(outline);
 const name=makeNameSprite(f.name);name.position.set(0,height+.11,0);group.add(name);
 const focusBars=addFocusBars(group,width,height,depth);objects.set(f.id,{group,outline,name,focusBars,object:f,height});
}
function disposeScene(){
 scene?.traverse(object=>{if(object.isLight&&object.shadow?.map)object.shadow.map.dispose()});
 for(const resource of reusable)resource.dispose?.();
 for(const texture of textTextures)texture.dispose();
 reusable=[];textTextures=[];objects=new Map();
}
function makeRows(){
 const groups=[];
 for(const r of room?.racks||[]){
  const direction=facingOf(r);
  const front={south:r.y+r.depth,north:r.y,east:r.x+r.width,west:r.x}[direction];
  let row=groups.find(g=>g.direction===direction&&Math.abs(g.front-front)<=120);
  if(!row){row={direction,front,racks:[]};groups.push(row)}
  row.racks.push(r);
 }
 groups.sort((a,b)=>a.direction.localeCompare(b.direction)||a.front-b.front);
 groups.forEach((row,index)=>{
  row.id=row.direction+':'+Math.round(row.front);row.index=index;
  row.normal=normalFor[row.direction].clone();row.tangent=new THREE.Vector3(0,1,0).cross(row.normal).normalize();
  const centers=row.racks.map(r=>new THREE.Vector3((r.x+r.width/2)/1000,0,(r.y+r.depth/2)/1000));
  row.origin=centers.reduce((v,p)=>v.add(p),new THREE.Vector3()).multiplyScalar(1/centers.length);
  if(row.direction==='south'||row.direction==='north')row.origin.z=row.front/1000;else row.origin.x=row.front/1000;
  const positions=centers.map(p=>p.dot(row.tangent));row.min=Math.min(...positions);row.max=Math.max(...positions);
  row.height=Math.max(...row.racks.map(r=>(r.physicalHeight??r.u*44.45)/1000));
  const sourceRows=[...new Set(row.racks.map(r=>r.sourceRow).filter(Boolean))];
  row.label=(sourceRows.length===1?sourceRows[0]+' 排':'第 '+(index+1)+' 列')+' · '+row.racks.length+' 柜 · 朝'+directionNames[row.direction];
 });
 return groups;
}
function syncScene(){
 const next=JSON.stringify({id:room?.id,width:room?.width,depth:room?.depth,height:room?.height,heat:heatEnabled,
  types:(project?.data.customDeviceTypes||[]).map(t=>[t.id,t.name,t.color]),
  racks:(room?.racks||[]).map(r=>[r.id,r.name,r.x,r.y,r.width,r.depth,r.u,r.physicalHeight,r.facing,r.sourceRow,r.devices.map(d=>[d.id,d.name,d.start,d.height,d.type,d.power,d.color])]),
  facilities:(room?.facilities||[]).map(f=>[f.id,f.kind,f.name,f.x,f.y,f.width,f.depth,f.physicalHeight])});
 if(next===signature)return;
 signature=next;disposeScene();
 scene=new THREE.Scene();scene.background=new THREE.Color('#e8eeef');
 scene.add(new THREE.HemisphereLight('#f7fbf9','#a7b8bb',1.45));
 const light=new THREE.DirectionalLight('#fff8ed',1.35);light.position.set(-8,15,9);light.castShadow=true;
 light.shadow.mapSize.set(1024,1024);const span=Math.max(room.width,room.depth)/1000;
 light.shadow.camera.left=-span;light.shadow.camera.right=span;light.shadow.camera.top=span;light.shadow.camera.bottom=-span;
 light.shadow.camera.near=.1;light.shadow.camera.far=span*4+40;light.target.position.set(room.width/2000,0,room.depth/2000);scene.add(light,light.target);
 const floor=addBox(scene,mat('#dbe4e3'),room.width/2000,-.045,room.depth/2000,room.width/1000,.09,room.depth/1000,false);floor.receiveShadow=true;
 const boundaryGeometry=new THREE.BufferGeometry().setFromPoints([[0,0],[room.width,0],[room.width,room.depth],[0,room.depth],[0,0]].map(([x,y])=>new THREE.Vector3(x/1000,.012,y/1000))),boundaryMaterial=new THREE.LineBasicMaterial({color:'#7e9a9a',transparent:true,opacity:.8});reusable.push(boundaryGeometry,boundaryMaterial);scene.add(new THREE.Line(boundaryGeometry,boundaryMaterial));
 const lines=[],step=Math.max(1000,Math.ceil(Math.max(room.width,room.depth)/30000)*1000);
 for(let x=0;x<=room.width;x+=step)lines.push(x/1000,.004,0,x/1000,.004,room.depth/1000);
 for(let y=0;y<=room.depth;y+=step)lines.push(0,.004,y/1000,room.width/1000,.004,y/1000);
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(lines,3));reusable.push(geometry);
 const lineMaterial=new THREE.LineBasicMaterial({color:'#bbc9c8',transparent:true,opacity:.45});reusable.push(lineMaterial);scene.add(new THREE.LineSegments(geometry,lineMaterial));
 axisGroup=new THREE.Group();axisGroup.position.y=.05;scene.add(axisGroup);
 for(const axis of [{end:[room.width/1000,0,0],color:'#c45c48',label:'X · mm'},{end:[0,0,room.depth/1000],color:'#327ba1',label:'Y · mm'}]){
  const g=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,0),new THREE.Vector3(...axis.end)]),m=new THREE.LineBasicMaterial({color:axis.color});reusable.push(g,m);axisGroup.add(new THREE.Line(g,m));
  const tag=makeNameSprite(axis.label);tag.scale.set(.75,.14,1);tag.position.set(axis.end[0],.08,axis.end[2]);axisGroup.add(tag);
 }
 const gx=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,0),new THREE.Vector3(0,0,room.depth/1000)]),gy=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,0),new THREE.Vector3(room.width/1000,0,0)]),gm=new THREE.LineBasicMaterial({color:'#168c83',transparent:true,opacity:.85});reusable.push(gx,gy,gm);
 guideX=new THREE.Line(gx,gm);guideY=new THREE.Line(gy,gm);guideX.position.y=guideY.position.y=.07;guideX.visible=guideY.visible=false;scene.add(guideX,guideY);
 for(const r of room.racks)addRack(r);
 for(const f of room.facilities||[])addFacility(f);
 rowGroups=makeRows();
 if(lastRoomId!==room.id){lastRoomId=room.id;anchorRowId=null;anchorPosition=null;panX=panZ=0;overviewZoom=1}
 if(!rowGroups.some(g=>g.id===anchorRowId)){anchorRowId=null;anchorPosition=null}
}
function currentRow(){return rowGroups.find(row=>row.id===anchorRowId)||null}
function selectRowForRack(target){
 const row=rowGroups.find(g=>target&&g.racks.includes(target))||currentRow()||rowGroups[0];
 if(!row){anchorRowId=null;anchorPosition=null;return null}
 if(anchorRowId!==row.id){anchorRowId=row.id;anchorPosition=null}
 if(anchorPosition===null)anchorPosition=target&&row.racks.includes(target)?new THREE.Vector3((target.x+target.width/2)/1000,0,(target.y+target.depth/2)/1000).dot(row.tangent):row.min+Math.min((row.max-row.min)/2,1.2);
 return row;
}
function viewport(){
 const rect=canvas.getBoundingClientRect(),width=Math.max(1,Math.round(rect.width)),height=Math.max(1,Math.round(rect.height));
 const pixelRatio=Math.min(window.devicePixelRatio||1,2);
 if(renderer.getPixelRatio()!==pixelRatio)renderer.setPixelRatio(pixelRatio);
 const current=renderer.getSize(new THREE.Vector2());if(current.x!==width||current.y!==height)renderer.setSize(width,height,false);
 return {width,height,aspect:width/height};
}
function updateCamera(area){
 if(viewMode==='anchor'){
  const row=currentRow()||selectRowForRack(rack);if(!row){viewMode='overview';return updateCamera(area)}
  if(anchorPosition===null)selectRowForRack(null);
  const center=row.origin.clone().addScaledVector(row.tangent,anchorPosition-row.origin.dot(row.tangent));center.y=row.height/2;
  const inset=$('.layout').classList.contains('scene-expanded')?Math.min(area.height*.35,$('.scene-tools').offsetHeight+38):0;
  const half=(Math.max(2.15,row.height+.50)/2)/anchorZoom*area.height/(area.height-inset);
  center.y+=half*inset/area.height;
  camera3d.position.copy(center).addScaledVector(row.normal,.35);camera3d.up.set(0,1,0);camera3d.lookAt(center);
  camera3d.left=-half*area.aspect;camera3d.right=half*area.aspect;camera3d.top=half;camera3d.bottom=-half;
 }else{
  const maxHeight=Math.max(2,...room.racks.map(r=>(r.physicalHeight??r.u*44.45)/1000),...(room.facilities||[]).map(f=>f.physicalHeight/1000));
  const center=new THREE.Vector3(room.width/2000+panX,maxHeight/2,room.depth/2000+panZ);
  const distance=Math.max(room.width,room.depth)/1000*2+10;
  camera3d.position.set(center.x+Math.sin(azimuth)*Math.cos(elevation)*distance,center.y+Math.sin(elevation)*distance,center.z+Math.cos(azimuth)*Math.cos(elevation)*distance);
  camera3d.up.set(0,1,0);camera3d.lookAt(center);camera3d.updateMatrixWorld();
  const corner=[];for(const x of [0,room.width/1000])for(const y of [0,maxHeight])for(const z of [0,room.depth/1000])corner.push(new THREE.Vector3(x,y,z).applyMatrix4(camera3d.matrixWorldInverse));
  const xs=corner.map(p=>p.x),ys=corner.map(p=>p.y),half=Math.max((Math.max(...ys)-Math.min(...ys))/2,(Math.max(...xs)-Math.min(...xs))/(2*area.aspect)) * 1.13/overviewZoom;
  camera3d.left=-half*area.aspect;camera3d.right=half*area.aspect;camera3d.top=half;camera3d.bottom=-half;
 }
 camera3d.near=.01;camera3d.far=Math.max(500,(room.width+room.depth)/1000*5);camera3d.updateProjectionMatrix();camera3d.updateMatrixWorld();
}
function updateSceneControls(){
 if(role!=='editor')sceneEditing=false;
 document.querySelectorAll('[data-viewmode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.viewmode===viewMode));
 $('#overviewControls').hidden=viewMode!=='overview';$('#anchorControls').hidden=viewMode!=='anchor';
 $('#browseScene').textContent='查看布局';$('#editScene').textContent='编辑布局';$('#browseScene').title='拖动调整视角；是否能编辑设备由项目权限决定';$('#editScene').title='拖动机柜或设施调整位置';$('#sceneWrap').dataset.layoutMode=viewMode==='overview'&&sceneEditing?'editing':'viewing';
 $('#editScene').hidden=role!=='editor';$('#browseScene').setAttribute('aria-pressed',!sceneEditing);$('#editScene').setAttribute('aria-pressed',sceneEditing);
 $('#renameRackQuick').hidden=!(viewMode==='overview'&&sceneEditing&&rack&&role==='editor');
 $('#anchorRows').innerHTML=rowGroups.map(row=>'<option value="'+esc(row.id)+'" '+(row.id===anchorRowId?'selected':'')+'>'+esc(row.label)+'</option>').join('');
 $('#anchorRows').disabled=!rowGroups.length;$('#anchorPrev').disabled=$('#anchorNext').disabled=!rowGroups.length;
 $('#anchorFit').disabled=!rack;
 $('#sceneHint').textContent=viewMode==='anchor'?'拖动或使用 ← / → 沿机柜列平移 · 滚轮缩放 · 点击机柜或设备查看':sceneEditing?'拖动机柜或设施移动（10 mm 吸附） · Ctrl / ⌘ 点击多选 · Shift 拖框 · Esc 取消':'左键拖动旋转视角 · 右键拖动平移 · 滚轮缩放 · 点击对象查看详情';
 sceneHelp.querySelector('p').textContent=$('#sceneHint').textContent;
 const unknownDirection=rack&&!isFacingKnown(rack)?'正面未录入，暂按南侧；可编辑机柜':'';
 const selected=selectedSpatialObjects(),b=selected.length?spatialBounds(selected):null,coordinates=sceneEditing&&b?(selected.length===1?selected[0].name+' · X '+b.minX+' · Y '+b.minY+' mm':selected.length+' 项 · X '+b.minX+'–'+b.maxX+' · Y '+b.minY+'–'+b.maxY+' mm'):'';
 $('#sceneFeedback').textContent=feedback||coordinates||unknownDirection;
 canvas.style.cursor=sceneEditing&&viewMode==='overview'?'crosshair':'grab';
}
function updateOverviewLabels(area){
 labelLayer.hidden=viewMode!=='overview';
 if(labelLayer.hidden)return;
 labelMeasure.font='600 10px "Microsoft YaHei", sans-serif';
 labelLines.setAttribute('viewBox','0 0 '+area.width+' '+area.height);
 const live=new Set(),items=[];
 for(const entry of objects.values()){
  if(!entry.group.visible)continue;
  const id=entry.object.id;live.add(id);let node=labelNodes.get(id);
  if(!node){node=document.createElement('button');node.type='button';node.className='overview-rack-label';node.dataset.rackLabel=id;node.addEventListener('pointerdown',event=>beginSceneGesture(event,objects.get(id)?.object));node.addEventListener('click',event=>{if(event.detail===0)selectObject(objects.get(id)?.object,null,event.ctrlKey||event.metaKey)});labelLayer.appendChild(node);labelNodes.set(id,node)}
  const name=entry.object.name;
  if(node.textContent!==name){node.textContent=name;node.title=name;node.setAttribute('aria-label','选择'+(entry.object.kind==='ac'?'空调 ':entry.object.kind?'配电柜 ':'机柜 ')+name);node.dataset.labelWidth=String(Math.min(140,Math.max(34,Math.ceil(labelMeasure.measureText(name).width)+12)))}
  node.classList.toggle('facility-ac',entry.object.kind==='ac');node.classList.toggle('facility-power',entry.object.kind==='powerCabinet');
  node.classList.toggle('selected',sceneSelection.has(entry.object.id));node.classList.toggle('primary',entry.object===rack||entry.object===facility);node.classList.toggle('moving',gesture?.moving?.some(o=>o.id===entry.object.id));
  const p=entry.group.localToWorld(new THREE.Vector3(0,entry.height+.025,0)).project(camera3d);
  if(p.z< -1||p.z>1||p.x< -1.03||p.x>1.03||p.y< -1.03||p.y>1.03){node.hidden=true;continue}
  const scale=overviewZoom;node.style.fontSize=(10*scale)+'px';node.style.lineHeight=(11*scale)+'px';node.style.height=(17*scale)+'px';node.style.padding=(2*scale)+'px '+(5*scale)+'px';
  node.hidden=false;items.push({node,x:(p.x+1)*area.width/2,y:(1-p.y)*area.height/2,width:Math.min(area.width-2,Number(node.dataset.labelWidth)*scale),height:Math.min(area.height-2,17*scale),scale});
 }
 for(const [id,node] of labelNodes){if(!live.has(id)){node.remove();labelNodes.delete(id)}}
 items.sort((a,b)=>a.y-b.y||a.x-b.x);
 const mapRect=$('#miniMap').getBoundingClientRect(),canvasRect=canvas.getBoundingClientRect();
 const occupied=[{left:mapRect.left-canvasRect.left,top:mapRect.top-canvasRect.top,width:mapRect.width,height:mapRect.height}],lines=[];
 for(const item of items){
  let best=null;
  for(const rawY of [-24,-42,-60,-78,-6,12,30,48])for(const rawX of [0,-20,20,-40,40,-65,65]){
   const dy=rawY*item.scale,dx=rawX*item.scale;
   const left=Math.max(1,Math.min(area.width-item.width-1,item.x-item.width/2+dx)),top=Math.max(1,Math.min(area.height-item.height-1,item.y+dy));
   let overlap=0;for(const other of occupied){const w=Math.max(0,Math.min(left+item.width+2,other.left+other.width)-Math.max(left-2,other.left));const h=Math.max(0,Math.min(top+item.height+2,other.top+other.height)-Math.max(top-2,other.top));overlap+=w*h}
   const score=overlap*500+Math.abs(left+item.width/2-item.x)*.7+Math.abs(top+item.height-item.y);
   if(!best||score<best.score)best={left,top,width:item.width,height:item.height,score};
  }
  occupied.push(best);item.node.style.width=best.width+'px';item.node.style.transform='translate('+Math.round(best.left)+'px,'+Math.round(best.top)+'px)';
  const edgeX=Math.max(best.left,Math.min(best.left+best.width,item.x)),edgeY=Math.max(best.top,Math.min(best.top+best.height,item.y));
  if(Math.hypot(edgeX-item.x,edgeY-item.y)>3)lines.push('<line x1="'+item.x.toFixed(1)+'" y1="'+item.y.toFixed(1)+'" x2="'+edgeX.toFixed(1)+'" y2="'+edgeY.toFixed(1)+'"/>');
 }
 labelLines.innerHTML=lines.join('');
}
function drawScene(){
 if(role!=='editor')sceneEditing=false;
 if(!room){labelLayer.hidden=true;return}
 drawMiniMap();
 if(!rendererReady()){labelLayer.hidden=true;updateSceneControls();return}
 $('#webglFallback').hidden=true;$('#floorWrap').hidden=true;canvas.classList.remove('unavailable');
 syncScene();const area=viewport();updateCamera(area);
 const selectedRow=viewMode==='anchor'?currentRow():null;
 if(axisGroup)axisGroup.visible=viewMode==='overview'&&sceneEditing;
 for(const entry of objects.values()){
  const object=entry.object,front=selectedRow&&{south:object.y+object.depth,north:object.y,east:object.x+object.width,west:object.x}[selectedRow.direction];
  entry.group.visible=Boolean(!selectedRow||(object.devices?selectedRow.racks.includes(object):Math.abs(front-selectedRow.front)<=120));
  entry.outline.visible=Boolean(sceneSelection.has(entry.object.id)||entry.object===rack||entry.object===facility||gesture?.moving?.some(o=>o.id===entry.object.id)||spatialPreview?.has(entry.object.id));
  const primary=entry.object===rack||entry.object===facility;entry.focusBars.visible=Boolean(primary);
  if(!gesture?.moving?.some(o=>o.id===entry.object.id)&&!spatialPreview?.has(entry.object.id))entry.outline.material.color.set(primary?'#fff196':'#4cd3be');
  entry.name.visible=viewMode==='anchor';
  if(entry.unknown)entry.unknown.visible=heatEnabled;
 }
 updateSceneControls();renderer.render(scene,camera3d);updateOverviewLabels(area);drawMiniMap();
}
function defaultAzimuth(){
 if(!room)return -.8;
 if(innerWidth<600&&room.width>room.depth*2)return -1.32;
 if(innerWidth>=600&&room.width>room.depth*2.5)return -.3;
 if(innerWidth>=600&&room.depth>room.width*2.5)return -1.27;
 return -.8;
}
function resetViewMode(){viewMode='overview';sceneEditing=false;anchorRowId=null;anchorPosition=null;azimuth=defaultAzimuth();elevation=.72;overviewZoom=1;anchorZoom=1;panX=panZ=0;feedback=''}
function setViewMode(mode){
 if(!room)return;
 viewMode=mode==='anchor'?'anchor':'overview';feedback='';
 if(rendererReady()){syncScene();if(viewMode==='anchor')selectRowForRack(rack)}
 renderLayoutControls();drawScene();
}
function focusRackInScene(target){
 if(!room||!target||!rendererReady())return;
 syncScene();const row=rowGroups.find(g=>g.racks.includes(target));if(!row)return;
 anchorRowId=row.id;anchorPosition=new THREE.Vector3((target.x+target.width/2)/1000,0,(target.y+target.depth/2)/1000).dot(row.tangent);drawScene();
}
function moveAnchor(delta){const row=currentRow();if(!row)return;anchorPosition=Math.max(row.min,Math.min(row.max,(anchorPosition??row.min)+delta));drawScene()}
function sceneFocusPosition(){
 const row=currentRow();if(!row||anchorPosition===null)return null;
 const p=row.origin.clone().addScaledVector(row.tangent,anchorPosition-row.origin.dot(row.tangent));return {x:p.x*1000,y:p.z*1000};
}
function previewSpatialPositions(positions,bad=false){
 spatialPreview=positions;for(const [id,p] of positions){const entry=objects.get(id);if(!entry)continue;entry.group.position.x=(p.x+entry.object.width/2)/1000;entry.group.position.z=(p.y+entry.object.depth/2)/1000;entry.outline.material.color.set(bad?'#c75d54':'#168f82')}
 drawScene();
}
function clearSpatialPreview(){
 if(!spatialPreview)return;for(const id of spatialPreview.keys()){const entry=objects.get(id);if(!entry)continue;const o=entry.object;entry.group.position.x=(o.x+o.width/2)/1000;entry.group.position.z=(o.y+o.depth/2)/1000;entry.outline.material.color.set('#e8b46e')}
 spatialPreview=null;drawScene();
}
Object.assign(window,{drawScene,resetViewMode,setViewMode,focusRackInScene,sceneFocusPosition,previewSpatialPositions,clearSpatialPreview,isLayoutEditing:()=>sceneEditing});

function rayFromEvent(event){
 const rect=canvas.getBoundingClientRect();mouse.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);
 raycaster.setFromCamera(mouse,camera3d);return raycaster;
}
function hitFromEvent(event){
 if(!scene||!camera3d)return null;
 scene.updateMatrixWorld(true);camera3d.updateMatrixWorld(true);
 for(const hit of rayFromEvent(event).intersectObjects(scene.children,true)){
  if(!hit.object.isMesh||hit.object.material?.visible===false)continue;
  let visible=hit.object;while(visible&&visible.visible!==false)visible=visible.parent;
  if(visible)continue;
  let node=hit.object;
  while(node&&!node.userData.spatial)node=node.parent;
  if(node)return {object:node.userData.spatial,device:hit.object.userData.device||null};
 }
 return null;
}
function groundFromEvent(event){return rayFromEvent(event).ray.intersectPlane(groundPlane,new THREE.Vector3())}
function selectObject(object,device=null,toggle=false){
 if(!object)return;
 feedback='';selectSpatial(object,{toggle,device});
}
function boxSelection(rect){
 const canvasRect=canvas.getBoundingClientRect(),hits=[];
 const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
 function hull(points){const sorted=points.slice().sort((a,b)=>a.x-b.x||a.y-b.y),lower=[],upper=[];for(const p of sorted){while(lower.length>1&&cross(lower.at(-2),lower.at(-1),p)<=0)lower.pop();lower.push(p)}for(const p of sorted.reverse()){while(upper.length>1&&cross(upper.at(-2),upper.at(-1),p)<=0)upper.pop();upper.push(p)}return lower.slice(0,-1).concat(upper.slice(0,-1))}
 function overlaps(poly){
  const corners=[{x:rect.left,y:rect.top},{x:rect.right,y:rect.top},{x:rect.right,y:rect.bottom},{x:rect.left,y:rect.bottom}],inside=p=>p.x>=rect.left&&p.x<=rect.right&&p.y>=rect.top&&p.y<=rect.bottom;
  if(poly.some(inside))return true;
  if(corners.some(p=>poly.every((a,i)=>cross(a,poly[(i+1)%poly.length],p)>=-1e-6)))return true;
  for(let i=0;i<poly.length;i++)for(let j=0;j<4;j++){const a=poly[i],b=poly[(i+1)%poly.length],c=corners[j],d=corners[(j+1)%4],p=cross(a,b,c),q=cross(a,b,d),r=cross(c,d,a),s=cross(c,d,b);if(p*q<=0&&r*s<=0&&Math.max(Math.min(a.x,b.x),Math.min(c.x,d.x))<=Math.min(Math.max(a.x,b.x),Math.max(c.x,d.x))+1e-6&&Math.max(Math.min(a.y,b.y),Math.min(c.y,d.y))<=Math.min(Math.max(a.y,b.y),Math.max(c.y,d.y))+1e-6)return true}
  return false;
 }
 for(const entry of objects.values()){
  if(!entry.group.visible)continue;const o=entry.object,h=entry.height,corners=[];
  for(const x of [o.x,o.x+o.width])for(const y of [o.y,o.y+o.depth])for(const z of [0,h]){const p=new THREE.Vector3(x/1000,z,y/1000).project(camera3d);corners.push({x:canvasRect.left+(p.x+1)*canvasRect.width/2,y:canvasRect.top+(1-p.y)*canvasRect.height/2})}
  if(overlaps(hull(corners)))hits.push(o.id);
 }
 return hits;
}
function moveCandidates(items,dx,dy){return new Map(items.map(o=>[o.id,{x:o.x+dx,y:o.y+dy}]))}
function snapCandidates(items,dx,dy){
 const ids=new Set(items.map(o=>o.id)),bounds=spatialBounds(items),others=spatialObjects().filter(o=>!ids.has(o.id));let bestX=null,bestY=null;
 for(const o of others){
  for(const a of [bounds.minX+dx,bounds.maxX+dx])for(const b of [o.x,o.x+o.width]){const d=b-a;if(Math.abs(d)<=50&&(bestX===null||Math.abs(d)<Math.abs(bestX.delta)))bestX={delta:d,line:b}}
  for(const a of [bounds.minY+dy,bounds.maxY+dy])for(const b of [o.y,o.y+o.depth]){const d=b-a;if(Math.abs(d)<=50&&(bestY===null||Math.abs(d)<Math.abs(bestY.delta)))bestY={delta:d,line:b}}
 }
 let result=moveCandidates(items,dx+(bestX?.delta||0),dy+(bestY?.delta||0)),error=validateSpatialPositions(result);
 if(error){result=moveCandidates(items,dx,dy);error=validateSpatialPositions(result);bestX=bestY=null}
 return {positions:result,error,guideX:bestX?.line,guideY:bestY?.line};
}
function beginSceneGesture(event,forcedHit=null){
 if(!renderer||!room||event.button>2)return;
 const picked=forcedHit?{object:forcedHit,device:null}:hitFromEvent(event),hit=picked?.object,entry=hit&&objects.get(hit.id);
 gesture={id:event.pointerId,x:event.clientX,y:event.clientY,button:event.button,hit,device:picked?.device||null,forced:!!forcedHit,toggle:event.ctrlKey||event.metaKey,shift:event.shiftKey,moved:false,azimuth,elevation,panX,panZ,anchorPosition};
 if(viewMode==='overview'&&sceneEditing&&role==='editor'&&event.button===0&&event.shiftKey)gesture.kind='box';
 else if(event.button===0&&gesture.toggle)gesture.kind='toggle';
 else if(viewMode==='overview'&&sceneEditing&&role==='editor'&&event.button===0&&hit){
  const ground=groundFromEvent(event);
  if(ground){gesture.kind='spatial';gesture.entry=entry;gesture.startGround=ground;gesture.origin={x:hit.x,y:hit.y};const ids=new Set(spatialUnit(hit));gesture.moving=sceneSelection.has(hit.id)?selectedSpatialObjects():spatialObjects().filter(o=>ids.has(o.id));gesture.candidate=null}
 }
 if(!gesture.kind)gesture.kind=viewMode==='anchor'?'anchor':event.button===2?'pan':'orbit';
 canvas.setPointerCapture(event.pointerId);event.preventDefault();
}
canvas.addEventListener('pointerdown',event=>beginSceneGesture(event));
canvas.addEventListener('pointermove',event=>{
 if(!gesture||gesture.id!==event.pointerId)return;
 const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
 if(Math.hypot(dx,dy)>4)gesture.moved=true;
 if(!gesture.moved)return;
 if(gesture.kind==='spatial'){
  const ground=groundFromEvent(event);if(!ground)return;
  const step=10,x=Math.round((gesture.origin.x+(ground.x-gesture.startGround.x)*1000)/step)*step,y=Math.round((gesture.origin.y+(ground.z-gesture.startGround.z)*1000)/step)*step;
  gesture.candidate=snapCandidates(gesture.moving,x-gesture.origin.x,y-gesture.origin.y);
  for(const item of gesture.moving){const p=gesture.candidate.positions.get(item.id),e=objects.get(item.id);e.group.position.x=(p.x+item.width/2)/1000;e.group.position.z=(p.y+item.depth/2)/1000;e.outline.material.color.set(gesture.candidate.error?'#c75d54':'#3b9e91')}
  guideX.visible=gesture.candidate.guideX!=null;guideY.visible=gesture.candidate.guideY!=null;if(guideX.visible)guideX.position.x=gesture.candidate.guideX/1000;if(guideY.visible)guideY.position.z=gesture.candidate.guideY/1000;
  const b=spatialBounds(gesture.moving,gesture.candidate.positions);feedback=gesture.candidate.error||'移动 '+gesture.moving.length+' 项 · X '+b.minX+'–'+b.maxX+' · Y '+b.minY+'–'+b.maxY+' mm';
 }else if(gesture.kind==='box'){
  const r=canvas.getBoundingClientRect(),left=Math.min(gesture.x,event.clientX)-r.left,top=Math.min(gesture.y,event.clientY)-r.top;marquee.hidden=false;marquee.style.left=left+'px';marquee.style.top=top+'px';marquee.style.width=Math.abs(dx)+'px';marquee.style.height=Math.abs(dy)+'px';
 }else if(gesture.kind==='anchor'){
  const row=currentRow();if(row){const units=(camera3d.right-camera3d.left)/canvas.clientWidth;anchorPosition=Math.max(row.min,Math.min(row.max,(gesture.anchorPosition??row.min)-dx*units))}
 }else if(gesture.kind==='pan'){
  const units=(camera3d.top-camera3d.bottom)/canvas.clientHeight,right=new THREE.Vector3().setFromMatrixColumn(camera3d.matrixWorld,0),up=new THREE.Vector3().setFromMatrixColumn(camera3d.matrixWorld,1);
  panX=gesture.panX-dx*units*right.x+dy*units*up.x;panZ=gesture.panZ-dx*units*right.z+dy*units*up.z;
 }else if(gesture.kind==='orbit'){
  azimuth=gesture.azimuth-dx*.006;elevation=Math.max(.25,Math.min(1.53,gesture.elevation+dy*.005));
 }
 drawScene();
});
function endGesture(event,cancelled=false){
 if(!gesture||gesture.id!==event.pointerId)return;
 const completed=gesture;gesture=null;
 if(completed.kind==='spatial'){
  const candidate=completed.candidate;guideX.visible=guideY.visible=false;
  for(const item of completed.moving){const e=objects.get(item.id);e.group.position.x=(item.x+item.width/2)/1000;e.group.position.z=(item.y+item.depth/2)/1000;e.outline.material.color.set('#e8b46e')}
  if(!cancelled&&completed.moved&&candidate&&!candidate.error&&completed.moving.some(o=>{const p=candidate.positions.get(o.id);return p.x!==o.x||p.y!==o.y})){
   for(const item of completed.moving){const p=candidate.positions.get(item.id);item.x=p.x;item.y=p.y}
   sceneSelection=new Set(completed.moving.map(o=>o.id));setSpatialFocus(completed.hit);selectedModuleId=matchingSelectedModule()?.id||null;
   feedback='位置已调整，请保存修改。';changed();render();
  }else{feedback=cancelled?'已取消移动':candidate?.error||'';drawScene()}
 }
 if(completed.kind==='box'){
  marquee.hidden=true;if(!cancelled&&completed.moved){const rect={left:Math.min(completed.x,event.clientX),right:Math.max(completed.x,event.clientX),top:Math.min(completed.y,event.clientY),bottom:Math.max(completed.y,event.clientY)};selectSpatialMany(boxSelection(rect),{add:true})}
 }
 if(!cancelled&&!completed.moved&&event.button===0){const released=completed.forced?{object:completed.hit,device:completed.device}:hitFromEvent(event);if(!released)selectSpatial(null,{focus:false});else if(released.object===completed.hit&&(released.device?.id||null)===(completed.device?.id||null))selectObject(completed.hit,completed.device,completed.toggle||completed.shift)}
 suppressClick=completed.moved;setTimeout(()=>{suppressClick=false},0);
}
canvas.addEventListener('pointerup',event=>endGesture(event));
canvas.addEventListener('pointercancel',event=>endGesture(event,true));
canvas.addEventListener('contextmenu',event=>event.preventDefault());
function zoomScene(event){
 if(!room||!renderer)return;event.preventDefault();
 if(viewMode==='anchor')anchorZoom=Math.max(.65,Math.min(2.2,anchorZoom*(event.deltaY<0?1.12:.89)));
 else overviewZoom=Math.max(.65,Math.min(9,overviewZoom*(event.deltaY<0?1.12:.89)));
 drawScene();
}
canvas.addEventListener('wheel',zoomScene,{passive:false});labelLayer.addEventListener('wheel',zoomScene,{passive:false});
document.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&gesture){const current=gesture;endGesture({pointerId:current.id,button:current.button},true);event.preventDefault();return}
 if(document.querySelector('dialog[open]'))return;
 if(event.key==='Escape'&&document.querySelector('.layout').classList.contains('scene-expanded')){setSceneExpanded(false);event.preventDefault();return}
 if(event.key==='Escape'&&sceneSelection.size){selectSpatial(null,{focus:false});event.preventDefault();return}
 if(!room||$('#editor').open||/INPUT|TEXTAREA|SELECT/.test(event.target.tagName))return;
 if(viewMode==='anchor'&&(event.key==='ArrowLeft'||event.key==='ArrowRight')){moveAnchor(event.key==='ArrowLeft'?-.6:.6);event.preventDefault()}
});
document.querySelectorAll('[data-viewmode]').forEach(button=>button.onclick=()=>setViewMode(button.dataset.viewmode));
$('#browseScene').onclick=()=>{sceneEditing=false;feedback='';renderLayoutControls();drawScene()};
$('#editScene').onclick=()=>{if(role==='editor'){sceneEditing=true;feedback='';renderLayoutControls();drawScene()}};
$('#renameRackQuick').onclick=()=>{if(rack&&role==='editor'&&sceneEditing)renameRack(rack)};
$('#topView').onclick=()=>{elevation=1.53;drawScene()};
$('#resetScene').onclick=()=>{azimuth=defaultAzimuth();elevation=.72;overviewZoom=1;panX=panZ=0;drawScene()};
$('#anchorRows').onchange=event=>{anchorRowId=event.target.value;anchorPosition=null;selectRowForRack(null);drawScene()};
$('#anchorPrev').onclick=()=>moveAnchor(-.6);$('#anchorNext').onclick=()=>moveAnchor(.6);
$('#anchorFit').onclick=()=>focusRackInScene(rack);
function setSceneExpanded(expanded){
 document.querySelector('.layout').classList.toggle('scene-expanded',expanded);
 document.body.classList.toggle('scene-is-expanded',expanded);
 sceneHelp.hidden=!expanded;if(!expanded)sceneHelp.open=false;
 const tabs=$('.view-tabs');if(expanded)$('.scene-tools').prepend(tabs);else $('.scene-heading').appendChild(tabs);
 $('#sceneExpand').textContent=expanded?'退出展开':'展开场景';$('#sceneExpand').setAttribute('aria-pressed',expanded);
 renderExpandedSharing();
 requestAnimationFrame(()=>{fitRackDetail();fitLayoutScene();positionSceneTools();drawScene()});
}
const expandButton=document.createElement('button');expandButton.id='sceneExpand';expandButton.type='button';expandButton.textContent='展开场景';expandButton.setAttribute('aria-pressed','false');
expandButton.onclick=()=>setSceneExpanded(!document.querySelector('.layout').classList.contains('scene-expanded'));
$('#sceneFeedback').before(expandButton);
window.addEventListener('resize',()=>drawScene());
new ResizeObserver(()=>{if(room)drawScene()}).observe(canvas);

// Public read-only geometry helpers support browser acceptance with real pointer input.
window.scene3d={
 state:()=>({mode:viewMode,editing:sceneEditing,row:anchorRowId,position:anchorPosition,renderer:!!renderer,axisVisible:!!axisGroup?.visible,rows:rowGroups.map(g=>({id:g.id,count:g.racks.length}))}),
 focusVisible:id=>!!objects.get(id)?.focusBars?.visible,
 hasURail:id=>{let found=false;objects.get(id)?.group.traverse(o=>{if(o.userData.uRail)found=true});return found},
 namePoint:id=>{const entry=objects.get(id);if(!entry||!camera3d||!entry.group.visible)return null;const world=entry.name.getWorldPosition(new THREE.Vector3()),p=world.clone().project(camera3d),top=world.clone().add(new THREE.Vector3(0,entry.name.scale.y/2,0)).project(camera3d),r=canvas.getBoundingClientRect();return{x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2,top:r.top+(1-top.y)*r.height/2}},
 uRailSample:(id,u)=>{let rail=null;const entry=objects.get(id);entry?.group.traverse(o=>{if(o.userData.uRail)rail=o});if(!rail||u<1||u>entry.object.u)return null;const image=rail.material.map.image,y=Math.floor((entry.object.u-u+.25)*image.height/entry.object.u);return [...image.getContext('2d').getImageData(3,y,1,1).data]},
 screenPoint:id=>{const entry=objects.get(id);if(!entry||!camera3d||!entry.group.visible)return null;const p=entry.group.localToWorld(new THREE.Vector3(0,entry.height*.6,entry.object.devices?.length?0:.03)).project(camera3d),r=canvas.getBoundingClientRect();return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2}},
 devicePoint:(id,deviceId)=>{const entry=objects.get(id);if(!entry||!camera3d||!entry.group.visible)return null;let panel=null;entry.group.traverse(o=>{if(o.userData.device?.id===deviceId)panel=o});if(!panel)return null;const p=panel.getWorldPosition(new THREE.Vector3()).project(camera3d),r=canvas.getBoundingClientRect();return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2}},
 worldPoint:(x,y)=>{const p=new THREE.Vector3(x/1000,0,y/1000).project(camera3d),r=canvas.getBoundingClientRect();return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2}},
 pickAt:(x,y)=>hitFromEvent({clientX:x,clientY:y})?.object?.id||null,
 pickDetailsAt:(x,y)=>{const hit=hitFromEvent({clientX:x,clientY:y});return hit?{id:hit.object.id,deviceId:hit.device?.id||null}:null},
};
