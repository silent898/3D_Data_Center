// Verify browser-local data survives closing and restarting the browser process.
const {spawn}=require('child_process'),fs=require('fs'),os=require('os'),path=require('path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dcim-local-restart-'));
const server=spawn('python',['server.py'],{env:{...process.env,DCIM_DB:path.join(dir,'db'),DCIM_ADMIN_PASSWORD:'test-password',DCIM_PORT:'18956'},stdio:'ignore'});
const edge='C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let browser,ws;
async function start(){
 browser=spawn(edge,['--headless=new','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run','--remote-debugging-port=19230','--remote-allow-origins=*','--user-data-dir='+path.join(dir,'profile'),'about:blank'],{stdio:'ignore'});
 let pages;for(let i=0;i<100;i++){try{pages=await(await fetch('http://127.0.0.1:19230/json')).json();if(pages.some(p=>p.type==='page'))break}catch{}await sleep(200)}
 if(!pages)throw Error('browser did not start');ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
 let serial=0,pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},20000);pending.set(id,m=>{clearTimeout(timer);resolve(m)});ws.send(JSON.stringify({id,method,params}))});
 const run=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.result.exceptionDetails)throw Error(JSON.stringify(r.result.exceptionDetails));return r.result.result.value};
 const wait=async expression=>{for(let i=0;i<160;i++){if(await run(expression))return;await sleep(100)}throw Error('timeout '+expression)};
 await call('Page.navigate',{url:'http://127.0.0.1:18956/'});await wait("document.readyState==='complete' && typeof document.querySelector('#loginForm')?.onsubmit==='function' && !!window.scene3d");
 return {call,run,wait};
}
async function login(c){await c.run("document.querySelector('[name=name]').value='admin';document.querySelector('[name=password]').value='test-password';document.querySelector('#loginForm').requestSubmit()");await c.wait("!document.querySelector('#workspace').hidden")}
async function stop(){ws?.close();if(browser){const exited=new Promise(resolve=>browser.once('exit',resolve));browser.kill();await Promise.race([exited,sleep(3000)]);await sleep(700)}}
(async()=>{try{
 for(let i=0;i<100;i++){try{await fetch('http://127.0.0.1:18956/api/session');break}catch{}await sleep(150)}
 let c=await start();await login(c);
 await c.run("document.querySelector('#newProject').click()");await c.wait("document.querySelector('#editor').open");await c.run("document.querySelector('#editorForm').elements.name.value='Restart Local';document.querySelector('#editorForm').requestSubmit()");await c.wait("!document.querySelector('#editor').open && project?.storage==='local'");
 await c.run("document.querySelector('#startRoom').click()");await c.wait("document.querySelector('#editor').open");await c.run("document.querySelector('#editorForm').elements.name.value='Restart Room';document.querySelector('#editorForm').requestSubmit()");await c.wait("!document.querySelector('#editor').open && room?.name==='Restart Room'");
 await c.run("document.querySelector('#save').click()");await c.wait("!dirty && project?.version===1");await c.run("document.querySelector('#logout').click()");await c.wait("!document.querySelector('#login').hidden");
 await stop();c=await start();await login(c);await c.wait("project?.storage==='local' && project.name==='Restart Local' && room?.name==='Restart Room' && project.version===1");
 console.log('PASS: local project survives logout and a full browser restart');
 }catch(error){console.error(error);process.exitCode=1}finally{await stop();server.kill();await sleep(500);try{const root=fs.realpathSync(os.tmpdir()),target=fs.realpathSync(dir);if(path.dirname(target)!==root||!path.basename(target).startsWith('dcim-local-restart-'))throw Error('Unexpected temporary directory');fs.rmSync(target,{recursive:true,force:true})}catch{}}
})();
