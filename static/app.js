const $=s=>document.querySelector(s), uid=()=>{if(crypto.randomUUID)return crypto.randomUUID();const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const h=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)};
let projects=[],project=null,room=null,rack=null,facility=null,role='',dirty=false,submitEditor=null,angle=0,zoom=1;
let accountRole='',sessionUser='',csrfToken='',cloudLock=null,cloudOffline=false,cloudSaveError=false,cloudMessage='',cloudDraft=null,cloudSaving=false,cloudBusy=false,cloudDraftState='idle',cloudDraftWrite=0;
let cloudSaveTimer=0,cloudPollTimer=0,cloudHeartbeatTimer=0,draftQueue=Promise.resolve();
const browserClientId=uid(),localStoreReady=import('/local-store.js');
let selectedDevices=new Set(), selectedUs=[],lastSelectedU=null,suppressUClick=false,selectionRack=null, heatEnabled=true, focusedDeviceId=null, changeRevision=0, saving=false, viewMode='overview';
let sceneSelection=new Set(),selectedModuleId=null,deviceSelectionMode=false,lastDeviceAnchor=null,uOperationMessage='';
let savedSnapshot=null,historyOwner=null,historyPast=[],historyFuture=[];
const uFieldDefinitions=[['power','规划功率'],['powerFactor','功率因数'],['weight','重量'],['vendor','厂商'],['model','型号'],['serialNumber','序列号'],['assetTag','资产标签'],['ipAddresses','IP 地址'],['installedAt','安装日期'],['position','U 位范围'],['connections','PDU 接线'],['color','自定义颜色'],['notes','备注']];
let uVisibleFields=new Set(['power']);
try{const saved=JSON.parse(localStorage.getItem('dcim-u-visible-fields'));if(Array.isArray(saved))uVisibleFields=new Set(saved.filter(k=>uFieldDefinitions.some(f=>f[0]===k)))}catch{}
const canEdit=()=>role==='editor';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function confirmAction(message,{title='请确认操作',action='确认',danger=false}={}){
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');dialog.className='confirm-dialog';dialog.setAttribute('aria-labelledby','confirmTitle');
  dialog.innerHTML='<div class="confirm-heading"><span class="confirm-symbol" aria-hidden="true">'+(danger?'!':'?')+'</span><div><h2 id="confirmTitle">'+esc(title)+'</h2><p>'+esc(message)+'</p></div></div><div class="dialog-actions"><button type="button" data-confirm-cancel>取消</button><button type="button" data-confirm-accept class="'+(danger?'confirm-danger':'primary')+'">'+esc(action)+'</button></div>';
  document.body.appendChild(dialog);dialog.querySelector('[data-confirm-cancel]').onclick=()=>dialog.close('cancel');dialog.querySelector('[data-confirm-accept]').onclick=()=>dialog.close('accept');
  dialog.addEventListener('cancel',event=>{event.preventDefault();dialog.close('cancel')});dialog.addEventListener('close',()=>{const accepted=dialog.returnValue==='accept';dialog.remove();resolve(accepted)},{once:true});dialog.showModal();dialog.querySelector('[data-confirm-cancel]').focus();
 });
}
function notifyUser(message){
 const activeDialog=document.activeElement?.closest?.('dialog[open]'),host=activeDialog||($('#editor')?.open?$('#editor'):[...document.querySelectorAll('dialog[open]')].at(-1))||document.body,notice=document.createElement('div');notice.className='app-notice';notice.setAttribute('role','status');
 notice.innerHTML='<span>'+esc(message)+'</span><button type="button" aria-label="关闭提示">×</button>';notice.querySelector('button').onclick=()=>notice.remove();host.appendChild(notice);setTimeout(()=>notice.remove(),8000);
}
const editIcon='<svg class="edit-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10.9 2.6a1.45 1.45 0 0 1 2.05 2.05L6.2 11.4l-2.7.7.7-2.7 6.7-6.8Z" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/><path d="m9.9 3.6 2.1 2.1M3 13.5h10" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>';
const roomTitleRow=document.createElement('div');roomTitleRow.className='room-title-row';$('#roomTitle').before(roomTitleRow);roomTitleRow.append($('#roomTitle'),$('#editRoom'));$('#editRoom').removeAttribute('data-edit');$('#editRoom').classList.add('object-edit');$('#editRoom').innerHTML=editIcon+'<span>编辑机房</span>';
$('.scene-heading .eyebrow').textContent='机房概览';
$('#heatLegend').append(' · 颜色不是温度或告警');
const roomMetrics=document.createElement('div');roomMetrics.id='roomMetrics';roomMetrics.className='room-overview-metrics';roomMetrics.hidden=true;$('.scene-heading').after(roomMetrics);
const sharingBar=document.createElement('section');sharingBar.id='projectSharing';sharingBar.className='sharing-bar';sharingBar.hidden=true;
sharingBar.innerHTML='<div class="sharing-info"><strong id="projectScope"></strong><span id="sharingStatus" role="status" aria-live="polite"></span></div><div class="sharing-actions"><button id="uploadCloud" type="button" hidden>上传云端</button><button id="beginCloudEdit" type="button" hidden>开始编辑项目</button><button id="endCloudEdit" type="button" hidden>结束项目编辑</button><button id="releaseOwnLock" type="button" hidden>结束其他窗口的占用</button><button id="copyCloudLocal" type="button" hidden>复制到本地</button><button id="cloudHistory" type="button" hidden>历史版本</button><button id="recoverCloudDraft" type="button" hidden>恢复草稿</button><button id="saveCloudDraft" type="button" hidden>草稿另存本地</button><button id="projectTrash" type="button" hidden>回收站</button></div>';
$('.toolbar').append(sharingBar);
const userButton=document.createElement('button');userButton.id='manageUsers';userButton.type='button';userButton.textContent='用户管理';userButton.hidden=true;$('#export').before(userButton);
const passwordButton=document.createElement('button');passwordButton.id='changePassword';passwordButton.type='button';passwordButton.textContent='修改密码';passwordButton.hidden=true;$('#export').before(passwordButton);
const projectMenu=document.createElement('details');projectMenu.id='projectActions';projectMenu.className='action-menu project-actions';projectMenu.innerHTML='<summary>项目操作</summary><div class="action-menu-popover" aria-label="项目操作"></div>';
$('#newProject').before(projectMenu);const projectMenuContent=projectMenu.querySelector('.action-menu-popover');
const importLabel=$('#import').closest('label');importLabel.removeAttribute('data-edit');$('#editProject').removeAttribute('data-edit');
projectMenuContent.append($('#newProject'),$('#editProject'),$('#copyCloudLocal'),$('#cloudHistory'),$('#export'),importLabel,$('#projectTrash'));
const accountMenu=document.createElement('details');accountMenu.id='accountMenu';accountMenu.className='action-menu account-menu';accountMenu.hidden=true;accountMenu.innerHTML='<summary aria-label="账号和设置"></summary><div class="action-menu-popover" aria-label="账号和设置"></div>';
accountMenu.querySelector('summary').append($('#identity'));accountMenu.querySelector('.action-menu-popover').append(userButton,passwordButton,$('#logout'));$('.header-end').append(accountMenu);
const expandedProjectStatus=document.createElement('span');expandedProjectStatus.id='expandedProjectStatus';expandedProjectStatus.className='expanded-project-status';expandedProjectStatus.hidden=true;expandedProjectStatus.setAttribute('role','status');expandedProjectStatus.setAttribute('aria-live','polite');
const expandedProjectAction=document.createElement('button');expandedProjectAction.id='expandedProjectAction';expandedProjectAction.type='button';expandedProjectAction.hidden=true;accountMenu.before(expandedProjectStatus,expandedProjectAction);
const batchAddButton=document.createElement('button');batchAddButton.id='batchAdd';batchAddButton.type='button';batchAddButton.textContent='批量上架';batchAddButton.hidden=true;$('#deleteDeviceModal').after(batchAddButton);
expandedProjectAction.onclick=()=>{if(project?.storage==='cloud'){$((cloudLock&&cloudLock.id===project.id)?'#endCloudEdit':'#beginCloudEdit').click()}else $('#save').click()};
for(const menu of [projectMenu,accountMenu])menu.querySelector('.action-menu-popover').addEventListener('click',event=>{if(event.target.closest('button:not(:disabled)'))menu.open=false});
document.addEventListener('click',event=>{for(const menu of [projectMenu,accountMenu])if(menu.open&&!menu.contains(event.target))menu.open=false});
document.addEventListener('keydown',event=>{if(event.key==='Escape')for(const menu of [projectMenu,accountMenu])if(menu.open)menu.open=false});
async function api(path,body){const headers={'Content-Type':'application/json'};if(csrfToken)headers['X-DCIM-CSRF']=csrfToken;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);try{const r=await fetch(path,body===undefined?{signal:controller.signal}:{method:'POST',headers,body:JSON.stringify(body),signal:controller.signal});const j=await r.json();if(!r.ok){const error=Error(j.error||'请求失败');error.status=r.status;throw error}return j}finally{clearTimeout(timer)}}
function cloudWritable(){return !!(project?.storage==='cloud'&&cloudLock&&cloudLock.id===project.id&&!cloudOffline&&performance.now()<cloudLock.deadline)}
function effectiveRole(){return accountRole==='editor'&&(!project||project.storage!=='cloud'||cloudWritable())?'editor':'viewer'}
function lockRequest(lock=cloudLock){return {id:lock.id,clientId:browserClientId,token:lock.token,generation:lock.generation}}
function renderExpandedSharing(){
 const expanded=document.body.classList.contains('scene-is-expanded');expandedProjectStatus.hidden=!expanded||!project;expandedProjectAction.hidden=true;if(!expanded||!project)return;
 const shared=project.storage==='cloud',held=!!(cloudLock&&cloudLock.id===project.id),writable=cloudWritable(),owner=project.lock?.user,compact=innerWidth<=600;
 expandedProjectStatus.textContent=shared?(held?(cloudOffline?'云端 · 断线':writable?(dirty?'云端 · 待同步':compact?'云端 · 编辑中':'云端 · 你正在编辑'):'云端 · 只读'):(owner?'云端 · '+owner+(compact?' 编辑中':' 正在编辑'):'云端 · 只读')):(project.storage==='legacy'?(compact?'历史':'历史项目'):(compact?'本地':'本地项目'))+' · '+(dirty?'未保存':'已保存');
 expandedProjectStatus.title=$('#sharingStatus').textContent;
 if(shared&&accountRole==='editor'){expandedProjectAction.hidden=false;expandedProjectAction.textContent=held?'结束项目编辑':'开始编辑项目';expandedProjectAction.disabled=cloudBusy||saving||cloudSaving||(!held&&!!owner);expandedProjectAction.title=!held&&owner?owner+' 正在编辑':''}
 else if(!shared&&role==='editor'&&dirty){expandedProjectAction.hidden=false;expandedProjectAction.textContent='保存修改';expandedProjectAction.disabled=saving}
}
window.addEventListener('resize',()=>{if(document.body.classList.contains('scene-is-expanded'))renderExpandedSharing()});
function renderSharing(){
 const el=$('#projectSharing'),editor=accountRole==='editor';el.hidden=!project&&!editor;
 if(!project){$('#projectScope').textContent='项目管理';$('#sharingStatus').textContent='新建项目，或从回收站恢复';el.querySelectorAll('.sharing-actions button').forEach(button=>button.hidden=true);$('#copyCloudLocal').hidden=$('#cloudHistory').hidden=true;$('#projectTrash').hidden=!editor;renderExpandedSharing();return}
 const shared=project.storage==='cloud',owner=project.lock?.user,held=!!(cloudLock&&cloudLock.id===project.id),writable=cloudWritable();
 $('#projectScope').textContent=shared?'云端项目':project.storage==='legacy'?'历史服务端项目':'本地项目';
 let status=shared?(held?(cloudOffline?('连接中断 · '+(cloudDraftState==='saved'?'草稿已保存在本机':cloudDraftState==='saving'?'正在保存本机草稿':cloudDraftState==='failed'?'本机草稿保存失败':'编辑已暂停')):!writable?'编辑权已到期 · 当前只读':('你正在编辑'+(dirty?' · 修改待同步':cloudMessage?'':' · 已同步'))):(owner?owner+' 正在编辑 · 当前只读':editor?'无人编辑 · 可开始编辑项目':'当前只读')):(dirty?'有未保存修改':project.storage==='legacy'?'已保存在服务端，按原权限可见':'已保存到当前浏览器');
 if(cloudDraft&&shared&&!dirty)status+=' · 存在未同步草稿（版本 '+cloudDraft.baseVersion+'）';
 $('#sharingStatus').textContent=status+(cloudMessage?' · '+cloudMessage:'');
 $('#uploadCloud').hidden=shared||!editor;$('#uploadCloud').textContent='上传副本到云端';$('#uploadCloud').title='创建云端共享副本，当前项目会保留';$('#beginCloudEdit').hidden=!shared||!editor||held;$('#beginCloudEdit').disabled=!!owner||cloudBusy;$('#beginCloudEdit').title=owner?owner+' 正在编辑，结束后才能取得编辑权':'取得当前项目的单人编辑权';
 $('#endCloudEdit').hidden=!shared||!editor||!held;$('#endCloudEdit').disabled=cloudBusy||saving||cloudSaving;
 $('#releaseOwnLock').hidden=!shared||!editor||held||owner!==sessionUser;
 $('#copyCloudLocal').hidden=!shared||!editor;$('#cloudHistory').hidden=!shared;
 $('#recoverCloudDraft').hidden=!shared||!editor||!cloudDraft||!writable||dirty||cloudDraft.baseVersion!==project.version;
 $('#saveCloudDraft').hidden=!shared||!editor||(!cloudDraft&&!(dirty&&!writable));
 $('#projectTrash').hidden=!editor;
 renderExpandedSharing();
}
function rememberCloudDraft(target){
 if(!target?.id||target.storage!=='cloud')return;
 const snapshot=structuredClone(target),owner=sessionUser,baseVersion=target.version,write=++cloudDraftWrite;cloudDraftState='saving';
 draftQueue=draftQueue.catch(()=>{}).then(async()=>{await localStoreReady;await DCIMLocalStore.saveDraft(owner,snapshot,baseVersion);if(project===target&&write===cloudDraftWrite){cloudDraftState='saved';renderSharing()}})
  .catch(error=>{if(write===cloudDraftWrite)cloudDraftState='failed';cloudMessage='本地草稿保存失败：'+error.message;renderSharing()});
}
function clearCloudDraft(target){
 if(!target?.id)return;const id=target.id,owner=sessionUser,write=cloudDraftWrite;
 draftQueue=draftQueue.catch(()=>{}).then(async()=>{await localStoreReady;await DCIMLocalStore.removeDraft(owner,id);if(project===target&&write===cloudDraftWrite){cloudDraft=null;cloudDraftState='idle';renderSharing()}})
  .catch(error=>{cloudMessage='草稿清理失败：'+error.message;renderSharing()});
}
async function refreshCloudDraft(){
 const target=project;if(target?.storage!=='cloud'){cloudDraft=null;return}
 try{await draftQueue;await localStoreReady;const draft=await DCIMLocalStore.draft(sessionUser,target.id);if(project===target){cloudDraft=draft||null;renderSharing()}}
 catch(error){cloudMessage='无法读取本地草稿：'+error.message;renderSharing()}
}
function setCloudLock(result){
 const seconds=Number(result.leaseSeconds)||90;cloudLock={id:result.project.id,token:result.token,generation:result.generation,leaseSeconds:seconds,deadline:performance.now()+seconds*1000};
 cloudOffline=false;cloudSaveError=false;project.lock={user:sessionUser,expiresAt:result.expiresAt};cloudMessage='';scheduleHeartbeat();
}
function loseCloudLock(message){
 if(project?.storage==='cloud'&&dirty)rememberCloudDraft(project);
 cloudLock=null;cloudOffline=false;clearTimeout(cloudHeartbeatTimer);clearTimeout(cloudSaveTimer);cloudMessage=message||'编辑锁已失效；未同步修改保留在本地草稿中';render();
}
function scheduleHeartbeat(delay){
 clearTimeout(cloudHeartbeatTimer);if(!cloudLock)return;
 const lock=cloudLock,wait=delay??Math.min(15000,Math.max(3000,lock.leaseSeconds*1000/3));
 cloudHeartbeatTimer=setTimeout(async()=>{
  if(cloudLock!==lock)return;
  try{
   const result=await api('/api/cloud/heartbeat',lockRequest(lock));if(cloudLock!==lock)return;
   lock.leaseSeconds=Number(result.leaseSeconds)||lock.leaseSeconds;lock.deadline=performance.now()+lock.leaseSeconds*1000;
   if(cloudOffline){cloudOffline=false;cloudMessage='连接已恢复';render();if(dirty)scheduleCloudSave()}
   scheduleHeartbeat();
  }catch(error){
   if(cloudLock!==lock)return;
   if([401,403,409,423].includes(error.status)||performance.now()>=lock.deadline){loseCloudLock('编辑锁已失效；未同步修改保留在本地草稿中');return}
   cloudOffline=true;cloudMessage='连接中断，编辑已暂停；正在尝试恢复';if(dirty)rememberCloudDraft(project);render();scheduleHeartbeat(3000);
  }
 },wait);
}
function scheduleCloudSave(){
 clearTimeout(cloudSaveTimer);if(!dirty||!cloudWritable())return;
 cloudSaveTimer=setTimeout(()=>flushCloudSave(),500);
}
async function flushCloudSave(){
 clearTimeout(cloudSaveTimer);if(!project||project.storage!=='cloud'||!dirty||!cloudWritable()||cloudSaving||saving)return false;
 const target=project,lock=cloudLock,snapshot=structuredClone(project);cloudSaving=true;saving=true;cloudMessage='正在同步…';renderSharing();
 try{
  const result=await api('/api/cloud/save',{...lockRequest(lock),version:snapshot.version,name:snapshot.name,data:snapshot.data});
  cloudSaveError=false;target.version=result.version;target.updatedAt=result.updatedAt;target.updatedBy=result.updatedBy;
  if(project===target){savedSnapshot=structuredClone({name:snapshot.name,data:snapshot.data});dirty=!sameSnapshot(projectSnapshot(),savedSnapshot);cloudMessage=dirty?'仍有修改，正在同步':'已同步 · 版本 '+result.version;if(dirty)rememberCloudDraft(target);else clearCloudDraft(target)}
  return true;
 }catch(error){
  if(project===target){rememberCloudDraft(target);cloudMessage='同步失败：'+error.message;if([401,403,409,423].includes(error.status)){cloudLock=null;clearTimeout(cloudHeartbeatTimer)}else if(error.status===400)cloudSaveError=true;else cloudOffline=true}
  return false;
 }finally{
  cloudSaving=false;saving=false;if(project===target){render();if(dirty&&cloudWritable()&&!cloudSaveError)scheduleCloudSave();else if(cloudOffline&&cloudLock)scheduleHeartbeat(3000)}
 }
}
function applyCloudProject(fresh){
 if(!project||project.storage!=='cloud'||project.id!==fresh.id)return;
 const roomId=room?.id,rackId=rack?.id,facilityId=facility?.id;Object.assign(project,fresh);
 room=project.data.rooms.find(r=>r.id===roomId)||project.data.rooms[0]||null;rack=room?.racks.find(r=>r.id===rackId)||null;facility=(room?.facilities||[]).find(f=>f.id===facilityId)||null;
 selectedDevices.clear();selectedUs=[];focusedDeviceId=null;dirty=false;savedSnapshot=projectSnapshot();initializeHistory();render();
}
let cloudPolling=false,cloudPollCount=0;
async function pollCloud(){
 if(cloudPolling||!sessionUser)return;cloudPolling=true;const target=project;
 try{
  if(target?.storage==='cloud'){
   const status=await api('/api/cloud/status?id='+encodeURIComponent(target.id));
   if(project===target){
    const oldOwner=target.lock?.user;target.lock=status.lock;
    if(!cloudLock&&status.version!==target.version&&!dirty&&!$('#editor').open){const fresh=await api('/api/cloud/project?id='+encodeURIComponent(target.id));if(project===target)applyCloudProject(fresh)}
    else if(cloudLock&&!cloudSaving&&status.version!==target.version){loseCloudLock('云端版本已变化；未同步修改保留为本地草稿中')}
    else if(oldOwner!==target.lock?.user){if(!cloudLock)cloudMessage='';renderSharing()}
   }
  }
  if(++cloudPollCount%2===0){
   const remote=await api('/api/projects'),active=project,local=projects.filter(p=>p.storage==='local');
   const signature=list=>JSON.stringify(list.map(p=>[p.storage,p.id,p.name,p.version,p.lock?.user]));const before=signature(projects);
   projects=[...local,...remote.map(p=>active&&active.storage!=='local'&&active.id===p.id?(active.lock=p.lock,active):p)];
   if(active&&!projects.includes(active))projects.push(active);
   if(before!==signature(projects))render();
  }
 }catch(error){
  if(target?.storage==='cloud'&&project===target&&error.status===404){
   if(cloudLock)loseCloudLock('云端项目已删除，未同步修改保留在本地草稿中');
   if(dirty||$('#editor').open){cloudMessage='云端项目已删除；当前修改可另存为本地草稿';renderSharing()}
   else{projects=projects.filter(p=>p!==target);project=projects[0]||null;cloudDraft=null;cloudMessage='云端项目已删除';selectedRoom();dirty=false;render()}
  }else if(target?.storage==='cloud'&&project===target&&!cloudLock){cloudMessage='暂时无法连接云端：'+error.message;renderSharing()}
 }
 finally{cloudPolling=false}
}
function startCloudPolling(){clearInterval(cloudPollTimer);cloudPollTimer=setInterval(pollCloud,2500)}
const projectSnapshot=()=>project?structuredClone({name:project.name,data:project.data}):null;
const sameSnapshot=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function initializeHistory(){historyOwner=project;historyPast=project?[projectSnapshot()]:[];historyFuture=[]}
function changed(){
 changeRevision++;if(historyOwner!==project)initializeHistory();
 const next=projectSnapshot();if(next&&!sameSnapshot(historyPast.at(-1),next)){historyPast.push(next);if(historyPast.length>60)historyPast.shift();historyFuture=[]}
 dirty=!!project&&(!savedSnapshot||!sameSnapshot(next,savedSnapshot));$('#status').textContent=dirty?'未保存':'';
 if(project?.storage==='cloud'&&dirty){cloudSaveError=false;rememberCloudDraft(project);scheduleCloudSave()}
}
function restoreProjectSnapshot(snapshot){
 if(!project||!snapshot)return;
 const roomId=room?.id,rackId=rack?.id,facilityId=facility?.id;
 project.name=snapshot.name;project.data=structuredClone(snapshot.data);
 room=project.data.rooms.find(r=>r.id===roomId)||project.data.rooms[0]||null;
 rack=room?.racks.find(r=>r.id===rackId)||null;facility=(room?.facilities||[]).find(f=>f.id===facilityId)||null;
 selectedDevices.clear();selectedUs=[];lastSelectedU=null;selectionRack=null;focusedDeviceId=null;sceneSelection.clear();selectedModuleId=null;deviceSelectionMode=false;
}
function historyStep(reverse){
 if(!project||saving)return;
 if(reverse){if(historyPast.length<2)return;historyFuture.push(historyPast.pop());restoreProjectSnapshot(historyPast.at(-1))}
 else{if(!historyFuture.length)return;const next=historyFuture.pop();historyPast.push(next);restoreProjectSnapshot(next)}
 changeRevision++;dirty=!savedSnapshot||!sameSnapshot(projectSnapshot(),savedSnapshot);$('#status').textContent=dirty?'未保存':'';if(project?.storage==='cloud'&&dirty){cloudSaveError=false;rememberCloudDraft(project);scheduleCloudSave()}render();
}
const historyControls=document.createElement('div');historyControls.id='historyControls';historyControls.className='history-controls';historyControls.hidden=true;
historyControls.innerHTML='<button id="undoChange" type="button" title="撤销上一步">撤销</button><button id="redoChange" type="button" title="重做上一步">重做</button><button id="revertChanges" type="button" title="恢复到上次成功保存的项目">取消修改</button>';
$('#save').after(historyControls);
$('#undoChange').onclick=()=>historyStep(true);$('#redoChange').onclick=()=>historyStep(false);
document.addEventListener('keydown',event=>{if(role!=='editor'||document.querySelector('dialog[open]')||/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)||!(event.ctrlKey||event.metaKey))return;const key=event.key.toLowerCase();if(key==='z'){historyStep(!event.shiftKey);event.preventDefault()}else if(key==='y'){historyStep(false);event.preventDefault()}});
$('#revertChanges').onclick=async()=>{
 if(!dirty||saving||role!=='editor')return;
 const target=project,revision=changeRevision,baseline=savedSnapshot?structuredClone(savedSnapshot):null;
 if(!await confirmAction(baseline?'当前项目中所有未保存的修改都会被放弃，恢复到上次成功保存的状态。':'此项目尚未保存，将放弃整个未保存项目。',{title:'取消未保存的修改',action:'确认取消',danger:true}))return;
 if(project!==target||changeRevision!==revision||!sameSnapshot(savedSnapshot,baseline)||saving||effectiveRole()!=='editor'){notifyUser('项目状态已变化，请重新检查后操作');return}
 if(baseline){restoreProjectSnapshot(baseline);dirty=false;changeRevision++;if(target.storage==='cloud'){clearTimeout(cloudSaveTimer);clearCloudDraft(target)}initializeHistory();$('#status').textContent='已恢复上次保存';render()}
 else{projects=projects.filter(p=>p!==project);project=projects[0]||null;dirty=false;changeRevision++;selectedRoom();render()}
};
function selectedRoom(){room=project?.data.rooms[0]||null;rack=null;facility=null;focusedDeviceId=null;sceneSelection.clear();selectedModuleId=null;deviceSelectionMode=false;$('#search').value='';resetViewMode();savedSnapshot=project?.id?projectSnapshot():null;initializeHistory()}
function mayLeave(){if(cloudBusy){notifyUser('正在处理项目，请稍候。');return false}if(dirty||saving||cloudSaving){notifyUser(project?.storage==='cloud'?'云端修改尚未同步，请先同步或保存草稿到本地。':'请先保存当前项目，再切换或新建项目。');return false}return true}
async function load(){
 const remote=await api('/api/projects');let local=[];
 try{await localStoreReady;local=await DCIMLocalStore.list('browser')}catch(error){cloudMessage='本地存储不可用：'+error.message}
 projects=[...local,...remote];project=projects[0]||null;selectedRoom();dirty=false;render();
 startCloudPolling();if(project?.storage==='cloud')await refreshCloudDraft();
}
function render(){
 role=effectiveRole();
 $('#projects').innerHTML='<option value="">选择项目</option>'+projects.map((p,i)=>'<option value="'+i+'" '+(p===project?'selected':'')+'>'+esc((p.storage==='cloud'?'[云端] ':p.storage==='legacy'?'[历史] ':'[本地] ')+p.name)+'</option>').join('');
 $('#rooms').innerHTML='<option value="">选择机房</option>'+(project?.data.rooms||[]).map((r,i)=>'<option value="'+i+'" '+(r===room?'selected':'')+'>'+esc(r.name)+'</option>').join('');
 $('#roomTitle').textContent=room?room.name+' · '+room.width+' × '+room.depth+' × '+room.height+' mm':'选择机房';
 const racks=room?.racks||[], devices=racks.flatMap(r=>r.devices);
 if(!dirty)$('#status').textContent=project?.id?'已保存 · 版本 '+project.version:'';
 $('#historyControls').hidden=role!=='editor'||!project||(!dirty&&historyPast.length<2&&!historyFuture.length);$('#revertChanges').hidden=!dirty;$('#revertChanges').disabled=saving;$('#undoChange').disabled=saving||historyPast.length<2;$('#redoChange').disabled=saving||!historyFuture.length;
  $('#export').hidden=!project;importLabel.hidden=accountRole!=='editor';projectMenu.hidden=!project&&accountRole!=='editor';$('#editProject').hidden=role!=='editor'||!project;
  if($('#openCatalog'))$('#openCatalog').hidden=role!=='editor'||!project;
 $('#editRoom').hidden=role!=='editor'||!room;
 $('#summary').textContent=room?racks.length+' 个机柜 · '+devices.length+' 台设备':'新建或选择项目和机房开始规划';
 renderRoomOverview();
 renderMigrationAlerts();renderCapacity(devices);renderPower();renderCooling();
 const query=$('#search').value.trim().toLowerCase();
 renderSearchMatches(query,racks);
 if(room)$('#floor').style.aspectRatio=room.width+' / '+room.depth;
 const facilities=room?.facilities||[];
 $('#floor').innerHTML=room?racks.map(r=>'<button class="rack '+(r===rack?'selected':'')+'" data-id="'+esc(r.id)+'" title="'+esc(r.name)+' · 已知功率 '+r.devices.reduce((n,d)=>n+(d.power??0),0)+' W" style="left:'+r.x/room.width*100+'%;top:'+r.y/room.depth*100+'%;width:'+r.width/room.width*100+'%;height:'+r.depth/room.depth*100+'%;background:'+(heatEnabled?heatColor(r):'#39748b')+'">'+esc(r.name)+'</button>').join('')+facilities.map(f=>'<button class="facility '+(facility===f?'selected':'')+'" data-floor-facility="'+esc(f.id)+'" title="'+esc(f.name)+'" style="left:'+f.x/room.width*100+'%;top:'+f.y/room.depth*100+'%;width:'+f.width/room.width*100+'%;height:'+f.depth/room.depth*100+'%;background:'+(f.kind==='ac'?'#a9bbc0':'#8055ae')+';color:'+(f.kind==='ac'?'#1d404a':'white')+'">'+esc(f.name)+'</button>').join(''):'';
 document.querySelectorAll('#floor .rack').forEach(b=>b.onclick=event=>selectSpatial(racks.find(r=>r.id===b.dataset.id),{toggle:event.ctrlKey||event.metaKey||event.shiftKey}));
 document.querySelectorAll('[data-floor-facility]').forEach(b=>b.onclick=event=>selectSpatial(facilities.find(f=>f.id===b.dataset.floorFacility),{toggle:event.ctrlKey||event.metaKey||event.shiftKey}));
 renderEmptyState();
 const validSpatialIds=new Set(spatialObjects().map(o=>o.id));sceneSelection=new Set([...sceneSelection].filter(id=>validSpatialIds.has(id)));
 if((rack||facility)&&!sceneSelection.has((rack||facility).id)){sceneSelection=new Set([(rack||facility).id]);selectedModuleId=null}
 $('.layout').classList.toggle('has-selection',sceneSelection.size>0);
 const rackChanged=selectionRack!==rack?.id;if(rackChanged){selectedDevices.clear();selectedUs=[];lastSelectedU=null;selectionRack=rack?.id;deviceSelectionMode=false}
 let detail=$('#details');const previousScroll=rackChanged?0:detail.scrollTop;hideDeviceInfo();detail.classList.toggle('has-rack',!!rack&&!facility);const openDetails=new Set([...detail.querySelectorAll('details[open][data-detail-section]')].map(d=>d.dataset.detailSection));
 if(facility)detail.innerHTML=facilityDetails(facility);
 else if(!rack&&sceneSelection.size>1)detail.innerHTML=spatialSelectionDetails();
 else if(!rack)detail.innerHTML='<h2>机柜详情</h2><p class="muted">点击场景中的机柜查看 U 位和设备</p>';
 else{detail.innerHTML=rackDetails(rack);detail.querySelectorAll('details[data-detail-section]').forEach(d=>d.open=openDetails.has(d.dataset.detailSection));
 bindUEvents();
 if($('#detailRenameRack'))$('#detailRenameRack').onclick=()=>rackEditor(rack);
 if(role==='editor'&&deviceSelectionMode){
 document.querySelectorAll('[data-device-select]').forEach(b=>b.onchange=()=>{if(b.checked)selectedDevices.add(b.dataset.deviceSelect);else selectedDevices.delete(b.dataset.deviceSelect);render()});
 if($('#selectDevices'))$('#selectDevices').onclick=()=>{selectedDevices=new Set(rack.devices.map(d=>d.id));render()};
 if($('#selectByType'))$('#selectByType').onchange=e=>{const type=e.target.value;if(type)rack.devices.filter(d=>(d.type||'other')===type).forEach(d=>selectedDevices.add(d.id));render()};
 if($('#batchShift'))$('#batchShift').onclick=batchShift;
 if($('#batchCopy'))$('#batchCopy').onclick=()=>batchMoveOrCopy(false);
 if($('#batchMove'))$('#batchMove').onclick=()=>batchMoveOrCopy(true);
 if($('#batchEdit'))$('#batchEdit').onclick=batchEdit;
  if($('#batchDelete'))$('#batchDelete').onclick=async()=>{if(effectiveRole()!=='editor')return notifyUser('请先取得项目编辑权');if(!selectedDevices.size)return notifyUser('请先选择设备');const owner=rack,target=project,revision=changeRevision,ids=new Set(selectedDevices),links=owner.devices.filter(d=>ids.has(d.id)).reduce((n,d)=>n+(d.powerConnections||[]).length,0);if(!await confirmAction('将删除 '+ids.size+' 台设备，并移除 '+links+' 条设备接线。',{title:'删除所选设备',action:'确认删除',danger:true}))return;if(project!==target||rack!==owner||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');owner.devices=owner.devices.filter(d=>!ids.has(d.id));selectedDevices.clear();changed();render()};
 }
  const scrollRackSection=target=>requestAnimationFrame(()=>{const panel=$('#details'),node=panel.querySelector(target);if(!node)return;const top=panel.scrollTop+node.getBoundingClientRect().top-panel.getBoundingClientRect().top-12;panel.scrollTo({top:Math.max(0,top),behavior:'auto'});node.classList.remove('section-arrival');void node.offsetWidth;node.classList.add('section-arrival');setTimeout(()=>node.classList.remove('section-arrival'),1200)});
 $('#rackUSlotShortcut').onclick=()=>scrollRackSection('.u-heading');
 $('#rackPowerShortcut').onclick=()=>{const pdu=$('#details [data-detail-section=pdu]');pdu.open=true;scrollRackSection('[data-detail-section=pdu] > summary')};
 $('#rackBackToU').onclick=()=>scrollRackSection('.u-heading');
 if(role==='editor'){
  document.querySelectorAll('[data-pdu-edit]').forEach(b=>b.onclick=()=>pduEditor((rack.pdus||[]).find(p=>p.id===b.dataset.pduEdit)));if($('#addPdu'))$('#addPdu').onclick=()=>pduEditor();
  document.querySelectorAll('[data-rack-connection]').forEach(b=>b.onclick=()=>connectionEditor(rack.devices.find(d=>d.id===b.dataset.rackConnection)));
 }
 if(canEdit()){
  $('#addDevice').onclick=()=>{const candidate=nextDeviceRange(rack);if(candidate)deviceEditor(null,candidate.start,candidate.height);else notifyUser('没有满足 1 U 间隔的空闲位置，可手动选择空位上架')};document.querySelectorAll('[data-device-edit]').forEach(b=>b.onclick=()=>deviceEditor(rack.devices.find(d=>d.id===b.dataset.deviceEdit)));document.querySelectorAll('[data-device-disconnect]').forEach(b=>b.onclick=async()=>{const owner=rack,target=project,revision=changeRevision,d=owner.devices.find(d=>d.id===b.dataset.deviceDisconnect);if(!d||!await confirmAction('将解除设备“'+d.name+'”的全部 PDU 接线。',{title:'解除设备接线',action:'确认解除'}))return;if(project!==target||rack!==owner||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');d.powerConnections=[];changed();render()});document.querySelectorAll('[data-device-connect]').forEach(b=>b.onclick=()=>connectionEditor(rack.devices.find(d=>d.id===b.dataset.deviceConnect)));}
 }
 if(facility&&role==='editor'){
  $('#editFacility').onclick=()=>facilityEditor(facility);
  if($('#editFacilityCooling'))$('#editFacilityCooling').onclick=()=>coolingEditor((room.coolingUnits||[]).find(u=>u.facilityId===facility.id),facility);
  if($('#editFacilityPower'))$('#editFacilityPower').onclick=()=>powerEditor((room.powerNodes||[]).find(n=>n.facilityId===facility.id),facility);
 }
 if(facility&&role==='editor'&&facility.kind==='powerCabinet'){
  if($('#addBreaker'))$('#addBreaker').onclick=()=>breakerEditor();
  document.querySelectorAll('[data-breaker-edit]').forEach(b=>b.onclick=()=>breakerEditor((facility.reference?.breakers||[]).find(x=>x.id===b.dataset.breakerEdit)));
 }
 if(sceneSelection.size){const close=document.createElement('button');close.id='closeDetail';close.type='button';close.className='detail-close';close.setAttribute('aria-label','关闭详情并返回场景');close.textContent='×';close.onclick=()=>selectSpatial(null,{focus:false});detail.appendChild(close)}
 if(rack||facility)bindModuleDetail();renderLayoutControls();
  document.querySelectorAll('[data-edit]').forEach(e=>e.hidden=role!=='editor'||(e.id==='save'&&!dirty));document.querySelectorAll('[data-create]').forEach(e=>e.hidden=role!=='editor');$('#newProject').hidden=accountRole!=='editor';$('#newRoom').disabled=!project;$('#newRoom').title=project?'':'先新建或选择项目';$('#newRack').disabled=!room;$('#newRack').title=room?'':'先新建或选择机房';$('#newFacility').disabled=!room;$('#newFacility').title=room?'':'先新建或选择机房';$('#save').textContent=project?.storage==='cloud'?'立即同步':'保存修改';renderSharing();drawScene();detail.scrollTop=previousScroll;requestAnimationFrame(fitRackDetail);
}
function fitRackDetail(){
 const detail=$('#details');if(!detail.classList.contains('has-rack')){detail.style.height='';return}
 const expanded=$('.layout').classList.contains('scene-expanded'),height=expanded?window.innerHeight-Math.max(0,detail.getBoundingClientRect().top)-8:window.matchMedia('(max-width:950px)').matches?window.innerHeight-24:window.innerHeight-Math.max(0,detail.getBoundingClientRect().top)-12;
 detail.style.height=Math.max(260,height)+'px';
 const grid=detail.querySelector('.elevation-grid'),toolbar=detail.querySelector('.rack-detail-toolbar');if(!grid||!toolbar)return;
 let toolbarBase=toolbar.offsetHeight;
 for(const node of toolbar.querySelectorAll('.u-selection,.batch-actions,.u-operation-message,.device-preview')){const style=getComputedStyle(node);toolbarBase-=node.offsetHeight+parseFloat(style.marginTop||0)+parseFloat(style.marginBottom||0)}
 const gridHeight=Math.max(180,Math.floor(detail.clientHeight-toolbarBase-36)),rows=Number(grid.style.getPropertyValue('--u-rows'))||1;
 grid.style.height=gridHeight+'px';grid.style.setProperty('--u-label-size',Math.max(8.5,Math.min(13,(gridHeight-4)/rows*.9))+'px');
}
window.addEventListener('resize',fitRackDetail);
function renderEmptyState(){
 const el=$('#emptyState');el.hidden=true;el.innerHTML='';
 $('#capacity').hidden=!room;
 if(!room){$('#sceneWrap').hidden=true;$('#floorWrap').hidden=true}
 else {$('#sceneWrap').hidden=false;$('#floorWrap').hidden=!window.sceneFallback}
  if(!project){el.hidden=false;el.innerHTML='<h2>从新建项目开始</h2><p>先创建项目，再录入机房尺寸、摆放机柜并添加设备。新项目保存在当前浏览器，也可以上传副本到云端。</p>'+(role==='editor'?'<button id="startProject">新建项目</button>':'<p>请联系编辑人员创建项目。</p>');if($('#startProject'))$('#startProject').onclick=()=>$('#newProject').click();return}
 if(!room){el.hidden=false;el.innerHTML='<h2>项目已就绪，下一步创建机房</h2><p>填写机房名称和尺寸后，就可以摆放机柜、配电柜和空调。</p>'+(role==='editor'?'<button id="startRoom">新建机房</button>':'');if($('#startRoom'))$('#startRoom').onclick=()=>$('#newRoom').click();return}
 if(!room.racks.length&&!(room.facilities||[]).length){el.hidden=false;el.innerHTML='<h2>机房已创建，开始摆放设备</h2><p>添加机柜后可在右侧 U 位图中录入服务器、网络设备等。</p>'+(role==='editor'?'<button id="startRack">添加机柜</button>':'');if($('#startRack'))$('#startRack').onclick=()=>$('#newRack').click()}
}
function focusDetailsIfNarrow(){if(window.matchMedia('(max-width:950px)').matches&&!$('.layout').classList.contains('scene-expanded'))$('#details').scrollIntoView({block:'start',behavior:'smooth'})}
function devicePower(d){return d.power==null?'功率未知':Number(d.power).toLocaleString('zh-CN')+' W'}
function formatPower(n){return (n/1000).toLocaleString('zh-CN',{maximumFractionDigits:3})+' kW'}
function renderRoomOverview(){
 if(!room){roomMetrics.hidden=true;roomMetrics.innerHTML='';return}roomMetrics.hidden=false;
 const s=DCIMMetrics.roomOverview(room),short=n=>(n/1000).toLocaleString('zh-CN',{maximumFractionDigits:2});
  const info=(id,text)=>'<span class="metric-info"><button type="button" aria-label="查看计算说明" aria-describedby="'+id+'">!</button><span id="'+id+'" class="metric-tooltip" role="tooltip">'+esc(text)+'</span></span>';
  const warning=status=>status==='danger'?'超过上限 · ':status==='warning'?'超过 80% · ':'';
 const uNote='总计 '+s.u.total+' U，已上架占用 '+s.u.used+' U，设备两侧预留 '+s.u.reserved+' U，剩余 '+s.u.available+' U。设备之间默认保留 1 U；同一空位不重复计算。新增多台设备仍需保留间隔。'+(s.u.spacingIssues?'现有 '+s.u.spacingIssues+' 处设备紧邻，请按实际情况核对；系统不会自动移动设备。':'');
 const estimateDetails=Object.entries(s.power.estimatesByType).map(([type,count])=>deviceTypeName(type)+' '+count+' 台 × '+DCIMMetrics.DEFAULT_DEVICE_W[type]+' W').join('；');
 const powerNote='设备已录入功率 '+formatPower(s.power.known)+'；'+s.power.estimatedDevices+' 台功率按设备类型暂估 '+formatPower(s.power.assumed)+(estimateDetails?'（'+estimateDetails+'）':'')+'。'+(s.power.source==='room'&&!s.power.estimatedCapacity?'上限采用机房录入值。':'上限按机柜双路中较小的单路估算，缺失路径默认 220 V / 20 A；功率因数缺失按 1 估算。')+(s.power.fallbackRacks?'其中 '+s.power.fallbackRacks+' 个机柜的上限按默认值暂估。':'')+(s.power.emptyRoomFallback?'空机房暂按 1 个默认机柜估算上限。':'')+' 以上是规划估算，不是实测功率或冗余校验。';
 const coolingNote='估算制冷需求 = 设备规划功率 + 其他热负荷。'+(s.cooling.assumedOtherHeat?'其他热负荷未录入，暂按设备功率的 10% 估算。':'其他热负荷采用机房录入值。')+(s.cooling.capacitySource==='fallback'?'未录入制冷容量，暂按供电容量的 120% 估算，最低 5.28 kW。':s.cooling.capacitySource==='room'?'上限采用机房录入值。':'上限汇总运行设备；备用、停用和故障设备不计入。')+(s.cooling.estimatedUnits?' '+s.cooling.estimatedUnits+' 台缺少容量的空调暂按 20 kW/台估算。':'')+(s.cooling.assumedRunning?' '+s.cooling.assumedRunning+' 台状态未知的空调暂按运行估算。':'')+' 以上不是实时制冷量或冗余校验。';
 const ratio=(used,cap)=>short(used)+' kW / '+short(cap)+' kW';
 roomMetrics.innerHTML='<div class="overview-metric" data-room-metric="devices"><span>上架设备</span><strong>'+s.deviceCount+' <small>台</small></strong><small>'+room.racks.length+' 个机柜</small></div>'+
  '<div class="overview-metric" data-room-metric="u"><span>剩余 / 总 U 位 '+info('uCapacityInfo',uNote)+'</span><strong>'+s.u.available+' U / '+s.u.total+' U</strong><small>已预留 '+s.u.reserved+' U 间隔'+(s.u.spacingIssues?' · '+s.u.spacingIssues+' 处紧邻':'')+'</small></div>'+
   '<div class="overview-metric" data-room-metric="power"><span>所用功率 / 上限 '+info('powerCapacityInfo',powerNote)+'</span><strong class="power-'+s.power.status+'">'+esc(ratio(s.power.used,s.power.capacity))+'</strong><small>'+warning(s.power.status)+(s.power.estimatedDevices?'含 '+s.power.estimatedDevices+' 台暂估功率':'设备功率已录入')+(s.power.estimatedCapacity?' · 上限估算':' · 上限已录入')+'</small></div>'+
   '<div class="overview-metric" data-room-metric="cooling"><span>所用制冷量 / 上限 '+info('coolingCapacityInfo',coolingNote)+'</span><strong class="power-'+s.cooling.status+'">'+esc(ratio(s.cooling.used,s.cooling.capacity))+'</strong><small>'+warning(s.cooling.status)+'估算热负荷'+(s.cooling.estimatedCapacity?' · 上限估算':' · 上限已录入')+'</small></div>';
}
function powerRatio(plan){return (plan.missingPower?'≥':'')+formatPower(plan.known)+' / '+(plan.capacity==null?'未知':formatPower(plan.capacity))}
function powerDescription(plan){const status={normal:'未超过 80%',warning:'超过 80%',danger:'超过容量',unknown:'数据不完整'}[plan.status];return status+(plan.approximateCapacity?' · 上限估算':'')+(plan.missingPower?' · '+plan.missingPower+' 台功率未知':'')+(plan.assumedFactor?' · 缺失的功率因数按 1 估算':'')+(plan.assumedPaths?' · '+plan.assumedPaths+' 路使用默认规格':'')}
function powerInline(plan,label){return '<span class="power-inline power-'+plan.status+'">'+esc(label+' '+powerRatio(plan))+'</span>'}
const deviceTypes=[
 {id:'server',name:'服务器'},{id:'switch',name:'交换机'},{id:'router',name:'路由器'},
 {id:'firewall',name:'防火墙'},{id:'patchPanel',name:'配线架'},{id:'pdu',name:'PDU'},
 {id:'kvm',name:'KVM'},{id:'storage',name:'存储'},{id:'ups',name:'UPS'},
 {id:'blank',name:'盲板'},{id:'other',name:'其他'}
];
const devicePalette={server:'#2466ad',switch:'#9349b8',router:'#098b87',firewall:'#ca4f5b',patchPanel:'#6d788c',pdu:'#b95e39',kvm:'#5a64b1',storage:'#bd8018',ups:'#a86247',blank:'#84949d',other:'#60788b'};
function allDeviceTypes(){return [...deviceTypes,...(project?.data.customDeviceTypes||[])]}
function deviceTypeName(type){return allDeviceTypes().find(x=>x.id===type)?.name||type||'未分类'}
function deviceColor(d){
 return /^#[0-9a-f]{6}$/i.test(d.color||'')?d.color:(allDeviceTypes().find(t=>t.id===d.type)?.color||devicePalette[d.type]||devicePalette.other);
}
function deviceFieldValue(d,key){
 switch(key){
  case 'power':return devicePower(d);
  case 'powerFactor':return d.powerFactor==null?'':('功率因数 '+d.powerFactor);
  case 'weight':return d.weight==null?'':('重量 '+d.weight+' kg');
  case 'vendor':return d.vendor?('厂商 '+d.vendor):'';
  case 'model':return d.model?('型号 '+d.model):'';
  case 'serialNumber':return d.serialNumber?('序列号 '+d.serialNumber):'';
  case 'assetTag':return d.assetTag?('资产 '+d.assetTag):'';
  case 'ipAddresses':return (d.ipAddresses||[]).length?('IP '+d.ipAddresses.join('、')):'';
  case 'installedAt':return d.installedAt?('安装 '+d.installedAt):'';
  case 'position':return 'U'+d.start+'–U'+(d.start+d.height-1)+' · '+d.height+'U';
  case 'connections':return (d.powerConnections||[]).length?('接线 '+d.powerConnections.map(c=>c.pduId+(c.socket==null?'（插孔未指定）':' #'+c.socket)).join('、')):'';
  case 'color':return d.color?('颜色 '+d.color):'';
  case 'notes':return d.notes?('备注 '+d.notes):'';
  default:return '';
 }
}
const deviceInfoPopover=document.createElement('div');deviceInfoPopover.id='uDevicePopover';deviceInfoPopover.className='u-device-popover';deviceInfoPopover.hidden=true;deviceInfoPopover.setAttribute('role','tooltip');document.body.appendChild(deviceInfoPopover);
function hideDeviceInfo(){deviceInfoPopover.hidden=true}
function scrollDeviceIntoView(id){
 const detail=$('#details'),target=[...detail.querySelectorAll('[data-elevation-device]')].find(e=>e.dataset.elevationDevice===id);if(!target)return;
 const area=detail.getBoundingClientRect(),box=target.getBoundingClientRect(),top=area.top+8;
 if(box.top<top||box.bottom>area.bottom)detail.scrollTop+=box.top-top-(area.bottom-top-box.height)/2;
}
function showDeviceInfo(device,target){
 if(!device||!target||$('#editor').open)return;
 const values=uFieldDefinitions.map(([key])=>deviceFieldValue(device,key)).filter(Boolean);
 deviceInfoPopover.innerHTML='<strong>'+esc(device.name)+'</strong><div class="u-popover-type">'+esc(deviceTypeName(device.type))+'</div>'+values.map(value=>'<div>'+esc(value)+'</div>').join('');
 deviceInfoPopover.hidden=false;const rect=target.getBoundingClientRect(),width=deviceInfoPopover.offsetWidth,height=deviceInfoPopover.offsetHeight;
 const left=rect.left>=width+12?rect.left-width-10:Math.min(innerWidth-width-8,rect.right+10),top=Math.max(8,Math.min(innerHeight-height-8,rect.top));
 deviceInfoPopover.style.left=Math.max(8,left)+'px';deviceInfoPopover.style.top=top+'px';
}
window.addEventListener('scroll',()=>{
 if(deviceInfoPopover.hidden)return;const target=$('#details [data-elevation-device]:hover')||$('#details [data-elevation-device]:focus');
 if(target)showDeviceInfo(rack?.devices.find(d=>d.id===target.dataset.elevationDevice),target);else hideDeviceInfo();
},true);window.addEventListener('resize',hideDeviceInfo);
function rackDetails(r){
 const used=r.devices.reduce((n,d)=>n+d.height,0),plan=DCIMMetrics.assessRackPdu(r),powerPlan=DCIMMetrics.planningRackPower(r);
 const count=r.devices.length,limitText=plan.limits.map((v,i)=>(i?'R':'L')+' 路 '+(v==null?'未知':v.toLocaleString('zh-CN')+' VA')).join(' · ');
 const selectTypes=[...new Set(r.devices.map(d=>d.type||'other'))];
 const batch=deviceSelectionMode&&count?'<div class="batch-actions"><button id="selectDevices">全选</button><select id="selectByType" aria-label="按类型选择设备"><option value="">按类型选择</option>'+selectTypes.map(t=>'<option value="'+esc(t)+'">'+esc(deviceTypeName(t))+'</option>').join('')+'</select><button id="batchShift">调整 U 位</button><button id="batchCopy">复制到</button><button id="batchMove">迁移到</button><button id="batchEdit">批量编辑</button><button id="batchDelete">删除选中</button><span class="muted">已选 '+selectedDevices.size+' 台</span></div>':'';
 const selected=selectedUs.slice().sort((a,b)=>a-b);
 const invalidSelection=selected.some(u=>r.devices.some(d=>u>=d.start&&u<d.start+d.height));
 const selection=role==='editor'&&selected.length?'<div class="u-selection '+(invalidSelection?'invalid':'')+'"><span title="'+esc(selected.map(u=>'U'+u).join('、'))+'">已选择 '+esc(selected.slice(0,5).map(u=>'U'+u).join('、')+(selected.length>5?'、…':''))+'</span><button id="addFromSelection" '+(invalidSelection?'disabled':'')+'>在所选 U 位上架</button><button id="clearUSelection">取消选择</button></div>':'';
 const fields='<details class="u-field-picker" data-detail-section="uFields"><summary>显示字段</summary><div class="u-field-options"><label><input type="checkbox" checked disabled> 名称</label><label><input type="checkbox" checked disabled> 设备类型</label>'+uFieldDefinitions.map(([key,label])=>'<label><input type="checkbox" data-u-field="'+key+'" '+(uVisibleFields.has(key)?'checked':'')+'> '+esc(label)+'</label>').join('')+'<p>名称与设备类型始终显示；设置保存在当前浏览器。</p></div></details>';
 const columns=r.u>55?2:1, rows=Math.ceil(r.u/columns);
 let grid='';
 for(let u=r.u;u>=1;u--){
  const column=Math.floor((r.u-u)/rows),row=(r.u-u)%rows+1,d=r.devices.find(x=>u>=x.start&&u<x.start+x.height),chosen=selectedUs.includes(u),numberColumn=column*2+1,deviceColumn=numberColumn+1;
  const selectionClass=chosen?(invalidSelection?'u-invalid-selected':'u-selected'):'';
  grid+='<div class="u-index '+(d?'is-occupied ':'is-free ')+selectionClass+'" data-u-index="'+u+'" data-u-column="'+column+'" style="grid-row:'+row+';grid-column:'+numberColumn+(d?';--u-slot-color:'+deviceColor(d):'')+'" title="'+esc(d?'U'+u+' · '+d.name:'U'+u+' · 空闲')+'">'+u+'</div>';
  if(!d)grid+='<button type="button" class="u-empty '+selectionClass+'" data-free-u="'+u+'" style="grid-row:'+row+';grid-column:'+deviceColumn+'" '+(role!=='editor'?'disabled':'')+' aria-label="U'+u+' 空闲"></button>';
  else if(u===d.start+d.height-1||row===1){
   const segmentBottom=Math.max(d.start,r.u-(column+1)*rows+1),segmentHeight=u-segmentBottom+1,first=u===d.start+d.height-1;
   const metadata=[deviceTypeName(d.type),...uFieldDefinitions.filter(([key])=>key!=='power'&&uVisibleFields.has(key)).map(([key])=>deviceFieldValue(d,key))].filter(Boolean).join(' · ');
   const invalidDevice=invalidSelection&&selected.some(n=>n>=d.start&&n<d.start+d.height);
   grid+='<div class="u-device '+(d.id===focusedDeviceId?'focused ':'')+(selectedDevices.has(d.id)?'u-device-selected ':'')+(invalidDevice?'u-invalid-range':'')+'" '+(first?'data-device-card':'data-device-segment')+'="'+esc(d.id)+'" data-height="'+segmentHeight+'" style="grid-row:'+row+' / span '+segmentHeight+';grid-column:'+deviceColumn+';--device-color:'+deviceColor(d)+'">'+(deviceSelectionMode&&first?'<input type="checkbox" aria-label="选择 '+esc(d.name)+'" data-device-select="'+esc(d.id)+'" '+(selectedDevices.has(d.id)?'checked':'')+'>':'')+'<button type="button" class="u-device-hit" data-elevation-device="'+esc(d.id)+'" aria-describedby="uDevicePopover"><span class="u-device-line"><strong>'+(first?esc(d.name):'↳ 同一设备')+'</strong>'+(first&&uVisibleFields.has('power')?'<span>'+esc(devicePower(d))+'</span>':'')+'</span><span class="u-device-meta">'+(first?esc(metadata):'跨栏延续')+'</span></button></div>';
  }
 }
 const viewing=role!=='editor'&&focusedDeviceId?r.devices.find(d=>d.id===focusedDeviceId):null;
 const preview=viewing?'<div class="device-preview" id="devicePreview"><strong>'+esc(viewing.name)+'</strong><p class="muted">'+esc([deviceTypeName(viewing.type),viewing.vendor,viewing.model,viewing.serialNumber,viewing.assetTag,...(viewing.ipAddresses||[])].filter(Boolean).join(' · '))+'</p><p class="muted">'+esc(devicePower(viewing))+' · '+esc(viewing.weight==null?'重量未知':viewing.weight+' kg')+'</p>'+connectionDetails(r,viewing)+(viewing.notes?'<p>'+esc(viewing.notes)+'</p>':'')+'</div>':'';
 const comparison='<div class="pdu-plan"><div class="detail-line"><span>PDU 单路容量比较</span><strong>'+esc(plan.decision)+'</strong></div><p class="muted">'+esc(limitText)+'（按铭牌视在容量的 80% 规划）</p><p class="muted">'+(plan.load==null?'设备视在负载未知':'设备视在负载 '+Math.round(plan.load).toLocaleString('zh-CN')+' VA')+(plan.reasons.length?' · '+esc(plan.reasons.join('；')):'')+'</p><p class="muted">仅覆盖 PDU，不计相位不平衡，不验证断路器或上游独立性。</p></div>';
 const kinds=[...new Set(r.devices.map(d=>d.type||'other'))];
 const legend='<div class="u-type-legend" aria-label="U 位状态和设备类型颜色"><span class="u-occupancy-key"><i class="used"></i>已上架</span><span class="u-occupancy-key"><i class="free"></i>空 U 位</span>'+kinds.map(type=>'<span><i style="--legend-color:'+deviceColor({type})+'"></i>'+esc(deviceTypeName(type))+'</span>').join('')+'</div>';
 const extraKeys=uFieldDefinitions.filter(([key])=>key!=='power'&&uVisibleFields.has(key));
 const extraDetails=extraKeys.length?'<section class="u-extra-details"><h3>已选设备字段</h3><p class="muted">机柜图保持原有大小；在此查看完整字段。</p>'+r.devices.map(d=>{const values=extraKeys.map(([key])=>deviceFieldValue(d,key)).filter(Boolean);return '<div class="u-extra-row"><strong>'+esc(d.name)+'</strong><small>'+esc(deviceTypeName(d.type)+' · U'+d.start+'–U'+(d.start+d.height-1))+'</small><span>'+esc(values.join(' · ')||'所选字段未录入')+'</span></div>'}).join('')+(r.devices.length?'':'<p class="muted">暂无设备</p>')+'</section>':'';
 const rename=role==='editor'?'<button id="detailRenameRack" class="object-edit" type="button">'+editIcon+'<span>编辑机柜</span></button>':'';
  const navigation='<nav class="rack-section-nav" aria-label="跳转到机柜详情位置"><button type="button" id="rackUSlotShortcut">机柜 U 位图</button><button type="button" id="rackPowerShortcut">供电 / PDU ↓</button></nav>';
 return '<div class="rack-detail"><div class="rack-detail-toolbar"><div class="detail-header"><div class="rack-identity"><span class="eyebrow">机柜详情</span><div class="rack-name"><h2 title="'+esc(r.name)+'">'+esc(r.name)+'</h2>'+rename+'</div></div><div class="rack-quick-stats"><span>'+used+' U / '+r.u+' U</span>'+powerInline(powerPlan,'功率')+'<small>'+esc(powerDescription(powerPlan))+'</small></div></div><div class="u-heading">'+navigation+'<span>'+count+' 台设备 · U1 在底部'+(columns>1?' · 从左到右':'')+'</span>'+fields+(role==='editor'?'<button type="button" id="addDevice">上架设备</button><button type="button" id="uSelectMode" aria-pressed="'+deviceSelectionMode+'">'+(deviceSelectionMode?'完成选择':'选择设备')+'</button>':'')+'</div><p class="u-help">'+(role==='editor'?(deviceSelectionMode?'点击多选设备，拖动所选设备调整 U 位':'点击设备编辑 · 悬停查看详情 · 拖选空位上架 · 选择设备可批量操作'):'悬停或点击设备查看详情')+'</p>'+legend+preview+selection+(deviceSelectionMode?batch:'')+(uOperationMessage?'<p class="u-operation-message">'+esc(uOperationMessage)+'</p>':'')+'</div><div class="elevation-container"><div class="elevation-grid" style="--u-rows:'+rows+';--u-columns:'+columns+'">'+grid+'</div><span id="uDragStatus" class="u-drag-status" hidden></span></div>'+extraDetails+'<details class="detail-disclosure" data-detail-section="pdu"><summary>PDU 与配电出线 · '+(r.pdus||[]).length+'</summary>'+pduDetails(r,powerPlan)+comparison+'<button type="button" id="rackBackToU" class="rack-return">↑ 回到机柜 U 位图</button></details></div>';
}
function nextDeviceRange(r){
 for(const height of [2,1])for(let start=1;start+height-1<=r.u;start++)if(!r.devices.some(d=>start<d.start+d.height+1&&d.start<start+height+1))return {start,height};
 return null;
}
let cancelUDrag=null;
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&cancelUDrag){cancelUDrag();event.preventDefault();event.stopImmediatePropagation()}});
function bindUEvents(){
 const grid=$('#details .elevation-grid');if(!grid)return;
 $('#details').querySelectorAll('[data-u-field]').forEach(input=>input.onchange=()=>{if(input.checked)uVisibleFields.add(input.dataset.uField);else uVisibleFields.delete(input.dataset.uField);try{localStorage.setItem('dcim-u-visible-fields',JSON.stringify([...uVisibleFields]))}catch{}render()});
 const mode=$('#uSelectMode');if(mode)mode.onclick=()=>{deviceSelectionMode=!deviceSelectionMode;selectedDevices.clear();lastDeviceAnchor=null;uOperationMessage='';render()};
 function pick(u,extend){if(extend&&lastSelectedU!=null){const a=Math.min(u,lastSelectedU),b=Math.max(u,lastSelectedU);selectedUs=Array.from({length:b-a+1},(_,i)=>a+i)}else{selectedUs=selectedUs.includes(u)?selectedUs.filter(x=>x!==u):[...selectedUs,u];lastSelectedU=u}uOperationMessage='';render()}
 function selectDevice(d,extend){
  if(extend&&lastDeviceAnchor!=null){const a=Math.min(d.start,lastDeviceAnchor),b=Math.max(d.start+d.height-1,lastDeviceAnchor);rack.devices.filter(x=>x.start<=b&&x.start+x.height-1>=a).forEach(x=>selectedDevices.add(x.id))}
  else{if(selectedDevices.has(d.id))selectedDevices.delete(d.id);else selectedDevices.add(d.id);lastDeviceAnchor=d.start}
  focusedDeviceId=d.id;uOperationMessage='';render();if(selectedDevices.has(d.id))requestAnimationFrame(()=>{const target=[...document.querySelectorAll('[data-elevation-device]')].find(e=>e.dataset.elevationDevice===d.id);showDeviceInfo(d,target)});
 }
 grid.querySelectorAll('[data-elevation-device]').forEach(b=>b.onclick=e=>{
  if(suppressUClick)return;const d=rack.devices.find(x=>x.id===b.dataset.elevationDevice);if(!d)return;
  if(role==='editor'&&deviceSelectionMode){selectDevice(d,e.shiftKey);return}
  focusedDeviceId=d.id;if(role==='editor'){hideDeviceInfo();deviceEditor(d)}else {render();$('#devicePreview')?.scrollIntoView({block:'nearest'})}
 });
 grid.querySelectorAll('[data-elevation-device]').forEach(b=>{const show=()=>showDeviceInfo(rack?.devices.find(x=>x.id===b.dataset.elevationDevice),b);b.addEventListener('pointerenter',show);b.addEventListener('pointerleave',hideDeviceInfo);b.addEventListener('focus',show);b.addEventListener('blur',hideDeviceInfo)});
 grid.querySelectorAll('[data-free-u]').forEach(b=>b.onclick=e=>{if(role==='editor'&&!suppressUClick)pick(Number(b.dataset.freeU),e.shiftKey)});
 const columns=rack.u>55?2:1,rows=Math.ceil(rack.u/columns),indices=[...grid.querySelectorAll('[data-u-index]')],status=$('#uDragStatus');
 function uAt(event){
  const bounds=grid.getBoundingClientRect(),column=Math.max(0,Math.min(columns-1,Math.floor((event.clientX-bounds.left)/Math.max(1,bounds.width/columns))));
  const options=indices.filter(x=>Number(x.dataset.uColumn)===column);let best=null,distance=Infinity;
  for(const el of options){const r=el.getBoundingClientRect(),delta=Math.abs(event.clientY-(r.top+r.bottom)/2);if(delta<distance){distance=delta;best=Number(el.dataset.uIndex)}}
  return best;
 }
 function previewFree(a,b){
  const low=Math.min(a,b),high=Math.max(a,b),invalid=rack.devices.some(d=>d.start<=high&&d.start+d.height-1>=low);
  for(const el of grid.querySelectorAll('[data-u-index],[data-free-u]')){const u=Number(el.dataset.uIndex||el.dataset.freeU),active=u>=low&&u<=high;el.classList.toggle('u-live-selected',active&&!invalid);el.classList.toggle('u-live-invalid',active&&invalid)}
  status.hidden=false;status.textContent='U'+low+'–U'+high+(invalid?' · 包含已占用 U 位':' · 松开选择');return invalid;
 }
 function previewDevices(devices,delta){
  grid.querySelectorAll('.u-drag-ghost').forEach(el=>el.remove());
  const selected=new Set(devices.map(d=>d.id)),other=rack.devices.filter(d=>!selected.has(d.id));
  const bad=devices.some(d=>d.start+delta<1||d.start+delta+d.height-1>rack.u||other.some(x=>d.start+delta<x.start+x.height&&x.start<d.start+delta+d.height));
  for(const d of devices){let top=Math.min(rack.u,d.start+delta+d.height-1),bottom=Math.max(1,d.start+delta);while(top>=bottom){const column=Math.floor((rack.u-top)/rows),row=(rack.u-top)%rows+1,end=Math.max(bottom,rack.u-(column+1)*rows+1),ghost=document.createElement('div');ghost.className='u-drag-ghost '+(bad?'invalid':'valid');ghost.style.gridColumn=column*2+2;ghost.style.gridRow=row+' / span '+(top-end+1);ghost.textContent=d.name;grid.appendChild(ghost);top=end-1}}
  status.hidden=false;status.textContent=bad?'U 位冲突或超出机柜范围':(delta?'移动 '+(delta>0?'+':'')+delta+' U · 松开确认':'拖动选择目标 U 位');return bad;
 }
 let gesture=null,autoScrollFrame=0,lastUEvent=null;
 function stopAutoScroll(){if(autoScrollFrame)cancelAnimationFrame(autoScrollFrame);autoScrollFrame=0;lastUEvent=null}
 function resetPreview(){grid.querySelectorAll('.u-live-selected,.u-live-invalid').forEach(el=>el.classList.remove('u-live-selected','u-live-invalid'));grid.querySelectorAll('.u-drag-ghost').forEach(el=>el.remove());status.hidden=true}
 function cancelGesture(){if(!gesture)return;gesture=null;cancelUDrag=null;stopAutoScroll();resetPreview();uOperationMessage='已取消拖动';render()}
 function updateDrag(event){
  const next=uAt(event);if(next==null)return;gesture.finish=next;gesture.moved=gesture.moved||Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)>3;
  if(gesture.kind==='free')gesture.bad=previewFree(gesture.start,next);
  else if(gesture.moved){gesture.delta=next-gesture.start;gesture.bad=previewDevices(gesture.chosen,gesture.delta)}
 }
 function autoScroll(){
  autoScrollFrame=0;if(!gesture||!lastUEvent)return;const detail=$('#details'),rect=detail.getBoundingClientRect(),edge=36,y=lastUEvent.clientY;
  const amount=y<rect.top+edge?-Math.min(16,Math.max(0,rect.top+edge-y)/2):y>rect.bottom-edge?Math.min(16,Math.max(0,y-(rect.bottom-edge))/2):0;
  if(!amount)return;const before=detail.scrollTop;detail.scrollTop+=amount;if(detail.scrollTop!==before){gesture.moved=true;updateDrag(lastUEvent);autoScrollFrame=requestAnimationFrame(autoScroll)}
 }
 grid.addEventListener('pointerdown',event=>{
  if(role!=='editor'||event.button!==0||event.target.closest('[data-device-select]'))return;
  const cell=event.target.closest('[data-free-u]'),deviceElement=event.target.closest('[data-elevation-device]');
  if(cell){const start=Number(cell.dataset.freeU);gesture={kind:'free',id:event.pointerId,start,finish:start,x:event.clientX,y:event.clientY,shift:event.shiftKey};previewFree(start,start)}
  else if(deviceSelectionMode&&deviceElement){const d=rack.devices.find(x=>x.id===deviceElement.dataset.elevationDevice);if(!d)return;const chosen=selectedDevices.has(d.id)?rack.devices.filter(x=>selectedDevices.has(x.id)):[d];gesture={kind:'device',id:event.pointerId,device:d,chosen,start:uAt(event),finish:uAt(event),x:event.clientX,y:event.clientY,shift:event.shiftKey,delta:0,bad:false}}
  else return;
  cancelUDrag=cancelGesture;grid.setPointerCapture(event.pointerId);event.preventDefault();
 });
 grid.addEventListener('pointermove',event=>{
  if(!gesture||gesture.id!==event.pointerId)return;lastUEvent={clientX:event.clientX,clientY:event.clientY};updateDrag(lastUEvent);if(!autoScrollFrame)autoScrollFrame=requestAnimationFrame(autoScroll);
 });
 grid.addEventListener('pointerup',event=>{
  if(!gesture||gesture.id!==event.pointerId)return;const done=gesture;gesture=null;cancelUDrag=null;stopAutoScroll();resetPreview();suppressUClick=true;setTimeout(()=>{suppressUClick=false},0);
  if(done.kind==='free'){
   if(done.moved&&done.finish!==done.start){const a=Math.min(done.start,done.finish),b=Math.max(done.start,done.finish);selectedUs=Array.from({length:b-a+1},(_,i)=>a+i);lastSelectedU=done.finish;uOperationMessage=done.bad?'所选范围包含已占用 U 位，请重新选择。':'';render()}
   else pick(done.start,done.shift);
  }else if(!done.moved)selectDevice(done.device,done.shift);
  else if(done.bad){uOperationMessage='目标 U 位冲突或超出机柜范围，设备未移动。';render()}
  else if(done.delta){done.chosen.forEach(d=>{d.start+=done.delta});selectedDevices=new Set(done.chosen.map(d=>d.id));uOperationMessage='已调整 '+done.chosen.length+' 台设备，请保存修改。';changed();render()}
  else render();
 });
 grid.addEventListener('pointercancel',()=>cancelGesture());
 const add=$('#addFromSelection');if(add)add.onclick=()=>{
  const ordered=selectedUs.slice().sort((a,b)=>a-b);
  if(!ordered.every((u,i)=>!i||u===ordered[i-1]+1)){notifyUser('请选择连续的 U 位');return}
  if(ordered.some(u=>rack.devices.some(d=>u>=d.start&&u<d.start+d.height))){notifyUser('选择范围包含已占用 U 位，请重新选择');return}
  deviceEditor(null,ordered[0],ordered.length);
 };
 const clear=$('#clearUSelection');if(clear)clear.onclick=()=>{selectedUs=[];lastSelectedU=null;uOperationMessage='';$('#details').scrollTop=0;render()};
}
function renderSearchMatches(query,racks){
 const el=$('#searchMatches');if(!query){el.hidden=true;el.innerHTML='';return}
 const foundRacks=racks.filter(r=>r.name.toLowerCase().includes(query));
 const facilities=(room?.facilities||[]).filter(f=>(f.name+' '+(f.kind==='ac'?'空调':'配电柜')).toLowerCase().includes(query));
 const devices=[];for(const r of racks)for(const d of r.devices){const text=[d.name,d.type,deviceTypeName(d.type),d.vendor,d.model,d.serialNumber,d.assetTag,...(d.ipAddresses||[])].filter(Boolean).join(' ').toLowerCase();if(text.includes(query))devices.push({r,d})}
 const all=[...foundRacks.map(r=>({kind:'rack',r})),...facilities.map(f=>({kind:'facility',f})),...devices.map(x=>({kind:'device',...x}))];
  el.hidden=false;el.innerHTML='<div class="search-matches-title">当前机房 · 匹配 '+all.length+' 项'+(all.length>30?' · 显示前 30 项，请输入更具体的名称':'')+'</div>'+all.slice(0,30).map(x=>x.kind==='rack'?'<button class="search-result" data-search-rack="'+esc(x.r.id)+'">'+esc(x.r.name)+'<small>机柜 · '+x.r.u+' U · X '+x.r.x+' / Y '+x.r.y+' mm</small></button>':x.kind==='facility'?'<button class="search-result" data-search-facility="'+esc(x.f.id)+'">'+esc(x.f.name)+'<small>设施 · '+(x.f.kind==='ac'?'空调':'配电柜')+' · X '+x.f.x+' / Y '+x.f.y+' mm</small></button>':'<button class="search-result" data-result-rack="'+esc(x.r.id)+'" data-result-device="'+esc(x.d.id)+'">'+esc(x.d.name)+'<small>'+esc(deviceTypeName(x.d.type))+' · '+esc(x.r.name)+' · U'+x.d.start+'–U'+(x.d.start+x.d.height-1)+' · '+esc(devicePower(x.d))+'</small></button>').join('')+(all.length?'':'<p class="muted">当前机房没有匹配结果</p>');
 el.querySelectorAll('[data-search-rack]').forEach(b=>b.onclick=()=>{const item=racks.find(r=>r.id===b.dataset.searchRack);$('#search').value='';selectSpatial(item)});
 el.querySelectorAll('[data-search-facility]').forEach(b=>b.onclick=()=>{const item=(room.facilities||[]).find(f=>f.id===b.dataset.searchFacility);$('#search').value='';selectSpatial(item)});
 el.querySelectorAll('[data-result-device]').forEach(b=>b.onclick=()=>locateDevice(b.dataset.resultRack,b.dataset.resultDevice,true));
}
function locateDevice(rid,did,fly){
 const target=room?.racks.find(r=>r.id===rid),device=target?.devices.find(d=>d.id===did);if(!device)return;
 rack=target;facility=null;sceneSelection=new Set(spatialUnit(target));selectedModuleId=matchingSelectedModule()?.id||null;focusedDeviceId=did;$('#search').value='';
 if(fly){setViewMode('anchor');focusRackInScene(target)}
 render();
 requestAnimationFrame(()=>scrollDeviceIntoView(did));
 if(window.matchMedia('(max-width:950px)').matches)focusDetailsIfNarrow();
}
function connectionProblems(r){
 const issues=[],pdus=new Map((r.pdus||[]).map(p=>[p.id,p])),seen=new Set();
 for(const d of r.devices)for(const c of d.powerConnections||[]){
  const p=pdus.get(c.pduId),key=c.pduId+' / '+c.socket;
  let reason=!p?'PDU 不存在':c.socket==null?'':!Number.isInteger(c.socket)||c.socket<1||c.socket>p.socketCount?'插孔编号无效':seen.has(key)?'插孔被重复使用':'';
  if(reason)issues.push({rack:r,device:d,connection:c,reason});if(c.socket!=null)seen.add(key);
 }
 return issues;
}
function renderMigrationAlerts(){
 const el=$('#migrationAlerts');let shortcut=$('#alertBadge');if(!shortcut){shortcut=document.createElement('button');shortcut.id='alertBadge';shortcut.type='button';$('#summary').insertAdjacentElement('afterend',shortcut)}
 if(!room){el.innerHTML='';shortcut.hidden=true;return}
 const bad=room.racks.flatMap(connectionProblems),unknown=room.racks.flatMap(r=>r.devices.filter(d=>d.power==null).map(d=>({rack:r,device:d})));
 shortcut.hidden=!bad.length;shortcut.textContent=bad.length+' 条接线待核对';shortcut.onclick=()=>{if(document.querySelector('.layout').classList.contains('scene-expanded'))$('#sceneExpand')?.click();requestAnimationFrame(()=>el.scrollIntoView({block:'nearest',behavior:'smooth'}))};
 if(!bad.length&&!unknown.length){el.innerHTML='';return}
 const racks=[...new Map(bad.map(x=>[x.rack.id,x.rack])).values()];
 el.innerHTML='<div class="migration-alert">'+(bad.length?'有 '+bad.length+' 条接线存在 PDU 或插孔问题： '+racks.map(r=>'<button data-issue-rack="'+esc(r.id)+'">'+esc(r.name)+'</button>').join(' ')+' ':'')+(unknown.length?'<button type="button" data-show-unknown aria-expanded="false">'+unknown.length+' 台设备功率未知 ▾</button><div id="unknownPowerList" class="unknown-list" hidden>'+unknown.map(({rack:r,device:d})=>'<button data-unknown-rack="'+esc(r.id)+'" data-unknown-device="'+esc(d.id)+'">'+esc(r.name)+' · '+esc(d.name)+' · U'+d.start+'</button>').join('')+'</div>':'')+'</div>';
 el.querySelectorAll('[data-issue-rack]').forEach(b=>b.onclick=()=>{const issue=bad.find(x=>x.rack.id===b.dataset.issueRack);if(issue)locateDevice(issue.rack.id,issue.device.id,true)});
 const toggle=el.querySelector('[data-show-unknown]');if(toggle)toggle.onclick=()=>{const list=$('#unknownPowerList');list.hidden=!list.hidden;toggle.setAttribute('aria-expanded',!list.hidden)};
 el.querySelectorAll('[data-unknown-device]').forEach(b=>b.onclick=()=>locateDevice(b.dataset.unknownRack,b.dataset.unknownDevice,true));
}
function validateSpace(r,values,ignore){
 if(values.x<0||values.y<0||values.x+values.width>r.width||values.y+values.depth>r.depth)throw Error('设备超出机房边界，请调整坐标或尺寸');
 if(values.physicalHeight!=null&&values.physicalHeight>r.height)throw Error('高度超过机房高度');
 const all=[...r.racks,...(r.facilities||[])];
 const conflict=all.find(o=>o!==ignore&&values.x<o.x+o.width&&o.x<values.x+values.width&&values.y<o.y+o.depth&&o.y<values.y+values.depth);
 if(conflict)throw Error('与 '+conflict.name+' 发生空间重叠，请调整位置');
}
function defaultRackPosition(){
 for(let y=0,attempts=0;y+1000<=room.depth&&attempts<10000;y+=1000)
  for(let x=0;x+600<=room.width&&attempts++<10000;x+=600){
   if(![...room.racks,...(room.facilities||[])].some(o=>x<o.x+o.width&&o.x<x+600&&y<o.y+o.depth&&o.y<y+1000))return {x,y};
  }
 return {x:0,y:0};
}
function facilityEditor(f){
 const kinds=['ac','powerCabinet'];
 const fields=[str('name','名称',f?.name||'设施')];
 if(!f)fields.push({key:'kind',label:'类型',value:1,type:'number',options:['空调','配电柜']});
 fields.push(num('x','X 坐标 (mm)',f?.x??0,0,100000),num('y','Y 坐标 (mm)',f?.y??0,0,100000),num('width','宽度 (mm)',f?.width??600,100,3000),num('depth','深度 (mm)',f?.depth??1000,100,3000),num('physicalHeight','高度 (mm)',f?.physicalHeight??2000,100,20000));
 form(f?'编辑设施位置':'添加机房设施',fields,v=>{
  validateSpace(room,v,f);
  if(f){Object.assign(f,v);const unit=(room.coolingUnits||[]).find(u=>u.facilityId===f.id),node=(room.powerNodes||[]).find(n=>n.facilityId===f.id);if(unit)unit.name=v.name;if(node)node.name=v.name}
  else{const kind=kinds[v.kind-1];delete v.kind;facility={id:uid(),kind,...v,reference:{breakers:[]}};room.facilities=room.facilities||[];room.facilities.push(facility);rack=null;
   if(kind==='ac'){room.coolingUnits=room.coolingUnits||[];room.coolingUnits.push({id:uid(),facilityId:facility.id,name:v.name,status:'未知',capacity:null})}
   else{room.powerNodes=room.powerNodes||[];room.powerNodes.push({id:uid(),facilityId:facility.id,name:v.name,kind:'配电',parent:null,capacity:null,breakers:[]})}
  }
 });
 if(f)showEditorDelete('删除设施',()=>removeSpatialObjects([f]));
}
$('#newFacility').onclick=()=>{if(room){facilityEditor()}else notifyUser('请先选择机房')};
function breakerTargetRack(b){
 if(!b)return null;
 return b.targetRackId?(room?.racks||[]).find(r=>r.id===b.targetRackId)||null:(room?.racks||[]).find(r=>r.sourceId&&r.sourceId===b.targetCabinetId)||null;
}
function breakerTargetsRack(b,r){return !!r&&(b.targetRackId?b.targetRackId===r.id:!!r.sourceId&&b.targetCabinetId===r.sourceId)}
function breakerTargetLabel(b){
 const target=breakerTargetRack(b),id=b.targetRackId||b.targetCabinetId;
 return target?target.name:id?'未匹配的机柜（原记录：'+id+'）':'';
}
function facilityDetails(f){
 const editor=role==='editor',edit=editor?'<button id="editFacility" class="object-edit" type="button">'+editIcon+'<span>编辑设施</span></button>':'';
 const metric=(label,value)=>'<div class="facility-metric"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></div>';
 let info='';
 if(f.kind==='ac'){
  const unit=(room.coolingUnits||[]).find(u=>u.facilityId===f.id),spec=unit?.acSpec||{};
  const sensible=unit?.capacity!=null&&spec.shr!=null?unit.capacity*spec.shr/1000:null,delta=spec.returnAirTemp!=null&&spec.supplyAirTemp!=null?spec.returnAirTemp-spec.supplyAirTemp:null;
  const airHeat=delta!=null&&spec.airflowCMH!=null?delta*spec.airflowCMH/3000:null,cop=unit?.capacity!=null&&spec.powerConsumptionKW>0?unit.capacity/1000/spec.powerConsumptionKW:null;
  const air=(value)=>value==null?'未录入':value+' ℃',redundancy=({active:'主用',standby:'备用'})[spec.redundancyRole]||spec.redundancyRole||'未录入',coolingType=({air:'风冷',water:'水冷',glycol:'乙二醇',refrigerant:'制冷剂'})[spec.coolingType]||spec.coolingType||'未录入';
  info='<section class="facility-section"><div class="facility-section-heading"><h3>制冷参数</h3>'+(editor?'<button id="editFacilityCooling" class="object-edit" type="button">'+editIcon+'<span>编辑制冷参数</span></button>':'')+'</div><div class="facility-metrics">'+metric('运行状态',unit?.status||'未录入')+metric('铭牌制冷量',unit?.capacity==null?'未录入':formatPower(unit.capacity))+metric('显热制冷量',sensible==null?'未录入':sensible.toFixed(2)+' kW')+metric('机组功耗',spec.powerConsumptionKW==null?'未录入':spec.powerConsumptionKW+' kW')+metric('送风 / 回风',air(spec.supplyAirTemp)+' / '+air(spec.returnAirTemp))+metric('送风量',spec.airflowCMH==null?'未录入':spec.airflowCMH+' m³/h')+metric('显热比',spec.shr??'未录入')+metric('冗余角色',redundancy)+metric('冷却方式',coolingType)+'</div><p class="facility-secondary">COP '+esc(cop==null?'未录入':cop.toFixed(2))+' · 按风量温差估算显热 '+esc(airHeat==null?'未录入':airHeat.toFixed(2)+' kW')+'</p></section>';
 }else{
  const breakers=f.reference?.breakers||[],node=(room.powerNodes||[]).find(n=>n.facilityId===f.id);
  info='<section class="facility-section"><div class="facility-section-heading"><h3>供电参数</h3>'+(editor?'<button id="editFacilityPower" class="object-edit" type="button">'+editIcon+'<span>编辑供电参数</span></button>':'')+'</div><div class="facility-metrics">'+metric('可用容量',node?.capacity==null?'未录入':formatPower(node.capacity))+metric('上级节点',powerPath(node?.parent))+'</div></section><section class="facility-section"><div class="facility-section-heading"><h3>进出线断路器</h3>'+(editor?'<button id="addBreaker" class="object-edit" type="button">＋ 添加断路器</button>':'')+'</div>'+(breakers.length?breakers.map(b=>'<div class="breaker-card"><div><strong>'+esc(b.label||b.id)+'</strong><span>'+esc(b.kind==='incoming'?'进线':'出线')+' · '+esc(b.phase==='three'?'三相':'单相')+' '+esc(b.voltage)+' V / '+esc(b.current)+' A</span>'+(b.source?'<small>来源：'+esc(b.source)+'</small>':'')+(breakerTargetLabel(b)?'<small>目标：'+esc(breakerTargetLabel(b))+(b.targetPduSide?' · '+esc(b.targetPduSide)+' 路 PDU':'')+'</small>':'')+'</div>'+(editor?'<div class="actions"><button class="object-edit" data-breaker-edit="'+esc(b.id)+'">'+editIcon+'编辑</button>'+'</div>':'')+'</div>').join(''):'<p class="muted">尚未添加断路器</p>')+'</section>';
 }
 return '<div class="detail-header"><span class="eyebrow">设施详情</span><div class="facility-title"><h2>'+esc(f.name)+'</h2>'+edit+'</div><p class="muted">'+(f.kind==='ac'?'空调':'配电柜')+' · 位置 X '+f.x+' / Y '+f.y+' mm · '+f.width+' × '+f.depth+' mm · 高 '+f.physicalHeight+' mm</p></div>'+info;
}
function syncBreakers(){const node=(room.powerNodes||[]).find(n=>n.facilityId===facility.id);if(node)node.breakers=structuredClone(facility.reference.breakers)}
function breakerEditor(b){
 const kinds=['incoming','outgoing'],phases=['single','three'],sides=['','L','R'];
 const selected=breakerTargetRack(b),unmatched=!!(b&&(b.targetRackId||b.targetCabinetId)&&!selected);
 const targets=[{label:'未指定',rack:null},...(unmatched?[{label:'保留未匹配的原目标：'+(b.targetRackId||b.targetCabinetId),unmatched:true}]:[]),...(room.racks||[]).map(r=>({label:r.name+' · X '+r.x+' / Y '+r.y+' mm',rack:r}))];
 const selectedIndex=unmatched?1:Math.max(0,targets.findIndex(t=>t.rack===selected));
 form(b?'编辑断路器':'添加断路器',[str('label','名称',b?.label||'断路器'),{key:'kind',label:'进线 / 出线',value:Math.max(0,kinds.indexOf(b?.kind))+1,type:'number',options:['进线','出线']},{key:'phase',label:'相位',value:Math.max(0,phases.indexOf(b?.phase))+1,type:'number',options:['单相','三相']},num('voltage','电压 (V)',b?.voltage??220,1,1000,'any'),num('current','电流 (A)',b?.current??32,1,10000,'any'),optstr('source','进线来源',b?.source),{key:'targetRack',label:'出线目标机柜',value:selectedIndex+1,type:'number',options:targets.map(t=>t.label)},{key:'targetSide',label:'出线目标 PDU 侧',value:Math.max(0,sides.indexOf(b?.targetPduSide||''))+1,type:'number',options:['未指定','L','R']},optstr('notes','备注',b?.notes)],v=>{
  const kind=kinds[v.kind-1],side=sides[v.targetSide-1];
  const target=targets[v.targetRack-1];if(kind==='outgoing'&&!target)throw Error('请选择目标机柜');
  if(kind==='outgoing'&&search.value.trim()&&((!target.rack&&!target.unmatched)||targetInput.selectedOptions[0]?.hidden)){targetInput.setAttribute('aria-invalid','true');targetInput.focus();throw Error('请从搜索结果中选择目标机柜')}
  if(kind==='outgoing'&&side&&!target.rack&&!target.unmatched)throw Error('指定 PDU 侧时需要目标机柜');
  const values={label:v.label,kind,phase:phases[v.phase-1],voltage:v.voltage,current:v.current,notes:v.notes};
  if(kind==='incoming')values.source=v.source||undefined;
  else{if(target.unmatched){values.targetRackId=b.targetRackId;values.targetCabinetId=b.targetCabinetId}else if(target.rack){values.targetRackId=target.rack.id;if(target.rack.sourceId)values.targetCabinetId=target.rack.sourceId}values.targetPduSide=side||undefined}
  if(b){delete b.source;delete b.targetRackId;delete b.targetCabinetId;delete b.targetPduSide;Object.assign(b,values)}
  else{facility.reference??={};facility.reference.breakers??=[];facility.reference.breakers.push({id:uid(),...values})}
  syncBreakers();
 });
 if(b)showEditorDelete('删除断路器',async()=>{
  const owner=facility,target=project,revision=changeRevision;
  if(!await confirmAction('将删除断路器“'+(b.label||b.id)+'”及其目标关联。',{title:'删除断路器',action:'确认删除',danger:true}))return false;
  if(project!==target||facility!==owner||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');
  owner.reference.breakers=owner.reference.breakers.filter(item=>item!==b);syncBreakers();changed();render();return true;
 });
 const formElement=$('#editorForm'),kindInput=formElement.elements.kind,targetInput=formElement.elements.targetRack,search=document.createElement('input'),note=document.createElement('small');
 search.type='search';search.placeholder='按机柜名称搜索';search.setAttribute('aria-label','搜索目标机柜');search.className='rack-target-search';targetInput.before(search);note.className='rack-search-note';note.setAttribute('role','status');targetInput.after(note);
 const filterTargets=()=>{const query=search.value.trim().toLocaleLowerCase();let matches=0;[...targetInput.options].forEach((option,index)=>{option.hidden=!!query&&index>0&&!option.textContent.toLocaleLowerCase().includes(query);if(targets[index]?.rack&&!option.hidden)matches++});const selected=targets[Number(targetInput.value)-1]?.rack;note.textContent=!query?'':!matches?'没有匹配的机柜，请更换搜索内容':selected&&!targetInput.selectedOptions[0]?.hidden?'已选择：'+selected.name:'找到 '+matches+' 个机柜，请从列表选择'};
 search.addEventListener('input',filterTargets);targetInput.addEventListener('change',()=>{targetInput.removeAttribute('aria-invalid');filterTargets()});
 const showRelevant=()=>{const outgoing=kindInput.value==='2';formElement.elements.source.closest('label').hidden=outgoing;targetInput.closest('label').hidden=!outgoing;formElement.elements.targetSide.closest('label').hidden=!outgoing};
 kindInput.addEventListener('change',showRelevant);showRelevant();
}
function pduDetails(r,powerPlan){
 const pdus=r.pdus||[],rating=powerPlan.ratings.map((value,index)=>(index?'R':'L')+' 路 '+(value==null?'未知':Math.round(value).toLocaleString('zh-CN')+' VA')+(!pdus.some(p=>p.side===(index?'R':'L'))?'（默认）':'')).join(' · ');
 const rackFormula='<div class="pdu-formula"><strong>本机柜最高功率</strong><p>最高功率 = min(L 路视在容量, R 路视在容量) × 等效功率因数 = '+esc(powerPlan.capacity==null?'未知':formatPower(powerPlan.capacity))+'</p><p>'+esc(rating)+'；等效功率因数按已知设备功率与视在功率计算，缺失按 1 估算。双路冗余不相加。</p></div>';
 return rackFormula+'<h3>PDU</h3>'+(role==='editor'?'<button id="addPdu">＋ 添加 PDU</button>':'')+pdus.map(p=>{
  const power=Number(p.voltage)*Number(p.current)*(p.phase==='three'?Math.sqrt(3):1);
  const connections=r.devices.flatMap(d=>(d.powerConnections||[]).filter(c=>c.pduId===p.id).map(c=>({id:d.id,name:d.name,socket:c.socket})));
   const breakers=(room.facilities||[]).flatMap(f=>(f.reference?.breakers||[]).filter(b=>breakerTargetsRack(b,r)&&b.targetPduSide===p.side).map(b=>(f.name+' / '+(b.label||b.id))));
  const links=connections.map(c=>{const label=(c.socket==null?'插孔未指定':'#'+c.socket)+' '+c.name;return role==='editor'?'<button class="connection-link" type="button" data-rack-connection="'+esc(c.id)+'" title="修改设备接线">'+esc(label)+' ✎</button>':esc(label)}).join(' ');
  const assigned=connections.filter(c=>c.socket!=null).length,formula=(p.phase==='three'?'√3 × ':'')+p.voltage+' V × '+p.current+' A = '+Math.round(power).toLocaleString('zh-CN')+' VA';
  return '<div class="device"><div class="pdu-heading"><strong>'+esc(p.id)+' · '+esc(p.side)+' 路</strong>'+(role==='editor'?'<button class="object-edit" data-pdu-edit="'+esc(p.id)+'">'+editIcon+'<span>编辑 PDU</span></button>':'')+'</div><div class="muted">'+esc(p.phase==='three'?'三相':'单相')+' '+esc(p.voltage)+' V / '+esc(p.current)+' A · '+esc(p.socketCount)+' 插孔 · '+esc(p.socketType||'类型未知')+'</div><div class="muted">已连接 '+connections.length+' 台 · 已登记插孔 '+assigned+' 孔 / '+esc(p.socketCount)+' 孔：'+(links||'无')+'</div><div class="muted">额定视在功率 = '+esc(formula)+'；有功功率 = 视在功率 × 功率因数；视在容量 × 80% = '+Math.round(power*.8).toLocaleString('zh-CN')+' VA。</div><div class="muted">配电出线：'+esc(breakers.length?breakers.join('；'):'未关联')+'</div></div>';
 }).join('');
}
function connectionDetails(r,d){
 const connections=d.powerConnections||[];if(!connections.length)return '';
 return '<div class="muted">PDU 接线：'+connections.map(c=>{const p=(r.pdus||[]).find(p=>p.id===c.pduId);const problem=connectionProblems(r).find(x=>x.device===d&&x.connection===c);return esc((p?.id||c.pduId)+' / '+(c.socket==null?'插孔未指定':'插孔 '+c.socket)+(problem?'（'+problem.reason+'）':'')+(c.label?' / '+c.label:''))}).join('；')+'</div>';
}
function batchAdd(preferredStart=null){
 const candidate=nextDeviceRange(rack);
 form('批量上架设备',[str('name','名称前缀','服务器'),num('count','数量',2,1,100),num('start','起始 U',preferredStart??candidate?.start??1,1,100),num('height','每台占用 U 数',1,1,100),num('gap','设备间隔 (U)',1,0,100),optionalNum('power','每台规划功率 (W)',null),{...optionalNum('powerFactor','功率因数（0–1）',null),min:0,max:1},optionalNum('weight','每台重量 (kg)',null),optstr('type','设备类型',''),optstr('vendor','厂商',''),optstr('model','型号',''),optstr('color','设备颜色（可留空）','')],v=>{
  if(v.powerFactor!==null&&v.powerFactor<=0)throw Error('功率因数必须大于 0');if(v.color&&!/^#[0-9a-f]{6}$/i.test(v.color))throw Error('颜色格式应为 #RRGGBB');
  const staged=rack.devices.slice();
  for(let i=0;i<v.count;i++){const start=v.start+i*(v.height+v.gap);if(start+v.height-1>rack.u||staged.some(d=>start<d.start+d.height+v.gap&&d.start<start+v.height+v.gap))throw Error('第 '+(i+1)+' 台设备 U 位越界、冲突或间隔不足');staged.push({id:uid(),name:v.name+'-'+String(i+1).padStart(2,'0'),start,height:v.height,power:v.power,powerFactor:v.powerFactor,weight:v.weight,type:v.type,vendor:v.vendor,model:v.model,color:v.color})}
  rack.devices=staged;
 });
}
function batchShift(){
 const selected=rack.devices.filter(d=>selectedDevices.has(d.id));if(!selected.length)return notifyUser('请先选择设备');
 form('批量调整 U 位',[num('delta','偏移 U 数（正数向上，负数向下）',1,-100,100)],v=>{
  const occupied=rack.devices.filter(d=>!selectedDevices.has(d.id));
  for(const d of selected){const start=d.start+v.delta;if(start<1||start+d.height-1>rack.u||occupied.some(x=>start<x.start+x.height&&x.start<start+d.height))throw Error('U 位越界或与其他设备冲突：'+d.name);occupied.push({...d,start})}
  selected.forEach(d=>d.start+=v.delta);selectedDevices.clear();
 });
}
function batchMoveOrCopy(move){
 const sourceRack=rack,targetProject=project,targetRoom=room,chosenIds=new Set(selectedDevices),chosen=sourceRack.devices.filter(d=>chosenIds.has(d.id)), targets=move?room.racks.filter(r=>r!==sourceRack):room.racks;
 if(!chosen.length)return notifyUser('请先选择设备');if(!targets.length)return notifyUser('没有其他机柜');
 const hasLinks=move&&chosen.some(d=>(d.powerConnections||[]).length);
 const field=move?{key:'target',label:'目标机柜',value:1,type:'number',options:targets.map(r=>r.name)}:{key:'targets',label:'目标机柜（按住 Ctrl 可多选）',values:[1],type:'number',multiple:true,options:targets.map(r=>r.name)};
 const fields=[field,{key:'conflict',label:'U 位冲突处理',value:1,type:'number',options:['拒绝冲突','向上寻找空位','覆盖冲突设备']}];if(hasLinks)fields.push({key:'disconnect',label:'原机柜 PDU 接线',value:1,type:'number',options:['保留接线（不迁移）','解除原接线后迁移']});
 form(move?'批量迁移设备':'批量复制设备（不复制资产编号、IP 和接线）',fields,async v=>{
  const revision=changeRevision;
  if(hasLinks&&v.disconnect!==2)throw Error('迁移到其他机柜前，请选择解除原 PDU 接线');
  const selectedTargets=move?[targets[v.target-1]]:v.targets.map(i=>targets[i-1]),stages=[],overwritten=[];
  if(!selectedTargets.length)throw Error('请至少选择一个目标机柜');
  for(const target of selectedTargets){
   let staged=target.devices.slice();const added=new Set();
   for(const d of chosen){
    let start=d.start;
    const conflicts=pos=>staged.filter(x=>pos<x.start+x.height&&x.start<pos+d.height);
    if(v.conflict===2){while(start+d.height-1<=target.u&&conflicts(start).length)start++}
    if(start+d.height-1>target.u)throw Error(target.name+' 没有足够空位：'+d.name);
    const overlap=conflicts(start);
    if(overlap.length&&v.conflict===1)throw Error(target.name+' 的 U 位冲突：'+d.name);
    if(overlap.some(x=>added.has(x.id)))throw Error(target.name+' 中所选设备互相冲突');
    if(!move&&target===sourceRack&&overlap.some(x=>chosenIds.has(x.id)))throw Error('不能覆盖复制来源，请选择寻找空位');
    if(overlap.length&&v.conflict===3){overwritten.push(...overlap.map(x=>target.name+' / '+x.name));staged=staged.filter(x=>!overlap.includes(x))}
    const next=move?{...d,start,powerConnections:hasLinks?[]:(d.powerConnections||[])}:{...structuredClone(d),id:uid(),start,sourceId:undefined,serialNumber:'',assetTag:'',ipAddresses:[],powerConnections:[]};
    staged.push(next);added.add(next.id);
   }
   stages.push({target,devices:staged});
  }
  if(hasLinks&&!await confirmAction('迁移将解除所选设备的原机柜 PDU 接线。',{title:'确认迁移设备',action:'继续迁移'}))throw Error('已取消迁移');
  if(overwritten.length&&!await confirmAction('将覆盖 '+overwritten.length+' 台设备并移除其接线：'+overwritten.join('、')+'。',{title:'确认覆盖设备',action:'确认覆盖',danger:true}))throw Error('已取消覆盖');
  if(project!==targetProject||room!==targetRoom||rack!==sourceRack||effectiveRole()!=='editor'||changeRevision!==revision)throw Error('项目状态已变化，请重新检查后操作');
  for(const stage of stages)stage.target.devices=stage.devices;
  if(move)sourceRack.devices=sourceRack.devices.filter(d=>!chosenIds.has(d.id));
  selectedDevices.clear();rack=stages[0].target;
 });
}
function batchEdit(){
 const chosen=rack.devices.filter(d=>selectedDevices.has(d.id));if(!chosen.length)return notifyUser('请先选择设备');
 const types=allDeviceTypes();form('批量编辑（留空表示不修改）',[optionalNum('power','规划功率 (W)',null),optionalNum('weight','重量 (kg)',null),{key:'typeChoice',label:'设备类型',value:1,type:'number',options:['不修改',...types.map(t=>t.name)]},optstr('vendor','厂商',''),optstr('model','型号','')],v=>{
  const patch={};for(const key of ['power','weight'])if(v[key]!==null)patch[key]=v[key];for(const key of ['vendor','model'])if(v[key])patch[key]=v[key];if(v.typeChoice>1)patch.type=types[v.typeChoice-2].id;
  if(!Object.keys(patch).length)throw Error('请至少填写一个字段');chosen.forEach(d=>Object.assign(d,patch));selectedDevices.clear();
 });
}
function pduEditor(p){
 const sides=['L','R'], phases=['single','three'];
 form(p?'编辑 PDU':'添加 PDU',[str('name','名称 / ID',p?.id||'PDU-'+uid().slice(0,8)),{key:'side',label:'安装侧',value:Math.max(0,sides.indexOf(p?.side))+1,type:'number',options:['L','R']},{key:'phase',label:'相位',value:Math.max(0,phases.indexOf(p?.phase))+1,type:'number',options:['单相','三相']},num('voltage','电压 (V)',p?.voltage??220,1,1000,'any'),num('current','电流 (A)',p?.current??20,1,10000,'any'),num('socketCount','插孔数',p?.socketCount??24,1,1000),optionalNum('socketCurrent','单孔额定电流 (A，留空为未知)',p?.socketCurrent),optstr('socketType','插孔类型',p?.socketType),optstr('notes','备注',p?.notes)],v=>{
 const nextSide=sides[v.side-1], list=rack.pdus||[];
 if(list.some(x=>x!==p&&x.id===v.name))throw Error('PDU ID 已存在');
 if(list.some(x=>x!==p&&x.side===nextSide))throw Error('该侧已有 PDU');
 const links=rack.devices.flatMap(d=>d.powerConnections||[]).filter(c=>c.pduId===p?.id);
  const hasBreaker=(room.facilities||[]).some(f=>(f.reference?.breakers||[]).some(b=>breakerTargetsRack(b,rack)&&b.targetPduSide===p?.side));
 if(p&&(links.length||hasBreaker)&&(v.name!==p.id||nextSide!==p.side))throw Error('该 PDU 存在插孔或配电连接，不能更改 ID 或安装侧');
 if(links.some(c=>c.socket>v.socketCount))throw Error('插孔数量不能小于已连接的插孔编号');
 const values={id:v.name,side:nextSide,phase:phases[v.phase-1],voltage:v.voltage,current:v.current,socketCount:v.socketCount,socketCurrent:v.socketCurrent,socketType:v.socketType,notes:v.notes};
 if(p)Object.assign(p,values);else{rack.pdus=list;list.push(values)}
 });
 if(p)showEditorDelete('删除 PDU',async()=>{
  const owner=rack,target=project,ownerRoom=room,revision=changeRevision;
  const links=owner.devices.reduce((count,device)=>count+(device.powerConnections||[]).filter(c=>c.pduId===p.id).length,0);
  const breakers=(ownerRoom.facilities||[]).flatMap(f=>(f.reference?.breakers||[]).filter(b=>breakerTargetsRack(b,owner)&&b.targetPduSide===p.side).map(b=>({f,b})));
  if(!await confirmAction('将删除 PDU“'+p.id+'”，解除 '+links+' 条设备接线及 '+breakers.length+' 条断路器的 PDU 侧关联。',{title:'删除 PDU',action:'确认删除',danger:true}))return false;
  if(project!==target||room!==ownerRoom||rack!==owner||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');
  owner.pdus=(owner.pdus||[]).filter(item=>item!==p);
  for(const device of owner.devices)device.powerConnections=(device.powerConnections||[]).filter(c=>c.pduId!==p.id);
  for(const {b} of breakers)delete b.targetPduSide;
  for(const f of new Set(breakers.map(link=>link.f))){const node=(ownerRoom.powerNodes||[]).find(item=>item.facilityId===f.id);if(node)node.breakers=structuredClone(f.reference.breakers)}
  changed();render();return true;
 });
}
function connectionEditor(device){
 const pdus=rack.pdus||[], existing=device.powerConnections||[];
 if(existing.some(c=>!pdus.some(p=>p.id===c.pduId))){notifyUser('存在指向不存在的 PDU 的接线；请先检查并使用解除接线按钮处理');return}
 if(existing.length>2){notifyUser('设备已有超过两条接线，请先在源项目中调整');return}
 const options=['不连接',...pdus.map(p=>p.id+' · '+p.side+' 路')];
 const field=(key,index)=>({key,label:'电源 '+(index+1)+' / PDU',value:Math.max(0,pdus.findIndex(p=>p.id===existing[index]?.pduId)+1)+1,type:'number',options});
 form('设备 PDU 接线',[field('pdu1',0),optionalNum('socket1','电源 1 插孔（可留空）',existing[0]?.socket),field('pdu2',1),optionalNum('socket2','电源 2 插孔（可留空）',existing[1]?.socket)],v=>{
 const requested=[1,2].map(i=>({pduId:pdus[v['pdu'+i]-2]?.id||null,socket:v['socket'+i]}));
 device.powerConnections=DCIMMetrics.prepareConnections(pdus,rack.devices,device,existing,requested);
 });
}
function renderCapacity(devices){
 const el=$('#capacity');if(!room){el.innerHTML='';return}
 const known=devices.reduce((n,d)=>n+(d.power??0),0), missing=devices.filter(d=>d.power==null).length, it=missing?null:known, extra=room.otherHeat, heat=extra==null||it==null?null:it+extra;
 const roomPlan=DCIMMetrics.planningRoomPower(room);
 const fmt=n=>(n/1000).toLocaleString('zh-CN',{maximumFractionDigits:6})+' kW';
 function capacity(title,load,cap,panel){let result=cap==null?'容量未录入':load==null?'容量 '+fmt(cap)+' · 负荷未知':(cap-load<0?'超出 '+fmt(load-cap):'余量 '+fmt(cap-load));return '<button type="button" class="stat metric" data-capacity-panel="'+panel+'"><span>'+title+'</span><strong>'+esc(load==null?'未知':fmt(load))+'</strong><small class="'+(cap!=null&&load!=null?(cap<load?'warn':'ok'):'muted')+'">'+esc(result)+'</small></button>'}
 const powerCard='<button type="button" class="stat metric" data-capacity-panel="powerPanel"><span>已录入功率 / 容量</span><strong class="power-'+roomPlan.status+'">'+esc(powerRatio(roomPlan))+'</strong><small class="power-'+roomPlan.status+'">'+esc(powerDescription(roomPlan)+' · '+(roomPlan.source==='room'?'机房录入容量':'机柜单路容量之和'))+'</small></button>';
 el.innerHTML=powerCard+capacity('已录入数据算热负荷',heat,coolingCapacity(),'coolingPanel')+'<div class="stat"><span>IT 设备估算散热</span><strong>'+esc(it==null?'未知':fmt(it))+'</strong><small>'+esc(it==null?'已知 '+fmt(known):'按功率估算')+'</small></div><div class="stat"><span>其他热负荷</span><strong>'+esc(extra==null?'未录入':fmt(extra))+'</strong><small>规划数据</small></div><details class="capacity-note"><summary>规划口径与数据说明</summary>此处仅使用已录入的设备数据；机房顶部汇总对缺失值另有暂估。机柜按双路中较小的一路作为冗余规划上限，缺失的路径按 220 V / 20 A 估算；机房未录入容量时取各机柜单路上限之和。电压乘电流为视在功率，设备功率因数缺失时按 1 估算，数值可能高估。功率未知时只显示已知下限，不能判定安全。黄色表示超过 80%，红色表示超过容量；这些均为规划值而非实测，也不能代替 PDU 接线和上游冗余核验。IT 散热按设备规划功率 1:1 换算；总热负荷另加其他热负荷。</details>';
 el.querySelectorAll('[data-capacity-panel]').forEach(button=>button.onclick=()=>{const panel=document.getElementById(button.dataset.capacityPanel);panel.open=true;panel.scrollIntoView({block:'nearest',behavior:'smooth'})});
}
function coolingCapacity(){
 if(room?.coolingCapacity!=null)return room.coolingCapacity;
 const units=room?.coolingUnits||[];if((room?.facilities||[]).some(f=>f.kind==='ac'&&!units.some(u=>u.facilityId===f.id)))return null;if(!units.length)return room?.coolingCapacity;
 if(units.some(u=>u.status==='未知'))return null;
 const active=units.filter(u=>u.status==='运行');
 return active.some(u=>u.capacity==null)?null:active.reduce((n,u)=>n+u.capacity,0);
}
function renderCooling(){
 const list=$('#coolingList');if(!room){list.innerHTML='<p class="muted">请先选择机房</p>';return}
 const units=room.coolingUnits||[];
 list.innerHTML=units.length?units.map(u=>'<div class="power-node"><div><strong>'+esc(u.name)+'</strong> · '+esc(u.status)+'<div class="muted">'+(u.capacity==null?'制冷量未知':u.capacity+' W')+'</div></div>'+(canEdit()?'<div class="actions"><button data-cooling-edit="'+esc(u.id)+'">编辑</button></div>':'')+'</div>').join(''):'<p class="muted">尚未录入设备，使用机房表单中的可用制冷量</p>';
 if(canEdit())document.querySelectorAll('[data-cooling-edit]').forEach(b=>b.onclick=()=>coolingEditor(units.find(u=>u.id===b.dataset.coolingEdit)));
}
function coolingEditor(unit,owner=null){
 const statuses=['运行','备用','停用','故障','未知'],roleNames=['未指定','主用','备用'],roleValues=['','active','standby'],types=['','air','water','glycol','refrigerant'],spec=unit?.acSpec||{};
 const bound=(key,label,value,min,max)=>({key,label,value:value??'',min,max,step:'any',type:'number',optional:true});
 form(unit||owner?'编辑制冷设备':'添加制冷设备',[str('name','名称',unit?.name||owner?.name||'空调'),{key:'status',label:'状态',value:Math.max(0,statuses.indexOf(unit?.status||(owner?'未知':'运行')))+1,type:'number',options:statuses},optionalNum('capacity','铭牌总制冷量 (W，留空表示未知)',unit?.capacity),bound('shr','显热比 SHR（0–1）',spec.shr,0,1),optionalNum('powerConsumptionKW','机组功耗 (kW)',spec.powerConsumptionKW),bound('supplyAirTemp','送风温度 (℃)',spec.supplyAirTemp,-100,100),bound('returnAirTemp','回风温度 (℃)',spec.returnAirTemp,-100,100),optionalNum('airflowCMH','送风量 (m³/h)',spec.airflowCMH),{key:'coolingType',label:'冷却方式',value:Math.max(0,types.indexOf(spec.coolingType||''))+1,type:'number',options:['未指定','风冷','水冷','乙二醇','制冷剂']},{key:'redundancyRole',label:'冗余角色',value:Math.max(0,roleValues.indexOf(spec.redundancyRole||''))+1,type:'number',options:roleNames},optstr('notes','备注',spec.notes)],v=>{
  const status=statuses[v.status-1],values={name:v.name,status,capacity:v.capacity};
  const updated={...spec,status:{'运行':'running','备用':'standby','停用':'off','故障':'fault','未知':null}[status]};
  updated.coolingCapacityKW=v.capacity==null?null:v.capacity/1000;
  for(const key of ['shr','powerConsumptionKW','supplyAirTemp','returnAirTemp','airflowCMH'])updated[key]=v[key];
  updated.coolingType=types[v.coolingType-1]||null;updated.redundancyRole=roleValues[v.redundancyRole-1]||null;updated.notes=v.notes;
  values.acSpec=updated;
  if(unit){Object.assign(unit,values);const f=(room.facilities||[]).find(f=>f.id===unit.facilityId);if(f)f.name=values.name}else{room.coolingUnits=room.coolingUnits||[];room.coolingUnits.push({id:uid(),...(owner?{facilityId:owner.id}:{}),...values});if(owner)owner.name=values.name}
 });
 if(unit)showEditorDelete('删除制冷记录',async()=>{
  const target=project,ownerRoom=room,revision=changeRevision;
  if(!await confirmAction('将删除“'+unit.name+'”的制冷记录；关联的机房设施会保留。',{title:'删除制冷记录',action:'确认删除',danger:true}))return false;
  if(project!==target||room!==ownerRoom||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');
  ownerRoom.coolingUnits=(ownerRoom.coolingUnits||[]).filter(item=>item!==unit);changed();render();return true;
 });
}
$('#addCooling').onclick=()=>{if(room)coolingEditor();else notifyUser('请先选择机房')};
function powerPath(id){
 const nodes=room?.powerNodes||[], names=[], seen=new Set();
 while(id&&!seen.has(id)){seen.add(id);const node=nodes.find(n=>n.id===id);if(!node)break;names.unshift(node.name);id=node.parent}
 return names.length?names.join(' → '):'未分配';
}
function renderPower(){
 const list=$('#powerList');if(!room){list.innerHTML='<p class="muted">请先选择机房</p>';return}
 const nodes=room.powerNodes||[], totals=new Map(nodes.map(n=>[n.id,0])), incomplete=new Set();
 for(const r of room.racks){let id=r.powerNode, seen=new Set(), load=r.devices.reduce((n,d)=>n+(d.power??0),0);while(id&&!seen.has(id)){seen.add(id);if(!totals.has(id))break;totals.set(id,totals.get(id)+load);if(r.devices.some(d=>d.power==null))incomplete.add(id);id=nodes.find(n=>n.id===id)?.parent}}
 const unassigned=room.racks.filter(r=>!r.powerNode).reduce((sum,r)=>sum+r.devices.reduce((n,d)=>n+(d.power??0),0),0);
 list.innerHTML=nodes.length?nodes.map(n=>{const load=totals.get(n.id),balance=n.capacity==null?'容量未录入':(n.capacity<load?'已知负载超出 '+(load-n.capacity)+' W':incomplete.has(n.id)?'余量未知': '余量 '+(n.capacity-load)+' W');return '<div class="power-node"><div><strong>'+esc(n.name)+' · '+esc(n.kind)+'</strong><div class="muted">'+esc(powerPath(n.id))+'</div><span class="'+(n.capacity!=null&&n.capacity<load?'warn':'')+'">负载 '+load+' W（仅已知功率） · '+esc(balance)+'</span>'+(n.capacity==null?'':' · 容量 '+n.capacity+' W')+'</div>'+(canEdit()?'<div class="actions"><button data-power-edit="'+esc(n.id)+'">编辑</button></div>':'')+'</div>'}).join(''):'<p class="muted">尚未添加配电、UPS 或 PDU 节点</p>';
 list.insertAdjacentHTML('beforeend','<p class="muted">未关联单路径节点的设备已知功率：'+unassigned+' W（仅已知功率）</p>');
 if(canEdit()){
 document.querySelectorAll('[data-power-edit]').forEach(b=>b.onclick=()=>powerEditor(nodes.find(n=>n.id===b.dataset.powerEdit)));

 }
}
function powerEditor(node,owner=null){
 const nodes=room.powerNodes||[], candidates=nodes.filter(n=>n!==node);
 form(node||owner?'编辑供电节点':'添加供电节点',[str('name','名称',node?.name||owner?.name||'供电节点'),{key:'kind',label:'类型',value:Math.max(0,['配电','UPS','PDU'].indexOf(node?.kind))+1,type:'number',options:['配电','UPS','PDU']},optionalNum('capacity','可用容量 (W，留空表示未知)',node?.capacity),{key:'upstream',label:'上级节点',value:candidates.findIndex(n=>n.id===node?.parent)+2,type:'number',options:['无上级',...candidates.map(n=>n.name+' · '+n.kind)]}],v=>{
 const parent=candidates[v.upstream-2]?.id||null;
 let id=parent, seen=new Set();while(id){if(id===node?.id||seen.has(id))throw Error('上级节点会形成环路');seen.add(id);id=nodes.find(n=>n.id===id)?.parent}
 const values={name:v.name,kind:['配电','UPS','PDU'][v.kind-1],capacity:v.capacity,parent};
 if(node){Object.assign(node,values);const f=(room.facilities||[]).find(f=>f.id===node.facilityId);if(f)f.name=values.name}else{room.powerNodes=nodes;nodes.push({id:uid(),...(owner?{facilityId:owner.id}:{}),...values});if(owner)owner.name=values.name}
 });
 if(node)showEditorDelete('删除供电节点',async()=>{
  const target=project,ownerRoom=room,revision=changeRevision;
  if((ownerRoom.powerNodes||[]).some(n=>n.parent===node.id)||ownerRoom.racks.some(r=>r.powerNode===node.id))return notifyUser('请先解除下级节点和机柜的关联');
  if(!await confirmAction('将删除供电节点“'+node.name+'”；关联的机房设施会保留。',{title:'删除供电节点',action:'确认删除',danger:true}))return false;
  if(project!==target||room!==ownerRoom||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');
  ownerRoom.powerNodes=(ownerRoom.powerNodes||[]).filter(item=>item!==node);changed();render();return true;
 });
}
$('#addPower').onclick=()=>{if(room)powerEditor();else notifyUser('请先选择机房')};
function showEditorDelete(label,remove){
 const button=$('#deleteDeviceModal');button.textContent=label;button.hidden=false;
 button.onclick=async()=>{
  if(button.disabled||formSubmitting)return;
  if(effectiveRole()!=='editor')return notifyUser('请先取得项目编辑权');
  button.disabled=true;
  try{if(await remove())$('#editor').close()}catch(error){notifyUser('删除失败：'+error.message)}finally{button.disabled=false}
 };
}
function form(title,fields,done){
 $('#editor').classList.remove('device-editor');$('#editorTitle').textContent=title;$('#formError').textContent='';$('#editorHint').textContent='带 * 的字段为必填项。';$('#clearInvalid').hidden=true;$('#deleteDeviceModal').hidden=true;$('#deleteDeviceModal').onclick=null;batchAddButton.hidden=true;
 $('#editorForm .primary').textContent=/迁移/.test(title)?'确认迁移':/复制/.test(title)?'确认复制':/上架/.test(title)?'完成上架':/新建|添加|创建/.test(title)?'完成添加':'应用修改';
 $('#fields').innerHTML=fields.map(f=>{const required=!f.optional&&(!f.options||f.multiple),mark=required?'<span class="required-mark" aria-label="必填"> *</span>':'';return '<label data-field-label="'+esc(f.label)+'">'+esc(f.label)+mark+(f.options?'<select name="'+f.key+'" '+(f.multiple?'multiple required':'')+'>'+f.options.map((name,i)=>'<option value="'+(i+1)+'" '+((f.multiple?(f.values||[]).includes(i+1):i+1===f.value)?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select>':'<input name="'+f.key+'" '+(f.type==='number'?'type="number" step="'+(f.step||'1')+'" min="'+f.min+'" max="'+f.max+'"':'maxlength="100"')+' value="'+esc(f.value)+'" '+(f.optional?'':'required')+'>')+'</label>'}).join('');
 submitEditor=()=>{const data={};for(const f of fields){const input=$('#editorForm').elements[f.key];data[f.key]=f.multiple?Array.from(input.selectedOptions,o=>Number(o.value)):f.type==='number'?(f.optional&&input.value===''?null:Number(input.value)):input.value.trim();if(f.type!=='number'&&!f.optional&&!data[f.key]){input.focus();throw Error((f.label||'名称')+'不能为空')}}return done(data)};$('#editor').showModal();
}
const str=(key,label,value)=>({key,label,value});const num=(key,label,value,min,max,step)=>({key,label,value,min,max,step,type:'number'});
const optionalNum=(key,label,value)=>({key,label,value:value??'',min:0,max:1000000000,step:'any',type:'number',optional:true});
function renameRack(target){if(role==='editor'&&target)form('重命名机柜',[str('name','机柜名称',target.name)],value=>{target.name=value.name})}
let formSubmitting=false;
$('#editorForm').onsubmit=async e=>{e.preventDefault();if(formSubmitting)return;formSubmitting=true;const button=$('#editorForm .primary');button.disabled=true;try{if(project?.storage==='cloud'&&!cloudWritable()&&$('#editorTitle').textContent!=='新建本地项目')throw Error('云端编辑锁已失效，当前表单尚未提交');await submitEditor();$('#editor').close();changed();render()}catch(err){$('#formError').textContent=err.message}finally{formSubmitting=false;button.disabled=false}};
$('#editorForm').addEventListener('invalid',event=>{const input=event.target,label=input.closest('label')?.dataset.fieldLabel||'此字段';input.setAttribute('aria-invalid','true');$('#formError').textContent=label+'：'+input.validationMessage},true);
for(const name of ['input','change'])$('#editorForm').addEventListener(name,event=>{event.target.removeAttribute('aria-invalid');$('#formError').textContent=''});
$('#editor').addEventListener('cancel',event=>{if(formSubmitting)event.preventDefault()});$('#cancel').onclick=()=>{if(!formSubmitting)$('#editor').close()};
function roomEditor(r){form(r?'编辑机房':'新建机房',[str('name','名称',r?.name||'机房 A'),num('width','宽度 (mm)',r?.width||12000,1000,100000),num('depth','深度 (mm)',r?.depth||8000,1000,100000),num('height','高度 (mm)',r?.height||3000,1000,20000),optionalNum('powerCapacity','IT 可用供电容量 (W，留空表示未知)',r?.powerCapacity),optionalNum('coolingCapacity','可用制冷量 (W，留空表示未知)',r?.coolingCapacity),optionalNum('otherHeat','其他热负荷 (W，留空表示未知)',r?.otherHeat)],v=>{if(r){for(const o of [...r.racks,...(r.facilities||[])])if(o.x+o.width>v.width||o.y+o.depth>v.depth||(o.physicalHeight!=null&&o.physicalHeight>v.height))throw Error('现有机柜或设施超出新的机房尺寸');Object.assign(r,v)}else{room={id:uid(),...v,racks:[]};project.data.rooms.push(room);rack=null;facility=null;resetViewMode()}});if(r)showEditorDelete('删除机房',deleteRoom)}
function rackEditor(r){const pos=r||defaultRackPosition(),directions=[null,'south','north','east','west'];form(r?'编辑机柜':'添加机柜',[str('name','名称',r?.name||'R'+(room.racks.length+1)),num('x','X 坐标 (mm)',pos.x,0,100000),num('y','Y 坐标 (mm)',pos.y,0,100000),num('width','宽度 (mm)',r?.width||600,100,3000),num('depth','深度 (mm)',r?.depth||1000,100,3000),num('u','容量 (U)',r?.u||42,1,100),optionalNum('physicalHeight','机柜外形高度 (mm，留空按 U 数估算)',r?.physicalHeight),{key:'facing',label:'机柜正面方向',value:Math.max(0,directions.indexOf(r?.facing||null))+1,type:'number',options:['按原数据 / 未录入','南（Y 增大方向）','北（Y 减小方向）','东（X 增大方向）','西（X 减小方向）']},{key:'source',label:'供电节点',value:Math.max(0,(room.powerNodes||[]).findIndex(n=>n.id===r?.powerNode)+1)+1,type:'number',options:['未分配',...(room.powerNodes||[]).map(n=>n.name+' · '+n.kind)]}],v=>{if(v.physicalHeight!==null && v.physicalHeight<v.u*44.45)throw Error('机柜高度不能小于 U 数对应的安装高度');validateSpace(room,v,r);if(r&&r.devices.some(d=>d.start+d.height-1>v.u))throw Error('现有设备超出新的机柜 U 数');v.powerNode=(room.powerNodes||[])[v.source-2]?.id||null;delete v.source;v.facing=directions[v.facing-1];if(v.facing===null){if(r)delete r.facing;delete v.facing}if(r)Object.assign(r,v);else{rack={id:uid(),...v,devices:[]};room.racks.push(rack);facility=null}});if(r)showEditorDelete('删除机柜',()=>removeSpatialObjects([r]))}
const optstr=(key,label,value)=>({key,label,value:value??'',optional:true});
function arrangeDeviceFields(){
 const container=$('#fields'),groups=[
  ['基本与位置',['name','typeChoice','target','start','height']],
  ['功率与重量',['power','powerFactor','weight','color']],
  ['资产信息',['vendor','model','serialNumber','assetTag','installedAt','ipText']],
  ['供电与备注',['pdu1','socket1','pdu2','socket2','notes']]
 ];
 const sections=groups.map(([title,keys])=>{
  const section=document.createElement('section');section.className='device-field-group';
  const heading=document.createElement('h3');heading.textContent=title;section.appendChild(heading);
  for(const key of keys){const input=$('#editorForm').elements[key];if(input)section.appendChild(input.closest('label'))}
  return section;
 });
 container.replaceChildren(...sections);$('#editor').classList.add('device-editor');
}
function deviceEditor(d,preferredStart=1,preferredHeight=2){
 const choices=room.racks,sourceRack=rack,pdus=sourceRack.pdus||[],existing=d?.powerConnections||[];
 const fieldError=(key,message)=>{const input=$('#editorForm').elements[key];input?.setAttribute?.('aria-invalid','true');input?.focus?.();throw Error(message)};
 const types=[{id:'',name:'未指定'},...allDeviceTypes()];if(d?.type&&!types.some(t=>t.id===d.type))types.push({id:d.type,name:d.type});
 const typeIndex=Math.max(0,types.findIndex(t=>t.id===(d?(d.type||''):'server')))+1;
 const broken=existing.length>2||existing.some((c,i)=>{
  const p=pdus.find(p=>p.id===c.pduId);
  return !p||(c.socket!=null&&(!Number.isInteger(c.socket)||c.socket<1||c.socket>p.socketCount))||existing.some((other,j)=>j!==i&&other.pduId===c.pduId)||(c.socket!=null&&sourceRack.devices.some(x=>x!==d&&(x.powerConnections||[]).some(other=>other.pduId===c.pduId&&other.socket===c.socket)));
 });
 const canMap=pdus.length>0&&!broken;
 let clearBroken=false;
 const fields=[str('name','名称',d?.name||'服务器'),{key:'typeChoice',label:'设备类型',value:typeIndex,type:'number',options:types.map(t=>t.name)},num('start','起始 U',d?.start??preferredStart,1,100),num('height','占用 U 数',d?.height??preferredHeight,1,100),optionalNum('power','规划功率 (W，留空为未知)',d?.power),{...optionalNum('powerFactor','功率因数（0–1，留空为未知）',d?.powerFactor),min:0,max:1},optionalNum('weight','重量 (kg，留空为未知)',d?.weight),optstr('vendor','厂商',d?.vendor),optstr('model','型号',d?.model),optstr('serialNumber','序列号',d?.serialNumber),optstr('assetTag','资产标签',d?.assetTag),optstr('installedAt','安装日期',d?.installedAt),optstr('ipText','IP 地址（逗号分隔）',(d?.ipAddresses||[]).join(', ')),optstr('notes','备注',d?.notes),optstr('color','自定义颜色（#RRGGBB）',d?.color),{key:'target',label:'目标机柜',value:choices.indexOf(sourceRack)+1,type:'number',options:choices.map(r=>r.name)}];
 if(canMap){
  const options=['不连接',...pdus.map(p=>p.id+' · '+p.side+' 路')];
  for(let i=0;i<2;i++){fields.push({key:'pdu'+(i+1),label:'电源 '+(i+1)+' / PDU',value:Math.max(0,pdus.findIndex(p=>p.id===existing[i]?.pduId)+1)+1,type:'number',options},optionalNum('socket'+(i+1),'电源 '+(i+1)+' 插孔（可留空）',existing[i]?.socket))}
 }
 form(d?'编辑设备':'设备上架',fields,v=>{
  const target=choices[v.target-1];if(!target)fieldError('target','请选择目标机柜');
  if(v.powerFactor!==null&&v.powerFactor<=0)fieldError('powerFactor','功率因数必须大于 0');
  if(v.start+v.height-1>target.u)fieldError('height','设备占用 U'+v.start+'–U'+(v.start+v.height-1)+'，超出目标机柜的 '+target.u+' U');
  const overlap=target.devices.find(x=>x!==d&&v.start<x.start+x.height&&x.start<v.start+v.height);if(overlap)fieldError('start','U 位冲突：与“'+overlap.name+'”（U'+overlap.start+'–U'+(overlap.start+overlap.height-1)+'）重叠，请重新选择');
  if(v.color&&v.color!==d?.color&&!/^#[0-9a-f]{6}$/i.test(v.color))fieldError('color','颜色格式应为 #RRGGBB');
  let connections=existing;
  if(canMap){
   const requested=[1,2].map(i=>({pduId:pdus[v['pdu'+i]-2]?.id||null,socket:v['socket'+i]}));
   connections=DCIMMetrics.prepareConnections(pdus,sourceRack.devices,d,existing,requested);
   for(let i=1;i<=2;i++){delete v['pdu'+i];delete v['socket'+i]}
  }else if(clearBroken)connections=[];
  if(target!==sourceRack&&connections.length)throw Error('迁移前请先解除原机柜 PDU 接线');
  v.type=types[v.typeChoice-1].id||null;delete v.typeChoice;delete v.target;
  v.ipAddresses=v.ipText.split(/[,，\s]+/).filter(Boolean);delete v.ipText;
  if(canMap||clearBroken)v.powerConnections=connections;
  if(d){if(target!==sourceRack){sourceRack.devices=sourceRack.devices.filter(x=>x!==d);target.devices.push(d)}Object.assign(d,v)}
  else target.devices.push({id:uid(),...v});
  rack=target;selectedUs=[];lastSelectedU=null;focusedDeviceId=d?.id||null;
 });
 arrangeDeviceFields();
 for(const key of ['name','target','start','height']){const input=$('#editorForm').elements[key];input.required=true;if(!input.previousElementSibling?.classList.contains('required-mark')){const mark=document.createElement('span');mark.className='required-mark';mark.setAttribute('aria-label','必填');mark.textContent=' *';input.before(mark)}}
 const requiredHint='* 为必填项；PDU 插孔可留空，留空时接线未完成插孔校核。';$('#editorHint').textContent=requiredHint;
 if(d){
  showEditorDelete('删除设备',async()=>{const target=project,revision=changeRevision;if(!await confirmAction('将删除设备“'+d.name+'”，其 PDU 接线也会移除。',{title:'删除设备',action:'确认删除',danger:true}))return false;if(project!==target||rack!==sourceRack||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');sourceRack.devices=sourceRack.devices.filter(x=>x!==d);selectedDevices.delete(d.id);focusedDeviceId=null;selectedUs=[];lastSelectedU=null;changed();render();return true});
 }else{
  batchAddButton.hidden=false;batchAddButton.onclick=()=>{if(formSubmitting)return;$('#editor').close();batchAdd(preferredStart)};
 }
 if(broken){
  $('#editorHint').textContent=requiredHint+' 此设备有无效或冲突的 PDU 接线；修改其他信息时会原样保留。迁移前可选择解除接线。';
  $('#clearInvalid').hidden=false;
  $('#clearInvalid').onclick=()=>{clearBroken=true;$('#editorHint').textContent=requiredHint+' 提交后将解除该设备全部 PDU 接线；取消不会修改。';$('#clearInvalid').hidden=true};
 }
}

async function releaseCloudLock(){
 const lock=cloudLock;if(!lock)return;cloudLock=null;cloudOffline=false;clearTimeout(cloudHeartbeatTimer);clearTimeout(cloudSaveTimer);
 try{await api('/api/cloud/release',lockRequest(lock))}catch(error){if(error.status!==423)console.warn('编辑锁将在超时后释放')}
}
$('#newProject').onclick=()=>{if(!mayLeave())return;form('新建本地项目',[str('name','项目名称','新项目')],v=>{void releaseCloudLock();cloudDraft=null;cloudMessage='';project={id:null,storage:'local',version:0,name:v.name,data:{rooms:[]}};projects.push(project);room=rack=facility=null;savedSnapshot=null;sceneSelection.clear();selectedModuleId=null;initializeHistory();resetViewMode()})};
$('#editProject').onclick=()=>{if(project&&effectiveRole()==='editor'){const target=project;form('编辑项目',[str('name','项目名称',target.name)],v=>target.name=v.name);showEditorDelete('删除项目',deleteProject)}};
$('#newRoom').onclick=()=>{if(project){roomEditor()}else notifyUser('请先选择项目')};$('#editRoom').onclick=()=>{if(room&&role==='editor')roomEditor(room)};
async function deleteRoom(){
 if(!room||effectiveRole()!=='editor')return;
  const target=project,owner=room,revision=changeRevision,racks=owner.racks||[],devices=racks.reduce((n,r)=>n+r.devices.length,0),facilities=(owner.facilities||[]).length;
  if(!await confirmAction('删除机房“'+owner.name+'”将同时删除 '+racks.length+' 个机柜、'+facilities+' 个设施和 '+devices+' 台上架设备。',{title:'删除机房',action:'确认删除',danger:true}))return;
  if(project!==target||room!==owner||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');
  project.data.rooms=project.data.rooms.filter(r=>r!==owner);room=rack=facility=null;sceneSelection.clear();selectedModuleId=null;selectedDevices.clear();selectedUs=[];resetViewMode();changed();render();return true;
};
$('#newRack').onclick=()=>{if(room){rackEditor()}else notifyUser('请先选择机房')};
$('#projects').onchange=async e=>{
 const i=e.target.value;if(!mayLeave()){render();return}const next=i===''?null:projects[Number(i)];if(next===project)return;
 cloudBusy=true;e.target.disabled=true;$('#workspace').classList.add('workspace-busy');$('#status').textContent='正在切换项目…';try{
  await releaseCloudLock();let fresh=null,loadError='';
  if(next?.storage==='cloud'){try{fresh=await api('/api/cloud/project?id='+encodeURIComponent(next.id))}catch(error){loadError='无法刷新云端项目：'+error.message}}
  project=next;if(fresh)Object.assign(project,fresh);cloudDraft=null;cloudMessage=loadError;
  selectedRoom();dirty=false;$('#status').textContent='';render();if(project?.storage==='cloud')await refreshCloudDraft();
 }finally{cloudBusy=false;e.target.disabled=false;$('#workspace').classList.remove('workspace-busy');renderSharing()}
};
$('#rooms').onchange=e=>{room=e.target.value===''?null:project.data.rooms[Number(e.target.value)];rack=null;facility=null;focusedDeviceId=null;sceneSelection.clear();selectedModuleId=null;$('#search').value='';resetViewMode();render()};
$('#search').oninput=render;
$('#search').onkeydown=event=>{if(event.key==='ArrowDown'&&!$('#searchMatches').hidden){const first=$('#searchMatches .search-result');if(first){first.focus();event.preventDefault()}}else if(event.key==='Escape'&&!$('#searchMatches').hidden){$('#search').value='';render();event.preventDefault();event.stopPropagation()}};
$('#searchMatches').onkeydown=event=>{const items=[...$('#searchMatches').querySelectorAll('.search-result')],index=items.indexOf(document.activeElement);if(event.key==='ArrowDown'||event.key==='ArrowUp'){const next=event.key==='ArrowDown'?index+1:index-1;(items[next]||$('#search')).focus();event.preventDefault()}else if(event.key==='Escape'){$('#search').value='';render();$('#search').focus();event.preventDefault();event.stopPropagation()}};
async function saveCurrent(){
 if(!project||saving)return false;if(project.storage==='cloud')return flushCloudSave();
 const target=project, snapshot=structuredClone(project);
 saving=true;$('#save').disabled=true;$('#revertChanges').disabled=true;$('#undoChange').disabled=true;$('#redoChange').disabled=true;$('#status').textContent='正在保存…';
 try{
  let result;
  if(target.storage==='local'){
   await localStoreReady;const id=target.id||'local-'+uid(),version=(target.version||0)+1;
   await DCIMLocalStore.save('browser',{...snapshot,id,version});result={id,version};
  }else result=await api('/api/save',snapshot);
  target.id=result.id;target.version=result.version;
  if(project===target){savedSnapshot=structuredClone({name:snapshot.name,data:snapshot.data});dirty=!sameSnapshot(projectSnapshot(),savedSnapshot);$('#status').textContent=dirty?'已保存版本 '+result.version+'，仍有未保存修改':'已保存 · 版本 '+result.version;render()}
  return true;
 }catch(e){$('#status').textContent='保存失败：'+e.message;notifyUser(e.message);return false}
 finally{saving=false;$('#save').disabled=false;render()}
}
$('#save').onclick=()=>saveCurrent();
async function deleteProject(){
 if(!project||accountRole!=='editor'||effectiveRole()!=='editor'||cloudBusy||saving||cloudSaving)return;
 const target=project,rooms=target.data.rooms||[],racks=rooms.flatMap(r=>r.racks||[]),facilities=rooms.reduce((n,r)=>n+(r.facilities||[]).length,0),devices=racks.reduce((n,r)=>n+(r.devices||[]).length,0);
 const scope=target.storage==='cloud'?'云端项目将对所有用户隐藏，可在回收站恢复。':'项目将移至回收站，可在这里恢复。';
  const revision=changeRevision;if(!await confirmAction('项目“'+target.name+'”包含 '+rooms.length+' 个机房、'+racks.length+' 个机柜、'+facilities+' 个设施和 '+devices+' 台设备。'+scope,{title:'删除项目',action:'移入回收站',danger:true}))return;
  if(project!==target||effectiveRole()!=='editor'||cloudBusy||saving||cloudSaving||changeRevision!==revision)return notifyUser('项目状态已变化，请重新检查后操作');
 cloudBusy=true;$('#workspace').classList.add('workspace-busy');renderSharing();
 try{
  if(target.storage==='local'){
   await localStoreReady;await DCIMLocalStore.trash('browser',{...structuredClone(target),id:target.id||'local-'+uid()});
  }else{
   if(dirty&&(!await saveCurrent()||dirty))return;
   const body={id:target.id,version:target.version};if(target.storage==='cloud')Object.assign(body,lockRequest());
   await api('/api/projects/delete',body);
  }
  if(target.storage==='cloud'){cloudLock=null;cloudOffline=false;clearTimeout(cloudHeartbeatTimer);clearTimeout(cloudSaveTimer)}
  projects=projects.filter(p=>p!==target);project=projects[0]||null;cloudDraft=null;cloudMessage='项目已移至回收站';selectedRoom();dirty=false;render();if(project?.storage==='cloud')await refreshCloudDraft();return true;
 }catch(error){notifyUser('删除项目失败：'+error.message)}finally{cloudBusy=false;$('#workspace').classList.remove('workspace-busy');renderSharing()}
};
const projectTrashDialog=document.createElement('dialog');projectTrashDialog.className='cloud-dialog';document.body.appendChild(projectTrashDialog);
async function showProjectTrash(){
 if(accountRole!=='editor')return;
 let local=[],remote=[],errors=[];
 try{await localStoreReady;local=await DCIMLocalStore.listTrash('browser')}catch(error){errors.push('本地回收站：'+error.message)}
 try{remote=await api('/api/projects/trash')}catch(error){errors.push('服务端回收站：'+error.message)}
 const items=[...local.map(item=>({...item,when:item.deletedAt,scope:'local'})),...remote.map(item=>({...item,when:item.deletedAt*1000,scope:item.storage}))].sort((a,b)=>b.when-a.when);
 projectTrashDialog.innerHTML='<div class="cloud-dialog-heading"><div><h2>项目回收站</h2><p>恢复后项目会重新出现在列表；云端项目和历史项目保留原有权限。</p></div><button type="button" data-close aria-label="关闭">×</button></div>'+(errors.length?'<p class="error">'+esc(errors.join('；'))+'</p>':'')+'<div class="cloud-history-list">'+(items.length?items.map(item=>'<div class="cloud-history-row"><div><strong>'+esc(item.name)+'</strong><small>'+esc(item.scope==='local'?'浏览器本地':item.scope==='cloud'?'云端共享':'历史项目')+' · '+esc(new Date(item.when).toLocaleString())+(item.deletedBy?' · '+esc(item.deletedBy):'')+'</small></div><button type="button" data-restore-project="'+esc(item.id)+'" data-storage="'+esc(item.scope)+'">恢复</button></div>').join(''):'<p class="muted">回收站为空</p>')+'</div>';
 projectTrashDialog.querySelector('[data-close]').onclick=()=>projectTrashDialog.close();
 projectTrashDialog.querySelectorAll('[data-restore-project]').forEach(button=>button.onclick=async()=>{
  button.disabled=true;try{
   let restored;
   if(button.dataset.storage==='local')restored=await DCIMLocalStore.restore('browser',button.dataset.restoreProject);
   else{await api('/api/projects/restore',{id:Number(button.dataset.restoreProject)});restored=(await api('/api/projects')).find(p=>p.id===Number(button.dataset.restoreProject))}
   if(restored&&!projects.some(p=>p.storage===restored.storage&&p.id===restored.id))projects.push(restored);
   if(!project&&restored){project=restored;selectedRoom();dirty=false;cloudMessage='项目已恢复'}
   render();await showProjectTrash();
  }catch(error){notifyUser('恢复项目失败：'+error.message);button.disabled=false}
 });
 if(!projectTrashDialog.open)projectTrashDialog.showModal();
}
$('#projectTrash').onclick=()=>showProjectTrash().catch(error=>notifyUser(error.message));
$('#uploadCloud').onclick=async()=>{
 if(!project||project.storage==='cloud'||accountRole!=='editor'||cloudBusy)return;
 const target=project,revision=changeRevision;
 if(!await confirmAction('将创建“'+target.name+'”的云端共享副本，所有已登录用户都可查看。原项目会保留，之后两份项目分别保存。',{title:'上传云端副本',action:'确认上传'}))return;
 if(project!==target||accountRole!=='editor'||cloudBusy||saving||cloudSaving||changeRevision!==revision)return notifyUser('项目状态已变化，请重新检查后操作');
 cloudBusy=true;renderSharing();try{
  if(dirty&&(!await saveCurrent()||dirty))return;
  const source=project,result=await api('/api/cloud/upload',{name:source.name,data:source.data,clientId:browserClientId});
  projects.push(result.project);project=result.project;cloudDraft=null;cloudMessage='';setCloudLock(result);selectedRoom();dirty=false;render();
 }catch(error){notifyUser('上传失败：'+error.message)}finally{cloudBusy=false;renderSharing()}
};
$('#beginCloudEdit').onclick=async()=>{
 if(!project||project.storage!=='cloud'||accountRole!=='editor'||cloudBusy||dirty)return;
 const target=project;cloudBusy=true;renderSharing();try{
  const result=await api('/api/cloud/acquire',{id:target.id,clientId:browserClientId});
  if(project!==target){await api('/api/cloud/release',{id:result.project.id,clientId:browserClientId,token:result.token,generation:result.generation});return}
  applyCloudProject(result.project);setCloudLock(result);cloudMessage='';render();await refreshCloudDraft();
 }catch(error){cloudMessage='无法开始编辑：'+error.message;await pollCloud();renderSharing()}finally{cloudBusy=false;renderSharing()}
};
$('#endCloudEdit').onclick=async()=>{
 if(!cloudLock||cloudBusy)return;
 if(dirty){await flushCloudSave();if(dirty){notifyUser('修改尚未同步，请重试或先将草稿另存本地。');return}}
 cloudBusy=true;renderSharing();await releaseCloudLock();if(project)project.lock=null;cloudMessage='已结束编辑';cloudBusy=false;render();
};
$('#releaseOwnLock').onclick=async()=>{
  if(!project)return;const target=project;
  if(!await confirmAction('这会结束你在其他窗口的编辑；未同步的修改需要从那个窗口的本地草稿恢复。',{title:'结束其他窗口的占用',action:'结束占用'}))return;
  if(project!==target||accountRole!=='editor'||cloudBusy)return;
  cloudBusy=true;renderSharing();try{await api('/api/cloud/release-own',{id:target.id});if(project===target)target.lock=null;cloudMessage='已结束占用，可开始编辑'}catch(error){notifyUser(error.message)}finally{cloudBusy=false;renderSharing()}
};
async function saveLocalCopy(source,suffix){
 await localStoreReady;const copy={id:'local-'+uid(),storage:'local',version:1,name:(source.name+suffix).slice(0,100),data:structuredClone(source.data)};
 await DCIMLocalStore.save('browser',copy);projects.push(copy);return copy;
}
$('#copyCloudLocal').onclick=async()=>{
 if(!project||project.storage!=='cloud'||accountRole!=='editor')return;
 try{await saveLocalCopy(project,'（本地副本）');cloudMessage='已复制到当前浏览器，可在项目列表中打开';render()}catch(error){notifyUser('复制失败：'+error.message)}
};
$('#recoverCloudDraft').onclick=()=>{
 if(!cloudWritable()||!cloudDraft||dirty||cloudDraft.baseVersion!==project.version)return;
 restoreProjectSnapshot({name:cloudDraft.name,data:cloudDraft.data});cloudMessage='已恢复草稿，正在同步';changed();render();
};
$('#saveCloudDraft').onclick=async()=>{
 if(!project||project.storage!=='cloud'||accountRole!=='editor')return;
 try{
  const source=dirty?project:cloudDraft;if(!source)return;
  const copy=await saveLocalCopy(source,'（未同步草稿）');await releaseCloudLock();project=copy;cloudDraft=null;cloudMessage='草稿已保存到当前浏览器';selectedRoom();dirty=false;render();
 }catch(error){notifyUser('保存草稿失败：'+error.message)}
};
const cloudHistoryDialog=document.createElement('dialog');cloudHistoryDialog.className='cloud-dialog';document.body.appendChild(cloudHistoryDialog);
$('#cloudHistory').onclick=async()=>{
 if(!project||project.storage!=='cloud')return;const target=project;
 try{
  const history=await api('/api/cloud/history?id='+encodeURIComponent(target.id));if(project!==target)return;
  cloudHistoryDialog.innerHTML='<div class="cloud-dialog-heading"><div><h2>云端历史版本</h2><p>恢复会生成一个新版本，并同步给其他用户。</p></div><button type="button" data-close aria-label="关闭">×</button></div><div class="cloud-history-list">'+(history.length?history.map(item=>'<div class="cloud-history-row"><div><strong>版本 '+item.version+' · '+esc(item.name)+'</strong><small>'+esc(item.user)+' · '+esc(new Date(item.time*1000).toLocaleString())+'</small></div>'+(cloudWritable()&&item.version!==target.version?'<button type="button" data-restore="'+item.version+'">恢复</button>':'')+'</div>').join(''):'<p class="muted">暂无历史版本</p>')+'</div>';
  cloudHistoryDialog.querySelector('[data-close]').onclick=()=>cloudHistoryDialog.close();
  cloudHistoryDialog.querySelectorAll('[data-restore]').forEach(button=>button.onclick=async()=>{
   if(!cloudWritable()||project!==target||dirty)return;
    if(!await confirmAction('恢复版本 '+button.dataset.restore+' 后，会作为新版本同步给其他用户。',{title:'恢复历史版本',action:'确认恢复'}))return;
    if(!cloudWritable()||project!==target||dirty)return notifyUser('项目状态已变化，请重新检查后操作');
   try{const old=await api('/api/cloud/version?id='+encodeURIComponent(target.id)+'&version='+encodeURIComponent(button.dataset.restore));if(project!==target||!cloudWritable())return;restoreProjectSnapshot({name:old.name,data:old.data});cloudHistoryDialog.close();cloudMessage='正在恢复历史版本';changed();render()}catch(error){notifyUser(error.message)}
  });cloudHistoryDialog.showModal();
 }catch(error){notifyUser('无法读取历史版本：'+error.message)}
};
const userDialog=document.createElement('dialog');userDialog.className='cloud-dialog';document.body.appendChild(userDialog);
async function showUsers(){
 const users=await api('/api/users');
 userDialog.innerHTML='<div class="cloud-dialog-heading"><div><h2>用户管理</h2><p>为每位协作者创建账号，可区分编辑者和只读用户。</p></div><button type="button" data-close aria-label="关闭">×</button></div><div class="cloud-user-list">'+users.map(u=>'<div><strong>'+esc(u.name)+'</strong><span>'+esc(u.role==='editor'?'可编辑':'只读')+'</span></div>').join('')+'</div><form id="newUserForm" class="cloud-user-form"><label>用户名<input name="name" required maxlength="40" autocomplete="off"></label><label>初始密码<input name="password" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label><label>权限<select name="role"><option value="editor">可编辑</option><option value="viewer">只读</option></select></label><button class="primary">添加用户</button><p class="error" role="alert"></p></form>';
 userDialog.querySelector('[data-close]').onclick=()=>userDialog.close();
 userDialog.querySelector('#newUserForm').onsubmit=async event=>{event.preventDefault();const f=new FormData(event.target),button=event.target.querySelector('button');button.disabled=true;try{await api('/api/users/create',{name:f.get('name'),password:f.get('password'),role:f.get('role')});await showUsers()}catch(error){event.target.querySelector('.error').textContent=error.message;button.disabled=false}};
 if(!userDialog.open)userDialog.showModal();
}
userButton.onclick=()=>showUsers().catch(error=>notifyUser(error.message));
const passwordDialog=document.createElement('dialog');passwordDialog.className='cloud-dialog';document.body.appendChild(passwordDialog);
passwordButton.onclick=()=>{
 passwordDialog.innerHTML='<div class="cloud-dialog-heading"><div><h2>修改密码</h2><p>设置新密码后，其他登录会话将失效。</p></div><button type="button" data-close aria-label="关闭">×</button></div><form class="cloud-password-form"><label>原密码<input name="oldPassword" type="password" required autocomplete="current-password"></label><label>新密码<input name="newPassword" type="password" required minlength="8" maxlength="128" autocomplete="new-password"></label><p class="error" role="alert"></p><div class="dialog-actions"><button class="primary">保存密码</button></div></form>';
 passwordDialog.querySelector('[data-close]').onclick=()=>passwordDialog.close();
 passwordDialog.querySelector('form').onsubmit=async event=>{event.preventDefault();const f=new FormData(event.target),button=event.target.querySelector('.primary');button.disabled=true;try{await api('/api/account/password',{oldPassword:f.get('oldPassword'),newPassword:f.get('newPassword')});passwordDialog.close();notifyUser('密码已修改')}catch(error){event.target.querySelector('.error').textContent=error.message;button.disabled=false}};
 passwordDialog.showModal();
};
$('#export').onclick=()=>{if(!project)return;const blob=new Blob([JSON.stringify({format:'dcim-project-v1',name:project.name,data:project.data},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='dcim-project.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('#import').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file||!mayLeave())return;try{const data=JSON.parse(await file.text());let converted;if(data.format==='dcim-project-v1'){converted={name:data.name,data:data.data};await api('/api/validate',{data:converted.data})}else converted=await api('/api/import-micro-module',data);await releaseCloudLock();cloudDraft=null;cloudMessage='';project={id:null,storage:'local',version:0,name:converted.name+'（导入）',data:converted.data};projects.push(project);selectedRoom();changed();render()}catch(err){notifyUser('导入失败：'+err.message)}};
function setSession(s){sessionUser=s.user;accountRole=s.role;role=s.role;csrfToken=s.csrf||'';$('#identity').textContent=s.user+' · '+(s.role==='editor'?'编辑账号':'只读账号');accountMenu.hidden=false;$('#login').hidden=true;$('#workspace').hidden=true;$('#logout').hidden=false;userButton.hidden=!s.isAdmin;passwordButton.hidden=false}
async function openSession(s){setSession(s);await load();$('#workspace').hidden=false;render()}
$('#loginForm').onsubmit=async e=>{e.preventDefault();try{const f=new FormData(e.target),s=await api('/api/login',{name:f.get('name'),password:f.get('password')});await openSession(s)}catch(err){$('#login').hidden=false;$('#workspace').hidden=true;notifyUser(err.message)}};
$('#logout').onclick=async()=>{if(dirty){const target=project,revision=changeRevision,shared=target?.storage==='cloud';if(!await confirmAction(shared?'未同步的修改会保存为本机草稿后退出。':'退出会放弃当前未保存的修改。',{title:'退出账号',action:'确认退出',danger:!shared}))return;if(project!==target||changeRevision!==revision)return notifyUser('项目状态已变化，请重新检查后操作');if(shared){rememberCloudDraft(target);await draftQueue;if(cloudDraftState==='failed')return notifyUser('本机草稿保存失败，请先导出当前项目后再退出')}}await api('/api/logout',{});dirty=false;location.reload()};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
window.addEventListener('pagehide',()=>{if(cloudLock&&!dirty&&!cloudSaving){fetch('/api/cloud/release',{method:'POST',headers:{'Content-Type':'application/json','X-DCIM-CSRF':csrfToken},body:JSON.stringify(lockRequest()),keepalive:true}).catch(()=>{})}});
window.addEventListener('focus',()=>{if(sessionUser)pollCloud()});
window.addEventListener('DOMContentLoaded',async()=>{try{const s=await api('/api/session');if(s.user)await openSession(s)}catch(e){$('#login').hidden=false;$('#workspace').hidden=true;$('#status').textContent=e.message}});

function heatColor(r){
 if(!r.devices)return '#6b8790';
 const watts=r.devices.reduce((sum,d)=>sum+(d.power??0),0),t=Math.max(0,Math.min(1,Math.log1p(watts/500)/Math.log1p(64000/500)));
 const stops=[[56,128,184],[57,169,152],[222,186,78],[238,126,55],[210,62,57]],scaled=t*(stops.length-1),i=Math.min(stops.length-2,Math.floor(scaled)),f=scaled-i;
 return 'rgb('+stops[i].map((v,j)=>Math.round(v+(stops[i+1][j]-v)*f)).join(',')+')';
}
function drawMiniMap(){
 const canvas=$('#miniMap'),ctx=canvas.getContext('2d');ctx.clearRect(0,0,200,120);if(!room)return;
 const scale=Math.min(184/room.width,104/room.depth),ox=(200-room.width*scale)/2,oy=(120-room.depth*scale)/2;
 ctx.fillStyle='#e2eef0';ctx.fillRect(ox,oy,room.width*scale,room.depth*scale);
 for(const obj of [...room.racks,...(room.facilities||[])]){
  ctx.fillStyle=obj.kind==='ac'?'#a9bbc0':obj.kind==='powerCabinet'?'#8055ae':heatEnabled?heatColor(obj):'#39748b';
  ctx.fillRect(ox+obj.x*scale,oy+obj.y*scale,Math.max(1,obj.width*scale),Math.max(1,obj.depth*scale));if(sceneSelection.has(obj.id)||obj===rack||obj===facility){ctx.strokeStyle='#f3a52e';ctx.lineWidth=2;ctx.strokeRect(ox+obj.x*scale,oy+obj.y*scale,Math.max(1,obj.width*scale),Math.max(1,obj.depth*scale))}
 }
 const focus=window.sceneFocusPosition?.();if(viewMode==='anchor'&&focus){ctx.fillStyle='#bc6e4a';ctx.beginPath();ctx.arc(ox+focus.x*scale,oy+focus.y*scale,3,0,Math.PI*2);ctx.fill()}
 canvas._map={scale,ox,oy};
}
$('#miniMap').onclick=e=>{if(!room||!e.currentTarget._map)return;const c=e.currentTarget,r=c.getBoundingClientRect(),m=c._map,x=((e.clientX-r.left)*200/r.width-m.ox)/m.scale,y=((e.clientY-r.top)*120/r.height-m.oy)/m.scale;const hit=[...room.racks,...(room.facilities||[])].find(o=>x>=o.x&&x<=o.x+o.width&&y>=o.y&&y<=o.y+o.depth);if(hit)selectSpatial(hit,{toggle:e.ctrlKey||e.metaKey||e.shiftKey})};
$('#heatToggle').onclick=()=>{heatEnabled=!heatEnabled;$('#heatToggle').setAttribute('aria-pressed',heatEnabled);$('#heatLegend').hidden=!heatEnabled;render()};
