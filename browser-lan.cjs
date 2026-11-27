// Smoke test a temporary server through a non-loopback address; no real project data is used.
const {spawn,spawnSync}=require('child_process'),crypto=require('crypto'),fs=require('fs'),os=require('os'),path=require('path');
const host=process.env.DCIM_QA_LAN_HOST||Object.values(os.networkInterfaces()).flat().find(i=>i.family==='IPv4'&&!i.internal)?.address;
if(!host){console.error('No non-loopback IPv4 address available');process.exit(1)}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dcim-lan-')),password=crypto.randomBytes(18).toString('hex');
function cleanup(){try{const root=fs.realpathSync(os.tmpdir()),target=fs.realpathSync(dir);if(path.dirname(target)!==root||!path.basename(target).startsWith('dcim-lan-'))throw Error('Unexpected temporary directory');fs.rmSync(target,{recursive:true,force:true})}catch{}}
const tls=process.env.DCIM_QA_HTTPS==='1',cert=path.join(dir,'cert.pem'),key=path.join(dir,'key.pem');
if(tls){
 const openssl=process.env.DCIM_QA_OPENSSL||'C:\\Program Files\\Git\\usr\\bin\\openssl.exe';
 const result=spawnSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',key,'-out',cert,'-subj','/CN=dcim-test','-addext','subjectAltName=IP:'+host],{encoding:'utf8'});
 if(result.status!==0){console.error('Test certificate generation failed:',result.error||result.stderr);cleanup();process.exit(1)}
}
const url=(tls?'https://':'http://')+host+':18955';
const server=spawn('python',['server.py'],{env:{...process.env,DCIM_DB:path.join(dir,'db'),DCIM_ADMIN_PASSWORD:password,DCIM_PORT:'18955',DCIM_HOST:host,DCIM_ALLOW_INSECURE_LAN:tls?'0':'1',DCIM_TLS_CERT:tls?cert:'',DCIM_TLS_KEY:tls?key:''},stdio:'ignore'});
const browser=spawn('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',['--headless=new','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-first-run','--remote-debugging-port=19229','--remote-allow-origins=*',...(tls?['--ignore-certificate-errors']:[]),'--user-data-dir='+path.join(dir,'profile'),'about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{let ws;try{
 let pages;for(let i=0;i<100;i++){try{pages=await(await fetch('http://127.0.0.1:19229/json')).json();if(pages.some(p=>p.type==='page'))break}catch{}await sleep(200)}
 if(!pages)throw Error('browser did not start');ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject});
 let serial=0,pending=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id)}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},20000);pending.set(id,m=>{clearTimeout(timer);resolve(m)});ws.send(JSON.stringify({id,method,params}))});
 const run=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.result.exceptionDetails)throw Error(JSON.stringify(r.result.exceptionDetails));return r.result.result.value};
 const wait=async expression=>{for(let i=0;i<180;i++){if(await run(expression))return;await sleep(100)}throw Error('timeout '+expression+' '+JSON.stringify(await run("({status:document.querySelector('#status')?.textContent,error:document.querySelector('#formError')?.textContent})")))};
 for(let i=0;i<100;i++){try{if(tls)await new Promise((resolve,reject)=>require('https').get(url+'/api/session',{rejectUnauthorized:false},response=>{response.resume();resolve()}).on('error',reject));else await fetch(url+'/api/session');break}catch{}await sleep(200)}
 await call('Page.navigate',{url});await wait("document.readyState==='complete' && typeof document.querySelector('#loginForm')?.onsubmit==='function' && !!window.scene3d");
 if(!await run(tls?"isSecureContext && typeof crypto.randomUUID==='function'":"!isSecureContext && typeof crypto.randomUUID==='undefined' && /^[a-f0-9-]{36}$/.test(uid())"))throw Error(tls?'HTTPS should provide a secure context':'non-loopback HTTP must use the secure-random UUID fallback');
 await run("document.querySelector('[name=name]').value='admin';document.querySelector('[name=password]').value="+JSON.stringify(password)+";document.querySelector('#loginForm').requestSubmit()");await wait("!document.querySelector('#workspace').hidden");
 if(tls){const cookies=await call('Network.getCookies',{urls:[url]});if(!cookies.result.cookies.some(cookie=>cookie.name==='sid'&&cookie.secure&&cookie.httpOnly))throw Error('HTTPS session cookie must be Secure and HttpOnly')}
 await run("document.querySelector('#newProject').click()");await wait("document.querySelector('#editor').open");await run("document.querySelector('#editorForm').elements.name.value='LAN test';document.querySelector('#editorForm').requestSubmit()");await wait("!document.querySelector('#editor').open && project?.storage==='local'");
 await run("document.querySelector('#save').click()");await wait("!dirty && project.version===1");await run("document.querySelector('#uploadCloud').click()");await wait("!!document.querySelector('.confirm-dialog[open]')");await run("document.querySelector('.confirm-dialog[open] [data-confirm-accept]').click()");await wait("project?.storage==='cloud' && cloudWritable()");
 console.log('PASS: non-loopback '+(tls?'HTTPS with secure session':'HTTP with UUID fallback')+', local save and cloud upload');
 }catch(error){console.error(error);process.exitCode=1}finally{ws?.close();browser.kill();server.kill();await sleep(600);cleanup()}
})();
