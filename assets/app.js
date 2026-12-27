'use strict';
const C=FPXCore,I=FPXImport,$=id=>document.getElementById(id),uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2),clone=x=>JSON.parse(JSON.stringify(x)),palette=['#38ad86','#c4a6ff','#659df0','#e8b45e','#ef766f','#7dded1','#cc8be0','#a7ba6a'];
const make=(name,i)=>({...C.preset(name),id:uid(),selected:i!==3,color:palette[i]});
const presetNames=['FPViz legacy','Double + OLS','Double + IRLS','Direct IRLS'];
let workflows=presetNames.map(make),active=workflows[1].id,records=[],results=[],runWorkflows=[],runRecords=[],worker=null,busy=false,dirty=false;
try{const data=JSON.parse(localStorage.getItem('fpx-workflows-v1')||'null');if(data?.workflows?.length){data.workflows.forEach(C.validateWorkflow);workflows=data.workflows;active=workflows.some(w=>w.id===data.active)?data.active:workflows[0].id;}}catch{}
const wf=()=>workflows.find(w=>w.id===active),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),fmt=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'—',duration=s=>s>=3600?Math.floor(s/3600)+':'+String(Math.floor(s%3600/60)).padStart(2,'0')+':'+String(Math.floor(s%60)).padStart(2,'0'):Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
function status(s,type='',detail=s){const el=$('status');el.className='status '+type;el.textContent=s;el.title=detail;el.setAttribute('aria-label',detail);el.dataset.state=type;}
function changed(){dirty=true;try{localStorage.setItem('fpx-workflows-v1',JSON.stringify({workflows,active}));}catch{}validate();queueComparison();}
const stepNames={bleach:'Bleaching',filter:'Filter',regress:'Regression',dff:'ΔF/F',z:'Z-score'};
function structuralEdit(steps){const error=C.orderError(steps);if(error){$('workflow-validation').textContent=error;return false;}wf().steps=steps;renderWorkflows();changed();return true;}
function toggleCandidate(i){return wf().steps.map((s,j)=>j===i?{...s,enabled:!s.enabled}:s);}
function removalCandidate(i){return wf().steps.filter((_,j)=>i!==j);}
const stageNames=['Raw channels','Reference correction','Output'];
function addAt(type,at){if(at<0)return;const next=wf().steps.slice();next.splice(at,0,C.step(type));structuralEdit(next);}
function stageAdd(group,gi){
 const choices=C.phaseTypes[group.phase].map(type=>[type,C.stageInsertion(wf().steps,group,type)]).filter(([,at])=>at>=0);
 const title='Add step in '+stageNames[group.phase];
 if(choices.length<=1)return '<button class="stage-add" data-group="'+gi+'" data-add="'+(choices[0]?.[0]||'')+'" aria-label="'+(choices.length?'Add '+stepNames[choices[0][0]]+' in '+stageNames[group.phase]:title)+'" title="'+(choices.length?'Add '+stepNames[choices[0][0]]:'No additional valid steps')+'" '+(choices.length?'':'disabled')+'>+</button>';
 return '<select class="stage-add" data-group="'+gi+'" aria-label="'+title+'" title="'+title+'"><option value="">+</option>'+choices.map(([type])=>'<option value="'+type+'">'+stepNames[type]+'</option>').join('')+'</select>';
}
function gapNames(steps,main){
 const counts={};const labels=main.map(i=>{const t=steps[i].type,n=(counts[t]||0)+1;counts[t]=n;return stepNames[t]+(main.filter(j=>steps[j].type===t).length>1?' '+n:'');});
 return ['Raw input',...labels.map(x=>'After '+x)];
}
function filterPlacement(i){
 const steps=wf().steps,remaining=steps.filter((_,j)=>j!==i),{main,slots}=C.workflowLayout(remaining),names=gapNames(remaining,main);
 const allowed=C.allowedPositions(steps,i);
 const choices=[];
 slots.forEach((filters,gap)=>{
  const end=C.filterGapInsertion(remaining,gap);
  for(let at=end-filters.length;at<=end;at++)if(allowed.includes(at)&&at!==i){
   const label=names[gap]+(filters.length?' · '+(at===end?'last':'before filter '+(at-end+filters.length+1)):'');
   choices.push('<option value="'+at+'">'+esc(label)+'</option>');
  }
 });
 return '<select class="filter-position" aria-label="Filter execution position" title="Move this filter to a different point in the workflow" '+(choices.length?'':'disabled')+'><option value="">Move…</option>'+choices.join('')+'</select>';
}
function tileHTML(s,i){
 return '<div class="step step-'+s.type+' '+(!s.enabled?'disabled':'')+'" data-i="'+i+'"><div class="step-title">'+(s.type==='filter'?'':'<span class="handle" role="button" title="Drag to reorder">⠿</span>')+'<strong>'+stepNames[s.type]+'</strong>'+(s.type==='filter'?filterPlacement(i):'')+'<div class="step-actions"><button data-toggle title="'+(s.enabled?'Disable':'Enable')+'" aria-label="'+(s.enabled?'Disable':'Enable')+' step">'+(s.enabled?'✓':'○')+'</button><button data-remove title="Remove step" aria-label="Remove step">×</button></div></div>'+controls(s)+'</div>';
}
function groupIndices(tile){return Array.from(tile.parentElement.querySelectorAll(':scope > .step')).map(n=>+n.dataset.i);}
function setStepControls(tile,i){
 const handle=tile.querySelector('.handle');
 if(handle){
  const ids=groupIndices(tile),from=ids.indexOf(i),allowed=C.groupPositions(wf().steps,ids,from),movable=allowed.some(j=>j!==from);
  tile.classList.toggle('locked',!movable);
  handle.title=movable?'Drag or use ← / → within this sandbox':'Fixed within this sandbox';
  handle.tabIndex=movable?0:-1;handle.setAttribute('aria-disabled',String(!movable));
  handle.setAttribute('aria-label',stepNames[wf().steps[i].type]+(movable?': reorder with left or right arrow keys':': fixed position'));
  handle.onkeydown=e=>{if(!movable||!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();const target=e.key==='ArrowLeft'?allowed.filter(j=>j<from).at(-1):allowed.find(j=>j>from);if(target!==undefined&&structuralEdit(C.reorderedGroup(wf().steps,ids,from,target)))$('steps').querySelector('.step[data-i="'+ids[target]+'"] .handle')?.focus();};
 }
 const toggle=tile.querySelector('[data-toggle]'),remove=tile.querySelector('[data-remove]');
 const toggleError=C.orderError(toggleCandidate(i)),removeError=C.orderError(removalCandidate(i));
 toggle.disabled=!!toggleError;remove.disabled=!!removeError;
 if(toggleError)toggle.title=toggleError;if(removeError)remove.title=removeError;
}
const select=(key,val,options,label)=>'<label>'+label+'<select data-param="'+key+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'" '+(String(v)===String(val)?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
const num=(key,val,label,min,max,step)=>'<label>'+label+'<input data-param="'+key+'" type="number" value="'+esc(val)+'" min="'+min+'" max="'+max+'" step="'+step+'"></label>';
function controls(s){const p={...C.defaults[s.type],...s.params};switch(s.type){
 case 'bleach':return '<div class="fields two">'+select('model',p.model,[['single','Single'],['double','Double']],'Fit')+select('mode',p.mode,[['divide','Divide'],['subtract','Subtract']],'Correction')+'</div><div class="fields two">'+num('start',p.start,'Start (s)',0,1e7,1)+num('end',p.end,'End (0=all)',0,1e7,1)+'</div>';
 case 'filter':return select('mode',p.mode,[['low','Low-pass'],['high','High-pass'],['band','Band-pass']],'Type')+'<div class="fields two">'+num('cutoff',p.cutoff,p.mode==='band'?'Low (Hz)':'Cutoff (Hz)',.001,10000,.1)+num('order',p.order,'Order',1,4,1)+'</div>'+(p.mode==='band'?num('high',p.high,'High (Hz)',.001,10000,.1):'');
 case 'regress':return select('method',p.method,[['ols','OLS'],['irls','IRLS · Tukey'],['lowess','LOWESS']],'Method')+(p.method==='irls'?'<div class="fields two">'+num('tuning',p.tuning,'Tuning c',.5,10,.1)+num('iterations',p.iterations,'Iterations',1,500,1)+'</div>':'');
 case 'dff':return select('mode',p.mode,[['prediction','Predicted F₀ (t)'],['median','Median F₀']],'Denominator');
 case 'z':return num('percentile',p.percentile,'Bottom percentile (%)',.1,100,1)+'<div class="fields two">'+num('start',p.start,'Start (s)',0,1e7,1)+num('end',p.end,'End (0=all)',0,1e7,1)+'</div>';
 }}
function renderWorkflows(){
 $('workflow-list').innerHTML=workflows.map(w=>'<div class="workflow-chip '+(w.id===active?'active':'')+'"><input type="checkbox" data-select="'+esc(w.id)+'" aria-label="Compare '+esc(w.name)+'" '+(w.selected?'checked':'')+'><span class="dot" style="background:'+esc(w.color)+'"></span><button data-edit="'+esc(w.id)+'">'+esc(w.name)+'</button></div>').join('');
 $('workflow-list').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{active=b.dataset.edit;renderWorkflows();changed()});
 $('workflow-list').querySelectorAll('[data-select]').forEach(b=>b.onchange=()=>{workflows.find(w=>w.id===b.dataset.select).selected=b.checked;changed()});
 $('workflow-name').value=wf().name;
 const steps=wf().steps,{main,slots,groups}=C.workflowLayout(steps),names=gapNames(steps,main);
 const mainScroll=$('steps').scrollLeft,filterScroll=$('filter-rail').scrollLeft;
 $('steps').innerHTML=groups.map((g,gi)=>'<section class="stage-shade" data-stage="'+stageNames[g.phase]+'"><div class="stage-header"><span>'+stageNames[g.phase]+'</span>'+stageAdd(g,gi)+'</div><div class="stage-tiles">'+g.indices.map(i=>tileHTML(steps[i],i)).join('')+'</div></section>').join('');
 $('filter-rail').innerHTML=slots.map((ids,gap)=>'<section class="filter-slot '+(ids.length?'has-filter':'')+'" data-gap="'+gap+'"><div class="filter-slot-heading"><span>'+esc(names[gap])+'</span><button class="stage-add filter-add" data-gap-add="'+gap+'" aria-label="Add filter '+esc(names[gap])+'" title="Add filter '+esc(names[gap])+'" '+(steps.length>=25?'disabled':'')+'>+</button></div><div class="filter-tiles">'+ids.map(i=>tileHTML(steps[i],i)).join('')+'</div></section>').join('');
 $('steps').querySelectorAll('[data-group]').forEach(el=>{const add=type=>{if(type)addAt(type,C.stageInsertion(wf().steps,groups[+el.dataset.group],type));};if(el.tagName==='SELECT')el.onchange=()=>add(el.value);else el.onclick=()=>add(el.dataset.add);});
 $('filter-rail').querySelectorAll('[data-gap-add]').forEach(el=>el.onclick=()=>addAt('filter',C.filterGapInsertion(wf().steps,+el.dataset.gapAdd)));
 $('workflow-editor').querySelectorAll('.step').forEach(tile=>{
  const i=+tile.dataset.i;
  tile.querySelectorAll('[data-param]').forEach(el=>{const update=()=>{if(el.type==='number'&&!validNumber(el)){queueComparison();return;}wf().steps[i].params[el.dataset.param]=el.type==='number'?Number(el.value):el.value;if(['method','mode'].includes(el.dataset.param))renderWorkflows();changed()};if(el.type==='number')el.oninput=update;else el.onchange=update;});
  tile.querySelector('[data-toggle]').onclick=()=>structuralEdit(toggleCandidate(i));tile.querySelector('[data-remove]').onclick=()=>structuralEdit(removalCandidate(i));
  const placement=tile.querySelector('.filter-position');
  if(placement)placement.onchange=()=>{if(placement.value==='')return;const pos=+placement.value;if(C.allowedPositions(wf().steps,i).includes(pos))structuralEdit(C.movedSteps(wf().steps,i,pos));};
  else tile.querySelector('.step-title').onpointerdown=e=>beginStepDrag(e,tile);
  setStepControls(tile,i);
 });
 $('steps').scrollLeft=mainScroll;$('filter-rail').scrollLeft=filterScroll;
 $('delete-workflow').disabled=workflows.length<2;validate();
}
// Pointer-based sortable strip: a floating copy follows the pointer while siblings
// move into their new positions. Commit the model only when the gesture ends.
function beginStepDrag(e,tile){
 if(e.button!==0||!e.isPrimary||e.target.closest('button'))return;
 const scroller=$('steps'),strip=tile.parentElement,original=Array.from(strip.querySelectorAll(':scope > .step')),indices=original.map(n=>+n.dataset.i),initial=tile.getBoundingClientRect(),pointer=e.pointerId,from=original.indexOf(tile),allowed=C.groupPositions(wf().steps,indices,from);
 if(!allowed.some(i=>i!==from))return;
 const baseOffsets=original.map(n=>n.offsetLeft),minIndex=Math.min(...allowed),maxIndex=Math.max(...allowed),minLeft=baseOffsets[minIndex],maxLeft=baseOffsets[maxIndex];
 const startX=e.clientX,startY=e.clientY,offsetX=startX-initial.left,offsetY=startY-initial.top;
 let ghost=null,lastX=startX,lastY=startY,frame=0;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 e.preventDefault();
 function place(){
  if(!ghost)return;
  const viewport=scroller.getBoundingClientRect();
  const edge=35;
  if(lastX>viewport.right-edge&&lastX<viewport.right+edge)scroller.scrollLeft+=12;
  else if(lastX<viewport.left+edge&&lastX>viewport.left-edge)scroller.scrollLeft-=12;
  const bounds=strip.getBoundingClientRect();
  const list=Array.from(strip.querySelectorAll(":scope > .step")).filter(n=>n!==tile);
  // offsetLeft gives the actual layout position rather than an animated visual position.
  const x=lastX-bounds.left;
  const left=Math.min(maxLeft,Math.max(minLeft,x-offsetX)),screenLeft=bounds.left+left;
  ghost.style.transform='translate3d('+screenLeft+'px,'+initial.top+'px,0)'+(reduced?'':' rotate(1deg)');
  strip.style.setProperty('--sandbox-left',minLeft+'px');strip.style.setProperty('--sandbox-width',(maxLeft-minLeft+initial.width)+'px');
  const proposed=list.findIndex(n=>x<n.offsetLeft+n.offsetWidth/2),desired=proposed<0?list.length:proposed;
  const nearest=allowed.reduce((best,j)=>Math.abs(j-desired)<Math.abs(best-desired)?j:best,from);
  const target=list[nearest]||null;
  if((target&&tile.nextElementSibling!==target)||(!target&&strip.lastElementChild!==tile)){
   const before=new Map(list.map(n=>[n,n.getBoundingClientRect()]));
   strip.insertBefore(tile,target||null);
   if(!reduced)for(const n of list){n.getAnimations().forEach(a=>a.cancel());const dx=before.get(n).left-n.getBoundingClientRect().left;if(Math.abs(dx)>1)n.animate([{transform:'translateX('+dx+'px)'},{transform:'translateX(0)'}],{duration:160,easing:'cubic-bezier(.2,.8,.2,1)'});}
  }
  frame=requestAnimationFrame(place);
 }
 function update(ev){
  if(ev.pointerId!==pointer)return;
  lastX=ev.clientX;lastY=ev.clientY;
  if(!ghost&&Math.hypot(lastX-startX,lastY-startY)>5){
   ghost=tile.cloneNode(true);ghost.classList.add('step-ghost');ghost.setAttribute('aria-hidden','true');ghost.inert=true;
   ghost.style.width=initial.width+'px';ghost.style.height=initial.height+'px';
   document.body.append(ghost);tile.classList.add('step-placeholder');strip.classList.add('sandbox-active');document.body.classList.add('sorting');place();
  }
  if(ghost)ev.preventDefault();
 }
 function finish(ev,cancelled=false){
  if(ev&&ev.pointerId!==undefined&&ev.pointerId!==pointer)return;
  document.removeEventListener('pointermove',update);document.removeEventListener('pointerup',up);document.removeEventListener('pointercancel',abort);document.removeEventListener('keydown',key);window.removeEventListener('blur',abort);
  cancelAnimationFrame(frame);
  if(!ghost)return;
  ghost.remove();document.body.classList.remove('sorting');strip.classList.remove('sandbox-active');tile.classList.remove('step-placeholder');
  if(cancelled)original.forEach(n=>strip.append(n));
  else{const to=Array.from(strip.querySelectorAll(':scope > .step')).indexOf(tile),candidate=C.reorderedGroup(wf().steps,indices,from,to);if(allowed.includes(to)&&!C.orderError(candidate))wf().steps=candidate;else cancelled=true;}
  renderWorkflows();if(!cancelled)changed();
 }
 const up=ev=>finish(ev),abort=ev=>finish(ev,true),key=ev=>{if(ev.key==='Escape')finish(null,true)};
 document.addEventListener('pointermove',update,{passive:false});document.addEventListener('pointerup',up);document.addEventListener('pointercancel',abort);document.addEventListener('keydown',key);window.addEventListener('blur',abort);
}
function validate(){let errs=[];for(const w of workflows.filter(w=>w.selected||w.id===active))try{C.validateWorkflow(w)}catch(e){errs.push(w.name+': '+e.message);}const el=$('workflow-validation');el.textContent=errs.length?errs.join(' · '):'Drag within sandboxes · choose a filter position below · saved locally.';el.style.color=errs.length?'var(--danger)':'';}
$('workflow-name').onchange=()=>{wf().name=$('workflow-name').value.trim()||'Untitled';renderWorkflows();changed()};
$('new-workflow').onclick=()=>{const w={...C.preset('Double + OLS'),name:'Workflow '+(workflows.length+1),id:uid(),selected:true,color:palette[workflows.length%palette.length]};workflows.push(w);active=w.id;renderWorkflows();changed()};
$('duplicate-workflow').onclick=()=>{const w={...clone(wf()),id:uid(),name:wf().name+' copy',color:palette[workflows.length%palette.length],selected:true};workflows.push(w);active=w.id;renderWorkflows();changed()};
$('delete-workflow').onclick=()=>{if(workflows.length>1){workflows=workflows.filter(w=>w.id!==active);active=workflows[0].id;renderWorkflows();changed()}};
$('restore-defaults').onclick=()=>{
 const previous=workflows.slice(),used=new Set();
 workflows=presetNames.map((name,i)=>{const existing=previous.find(w=>w.name===name&&!used.has(w.id));if(existing)used.add(existing.id);const preset=make(name,i);if(existing)preset.id=existing.id;return preset;});
 workflows.push(...previous.filter(w=>!used.has(w.id)).map(w=>({...w,selected:false})));
 active=workflows[1].id;
 for(const [id,val] of Object.entries({pre:3,post:5,prominence:1.5,exclude:5,window:'60','play-speed':'20','time-slider':0}))$(id).value=val;
 pausePlayback();renderWorkflows();renderPlots();changed();
};
function download(name,data,type='text/plain'){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export-workflow').onclick=()=>download('FPX-workflows.json',JSON.stringify({format:'FPX',version:C.VERSION,workflows},null,2),'application/json');
$('import-workflow').onclick=()=>$('workflow-file').click();$('workflow-file').onchange=async()=>{try{const x=JSON.parse(await $('workflow-file').files[0].text()),arr=Array.isArray(x)?x:x.workflows||[x];if(!arr.length||arr.length>32)throw Error('Import 1–32 workflows');arr.forEach(C.validateWorkflow);const imported=arr.map((w,i)=>({name:w.name.slice(0,60),steps:clone(w.steps),id:uid(),selected:true,color:palette[(workflows.length+i)%palette.length]}));workflows.push(...imported);active=imported[0].id;renderWorkflows();changed();status('Imported '+imported.length+' workflows.','ok');}catch(e){status('Workflow import: '+e.message,'error')}finally{$('workflow-file').value='';}};
function addRecords(arr){for(const r of arr){r.id=uid();r.selected=true;records.push(r)}renderRecords();renderPlots();validate();queueComparison();}
function renderRecords(){
 $('recording-count').textContent=records.filter(r=>r.selected).length+'/'+records.length+' selected';$('recordings').innerHTML=records.map(r=>'<div class="recording"><input data-rec="'+r.id+'" type="checkbox" aria-label="Select '+esc(r.name)+'" '+(r.selected?'checked':'')+'><button type="button" class="record-name" data-view="'+r.id+'" title="View this recording · '+esc(r.source||'')+(r.note?' · '+esc(r.note):'')+'"><strong>'+esc(r.name)+'</strong><span>'+duration(r.t.at(-1))+' · '+fmt(r.rate,1)+' Hz · '+Object.values(r.events).flat().length+' events</span></button><button data-remove-record="'+r.id+'" aria-label="Remove '+esc(r.name)+'">×</button></div>').join('');
 $('recordings').querySelectorAll('[data-rec]').forEach(b=>b.onchange=()=>{records.find(r=>r.id===b.dataset.rec).selected=b.checked;renderRecords();validate();renderPlots();queueComparison()});
 $('recordings').querySelectorAll('[data-remove-record]').forEach(b=>b.onclick=()=>{records=records.filter(r=>r.id!==b.dataset.removeRecord);renderRecords();renderPlots();validate();queueComparison()});
 $('recordings').querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{$('view-recording').value=b.dataset.view;changeRecording()});
 const old=$('view-recording').value;$('view-recording').innerHTML=records.map(r=>'<option value="'+r.id+'">'+esc(r.name)+'</option>').join('');if(records.some(r=>r.id===old))$('view-recording').value=old;else{pausePlayback();$('time-slider').value=0;}highlightRecording();updateEventTypes();
}
$('clear-recordings').onclick=()=>{records=[];renderRecords();queueComparison();status('Recordings cleared.');};
$('toggle-recordings').onclick=()=>{const on=records.some(r=>!r.selected);records.forEach(r=>r.selected=on);renderRecords();validate();renderPlots();queueComparison()};
$('drop').onclick=()=>$('files').click();$('drop').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('files').click()}};$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('drag')};$('drop').ondragleave=()=>$('drop').classList.remove('drag');$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');load([...e.dataTransfer.files])};$('files').onchange=()=>{load([...$('files').files]);$('files').value=''};
async function load(files){if(!files.length)return;status('Reading '+files.length+' file(s)…');try{const a=await I.importFiles(files,$('unit').value);addRecords(a.records);status('Loaded '+a.records.length+' recordings.'+(a.errors.length?'\nSkipped: '+a.errors.slice(0,8).join('\n'):''),a.errors.length?'warn':'ok');}catch(e){status('Import failed: '+e.message,'error')}}
$('sample').onclick=async()=>{$('sample').disabled=true;status('Loading anonymized KravitzLab examples…');try{const arr=await Promise.all([1,2,3].map(async n=>{const response=await fetch('samples/mason-'+n+'.gz.b64');if(!response.ok)throw Error('Sample download failed');const s=await response.text(),b=Uint8Array.from(atob(s.trim()),x=>x.charCodeAt(0)),text=await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),r=I.parseCSV(text,'KravitzLab example '+n,'s');r.source='KravitzLab example';return r;}));addRecords(arr);status('Loaded 3 anonymized KravitzLab examples (pellet/tone identities not inferred; source pulse labels retained).','ok');}catch(e){status(e.message,'error')}finally{$('sample').disabled=false}};
const synFields=[['count','Recordings',3,1,12,1],['duration','Duration (s)',540,60,3600,10],['rate','Sampling (Hz)',20,5,130,1],['seed','Seed',42,1,1000000,1],['bleach','Bleaching amplitude',.65,0,2,.05],['mismatch','Bleaching mismatch',.3,0,1,.05],['motion','Motion amplitude',.035,0,.2,.005],['noise','Detector noise',.003,0,.1,.001],['degrade','Progressive degradation',.3,0,.8,.05],['coupling','Cue-motion coupling',.5,0,2,.1],['biologicalDecline','True biological decline',0,0,.9,.05]];
$('synthetic-fields').innerHTML=synFields.map(([k,l,v,min,max,step])=>'<label>'+l+'<input id="syn-'+k+'" type="number" value="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'"></label>').join('');
$('synthetic').onclick=()=>$('synthetic-dialog').showModal();$('generate').onclick=()=>{const p={};for(const [k,l,v,min,max] of synFields){const val=+$('syn-'+k).value;if(!Number.isFinite(val)||val<min||val>max){status('Invalid synthetic setting: '+l,'error');return;}p[k]=val;}if(![p.count,p.rate,p.seed].every(Number.isInteger)){status('Count, rate and seed must be integers','error');return;}try{const arr=Array.from({length:p.count},(_,i)=>C.synthetic(p,p.seed+i));addRecords(arr);$('synthetic-dialog').close();status('Generated '+arr.length+' synthetic recordings with ground truth.','ok');}catch(e){status(e.message,'error')}};
function validNumber(el){const n=el.valueAsNumber;return Number.isFinite(n)&&(!el.min||n>=Number(el.min))&&(!el.max||n<=Number(el.max));}
function getCfg(){const ids=['pre','post','prominence','exclude'];if(ids.some(id=>!validNumber($(id))))throw Error('Enter valid analysis settings');return Object.fromEntries(ids.map(id=>[id,Number($(id).value)]));}
let runCfg=null,refreshTimer=null,activePlan=null,committedKey=null,stale=false;
let cache=new Map();
const pairKey=(r,w,cfg)=>JSON.stringify([r.id,w.id,w.steps,cfg]);
function getPlan(){
 const selectedRecords=records.filter(r=>r.selected),selectedWorkflows=clone(workflows.filter(w=>w.selected));
 if(!selectedRecords.length||!selectedWorkflows.length)return null;
 if(wf().selected&&Array.from($('workflow-editor').querySelectorAll('input[type=number]')).some(el=>!validNumber(el)))throw Error('Enter a valid processing parameter');
 selectedWorkflows.forEach(C.validateWorkflow);
 const cfg=getCfg(),key=JSON.stringify([selectedRecords.map(r=>r.id),selectedWorkflows,cfg]);
 return {records:selectedRecords,workflows:selectedWorkflows,cfg,key};
}
function stopPending(){clearTimeout(refreshTimer);refreshTimer=null;worker?.terminate();worker=null;activePlan=null;busy=false;}
function markStale(on){stale=on;for(const id of ['export-trace','chart-png','export-metrics','export-session'])if(on)$(id).disabled=true;}
function queueComparison(force=false){
 let plan;
 try{plan=getPlan();}catch(e){stopPending();markStale(true);status(e.message+' · previous results shown if available.','warn');validate();return;}
 if(!plan){stopPending();committedKey=null;results=[];runRecords=[];runWorkflows=[];runCfg=null;cache.clear();markStale(false);renderPlots();renderTables();validate();status(records.length?'Select recordings and workflows to compare.':'Choose a sample or drop your own recordings to get started.');return;}
 if(!force&&(plan.key===activePlan?.key||(plan.key===committedKey&&!activePlan&&!refreshTimer&&!stale)))return;
 stopPending();markStale(true);
 if(plan.key===committedKey&&!force){markStale(false);renderPlots();renderTables();reportComplete(0,0);return;}
 status('Updating…','updating',results.length?'Updating comparison; previous results shown.':'Calculating comparison.');
 refreshTimer=setTimeout(()=>startComparison(plan,force),force?0:350);
}
function reportComplete(reused,elapsed){
 const failed=results.filter(r=>r.error).length,warnings=results.filter(r=>r.metrics?.warning.length).length,ms=Math.max(0,Math.round(elapsed)),time=ms<1000?ms+' ms':(ms/1000).toFixed(2)+' s';
 const detail='Completed '+(results.length-failed)+' successful runs · '+failed+' failed · '+warnings+' with warnings'+(reused?' · '+reused+' reused':'')+' · '+time;
 status('Updated · '+time+(failed?' · '+failed+' failed':'')+(warnings?' · '+warnings+' warnings':''),failed||warnings?'warn':'ok',detail);
 Object.assign($('status').dataset,{runs:String(results.length-failed),failed:String(failed),reused:String(reused),elapsedMs:String(ms)});
}
function startComparison(plan,force=false){
 const started=performance.now();refreshTimer=null;activePlan=plan;busy=true;
 const next=new Map(),jobs=[];
 for(const r of plan.records)for(const w of plan.workflows){const key=pairKey(r,w,plan.cfg),value=force?null:cache.get(key);if(value&&!value.error)next.set(key,value);else jobs.push({recordId:r.id,workflowId:w.id,key});}
 const reused=next.size;
 function complete(){
  if(activePlan!==plan)return;
  stopPending();cache=next;runCfg=plan.cfg;runRecords=plan.records;runWorkflows=plan.workflows;
  results=plan.records.flatMap(r=>plan.workflows.map(w=>next.get(pairKey(r,w,plan.cfg))).filter(Boolean));committedKey=plan.key;markStale(false);validate();renderPlots();renderTables();reportComplete(reused,performance.now()-started);
 }
 function fail(message){if(activePlan!==plan)return;stopPending();markStale(true);validate();status(message+' · previous results retained.','error');}
 if(!jobs.length){complete();return;}
 try{
  const byPair=new Map(jobs.map(j=>[j.recordId+'|'+j.workflowId,j.key]));
  const current=new Worker('assets/worker.js?v='+C.VERSION);worker=current;
  status('Updating…','updating','Updating '+jobs.length+' runs · '+reused+' unchanged.');
  current.onmessage=({data})=>{if(worker!==current||activePlan!==plan)return;if(data.type==='result'){const key=byPair.get(data.recordId+'|'+data.workflowId);if(key)next.set(key,data);status('Updating…','updating','Updating '+data.done+' / '+data.total+' · '+reused+' unchanged.');}else if(data.type==='complete')complete();};
  current.onerror=e=>fail('Worker failed: '+e.message);
  const recIds=new Set(jobs.map(j=>j.recordId)),wfIds=new Set(jobs.map(j=>j.workflowId));
  current.postMessage({records:plan.records.filter(r=>recIds.has(r.id)),workflows:plan.workflows.filter(w=>wfIds.has(w.id)),cfg:plan.cfg,jobs:jobs.map(({recordId,workflowId})=>({recordId,workflowId}))});
 }catch(e){fail(e.message);}
}
for(const id of ['pre','post','prominence','exclude'])$(id).oninput=()=>queueComparison();
const currentRec=()=>records.find(r=>r.id===$('view-recording').value),ok=()=>results.filter(r=>!r.error),workflowBy=id=>runWorkflows.find(w=>w.id===id),recordBy=id=>runRecords.find(r=>r.id===id),enabledRecIds=()=>new Set(records.filter(r=>r.selected).map(r=>r.id));
function updateEventTypes(){const old=$('event-type').value,keys=[...new Set(($('aggregate').checked?records.filter(r=>r.selected):[currentRec()].filter(Boolean)).flatMap(r=>Object.keys(r.events)))];$('event-type').innerHTML=keys.map(k=>'<option>'+esc(k)+'</option>').join('');if(keys.includes(old))$('event-type').value=old;}
let playbackFrame=0,playing=false,playClock=0,lastDraw=0,playPosition=0;
function highlightRecording(){for(const b of $('recordings').querySelectorAll('[data-view]'))b.classList.toggle('viewing',b.dataset.view===$('view-recording').value);}
function changeRecording(){pausePlayback();$('time-slider').value=0;highlightRecording();updateEventTypes();renderPlots();}
function pausePlayback(){playing=false;cancelAnimationFrame(playbackFrame);playbackFrame=0;$('play').textContent='▶';$('play').setAttribute('aria-label','Play timeline');$('play').title='Play timeline';}
function playbackTick(now){
 if(!playing)return;
 const slider=$('time-slider'),max=Number(slider.max);
 playPosition=Math.min(max,playPosition+(now-playClock)/1000*Number($('play-speed').value));playClock=now;
 if(now-lastDraw>=65||playPosition>=max){slider.value=playPosition;renderTraces();lastDraw=now;}
 if(playPosition>=max){pausePlayback();return;}playbackFrame=requestAnimationFrame(playbackTick);
}
$('play').onclick=()=>{
 if(playing){pausePlayback();return;}
 const slider=$('time-slider');if(slider.disabled)return;
 if(Number(slider.value)>=Number(slider.max))slider.value=0;
 playing=true;playPosition=Number(slider.value);playClock=performance.now();lastDraw=0;$('play').textContent='❚❚';$('play').setAttribute('aria-label','Pause timeline');$('play').title='Pause timeline';playbackFrame=requestAnimationFrame(playbackTick);
};
$('view-recording').onchange=changeRecording;$('event-type').onchange=renderPlots;$('aggregate').onchange=()=>{updateEventTypes();renderPlots()};$('window').onchange=()=>{pausePlayback();$('time-slider').value=0;renderTraces();};$('time-slider').oninput=()=>{if(playing){playPosition=Number($('time-slider').value);playClock=performance.now();}renderTraces();};
function bound(x,v,upper=false){let a=0,b=x.length;while(a<b){const m=(a+b)>>1;if(x[m]<v||(upper&&x[m]===v))a=m+1;else b=m;}return a;}
function chart(id,series,opt={}){
 const c=$(id),rect=c.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2),w=Math.max(180,rect.width),h=Math.max(100,rect.height);
 c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);const ctx=c.getContext('2d');ctx.scale(dpr,dpr);
 const css=getComputedStyle(document.documentElement),color=k=>css.getPropertyValue(k).trim();
 ctx.fillStyle=color('--bg');ctx.fillRect(0,0,w,h);ctx.font='10px system-ui';ctx.fillStyle=color('--muted');if(opt.title)ctx.fillText(opt.title,9,11);
 const s=series.filter(a=>a.x?.length&&a.y?.length);
 if(!s.length){ctx.textAlign='center';ctx.fillText(opt.empty||'Results update automatically',w/2,h/2);return;}
 const lo=opt.lo??Math.min(...s.map(a=>a.x[0])),hi=opt.hi??Math.max(...s.map(a=>a.x.at(-1)));
 const primary=s.filter(a=>!a.aux),aux=s.filter(a=>a.aux),dual=primary.length>0&&aux.length>0;
 const left=43,right=w-(dual?43:7),top=opt.title?19:8,bottom=h-20;
 function limits(arr){let min=Infinity,max=-Infinity;for(const a of arr)for(let i=bound(a.x,lo),end=bound(a.x,hi,true);i<end;i++)if(Number.isFinite(a.y[i])){min=Math.min(min,a.y[i]);max=Math.max(max,a.y[i]);}
  if(!Number.isFinite(min))return null;const pad=(max-min||Math.max(Math.abs(max)*.01,1e-9))*.08;return [min-pad,max+pad];}
 const lim=limits(primary.length?primary:aux),rawLim=dual?limits(aux):lim;if(!lim||!rawLim||right<=left)return;
 const X=x=>left+(x-lo)/Math.max(hi-lo,1e-9)*(right-left),Y=(y,l=lim)=>bottom-(y-l[0])/Math.max(l[1]-l[0],1e-15)*(bottom-top);
 const numLabel=a=>Math.abs(a)>=10000?a.toExponential(1):fmt(a,Math.abs(a)<1?2:1);
 ctx.strokeStyle=color('--grid');ctx.lineWidth=.6;ctx.textAlign='right';ctx.textBaseline='middle';for(let i=0;i<=3;i++){const a=lim[0]+(lim[1]-lim[0])*i/3,b=Y(a);ctx.beginPath();ctx.moveTo(left,b);ctx.lineTo(right,b);ctx.stroke();ctx.fillStyle=color('--muted');ctx.fillText(numLabel(a),left-4,b);}
 if(dual){ctx.textAlign='left';ctx.globalAlpha=.72;for(let i=0;i<=2;i++){const a=rawLim[0]+(rawLim[1]-rawLim[0])*i/2;ctx.fillText(numLabel(a),right+4,Y(a,rawLim));}ctx.globalAlpha=1;}
 ctx.textAlign='center';ctx.textBaseline='top';for(let i=0;i<=4;i++){const a=lo+(hi-lo)*i/4,b=X(a);ctx.beginPath();ctx.moveTo(b,top);ctx.lineTo(b,bottom);ctx.stroke();ctx.fillText(fmt(a,hi-lo<20?1:0),b,bottom+4);}
 if(opt.event&&lo<=0&&hi>=0){ctx.strokeStyle=color('--muted');ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(X(0),top);ctx.lineTo(X(0),bottom);ctx.stroke();ctx.setLineDash([]);}
 ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
 // Draw events behind traces; nearby events collapse to a single pixel to avoid overdraw.
 for(const active of [false,true]){const seen=new Set();ctx.strokeStyle=active?color('--warn'):color('--muted');ctx.fillStyle=ctx.strokeStyle;ctx.globalAlpha=active?.65:.25;ctx.lineWidth=.8;
  for(const marker of opt.markers||[]){if(marker.active!==active||marker.t<lo||marker.t>hi)continue;const x=X(marker.t),pixel=Math.round(x);if(seen.has(pixel))continue;seen.add(pixel);ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();ctx.beginPath();ctx.moveTo(x-3,top);ctx.lineTo(x+3,top);ctx.lineTo(x,top+5);ctx.fill();}
 }
 // Raw channels are faint and use their own AU axis; they never determine the processed scale.
 for(const a of [...aux,...primary]){ctx.globalAlpha=a.alpha??1;ctx.strokeStyle=a.color;ctx.lineWidth=a.width||1.25;ctx.beginPath();let started=false;const first=bound(a.x,lo),count=bound(a.x,hi,true),step=Math.max(1,Math.floor((count-first)/Math.max(1,(right-left)*2)));for(let i=first;i<count;i+=step){if(a.x[i]<lo||a.x[i]>hi||!Number.isFinite(a.y[i]))continue;let minv=a.y[i],maxv=a.y[i],mi=i,ma=i;for(let j=i+1;j<Math.min(count,i+step)&&a.x[j]<=hi;j++){if(a.y[j]<minv){minv=a.y[j];mi=j}if(a.y[j]>maxv){maxv=a.y[j];ma=j}}for(const j of mi===ma?[mi]:[mi,ma].sort((a,b)=>a-b)){const xx=X(a.x[j]),yy=Y(a.y[j],a.aux?rawLim:lim);if(started)ctx.lineTo(xx,yy);else{ctx.moveTo(xx,yy);started=true;}}}ctx.stroke();}
 ctx.restore();
}
function curves(list,field,kind){const rr=[];for(const w of runWorkflows){const q=list.filter(a=>a.workflowId===w.id).map(a=>field==='event'?a.metrics.event[kind]:a.metrics.peaks).filter(a=>a&&(field==='event'?a.curve:a.shape));if(!q.length)continue;const units=new Set(list.filter(a=>a.workflowId===w.id).map(a=>a.metrics.units));const arr=q[0].rel.map((_,i)=>q.reduce((s,a)=>s+(field==='event'?a.curve[i]:a.shape[i]),0)/q.length);rr.push({x:q[0].rel,y:arr,color:w.color,name:w.name,units:[...units].join('/')});}return rr;}
const normalizedCache=new WeakMap();
function renderTraces(){
 const r=currentRec(),valid=ok().filter(a=>a.recordId===r?.id),maxT=r?.t.at(-1)||0,win=$('window').value==='all'?maxT:Math.min(maxT,+$('window').value);$('time-slider').max=Math.max(0,maxT-win);const lo=Math.min(+$('time-slider').value,Math.max(0,maxT-win)),hi=lo+win;$('time-slider').disabled=!r||win>=maxT;$('play').disabled=$('time-slider').disabled;if($('play').disabled&&playing)pausePlayback();$('time-label').textContent=r?duration(lo)+' – '+duration(hi):'';
 const legend=valid.map(a=>workflowBy(a.workflowId)).filter(Boolean),raw=r?[{x:r.t,y:r.y,color:'#38ad86',aux:true,alpha:valid.length?.32:.85,width:1},{x:r.t,y:r.x,color:'#659df0',aux:true,alpha:valid.length?.32:.85,width:1}]:[];
 const kind=$('event-type').value,markers=r?Object.entries(r.events).flatMap(([k,ts])=>ts.map(t=>({t,active:k===kind}))):[];
 $('legend').innerHTML=legend.map(w=>'<span><i style="background:'+esc(w.color)+'"></i>'+esc(w.name)+'</span>').join('')+(r?'<span class="raw-legend"><i style="background:#38ad86"></i>Raw signal</span><span class="raw-legend"><i style="background:#659df0"></i>Reference</span>':'')+(markers.length?'<span title="Amber: selected event type; gray: other events"><i class="event-key"></i>Events</span>':'');
 const units=new Set(valid.map(a=>a.out.units));const mixed=units.size>1;const normalized=out=>{if(!normalizedCache.has(out)){const m=C.mean(out.y),s=C.sd(out.y);normalizedCache.set(out,out.y.map(v=>(v-m)/Math.max(s,1e-15)));}return normalizedCache.get(out);};
 const processed=valid.map(a=>({x:r.t,y:mixed?normalized(a.out):a.out.y,color:workflowBy(a.workflowId).color}));
 chart('trace-chart',[...raw,...processed],{lo,hi,markers,title:valid.length?'Processed · '+(mixed?'display SD':[...units][0])+'    |    raw AU (right)':'Raw channels · AU',empty:'Load a recording'});
 $('unit-note').textContent=mixed?'Mixed output units · display standardized only.':'';
 $('export-trace').disabled=stale||!valid.length;$('chart-png').disabled=stale||!valid.length;
}
let heatmapCache=null;
function renderTrialHeatmap(list,kind){
 const sel=$('heatmap-workflow'),old=sel.value,ids=new Set(list.filter(a=>a.metrics.event[kind]?.n).map(a=>a.workflowId));
 const choices=runWorkflows.filter(w=>ids.has(w.id));
 sel.innerHTML=choices.map(w=>'<option value="'+esc(w.id)+'">'+esc(w.name)+'</option>').join('');
 if(ids.has(old))sel.value=old;else if(ids.has(active))sel.value=active;
 sel.disabled=!choices.length;
 const entries=list.filter(a=>a.workflowId===sel.value&&a.metrics.event[kind]?.n),cfg=runCfg;
 const c=$('trial-heatmap'),rect=c.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2),w=Math.max(180,rect.width),h=Math.max(100,rect.height);
 c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);const ctx=c.getContext('2d');ctx.scale(dpr,dpr);
 const css=getComputedStyle(document.documentElement),bg=css.getPropertyValue('--bg').trim(),muted=css.getPropertyValue('--muted').trim(),note=$('heatmap-note');
 ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);ctx.fillStyle=muted;ctx.font='10px system-ui';
 if(!entries.length||!cfg){ctx.textAlign='center';ctx.fillText('No aligned trials',w/2,h/2);note.textContent='';return;}
 const units=new Set(entries.map(a=>a.metrics.units));
 if(units.size!==1){ctx.textAlign='center';ctx.fillText('Trials use different units',w/2,h/2);note.textContent='';return;}
 const unit=[...units][0];
 if(!heatmapCache||heatmapCache.kind!==kind||heatmapCache.cfg!==cfg||heatmapCache.entries.length!==entries.length||entries.some((a,i)=>a!==heatmapCache.entries[i])){
  const groups=entries.map(a=>C.eventTrials(recordBy(a.recordId),a.out.y,kind,cfg.pre,cfg.post)).filter(g=>g.rows.length);
  const total=groups.reduce((n,g)=>n+g.rows.length,0),display=[],breaks=[];let rel=null;
  for(const g of groups){rel=g.rel;const count=Math.min(g.rows.length,Math.max(1,Math.round(150*g.rows.length/Math.max(total,1))));
   for(let i=0;i<count;i++){const start=Math.floor(i*g.rows.length/count),end=Math.floor((i+1)*g.rows.length/count),row=new Float64Array(g.rel.length);
    for(let j=start;j<end;j++)for(let k=0;k<row.length;k++)row[k]+=g.rows[j][k]/(end-start);display.push(row);}
   breaks.push(display.length);
  }
  const cols=Math.min(240,rel?.length||1),rows=display.map(row=>Float64Array.from({length:cols},(_,i)=>{const start=Math.floor(i*row.length/cols),end=Math.floor((i+1)*row.length/cols);let sum=0;for(let k=start;k<end;k++)sum+=row[k];return sum/Math.max(1,end-start);}));
  const abs=rows.flatMap(r=>Array.from(r,Math.abs)).sort((a,b)=>a-b),scale=Math.max(1e-12,abs[Math.floor(.98*(abs.length-1))]||0);
  heatmapCache={entries,cfg,kind,total,rows,cols,breaks,rel,scale};
 }
 const {total,rows,cols,breaks,rel,scale}=heatmapCache;if(!rows.length){note.textContent='No complete trials';return;}
 const left=30,right=w-8,top=17,bottom=h-20,plotW=right-left,plotH=bottom-top;
 const light=document.documentElement.dataset.theme==='light',neutral=light?[237,237,233]:[41,46,58],negative=[90,129,214],positive=[235,172,83];
 const rgb=v=>{const p=Math.min(1,Math.abs(v)/scale),end=v<0?negative:positive;return neutral.map((c,i)=>Math.round(c+(end[i]-c)*p));};
 const image=document.createElement('canvas');image.width=cols;image.height=rows.length;const ic=image.getContext('2d'),data=ic.createImageData(cols,rows.length);
 for(let y=0;y<rows.length;y++)for(let x=0;x<cols;x++){const k=4*(y*cols+x),v=rgb(rows[y][x]);data.data[k]=v[0];data.data[k+1]=v[1];data.data[k+2]=v[2];data.data[k+3]=255;}
 ic.putImageData(data,0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(image,left,top,plotW,plotH);
 const zero=left+(0-rel[0])/(rel.at(-1)-rel[0])*plotW;ctx.strokeStyle=muted;ctx.lineWidth=.9;ctx.setLineDash([2,2]);ctx.beginPath();ctx.moveTo(zero,top);ctx.lineTo(zero,bottom);ctx.stroke();ctx.setLineDash([]);
 ctx.globalAlpha=.7;for(const b of breaks.slice(0,-1)){const y=top+b/rows.length*plotH;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();}ctx.globalAlpha=1;
 ctx.fillStyle=muted;ctx.textAlign='right';ctx.textBaseline='top';ctx.fillText('1',left-4,top);ctx.textBaseline='bottom';ctx.fillText(String(total),left-4,bottom);
 ctx.textAlign='center';ctx.textBaseline='top';for(const v of [rel[0],0,rel.at(-1)])ctx.fillText(fmt(v,1)+' s',left+(v-rel[0])/(rel.at(-1)-rel[0])*plotW,bottom+4);
 const grad=ctx.createLinearGradient(right-60,0,right,0);grad.addColorStop(0,'rgb('+negative.join(',')+')');grad.addColorStop(.5,'rgb('+neutral.join(',')+')');grad.addColorStop(1,'rgb('+positive.join(',')+')');ctx.fillStyle=grad;ctx.fillRect(right-60,4,60,5);ctx.fillStyle=muted;ctx.textAlign='right';ctx.fillText('±'+(scale<.01?scale.toPrecision(2):fmt(scale,2))+' '+unit,right-64,0);ctx.textAlign='left';ctx.fillText('Trial',left,0);
 note.textContent=total+' trials'+(rows.length<total?' · '+rows.length+' averaged rows':'')+(entries.length>1?' · grouped by recording':'')+' · per-workflow 98th percentile color limit';
}
function renderPeakMetrics(list){
 const labels=['Workflow','n','Peaks/min','Prom. SD'];
 const rows=runWorkflows.map(w=>({w,q:list.filter(a=>a.workflowId===w.id)})).filter(a=>a.q.length);
 table('peak-metrics',labels,rows.map(({w,q})=>[w.name,q.reduce((n,r)=>n+(r.metrics.peaks.count||0),0),fmt(meanValid(q.map(r=>r.metrics.peaks.rate))),fmt(meanValid(q.map(r=>r.metrics.peaks.prom)))]));
 for(const [i,tr] of Array.from($('peak-metrics').querySelectorAll('tbody tr')).entries())tr.firstElementChild.style.color=rows[i].w.color;
}
function renderPlots(){renderTraces();const r=currentRec(),valid=ok().filter(a=>a.recordId===r?.id);
 const list=$('aggregate').checked?ok().filter(a=>enabledRecIds().has(a.recordId)):valid,kind=$('event-type').value,ev=curves(list,'event',kind),pk=curves(list,'peak');const eu=new Set(ev.map(a=>a.units));chart('event-chart',eu.size>1?[]:ev,{event:true,title:eu.size===1?'Mean ('+[...eu][0]+')':'Mean response',empty:eu.size>1?'Use workflows with the same output units':'No aligned events'});chart('peak-chart',pk,{event:true,title:'Mean transient (SD)'});renderPeakMetrics(list);renderTrialHeatmap(list,kind);
 $('event-note').textContent=(eu.size>1?'Mixed units cannot be averaged. ':'')+'Baseline-subtracted · '+($('aggregate').checked?'equal recording weighting':'current recording')+'.';$('export-trace').disabled=stale||!valid.length;$('chart-png').disabled=stale||!valid.length;
}
$('heatmap-workflow').onchange=renderPlots;
function meanValid(a){a=a.filter(Number.isFinite);return a.length?C.mean(a):null;}
function metrics(row,kind){const m=row.metrics,v=m?.event[kind],rec=m?.recovery;return [v?.n,v?.peak,v?.effect,v?.early,v?.late,m?.peaks.rate,m?.peaks.prom,m?.referenceR,rec?.traceNRMSE,rec?.evoked?.error,rec?.spontaneous?.error,rec?.evoked?.early,rec?.evoked?.late];}
const columns=['Events','Evoked peak','Evoked effect','Early response','Late response','Peaks/min','Prom. SD','Ref r','GT trace error','GT evoked error','GT spont. error','GT early retained','GT late retained'];
function table(id,head,rows){$(id).innerHTML='<thead><tr>'+head.map(v=>'<th>'+esc(v)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody>';}
function renderTables(){const kind=$('event-type').value,rows=ok(),summary=runWorkflows.map(w=>{const q=rows.filter(r=>r.workflowId===w.id);return [w.name,q.length? q[0].metrics.units:'—',q.length,...columns.map((_,i)=>fmt(meanValid(q.map(r=>metrics(r,kind)[i]))))]});table('summary-table',['Workflow','Units','Runs',...columns],summary);table('detail-table',['Recording','Workflow','Units',...columns,'Status'],results.map(r=>[recordBy(r.recordId)?.name,workflowBy(r.workflowId)?.name,r.metrics?.units||'—',...metrics(r,kind).map(x=>fmt(x)),r.error||r.metrics?.warning.join('; ')||'OK']));['export-metrics','export-session'].forEach(id=>$(id).disabled=stale||!results.length);}
$('event-type').addEventListener('change',renderTables);const csvVal=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
function metricsCSV(){const kind=$('event-type').value;return [['Recording','Workflow','Units','Event type',...columns,'Status'],...results.map(r=>[recordBy(r.recordId)?.name,workflowBy(r.workflowId)?.name,r.metrics?.units,kind,...metrics(r,kind),r.error||r.metrics?.warning.join('; ')||'OK'])].map(r=>r.map(csvVal).join(',')).join('\n');}
$('export-metrics').onclick=()=>download('FPX-benchmark.csv',metricsCSV(),'text/csv');
$('export-session').onclick=()=>download('FPX-comparison.json',JSON.stringify({format:'FPX comparison',version:C.VERSION,workflows:runWorkflows,settings:runCfg,recordings:runRecords.map(r=>({id:r.id,name:r.name,rate:r.rate,source:r.source,config:r.config,n:r.t.length,events:r.events})),results:results.map(r=>({recordId:r.recordId,workflowId:r.workflowId,error:r.error,metrics:r.metrics?{...r.metrics,event:Object.fromEntries(Object.entries(r.metrics.event).map(([k,v])=>[k,{...v,rel:Array.from(v.rel),curve:v.curve?Array.from(v.curve):null}])),peaks:{...r.metrics.peaks,rel:r.metrics.peaks.rel?Array.from(r.metrics.peaks.rel):null,shape:r.metrics.peaks.shape?Array.from(r.metrics.peaks.shape):null}}:null}))},null,2),'application/json');
$('export-trace').onclick=()=>{const r=currentRec(),a=ok().filter(v=>v.recordId===r?.id);if(!a.length)return;const lines=[['Time_s','Fluorescence','Isosbestic',...a.map(v=>workflowBy(v.workflowId).name+' ('+v.out.units+')')].map(csvVal).join(',')];for(let i=0;i<r.t.length;i++)lines.push([r.t[i],r.y[i],r.x[i],...a.map(v=>v.out.y[i])].join(','));download('FPX-traces.csv',lines.join('\n'),'text/csv');};
$('chart-png').onclick=()=>{const a=document.createElement('a');a.href=$('trace-chart').toDataURL('image/png');a.download='FPX-trace.png';a.click();};
$('theme').onclick=()=>{const el=document.documentElement;el.dataset.theme=el.dataset.theme==='light'?'dark':'light';try{localStorage.setItem('fpx-theme',el.dataset.theme)}catch{}renderPlots()};
let timer;new ResizeObserver(()=>{clearTimeout(timer);timer=setTimeout(renderPlots,80)}).observe(document.querySelector('.results'));renderWorkflows();renderRecords();renderPlots();renderTables();
