// Local projects are scoped to the browser origin; cloud drafts are scoped to the signed-in user.
(function(root){
 let opening;
 function database(){
  if(opening)return opening;
  opening=new Promise((resolve,reject)=>{
   if(!root.indexedDB){reject(new Error('浏览器不支持本地项目存储'));return}
   const request=indexedDB.open('dcim-local-projects',1);
   request.onupgradeneeded=()=>{
    for(const name of ['projects','drafts']){const store=request.result.createObjectStore(name,{keyPath:'key'});store.createIndex('owner','owner',{unique:false})}
   };
   request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();opening=null};resolve(db)};
   request.onerror=()=>reject(request.error||new Error('本地存储不可用'));
   request.onblocked=()=>reject(new Error('本地存储被其他标签页占用'));
  }).catch(error=>{opening=null;throw error});return opening;
 }
 function key(owner,id){return owner+'\u001f'+String(id)}
 async function transact(store,mode,operation){
  const db=await database();return new Promise((resolve,reject)=>{
   const tx=db.transaction(store,mode),request=operation(tx.objectStore(store));let value;
   if(request)request.onsuccess=()=>{value=request.result};
   tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error||new Error('本地保存失败'));tx.onabort=()=>reject(tx.error||new Error('本地保存已取消'));
  });
 }
 async function list(owner){const rows=await transact('projects','readonly',store=>store.index('owner').getAll(owner));return rows.filter(row=>!row.deletedAt).map(({key,owner,...item})=>item)}
 async function listTrash(owner){const rows=await transact('projects','readonly',store=>store.index('owner').getAll(owner));return rows.filter(row=>row.deletedAt).map(({key,owner,...item})=>item)}
 async function updateProject(record,check){
  const db=await database();return new Promise((resolve,reject)=>{
   const tx=db.transaction('projects','readwrite'),store=tx.objectStore('projects'),request=store.get(record.key);let failure;
   request.onsuccess=()=>{try{check(request.result);store.put(record)}catch(error){failure=error;tx.abort()}};
   tx.oncomplete=()=>resolve(record);tx.onerror=()=>reject(failure||tx.error||new Error('本地保存失败'));tx.onabort=()=>reject(failure||tx.error||new Error('本地保存已取消'));
  });
 }
 async function save(owner,project){
  const record={key:key(owner,project.id),owner,id:project.id,storage:'local',name:project.name,version:project.version,data:project.data,updatedAt:Date.now()};
  return updateProject(record,old=>{if(old?.deletedAt)throw Error('该本地项目已被删除，请先从回收站恢复');if(old?old.version!==record.version-1:record.version!==1)throw Error('本地项目已被其他标签页修改，请先导出当前内容')});
 }
 async function saveDraft(owner,project,baseVersion){
  const record={key:key(owner,project.id),owner,id:project.id,name:project.name,data:project.data,baseVersion,updatedAt:Date.now()};
  await transact('drafts','readwrite',store=>store.put(record));
 }
 async function draft(owner,id){return transact('drafts','readonly',store=>store.get(key(owner,id)))}
 async function removeDraft(owner,id){return transact('drafts','readwrite',store=>store.delete(key(owner,id)))}
 async function trash(owner,project){const record={key:key(owner,project.id),owner,id:project.id,storage:'local',name:project.name,version:project.version,data:project.data,deletedAt:Date.now()};return updateProject(record,old=>{if(old?.deletedAt||old&&old.version!==record.version||!old&&record.version!==0)throw Error('本地项目已被其他标签页修改，请刷新后重试')})}
 async function restore(owner,id){
  const record=await transact('projects','readonly',store=>store.get(key(owner,id)));if(!record?.deletedAt)throw Error('回收站中没有此项目');
  const deletedAt=record.deletedAt;delete record.deletedAt;record.updatedAt=Date.now();await updateProject(record,old=>{if(!old||old.deletedAt!==deletedAt)throw Error('项目状态已变化，请刷新回收站')});const {key:ignored,owner:ignoredOwner,...item}=record;return item;
 }
 root.DCIMLocalStore={list,save,listTrash,trash,restore,saveDraft,draft,removeDraft};
})(globalThis);
