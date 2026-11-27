// Import and exercise the public fictional demo using an isolated database and browser.
const {spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dcim-demo-'));
const server=spawn('python',['server.py'],{env:{...process.env,DCIM_DB:path.join(dir,'db'),DCIM_ADMIN_PASSWORD:'test-password',DCIM_PORT:'18958'},stdio:'ignore'});
const browser=spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',['--headless=new','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run','--remote-debugging-port=19232','--remote-allow-origins=*','--user-data-dir='+path.join(dir,'profile'),'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{let ws;try{
 let pages;for(let i=0;i<100;i++){try{pages=await(await fetch('http://127.0.0.1:19232/json')).json();if(pages.some(p=>p.type==='page'))break}catch{}await sleep(200)}
 if(!pages)throw Error('browser did not start');ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
 let serial=0,pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},20000);pending.set(id,m=>{clearTimeout(timer);resolve(m)});ws.send(JSON.stringify({id,method,params}))});
 const run=async expression=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.result.exceptionDetails)throw Error(JSON.stringify(result.result.exceptionDetails));return result.result.result.value};
 const wait=async expression=>{for(let i=0;i<160;i++){if(await run(expression))return;await sleep(100)}throw Error('timeout '+expression)};
 for(let i=0;i<100;i++){try{await fetch('http://127.0.0.1:18958/api/session');break}catch{}await sleep(200)}
 await call('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});await call('Page.navigate',{url:'http://127.0.0.1:18958/'});
 await wait("document.readyState==='complete' && typeof document.querySelector('#loginForm')?.onsubmit==='function' && !!window.scene3d");
 if(!await run("document.querySelector('.brand strong').textContent==='数字机房' && document.title.startsWith('数字机房')"))throw Error('application name is inconsistent');
 await run("document.querySelector('[name=name]').value='admin';document.querySelector('[name=password]').value='test-password';document.querySelector('#loginForm').requestSubmit()");
 await wait("!document.querySelector('#workspace').hidden");await run("document.querySelector('#projectActions summary').click()");
 const root=(await call('DOM.getDocument')).result.root.nodeId;
 const input=(await call('DOM.querySelector',{nodeId:root,selector:'#import'})).result.nodeId;
 await call('DOM.setFileInputFiles',{nodeId:input,files:[path.resolve('examples/demo-project.json')]});
 await wait("project?.name.includes('虚构机房示例') && room?.racks.length===8");
 await run("document.querySelector('#save').click()");await wait("!dirty && project?.version===1");
 await run("selectSpatial(room.racks[0])");await wait("document.querySelectorAll('[data-device-card]').length===6 && !!scene3d.state().renderer");
 await sleep(700);
 if(process.env.DCIM_QA_DEMO_OVERVIEW){const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_DEMO_OVERVIEW,Buffer.from(shot.result.data,'base64'))}
 await run("setViewMode('anchor');focusRackInScene(rack);document.querySelector('#sceneExpand').click();document.querySelector('#closeDetail').click()");await sleep(700);
 await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:800,y:500,deltaX:0,deltaY:120});await sleep(250);
 if(process.env.DCIM_QA_DEMO_ANCHOR){const shot=await call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_DEMO_ANCHOR,Buffer.from(shot.result.data,'base64'))}
 await run("selectSpatial(room.racks[0],{focus:false})");await wait("document.querySelectorAll('.u-index').length===42");
 if(!await run("document.querySelectorAll('.u-index').length===42 && room.coolingUnits.length===2 && room.racks.reduce((n,r)=>n+r.devices.length,0)===48"))throw Error('imported demo content is incomplete');
 console.log('PASS: fictional demo import, persistence, 3D views and rack information');
 }catch(error){console.error(error);process.exitCode=1}finally{ws?.close();browser.kill();server.kill();await sleep(600);try{const root=fs.realpathSync(os.tmpdir()),target=fs.realpathSync(dir);if(path.dirname(target)!==root||!path.basename(target).startsWith('dcim-demo-'))throw Error('Unexpected temporary directory');fs.rmSync(target,{recursive:true,force:true})}catch{}}
})();
