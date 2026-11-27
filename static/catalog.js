// Project-scoped device types and reusable equipment models.
let catalogTab='models',catalogQuery='';
const catalogButton=document.createElement('button');catalogButton.id='openCatalog';catalogButton.type='button';catalogButton.textContent='设备库';catalogButton.hidden=true;$('#accountMenu').before(catalogButton);
const catalogDialog=document.createElement('dialog');catalogDialog.id='catalogDialog';catalogDialog.className='catalog-dialog';document.body.appendChild(catalogDialog);
catalogButton.onclick=()=>{if(role==='editor'&&project){catalogTab='models';catalogQuery='';renderCatalog();catalogDialog.showModal()}};
$('#editor').addEventListener('close',()=>{if(catalogDialog.open)renderCatalog()});

function labColor(hex){
 const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));
 const [r,g,b]=rgb,x=(r*.4124564+g*.3575761+b*.1804375)/.95047,y=r*.2126729+g*.7151522+b*.072175,z=(r*.0193339+g*.119192+b*.9503041)/1.08883;
 const f=t=>t>.008856?Math.cbrt(t):7.787*t+16/116,fx=f(x),fy=f(y),fz=f(z);
 return [116*fy-16,500*(fx-fy),200*(fy-fz)];
}
function typeColorDistance(a,b){const x=labColor(a),y=labColor(b);return Math.hypot(x[0]-y[0],x[1]-y[1],x[2]-y[2])}
function hslHex(h,s,l){
 const chroma=(1-Math.abs(2*l-1))*s,x=chroma*(1-Math.abs((h/60)%2-1)),m=l-chroma/2;
 const rgb=h<60?[chroma,x,0]:h<120?[x,chroma,0]:h<180?[0,chroma,x]:h<240?[0,x,chroma]:h<300?[x,0,chroma]:[chroma,0,x];
 return '#'+rgb.map(v=>Math.round((v+m)*255).toString(16).padStart(2,'0')).join('');
}
function usedTypeColors(except=null){return allDeviceTypes().filter(t=>t.id!==except).map(t=>deviceColor({type:t.id}))}
function suggestedTypeColor(except=null){
 const used=usedTypeColors(except);let best='#287c88',distance=-1;
 for(let h=0;h<360;h+=12)for(const s of [.55,.72,.88])for(const l of [.32,.42,.52]){
  const candidate=hslHex(h,s,l),d=Math.min(...used.map(c=>typeColorDistance(candidate,c)));
  if(d>distance){distance=d;best=candidate}
 }
 return best;
}
function validTypeColor(color,except=null){
 if(!/^#[0-9a-f]{6}$/i.test(color))throw Error('颜色格式应为 #RRGGBB');
 const near=allDeviceTypes().filter(t=>t.id!==except).find(t=>typeColorDistance(color,deviceColor({type:t.id}))<18);
 if(near)throw Error('颜色与“'+near.name+'”过于相近，请更换颜色');
}
function addColorPicker(input,fallback='#2466ad'){
 if(!input)return;const label=input.closest('label'),picker=document.createElement('input');label.classList.add('color-input-label');picker.type='color';picker.className='color-picker';picker.setAttribute('aria-label','选择颜色');picker.value=/^#[0-9a-f]{6}$/i.test(input.value)?input.value:fallback;label.appendChild(picker);
 picker.addEventListener('input',()=>{input.value=picker.value;input.dispatchEvent(new Event('input',{bubbles:true}))});input.addEventListener('input',()=>{if(/^#[0-9a-f]{6}$/i.test(input.value))picker.value=input.value});
}
function typeEditor(type){
 const initial=type?.color||suggestedTypeColor();
 form(type?'编辑设备类型':'新增设备类型',[str('name','类型名称',type?.name||''),str('color','类型颜色（#RRGGBB）',initial)],v=>{
  if(allDeviceTypes().some(t=>t.id!==type?.id&&t.name.trim().toLocaleLowerCase()===v.name.trim().toLocaleLowerCase()))throw Error('设备类型名称已存在');
  validTypeColor(v.color,type?.id);project.data.customDeviceTypes??=[];
  if(type)Object.assign(type,{name:v.name.trim(),color:v.color.toLowerCase()});
  else project.data.customDeviceTypes.push({id:uid(),name:v.name.trim(),color:v.color.toLowerCase()});
 });
 addColorPicker($('#editorForm').elements.color,initial);
 $('#editorHint').textContent='颜色会与已有设备类型比较；已上架设备的自定义颜色不变。';
 if(type)showEditorDelete('删除设备类型',()=>removeType(type.id));
}
function typeInUse(id){return (project?.data.deviceModels||[]).some(m=>m.type===id)||(project?.data.rooms||[]).some(r=>r.racks.some(k=>k.devices.some(d=>d.type===id)))}
async function removeType(id){
 if(role!=='editor')return notifyUser('当前项目为只读状态，请先获取编辑权。');
 const type=(project?.data.customDeviceTypes||[]).find(t=>t.id===id);if(!type)return;
 if(typeInUse(id)){notifyUser('该类型仍被设备或模型使用，请先调整相关记录。');return}
 const target=project,revision=changeRevision;if(!await confirmAction('将删除自定义设备类型“'+type.name+'”。',{title:'删除设备类型',action:'确认删除',danger:true}))return;
 if(project!==target||effectiveRole()!=='editor'||revision!==changeRevision||typeInUse(id))return notifyUser('项目状态已变化，请重新检查后操作');
 project.data.customDeviceTypes=project.data.customDeviceTypes.filter(t=>t!==type);changed();render();renderCatalog();return true;
}
function modelEditor(model){
 const types=allDeviceTypes();if(model?.type&&!types.some(t=>t.id===model.type))types.push({id:model.type,name:deviceTypeName(model.type)});
 const typeIndex=Math.max(0,types.findIndex(t=>t.id===(model?.type||'server')))+1;
 form(model?'编辑设备模型':'新增设备模型',[str('name','模型名称',model?.name||''),{key:'typeChoice',label:'设备类型',value:typeIndex,type:'number',options:types.map(t=>t.name)},num('height','占用 U 数',model?.height??1,1,100),optionalNum('power','规划功率 (W)',model?.power),{...optionalNum('powerFactor','功率因数（0–1）',model?.powerFactor),min:0,max:1},optionalNum('weight','重量 (kg)',model?.weight),optstr('vendor','厂商',model?.vendor),optstr('model','型号',model?.model),optstr('color','设备自定义颜色（可留空）',model?.color),optstr('notes','模型备注',model?.notes)],v=>{
  if(v.powerFactor!==null&&v.powerFactor<=0)throw Error('功率因数必须大于 0');
  if(v.color&&!/^#[0-9a-f]{6}$/i.test(v.color))throw Error('颜色格式应为 #RRGGBB');
  v.type=types[v.typeChoice-1]?.id;delete v.typeChoice;if(!v.type)throw Error('请选择设备类型');
  project.data.deviceModels??=[];if(model)Object.assign(model,v);else project.data.deviceModels.push({id:uid(),...v});
 });
 $('#editorHint').textContent='模型只保存通用规格，不保存序列号、资产标签、IP、安装位置或 PDU 接线。';
 if(model)showEditorDelete('删除设备模型',()=>removeModel(model.id));
}
async function removeModel(id){
 if(role!=='editor')return notifyUser('当前项目为只读状态，请先获取编辑权。');
 const model=(project?.data.deviceModels||[]).find(m=>m.id===id);if(!model)return;
 const target=project,revision=changeRevision;if(!await confirmAction('将删除模型“'+model.name+'”；已上架设备不受影响。',{title:'删除设备模型',action:'确认删除',danger:true}))return;
 if(project!==target||effectiveRole()!=='editor'||revision!==changeRevision)return notifyUser('项目状态已变化，请重新检查后操作');
 project.data.deviceModels=project.data.deviceModels.filter(m=>m!==model);changed();render();renderCatalog();return true;
}
function renderCatalog(){
 const query=catalogQuery.trim().toLocaleLowerCase(),types=allDeviceTypes();
 const matches=(...parts)=>!query||parts.filter(Boolean).join(' ').toLocaleLowerCase().includes(query);
 let content='';
 if(catalogTab==='models'){
  const models=(project?.data.deviceModels||[]).filter(m=>matches(m.name,m.vendor,m.model,deviceTypeName(m.type)));
  const categories=[...new Set(models.map(m=>m.type))].sort((a,b)=>deviceTypeName(a).localeCompare(deviceTypeName(b),'zh-CN'));
  content=categories.map(type=>'<section class="catalog-group"><h3><i style="--legend-color:'+deviceColor({type})+'"></i>'+esc(deviceTypeName(type))+'</h3>'+models.filter(m=>m.type===type).map(m=>'<div class="catalog-row"><div><strong>'+esc(m.name)+'</strong><small>'+esc([m.vendor,m.model,m.height+'U',m.power==null?'功率未知':m.power+' W'].filter(Boolean).join(' · '))+'</small></div><div><button type="button" data-model-edit="'+esc(m.id)+'">编辑</button></div></div>').join('')+'</section>').join('')||'<p class="empty-note">暂无设备模型。可新建模型，也可在设备编辑时保存为模型。</p>';
 }else{
  content=types.filter(t=>matches(t.name)).map(t=>'<div class="catalog-row"><div><i style="--legend-color:'+deviceColor({type:t.id})+'"></i><strong>'+esc(t.name)+'</strong><small>'+(deviceTypes.some(b=>b.id===t.id)?'系统类型':'自定义类型')+' · '+esc(deviceColor({type:t.id}))+'</small></div><div>'+(deviceTypes.some(b=>b.id===t.id)?'':'<button type="button" data-type-edit="'+esc(t.id)+'">编辑</button>')+'</div></div>').join('')||'<p class="empty-note">没有匹配的类型。</p>';
 }
 catalogDialog.innerHTML='<div class="catalog-heading"><div><span class="eyebrow">设备资料</span><h2>设备库</h2><p>模型用于复用规格；序列号、IP、资产标签和接线属于具体设备。</p></div><button id="closeCatalog" type="button" aria-label="关闭">×</button></div><div class="catalog-toolbar"><div class="segmented"><button data-catalog-tab="models" aria-pressed="'+(catalogTab==='models')+'">设备模型</button><button data-catalog-tab="types" aria-pressed="'+(catalogTab==='types')+'">设备类型</button></div><input id="catalogSearch" aria-label="搜索设备库" placeholder="搜索名称、类型、厂商或型号" value="'+esc(catalogQuery)+'"><button id="catalogAdd" type="button" class="primary">'+(catalogTab==='models'?'＋ 新建模型':'＋ 新增类型')+'</button></div><div class="catalog-content">'+content+'</div>';
 $('#closeCatalog').onclick=()=>catalogDialog.close();
 catalogDialog.querySelectorAll('[data-catalog-tab]').forEach(b=>b.onclick=()=>{catalogTab=b.dataset.catalogTab;catalogQuery='';renderCatalog()});
 $('#catalogSearch').oninput=e=>{catalogQuery=e.target.value;renderCatalog();const input=$('#catalogSearch');input.focus();input.setSelectionRange(input.value.length,input.value.length)};
 function edit(open){open()}
 $('#catalogAdd').onclick=()=>edit(()=>catalogTab==='models'?modelEditor(null):typeEditor(null));
 catalogDialog.querySelectorAll('[data-model-edit]').forEach(b=>b.onclick=()=>edit(()=>modelEditor((project.data.deviceModels||[]).find(m=>m.id===b.dataset.modelEdit))));
 catalogDialog.querySelectorAll('[data-type-edit]').forEach(b=>b.onclick=()=>edit(()=>typeEditor((project.data.customDeviceTypes||[]).find(t=>t.id===b.dataset.typeEdit))));
}
function templateSelect(){
 const select=document.createElement('select');select.name='templateChoice';
 const initial=document.createElement('option');initial.value='';initial.textContent='手动录入';select.appendChild(initial);
 const models=project?.data.deviceModels||[],categories=[...new Set(models.map(m=>m.type))].sort((a,b)=>deviceTypeName(a).localeCompare(deviceTypeName(b),'zh-CN'));
 for(const type of categories){const group=document.createElement('optgroup');group.label=deviceTypeName(type);for(const model of models.filter(m=>m.type===type)){const option=document.createElement('option');option.value=model.id;option.textContent=model.name;group.appendChild(option)}select.appendChild(group)}
 return select;
}
function fillFromModel(form,model,device=null){
 if(!model)return;
 const assign=(key,value)=>{if(form.elements[key])form.elements[key].value=value??''};
 for(const key of ['name','height','power','powerFactor','weight','vendor','model','color','notes'])assign(key,model[key]);
 if(form.elements.typeChoice){const types=[{id:'',name:'未指定'},...allDeviceTypes()];if(device?.type&&!types.some(t=>t.id===device.type))types.push({id:device.type,name:device.type});const index=types.findIndex(t=>t.id===model.type);if(index>=0)form.elements.typeChoice.value=String(index+1)}
 if(form.elements.type)form.elements.type.value=model.type;
}
const baseDeviceEditor=deviceEditor;
deviceEditor=function(device,start,height){
 baseDeviceEditor(device,start,height);const formElement=$('#editorForm'),first=$('#fields .device-field-group');
 addColorPicker(formElement.elements.color,deviceColor(device||{type:'server'}));
 if(!device){const label=document.createElement('label');label.textContent='从设备模型填充';const select=templateSelect();label.appendChild(select);first.insertBefore(label,first.children[1]||null);select.onchange=()=>fillFromModel(formElement,(project?.data.deviceModels||[]).find(m=>m.id===select.value))}
 const box=document.createElement('div');box.className='save-model-option';box.innerHTML='<label><input type="checkbox" id="saveDeviceModel"> 保存为设备模型</label><input id="deviceModelName" placeholder="模型名称" maxlength="100" hidden>';
 first.appendChild(box);const checkbox=$('#saveDeviceModel'),nameInput=$('#deviceModelName');
 checkbox.onchange=()=>{nameInput.hidden=!checkbox.checked;if(checkbox.checked&&!nameInput.value)nameInput.value=[formElement.elements.vendor.value,formElement.elements.model.value].filter(Boolean).join(' ')||formElement.elements.name.value};
 const baseSubmit=submitEditor;
 submitEditor=()=>{
  let model=null;
  if(checkbox.checked){
   const types=[{id:'',name:'未指定'},...allDeviceTypes()];if(device?.type&&!types.some(t=>t.id===device.type))types.push({id:device.type,name:device.type});
   const type=types[Number(formElement.elements.typeChoice.value)-1]?.id,name=nameInput.value.trim();
   if(!name)throw Error('请输入设备模型名称');if(!type)throw Error('保存模型时请选择设备类型');
   const optional=key=>formElement.elements[key].value===''?null:Number(formElement.elements[key].value);
   model={id:uid(),name,type,height:Number(formElement.elements.height.value),power:optional('power'),powerFactor:optional('powerFactor'),weight:optional('weight'),vendor:formElement.elements.vendor.value.trim(),model:formElement.elements.model.value.trim(),color:formElement.elements.color.value.trim(),notes:formElement.elements.notes.value.trim()};
  }
  baseSubmit();if(model){project.data.deviceModels??=[];project.data.deviceModels.push(model)}
 };
};
const baseBatchAdd=batchAdd;
batchAdd=function(...args){
 baseBatchAdd(...args);const label=document.createElement('label');label.textContent='从设备模型填充';const select=templateSelect();label.appendChild(select);$('#fields').prepend(label);
 select.onchange=()=>fillFromModel($('#editorForm'),(project?.data.deviceModels||[]).find(m=>m.id===select.value));
};
