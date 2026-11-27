// Full browser acceptance against a temporary project and database.
const {spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dcim-advanced-'));
const server=spawn('python',['server.py'],{env:{...process.env,DCIM_DB:path.join(dir,'db'),DCIM_ADMIN_PASSWORD:'test-password',DCIM_VIEWER_PASSWORD:'test-viewer',DCIM_PORT:'18951'},stdio:'ignore'});
const chrome=spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',['--headless=new','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run','--remote-debugging-port=19225','--remote-allow-origins=*','--user-data-dir='+path.join(dir,'profile'),'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{try{
 let pages;for(let i=0;i<80;i++){try{pages=await(await fetch('http://127.0.0.1:19225/json')).json();if(pages.some(p=>p.type==='page'))break}catch{}await sleep(250)}
 const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});let n=0,pending=new Map();
 ws.onmessage=e=>{const message=JSON.parse(e.data);if(message.id&&pending.has(message.id)){pending.get(message.id)(message);pending.delete(message.id)}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++n,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},20000);pending.set(id,result=>{clearTimeout(timer);resolve(result)});ws.send(JSON.stringify({id,method,params}))});
 const run=async expression=>{let response;try{response=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})}catch(error){throw Error(error.message+' while evaluating '+expression.slice(0,180))}if(response.result.exceptionDetails)throw Error(JSON.stringify(response.result.exceptionDetails));return response.result.result.value};
 const wait=async expression=>{for(let i=0;i<150;i++){if(await run(expression))return;await sleep(100)}throw Error('timeout '+expression+' '+JSON.stringify(await run("({error:document.querySelector('#formError')?.textContent,status:document.querySelector('#status')?.textContent})")))};
 const check=async(expression,message)=>{if(!await run(expression))throw Error(message+' '+JSON.stringify(await run("({selection:[...sceneSelection],selectedUs,selectedDevices:[...selectedDevices],devices:rack?.devices?.map(d=>({name:d.name,id:d.id,start:d.start})),deviceSelectionMode,rack:rack?.name,facility:facility?.name,mode:window.scene3d?.state(),error:document.querySelector('#formError')?.textContent,feedback:document.querySelector('#sceneFeedback')?.textContent})")))};
 const press=async(p,mods=0)=>call('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',buttons:1,clickCount:1,modifiers:mods});
 const move=async(p,mods=0)=>call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y,button:'left',buttons:1,modifiers:mods});
 const release=async(p,mods=0)=>call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',buttons:0,clickCount:1,modifiers:mods});
 const click=async(p,mods=0)=>{await press(p,mods);await release(p,mods)};
 const drag=async(a,b)=>{await press(a);for(let i=1;i<=5;i++)await move({x:a.x+(b.x-a.x)*i/5,y:a.y+(b.y-a.y)*i/5});await release(b)};
 async function create(id,values){await run("document.querySelector('#"+id+"').click()");await wait("document.querySelector('#editor').open");for(const [key,value] of Object.entries(values))await run("document.querySelector('#editorForm').elements["+JSON.stringify(key)+"].value="+JSON.stringify(value));await run("document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open")}
 async function label(name){const p=await run("(()=>{let o=[...room.racks,...room.facilities].find(x=>x.name==="+JSON.stringify(name)+"),e=[...document.querySelectorAll('.overview-rack-label')].find(x=>x.dataset.rackLabel===o.id),r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()");return p}
 async function blankSpot(){return run("(()=>{let c=document.querySelector('#scene'),r=c.getBoundingClientRect();for(let y=r.top+15;y<Math.min(innerHeight,r.bottom)-15;y+=20)for(let x=r.left+15;x<Math.min(innerWidth,r.right)-15;x+=20)if(document.elementFromPoint(x,y)===c&&!scene3d.pickAt(x,y))return{x,y};return null})()")}
 async function targetDelta(from,x,y,dx,dy){return run("(()=>{let a=scene3d.worldPoint("+x+","+y+"),b=scene3d.worldPoint("+(x+dx)+","+(y+dy)+");return {x:"+from.x+"+b.x-a.x,y:"+from.y+"+b.y-a.y}})()")}
 async function uPoint(u,deviceId=null){return run("(()=>{let i=document.querySelector('[data-u-index=\""+u+"\"]'),d=document.querySelector('#details'),a=i.getBoundingClientRect(),bounds=d.getBoundingClientRect(),top=bounds.top+8;if(a.top<top||a.bottom>bounds.bottom-5){d.scrollTop+=a.top-top-(bounds.bottom-top-a.height)/2;a=i.getBoundingClientRect()}let e="+(deviceId?"[...document.querySelectorAll('[data-elevation-device]')].find(x=>x.dataset.elevationDevice==="+JSON.stringify(deviceId)+")":"document.querySelector('[data-free-u=\""+u+"\"]')")+",b=e.getBoundingClientRect();return {x:b.left+b.width/2,y:(a.top+a.bottom)/2}})()")}
 for(let i=0;i<80;i++){try{await fetch('http://127.0.0.1:18951/api/session');break}catch{}await sleep(250)}
 await call('Emulation.setDeviceMetricsOverride',{width:1600,height:1100,deviceScaleFactor:1,mobile:false});await call('Page.navigate',{url:'http://127.0.0.1:18951/'});
 await wait("document.readyState==='complete' && typeof document.querySelector('#loginForm')?.onsubmit==='function' && !!window.scene3d");await run("document.querySelector('[name=name]').value='admin';document.querySelector('[name=password]').value='test-password';document.querySelector('#loginForm').requestSubmit()");await wait("!document.querySelector('#workspace').hidden");
 await run("window.notifyUser=message=>{window.lastTestAlert=String(message)};window.originalConfirmAction=window.confirmAction;window.confirmAction=async()=>true");
 await create('newProject',{name:'Advanced'});await create('startRoom',{name:'Room',width:12000,depth:8000,height:3000});
 await create('startRack',{name:'Rack A',x:1000,y:1000});await create('newRack',{name:'Rack B',x:1600,y:1000});
 await create('newRack',{name:'Rack C',x:5000,y:3700});await create('newFacility',{name:'AC A',kind:1,x:2200,y:1000});await create('newFacility',{name:'Power A',kind:2,x:2800,y:1000});
 await run("document.querySelector('#save').click()");await wait("document.querySelector('#status').textContent.includes('版本 1')");
 await run("document.querySelector('#scene').scrollIntoView({block:'center'});document.querySelector('#resetScene').click()");await sleep(100);
 await check("(()=>{const p=[scene3d.worldPoint(0,0),scene3d.worldPoint(room.width,0),scene3d.worldPoint(room.width,room.depth),scene3d.worldPoint(0,room.depth)],v=(a,b)=>[p[b].x-p[a].x,p[b].y-p[a].y],cross=(a,b)=>a[0]*b[1]-a[1]*b[0];return Math.abs(cross(v(0,1),v(3,2)))<.001&&Math.abs(cross(v(0,3),v(1,2)))<.001})()",'oblique room boundary should project with parallel opposite edges');
 await run("document.querySelector('#topView').click()");await sleep(100);
 await check("(()=>{const p=[scene3d.worldPoint(0,0),scene3d.worldPoint(room.width,0),scene3d.worldPoint(room.width,room.depth),scene3d.worldPoint(0,room.depth)],v=(a,b)=>[p[b].x-p[a].x,p[b].y-p[a].y],cross=(a,b)=>a[0]*b[1]-a[1]*b[0];return Math.abs(cross(v(0,1),v(3,2)))<.001&&Math.abs(cross(v(0,3),v(1,2)))<.001})()",'room boundary should project with parallel opposite edges');
 await click(await label('Rack A'));let empty=await blankSpot();if(!empty)throw Error('no blank canvas location');await click(empty);await check("sceneSelection.size===0&&!rack&&!facility",'clicking empty scene should clear the selection');
 await check("getComputedStyle(document.querySelector('#details')).display==='none' && document.querySelector('#scene').getBoundingClientRect().width>innerWidth*.85",'overview should use the full width until an object is selected');
 await run("document.querySelector('#sceneExpand').click()");await sleep(150);
 await check("(()=>{const l=document.querySelector('.layout').getBoundingClientRect(),h=document.querySelector('.app-header').getBoundingClientRect(),c=document.querySelector('#scene').getBoundingClientRect();return Math.abs(l.top-h.bottom)<2 && Math.abs(c.top-h.bottom)<2 && Math.abs(c.bottom-innerHeight)<2 && getComputedStyle(document.querySelector('#details')).display==='none' && getComputedStyle(document.querySelector('.scene-heading')).display==='none' && getComputedStyle(document.querySelector('.scene-caption')).display==='none' && !!document.querySelector('.scene-tools .view-tabs') && c.width>innerWidth*.9})()",'expanded mode should show only the full scene and floating controls');
 await click(await label('Rack A'));await check("rack?.name==='Rack A' && getComputedStyle(document.querySelector('#details')).display!=='none'",'selecting a rack should reveal details in expanded mode');
 empty=await blankSpot();await click(empty);await check("sceneSelection.size===0 && getComputedStyle(document.querySelector('#details')).display==='none'",'clearing selection should hide expanded details');
 await run("document.querySelector('#sceneExpand').click();document.querySelector('#scene').scrollIntoView({block:'center'})");await sleep(150);empty=await blankSpot();
 const beforeLabel=await run("parseFloat(getComputedStyle([...document.querySelectorAll('.overview-rack-label')].find(e=>e.textContent==='Rack A')).fontSize)"),wheelPoint=await label('Rack A');
 await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:wheelPoint.x,y:wheelPoint.y,deltaX:0,deltaY:-120});await sleep(100);
 await check("parseFloat(getComputedStyle([...document.querySelectorAll('.overview-rack-label')].find(e=>e.textContent==='Rack A')).fontSize)>"+beforeLabel,'overview labels should zoom with the objects even when the wheel is over a label');
 await click(await label('Rack A'));await check("rack?.name==='Rack A'",'a zoomed label should still select its own object');
 await run("document.querySelector('#resetScene').click();document.querySelector('#topView').click()");await sleep(100);empty=await blankSpot();
 await run("document.querySelector('#editScene').click()");await click(await label('Rack A'));
 const boxPoint=await run("scene3d.screenPoint(room.racks.find(r=>r.name==='Rack C').id)");
 await press({x:boxPoint.x-4,y:boxPoint.y-4},8);await move({x:boxPoint.x+4,y:boxPoint.y+4},8);await release({x:boxPoint.x+4,y:boxPoint.y+4},8);
 await check("sceneSelection.has(room.racks.find(r=>r.name==='Rack A').id) && sceneSelection.has(room.racks.find(r=>r.name==='Rack C').id)",'shift marquee should add objects to the selection');await click(empty);
 await click(await label('Rack A'));await click(await label('Rack B'),2);await click(await label('AC A'),2);
 await check("sceneSelection.size===3 && facility?.name==='AC A' && document.querySelector('#details').textContent.includes('AC A')",'Ctrl clicks should combine racks and facilities and focus the last target');
 await run("document.querySelector('#editScene').click();document.querySelector('#createModule').click()");await wait("document.querySelector('#editor').open");
 await run("document.querySelector('#editorForm').elements.name.value='Module Alpha';document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open");
 await check("room.microModules.length===1 && room.microModules[0].memberIds.length===3 && selectedModuleId===room.microModules[0].id",'micro-module membership');
 await click(await label('AC A'));await check("sceneSelection.size===3 && facility?.name==='AC A' && scene3d.focusVisible(facility.id)",'clicking any grouped facility should select the entire module and highlight its focus');
 await click(await label('Rack C'),2);await run("document.querySelector('#addToModule').click()");await wait("document.querySelector('#editor').open");await run("document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open");
 await check("room.microModules[0].memberIds.length===4",'add selected members to a micro-module');
 await click(await label('Rack C'));await check("sceneSelection.size===4 && rack?.name==='Rack C' && scene3d.focusVisible(rack.id)",'clicking a module member should focus it and select the whole module');
 await run("document.querySelector('#removeFromModule').click()");await check("room.microModules[0].memberIds.length===3 && room.racks.some(r=>r.name==='Rack C') && !room.microModules[0].memberIds.includes(rack.id)",'remove only the focused member without deleting it');
 await run("(()=>{const s=document.querySelector('#modulePicker');s.value=room.microModules[0].id;s.dispatchEvent(new Event('change'))})()");await check("sceneSelection.size===3&&!!selectedModuleId",'select an existing micro-module');
 for(const [width,height] of [[1280,720],[1366,768],[1920,1080]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await sleep(150);await run("window.scrollTo(0,0);document.querySelector('.center-panel').scrollTop=0;fitLayoutScene()");await sleep(50);
  await check("(()=>{const c=document.querySelector('#scene').getBoundingClientRect(),legend=document.querySelector('.scene-caption').getBoundingClientRect();return c.top>=0&&legend.bottom<=innerHeight})()",'layout scene and legend should fit at '+width+'x'+height);
  if(width===1280&&process.env.DCIM_QA_LAYOUT){const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_LAYOUT,Buffer.from(shot.result.data,'base64'))}
 }
 await call('Emulation.setDeviceMetricsOverride',{width:1600,height:1100,deviceScaleFactor:1,mobile:false});await sleep(150);
 await run("document.querySelector('#scene').scrollIntoView({block:'center'})");await click(await blankSpot());await check("sceneSelection.size===0",'clear the selection before starting a grouped drag');await sleep(150);
 let from=await label('Rack A'),to=await targetDelta(from,1300,1500,1000,2000);await drag(from,to);
 await check("(()=>{const a=room.racks.find(x=>x.name==='Rack A'),b=room.racks.find(x=>x.name==='Rack B'),f=room.facilities.find(x=>x.name==='AC A');return a.x===2000&&a.y===3000&&b.x===2600&&b.y===3000&&f.x===3200&&f.y===3000&&sceneSelection.size===3})()",'group drag should preserve relative positions');
 from=await label('Rack A');to=await targetDelta(from,2300,3500,800,-2000);await drag(from,to);
 await check("room.racks.find(x=>x.name==='Rack A').x===2000 && document.querySelector('#sceneFeedback').textContent.includes('重叠')",'a collision must reject the whole group move');
 await check("scene3d.state().axisVisible && !document.querySelector('#snapGrid') && !document.querySelector('#alignSelection')",'layout editing should show axes while keeping fixed snapping and removing alignment controls');
 await click(await label('Rack C'),2);await check("sceneSelection.size===4",'add a separate rack to selection');
 await run("document.querySelector('#save').click()");await wait("document.querySelector('#status').textContent.includes('版本 2')");
 await run("(()=>{const s=document.querySelector('#modulePicker');s.value=room.microModules[0].id;s.dispatchEvent(new Event('change'));document.querySelector('#renameModule').click()})()");await wait("document.querySelector('#editor').open");
 await run("document.querySelector('#editorForm').elements.name.value='Renamed module';document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open");await run("document.querySelector('#dissolveModule').click()");
 await check("room.microModules.length===0 && room.racks.length===3 && room.facilities.length===2",'dissolving a module should retain its members');
 await run("document.querySelector('#undoChange').click();document.querySelector('#undoChange').click()");await check("room.microModules.length===1 && room.microModules[0].name==='Module Alpha' && !dirty",'undo should restore the saved module');
 await run("document.querySelector('#openCatalog').click();document.querySelector('[data-catalog-tab=types]').click();document.querySelector('#catalogAdd').click()");await wait("document.querySelector('#editor').open");
 await run("document.querySelector('#editorForm').elements.name.value='Accelerator';document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open");
 await check("project.data.customDeviceTypes?.length===1 && deviceTypeName(project.data.customDeviceTypes[0].id)==='Accelerator'",'custom device type creation');
 await run("document.querySelector('#catalogAdd').click()");await wait("document.querySelector('#editor').open");await run("(()=>{const f=document.querySelector('#editorForm');f.elements.name.value='Too similar';f.elements.color.value='#2466ad';f.requestSubmit()})()");
 await check("document.querySelector('#editor').open && document.querySelector('#formError').textContent.includes('相近')",'custom types must reject indistinguishable colors');await run("document.querySelector('#cancel').click()");await wait("!document.querySelector('#editor').open");
 await run("document.querySelector('#closeCatalog').click();document.querySelector('#search').value='Rack A';document.querySelector('#search').dispatchEvent(new Event('input'));document.querySelector('[data-search-rack]').click();document.querySelector('[data-free-u=\"10\"]').click();document.querySelector('#addFromSelection').click()");
 await wait("document.querySelector('#editor').open");
 await run("(()=>{const f=document.querySelector('#editorForm');f.elements.name.value='Accelerator A';f.elements.typeChoice.value=[...f.elements.typeChoice.options].find(o=>o.textContent==='Accelerator').value;f.elements.height.value='2';f.elements.power.value='500';f.elements.vendor.value='Vendor';f.elements.model.value='Model A';f.elements.serialNumber.value='SERIAL-A';f.elements.ipText.value='192.0.2.1';document.querySelector('#saveDeviceModel').click();document.querySelector('#deviceModelName').value='Accelerator model';f.requestSubmit()})()");await wait("!document.querySelector('#editor').open");
 await check("project.data.deviceModels.length===1 && !('serialNumber' in project.data.deviceModels[0]) && !('ipAddresses' in project.data.deviceModels[0])",'saved model must omit individual identity');
 await check("document.querySelector('#details .power-inline').textContent.includes('0.5 kW') && document.querySelector('#details .power-inline').textContent.includes('4.4 kW')",'rack should display planned load against the default redundant single-path capacity');
 await run("window.testOriginalPower=rack.devices[0].power;window.testRoomCapacity=room.powerCapacity;rack.devices[0].power=3600;render()");
 await check("!!document.querySelector('#details .power-warning')",'rack load above 80% should be yellow');
 await run("rack.devices[0].power=4500;room.powerCapacity=4000;render()");
 await check("!!document.querySelector('#details .power-danger') && !!document.querySelector('#roomMetrics [data-room-metric=power] .power-danger')",'rack and room overload should be red');
 await run("rack.devices[0].power=window.testOriginalPower;room.powerCapacity=window.testRoomCapacity;render()");
 await run("document.querySelector('[data-free-u=\"20\"]').click();document.querySelector('#addFromSelection').click()");await wait("document.querySelector('#editor').open");
 await run("(()=>{const s=document.querySelector('[name=templateChoice]');s.value=project.data.deviceModels[0].id;s.dispatchEvent(new Event('change'))})()");
 await check("(()=>{let f=document.querySelector('#editorForm');return f.elements.height.value==='2' && f.elements.power.value==='500' && !f.elements.serialNumber.value && !f.elements.ipText.value})()",'model selection should fill specifications only');
 await run("document.querySelector('#editorForm').elements.name.value='Accelerator B';document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open");
 await check("(()=>{const d=[...document.querySelectorAll('[data-device-card]')].find(x=>x.textContent.includes('Accelerator A'));return d.textContent.includes('Accelerator')&&d.textContent.includes('500 W')})()",'device name, type and power should be shown by default');
 for(const [width,height] of [[1280,720],[1366,768],[1920,1080],[390,844]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await sleep(120);await run("window.scrollTo(0,0);document.querySelector('#details').scrollTop=0;fitRackDetail()");await sleep(50);
  await check("(()=>{const d=document.querySelector('#details').getBoundingClientRect(),g=document.querySelector('.elevation-grid').getBoundingClientRect(),first=document.querySelector('.u-index').getBoundingClientRect();return g.top>=d.top&&g.bottom<=d.bottom+1&&first.height>=8&&document.querySelectorAll('.u-index').length===rack.u})()",'complete rack elevation should fit without scrolling at '+width+'x'+height);
 }
 await call('Emulation.setDeviceMetricsOverride',{width:1600,height:1100,deviceScaleFactor:1,mobile:false});await sleep(100);await run("document.querySelector('#details').scrollTop=0;fitRackDetail()");
 await check("document.querySelector('#details').getBoundingClientRect().width>500 && getComputedStyle(document.querySelector('.u-index.is-occupied')).backgroundColor!==getComputedStyle(document.querySelector('.u-index.is-free')).backgroundColor",'larger rack detail should distinguish occupied and empty U indices');
 const originalGridHeight=await run("document.querySelector('.elevation-grid').getBoundingClientRect().height");
 await run("document.querySelector('[data-detail-section=uFields]').open=true;document.querySelector('[data-u-field=model]').click()");
 await check("[...document.querySelectorAll('[data-device-card]')].find(x=>x.textContent.includes('Accelerator A')).textContent.includes('型号 Model A')",'chosen device fields should appear in the U view');
 await sleep(100);await check("Math.abs(document.querySelector('.elevation-grid').getBoundingClientRect().height-"+originalGridHeight+")<1 && document.querySelector('.u-extra-details').textContent.includes('型号 Model A')",'adding fields should preserve the rack size and provide a scrollable full-field list');
 await run("document.querySelector('.u-extra-details').scrollIntoView({block:'nearest'})");await check("document.querySelector('#details').scrollTop>0",'additional device fields should be reachable by scrolling');
 if(process.env.DCIM_QA_EXTRAS){const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_EXTRAS,Buffer.from(shot.result.data,'base64'))}
 await run("document.querySelector('[data-u-field=power]').click()");
 await check("!([...document.querySelectorAll('[data-device-card]')].find(x=>x.textContent.includes('Accelerator A')).textContent.includes('500 W')) && JSON.parse(localStorage.getItem('dcim-u-visible-fields')).includes('model')",'optional fields should be switchable and persist as a browser preference');
 await run("document.querySelector('[data-u-field=power]').click();document.querySelector('[data-u-field=model]').click();document.querySelector('[data-detail-section=uFields]').open=false");
 const hoverId=await run("rack.devices.find(d=>d.name==='Accelerator A').id"),hoverPoint=await uPoint(10,hoverId);
 await sleep(100);
 await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:hoverPoint.x,y:hoverPoint.y,button:'none',buttons:0});await sleep(60);
 await check("!document.querySelector('#uDevicePopover').hidden && document.querySelector('#uDevicePopover').textContent.includes('SERIAL-A') && document.querySelector('#uDevicePopover').textContent.includes('192.0.2.1')",'hovering over a device should reveal its full details');
 await run("document.querySelector('#details').scrollTop=0");const autoStart=await uPoint(36),autoEdge=await run("(()=>{const r=document.querySelector('#details').getBoundingClientRect();return {x:"+autoStart.x+",y:r.bottom-4}})()");
 await press(autoStart);await move(autoEdge);await sleep(400);await check("document.querySelector('#details').scrollTop>0 && document.querySelectorAll('.u-live-selected,.u-live-invalid').length>5",'dragging near the edge should scroll through long U elevations');await release(autoEdge);await run("document.querySelector('#clearUSelection').click()");
 const rangeStart=await uPoint(9),rangeEnd=await uPoint(12);await press(rangeStart);await move(rangeEnd);
 await check("document.querySelectorAll('.u-live-invalid').length>=4",'a range crossing a device should be red while dragging');await release(rangeEnd);
 await check("document.querySelectorAll('.u-invalid-selected').length>=4 && !!document.querySelector('.u-invalid-range') && document.querySelector('#addFromSelection').disabled && document.querySelector('#clearUSelection').textContent==='取消选择'",'a conflicting U range should remain red after release');
 await run("document.querySelector('#clearUSelection').click()");
 await run("setViewMode('anchor');focusRackInScene(rack);document.querySelector('#scene').scrollIntoView({block:'center'})");await sleep(100);
 await run("document.querySelector('#sceneExpand').click()");await sleep(150);
 await check("(()=>{const p=scene3d.namePoint(rack.id),t=document.querySelector('.scene-tools').getBoundingClientRect();return p&&p.top>=t.bottom-2})()",'expanded anchor rack names should remain below the floating controls');
 if(process.env.DCIM_QA_EXPANDED_ANCHOR){const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_EXPANDED_ANCHOR,Buffer.from(shot.result.data,'base64'))}
 await run("document.querySelector('#sceneExpand').click()");await sleep(150);
 const clickedDevice=await run("rack.devices.find(d=>d.name==='Accelerator A').id"),deviceSpot=await run("scene3d.devicePoint(rack.id,"+JSON.stringify(clickedDevice)+")");
 await check("scene3d.hasURail(rack.id)",'anchor racks should include a U-number rail');
 await check("JSON.stringify(scene3d.uRailSample(rack.id,10))!==JSON.stringify(scene3d.uRailSample(rack.id,1))",'anchor U numbers should have different occupied and empty backgrounds');
 await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:deviceSpot.x,y:deviceSpot.y,deltaX:0,deltaY:-120});await sleep(100);
 const zoomedDeviceSpot=await run("scene3d.devicePoint(rack.id,"+JSON.stringify(clickedDevice)+")");
 await check("scene3d.pickDetailsAt("+zoomedDeviceSpot.x+","+zoomedDeviceSpot.y+")?.deviceId==="+JSON.stringify(clickedDevice),'device labels and picking should stay attached after zoom');
 await click(zoomedDeviceSpot);await check("rack?.name==='Rack A' && focusedDeviceId==="+JSON.stringify(clickedDevice)+" && !document.querySelector('#editor').open",'clicking a 3D device should focus its exact U position');
 await run("setViewMode('overview')");
 await run("document.querySelector('#addDevice').click();document.querySelector('#batchAdd').click()");await wait("document.querySelector('#editor').open");
 await run("(()=>{const f=document.querySelector('#editorForm'),s=f.elements.templateChoice;s.value=project.data.deviceModels[0].id;s.dispatchEvent(new Event('change'));f.elements.name.value='Bulk';f.elements.count.value='2';f.elements.start.value='25';f.requestSubmit()})()");await wait("!document.querySelector('#editor').open");
 await check("rack.devices.filter(d=>d.name.startsWith('Bulk-')).length===2 && rack.devices.find(d=>d.name==='Bulk-01').height===2",'batch installation from a saved model');
 await run("document.querySelector('#uSelectMode').click();[...document.querySelectorAll('[data-elevation-device]')].filter(e=>e.querySelector('strong')?.textContent.startsWith('Accelerator')).forEach(e=>e.click())");
 await check("selectedDevices.size===2 && !!document.querySelector('#batchCopy') && !!document.querySelector('#batchMove') && !!document.querySelector('#batchDelete')",'selected-device operations');

 for(const [width,height] of [[1280,720],[1366,768],[1920,1080]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await sleep(100);await run('window.scrollTo(0,0);fitRackDetail()');
  await check("(()=>{const d=document.querySelector('#details'),g=document.querySelector('.elevation-grid');return document.querySelectorAll('.u-index').length===rack.u&&g.getBoundingClientRect().height>=180&&g.getBoundingClientRect().height<=d.clientHeight})()",'selected-device actions should retain a fixed rack size at '+width+'x'+height);
  await run("document.querySelector('#details').scrollTop=400");await check("(()=>{const p=document.querySelector('#details').getBoundingClientRect(),h=document.querySelector('.rack-detail-toolbar').getBoundingClientRect();return h.top<p.top && getComputedStyle(document.querySelector('.rack-detail-toolbar')).position==='static'})()",'rack heading should scroll together with the U diagram');
  if(width===1280&&process.env.DCIM_QA_U){const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_U,Buffer.from(shot.result.data,'base64'))}
 }
 await call('Emulation.setDeviceMetricsOverride',{width:1600,height:1100,deviceScaleFactor:1,mobile:false});await sleep(100);
 const firstId=await run("rack.devices.find(d=>d.name==='Accelerator A').id"),p10=await uPoint(10,firstId),p12=await uPoint(12);
 await press(p10);await move(p12);
 await check("document.querySelectorAll('.u-drag-ghost').length===2 && rack.devices.find(d=>d.name==='Accelerator A').start===10",'device dragging must preview before commit');
 await release(p12);await check("rack.devices.find(d=>d.name==='Accelerator A').start===12 && rack.devices.find(d=>d.name==='Accelerator B').start===22",'multi-device drag should preserve spacing');
 const p12selected=await uPoint(12,firstId),p15=await uPoint(15);await press(p12selected);await move(p15);
 await check("!!document.querySelector('.u-drag-ghost.invalid')",'occupied U target should show an invalid preview');await release(p15);
 await check("rack.devices.find(d=>d.name==='Accelerator A').start===12 && rack.devices.find(d=>d.name==='Accelerator B').start===22",'a conflicting device drag must not partially move devices');
 await run("document.querySelector('#undoChange').click()");await check("rack.devices.find(d=>d.name==='Accelerator A').start===10",'undo should restore the previous U positions');
 await run("document.querySelector('#redoChange').click()");await check("rack.devices.find(d=>d.name==='Accelerator A').start===12",'redo should restore the U move');
 const p30=await uPoint(30),p36=await uPoint(36);await press(p30);await move(p36);await release(p36);
 await check("selectedUs.length===7 && document.querySelector('.u-selection span').textContent.includes('…') && !document.querySelector('.u-selection span').textContent.includes('U35')",'long U selections should show only five positions and an ellipsis');await run("document.querySelector('#clearUSelection').click()");
 const p32=await uPoint(32),p34=await uPoint(34);await press(p32);await move(p34);
 await check("document.querySelectorAll('.u-live-selected').length>=3 && !document.querySelector('#uDragStatus').hidden",'empty U drag should highlight during movement');await release(p34);
 await check("selectedUs.length===3&&selectedUs.includes(32)&&selectedUs.includes(34)",'empty U drag selection');await sleep(50);
 await run("document.querySelector('#uSelectMode').click();[...document.querySelectorAll('[data-elevation-device]')].filter(e=>e.querySelector('strong')?.textContent.startsWith('Accelerator')).forEach(e=>e.click())");
 await check("selectedDevices.size===2",'select devices before same-rack copy');await run("document.querySelector('#batchCopy').click()");await wait("document.querySelector('#editor').open");
 await run("document.querySelector('#editorForm').elements.conflict.value='2';document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open");
 await check("(()=>{const original=rack.devices.find(d=>d.id==="+JSON.stringify(firstId)+"),copy=rack.devices.find(d=>d.name===original.name&&d.id!==original.id);return !!copy&&copy.serialNumber===''&&copy.ipAddresses.length===0&&copy.powerConnections.length===0&&original.serialNumber==='SERIAL-A'})()",'same-rack copying should not duplicate unique identities or connections');
 await run("document.querySelector('#uSelectMode').click();document.querySelector('details[data-detail-section=pdu]').open=true");
 await run("document.querySelector('#addPdu').click()");await wait("document.querySelector('#editor').open");await check("document.querySelector('#editorForm').elements.voltage.value==='220' && document.querySelector('#editorForm').elements.current.value==='20'",'new PDU defaults should be 220 V and 20 A');await run("document.querySelector('#cancel').click()");
 await create('addPdu',{name:'PDU-L',side:1,phase:1,voltage:220,current:32,socketCount:24});
 await run("document.querySelector('#addPdu').scrollIntoView({block:'nearest'})");
 await check("(()=>{const p=document.querySelector('#details').getBoundingClientRect(),e=document.querySelector('#addPdu').getBoundingClientRect();return e.top>=p.top&&e.bottom<=p.bottom})()",'PDU controls should be reachable in the same full-height scrolling panel');
 await run("[...document.querySelectorAll('[data-elevation-device]')].find(e=>e.dataset.elevationDevice==="+JSON.stringify(firstId)+").click()");await wait("document.querySelector('#editor').open");
 await run("(()=>{const f=document.querySelector('#editorForm');f.elements.pdu1.value='2';f.elements.socket1.value='1';f.requestSubmit()})()");await wait("!document.querySelector('#editor').open");
 await run("document.querySelector('#uSelectMode').click();[...document.querySelectorAll('[data-elevation-device]')].find(e=>e.dataset.elevationDevice==="+JSON.stringify(firstId)+").click();document.querySelector('#batchMove').click()");await wait("document.querySelector('#editor').open");
 await run("document.querySelector('#editorForm').requestSubmit()");await check("document.querySelector('#editor').open && document.querySelector('#formError').textContent.includes('PDU')",'moving a wired device should require explicit disconnection');
 await run("window.confirmAction=window.originalConfirmAction;document.querySelector('#editorForm').elements.disconnect.value='2';document.querySelector('#editorForm').requestSubmit()");await wait("!!document.querySelector('.confirm-dialog[open]')");await check("document.querySelector('.confirm-dialog[open]').textContent.includes('解除') && document.querySelector('#editor').open",'migration should explain the wiring impact in a confirmation above the form');
 await run("document.querySelector('.confirm-dialog[open] [data-confirm-cancel]').click()");await wait("document.querySelector('#editor').open && document.querySelector('#formError').textContent.includes('已取消迁移')");await check("room.racks.find(r=>r.name==='Rack A').devices.some(d=>d.id==="+JSON.stringify(firstId)+" && d.powerConnections.length===1)",'cancelling migration should keep the original device and wiring');
 await run("document.querySelector('#editorForm').requestSubmit()");await wait("!!document.querySelector('.confirm-dialog[open]')");await run("document.querySelector('.confirm-dialog[open] [data-confirm-accept]').click()");await wait("!document.querySelector('#editor').open");
 await check("rack.name==='Rack B' && rack.devices.some(d=>d.id==="+JSON.stringify(firstId)+" && d.powerConnections.length===0)",'explicit PDU disconnection should allow moving the original device');
 await run("window.confirmAction=async()=>true;document.querySelector('#revertChanges').click()");
 await check("!dirty && !(project.data.customDeviceTypes||[]).length && !(project.data.deviceModels||[]).length && room.microModules.length===1 && room.racks.find(r=>r.name==='Rack A').devices.length===0",'cancel modifications should restore the last successful save');
 await call('Page.reload');await wait("performance.getEntriesByType('navigation')[0]?.type==='reload' && typeof room!=='undefined' && room?.microModules?.length===1");
 await check("room.racks.find(r=>r.name==='Rack A').x===2000 && room.facilities.find(f=>f.name==='AC A').y===3000",'saved module and positions should persist');
 console.log('PASS: expanded scene, zoom, grouped selection and dragging, power alerts, configurable U details, models, batch operations and undo');ws.close();
 }catch(error){console.error(error);process.exitCode=1}finally{chrome.kill();server.kill();await sleep(500);try{const root=fs.realpathSync(os.tmpdir()),target=fs.realpathSync(dir);if(path.dirname(target)!==root||!path.basename(target).startsWith('dcim-advanced-'))throw Error('Unexpected temporary directory');fs.rmSync(target,{recursive:true,force:true})}catch{}}
})();
