// Two isolated browser profiles exercise local projects, shared projects and lock recovery.
const {spawn,spawnSync}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dcim-cloud-')),db=path.join(dir,'db.sqlite');
const server=spawn('python',['server.py'],{env:{...process.env,DCIM_DB:db,DCIM_ADMIN_PASSWORD:'test-password',DCIM_VIEWER_PASSWORD:'test-viewer',DCIM_PORT:'18953',DCIM_LEASE_SECONDS:'15'},stdio:'ignore'});
const edge='C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browsers=[19227,19228].map((port,index)=>spawn(edge,['--headless=new','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run','--remote-debugging-port='+port,'--remote-allow-origins=*','--user-data-dir='+path.join(dir,'profile'+index),'about:blank'],{stdio:'ignore'}));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function client(port,url){
 let pages;for(let i=0;i<100;i++){try{pages=await(await fetch('http://127.0.0.1:'+port+'/json')).json();if(pages.some(p=>p.type==='page'))break}catch{}await sleep(200)}
 if(!pages)throw Error('browser did not start');const ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
 let serial=0,pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},20000);pending.set(id,m=>{clearTimeout(timer);resolve(m)});ws.send(JSON.stringify({id,method,params}))});
 const run=async expression=>{let r;try{r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})}catch(error){throw Error(error.message+' while evaluating '+expression)}if(r.result.exceptionDetails)throw Error(JSON.stringify(r.result.exceptionDetails));return r.result.result.value};
 const state=()=>run("({user:sessionUser,role,project:project&&{id:project.id,name:project.name,storage:project.storage,version:project.version,lock:project.lock},room:room?.name,dirty,cloudOffline,message:document.querySelector('#sharingStatus')?.textContent,error:document.querySelector('#formError')?.textContent})");
 const wait=async expression=>{for(let i=0;i<250;i++){if(await run(expression))return;await sleep(120)}throw Error('timeout '+expression+' '+JSON.stringify(await state()))};
 const check=async(expression,message)=>{if(!await run(expression))throw Error(message+' '+JSON.stringify(await state()))};
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await call('Page.navigate',{url});
 await wait("document.readyState==='complete' && typeof document.querySelector('#loginForm')?.onsubmit==='function' && !!window.scene3d");
 return {ws,call,run,wait,check,state};
}
async function login(c,user,password){await c.run("document.querySelector('[name=name]').value="+JSON.stringify(user)+";document.querySelector('[name=password]').value="+JSON.stringify(password)+";document.querySelector('#loginForm').requestSubmit()");await c.wait("!document.querySelector('#workspace').hidden && sessionUser==="+JSON.stringify(user))}
async function edit(c,selector,values){await c.run("document.querySelector("+JSON.stringify(selector)+").click()");await c.wait("document.querySelector('#editor').open");for(const [key,value] of Object.entries(values))await c.run("document.querySelector('#editorForm').elements["+JSON.stringify(key)+"].value="+JSON.stringify(value));await c.run("document.querySelector('#editorForm').requestSubmit()");await c.wait("!document.querySelector('#editor').open")}
async function selectCloud(c){await c.wait("[...document.querySelector('#projects').options].some(o=>o.textContent.includes('[云端]'))");await c.run("(()=>{const s=document.querySelector('#projects'),o=[...s.options].find(o=>o.textContent.includes('[云端]'));s.value=o.value;s.dispatchEvent(new Event('change'))})()");await c.wait("project?.storage==='cloud' && !cloudBusy")}
(async()=>{let a,b;try{
 for(let i=0;i<100;i++){try{await fetch('http://127.0.0.1:18953/api/session');break}catch{}await sleep(200)}
 a=await client(19227,'http://127.0.0.1:18953/');b=await client(19228,'http://localhost:18953/');
 await login(a,'admin','test-password');
 await a.run("document.querySelector('#manageUsers').click()");await a.wait("!!document.querySelector('#newUserForm')");
 await a.run("(()=>{const f=document.querySelector('#newUserForm');f.elements.name.value='colleague';f.elements.password.value='colleague-pass';f.elements.role.value='editor';f.requestSubmit()})()");await a.wait("document.querySelector('.cloud-user-list').textContent.includes('colleague')");await a.run("document.querySelector('#newUserForm').closest('dialog').querySelector('[data-close]').click()");
 await edit(a,'#newProject',{name:'Owner Local'});await edit(a,'#startRoom',{name:'Cloud Room',width:8000,depth:5000,height:3000});await edit(a,'#startRack',{name:'Rack A',x:0,y:0});
 await a.run("document.querySelector('#save').click()");await a.wait("!dirty && project?.storage==='local' && project.version===1");
 await a.check("document.querySelector('#projectScope').textContent==='本地项目' && document.querySelector('#sharingStatus').textContent.includes('已保存到当前浏览器')",'local project status should explain where it is saved');
 await a.call('Page.reload');await a.wait("!document.querySelector('#workspace').hidden && project?.storage==='local' && room?.name==='Cloud Room'");
 await login(b,'colleague','colleague-pass');await b.check("!projects.some(p=>p.name==='Owner Local')",'another browser must not see the owner local project');
 await edit(b,'#newProject',{name:'Colleague Local'});await edit(b,'#startRoom',{name:'Private Room',width:6000,depth:4000,height:3000});await b.run("document.querySelector('#save').click()");await b.wait("!dirty && project?.storage==='local'");
 await b.call('Page.reload');await b.wait("!document.querySelector('#workspace').hidden && project?.name==='Colleague Local' && room?.name==='Private Room'");
 await a.run("document.querySelector('#uploadCloud').click()");await a.wait("!!document.querySelector('.confirm-dialog[open]')");await a.check("document.querySelector('.confirm-dialog[open]').textContent.includes('所有已登录用户都可查看') && document.querySelector('.confirm-dialog[open]').textContent.includes('原项目会保留')",'upload should explain visibility and preserve the local project');
 await a.run("document.querySelector('.confirm-dialog[open] [data-confirm-cancel]').click()");await a.wait("!document.querySelector('.confirm-dialog[open]')");await a.check("project?.storage==='local' && !projects.some(p=>p.storage==='cloud')",'cancelled upload should not create a shared project');
 await a.run("document.querySelector('#uploadCloud').click()");await a.wait("!!document.querySelector('.confirm-dialog[open]')");await a.run("document.querySelector('.confirm-dialog[open] [data-confirm-accept]').click()");await a.wait("project?.storage==='cloud' && cloudWritable() && project.version===1");
 await a.check("document.querySelector('#projectScope').textContent==='云端项目' && role==='editor' && document.querySelector('#browseScene').textContent==='查看布局' && !document.querySelector('#editRoom').hidden",'viewing the layout should remain distinct from project editing permission');
 await a.run("document.querySelector('#sceneExpand').click()");await a.check("!document.querySelector('#expandedProjectStatus').hidden && document.querySelector('#expandedProjectStatus').textContent.includes('你正在编辑') && document.querySelector('#expandedProjectAction').textContent==='结束项目编辑'",'expanded scene should retain cloud editing status in the header');await a.run("document.querySelector('#sceneExpand').click()");
 const cloudId=await a.run('project.id');await selectCloud(b);
 await b.wait("project.lock?.user==='admin'");await b.check("role==='viewer' && document.querySelector('#beginCloudEdit').disabled && document.querySelector('#editRoom').hidden && document.querySelector('#sharingStatus').textContent.includes('admin 正在编辑 · 当前只读')",'cloud lock should explain why the second editor is read-only');
 await b.run("document.querySelector('#sceneExpand').click()");await b.check("document.querySelector('#expandedProjectStatus').textContent.includes('admin 正在编辑') && document.querySelector('#expandedProjectAction').disabled",'expanded scene should explain an occupied cloud project');await b.run("document.querySelector('#sceneExpand').click()");
 await edit(a,'#editRoom',{name:'Admin Update'});await a.wait("!dirty && project.version===2");await b.wait("room?.name==='Admin Update' && project.version===2");
 await a.run("window.cloudHeldFetch=window.fetch;window.holdCloud=true;window.fetch=async(...args)=>{const response=await window.cloudHeldFetch(...args);if(args[0]==='/api/cloud/save'&&window.holdCloud)await new Promise(resolve=>window.releaseCloudSave=resolve);return response}");
 await edit(a,'#editRoom',{name:'Pending One'});await a.wait("typeof window.releaseCloudSave==='function'");
 await edit(a,'#editRoom',{name:'Pending Two'});await a.run("window.holdCloud=false;window.releaseCloudSave()");await a.wait("!dirty && project.version===4 && room?.name==='Pending Two'");await a.run('window.fetch=window.cloudHeldFetch');await b.wait("project.version===4 && room?.name==='Pending Two'");
 await a.run("document.querySelector('#endCloudEdit').click()");await a.wait("!cloudLock && role==='viewer'");await b.wait("!project.lock && !document.querySelector('#beginCloudEdit').disabled");
 await b.run("document.querySelector('#beginCloudEdit').click()");await b.wait("cloudWritable() && role==='editor'");await a.wait("project.lock?.user==='colleague'");
 await edit(b,'#editRoom',{name:'Colleague Update'});await b.wait("!dirty && project.version===5");await a.wait("room?.name==='Colleague Update' && project.version===5");
 await b.run("window.cloudOriginalFetch=window.fetch;window.fetch=(...args)=>['/api/cloud/save','/api/cloud/heartbeat'].includes(args[0])?Promise.reject(new Error('offline test')):window.cloudOriginalFetch(...args)");
 await edit(b,'#editRoom',{name:'Unsynced Draft'});await b.wait("dirty && cloudOffline && !document.querySelector('#saveCloudDraft').hidden");await b.run('draftQueue');await b.check("cloudDraftState==='saved' && document.querySelector('#sharingStatus').textContent.includes('草稿已保存在本机')",'offline status should only report a draft saved after local storage succeeds');
 const expire=spawnSync('python',['-c',"import sqlite3,sys; db=sqlite3.connect(sys.argv[1]);db.execute('UPDATE project_locks SET expires_at=0 WHERE project_id=?',(int(sys.argv[2]),));db.commit()",db,String(cloudId)],{encoding:'utf8'});if(expire.status!==0)throw Error(expire.stderr);
 await a.wait("!project.lock && !document.querySelector('#beginCloudEdit').disabled");await a.run("document.querySelector('#beginCloudEdit').click()");await a.wait("cloudWritable() && role==='editor'");
 await edit(a,'#editRoom',{name:'New Owner Update'});await a.wait("!dirty && project.version===6");
 await b.run('window.fetch=window.cloudOriginalFetch');await b.wait("!cloudLock && dirty && role==='viewer'");
 await b.run("document.querySelector('#saveCloudDraft').click()");await b.wait("project?.storage==='local' && project.name.includes('未同步草稿') && room?.name==='Unsynced Draft' && !dirty");
 await a.check("room.name==='New Owner Update' && project.version===6",'stale draft must not overwrite a newer cloud version');
 await a.run("document.querySelector('#cloudHistory').click()");await a.wait("!!document.querySelector('[data-restore=\"1\"]')");
 await a.run("window.confirmAction=async()=>true;document.querySelector('[data-restore=\"1\"]').click()");await a.wait("!dirty && project.version===7 && room?.name==='Cloud Room'");
 if(process.env.DCIM_QA_CLOUD){const shot=await a.call('Page.captureScreenshot',{format:'png'});fs.writeFileSync(process.env.DCIM_QA_CLOUD,Buffer.from(shot.result.data,'base64'))}
 await selectCloud(b);await b.wait("project.lock?.user==='admin'");await b.check("document.querySelector('#editProject').hidden",'an editor without the cloud lock must not delete the shared project');
 await a.run("document.querySelector('#projectActions summary').click();document.querySelector('#editProject').click();document.querySelector('#deleteDeviceModal').click()");await a.wait("project?.storage!=='cloud' && !projects.some(p=>p.storage==='cloud')");
 await b.wait("project?.storage!=='cloud' && !projects.some(p=>p.storage==='cloud')");
 await b.run("document.querySelector('#projectTrash').click()");await b.wait("!!document.querySelector('[data-restore-project][data-storage=cloud]')");await b.run("document.querySelector('[data-restore-project][data-storage=cloud]').click()");
 await b.wait("projects.some(p=>p.storage==='cloud')");await b.run("[...document.querySelectorAll('dialog')].find(d=>d.open&&d.querySelector('[data-close]'))?.querySelector('[data-close]').click()");await selectCloud(b);
 await b.check("project.version===7 && room?.name==='Cloud Room'",'restoring a shared project should preserve its latest version and data');
 await b.run("document.querySelector('#cloudHistory').click()");await b.wait("document.querySelector('dialog[open] .cloud-history-list')?.textContent.includes('版本 1')");
 console.log('PASS: local persistence, cloud sync and locks, offline drafts, version restore, shared deletion and recovery');
 }catch(error){console.error(error);process.exitCode=1}finally{a?.ws.close();b?.ws.close();for(const browser of browsers)browser.kill();server.kill();await sleep(600);try{const root=fs.realpathSync(os.tmpdir()),target=fs.realpathSync(dir);if(path.dirname(target)!==root||!path.basename(target).startsWith('dcim-cloud-'))throw Error('Unexpected temporary directory');fs.rmSync(target,{recursive:true,force:true})}catch{}}
})();
