// Isolated browser verification of a fictional reference-system migration.
const {spawn,spawnSync}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dcim-migration-')),db=path.join(dir,'db.sqlite');
const seed=spawnSync('python',['-c',"import sqlite3,sys,json; from migrate_reference import prepare; source=json.load(open('examples/reference-micro-module.json',encoding='utf-8')); project,_=prepare({'data':source,'updatedAt':123},'Synthetic room','DEMO'); b=sqlite3.connect(sys.argv[1]); b.execute('CREATE TABLE projects (id INTEGER PRIMARY KEY,name TEXT,version INTEGER,data TEXT)'); b.execute('INSERT INTO projects VALUES (1,?,1,?)',(project['name'],json.dumps(project['data'],ensure_ascii=False))); b.commit(); room=project['data']['rooms'][0]; print(json.dumps({'version':1,'racks':len(room['racks']),'facilities':len(room.get('facilities',[])),'devices':sum(len(x['devices']) for x in room['racks'])})); b.close()",db],{encoding:'utf8'});
if(seed.status!==0){console.error(seed.stderr);process.exit(1)}
const expected=JSON.parse(seed.stdout);
const server=spawn('python',['server.py'],{env:{...process.env,DCIM_DB:db,DCIM_ADMIN_PASSWORD:'test-password',DCIM_PORT:'18949'},stdio:'ignore'});
const chrome=spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',['--headless=new','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run','--remote-debugging-port=19223','--remote-allow-origins=*','--user-data-dir='+path.join(dir,'profile'),'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{try{
 let pages;for(let i=0;i<80;i++){try{pages=await(await fetch('http://127.0.0.1:19223/json')).json();if(pages.some(p=>p.type==='page'))break}catch{}await sleep(250)}
 const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});let n=0,pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
 const call=(method,params={})=>new Promise(r=>{let id=++n;pending.set(id,r);ws.send(JSON.stringify({id,method,params}))});
 const run=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.result.exceptionDetails)throw Error(JSON.stringify(r.result.exceptionDetails));return r.result.result.value};
 const wait=async s=>{for(let i=0;i<100;i++){if(await run(s))return;await sleep(100)}throw Error('timeout '+s+' body='+await run("document.body?.innerText?.slice(0,1600)"))};
 for(let i=0;i<80;i++){try{await fetch('http://127.0.0.1:18949/api/session');break}catch{}await sleep(200)}
 await call('Emulation.setDeviceMetricsOverride',{width:Number(process.env.DCIM_QA_WIDTH)||1600,height:Number(process.env.DCIM_QA_HEIGHT)||1100,deviceScaleFactor:1,mobile:false});await call('Page.navigate',{url:'http://127.0.0.1:18949/'});
 await wait("document.readyState==='complete' && typeof document.querySelector('#loginForm')?.onsubmit==='function' && !!window.scene3d");await run("document.querySelector('[name=name]').value='admin';document.querySelector('[name=password]').value='test-password';document.querySelector('#loginForm').requestSubmit()");
 await wait("document.querySelector('#summary').textContent.includes('"+expected.devices+" 台设备')");
 await wait("!!window.scene3d && scene3d.state().renderer");
 if(!await run("room.racks.length==="+expected.racks+" && room.facilities.length==="+expected.facilities+" && rack===null && !document.querySelector('.asset-panel') && !document.querySelector('#sceneInspector')"))throw Error('migration counts or default workspace');
 if(!await run("heatEnabled && heatColor({devices:[{power:200}]})!==heatColor({devices:[{power:10000}]})"))throw Error('power color scale');
 if(!await run("(()=>{const rgb=w=>heatColor({devices:[{power:w}]}).match(/\\d+/g).map(Number),cool=rgb(0),warm=rgb(64000);return cool[2]>cool[0]&&warm[0]>warm[2]*2})()"))throw Error('power scale should run from blue to warm red');
 if(!await run("new Set(['server','switch','router','firewall','storage'].map(type=>deviceColor({type}))).size===5 && deviceColor({type:'switch',color:'#123456'})==='#123456'"))throw Error('device type palette or custom color');
 await run("document.querySelector('#heatToggle').click()");
 if(!await run("document.querySelector('#heatLegend').hidden && getComputedStyle(document.querySelector('.facility-legend')).display!=='none'"))throw Error('facility legend should remain when power coloring is off');
 await run("document.querySelector('#heatToggle').click()");
 if(!await run("(()=>{const labels=[...document.querySelectorAll('.overview-rack-label:not([hidden])')],items=[...room.racks,...room.facilities];return labels.length===items.length&&labels.every(e=>items.some(r=>r.id===e.dataset.rackLabel&&r.name===e.textContent))})()"))throw Error('overview should show each rack and facility name');
 for(const [width,height] of [[1280,720],[1366,768],[1920,1080]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await sleep(100);await run("window.scrollTo(0,0);document.querySelector('.center-panel').scrollTop=0");
   try{await wait("(()=>{const c=document.querySelector('#scene').getBoundingClientRect(),p=document.querySelector('.center-panel').getBoundingClientRect(),legend=document.querySelector('.scene-caption').getBoundingClientRect();return c.top>=0&&c.bottom<=innerHeight&&legend.bottom<=p.bottom+1})()")}catch(error){throw Error('overview scene or legend is clipped at '+width+'x'+height+' '+JSON.stringify(await run("(()=>{const c=document.querySelector('#scene'),before=c.style.height;fitLayoutScene();return {before,after:c.style.height,window:[innerWidth,innerHeight,scrollY],scene:c.getBoundingClientRect().toJSON(),panel:document.querySelector('.center-panel').getBoundingClientRect().toJSON(),legend:document.querySelector('.scene-caption').getBoundingClientRect().toJSON()}})()")))}
 }
 await call('Emulation.setDeviceMetricsOverride',{width:Number(process.env.DCIM_QA_WIDTH)||1600,height:Number(process.env.DCIM_QA_HEIGHT)||1100,deviceScaleFactor:1,mobile:false});await sleep(100);
 if(process.env.DCIM_QA_OVERVIEW){await run("window.scrollTo(0,0);document.querySelectorAll('.side-panel,.center-panel').forEach(e=>e.scrollTop=0)");const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_OVERVIEW,Buffer.from(shot.result.data,'base64'))}
 const labelSpot=await run("(()=>{const id=room.racks.find(r=>r.sourceId==='B10').id,e=[...document.querySelectorAll('.overview-rack-label')].find(x=>x.dataset.rackLabel===id),r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");
 await call('Input.dispatchMouseEvent',{type:'mousePressed',x:labelSpot.x,y:labelSpot.y,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:labelSpot.x,y:labelSpot.y,button:'left',buttons:0,clickCount:1});
 if(!await run("rack?.sourceId==='B10' && document.querySelector('.elevation-grid')"))throw Error('overview label should select its rack');
 await run("rack=null;render()");
 await run("document.querySelector('#scene').scrollIntoView({block:'center'})");
 await run("rack=room.racks.find(r=>r.sourceId==='B10');setViewMode('anchor');focusRackInScene(rack);rack=null;drawScene()");
 if(!await run("scene3d.screenPoint(room.facilities.find(f=>f.sourceId==='B19').id)!==null && scene3d.screenPoint(room.facilities.find(f=>f.sourceId==='A19').id)===null"))throw Error('anchor should show only facilities on its own row');
 const spot=await run("(()=>{const id=room.racks.find(r=>r.sourceId==='B10').id,p=scene3d.screenPoint(id),c=document.querySelector('#scene');if(!p)return null;for(let dy=-35;dy<=35;dy+=5)for(let dx=-35;dx<=35;dx+=5){const x=p.x+dx,y=p.y+dy;if(x>=0&&y>=0&&x<innerWidth&&y<innerHeight&&document.elementFromPoint(x,y)===c&&scene3d.pickAt(x,y)===id)return {x,y}}return null})()");
 if(!spot)throw Error('migrated 3D rack hit area');
 await call('Input.dispatchMouseEvent',{type:'mousePressed',x:spot.x,y:spot.y,button:'left',buttons:1,clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:spot.x,y:spot.y,button:'left',buttons:0,clickCount:1});
 if(!await run("rack?.sourceId==='B10' && document.querySelector('.elevation-grid')"))throw Error('migrated 3D rack selection: '+JSON.stringify(await run("({rack:rack?.sourceId,details:!!document.querySelector('.elevation-grid')})"))+' spot='+JSON.stringify(spot));
 for(const [width,height] of [[1280,720],[1366,768],[1920,1080]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await sleep(100);await run('window.scrollTo(0,0);fitRackDetail()');
  if(!await run("(()=>{const d=document.querySelector('#details'),p=d.getBoundingClientRect(),g=document.querySelector('.elevation-grid').getBoundingClientRect();return g.bottom<=p.bottom+1&&document.querySelectorAll('.u-index').length===42&&document.querySelector('.u-index').getBoundingClientRect().height>=8})()"))throw Error('42U full elevation at '+width+'x'+height);
 }
 await call('Emulation.setDeviceMetricsOverride',{width:Number(process.env.DCIM_QA_WIDTH)||1600,height:Number(process.env.DCIM_QA_HEIGHT)||1100,deviceScaleFactor:1,mobile:false});await sleep(100);
 await run("document.querySelector('#search').value='B10';document.querySelector('#search').dispatchEvent(new Event('input'));document.querySelector('[data-search-rack]').click()");
 if(!await run("(()=>{const server=rack.devices.find(d=>d.type==='server'&&!d.color),network=rack.devices.find(d=>d.type==='switch'&&!d.color),legend=document.querySelector('.u-type-legend');if(!server||!network)return true;const cards=[...document.querySelectorAll('[data-device-card]')],a=cards.find(c=>c.dataset.deviceCard===server.id),b=cards.find(c=>c.dataset.deviceCard===network.id);return legend?.textContent.includes('服务器')&&legend.textContent.includes('交换机')&&getComputedStyle(a).backgroundColor!==getComputedStyle(b).backgroundColor})()"))throw Error('U elevation should distinguish and explain device type colors');
 const network=await run("(()=>{let d=rack.devices.find(d=>['switch','router','firewall'].includes(d.type));return d?{id:d.id,type:d.type,name:d.name,height:d.height}:null})()");
 if(!network)throw Error('network fixture absent');
 await run("document.querySelectorAll('[data-elevation-device]').forEach(b=>{if(b.dataset.elevationDevice==="+JSON.stringify(network.id)+")b.click()})");await wait("document.querySelector('#editor').open");
 for(const [width,height] of [[1280,720],[1366,768],[1920,1080]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await sleep(100);
  if(!await run("(()=>{const d=document.querySelector('#editor'),r=d.getBoundingClientRect();return !!document.querySelector('[name=pdu1]')&&d.scrollHeight<=d.clientHeight+1&&r.top>=0&&r.bottom<=innerHeight&&[...document.querySelectorAll('#fields input,#fields select')].filter(e=>e.getClientRects().length).every(e=>{const q=e.getBoundingClientRect();return q.top>=r.top&&q.bottom<=r.bottom})})()"))throw Error('PDU device editor does not fit at '+width+'x'+height);
 }
 await call('Emulation.setDeviceMetricsOverride',{width:Number(process.env.DCIM_QA_WIDTH)||1600,height:Number(process.env.DCIM_QA_HEIGHT)||1100,deviceScaleFactor:1,mobile:false});await sleep(100);
 if(process.env.DCIM_QA_MODAL){const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_MODAL,Buffer.from(shot.result.data,'base64'))}
 if(!await run("!document.querySelector('#editMode') && document.querySelector('#editorTitle').textContent.includes('编辑设备')"))throw Error('network device should edit directly from U view');
 await run("document.querySelector('#editorForm').elements.model.value='UI-TEST-MODEL';document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open");
 if(!await run("rack.devices.find(d=>d.id==="+JSON.stringify(network.id)+").model==='UI-TEST-MODEL' && !document.querySelector('#save').hidden"))throw Error('network device modification');
 const multi=await run("(()=>{let d=rack.devices.find(d=>d.height>1);return d?{id:d.id,height:d.height}:null})()");
 if(multi&&!await run("document.querySelectorAll('[data-device-card]').length===rack.devices.length && [...document.querySelectorAll('[data-device-card]')].find(e=>e.dataset.deviceCard==="+JSON.stringify(multi.id)+").style.gridRow.includes('span "+multi.height+"')"))throw Error('multi-U device grouping');
 await run("document.querySelector('#migrationAlerts [data-issue-rack]').click()");
 if(!await run("rack.sourceId==='B17' && focusedDeviceId && document.querySelector('.u-device.focused') && viewMode==='anchor'"))throw Error('issue device navigation');
 const beforeLinks=await run("JSON.stringify(rack.devices.find(d=>d.id===focusedDeviceId).powerConnections)");
 await run("[...document.querySelectorAll('[data-elevation-device]')].find(b=>b.dataset.elevationDevice===focusedDeviceId).click()");await wait("document.querySelector('#editor').open");
 if(!await run("!document.querySelector('#clearInvalid').hidden && document.querySelector('#editorHint').textContent.includes('保留')"))throw Error('broken wiring not explained');
 await run("document.querySelector('#editorForm').elements.model.value='UI-TEST-PRESERVE';document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open");
 if(!await run("JSON.stringify(rack.devices.find(d=>d.id===focusedDeviceId).powerConnections)==="+JSON.stringify(beforeLinks)))throw Error('invalid source wiring changed');
 if(!await run("!document.querySelector('[data-detail-section=topology]') && document.querySelector('[data-detail-section=pdu]').textContent.includes('本机柜最高功率')"))throw Error('rack PDU formula');
 if(process.env.DCIM_QA_IMAGE){await run("document.querySelector('#scene').scrollIntoView({block:'center'})");const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_IMAGE,Buffer.from(shot.result.data,'base64'))}
 if(process.env.DCIM_QA_EXPANDED){await run("document.querySelector('#sceneExpand').click()");await sleep(150);const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_EXPANDED,Buffer.from(shot.result.data,'base64'));await run("document.querySelector('#sceneExpand').click()");await sleep(100)}
 await run("setViewMode('overview')");
 await run("(()=>{const f=room.facilities.find(x=>x.kind==='powerCabinet');[...document.querySelectorAll('[data-floor-facility]')].find(b=>b.dataset.floorFacility===f.id).click()})()");
 if(!await run("facility.kind==='powerCabinet' && document.querySelector('#details').textContent.includes('断路器')"))throw Error('power facility floor selection');
 await run("(()=>{const f=room.facilities.find(x=>x.kind==='ac');[...document.querySelectorAll('[data-floor-facility]')].find(b=>b.dataset.floorFacility===f.id).click()})()");
 if(!await run("facility.kind==='ac' && document.querySelector('#details').textContent.includes('显热比')"))throw Error('AC facility floor selection');
 await run("document.querySelector('#save').click()");await wait("document.querySelector('#status').textContent.includes('版本 "+(expected.version+1)+"')");
 await call('Page.reload');await wait("performance.getEntriesByType('navigation')[0]?.type==='reload' && typeof room!=='undefined' && document.querySelector('#summary')?.textContent.includes('"+expected.devices+" 台设备')");
 if(!await run("room.racks.flatMap(r=>r.devices).find(d=>d.id==="+JSON.stringify(network.id)+").model==='UI-TEST-MODEL'"))throw Error('network edit persistence');
 await run("document.querySelector('#projectActions summary').click();document.querySelector('#editProject').click();document.querySelector('#deleteDeviceModal').click()");
 await wait("!!document.querySelector('.confirm-dialog[open]')");await run("document.querySelector('.confirm-dialog[open] [data-confirm-accept]').click()");
 await wait("!project && !document.querySelector('#editor').open");
 await run("document.querySelector('#projectActions summary').click();document.querySelector('#projectTrash').click()");
 await wait("!!document.querySelector('[data-restore-project][data-storage=legacy]')");await run("document.querySelector('[data-restore-project][data-storage=legacy]').click()");
 await wait("project?.storage==='legacy' && room?.racks?.length==="+expected.racks);
 if(!await run("project.version==="+(expected.version+1)+" && room.racks.flatMap(r=>r.devices).find(d=>d.id==="+JSON.stringify(network.id)+").model==='UI-TEST-MODEL'"))throw Error('legacy project restore must preserve data and version');
 console.log('PASS: fictional migration, editing, legacy deletion and recovery, wiring and 3D selection');ws.close();

 }catch(e){console.error(e);process.exitCode=1}finally{chrome.kill();server.kill();await sleep(500);try{const root=fs.realpathSync(os.tmpdir()),target=fs.realpathSync(dir);if(path.dirname(target)!==root||!path.basename(target).startsWith('dcim-migration-'))throw Error('Unexpected temporary directory');fs.rmSync(target,{recursive:true,force:true})}catch{}}})();
