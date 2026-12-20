'use strict';
const $ = id => document.getElementById(id);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const storageKey = 'collapse45_reviewed_v2';
const markersKey = 'collapse45_marker_positions_v2';
const checksKey = 'collapse45_checks_v8';
const kitChecksKey = 'collapse45_kit_checks_v1';
const followUpsKey = 'collapse45_check_followups_v1';
const isAdmin = document.body.dataset.admin === 'true' && ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const modes = ['driver','passenger','front','rear'];
const defaultMarkers = {
  driver: [
    ['L1',29.45,46.23],['L2',35.49,46.77],['L3',41.98,67.44],['L4',49.67,66.89],['L5',57.36,66.89],['L6',64.95,66.89],['L7',73.08,51.12],['L8',81.65,51.12],['L9',90.55,66.89]
  ],
  passenger: [
    ['R1',67.69,43.31],['R2',61.54,43.31],['R3',55.05,63.88],['R4',47.58,63.88],['R5',40.33,63.88],['R6',33.08,63.88],['R7',25.60,44.39],['R8',18.57,44.39],['R9',11.10,63.88]
  ],
  front: [['CAB',50.73,31.24]],
  rear: [['REAR',52.63,32.74]]
};
let data, items = [], view='driver', page='map', selected='', calibrating=false, checking=false, positions={}, checked={}, kitChecks={}, followUps=[];
const expandedKits = new Set();
function readStorage(key, fallback) {try { const value=JSON.parse(localStorage.getItem(key));return value ?? fallback;}catch{return fallback;}}
function store(key,value){try{localStorage.setItem(key,JSON.stringify(value));}catch{alert('This browser could not save locally. Use export to preserve your changes.');}}
function saveItems(){rebuildKeys();reconcileKitChecks();store(storageKey,items);renderProgress();}
function downloadJSON(name,obj){const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}));a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}
function setPage(name){page=name;document.querySelectorAll('.page').forEach(el=>el.classList.toggle('hidden',el.id!=='page-'+name));document.querySelectorAll('[data-page]').forEach(el=>el.classList.toggle('active',el.dataset.page===name));$('checkSummary')?.classList.toggle('hidden',!checking||name==='notes');if(name==='list')renderList();if(name!=='map')closeDrawer();}
function setView(name){if(!modes.includes(name))return;view=name;document.querySelectorAll('[data-view]').forEach(el=>el.classList.toggle('selected',el.dataset.view===name));$('rigScroller').dataset.rigView=name;$('rigScroller').scrollLeft=0;$('rigImage').src=data.rigViews[name];$('rigImage').alt='Collapse 45 '+name+' view';selected='';closeDrawer();renderMarkers();}
function mapMarkers(){return defaultMarkers[view].map(([id,x,y])=>({id,x:(isAdmin?positions[view]?.[id]?.x:undefined)??x,y:(isAdmin?positions[view]?.[id]?.y:undefined)??y}));}
function renderMarkers(){const container=$('hotspots');container.replaceChildren();mapMarkers().forEach(marker=>{const el=document.createElement('button');el.type='button';el.className='hotspot'+(calibrating?' calibrating':'')+(selected===marker.id?' active':'');el.textContent=marker.id;const p=compProgress(marker.id);if(p.total&&p.done===p.total)el.classList.add('complete');el.title=calibrating?'Drag marker to the corresponding compartment door':`Open ${marker.id}`;el.setAttribute('aria-label',`Compartment ${marker.id}`);el.style.left=marker.x+'%';el.style.top=marker.y+'%';let dragging=false;el.addEventListener('pointerdown',e=>{if(!calibrating)return;dragging=true;el.setPointerCapture(e.pointerId);e.preventDefault();});el.addEventListener('pointermove',e=>{if(!dragging||!calibrating)return;const rect=container.getBoundingClientRect();const x=Math.max(2,Math.min(98,100*(e.clientX-rect.left)/rect.width));const y=Math.max(9,Math.min(91,100*(e.clientY-rect.top)/rect.height));el.style.left=x+'%';el.style.top=y+'%';positions[view] ??={};positions[view][marker.id]={x:+x.toFixed(2),y:+y.toFixed(2)};});el.addEventListener('pointerup',()=>{if(dragging){dragging=false;store(markersKey,positions);$('mapStatus').textContent='Marker position saved in this browser.';}});el.addEventListener('click',()=>{if(!calibrating)openDrawer(marker.id);});container.append(el);});}
function openDrawer(id){selected=id;renderMarkers();$('drawerId').textContent=id;$('drawerTitle').textContent=id==='CAB'?'Cab':id==='REAR'?'Rear access':`Compartment ${id}`;$('drawerSubtitle').textContent=data?.inventoryTranscription?.sourceType==='google_sheets'?'Google Sheets master inventory · reference photo may differ':'Inventory reference · 09/19/2026';$('drawer').classList.remove('hidden');$('scrim').classList.remove('hidden');renderCompartment();}
function closeDrawer(){$('drawer').classList.add('hidden');$('scrim').classList.add('hidden');selected='';if(data)renderMarkers();}
function filteredByComp(){return items.filter(x=>String(x.compartment).trim().toUpperCase()===selected);}
let rowKeys=new WeakMap();
function rebuildKeys(){rowKeys=new WeakMap();const seen=new Map();for(const x of items){const base=JSON.stringify([x.compartment,x.name,x.location,x.source,x.kit,x.quantity,x.sharedWith,!!x.sharedInventoryReference]);const n=(seen.get(base)||0)+1;seen.set(base,n);rowKeys.set(x,base+'#'+n);}}
function itemKey(x){return rowKeys.get(x);}
function renderCompartmentPhoto(){
  // The photo belongs *inside* the scrollable drawer content, above the banner.
  const content = $('drawer').querySelector('.drawer-content');
  let wrap = $('compartmentPhotoWrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'compartmentPhotoWrap';
    wrap.className = 'compartment-photo-wrap';
  }
  if (wrap.parentElement !== content || content.firstElementChild !== wrap) {
    content.prepend(wrap);
  }
  let img = $('compartmentPhoto');
  if (!img) {
    img = document.createElement('img');
    img.id = 'compartmentPhoto';
    wrap.append(img);
  }
  const path = data?.compartmentPhotos?.[selected];
  wrap.classList.toggle('hidden', !path);
  if (!path) {
    img.removeAttribute('src');
    return;
  }
  img.alt = `Photo of compartment ${selected}`;
  img.onerror = () => {
    wrap.classList.add('hidden');
    console.warn(`Compartment photo could not load: ${path}`);
  };
  img.onload = () => wrap.classList.remove('hidden');
  img.src = path;
  img.onclick = () => showPhoto(path);
}

// Virtual kit groups leave the original inventory item records intact. They represent
// a sealed container as one *check unit* until its contents need an item-by-item inspection.
function kitParts(item){
  const raw=String(item.kit||'').trim();
  let parent=String(item.kitParent||'').trim(),section=String(item.kitSection||'').trim();
  if(!parent && raw){
    const delim=raw.includes(' / ')?' / ':raw.includes(' — ')?' — ':null;
    const i=delim?raw.indexOf(delim):-1;
    parent=i<0?raw:raw.slice(0,i);
    if(i>=0)section=raw.slice(i+delim.length);
  }
  return parent?{parent,section}:null;
}
function kitKey(compartment,location,parent){
  const norm=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
  return JSON.stringify([norm(compartment),norm(location),norm(parent)]);
}
function groupedEntries(records){
  const entries=[], groups=new Map();
  records.forEach(item=>{
    const parts=kitParts(item);
    if(!parts){entries.push({type:'item',item});return;}
    const key=kitKey(item.compartment,item.location,parts.parent);
    if(!groups.has(key)){
      const group={type:'kit',key,compartment:item.compartment,location:item.location,name:parts.parent,members:[]};
      groups.set(key,group);entries.push(group);
    }
    groups.get(key).members.push({item,section:parts.section});
  });
  return entries;
}
function allCheckUnits(compartment){
  const records=compartment?items.filter(x=>String(x.compartment||'').toUpperCase()===compartment):items;
  return groupedEntries(records);
}
function kitSignature(group){return JSON.stringify(group.members.map(({item,section})=>[item.name,item.quantity,item.location,section]));}
function kitMode(group){return kitChecks[group.key]?.mode==='open'?'open':'sealed';}
function reconcileKitChecks(){
  let changed=false;
  for(const group of allCheckUnits(null)){
    if(group.type!=='kit')continue;
    const saved=kitChecks[group.key];
    if(saved && saved.signature!==kitSignature(group)){
      delete kitChecks[group.key];
      for(const {item} of group.members)delete checked[itemKey(item)];
      changed=true;
    }
  }
  if(changed){store(checksKey,checked);store(kitChecksKey,kitChecks);}
}

function kitComplete(group){
  if(kitChecks[group.key]?.signature!==kitSignature(group))return false;
  if(kitMode(group)==='sealed')return kitChecks[group.key]?.sealChecked===true;
  return group.members.length>0 && group.members.every(entry=>checked[itemKey(entry.item)]===true);
}
function checkedCountInKit(group){return group.members.filter(entry=>checked[itemKey(entry.item)]===true).length;}
function saveCheckState(){store(checksKey,checked);store(kitChecksKey,kitChecks);renderProgress();renderMarkers();}
function equipmentLine(item,allowCheck=true){
  const key=itemKey(item);
  return `<div class="check-line equipment-row">
    ${checking&&allowCheck?`<input type="checkbox" data-check="${escapeHtml(key)}" aria-label="Check ${escapeHtml(item.name)}" ${checked[key]?'checked':''}>`:''}
    <label>${escapeHtml(item.quantity==null?'':`${item.quantity} × `)}${escapeHtml(item.name)}${item.sharedInventoryReference?'<span class="kit-shared-label">Shared-through reference</span>':''}</label>
    ${toolReference(item.name)?`<button type="button" class="tool-info" data-tool="${escapeHtml(item.name)}" aria-label="Reference for ${escapeHtml(item.name)}">Info</button>`:''}
  </div>`;
}
function kitCard(group){
  const mode=kitMode(group), seal=kitChecks[group.key]?.sealChecked===true && kitChecks[group.key]?.signature===kitSignature(group);
  const complete=kitComplete(group), expanded=expandedKits.has(group.key)||(checking&&mode==='open');
  const qty=group.members.length;
  const status=!checking?`${qty} items inside`:mode==='sealed'?(seal?'Seal verified · contents not individually checked':`${qty} items inside`):`${checkedCountInKit(group)}/${qty} items checked`;
  let prevSection='';
  const memberLines=group.members.map(entry=>{
    const heading=entry.section&&entry.section!==prevSection?`<h4 class="kit-section-heading">${escapeHtml(entry.section)}</h4>`:'';
    prevSection=entry.section;
    return heading+equipmentLine(entry.item,mode==='open');
  }).join('');
  return `<div class="c45-kit-row${complete?' is-complete':''}" data-kit="${escapeHtml(group.key)}">
    <div class="c45-kit-heading equipment-row">
      <div class="c45-kit-meta"><strong>${escapeHtml(group.name)}</strong><small>Kit / bag · ${escapeHtml(status)}</small></div>
      ${checking&&mode==='open'?'<span class="c45-kit-open-indicator">Inspecting</span>':`<button type="button" class="c45-kit-toggle" data-kit-toggle="${escapeHtml(group.key)}" aria-expanded="${expanded}" aria-label="${expanded?'Hide':'Show'} contents of ${escapeHtml(group.name)}">${expanded?'Hide':'Contents'} <span aria-hidden="true">${expanded?'⌃':'⌄'}</span></button>`}
    </div>
    ${checking?(mode==='sealed'?`<div class="c45-kit-check-row">
      <label class="c45-seal-label"><input type="checkbox" data-kit-seal="${escapeHtml(group.key)}" ${seal?'checked':''}> Seal intact / contents unchanged</label>
      <button type="button" class="c45-kit-inspect" data-kit-inspect="${escapeHtml(group.key)}">Open & inspect</button>
    </div>`:`<div class="c45-kit-inspection">Kit opened or modified — verify every listed item.</div>`):''}
    ${expanded?`<div class="c45-kit-contents">${memberLines}</div>`:''}
  </div>`;
}
function renderCompartment(){
  renderCompartmentPhoto();renderProgress();
  const list=filteredByComp(),container=$('compartmentItems');
  if(!list.length){container.innerHTML='<div class="empty">Equipment list not entered for this compartment yet.</div>';return;}
  const sections=new Map();
  list.forEach(item=>{const shelf=String(item.location||'Equipment').trim()||'Equipment';if(!sections.has(shelf))sections.set(shelf,[]);sections.get(shelf).push(item);});
  container.innerHTML=[...sections].map(([shelf,records])=>`<section class="equipment-shelf"><h3 class="equipment-shelf-title">${escapeHtml(shelf)}</h3><div class="equipment-shelf-list">${groupedEntries(records).map(entry=>entry.type==='kit'?kitCard(entry):equipmentLine(entry.item)).join('')}</div></section>`).join('');
  container.querySelectorAll('[data-check]').forEach(el=>el.addEventListener('change',()=>{
    checked[el.dataset.check]=el.checked;saveCheckState();renderCompartment();
  }));
  container.querySelectorAll('[data-tool]').forEach(el=>el.onclick=()=>openToolReference(el.dataset.tool));
  const findGroup=k=>groupedEntries(list).find(g=>g.type==='kit'&&g.key===k);
  container.querySelectorAll('[data-kit-toggle]').forEach(el=>el.onclick=()=>{
    const k=el.dataset.kitToggle;if(expandedKits.has(k))expandedKits.delete(k);else expandedKits.add(k);
    renderCompartment();
  });
  container.querySelectorAll('[data-kit-seal]').forEach(el=>el.addEventListener('change',()=>{
    const g=findGroup(el.dataset.kitSeal);if(!g)return;
    if(el.checked&&!confirm(`Confirm that the seal on "${g.name}" is intact, the kit has not been opened or modified, and you are authorized to use a seal check for this kit. Its contents will NOT be individually marked checked.`)){renderCompartment();return;}
    kitChecks[g.key]={mode:'sealed',sealChecked:el.checked,signature:kitSignature(g)};saveCheckState();renderCompartment();
  }));
  container.querySelectorAll('[data-kit-inspect]').forEach(el=>el.onclick=()=>{
    const g=findGroup(el.dataset.kitInspect);if(!g)return;
    if(!confirm(`Open "${g.name}" for individual inspection? This clears any seal-only verification and requires each of its ${g.members.length} listed items to be checked.`))return;
    kitChecks[g.key]={mode:'open',sealChecked:false,signature:kitSignature(g)};g.members.forEach(({item})=>delete checked[itemKey(item)]);
    expandedKits.add(g.key);saveCheckState();renderCompartment();
  });
}
// Check follow-ups are local review notes, NOT edits to the Google Sheets master.
// A new equipment check does not erase pending follow-ups.
const C45_FOLLOWUP_TYPES={add:'Add to inventory',verify:'Verify item / count',correct:'Correct inventory record',other:'Other check note'};
function noteCompartmentOptions(){return ['L1','L2','L3','L4','L5','L6','L7','L8','L9','R1','R2','R3','R4','R5','R6','R7','R8','R9','REAR','CAB'];}
function freshNoteId(){return 'n'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);}
function saveFollowUps(){store(followUpsKey,followUps);renderFollowUps();}
function openNoteEntry(compartment=''){
  setPage('notes');
  $('noteCompartment').value=noteCompartmentOptions().includes(compartment)?compartment:'';
  $('noteName').focus();
}
function csvValue(v){
  const str=String(v??'');
  // Prevent exported notes from being interpreted as spreadsheet formulas on CSV import.
  const safe=/^[\s]*[=+@\-\t\r]/.test(str)?"'"+str:str;
  return '"'+safe.replaceAll('"','""')+'"';
}
function downloadCSV(name,lines){
  const text='\uFEFF'+lines.map(row=>row.map(csvValue).join(',')).join('\r\n');
  const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function renderFollowUps(){
  const pending=followUps.filter(n=>!n.resolved).length;
  $('noteCount').textContent=pending?`Notes · ${pending}`:'Notes';
  $('notesCount').textContent=`${pending} pending · ${followUps.length} total`;
  const list=$('notesList');
  if(!followUps.length){list.innerHTML='<p class="empty">No follow-ups recorded. During a check, open a compartment and select “Add note” to document an item for later review.</p>';return;}
  const sorted=[...followUps].sort((a,b)=>(a.resolved===b.resolved?0:a.resolved?1:-1)||String(b.createdAt).localeCompare(String(a.createdAt)));
  list.innerHTML=sorted.map(n=>`<article class="followup-entry${n.resolved?' resolved':''}" data-note="${escapeHtml(n.id)}">
    <div class="followup-head"><div><span class="followup-comp">${escapeHtml(n.compartment||'Unassigned')}</span> <span class="followup-kind">${escapeHtml(C45_FOLLOWUP_TYPES[n.type]||C45_FOLLOWUP_TYPES.other)}</span></div><span class="followup-state">${n.resolved?'Resolved':'Pending'}</span></div>
    <strong class="followup-item">${escapeHtml(n.name)}</strong>
    ${n.details?`<p class="followup-details">${escapeHtml(n.details)}</p>`:''}
    <div class="followup-actions"><small>${escapeHtml(new Date(n.createdAt).toLocaleString())}</small><div>
      <button type="button" class="outline" data-note-resolve="${escapeHtml(n.id)}">${n.resolved?'Reopen':'Mark resolved'}</button>
      <button type="button" class="outline" data-note-delete="${escapeHtml(n.id)}">Delete</button>
    </div></div>
  </article>`).join('');
  list.querySelectorAll('[data-note-resolve]').forEach(b=>b.onclick=()=>{const n=followUps.find(x=>x.id===b.dataset.noteResolve);if(!n)return;n.resolved=!n.resolved;n.updatedAt=new Date().toISOString();saveFollowUps();});
  list.querySelectorAll('[data-note-delete]').forEach(b=>b.onclick=()=>{const n=followUps.find(x=>x.id===b.dataset.noteDelete);if(!n||!confirm(`Delete follow-up "${n.name}" from this device? This cannot be undone.`))return;followUps=followUps.filter(x=>x.id!==n.id);saveFollowUps();});
}
function initFollowUps(){
  followUps=readStorage(followUpsKey,[]);
  if(!Array.isArray(followUps))followUps=[];
  const select=$('noteCompartment');
  for(const comp of noteCompartmentOptions()){const option=document.createElement('option');option.value=comp;option.textContent=comp;select.append(option);}
  $('noteForm').onsubmit=e=>{
    e.preventDefault();
    const name=$('noteName').value.trim(),details=$('noteDetails').value.trim();
    if(!name)return;
    const now=new Date().toISOString();
    followUps.push({id:freshNoteId(),createdAt:now,updatedAt:now,type:$('noteType').value,compartment:select.value,name,details,resolved:false});
    saveFollowUps();
    $('noteName').value='';$('noteDetails').value='';$('noteName').focus();
  };
  $('noteExportCSV').onclick=()=>downloadCSV('Collapse45_Inventory_Followups.csv',[
    ['Status','Compartment','Action','Item / kit','Details / reason','Created','Updated'],
    ...followUps.map(n=>[n.resolved?'Resolved':'Pending',n.compartment,C45_FOLLOWUP_TYPES[n.type]||n.type,n.name,n.details,n.createdAt,n.updatedAt])
  ]);
  $('noteExportJSON').onclick=()=>downloadJSON('Collapse45_Inventory_Followups_Backup.json',{version:1,source:'Collapse 45 local check notes',exportedAt:new Date().toISOString(),notes:followUps});
  $('noteCopy').onclick=async()=>{
    const lines=followUps.filter(n=>!n.resolved).map(n=>`[${n.compartment||'Unassigned'}] ${C45_FOLLOWUP_TYPES[n.type]||n.type}: ${n.name}${n.details?' — '+n.details:''}`);
    if(!lines.length){alert('No pending follow-ups to copy.');return;}
    try{await navigator.clipboard.writeText(lines.join('\n'));$('noteCopyStatus').textContent='Pending notes copied.';}
    catch{$('noteCopyStatus').textContent='Clipboard unavailable. Use Export CSV instead.';}
  };
  $('noteClearResolved').onclick=()=>{
    const count=followUps.filter(n=>n.resolved).length;
    if(!count||!confirm(`Remove ${count} resolved follow-up(s) from this device? Export a backup first if needed.`))return;
    followUps=followUps.filter(n=>!n.resolved);saveFollowUps();
  };
  $('openNotesFromChecks').onclick=()=>openNoteEntry('');
  $('addCompartmentNote').onclick=()=>openNoteEntry(selected);
  renderFollowUps();
}
// Compact equipment finder. Filters apply to the currently loaded (possibly Excel-imported) records.
let listCompartment='ALL', listSort='compartment';
function renderList(){
  const q=$('globalSearch').value.toLowerCase().trim();
  const base=items.filter(x=>listCompartment==='ALL'||String(x.compartment??'').trim().toUpperCase()===listCompartment);
  const list=[];
  for(const entry of groupedEntries(base)){
    if(entry.type==='item'){
      const x=entry.item;
      if(!q||[x.name,x.compartment,x.location].some(v=>String(v??'').toLowerCase().includes(q)))
        list.push({name:x.name,compartment:x.compartment,location:x.location,quantity:x.quantity,kind:'item',kitKey:''});
    }else{
      const kitMatch=[entry.name,entry.compartment,entry.location].some(v=>String(v??'').toLowerCase().includes(q));
      if(!q||kitMatch)list.push({name:entry.name,compartment:entry.compartment,location:entry.location,quantity:`Kit · ${entry.members.length} items`,kind:'kit',kitKey:entry.key});
      else for(const m of entry.members){const x=m.item;
        if(String(x.name??'').toLowerCase().includes(q)||String(m.section??'').toLowerCase().includes(q))
          list.push({name:x.name,compartment:x.compartment,location:x.location,quantity:x.quantity,kind:'contained',kitKey:entry.key,inside:entry.name});
      }
    }
  }
  const rank=id=>{const m=/^([LR])(\d+)$/.exec(String(id??'').toUpperCase());return m?(m[1]==='L'?0:100)+Number(m[2]):id==='CAB'?200:id==='REAR'?201:999;};
  list.sort((a,b)=>listSort==='name'?String(a.name).localeCompare(String(b.name))||rank(a.compartment)-rank(b.compartment):listSort==='location'?String(a.location).localeCompare(String(b.location))||String(a.name).localeCompare(String(b.name)):rank(a.compartment)-rank(b.compartment)||String(a.location).localeCompare(String(b.location))||String(a.name).localeCompare(String(b.name)));
  $('listCount').textContent=`${list.length} displayed · ${items.length} source records${!q?' (kits collapsed)':''}`;
  $('listResults').innerHTML=list.length?`<div class="inventory-table-scroll"><table class="inventory-table"><thead><tr><th scope="col">Equipment / kit</th><th scope="col">Compartment</th><th scope="col">Shelf / location</th><th scope="col">Qty</th><th scope="col"><span class="sr-only">Open</span></th></tr></thead><tbody>${list.map(x=>{
    const compartment=String(x.compartment??'').trim().toUpperCase(),linked=/^(L[1-9]|R[1-9]|CAB|REAR)$/.test(compartment);
    return `<tr class="${x.kind==='kit'?'list-kit-row':''}"><td>${x.kind==='kit'?'<span class="list-kit-symbol" aria-hidden="true">▣</span> ':''}${escapeHtml(x.name??'Unnamed equipment')}${x.inside?`<small class="list-inside">Inside ${escapeHtml(x.inside)}</small>`:''}</td><td>${escapeHtml(compartment||'—')}</td><td>${escapeHtml(x.location||'—')}</td><td class="qty">${escapeHtml(x.quantity??'—')}</td><td>${linked?`<button type="button" class="inventory-open" data-open-compartment="${escapeHtml(compartment)}" ${x.kitKey?`data-open-kit="${escapeHtml(x.kitKey)}"`:''}>View</button>`:''}</td></tr>`;
  }).join('')}</tbody></table></div>`:`<div class="empty">No equipment matches your search and compartment filter.</div>`;
  $('listResults').querySelectorAll('[data-open-compartment]').forEach(btn=>btn.addEventListener('click',()=>{
    const compartment=btn.dataset.openCompartment;
    if(btn.dataset.openKit)expandedKits.add(btn.dataset.openKit);
    const next=compartment==='REAR'?'rear':compartment==='CAB'?'front':compartment.startsWith('L')?'driver':'passenger';
    setPage('map');setView(next);openDrawer(compartment);
  }));
}

function showPhoto(path){$('viewerImg').src=path;$('viewerCaption').textContent=path.split('/').pop();$('viewer').showModal();}
function renderGallery(id,paths){const target=$(id);target.replaceChildren();paths.forEach((path,i)=>{const button=document.createElement('button');button.className='photo';const image=document.createElement('img');image.src=path;image.loading='lazy';image.alt='Source photo '+(i+1);const text=document.createElement('span');text.textContent=path.split('/').pop();button.append(image,text);button.addEventListener('click',()=>showPhoto(path));target.append(button);});}
function init(){
 if(data?.inventoryTranscription?.sourceType==='google_sheets'){const bar=document.querySelector('.info-bar');if(bar)bar.textContent=`Collapse 45 · Unit 3306 — Inventory synchronized from the Google Sheets master${data.inventoryRevision?' · Last sync: '+new Date(data.inventoryRevision).toLocaleString():''}. Confirm current equipment before operational use.`;}
 $('listCompartment').onchange=e=>{listCompartment=e.target.value;renderList();};$('listSort').onchange=e=>{listSort=e.target.value;renderList();};$('clearListFilters').onclick=()=>{listCompartment='ALL';listSort='compartment';$('listCompartment').value='ALL';$('listSort').value='compartment';$('globalSearch').value='';renderList();};
 positions=isAdmin?readStorage(markersKey,{}):{};checked=readStorage(checksKey,{})||{};kitChecks=readStorage(kitChecksKey,{})||{};const saved=isAdmin?readStorage(storageKey,null):null;items=Array.isArray(saved)?saved:(Array.isArray(data.items)?data.items:[]);rebuildKeys();reconcileKitChecks();
 renderGallery('photos',data.photos||[]);renderGallery('sheetsGrid',data.sourceSheets||[]);initFollowUps();
 document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>setPage(b.dataset.page));document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>setView(b.dataset.view));
 $('closeDrawer').onclick=closeDrawer;$('scrim').onclick=closeDrawer;
 $('checkToggle').onclick=()=>{checking=!checking;$('checkToggle').textContent=checking?'✓ Exit check mode':'☑ Check mode';$('checkToggle').classList.toggle('active',checking);$('checkToggle').setAttribute('aria-pressed',String(checking));if(selected)renderCompartment();else renderProgress();};
 $('checkAll').textContent='✓ Check loose items';
 $('checkAll').onclick=()=>{if(!checking||!confirm('Mark only LOOSE inventory items in this compartment as checked? Each kit still requires its own seal confirmation or complete item-by-item inspection.'))return;allCheckUnits(selected).filter(e=>e.type==='item').forEach(e=>checked[itemKey(e.item)]=true);saveCheckState();renderCompartment();};
 $('clearChecks').onclick=()=>{filteredByComp().forEach(x=>delete checked[itemKey(x)]);for(const e of allCheckUnits(selected))if(e.type==='kit')delete kitChecks[e.key];saveCheckState();renderCompartment();};
 $('resetAllChecks').onclick=()=>{if(!confirm('Start a new local check and clear all item and kit-seal checks?'))return;checked={};kitChecks={};store(checksKey,checked);store(kitChecksKey,kitChecks);renderProgress();renderMarkers();if(selected)renderCompartment();};
 $('printComp').onclick=()=>window.print();$('printBtn').onclick=()=>window.print();$('themeBtn').onclick=()=>document.body.classList.toggle('light');
 $('globalSearch').addEventListener('input',()=>{if($('globalSearch').value.trim()){listCompartment='ALL';$('listCompartment').value='ALL';setPage('list');}renderList();});
 $('closeViewer').onclick=()=>$('viewer').close();$('closeTool').onclick=()=>$('toolDialog').close();document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('viewer').open&&!$('toolDialog').open)closeDrawer();});
 if(isAdmin){const select=$('compartmentSelect');['L1','L2','L3','L4','L5','L6','L7','L8','L9','R1','R2','R3','R4','R5','R6','R7','R8','R9','CAB','REAR'].forEach(id=>{const op=document.createElement('option');op.textContent=id;op.value=id;select.append(op);});$('calibrateBtn').onclick=()=>{calibrating=!calibrating;$('calibrateBtn').textContent=calibrating?'✓ Done calibrating':'♧ Calibrate';$('resetMap').classList.toggle('hidden',!calibrating);$('mapStatus').textContent=calibrating?'Drag markers to their compartment doors.':'Select a compartment to view its inventory.';closeDrawer();renderMarkers();};$('resetMap').onclick=()=>{if(!confirm('Reset marker positions for the current view?'))return;delete positions[view];store(markersKey,positions);renderMarkers();};$('addHere').onclick=()=>{const id=selected;setPage('list');$('compartmentSelect').value=id;$('entryForm').closest('details').open=true;$('entryForm').elements.namedItem('name').focus();};$('entryForm').onsubmit=e=>{e.preventDefault();const record=Object.fromEntries(new FormData(e.target));record.quantity=record.quantity===''?null:Number(record.quantity);if(!record.name?.trim())return;items.push(record);saveItems();e.target.reset();renderList();alert('Saved on this device. This is not a shared or approved apparatus inventory.');};$('exportItems').onclick=()=>downloadJSON('collapse45_reviewed_equipment.json',{apparatus:'Collapse 45',unit:'3306',items});$('importItems').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;const payload=JSON.parse(await file.text());if(!Array.isArray(payload.items))throw Error('Expected a JSON object with an items array');if(!confirm('Replace all equipment records saved in this browser with these imported records?'))return;items=payload.items;saveItems();renderList();}catch(err){alert('Import failed: '+err.message)}finally{e.target.value='';}}; initExcelImport();initAdminTools();}
 setView('driver');renderList();renderProgress();loadSpecs();initOffline();
}
fetch('inventory.json').then(r=>{if(!r.ok)throw Error('HTTP '+r.status);return r.json()}).then(value=>{data=value;if(!data.rigViews)throw Error('Missing rigViews');init();}).catch(err=>{console.error(err);document.querySelector('.info-bar').textContent='Dashboard could not initialize: '+err.message;});

// Collapse 45 Excel / CSV import. Local-only: no uploads or external libraries.
'use strict';
const C45_ALLOWED_COMPARTMENTS = new Set([...Array.from({length:9},(_,i)=>'L'+(i+1)),...Array.from({length:9},(_,i)=>'R'+(i+1)),'CAB','REAR']);
const C45_HEADERS = {
  compartment:['compartment','compartment id','compartment number','comp'],
  name:['equipment name','equipment','name','item','item name','description'],
  quantity:['quantity','qty','count','number'],
  location:['shelf / location','shelf/location','shelf','location','storage location'],
  kit:['kit','subkit','group'], source:['source photograph','source photo','source','photograph'],
  sharedWith:['shared with','sharedwith'], sharedInventoryReference:['shared reference','shared inventory reference']
};
const c45Norm = s => String(s??'').toLowerCase().trim().replace(/\s+/g,' ');
const c45Text = s => String(s??'').trim();
const c45Esc = s => escapeHtml(s);
function c45Xml(text){const doc=new DOMParser().parseFromString(text,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('Invalid Excel worksheet XML.');return doc;}
function c45Child(el,name){return Array.from(el.children||[]).find(x=>x.localName===name);}
function c45Children(el,name){return Array.from(el.children||[]).filter(x=>x.localName===name);}
function c45AllText(el){return Array.from(el?.getElementsByTagName('*')||[]).filter(x=>x.localName==='t').map(x=>x.textContent).join('');}
function c45ColIndex(cellRef){const letters=(cellRef.match(/^[A-Za-z]+/)||[''])[0].toUpperCase();let n=0;for(const c of letters)n=n*26+c.charCodeAt(0)-64;return n-1;}
function c45ZipEntries(bytes){
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let eocd=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65558);i--){if(v.getUint32(i,true)===0x06054b50){eocd=i;break;}}
  if(eocd<0)throw Error('This is not a valid .xlsx file (ZIP directory not found).');
  const count=v.getUint16(eocd+10,true), offset=v.getUint32(eocd+16,true);
  if(count===65535||offset===0xffffffff)throw Error('ZIP64 Excel files are not supported; save a standard .xlsx workbook.');
  const entries=new Map();let p=offset;
  for(let i=0;i<count;i++){
    if(v.getUint32(p,true)!==0x02014b50)throw Error('The workbook ZIP directory is damaged.');
    const method=v.getUint16(p+10,true),size=v.getUint32(p+20,true),nameLen=v.getUint16(p+28,true),extraLen=v.getUint16(p+30,true),commentLen=v.getUint16(p+32,true),local=v.getUint32(p+42,true);
    const name=new TextDecoder().decode(bytes.subarray(p+46,p+46+nameLen));
    if(name.includes('..'))throw Error('Unsafe workbook path.');
    entries.set(name,{method,size,local});p+=46+nameLen+extraLen+commentLen;
  }
  async function read(name){
    const entry=entries.get(name);if(!entry)throw Error('Missing workbook part: '+name);
    const p=entry.local;if(v.getUint32(p,true)!==0x04034b50)throw Error('Damaged workbook ZIP entry.');
    const start=p+30+v.getUint16(p+26,true)+v.getUint16(p+28,true);
    const compressed=bytes.slice(start,start+entry.size);
    if(entry.method===0)return new TextDecoder().decode(compressed);
    if(entry.method!==8)throw Error('Unsupported workbook ZIP compression.');
    if(typeof DecompressionStream==='undefined')throw Error('Excel import requires a recent Chrome or Edge browser.');
    const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new TextDecoder().decode(await new Response(stream).arrayBuffer());
  }
  return {entries,read};
}
async function c45ReadXlsx(file){
  const bytes=new Uint8Array(await file.arrayBuffer()), zip=c45ZipEntries(bytes);
  const wb=c45Xml(await zip.read('xl/workbook.xml'));
  const rels=c45Xml(await zip.read('xl/_rels/workbook.xml.rels'));
  const maps=new Map(Array.from(rels.getElementsByTagName('*')).filter(x=>x.localName==='Relationship').map(x=>[x.getAttribute('Id'),x.getAttribute('Target')]));
  const sheets=Array.from(wb.getElementsByTagName('*')).filter(x=>x.localName==='sheet');
  if(!sheets.length)throw Error('Workbook has no worksheets.');
  const sheet=sheets.find(x=>/^(inventory|equipment|equipment inventory)$/i.test(x.getAttribute('name')||''))||sheets[0];
  const rid=Array.from(sheet.attributes).find(x=>x.localName==='id')?.value;
  const target=maps.get(rid);if(!target)throw Error('Cannot locate the Inventory worksheet.');
  const path=target.startsWith('/')?target.slice(1):target.startsWith('xl/')?target:'xl/'+target;
  let strings=[];
  if(zip.entries.has('xl/sharedStrings.xml')){
    const shared=c45Xml(await zip.read('xl/sharedStrings.xml'));
    strings=Array.from(shared.getElementsByTagName('*')).filter(x=>x.localName==='si').map(x=>c45AllText(x));
  }
  const doc=c45Xml(await zip.read(path));
  const rows=Array.from(doc.getElementsByTagName('*')).filter(x=>x.localName==='row').map(row=>{
    const values=[];
    c45Children(row,'c').forEach(cell=>{
      const col=c45ColIndex(cell.getAttribute('r')||'');if(col<0||col>100) return;
      const type=cell.getAttribute('t');const v=c45Child(cell,'v')?.textContent??'';
      values[col]=type==='s'?strings[Number(v)]??'':type==='inlineStr'?c45AllText(c45Child(cell,'is')):type==='b'?(v==='1'):v;
    });
    return {line:Number(row.getAttribute('r'))||0,values};
  });
  return {rows,sheet:sheet.getAttribute('name')||'Sheet1'};
}
function c45ReadCsv(text){
  text=text.replace(/^\uFEFF/,'');const records=[];let row=[],value='',quoted=false,line=1,recordLine=1;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){if(ch==='"'&&text[i+1]==='"'){value+='"';i++;}else if(ch==='"')quoted=false;else{value+=ch;if(ch==='\n')line++;}}
    else if(ch==='"')quoted=true;
    else if(ch===','){row.push(value);value='';}
    else if(ch==='\n'||ch==='\r'){
      if(ch==='\r'&&text[i+1]==='\n')i++;
      row.push(value);records.push({line:recordLine,values:row});row=[];value='';line++;recordLine=line;
    }else value+=ch;
  }
  if(quoted)throw Error('CSV contains an unterminated quoted value.');
  if(value!==''||row.length){row.push(value);records.push({line:recordLine,values:row});}
  return {rows:records,sheet:'CSV'};
}
function c45MapRows(source){
  const rows=source.rows;
  const headerIndex=rows.findIndex(r=>r.values.some(x=>C45_HEADERS.compartment.includes(c45Norm(x)))&&r.values.some(x=>C45_HEADERS.name.includes(c45Norm(x))));
  if(headerIndex<0)throw Error('Missing header row. Required: Compartment, Equipment Name, Quantity, Shelf / Location.');
  const header=rows[headerIndex].values.map(c45Norm);
  const col={};for(const [key,names] of Object.entries(C45_HEADERS))col[key]=header.findIndex(h=>names.includes(h));
  for(const key of ['compartment','name','quantity','location'])if(col[key]<0)throw Error('Missing required column: '+key+'.');
  const errors=[],records=[];
  for(const row of rows.slice(headerIndex+1)){
    const get=key=>col[key]<0?'':row.values[col[key]];
    if(!row.values.some(x=>c45Text(x)!==''))continue;
    const compartment=c45Text(get('compartment')).toUpperCase(),name=c45Text(get('name'));
    const quantityValue=c45Text(get('quantity')), location=c45Text(get('location'));
    if(!C45_ALLOWED_COMPARTMENTS.has(compartment)){errors.push(`Row ${row.line}: invalid compartment "${compartment}".`);continue;}
    if(!name){errors.push(`Row ${row.line}: equipment name is missing.`);continue;}
    if(!location){errors.push(`Row ${row.line}: shelf/location is missing.`);continue;}
    if(quantityValue.length>80||/^-[0-9]/.test(quantityValue)||(/^[0-9]+$/.test(quantityValue)&&Number(quantityValue)>1000000)){errors.push(`Row ${row.line}: invalid quantity.`);continue;}
    const entry={name,quantity:quantityValue===''?null:/^[0-9]+$/.test(quantityValue)?Number(quantityValue):quantityValue,compartment,location};
    if(c45Text(get('kit')))entry.kit=c45Text(get('kit'));
    if(c45Text(get('source')))entry.source=c45Text(get('source'));
    if(c45Text(get('sharedWith')))entry.sharedWith=c45Text(get('sharedWith')).toUpperCase();
    const shared=c45Norm(get('sharedInventoryReference'));
    if(['true','yes','1','y'].includes(shared))entry.sharedInventoryReference=true;
    records.push(entry);
  }
  if(!records.length)throw Error('No valid inventory rows were found.');
  return {records,errors,sheet:source.sheet};
}
function c45Diff(before,after){
  const key=x=>[x.compartment,c45Norm(x.name),c45Norm(x.location),c45Norm(x.kit),c45Norm(x.sharedWith),x.sharedInventoryReference?'shared':''].join('|');
  const bag=arr=>{const m=new Map();arr.forEach(x=>{const k=key(x);if(!m.has(k))m.set(k,[]);m.get(k).push(x);});return m;};
  const a=bag(before),b=bag(after),changes=[];let added=0,removed=0,changed=0,unchanged=0;
  for(const k of new Set([...a.keys(),...b.keys()])){
    const old=a.get(k)||[],neu=b.get(k)||[];
    for(let i=0;i<Math.max(old.length,neu.length);i++){
      const x=old[i],y=neu[i];
      if(!x){added++;changes.push({type:'Added',item:y});}
      else if(!y){removed++;changes.push({type:'Removed',item:x});}
      else if(x.quantity!==y.quantity||c45Text(x.source)!==c45Text(y.source)){
        changed++;changes.push({type:'Changed',item:y,from:x});
      }else unchanged++;
    }
  }
  return {added,removed,changed,unchanged,changes};
}
function c45ClosePreview(){c45Pending=null;$('excelPreview').close();$('excelFile').value='';}
let c45Pending=null;
function initExcelImport(){
  const input=$('excelFile'), dialog=$('excelPreview'),stats=$('excelStats'),detail=$('excelDetails'),apply=$('excelApply');
  input.addEventListener('change',async()=>{
    const file=input.files?.[0];if(!file)return;
    c45Pending=null;apply.disabled=true;
    dialog.showModal();stats.textContent='Reading and validating '+file.name+'…';detail.replaceChildren();
    try{
      if(file.size>15*1024*1024)throw Error('File exceeds 15 MB.');
      const ext=file.name.split('.').pop().toLowerCase();
      const parsed=ext==='csv'?c45ReadCsv(await file.text()):ext==='xlsx'?await c45ReadXlsx(file):null;
      if(!parsed)throw Error('Select a .xlsx or .csv file. Old .xls files must be saved as .xlsx.');
      const {records,errors,sheet}=c45MapRows(parsed);
      const diff=c45Diff(items,records);
      stats.innerHTML=`<strong>${c45Esc(file.name)}</strong> · Sheet: ${c45Esc(sheet)}<div class="excel-summary"><span>${records.length} rows</span><span>${diff.added} added</span><span>${diff.changed} changed</span><span>${diff.removed} removed</span><span>${diff.unchanged} unchanged</span></div>`;
      if(errors.length){
        const box=document.createElement('div');box.className='excel-errors';box.innerHTML=`<strong>Import blocked: ${errors.length} invalid row(s)</strong><ul>${errors.slice(0,35).map(x=>`<li>${c45Esc(x)}</li>`).join('')}</ul>${errors.length>35?'<p>Additional errors not shown.</p>':''}`;detail.append(box);
      }else{
        const warning=document.createElement('p');warning.className='muted';warning.textContent='Preview only. Confirming replaces the equipment inventory saved in this browser. Photographs, apparatus views, and marker positions are not changed. GitHub is NOT updated automatically.';detail.append(warning);
        const table=document.createElement('div');table.className='excel-diff';
        if(diff.changes.length){table.innerHTML=`<table><thead><tr><th>Change</th><th>Compartment</th><th>Equipment</th><th>Qty</th></tr></thead><tbody>${diff.changes.slice(0,100).map(x=>`<tr><td>${x.type}</td><td>${c45Esc(x.item.compartment)}</td><td>${c45Esc(x.item.name)}</td><td>${x.from?c45Esc(x.from.quantity??'—')+' → ':''}${c45Esc(x.item.quantity??'—')}</td></tr>`).join('')}</tbody></table>${diff.changes.length>100?`<p class="muted">Showing first 100 of ${diff.changes.length} changes.</p>`:''}`;}
        else table.textContent='No changes found.';
        detail.append(table);c45Pending=records;apply.disabled=false;
      }
    }catch(err){stats.textContent='Import failed';const box=document.createElement('p');box.className='excel-errors';box.textContent=err.message;detail.append(box);}
  });
  $('excelCancel').onclick=c45ClosePreview;
  dialog.addEventListener('cancel',()=>{c45Pending=null;input.value='';});
  apply.onclick=()=>{
    if(!c45Pending)return;
    const prior=items;
    try{
      const saved=JSON.stringify(c45Pending);localStorage.setItem(storageKey,saved);
      items=c45Pending;c45Pending=null;rebuildKeys();renderProgress();renderMarkers();renderList();if(selected)renderCompartment();
      const full={...data,items};
      downloadJSON('collapse45_inventory_for_github.json',full);
      c45ClosePreview();
      alert('Inventory imported on this browser. A complete inventory JSON file was also downloaded. To share updates or make them permanent in GitHub, back up the repository inventory.json and upload the downloaded file renamed as inventory.json.');
    }catch(err){items=prior;alert('Could not save inventory: '+err.message+'; no changes applied.');}
  };
  $('excelExport').onclick=()=>downloadJSON('collapse45_inventory_for_github.json',{...data,items});
  $('excelTemplate').onclick=()=>{const headers=['Compartment','Equipment Name','Quantity','Shelf / Location','Kit','Source Photograph','Shared With','Shared Reference'];const lines=[headers,...items.map(i=>[i.compartment,i.name,i.quantity??'',i.location??'',i.kit??'',i.source??'',i.sharedWith??'',i.sharedInventoryReference?'Yes':''])];
    const csv=lines.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
    const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='collapse45_inventory_template.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
}

function compProgress(id){const units=allCheckUnits(id);return {total:units.length,done:units.filter(e=>e.type==='kit'?kitComplete(e):checked[itemKey(e.item)]===true).length};}
function renderProgress(){
  const units=allCheckUnits(null),total=units.length,done=units.filter(e=>e.type==='kit'?kitComplete(e):checked[itemKey(e.item)]===true).length;
  const pct=total?Math.round(done/total*100):0;
  $('overallProgressText').textContent=`${done} of ${total} equipment / kits checked (${pct}%)`;
  $('overallProgress').max=total||1;$('overallProgress').value=done;
  $('checkSummary').classList.toggle('hidden',!checking||page==='notes');$('checkAll').classList.toggle('hidden',!checking);$('clearChecks').classList.toggle('hidden',!checking);$('addCompartmentNote').classList.toggle('hidden',!checking);
  const p=compProgress(selected);$('compProgress').classList.toggle('hidden',!checking);$('compProgress').textContent=`${p.done} of ${p.total} equipment / kits checked · Sealed kits count as verified containers, NOT individually verified contents.`;
  const target=$('checkCompartments');target.replaceChildren();
  for(const id of modes.flatMap(m=>defaultMarkers[m].map(x=>x[0]))){
    const p=compProgress(id),b=document.createElement('button');b.className='check-chip'+(p.total&&p.done===p.total?' complete':'');b.textContent=`${id} · ${p.done}/${p.total}`;
    b.onclick=()=>{setPage('map');setView(id==='CAB'?'front':id==='REAR'?'rear':id[0]==='L'?'driver':'passenger');openDrawer(id);};target.append(b);
  }
}
const toolRefs=[[/^Honda Generator/i,'Portable generator','Supplies electrical power to compatible equipment. Confirm the exact generator model, electrical ratings and manufacturer instructions.'],[/^Sked$/i,'Flexible rescue litter','A flexible patient packaging and transport device used in technical rescue.'],[/^Tri-Pod$/i,'Rescue tripod','An elevated anchor system for compatible rescue rigging. Configuration and loading require trained personnel and manufacturer guidance.'],[/^Stokes Basket$/i,'Rescue basket','A rigid litter used for patient transport and compatible rescue rigging.'],[/^Stanley Concrete Chain Saw$/i,'Concrete chain saw','A specialized saw for cutting concrete or masonry using compatible equipment.'],[/^Stanley Sump Pump$/i,'Sump pump','Removes accumulated water where the equipment and operating conditions are suitable.'],[/Search Camera/i,'Search camera','Helps rescuers visually examine restricted or inaccessible spaces.'],[/Bottle Jack with Handles/i,'Bottle jack','A hydraulic lifting device. Do not infer safe working limits from this reference.'],[/Cribbing$/i,'Cribbing','Wood members used in compatible stabilization and support systems.'],[/Paratech Struts$/i,'Rescue strut','A component of a compatible stabilization or shoring system. Exact capacity depends on model and configuration.'],[/Compound Miter Saw/i,'Miter saw','A saw used for dimensional lumber cuts, including shoring material preparation.'],[/^Stihl Chainsaw$/i,'Chainsaw','A powered saw used for compatible cutting tasks. Verify the actual model and chain.'],[/^Concrete Cutting Chainsaw$/i,'Concrete-cutting chainsaw','A specialized saw for concrete cutting with compatible chain and power supply.']];
function toolReference(name){return toolRefs.find(x=>x[0].test(String(name)));}
function openToolReference(name){const ref=toolReference(name);if(!ref)return;$('toolTitle').textContent=ref[1];$('toolItem').textContent=name;$('toolPurpose').textContent=ref[2];$('toolDialog').showModal();}
// v8.2.3: keep unfilled records in JSON and the admin editor, but omit them from the public Specs list.
// Each populated entry is a keyboard-accessible disclosure. Its source is revealed only on click/tap.
let specsData=null;
async function loadSpecs(){
  try {
    const res=await fetch('apparatus-specs.json');
    if(!res.ok)throw Error('HTTP '+res.status);
    specsData=await res.json();
    const box=$('apparatusSpecs');
    box.replaceChildren();
    let visible=0;
    for(const group of specsData.groups||[]){
      const populated=(group.fields||[]).filter(f=>f.value!=null&&String(f.value).trim()!=='');
      if(!populated.length)continue;
      const section=document.createElement('section');
      section.className='spec-section';
      const h=document.createElement('h3');
      h.textContent=group.title;
      section.append(h);
      const list=document.createElement('div');
      list.className='spec-list';
      for(const f of populated){
        visible++;
        const source=String(f.source||'').trim();
        const entry=document.createElement(source?'details':'div');
        entry.className='spec-entry'+(source?'':' spec-entry-no-source');
        const main=document.createElement(source?'summary':'div');
        main.className='spec-entry-main';
        const label=document.createElement('span');
        label.className='spec-entry-label';
        label.textContent=f.label;
        const value=document.createElement('span');
        value.className='spec-entry-value';
        value.textContent=String(f.value).trim();
        const arrow=document.createElement('span');
        arrow.className='spec-entry-arrow';
        arrow.setAttribute('aria-hidden','true');
        arrow.textContent=source?'⌄':'';
        main.append(label,value,arrow);
        entry.append(main);
        if(source){
          const panel=document.createElement('div');
          panel.className='spec-entry-source';
          const heading=document.createElement('strong');
          heading.textContent='Source / verification reference';
          const detail=document.createElement('p');
          detail.textContent=source;
          panel.append(heading,detail);
          entry.append(panel);
        }
        list.append(entry);
      }
      section.append(list);
      box.append(section);
    }
    if(!visible){
      const message=document.createElement('p');
      message.className='muted';
      message.textContent='No apparatus specifications have been entered yet.';
      box.append(message);
    }
    // Preserve the complete dataset, including blank fields, in the private editor.
    if(isAdmin)renderSpecEditor();
  }catch(e){$('apparatusSpecs').textContent='Specification file unavailable: '+e.message;}
}
function renderSpecEditor(){const box=$('specEditFields');box.replaceChildren();for(const g of specsData.groups){const h=document.createElement('h3');h.textContent=g.title;box.append(h);for(const f of g.fields){const wrap=document.createElement('div');wrap.className='spec-edit-row';for(const [field,label] of [['value',f.label],['source','Source / verification reference']]){const l=document.createElement('label');l.textContent=label;const input=document.createElement('input');input.value=f[field]||'';input.placeholder=field==='value'?'Not yet verified':'Manufacturer plate, manual, date…';input.oninput=()=>{f[field]=input.value.trim();};l.append(input);wrap.append(l);}box.append(wrap);}}}
function initAdminTools(){ $('exportSpecs').onclick=()=>{if(!specsData)return;if(specsData.groups.some(g=>g.fields.some(f=>f.value&&!f.source))){alert('Enter a source for every populated specification before exporting.');return;}downloadJSON('apparatus-specs.json',specsData);};$('exportMarkers').onclick=()=>downloadJSON('collapse45-marker-coordinates.json',Object.fromEntries(modes.map(m=>[m,Object.fromEntries(defaultMarkers[m].map(([id,x,y])=>[id,positions[m]?.[id]||{x,y}]))])));$('adminNotice').textContent='Local administration only. Export changes and publish them through your authorized GitHub account.';}
async function initOffline(){const warning=$('offlineWarning');const connection=()=>warning.classList.toggle('hidden',navigator.onLine);connection();window.addEventListener('online',connection);window.addEventListener('offline',connection);if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='using-snapshot')warning.classList.remove('hidden');});const status=$('offlineStatus'),btn=$('offlineSave');if(isAdmin){$('offlinePanel').classList.add('hidden');return;}if(!('serviceWorker' in navigator)||!window.isSecureContext){status.textContent='Offline saving requires HTTPS or localhost.';btn.disabled=true;return;}try{try{await navigator.serviceWorker.register('./sw.js');}catch(e){if(!await navigator.serviceWorker.getRegistration())throw e;}await navigator.serviceWorker.ready;const send=(msg)=>new Promise((resolve,reject)=>{const worker=navigator.serviceWorker.controller||navigator.serviceWorker.ready.then(r=>r.active);Promise.resolve(worker).then(w=>{const ch=new MessageChannel();const timeout=setTimeout(()=>reject(Error('Offline request timed out. Reconnect and try again.')),120000);ch.port1.onmessage=e=>{clearTimeout(timeout);resolve(e.data);};w.postMessage(msg,[ch.port2]);}).catch(reject);});const report=await send({type:'status'});status.textContent=report.saved?'Offline snapshot saved '+new Date(report.saved).toLocaleString()+'. Re-save after inventory updates.':'No offline snapshot saved.';btn.onclick=async()=>{btn.disabled=true;status.textContent='Saving inventory and reference images…';try{const result=await send({type:'save'});if(!result.ok)throw Error(result.error);status.textContent='Offline snapshot saved '+new Date(result.saved).toLocaleString()+'. Re-save after updates.';}catch(e){status.textContent='Offline save failed: '+e.message;}finally{btn.disabled=false;}};}catch(e){status.textContent='Offline saving unavailable: '+e.message;btn.disabled=true;}}
