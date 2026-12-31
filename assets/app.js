'use strict';
const C=FPXCore,I=FPXImport,$=id=>document.getElementById(id),uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2),clone=x=>JSON.parse(JSON.stringify(x)),palette=['#38ad86','#659df0','#c4a6ff','#e8b45e','#ef766f','#7dded1','#cc8be0','#a7ba6a'];
const make=(name,i)=>({...C.preset(name),steps:C.editorSteps(C.preset(name).steps),id:uid(),selected:true,color:palette[i%palette.length]});
const canonicalWorkflowName=name=>name==='FPViz legacy'||name==='FPViz original'?'FPViz':name;
const presetNames=['FPViz','Keevers 2025','GuPPy 2021','pMAT 2021','PhAT 2023','Pyfiber 2023','Simpson 2024','Donka 2025'],retiredPresetNames=['Double + OLS','Double + IRLS','Direct IRLS'],DEFAULT_PRESET_SET=5;
const publishedSources={'FPViz':'https://kravitzlab.github.io/FPViz/','Keevers 2025':'https://doi.org/10.1117/1.NPh.12.2.025003','GuPPy 2021':'https://doi.org/10.1038/s41598-021-03626-9','pMAT 2021':'https://doi.org/10.1016/j.pbb.2020.173093','PhAT 2023':'https://doi.org/10.1002/cpz1.763','Pyfiber 2023':'https://doi.org/10.1038/s41598-023-43565-1','Simpson 2024':'https://doi.org/10.1016/j.neuron.2023.11.016','Donka 2025':'https://doi.org/10.1002/cpz1.70161'};
// These describe the stock presets, not necessarily the user's edited workflow.
const publishedNotes={
 'FPViz':'The Kravitz Lab’s default workflow. Removes slow fading in both channels, then fits and subtracts the control channel to reduce shared changes. Uses the lowest 25% of the remaining signal as a baseline and expresses fluorescence in standard deviations from that baseline (Z-scores). Finally, smooths away fast noise with a 2 Hz low-pass filter.',
 'Keevers 2025':'Smooths both channels at 3 Hz, then fits the control channel while reducing the influence of large signal changes. Converts the result to percent fluorescence change. FPX also divides by the typical signal size (null Z) for comparison; this is not required by the paper.',
 'GuPPy 2021':'Smooths the signal and control channels, then uses a straight-line fit to remove shared changes. Converts to percent fluorescence change and then Z-scores across the recording. FPX uses a 0.25-second smoothing window instead of a fixed number of samples.',
 'pMAT 2021':'This is pMAT’s transient-counting option, not its standard smoothed percent-change workflow. Subtracts a fitted control and compares the signal with its nearby 15-second baseline and typical variation. No extra smoothing filter.',
 'PhAT 2023':'Corrects slow fading in each channel, then scales the control using the middle half of the fluorescence values. FPX expresses the result as percent fluorescence change. No extra smoothing or final Z-score; some of PhAT’s optional fitting checks are not included.',
 'Pyfiber 2023':'Converts each channel into Z-scores (how many standard deviations above or below its own average), then subtracts the control Z-score from the signal Z-score. No extra smoothing or bleaching correction. This is one Pyfiber option, not its percent-change method.',
 'Donka 2025':'PASTa uses fast noise (10–100 Hz, as available) to decide how much of the control signal to subtract. It calculates percent fluorescence change, then removes very slow drift and fast noise (0.0051–2.286 Hz). At 20 Hz sampling or slower, FPX uses PASTa’s straight-line fit instead; filter settings adapt if needed. No final Z-score.',
 'Simpson 2024':'Smooths both channels at 10 Hz, removes slow fading, fits and subtracts the control, then Z-scores across the recording. At 20 Hz sampling or slower, FPX lowers the smoothing cutoff (e.g. to 4 Hz at 10 Hz sampling) so the filter can work.'
};
let migrationNotice='',editNotice='';
const defaultPeakThreshold=1.5;let peakThreshold=defaultPeakThreshold,peakThresholdFrame=0;
const colorValue=(value,fallback)=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():fallback;let legendKey="";
let workflows=presetNames.map(make),active=workflows[1].id,records=[],results=[],baseResults=[],runWorkflows=[],runRecords=[],worker=null,busy=false,dirty=false;
function isRetiredDefault(w){
 if(!retiredPresetNames.includes(w.name))return false;
 const signature=steps=>JSON.stringify(C.editorSteps(steps).map(s=>[s.type,s.enabled,Object.entries(s.params).sort(([a],[b])=>a.localeCompare(b))]));
 return signature(w.steps)===signature(C.preset(w.name).steps);
}
function migratePresetSet(items){
 const remaining=items.filter(w=>!isRetiredDefault(w)),used=new Set(),builtins=presetNames.map((name,i)=>{const previous=remaining.find(w=>w.name===name&&!used.has(w.id));if(previous){used.add(previous.id);return C.migrateAdaptivePreset(previous);}return make(name,i);});
 return [...builtins,...remaining.filter(w=>!used.has(w.id))];
}
function migrateWorkflows(items,source){
 const notes=[];
 if(items.some(w=>C.hadTimeRange(w.steps)))notes.push(source+' fit/baseline windows removed: full recordings are now used.');
 if(items.some(w=>C.compatibleBleaching(w.steps).changed))notes.push(source+' bleaching correction switched to Divide in ΔF/F workflows.');
 const migrated=items.map(w=>({...w,steps:C.compatibleBleaching(w.steps).steps}));migrated.forEach(C.validateWorkflow);
 if(notes.length)migrationNotice=notes.join(' ');
 return migrated;
}
try{const data=JSON.parse(localStorage.getItem('fpx-workflows-v1')||'null');if(data?.workflows?.length){workflows=migrateWorkflows(data.workflows,'Saved').map((w,i)=>({...w,color:colorValue(w.color,palette[i%palette.length]),selected:w.selected!==false,name:canonicalWorkflowName(w.name),steps:C.editorSteps(w.steps)}));const nameMigration=data.workflows.some(w=>canonicalWorkflowName(w.name)!==w.name),presetMigration=data.presetSet!==DEFAULT_PRESET_SET;if(presetMigration)workflows=migratePresetSet(workflows);active=workflows.some(w=>w.id===data.active)?data.active:workflows[1]?.id??workflows[0].id;if(migrationNotice||presetMigration||nameMigration)localStorage.setItem('fpx-workflows-v1',JSON.stringify({workflows,active,presetSet:DEFAULT_PRESET_SET}));}}catch{}
const wf=()=>workflows.find(w=>w.id===active),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),fmt=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'—',duration=s=>s>=3600?Math.floor(s/3600)+':'+String(Math.floor(s%3600/60)).padStart(2,'0')+':'+String(Math.floor(s%60)).padStart(2,'0'):Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
function status(s,type='',detail=s){const el=$('status');el.className='status '+type;el.textContent=s;el.title=detail;el.setAttribute('aria-label',detail);el.dataset.state=type;const bar=$('processing-progress');if(type==='updating')bar.hidden=false;else resetProgress();}
function resetProgress(){const bar=$('processing-progress');bar.hidden=true;bar.removeAttribute('value');}
function setProcessingProgress(done,total){if(total>0){const bar=$('processing-progress');bar.max=total;bar.value=Math.min(total,done);}}
function saveWorkflows(){dirty=true;try{localStorage.setItem('fpx-workflows-v1',JSON.stringify({workflows,active,presetSet:DEFAULT_PRESET_SET}));}catch{}}
function changed(){saveWorkflows();validate();queueComparison();}
const stepNames={bleach:'Bleaching',filter:'Filter',regress:'Regression',dff:'ΔF/F',z:'Z-score'};
function structuralEdit(steps,note=''){const error=C.orderError(steps);if(error){$('workflow-validation').hidden=false;$('workflow-validation').textContent=error;$('workflow-validation').style.color='var(--danger)';return false;}editNotice=note;wf().steps=steps;renderWorkflows();changed();return true;}
function tileHTML(s,i,filterLabel=''){
 const name=stepNames[s.type],accessible=filterLabel||name,locked=!!currentRec()&&!currentRec().x&&['regress','dff'].includes(s.type),on=s.enabled&&!locked;
 const hint=locked?'Unavailable: no UV/reference channel in this recording':s.type==='regress'?'Toggle regression; ΔF/F needs regression':s.type==='dff'?'Toggle ΔF/F; regression is required':'Toggle '+accessible;
 return '<div class="step step-'+s.type+' '+(!on?'disabled':'')+'" data-i="'+i+'" '+(locked?'data-reference-locked="true" title="'+esc(hint)+'"':'')+'><button class="tile-toggle" aria-label="'+esc(accessible)+'" aria-pressed="'+on+'" title="'+esc(hint)+'" '+(locked?'disabled':'')+'><strong>'+name+'</strong><span class="tile-state"><span class="state-dot"></span>'+(locked?'No UV':on?'On':'Off')+'</span></button><div class="tile-controls">'+controls(s)+'</div></div>';
}
function filterSummary(s){
 const resolved=C.effectiveStep(currentRec(),s),p={...C.defaults.filter,...resolved.step.params};if(p.mode==='moving')return {label:s.enabled?'MA '+p.window+' s':'Filter',title:'Forward/backward moving average · '+p.window+' s'};const type={low:'LP',high:'HP',band:'BP'}[p.mode]||'LP',mode={low:'Low-pass',high:'High-pass',band:'Band-pass'}[p.mode]||'Low-pass',hz=p.mode==='band'?p.cutoff+'–'+p.high+' Hz':p.cutoff+' Hz';
 return {label:s.enabled?type+' '+hz:'Filter',title:(s.enabled?'On · ':'Off · ')+mode+' '+hz+(resolved.note?' · '+resolved.note:'')};
}
function updateFilterButton(tile,s){
 const button=tile.querySelector('.tile-toggle'),summary=filterSummary(s);
 button.querySelector('strong').textContent=summary.label;button.title=summary.title;
}
function filterHTML(s,i,label){
 const name='Filter '+label,summary=filterSummary(s);
 return '<div class="step step-filter filter-compact '+(!s.enabled?'disabled':'')+'" data-i="'+i+'"><div class="filter-buttons"><button type="button" class="tile-toggle" aria-label="'+esc(name)+'" aria-pressed="'+s.enabled+'" title="'+esc(summary.title)+'"><span class="state-dot"></span><strong>'+esc(summary.label)+'</strong></button><button type="button" class="filter-options" popovertarget="filter-menu-'+i+'" aria-label="'+esc(name+' options')+'" aria-expanded="false" title="'+esc(name+' options')+'">▾</button></div><div id="filter-menu-'+i+'" class="filter-popover" popover="auto" role="dialog" aria-label="'+esc(name+' options')+'"><div class="filter-popover-heading">'+esc(name)+'</div><div class="tile-controls">'+controls(s)+'</div></div></div>';
}
function positionFilterMenu(menu,button){
 const box=button.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
 menu.style.left=Math.max(6,Math.min(innerWidth-w-6,box.right-w))+'px';
 menu.style.top=Math.max(6,Math.min(innerHeight-h-6,box.bottom+5))+'px';
}
function repositionFilterMenu(){const m=document.querySelector('.filter-popover:popover-open');if(m)positionFilterMenu(m,m.parentElement.querySelector('.filter-options'));}
document.addEventListener('scroll',repositionFilterMenu,true);window.addEventListener('resize',repositionFilterMenu);
function repositionZInfo(){const menu=$('z-info-popover'),button=document.querySelector('#steps .z-info-button');if(button&&menu.matches(':popover-open'))positionFilterMenu(menu,button);}
$('z-info-popover').addEventListener('toggle',repositionZInfo);
document.addEventListener('scroll',repositionZInfo,true);window.addEventListener('resize',repositionZInfo);
function workflowRows(steps){
 const {main,slots}=C.workflowLayout(steps);
 return slots.map((indices,gap)=>{
  const i=main[gap-1],label=gap?'after '+stepNames[steps[i].type]:'raw input';
  const stage=gap?tileHTML(steps[i],i):'<div class="raw-stage">Raw input</div>';
  const filters=indices.map((j,k)=>filterHTML(steps[j],j,label+(indices.length>1?' '+(k+1):''))).join('');
  return '<div class="stage-row" data-gap="'+gap+'">'+stage+'<div class="filter-stack">'+filters+'</div></div>';
 }).join('');
}
const select=(key,val,options,label)=>'<label>'+label+'<select data-param="'+key+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'" '+(String(v)===String(val)?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
const num=(key,val,label,min,max,step)=>'<label>'+label+'<input data-param="'+key+'" type="number" value="'+esc(val)+'" min="'+min+'" max="'+max+'" step="'+step+'"></label>';
function controls(s){const p={...C.defaults[s.type],...s.params},note=C.effectiveStep(currentRec(),s).note,adapted=note?'<div class="hint">'+esc(note)+'</div>':'';switch(s.type){
 case 'bleach':return '<div class="fields two">'+select('model',p.model,[['single','Single'],['double','Double']],'Fit')+select('mode',p.mode,wf().steps.some(s=>s.type==='dff'&&s.enabled)?[['divide','Divide']]:[['divide','Divide'],['subtract','Subtract']],'Correction')+'</div>';
 case 'filter':return select('mode',p.mode,[['low','Low-pass'],['high','High-pass'],['band','Band-pass'],['moving','Moving average']],'Type')+(p.mode==='moving'?num('window',p.window,'Window (s)',.01,30,.05):'<div class="fields two">'+num('cutoff',p.cutoff,p.mode==='band'?'Low (Hz)':'Cutoff (Hz)',.001,10000,p.paddingFraction ? .0001 : .1)+num('order',p.order,'Order',1,4,1)+'</div>'+(p.mode==='band'?num('high',p.high,'High (Hz)',.001,10000,p.paddingFraction ? .0001 : .1):''))+adapted+(p.syntheticOnly?'<div class="hint">Synthetic only · published 10 Hz filter needs >20 Hz sampling.</div>':'');
 case 'regress':return select('method',p.method,[['ols','OLS'],['irls','IRLS · Tukey'],['lowess','LOWESS'],['iqr','IQR scaling'],['frequency','Frequency scaling (PASTa)'],...(!wf().steps.some(s=>s.type==='dff'&&s.enabled)?[['dual-z','Dual Z subtraction']]:[])],'Method')+(p.method==='frequency'?'<div class="fields two">'+num('freqMin',p.freqMin,'Min (Hz)',.1,10000,.1)+num('freqMax',p.freqMax,'Max (Hz)',.1,10000,.1)+'</div><div class="hint">Uses fast noise to estimate how much control signal to subtract. The recording must sample more than twice as fast as the minimum frequency.</div>'+adapted:'')+(p.method==='irls'&&(p.tuning!==C.defaults.regress.tuning||p.iterations!==C.defaults.regress.iterations)?'<div class="hint irls-legacy">Custom IRLS: c='+esc(p.tuning)+', max '+esc(p.iterations)+' iterations <button type="button" data-irls-defaults>Use defaults</button></div>':'');
 case 'dff':return select('mode',p.mode,[['prediction','Predicted F₀ (t)'],['median','Median F₀']],'Denominator');
 case 'z':return '<div class="z-method-field">'+select('mode',p.mode,[['percentile','Baseline Z'],['null','Null-Z'],['whole','Whole-session Z'],['rolling','Rolling MAD (pMAT)']],'Method')+'<button type="button" class="z-info-button" popovertarget="z-info-popover" aria-haspopup="dialog" aria-controls="z-info-popover" aria-label="Compare Baseline Z and null-Z" title="Compare Baseline Z and null-Z">?</button></div>'+(p.mode==='percentile'?num('percentile',p.percentile,'Bottom percentile (%)',.1,100,1):p.mode==='rolling'?num('window',p.window,'Window (s)',1,300,1):'');
 }}
let workflowTipTarget=null;
function hideWorkflowMethodTip(){
 const tip=$('workflow-method-tip');if(!tip)return;
 workflowTipTarget?.removeAttribute('aria-describedby');workflowTipTarget=null;tip.hidden=true;
}
function showWorkflowMethodTip(el){
 const text=el.dataset.methodTip;if(!text)return;
 hideWorkflowMethodTip();const tip=$('workflow-method-tip');workflowTipTarget=el;tip.textContent=text;tip.hidden=false;el.setAttribute('aria-describedby',tip.id);
 const rect=el.getBoundingClientRect(),width=tip.offsetWidth,height=tip.offsetHeight;
 const below=el.dataset.tipPlacement==='below',x=below?rect.left:rect.right+8,y=below?(rect.bottom+8+height<=innerHeight-8?rect.bottom+8:rect.top-height-8):rect.top;
 tip.style.left=Math.max(8,Math.min(innerWidth-width-8,x))+'px';tip.style.top=Math.max(8,Math.min(innerHeight-height-8,y))+'px';
}
function wireWorkflowMethodTip(el){
 el.addEventListener('mouseenter',()=>showWorkflowMethodTip(el));el.addEventListener('mouseleave',hideWorkflowMethodTip);
 el.addEventListener('focus',()=>showWorkflowMethodTip(el));el.addEventListener('blur',hideWorkflowMethodTip);el.addEventListener('click',hideWorkflowMethodTip);
}
// Keep the diagnostic heading's explanation available on hover, keyboard focus and tap.
const referenceFitHelp=$('reference-fit-help');
for(const event of ['mouseenter','focus','click'])referenceFitHelp.addEventListener(event,()=>showWorkflowMethodTip(referenceFitHelp));
for(const event of ['mouseleave','blur'])referenceFitHelp.addEventListener(event,hideWorkflowMethodTip);
document.addEventListener('pointerdown',e=>{if(workflowTipTarget===referenceFitHelp&&!referenceFitHelp.contains(e.target))hideWorkflowMethodTip();});
document.addEventListener('scroll',hideWorkflowMethodTip,true);window.addEventListener('resize',hideWorkflowMethodTip);
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideWorkflowMethodTip()});
function workflowPaperLink(name){
 const url=Object.hasOwn(publishedSources,name)?publishedSources[name]:null;
 const fpviz=name==='FPViz',label=fpviz?'FPViz (beta)':'Paper for '+name,content=fpviz?'<span>FPViz ↗</span><small>(beta)</small>':'Paper ↗';
 return url?'<a class="workflow-paper'+(fpviz?' workflow-app-link':'')+'" data-method-tip="'+esc(Object.hasOwn(publishedNotes,name)?publishedNotes[name]:'')+'" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc(label)+' (opens in a new tab)">'+content+'</a>':'<span class="workflow-paper" aria-hidden="true"></span>';
}
function renderWorkflows(reopenFilter=null){
 hideWorkflowMethodTip();closeWorkflowColorPicker();if($('z-info-popover').matches(':popover-open'))$('z-info-popover').hidePopover();
 $('workflow-list').innerHTML=workflows.map(w=>'<div class="workflow-chip '+(w.id===active?'active':'')+'"><button type="button" class="workflow-eye" data-visibility="'+esc(w.id)+'" aria-pressed="'+w.selected+'" aria-label="Show '+esc(w.name)+'"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M1.5 10s3-5.5 8.5-5.5 8.5 5.5 8.5 5.5-3 5.5-8.5 5.5S1.5 10 1.5 10Z"/><circle cx="10" cy="10" r="2.5"/><path class="eye-slash" d="M3 3l14 14"/></svg></button><button class="workflow-color" type="button" data-color="'+esc(w.id)+'" style="--swatch:'+esc(w.color)+'" aria-label="Change color for '+esc(w.name)+'" title="Change workflow color" aria-haspopup="dialog" aria-expanded="false"></button><button data-edit="'+esc(w.id)+'">'+esc(w.name)+'</button>'+workflowPaperLink(w.name)+'<div class="workflow-status"><button type="button" class="workflow-qc qc-score" data-workflow-qc="'+esc(w.id)+'" aria-haspopup="dialog" hidden disabled>—</button></div></div>').join('');
 $('workflow-list').querySelectorAll('[data-edit]').forEach(b=>{
  wireWorkflowMethodTip(b);b.title='Click to edit · double-click or F2 to rename';
  b.onclick=()=>{if(active!==b.dataset.edit){active=b.dataset.edit;editNotice='';renderWorkflows();changed();if(entryMode!=='rate')renderCorrelation(currentRec(),getProcessedView())}};
  b.ondblclick=()=>renameWorkflow(b);
  b.onkeydown=e=>{if(e.key==='F2'){e.preventDefault();renameWorkflow(b)}};
 });
 $('workflow-list').querySelectorAll('a.workflow-paper[data-method-tip]').forEach(wireWorkflowMethodTip);
 $('workflow-list').querySelectorAll('[data-visibility]').forEach(b=>b.onclick=()=>toggleWorkflowVisibility(b.dataset.visibility));
 $('workflow-list').querySelectorAll('[data-color]').forEach(button=>button.onclick=()=>openWorkflowColorPicker(button));
 syncWorkflowVisibility();syncWorkflowQC();
 const steps=wf().steps,scroll=$('steps').scrollLeft;
 $('steps').innerHTML=workflowRows(steps);
 $('steps').querySelectorAll('.step').forEach(tile=>{
  const i=+tile.dataset.i,s=steps[i];
  if(tile.dataset.referenceLocked){tile.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);return;}
  const toggle=()=>{const next=C.toggleStep(wf().steps,i);if(next.error){$('workflow-validation').hidden=false;$('workflow-validation').textContent=next.error;$('workflow-validation').style.color='var(--danger)';return;}structuralEdit(next.steps,next.note);};
  const toggleAndFocus=()=>{toggle();$('steps').querySelector('.step[data-i="'+i+'"] .tile-toggle')?.focus({preventScroll:true});};
  tile.querySelector('.tile-toggle').onclick=toggleAndFocus;
  // The tile surface and label text toggle the stage; editing controls and filter popovers do not.
  tile.onclick=e=>{if(e.target.closest('button,input,select,textarea,a,.filter-popover'))return;e.preventDefault();toggleAndFocus();};
  if(s.type==='filter'){
   const menu=tile.querySelector('.filter-popover'),button=tile.querySelector('.filter-options');
   menu.addEventListener('toggle',()=>{const open=menu.matches(':popover-open');button.setAttribute('aria-expanded',String(open));if(open)positionFilterMenu(menu,button);});
   if(reopenFilter===i){menu.showPopover();positionFilterMenu(menu,button);menu.querySelector('[data-param="mode"]')?.focus({preventScroll:true});}
  }
  tile.querySelector('[data-irls-defaults]')?.addEventListener('click',()=>{Object.assign(wf().steps[i].params,{tuning:C.defaults.regress.tuning,iterations:C.defaults.regress.iterations});editNotice='IRLS now uses standard defaults.';renderWorkflows();changed();});
  tile.querySelectorAll('[data-param]').forEach(el=>{
   el.disabled=!s.enabled&&s.type!=='filter';
   const update=()=>{if(el.type==='number'&&!validNumber(el)){queueComparison();return;}editNotice='';wf().steps[i].params[el.dataset.param]=el.type==='number'?Number(el.value):el.value;if(['method','mode'].includes(el.dataset.param))renderWorkflows(s.type==='filter'?i:null);else if(s.type==='filter')updateFilterButton(tile,wf().steps[i]);changed();};
   if(el.type==='number')el.oninput=update;else el.onchange=update;
  });

 });
 $('steps').scrollLeft=scroll;$('delete-workflow').disabled=workflows.length<2;validate();
}
function syncWorkflowVisibility(){
 for(const b of $('workflow-list').querySelectorAll('[data-visibility]')){
  const w=workflows.find(w=>w.id===b.dataset.visibility);if(!w)continue;
  b.setAttribute('aria-pressed',String(w.selected));b.setAttribute('aria-label',(w.selected?'Hide ':'Show ')+w.name);b.title=(w.selected?'Hide ':'Show ')+w.name+' in plots';const unavailable=records[0]?C.availability(records[0],w):'';b.disabled=!!unavailable;if(unavailable){b.title=unavailable;b.setAttribute('aria-pressed','false');b.setAttribute('aria-label',w.name+' unavailable: '+unavailable);}b.closest('.workflow-chip').classList.toggle('workflow-hidden',!w.selected||!!unavailable);const label=b.closest('.workflow-chip').querySelector('[data-edit]');const syntheticOnly=w.steps.some(s=>s.enabled&&s.params?.syntheticOnly);const notes=C.adaptationNotes(records[0],w);label.dataset.adapted=String(notes.length>0);label.setAttribute('aria-label',w.name+(notes.length?' (adapted for this recording)':''));const method=Object.hasOwn(publishedNotes,w.name)?publishedNotes[w.name]:null;if(method){label.dataset.methodTip=[unavailable,...notes,method,'Click to edit · double-click or F2 to rename'].filter(Boolean).join('\n\n');const paper=b.closest('.workflow-chip').querySelector('a.workflow-paper');if(paper)paper.dataset.methodTip=[unavailable,...notes,method].filter(Boolean).join('\n\n');label.removeAttribute('title');}else{delete label.dataset.methodTip;label.title=[unavailable,...notes,'Click to edit · double-click or F2 to rename'].filter(Boolean).join('\n');}let tag=b.closest('.workflow-chip').querySelector('.workflow-synthetic-only');const freq=w.steps.find(s=>s.enabled&&s.type==='regress'&&s.params?.method==='frequency'),tagText=syntheticOnly?'Synthetic only':freq&&unavailable?(!records[0]?.x?'Needs UV':'> '+(2*(freq.params.freqMin??10))+' Hz'):'';if(tagText){if(!tag){tag=document.createElement('span');tag.className='workflow-synthetic-only';b.closest('.workflow-chip').querySelector('.workflow-status').prepend(tag);}tag.textContent=tagText;tag.title=unavailable||notes.join(' · ');}else tag?.remove();
 }
}
function qcClass(q){return q?.value>=80?'good':q?.value>=50?'fair':Number.isFinite(q?.value)?'poor':'unscored';}
function qcShield(q,pending=false){
 const value=pending?'…':fmt(q?.value,0);
 return '<span class="qc-shield'+(value.length>=3?' qc-shield-wide':'')+'" title="Beta: FPViz QC is still being tuned. Scores are experimental."><span class="qc-shield-number">'+esc(value)+'</span><span class="qc-beta">beta</span></span>';
}
function syncRecordingQC(rec){
 const box=$('recording-qc'),button=$('recording-qc-button'),workflow=workflows.find(w=>w.name==='FPViz');
 box.hidden=!rec;
 const result=rec&&workflow?results.find(r=>r.recordId===rec.id&&r.workflowId===workflow.id):null,q=result?.metrics?.qc;
 button.className='qc-score qc-score-large '+qcClass(q);
 button.innerHTML=qcShield(q,!!rec&&!!workflow&&!result);
 button.dataset.review=q?.review?.flags?.length?'1':'0';
 button.disabled=!q;
 button.title=!workflow?'Restore the FPViz workflow to calculate FPViz QC':q?.reason?q.reason:q?(stale?'Previous result · ':'')+'FPViz QC · FPViz workflow · click for breakdown':result?.error||'FPViz QC pending';
 button.setAttribute('aria-label',q?'FPViz QC: '+fmt(q.value,0):button.title);
 button.onclick=()=>showQC(q,workflow?.name??'FPViz');
}
function syncWorkflowQC(){
 const rec=currentRec();
 for(const b of $('workflow-list').querySelectorAll('[data-workflow-qc]')){
  const w=workflows.find(w=>w.id===b.dataset.workflowQc);if(!w)continue;
  const r=results.find(r=>r.recordId===rec?.id&&r.workflowId===w.id),q=r?.metrics?.qc;
  const unavailable=rec&&C.availability(rec,w);
  b.hidden=!rec||!!unavailable;
  b.disabled=!q;
  b.className='workflow-qc qc-score '+qcClass(q);
  b.innerHTML=qcShield(q,!r);
  b.dataset.review=q?.review?.flags?.length?'1':'0';
  b.title=q?(stale?'Previous result · ':'')+'FPViz QC · '+w.name+' · click for breakdown'+(q.review?.flags?.length?' · '+q.review.flags.length+' review flag(s)':'')+(q.reason?' · '+q.reason:''):r?.error||'FPViz QC pending';
  b.setAttribute('aria-label',q?'FPViz QC for '+w.name+': '+fmt(q.value,0)+(q.review?.flags?.length?' · suggested review':''):'FPViz QC unavailable for '+w.name);
 }
 syncRecordingQC(rec);
}
function toggleWorkflowVisibility(id){
 const w=workflows.find(w=>w.id===id);if(!w)return;
 w.selected=!w.selected;for(const current of runWorkflows)if(current.id===id)current.selected=w.selected;
 saveWorkflows();syncWorkflowVisibility();renderPlots();
}
// Compact 18-swatch palette and custom hex field, matching FEDViz.
const workflowColorShades=['#38ad86','#819ffc','#c693e1','#8b6bab','#b78332','#587b85','#78b9a4','#a9c2d8','#e2a3ac','#ddac70','#b0b5bd','#545f70','#d87878','#6eaece','#a49a68','#6379a6','#222222','#dddddd'];
let activeWorkflowColorPicker=null;
function closeWorkflowColorPicker(restoreFocus=false){
 const picker=activeWorkflowColorPicker;if(!picker)return;
 activeWorkflowColorPicker=null;picker.panel.remove();picker.anchor.setAttribute('aria-expanded','false');
 document.removeEventListener('pointerdown',picker.outside,true);document.removeEventListener('keydown',picker.escape);window.removeEventListener('resize',picker.dismiss);document.removeEventListener('scroll',picker.dismiss,true);
 if(restoreFocus&&picker.anchor.isConnected)picker.anchor.focus({preventScroll:true});
}
function openWorkflowColorPicker(anchor){
 if(activeWorkflowColorPicker){const same=activeWorkflowColorPicker.anchor===anchor;closeWorkflowColorPicker();if(same)return;}
 const w=workflows.find(w=>w.id===anchor.dataset.color);if(!w)return;
 const panel=document.createElement('div');panel.className='workflow-color-picker';panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Color for '+w.name);
 panel.innerHTML='<div class="workflow-color-palette">'+workflowColorShades.map(c=>'<button type="button" data-swatch="'+c+'" style="--swatch:'+c+'" aria-label="'+c+'" title="'+c+'" aria-pressed="'+(c===w.color)+'" '+(c===w.color?'class="selected"':'')+'></button>').join('')+'</div><form class="workflow-color-custom"><label>Hex <input aria-label="Custom hex color" value="'+esc(w.color)+'" maxlength="7" pattern="#?[0-9a-fA-F]{6}" required></label><button type="submit">Apply</button></form>';
 document.body.append(panel);anchor.setAttribute('aria-expanded','true');
 const r=anchor.getBoundingClientRect(),width=panel.offsetWidth,height=panel.offsetHeight;
 panel.style.left=Math.max(6,Math.min(r.left,innerWidth-width-6))+'px';panel.style.top=Math.max(6,Math.min(r.bottom+5,innerHeight-height-6))+'px';
 const outside=e=>{if(!panel.contains(e.target)&&!anchor.contains(e.target))closeWorkflowColorPicker();},escape=e=>{if(e.key==='Escape'){e.preventDefault();closeWorkflowColorPicker(true);}},dismiss=()=>closeWorkflowColorPicker();
 function apply(c){const value=colorValue(c,null);if(!value)return;setWorkflowColor(w.id,value);closeWorkflowColorPicker(true);}
 activeWorkflowColorPicker={panel,anchor,outside,escape,dismiss};document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape);window.addEventListener('resize',dismiss);document.addEventListener('scroll',dismiss,true);
 panel.querySelectorAll('[data-swatch]').forEach(b=>b.onclick=()=>apply(b.dataset.swatch));
 panel.querySelector('form').onsubmit=e=>{e.preventDefault();let c=panel.querySelector('input').value.trim();apply(c.startsWith('#')?c:'#'+c);};
 (panel.querySelector('.selected')||panel.querySelector('[data-swatch]'))?.focus({preventScroll:true});
}
function setWorkflowColor(id,color){
 const w=workflows.find(w=>w.id===id);if(!w)return;
 w.color=colorValue(color,w.color);
 for(const button of $('workflow-list').querySelectorAll('[data-color]'))if(button.dataset.color===id)button.style.setProperty('--swatch',w.color);
 for(const current of runWorkflows)if(current.id===id)current.color=w.color;
 saveWorkflows();renderPlots();
}
function validate(){let errs=[];for(const w of workflows)try{C.validateWorkflow(w)}catch(e){errs.push(w.name+': '+e.message);}const el=$('workflow-validation');el.textContent=errs.length?errs.join(' · '):[migrationNotice,editNotice].filter(Boolean).join(' · ');el.style.color=errs.length?'var(--danger)':'';el.hidden=!el.textContent;}
function renameWorkflow(button){
 const w=workflows.find(v=>v.id===button.dataset.edit);if(!w)return;
 const input=document.createElement('input');input.value=w.name;input.maxLength=60;input.setAttribute('aria-label','Workflow name');input.className='workflow-rename';button.replaceWith(input);let cancelled=false;
 input.onkeydown=e=>{if(e.key==='Escape'){cancelled=true;input.blur()}else if(e.key==='Enter')input.blur()};
 input.onblur=()=>{if(!cancelled)w.name=input.value.trim()||'Untitled';renderWorkflows();if(!cancelled)changed()};input.focus();input.select();
}
$('new-workflow').onclick=()=>{const w={...C.preset('Double + OLS'),steps:C.editorSteps(C.preset('Double + OLS').steps),name:'Workflow '+(workflows.length+1),id:uid(),selected:true,color:palette.find(c=>!workflows.some(w=>w.color===c))??palette[workflows.length%palette.length]};workflows.push(w);active=w.id;renderWorkflows();changed()};
$('duplicate-workflow').onclick=()=>{const w={...clone(wf()),id:uid(),name:wf().name+' copy',color:palette[workflows.length%palette.length],selected:true};workflows.push(w);active=w.id;renderWorkflows();changed()};
$('delete-workflow').onclick=()=>{if(workflows.length>1){workflows=workflows.filter(w=>w.id!==active);active=workflows[0].id;renderWorkflows();changed()}};
$('restore-defaults').onclick=()=>{
 const previous=workflows.slice(),used=new Set();
 workflows=presetNames.map((name,i)=>{const existing=previous.find(w=>w.name===name&&!used.has(w.id));if(existing)used.add(existing.id);const preset=make(name,i);if(existing)preset.id=existing.id;return preset;});
 workflows.push(...previous.filter(w=>!used.has(w.id)&&!isRetiredDefault(w)).map(w=>({...w,selected:false})));
 active=workflows[1].id;editNotice='';
 setWindowValue($('window'),60);$('play-speed').value='20';$('time-slider').value=0;
 pausePlayback();setPeakThreshold(defaultPeakThreshold);refreshTransientResults();renderWorkflows();renderPlots();changed();
};
function download(name,data,type='text/plain'){const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export-workflow').onclick=()=>download('FPX-workflows.json',JSON.stringify({format:'FPX',version:C.VERSION,workflows},null,2),'application/json');
$('import-workflow').onclick=()=>$('workflow-file').click();$('workflow-file').onchange=async()=>{try{const x=JSON.parse(await $('workflow-file').files[0].text()),arr=Array.isArray(x)?x:x.workflows||[x];if(!arr.length||arr.length>32)throw Error('Import 1–32 workflows');const imported=migrateWorkflows(arr,'Imported').map((w,i)=>({name:canonicalWorkflowName(w.name).slice(0,60),steps:C.editorSteps(w.steps),id:uid(),selected:w.selected!==false,color:colorValue(w.color,palette[(workflows.length+i)%palette.length])}));workflows.push(...imported);active=imported[0].id;renderWorkflows();changed();status('Imported '+imported.length+' workflows.','ok');}catch(e){status('Workflow import: '+e.message,'error')}finally{$('workflow-file').value='';}};
const sampleCount=10;
let entryMode='explore',fileMode='explore',syntheticMode='explore';
let batchRecords=[],batchIndex=0,batchRates=new Map(),batchErrors=[],ratingIndex=-1,rateStageFraction=0;
const rateCards=new Map();
let rateReportBusy=false;
let loadEpoch=0,nextSample=1+Math.floor(Math.random()*sampleCount);
const sampleCache=new Map();
for(const button of document.querySelectorAll('[data-format-help]'))button.onclick=()=>{if(!$('format-dialog').open)$('format-dialog').showModal();};
$('format-close').onclick=()=>$('format-dialog').close();
$('format-feedback').onclick=()=>{$('format-dialog').close();$('kl-feedback-open').click();};
function loadStatus(message='',error=false){for(const id of ['landing-read-progress','sidebar-read-progress'])$(id).hidden=true;for(const id of ['load-status','landing-status']){const el=$(id);el.textContent=message;el.hidden=!message;el.style.color=error?'var(--danger)':'';}}
function showReadProgress(info,mode='explore'){
 const landing=$('landing-read-progress'),card=$(mode==='rate'?'rate-drop':'explore-drop').closest('.landing-choice');
 if(landing.parentElement!==card)card.append(landing);
 for(const id of ['load-status','landing-status'])$(id).hidden=true;
 for(const id of ['landing-read-progress','sidebar-read-progress']){
  const wrap=$(id),bar=wrap.querySelector('progress'),label=wrap.querySelector('span');wrap.hidden=false;bar.max=1;
  if(Number.isFinite(info?.fraction)){bar.value=Math.max(0,Math.min(1,info.fraction));label.textContent=info.phase==='Opening'?'Opening '+info.done+'/'+info.total+' files':info.phase+' · '+Math.round(bar.value*100)+'%';bar.setAttribute('aria-valuetext',info.phase+' '+Math.floor(info.done)+' of '+info.total);}
  else{bar.removeAttribute('value');label.textContent=info?.phase==='Scanning'?'Scanning… '+info.found+' files · '+info.folders+' folders':'Scanning folder…';bar.setAttribute('aria-valuetext',label.textContent||'Finding recording files');}
 }
}
function setRecording(r,mode='explore',keepBatch=false){
 if(!keepBatch){rateCards.clear();$('rate-results').replaceChildren();batchRecords=r?[{...r,id:uid(),selected:true}]:[];batchIndex=0;batchRates=new Map();batchErrors=[];ratingIndex=-1;}
 entryMode=r?mode:'explore';rateStageFraction=0;
 if(r){r=batchRecords[batchIndex]||{...r,id:uid(),selected:true};records=[r]}else records=[];
 pausePlayback();if($('window').selectedOptions[0]?.dataset.custom)setWindowValue($('window'),60);$('time-slider').value=0;stopPending();committedKey=null;results=[];baseResults=[];runRecords=[];runWorkflows=[];runCfg=null;cache.clear();markStale(false);
 renderRecords();renderWorkflows();renderPlots();syncMetricExports();validate();
 if(r&&entryMode==='rate'){$('rate-result-heading').focus({preventScroll:true});rateNext();}else queueComparison();
}
function syncRateActions(){
 const single=batchRecords.length===1,source=batchRecords[0]?.source;
 $('rate-batch-tools').hidden=batchRecords.length<2;
 const button=$('rate-another');button.hidden=!single;
 $('rate-explore').hidden=!single;
 button.title=source==='synthetic'?'Generate and rate another synthetic trace':source==='KravitzLab example'?'Rate the next real example':'Choose another recording to rate';
}
function exploreRatedRecording(index){
 const rec=batchRecords[index];if(entryMode!=='rate'||!rec)return;
 ++loadEpoch;batchIndex=index;setRecording(rec,'explore',true);
}
$('rate-explore').onclick=()=>{if(batchRecords.length===1)exploreRatedRecording(0);};
$('rate-another').onclick=async()=>{
 const button=$('rate-another');
 if(entryMode!=='rate'||batchRecords.length!==1||button.disabled)return;
 const source=batchRecords[0].source;
 if(source==='synthetic'){loadSynthetic('rate');return;}
 if(source==='KravitzLab example'){
  button.disabled=true;button.textContent='Loading…';
  try{await loadExample('rate');}
  finally{button.disabled=false;button.textContent='Rate another';}
 }else returnToStart();
};
function renderRate(){
 if(entryMode!=='rate'||!batchRecords.length)return;
 const list=$('rate-results'),ids=batchRecords.map(r=>r.id);updateRateProgress();syncRateActions();
 $('rate-report').disabled=rateReportBusy||batchRates.size!==batchRecords.length;
 $('rate-sort').disabled=batchRecords.length<2;

 const imp=$('rate-import-status');imp.hidden=!batchErrors.length;imp.textContent=batchErrors.length?'Skipped '+batchErrors.length+' file(s). '+batchErrors[0]:'';imp.title=batchErrors.join('\n');
 list.classList.toggle('single',batchRecords.length===1);
 if(ids.length!==rateCards.size||ids.some(id=>!rateCards.has(id))){
  rateCards.clear();list.replaceChildren();
  batchRecords.forEach((rec,index)=>{
   const card=document.createElement('article');card.className='rate-card';card.innerHTML=
    '<div class="rate-card-heading"><div><h3>'+esc(rec.name)+'</h3><p class="hint">'+esc(duration(rec.t.at(-1)-rec.t[0])+' · '+fmt(rec.rate,1)+' Hz')+'</p></div>'+(batchRecords.length>1?'<button type="button" class="rate-explore-link rate-explore-button">Explore this recording</button>':'')+'</div>'+
    '<div class="rate-trace"><canvas id="rate-chart-'+index+'" class="rate-chart" aria-label="'+(rec.t.at(-1)-rec.t[0]<300?'Full processed recording':'First five minutes of processed recording')+'"></canvas></div>'+
    '<div class="rate-score"><button type="button" class="qc-score qc-score-large unscored" aria-haspopup="dialog" aria-controls="recording-qc-dialog"></button><button type="button" class="rate-why-score" aria-haspopup="dialog" aria-controls="recording-qc-dialog" hidden>Why this score?</button><p class="rate-review" hidden></p><p class="rate-error" hidden></p></div>';
   const node={card,chart:card.querySelector('canvas'),button:card.querySelector('.qc-score'),why:card.querySelector('.rate-why-score'),review:card.querySelector('.rate-review'),error:card.querySelector('.rate-error'),lastPhase:null,lastResult:null,lastSize:null,start:rec.t[0],drag:null,frame:0};
   const explore=card.querySelector('.rate-explore-button');if(explore)explore.onclick=()=>exploreRatedRecording(index);
   rateCards.set(rec.id,node);list.append(card);bindRatePan(rec,node);
  });
 }
 const ordered=FPXRateReport.order(batchRecords,batchRates,$('rate-sort').value);
 ordered.forEach((rec,i)=>{const card=rateCards.get(rec.id).card;if(list.children[i]!==card)list.insertBefore(card,list.children[i]??null);});
 batchRecords.forEach((rec,index)=>{
  const node=rateCards.get(rec.id),result=batchRates.get(rec.id),q=result?.qc,phase=result?'done':ratingIndex===index?'rating':'waiting';
  const error=result?.error||q?.reason||'',flags=q?.review?.flags??[];
  const changed=node.lastPhase!==phase||node.lastResult!==result;
  if(changed){
   const button=node.button;button.className='qc-score qc-score-large '+qcClass(q);button.innerHTML=qcShield(q,!result);button.disabled=!q;
   button.dataset.review=flags.length?'1':'0';button.title=q?'FPViz QC for the whole recording · click for breakdown':result?'FPViz QC unavailable':'FPViz QC pending';
   button.setAttribute('aria-label',q?'FPViz QC: '+fmt(q.value,0)+' out of 100':result?'FPViz QC unavailable':phase==='rating'?'Calculating FPViz QC':'Waiting for QC');
   const showDetails=()=>showQC(q,'FPViz');
   button.onclick=showDetails;node.why.hidden=!q;node.why.textContent=Number.isFinite(q?.value)?'Why this score?':'Why unavailable?';node.why.onclick=showDetails;
   node.review.hidden=!flags.length;node.review.textContent=flags.map(f=>f.label).join(' · ');
   node.error.hidden=!error;node.error.textContent=error;node.error.style.color=q?.reason&&!rec.x?'var(--muted)':'';node.lastPhase=phase;node.lastResult=result;
  }
  const rect=node.chart.getBoundingClientRect(),size=[Math.round(rect.width),Math.round(rect.height),devicePixelRatio,document.documentElement.dataset.theme].join(':');
  if(changed||node.lastSize!==size){
   drawRateCard(rec,node,result,phase);node.lastSize=size;
  }
 });
}
$('rate-sort').onchange=renderRate;
$('rate-report').onclick=async()=>{
 if(rateReportBusy||batchRecords.length<2||batchRates.size!==batchRecords.length)return;
 const button=$('rate-report'),sort=$('rate-sort'),ordered=FPXRateReport.order(batchRecords,batchRates,sort.value),label=sort.selectedOptions[0].textContent;
 rateReportBusy=true;button.disabled=true;
 try{const rows=ordered.map(rec=>FPXRateReport.row(rec,batchRates.get(rec.id),batchRecords.indexOf(rec),rateCards.get(rec.id)?.start));const report=await FPVizReport.build(rows,label,batchRecords.length,(i,n)=>{button.textContent='Preparing '+i+' / '+n+'…';});download('FPViz_QC_report.pdf',report,'application/pdf');}
 catch(error){button.title='Report failed: '+error.message;alert('Could not create report: '+error.message);}
 finally{rateReportBusy=false;button.textContent='Download Report';button.disabled=!batchRecords.length||batchRates.size!==batchRecords.length;}
};
function rateWindow(rec,start){
 const first=rec.t[0],last=rec.t.at(-1),span=Math.min(300,last-first),lo=Math.max(first,Math.min(last-span,start));return {lo,hi:Math.max(lo+1,Math.min(last,lo+span)),span};
}
function drawRateCard(rec,node,result=batchRates.get(rec.id),phase=node.lastPhase){
 const preview=result?.preview,window=rateWindow(rec,node.start);node.start=window.lo;
 const canPan=!!preview&&rec.t.at(-1)-rec.t[0]>300;
 node.chart.classList.toggle('pannable',canPan);node.chart.tabIndex=canPan?0:-1;
 node.chart.title=canPan?'Swipe, drag or two-finger scroll horizontally · arrow keys move by one minute':'Full processed recording';
 node.chart.setAttribute('aria-label',(canPan?'Processed trace, drag to scroll, ':'Processed trace, ')+duration(window.lo)+' to '+duration(window.hi));
 chart(node.chart.id,preview?[{x:rec.t,y:preview.y,color:'#38ad86',width:1.15}]:[],{lo:window.lo,hi:window.hi,yBounds:preview?.bounds??undefined,yLabel:preview?.units??'Z',xLabel:'Time (min)',xUnit:60,xTicks:5,empty:result?'Processed trace unavailable':phase==='rating'?'Processing recording…':'Waiting for processing…'});
}
function bindRatePan(rec,node){
 const c=node.chart,canPan=()=>!!batchRates.get(rec.id)?.preview&&rec.t.at(-1)-rec.t[0]>300;
 const move=start=>{node.start=rateWindow(rec,start).lo;if(!node.frame)node.frame=requestAnimationFrame(()=>{node.frame=0;if(entryMode==='rate'&&rateCards.get(rec.id)===node)drawRateCard(rec,node);});};
 c.onpointerdown=e=>{if(!canPan()||e.button!==0||e.isPrimary===false)return;node.drag={id:e.pointerId,x:e.clientX,start:node.start,width:Math.max(1,c.getBoundingClientRect().width-72)};c.setPointerCapture(e.pointerId);c.classList.add('panning');};
 c.onpointermove=e=>{const d=node.drag;if(!d||d.id!==e.pointerId)return;move(d.start-(e.clientX-d.x)*300/d.width);};
 const end=e=>{if(node.drag?.id!==e.pointerId)return;node.drag=null;c.classList.remove('panning');if(c.hasPointerCapture(e.pointerId))c.releasePointerCapture(e.pointerId);};
 c.onpointerup=end;c.onpointercancel=end;c.onlostpointercapture=()=>{node.drag=null;c.classList.remove('panning');};
 c.addEventListener('wheel',e=>{
  if(!canPan()||e.ctrlKey||e.metaKey||node.drag)return;
  const dx=e.shiftKey?(e.deltaX||e.deltaY):e.deltaX;if(!dx||(!e.shiftKey&&Math.abs(dx)<=Math.abs(e.deltaY)))return;
  const width=Math.max(1,c.getBoundingClientRect().width-72),scale=e.deltaMode===1?16:e.deltaMode===2?width:1,next=rateWindow(rec,node.start+dx*scale*300/width).lo;
  e.preventDefault();move(next);
 },{passive:false});
 c.onkeydown=e=>{if(!canPan())return;let start=node.start;if(e.key==='ArrowLeft')start-=60;else if(e.key==='ArrowRight')start+=60;else if(e.key==='Home')start=rec.t[0];else if(e.key==='End')start=rec.t.at(-1)-300;else return;e.preventDefault();move(start);};
}
function renderBatchNavigation(){
 const many=batchRecords.length>1;
 $('explore-batch-nav').hidden=!many;
 $('explore-batch-count').textContent=(batchIndex+1)+' / '+batchRecords.length+' recordings';
 $('explore-batch-prev').disabled=batchIndex<=0;
 $('explore-batch-next').disabled=batchIndex>=batchRecords.length-1;
}
function selectBatch(index){
 if(index<0||index>=batchRecords.length||index===batchIndex)return;
 batchIndex=index;setRecording(batchRecords[index],'explore',true);
}
$('explore-batch-prev').onclick=()=>selectBatch(batchIndex-1);
$('explore-batch-next').onclick=()=>selectBatch(batchIndex+1);
function updateRateProgress(){
 const total=batchRecords.length,completed=batchRates.size,bar=$('rate-batch-progress'),wrap=$('rate-progress-wrap');
 wrap.hidden=entryMode!=='rate'||total<2||completed>=total;
 if(entryMode!=='rate'||total<2)return;
 bar.max=total;bar.value=Math.min(total,completed+Math.max(0,Math.min(1,rateStageFraction)));
 $('rate-progress-count').textContent=completed>=total?'All '+total+' recordings rated':'Rating '+Math.min(total,completed+1)+' of '+total+'…';
 bar.setAttribute('aria-valuetext',completed+' of '+total+' recordings processed');
}
function rateNext(){
 if(entryMode!=='rate')return;
 const index=batchRecords.findIndex(rec=>!batchRates.has(rec.id));
 if(index<0){ratingIndex=-1;renderRate();const failed=[...batchRates.values()].filter(r=>r.error||r.qc?.reason).length;status('Rated '+batchRecords.length+' recording'+(batchRecords.length===1?'':'s')+(failed?' · '+failed+' QC unavailable':''),failed?'warn':'ok');return;}
 ratingIndex=index;rateStageFraction=0;renderRate();startRating(batchRecords[index]);
}
function startRating(rec){
 const started=performance.now();busy=true;status('Rating '+(ratingIndex+1)+' of '+batchRecords.length+'…','updating','Processing with standard FPViz settings.');
 const settle=(result)=>{stopPending();rateStageFraction=0;batchRates.set(rec.id,result);if(!result.error)FPXAnalytics.analyzed(rec);renderRate();if(batchRecords.length>1)rateNext();else if(result.error)status('QC unavailable','error',result.error);else{const elapsed=Math.round(performance.now()-started);status('Updated · '+(elapsed<1000?elapsed+' ms':(elapsed/1000).toFixed(2)+' s'),result.qc?.reason?'warn':'ok');}};
 const fail=message=>settle({error:message});
 try{
  const current=new Worker('assets/worker.js?v='+C.VERSION);worker=current;
  current.onmessage=({data})=>{
   if(worker!==current||entryMode!=='rate')return;
   if(data.type==='progress'){setProcessingProgress(data.doneUnits,data.totalUnits);if(data.totalUnits>0){rateStageFraction=Math.max(rateStageFraction,Math.min(1,data.doneUnits/data.totalUnits));updateRateProgress();}return;}
   if(data.type==='rated')settle(data);
   else if(data.type==='rating-error')fail(data.error);
  };
  current.onerror=e=>{if(worker===current)fail(e.message||'Worker failed');};
  current.postMessage({mode:'rate',record:rec});
 }catch(e){fail(e.message);}
}
function qcRawSpectrum(review){
 const d=review?.spectrum;if(!d?.frequency?.length)return '';
 const pts=d.frequency.map((f,i)=>[f,d.power[i]]).filter(([f,p])=>f>=.1&&f<=5&&Number.isFinite(p));if(pts.length<2)return '';
 const L=32,R=310,T=12,B=86,x=f=>L+Math.log(f/.1)/Math.log(50)*(R-L);
 const lo=Math.floor(Math.min(...pts.map(p=>p[1]))/10)*10,hi=Math.ceil(Math.max(...pts.map(p=>p[1]))/10)*10,y=v=>B-(v-lo)/Math.max(10,hi-lo)*(B-T),split=x(d.cutoff),end=x(pts.at(-1)[0]);
 const ticks=[.1,1,2,5].map(f=>'<text x="'+x(f)+'" y="100" text-anchor="middle">'+f+'</text>').join('');
 return '<svg viewBox="0 0 320 112" role="img" aria-label="Raw power spectrum; above 2 Hz shaded red. Diagnostic only." style="width:100%;max-width:480px;color:var(--muted);font-size:9px;fill:currentColor"><rect x="'+Math.max(L,split)+'" y="'+T+'" width="'+Math.max(0,end-split)+'" height="'+(B-T)+'" fill="var(--danger)" opacity=".30"/><path d="M'+L+' '+T+'V'+B+'H'+R+'" stroke="currentColor" fill="none" opacity=".6"/><path d="M'+split+' '+T+'V'+B+'" stroke="currentColor" stroke-dasharray="3 3"/><polyline points="'+pts.map(([f,p])=>x(f).toFixed(2)+','+y(p).toFixed(2)).join(' ')+'" stroke="var(--accent)" fill="none" stroke-width="1.4"/><text x="26" y="'+(T+4)+'" text-anchor="end">'+hi+'</text><text x="26" y="'+B+'" text-anchor="end">'+lo+'</text>'+ticks+'<text x="310" y="110" text-anchor="end">Hz (log)</text><text x="32" y="9">Power (dB/Hz)</text></svg>';
}
// Explain the actual scoring terms, not speculative biological/artifact causes.
function qcDeductionRows(c,f){
 if(!Number.isFinite(c?.points)||!Number.isFinite(c?.max))return [];
 const lost=Math.max(0,c.max-c.points);
 if(c.key==='peak_quality'&&Number.isFinite(f?.excess)){
  const strength=c.max*Math.max(0,Math.min(1,f.excess/6));
  const strengthLoss=Math.min(lost,Math.max(0,c.max-strength)),shapeLoss=Math.max(0,lost-strengthLoss);
  const rows=[];
  if(strengthLoss>=.05)rows.push({loss:strengthLoss,text:'Upward peaks exceed downward dips by '+fmt(f.excess,1)+'× background noise (full points: ≥6×).'});
  if(shapeLoss>=.05)rows.push({loss:shapeLoss,text:Number.isFinite(f.ratio)?'Fall time is '+fmt(f.ratio,2)+'× rise time (full points: ≥1.2×).':'Too few measurable peaks to assess rise and fall.'});
  if(!rows.length)rows.push({loss:0,text:'Upward peaks stand out from noise and fall more slowly than they rise.'});
  return rows;
 }
 if(c.key==='reference_overlap'&&Number.isFinite(c.raw)){
  const r=Math.abs(c.raw);
  return [{loss:lost,text:lost>=.05?'Processed signal still correlates with UV (|r| = '+fmt(r,2)+'; full points: ≤0.05).':'Little remaining correlation with UV (|r| = '+fmt(r,2)+').'}];
 }
 return [{loss:lost,text:lost>=.05?'Deduction in '+c.name+'.':'No points deducted.'}];
}
function showQC(q,name){
 if(!q)return;
 $('recording-qc-title').textContent='FPViz QC · '+name;
 const f=q.features;
 const details=(q.components||[]).map(c=>{
  const rows=qcDeductionRows(c,f);
  const explanations=rows.map(r=>'<div class="qc-deduction"><span class="'+(r.loss>=.05?'qc-loss':'qc-full')+'">'+(r.loss>=.05?'−'+fmt(r.loss,1)+' pts':'No loss')+'</span><span>'+esc(r.text)+'</span></div>').join('');
  const n=c.key==='reference_overlap'?'Reference overlap (UV)':c.name;
  return '<div class="tech-factor"><span>'+esc(n)+'</span><strong>'+fmt(c.points,1)+' / '+c.max+'</strong><div class="tech-bar"><i style="width:'+Math.max(0,Math.min(100,100*(c.points??0)/c.max)).toFixed(2)+'%"></i></div><div class="qc-deductions">'+explanations+'</div></div>';
 }).join('');
 const peakDetails=f?'<h3>Peak quality calculation</h3><p class="hint">Positive excursion: '+fmt(f.positive,5)+' · negative: '+fmt(f.negative,5)+' · quiet-pair noise: '+fmt(f.noise,5)+' (input-equivalent fluorescence units). Positive excess: '+fmt(f.excess,2)+' × quiet noise. Decay / rise: '+fmt(f.ratio,2)+' ('+f.shapeCount+' timed peaks). '+f.k+' ranked excursions per direction.</p>':'';
 const reference=(q.components||[]).find(c=>c.key==='reference_overlap');
 const refDetails=Number.isFinite(reference?.raw)?'<h3>Reference overlap calculation</h3><p class="hint">Pearson r = '+fmt(reference.raw,3)+' between detrended processed fluorescence and detrended raw reference, resampled to 5 Hz. The score uses |r|, not the debleached raw-channel scatter plot.</p>':'';
 const review=q.review, flags=review?.flags??[];
 const warning=flags.length?'<h3>Suggested review · not scored</h3>'+flags.map(flag=>'<p class="hint" style="color:var(--warn)">⚠ '+esc(flag.label)+' · '+esc(flag.detail)+(Number.isFinite(flag.time)?' · '+Math.floor(flag.time/60)+':'+String(Math.floor(flag.time%60)).padStart(2,'0'):'')+'</p>').join(''):'';
 const spectrum=review&&Number.isFinite(review.highFraction)?'<h3>Raw high-frequency power</h3><p class="hint">'+fmt(100*review.highFraction,1)+'% at or above '+fmt(review.cutoff,2)+' Hz · '+fmt(100*review.highThreshold,1)+'% flags review; no points.</p>'+qcRawSpectrum(review):'';
 const integrity=(q.warnings??[]).map(w=>'<p class="hint">'+esc(w)+'</p>').join('');
 const technical=peakDetails||refDetails||spectrum||integrity?'<details class="qc-technical"><summary>Technical details</summary>'+peakDetails+refDetails+spectrum+integrity+'</details>':'';
 const total=Number.isFinite(q.value)?'<span class="qc-total-loss">'+fmt(Math.max(0,100-q.value),1)+' points deducted</span>':'';
 $('recording-qc-detail').innerHTML='<div class="tech-total"><span class="qc-score qc-score-large '+qcClass(q)+'">'+qcShield(q)+'</span><span> / 100</span>'+total+'</div>'+(q.reason?'<p class="tech-reason">'+esc(q.reason)+'</p>':'')+details+warning+technical;
 $('recording-qc-explanation').textContent='QC favors upward, fast-rise/slow-fall peaks. Quiet, sustained or negative-going biology may score poorly. Review flags do not deduct points. This is not an exclusion threshold.';
 $('recording-qc-dialog').showModal();
}
function showLoadControls(open){
 $('load-controls').hidden=!open;const button=$('change-recording');button.setAttribute('aria-expanded',String(open));button.textContent=open?'Hide':'Change';
 document.querySelector('.dataset-panel').classList.toggle('load-collapsed',!open);
}
$('change-recording').onclick=()=>showLoadControls($('load-controls').hidden);
$('repeat-recording').onclick=()=>{const r=currentRec();if(r?.source==='KravitzLab example')$('sample').click();else if(r?.source==='synthetic')$('synthetic').click();};
function renderRecords(){
 const r=currentRec(),el=$('recording-info');el.hidden=!r;document.body.classList.toggle('awaiting-recording',!r);document.body.classList.toggle('rating-recording',!!r&&entryMode==='rate');document.body.classList.toggle('rating-batch',!!r&&entryMode==='rate'&&batchRecords.length>1);$('landing').hidden=!!r;$('rate-panel').hidden=!r||entryMode!=='rate';$('change-recording').hidden=!r;showLoadControls(!r);const repeat=$('repeat-recording');repeat.hidden=!r||!['KravitzLab example','synthetic'].includes(r.source);repeat.title=repeat.ariaLabel=r?.source==='synthetic'?'Generate another synthetic recording':'Load next KravitzLab example';
 $('recording-name').textContent=r?.name||'';$('recording-meta').textContent=r?duration(r.source==='synthetic'?r.config.duration:r.t.at(-1))+' · '+fmt(r.rate,1)+' Hz'+(r.timeUnit?' · '+r.timeUnit+' input':'')+' · '+Object.values(r.events).flat().length+' events'+(r.eventSource==='Events.csv'?' · Events.csv':''):'';
 el.title=r?.note||'';const warning=$('recording-import-warning');warning.hidden=!r?.importWarnings?.length;warning.textContent=r?.importWarnings?.join(' ')||'';renderBatchNavigation();updateEventTypes();
}

const returnToStart=()=>{++loadEpoch;loadStatus();setRecording(null)};
$('clear-recordings').onclick=returnToStart;$('home-brand').onclick=()=>{if(currentRec())returnToStart();};
function bindDrop(id,mode){
 const uploadZone=$(id),browse=kind=>{fileMode=mode;$(kind==='folder'?'folders':'files').click();};
 uploadZone.onclick=e=>{if(e.target.closest('[data-format-help]'))return;const button=e.target.closest('[data-browse]');browse(button?.dataset.browse||'files');};
 // Match FPViz's drop event and directory traversal; only the final import differs.
 uploadZone.ondragover=event=>{
  event.preventDefault();
  uploadZone.classList.add('drag');
 };
 uploadZone.ondragleave=event=>{
  if (!uploadZone.contains(event.relatedTarget)) uploadZone.classList.remove('drag');
 };
 uploadZone.ondrop=event=>{
  event.preventDefault();
  uploadZone.classList.remove('drag');
  const token=++loadEpoch;
  // Entries must be taken while the drop event is still active.
  const roots=Array.from(event.dataTransfer.items??[]).filter(item=>item.kind==='file')
    .map(item=>item.webkitGetAsEntry?.()).filter(Boolean);
  if (!roots.some(root=>root.isDirectory)) {
   const files=Array.from(event.dataTransfer.files);
   if(files.some(file=>/\.(csv|zip|tsv|txt)$/i.test(file.name)))load(files,mode);
   else loadStatus('No recording files or folder entries exposed by this drop.',true);
   return;
  }
  showReadProgress({phase:'Scanning',found:0,folders:0},mode);
  let lastScanPaint=0,lastScanPhase='';
  I.collectEntries(roots,info=>{
   const now=Date.now();
   if(token===loadEpoch&&(info.phase!==lastScanPhase||now-lastScanPaint>=100||info.phase==='Opening'&&info.done===info.total)){
    lastScanPhase=info.phase;lastScanPaint=now;showReadProgress(info,mode);
   }
  })
    .then(({entries,skipped})=>{
     if(token!==loadEpoch)return;
     if(entries.length)load(I.folderFiles(entries),mode);
     else loadStatus('No supported recordings found in dropped folder.',true);
    })
    .catch(error=>{if(token===loadEpoch)loadStatus('Could not read the folder · '+(error.message||error),true);});
 };
}
bindDrop('drop','explore');bindDrop('rate-drop','rate');bindDrop('explore-drop','explore');
for(const id of ['files','folders'])$(id).onchange=()=>{const input=$(id),selected=Array.from(input.files||[]);input.value='';load(selected,fileMode);};
async function load(files,mode='explore'){
 if(!files.length)return;const token=++loadEpoch;showReadProgress({fraction:0,phase:'Reading',done:0,total:files.length},mode);
 try{const a=await I.importFiles(files,'auto',info=>{if(token===loadEpoch)showReadProgress(info,mode);});if(token!==loadEpoch)return;if(!a.records.length)throw Error(a.errors[0]||'No valid recording found.');
 batchRecords=a.records.map(r=>({...r,id:uid(),selected:true}));batchIndex=0;batchRates=new Map();batchErrors=a.errors;ratingIndex=-1;
 batchRecords.forEach((r,i)=>FPXAnalytics.imported(a.recordFiles[i]||files[0],r,a.recordPaths[i]));
 setRecording(batchRecords[0],mode,true);loadStatus(a.errors.length?'Skipped '+a.errors.length+' file(s). '+a.errors[0]:'');}
 catch(e){if(token===loadEpoch)loadStatus(e.message,true)}
}
async function example(n){
 if(!sampleCache.has(n))sampleCache.set(n,(async()=>{const response=await fetch('samples/mason-'+n+'.gz.b64');if(!response.ok)throw Error('Sample download failed');const s=await response.text(),b=Uint8Array.from(atob(s.trim()),x=>x.charCodeAt(0)),text=await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).text(),r=I.parseCSV(text,'KravitzLab example '+n,'s');r.source='KravitzLab example';return r})().catch(e=>{sampleCache.delete(n);throw e}));
 return sampleCache.get(n);
}
async function loadExample(mode='explore'){const token=++loadEpoch,n=nextSample;nextSample=n%sampleCount+1;loadStatus('Loading example '+n+'…');try{const r=await example(n);if(token!==loadEpoch)return;setRecording(r,mode);loadStatus()}catch(e){if(token===loadEpoch){loadStatus(e.message,true);if(entryMode==='rate'&&currentRec())status('Could not load next example','error',e.message);}}}
$('sample').onclick=()=>loadExample();
for(const b of document.querySelectorAll('[data-entry-sample]'))b.onclick=()=>loadExample(b.dataset.entrySample);
$('sample-refresh').onclick=()=>$('sample').click();
const synFields=[['duration','Duration (s)',3600,60,3600,10],['rate','Sampling (Hz)',30,5,130,1],['seed','Seed',42,1,1000000,1],['bleach','Bleaching amplitude',.65,0,2,.05],['mismatch','Bleaching mismatch',.3,0,1,.05],['motion','Motion amplitude',.035,0,.2,.005],['noise','Detector noise',.003,0,.1,.001],['degrade','Progressive degradation',.3,0,.8,.05],['coupling','Cue-motion coupling',.5,0,2,.1],['biologicalDecline','True biological decline',0,0,.9,.05]];
let synConfig=Object.fromEntries(synFields.map(([k,l,v])=>[k,v]));
$('synthetic-fields').innerHTML=synFields.map(([k,l,v,min,max,step])=>'<label>'+l+'<input id="syn-'+k+'" type="number" value="'+v+'" min="'+min+'" max="'+max+'" step="'+step+'"></label>').join('');
function generateSynthetic(p,mode='explore'){try{const r=C.synthetic(p,p.seed);++loadEpoch;synConfig={...p};setRecording(r,mode);loadStatus();return true}catch(e){loadStatus(e.message,true);return false}}
function loadSynthetic(mode='explore'){
 let seed;do{seed=1+Math.floor(Math.random()*1000000);}while(seed===synConfig.seed);
 generateSynthetic({...C.randomSyntheticConfig(seed),rate:30},mode);
}
$('synthetic').onclick=()=>loadSynthetic();
for(const b of document.querySelectorAll('[data-entry-synthetic]'))b.onclick=()=>loadSynthetic(b.dataset.entrySynthetic);
function openSyntheticSettings(mode='explore'){syntheticMode=mode;for(const [k] of synFields)$('syn-'+k).value=synConfig[k];$('synthetic-error').textContent='';$('synthetic-dialog').showModal()}
$('synthetic-settings').onclick=()=>openSyntheticSettings();
for(const b of document.querySelectorAll('[data-entry-settings]'))b.onclick=()=>openSyntheticSettings(b.dataset.entrySettings);
$('generate').onclick=()=>{const p={};for(const [k,l] of synFields){const el=$('syn-'+k);if(!validNumber(el)){ $('synthetic-error').textContent='Invalid '+l;return;}p[k]=el.valueAsNumber;}if(![p.rate,p.seed].every(Number.isInteger)){$('synthetic-error').textContent='Rate and seed must be integers';return;}if(generateSynthetic(p,syntheticMode))$('synthetic-dialog').close();else $('synthetic-error').textContent=$('load-status').textContent;};
function validNumber(el){const n=el.valueAsNumber;return Number.isFinite(n)&&(!el.min||n>=Number(el.min))&&(!el.max||n<=Number(el.max));}
const getCfg=()=>({pre:3,post:5,prominence:defaultPeakThreshold,exclude:5});
let runCfg=null,refreshTimer=null,activePlan=null,committedKey=null,stale=false;
let cache=new Map();
const pairKey=(r,w,cfg)=>JSON.stringify([r.id,w.id,w.steps,cfg]);
function getPlan(){
 const selectedRecords=records,selectedWorkflows=clone(workflows);
 if(!selectedRecords.length||!selectedWorkflows.length)return null;
 if(Array.from($('workflow-editor').querySelectorAll('.step:not(.disabled) input[type=number]:not(:disabled)')).some(el=>!validNumber(el)))throw Error('Enter a valid processing parameter');
 selectedWorkflows.forEach(C.validateWorkflow);
 const cfg=getCfg(),key=JSON.stringify([selectedRecords.map(r=>r.id),selectedWorkflows.map(({color,selected,...w})=>w),cfg]);
 return {records:selectedRecords,workflows:selectedWorkflows,cfg,key};
}
function stopPending(){clearTimeout(refreshTimer);refreshTimer=null;worker?.terminate();worker=null;activePlan=null;busy=false;resetProgress();}
function markStale(on){stale=on;syncWorkflowQC();for(const id of ['export-metrics','export-session'])if(on)$(id).disabled=true;}
function queueComparison(force=false,immediate=false){
 if(entryMode==='rate')return;
 let plan;
 try{plan=getPlan();}catch(e){stopPending();markStale(true);status(e.message+' · previous results shown if available.','warn');validate();return;}
 if(!plan){stopPending();committedKey=null;results=[];baseResults=[];runRecords=[];runWorkflows=[];runCfg=null;cache=new Map([...cache].filter(([,v])=>workflows.some(w=>w.id===v.workflowId)));markStale(false);renderPlots();syncMetricExports();validate();status(records.length?'Show a workflow to compare.':'Choose an example or drop a recording.');return;}
 if(!force&&(plan.key===activePlan?.key||(plan.key===committedKey&&!activePlan&&!refreshTimer&&!stale)))return;
 stopPending();markStale(true);
 if(plan.key===committedKey&&!force){markStale(false);renderPlots();syncMetricExports();reportComplete(0,0);return;}
 status('Updating…','updating',results.length?'Updating comparison; previous results shown.':'Calculating comparison.');
 if(immediate)startComparison(plan,force);else refreshTimer=setTimeout(()=>startComparison(plan,force),force?0:350);
}
function reportComplete(reused,elapsed){
 const skipped=results.filter(r=>r.skipped).length,failed=results.filter(r=>r.error&&!r.skipped).length,warnings=results.filter(r=>r.metrics?.warning.length).length,ms=Math.max(0,Math.round(elapsed)),time=ms<1000?ms+' ms':(ms/1000).toFixed(2)+' s';
 const detail='Completed '+(results.length-failed-skipped)+' successful runs · '+skipped+' unavailable · '+failed+' failed · '+warnings+' with warnings'+(reused?' · '+reused+' reused':'')+' · '+time;
 status('Updated · '+time+(failed?' · '+failed+' failed':'')+(warnings?' · '+warnings+' warnings':''),failed||warnings?'warn':'ok',detail);
 Object.assign($('status').dataset,{runs:String(results.length-failed-skipped),failed:String(failed),reused:String(reused),elapsedMs:String(ms)});
}
function startComparison(plan,force=false){
 const started=performance.now();refreshTimer=null;activePlan=plan;busy=true;
 const next=new Map(),jobs=[];
 for(const r of plan.records)for(const w of plan.workflows){const key=pairKey(r,w,plan.cfg),value=force?null:cache.get(key);const unavailable=C.availability(r,w);if(unavailable)next.set(key,{recordId:r.id,workflowId:w.id,error:unavailable,skipped:true});else if(value&&!value.error)next.set(key,value);else jobs.push({recordId:r.id,workflowId:w.id,key});}
 const reused=[...next.values()].filter(r=>!r.skipped).length;
 function complete(){
  if(activePlan!==plan)return;
  stopPending();cache=next;runCfg=plan.cfg;runRecords=plan.records;runWorkflows=plan.workflows.map(w=>({...w,color:workflows.find(v=>v.id===w.id)?.color??w.color,selected:workflows.find(v=>v.id===w.id)?.selected??w.selected}));
  baseResults=plan.records.flatMap(r=>plan.workflows.map(w=>next.get(pairKey(r,w,plan.cfg))).filter(Boolean));refreshTransientResults();committedKey=plan.key;markStale(false);validate();renderPlots();syncMetricExports();const successful=new Set(results.filter(r=>!r.error).map(r=>r.recordId));for(const rec of plan.records)if(successful.has(rec.id))FPXAnalytics.analyzed(rec);reportComplete(reused,performance.now()-started);
 }
 function fail(message){if(activePlan!==plan)return;stopPending();markStale(true);validate();status(message+' · previous results retained.','error');}
 if(!jobs.length){complete();return;}
 try{
  const byPair=new Map(jobs.map(j=>[j.recordId+'|'+j.workflowId,j.key]));
  const current=new Worker('assets/worker.js?v='+C.VERSION);worker=current;
  status('Updating…','updating','Updating '+jobs.length+' runs · '+reused+' unchanged.');
  current.onmessage=({data})=>{if(worker!==current||activePlan!==plan)return;if(data.type==='result'){const key=byPair.get(data.recordId+'|'+data.workflowId);if(key)next.set(key,data);status('Updating…','updating','Updating '+data.done+' / '+data.total+' · '+reused+' unchanged.');}else if(data.type==='progress')setProcessingProgress(data.doneUnits,data.totalUnits);else if(data.type==='complete')complete();};
  current.onerror=e=>fail('Worker failed: '+e.message);
  const recIds=new Set(jobs.map(j=>j.recordId)),wfIds=new Set(jobs.map(j=>j.workflowId));
  current.postMessage({records:plan.records.filter(r=>recIds.has(r.id)),workflows:plan.workflows.filter(w=>wfIds.has(w.id)),cfg:plan.cfg,jobs:jobs.map(({recordId,workflowId})=>({recordId,workflowId}))});
 }catch(e){fail(e.message);}
}
const currentRec=()=>records[0],ok=()=>results.filter(r=>!r.error),workflowBy=id=>runWorkflows.find(w=>w.id===id),recordBy=id=>runRecords.find(r=>r.id===id);
function updateEventTypes(){
 const selector=$('event-type'),old=selector.value,r=currentRec(),locked=r?.source==='KravitzLab example';
 const keys=locked?['pulse100']:Object.keys(r?.events||{});
 selector.innerHTML=keys.map(k=>'<option>'+esc(k)+'</option>').join('');
 selector.hidden=locked;selector.disabled=locked;
 if(locked)selector.value='pulse100';else if(keys.includes(old))selector.value=old;
}
let playbackFrame=0,playing=false,playClock=0,lastDraw=0,playPosition=0;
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
$('event-type').onchange=renderPlots;$('window').onchange=()=>setProcessedView(Number($('time-slider').value),$('window').value);$('time-slider').oninput=()=>{if(playing){playPosition=Number($('time-slider').value);playClock=performance.now();}renderTraces();};
function bound(x,v,upper=false){let a=0,b=x.length;while(a<b){const m=(a+b)>>1;if(x[m]<v||(upper&&x[m]===v))a=m+1;else b=m;}return a;}
// One shared gutter controls both trace plots and their hit testing.
const traceRightPadding=()=>parseFloat(getComputedStyle($('trace-chart')).getPropertyValue('--trace-right-gutter'))||136;
// One thin row per visible workflow, above (not over) the signal.
const peakRasterHeight=n=>n?5*n+5:0;
function chart(id,series,opt={}){
 const c=$(id),rect=c.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2),w=Math.max(id==='threshold-chart'?110:id==='evoked-auc-chart'?145:180,rect.width),h=Math.max(90,rect.height);
 c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);const ctx=c.getContext('2d');ctx.scale(dpr,dpr);
 const css=getComputedStyle(document.documentElement),color=k=>css.getPropertyValue(k).trim();
 ctx.fillStyle=color('--bg');ctx.fillRect(0,0,w,h);ctx.font='10px system-ui';ctx.fillStyle=color('--muted');
 const s=series.filter(a=>a.x?.length&&a.y?.length);
 if(!s.length){delete c._plot;if(id==='trace-chart'){delete c.dataset.yMin;delete c.dataset.yMax;}ctx.textAlign='center';ctx.fillText(opt.empty||'Results update automatically',w/2,h/2);return;}
 const lo=opt.lo??Math.min(...s.map(a=>a.x[0])),hi=opt.hi??Math.max(...s.map(a=>a.x.at(-1)));
 const primary=s.filter(a=>!a.aux),aux=s.filter(a=>a.aux),dual=primary.length>0&&aux.length>0,split=dual&&opt.splitChannels;
 const raster=opt.showPeaks?peakRasterHeight(primary.length):0;
 const left=opt.leftPadding??58,right=w-(opt.rightPadding??(dual?43:14)),top=(opt.topPadding??8)+raster,bottom=h-(h<125?27:32);
 function limits(arr){let min=Infinity,max=-Infinity;for(const a of arr)for(let i=bound(a.x,lo),end=bound(a.x,hi,true);i<end;i++)if(Number.isFinite(a.y[i])){min=Math.min(min,a.y[i]);max=Math.max(max,a.y[i]);}
  if(!Number.isFinite(min))return null;if(opt.zeroLine){min=Math.min(min,0);max=Math.max(max,0)}const pad=(max-min||Math.max(Math.abs(max)*.01,1e-9))*(split?.025:.08);return [min-pad,max+pad];}
 const bounds=opt.yBounds??limits(primary.length?primary:aux),rawBounds=dual?limits(aux):bounds;if(!bounds||!rawBounds||right<=left){delete c._plot;return;}
 const yAxis=opt.yAxis??C.niceAxis(...bounds,split?2:Math.max(2,Math.min(6,Math.floor((bottom-top)/29))),opt.expandY??!split);
 const rawAxis=dual?C.niceAxis(...rawBounds,split?2:3,!split):yAxis;
 const xUnit=opt.xUnit??1,xAxis=C.niceAxis(lo/xUnit,hi/xUnit,opt.xTicks??Math.max(3,Math.min(6,Math.floor((right-left)/80))));
 const lim=[yAxis.lo,yAxis.hi],rawLim=[rawAxis.lo,rawAxis.hi];
 const X=x=>left+(x-lo)/Math.max(hi-lo,1e-9)*(right-left);
 // Raw channels each retain their own AU axis, with a fixed upper/lower band.
 const middle=(top+bottom)/2;
 function Y(y,l=lim){
  const a=split&&l===rawLim?middle+0.5:top,b=split&&l===lim?middle-0.5:bottom;
  return b-(y-l[0])/Math.max(l[1]-l[0],1e-15)*(b-a);
 }
 c._plot={left,right,top,bottom,lo,hi};
 if(id==='trace-chart'){c.dataset.yMin=String(yAxis.lo);c.dataset.yMax=String(yAxis.hi);}
 const numLabel=(v,step)=>{if(Math.abs(v)<step*1e-8)v=0;if(v!==0&&(Math.abs(v)>=1e5||Math.abs(v)<1e-3))return v.toExponential(1).replace('.0e','e').replace('e+','e');const d=Math.max(0,Math.min(10,Math.ceil(-Math.log10(step))+1));return Number(v.toFixed(d)).toString();};
 ctx.strokeStyle=color('--grid');ctx.lineWidth=.6;ctx.textAlign='right';ctx.textBaseline='middle';
 for(const a of yAxis.ticks){const b=Y(a);ctx.beginPath();ctx.moveTo(left,b);ctx.lineTo(right,b);ctx.stroke();ctx.fillStyle=split?primary[0].color:color('--muted');if(!opt.hideYTicks)ctx.fillText(numLabel(a,yAxis.step),left-4,b);}
 if(dual){ctx.textAlign='left';ctx.globalAlpha=split?1:.72;ctx.fillStyle=split?aux[0].color:color('--muted');for(const a of rawAxis.ticks){const b=Y(a,rawLim);if(split){ctx.beginPath();ctx.moveTo(left,b);ctx.lineTo(right,b);ctx.stroke();}ctx.fillText(numLabel(a,rawAxis.step),right+4,b);}ctx.globalAlpha=1;}
 ctx.fillStyle=color('--muted');ctx.textAlign='center';ctx.textBaseline='top';for(const a of opt.categories??opt.xValues??xAxis.ticks){const b=X(opt.categories?a.x:a*xUnit);ctx.beginPath();ctx.moveTo(b,top);ctx.lineTo(b,bottom);ctx.stroke();let label=opt.categories?a.label:numLabel(a,xAxis.step);if(opt.fitCategoryLabels&&opt.categories){const maxWidth=(right-left)/Math.max(1,opt.categories.length)-7;while(label.length>2&&ctx.measureText(label).width>maxWidth)label=label.endsWith('…')?label.slice(0,-2)+'…':label.slice(0,-1)+'…';ctx.fillStyle=a.color||color('--muted');}ctx.fillText(label,b,bottom+4);}
 ctx.fillStyle=color('--muted');ctx.textAlign='center';ctx.textBaseline='middle';
 if(opt.yLabel){ctx.save();ctx.fillStyle=split?primary[0].color:color('--muted');const labelX=split?Math.max(9,left-15-Math.max(0,...yAxis.ticks.map(v=>ctx.measureText(numLabel(v,yAxis.step)).width))):9;ctx.translate(labelX,(top+bottom)/2);ctx.rotate(-Math.PI/2);ctx.fillText(opt.yLabel,0,0);ctx.restore();}
 if(split&&opt.rightYLabel){ctx.save();ctx.fillStyle=aux[0].color;const labelX=Math.min(w-9,right+12+Math.max(0,...rawAxis.ticks.map(v=>ctx.measureText(numLabel(v,rawAxis.step)).width)));ctx.translate(labelX,(top+bottom)/2);ctx.rotate(Math.PI/2);ctx.fillText(opt.rightYLabel,0,0);ctx.restore();}
 if(opt.xLabel)ctx.fillText(opt.xLabel,(left+right)/2,h-6);
 if(opt.event&&lo<=0&&hi>=0){ctx.strokeStyle=color('--muted');ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(X(0),top);ctx.lineTo(X(0),bottom);ctx.stroke();ctx.setLineDash([]);}
 ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
 if(opt.zeroLine){ctx.strokeStyle=color('--muted');ctx.globalAlpha=.55;ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(left,Y(0));ctx.lineTo(right,Y(0));ctx.stroke();ctx.setLineDash([]);ctx.globalAlpha=1;}
 // Draw events behind traces; nearby events collapse to a single pixel to avoid overdraw.
 for(const active of [false,true]){const seen=new Set();ctx.strokeStyle=active?color('--warn'):color('--muted');ctx.fillStyle=ctx.strokeStyle;ctx.globalAlpha=active?.65:.25;ctx.lineWidth=.8;
  for(const marker of opt.markers||[]){if(marker.active!==active||marker.t<lo||marker.t>hi)continue;const x=X(marker.t),pixel=Math.round(x);if(seen.has(pixel))continue;seen.add(pixel);ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,bottom);ctx.stroke();ctx.beginPath();ctx.moveTo(x-3,top);ctx.lineTo(x+3,top);ctx.lineTo(x,top+5);ctx.fill();}
 }
 // Raw channels are faint and use their own AU axis; they never determine the processed scale.
 for(const a of [...aux,...primary]){ctx.globalAlpha=a.alpha??1;ctx.strokeStyle=a.color;ctx.lineWidth=a.width||1.25;ctx.beginPath();let started=false;const first=bound(a.x,lo),count=bound(a.x,hi,true),step=a.points?1:Math.max(1,Math.floor((count-first)/Math.max(1,(right-left)*2)));for(let i=first;i<count;i+=step){if(a.x[i]<lo||a.x[i]>hi||!Number.isFinite(a.y[i]))continue;let minv=a.y[i],maxv=a.y[i],mi=i,ma=i;for(let j=i+1;j<Math.min(count,i+step)&&a.x[j]<=hi;j++){if(a.y[j]<minv){minv=a.y[j];mi=j}if(a.y[j]>maxv){maxv=a.y[j];ma=j}}for(const j of mi===ma?[mi]:[mi,ma].sort((a,b)=>a-b)){const xx=X(a.x[j]),yy=Y(a.y[j],a.aux?rawLim:lim);if(started)ctx.lineTo(xx,yy);else{ctx.moveTo(xx,yy);started=true;}}}if(!a.scatterOnly)ctx.stroke();if(a.points){ctx.fillStyle=a.color;ctx.globalAlpha=a.pointAlpha??1;ctx.beginPath();for(let i=first;i<count;i++){if(!Number.isFinite(a.y[i]))continue;const xx=X(a.x[i]),yy=Y(a.y[i]);if(opt.hitPoints)opt.hitPoints.push({x:xx,y:yy,time:a.eventTimes?.[i]??a.x[i]*60});ctx.moveTo(xx+2.5,yy);ctx.arc(xx,yy,2.5,0,2*Math.PI);}ctx.fill();}if(a.meanMarker){const x=X(a.meanMarker.x),y=Y(a.meanMarker.y),half=Math.min(15,(right-left)/Math.max(primary.length,1)*.25);ctx.globalAlpha=1;ctx.lineCap='round';ctx.strokeStyle=color('--bg');ctx.lineWidth=6;ctx.beginPath();ctx.moveTo(x-half,y);ctx.lineTo(x+half,y);ctx.stroke();ctx.strokeStyle=a.color;ctx.lineWidth=3;ctx.stroke();ctx.lineCap='butt';}}
 if(opt.overlay){ctx.globalAlpha=1;opt.overlay({ctx,X,Y,left,right,top,bottom,color});}
 ctx.restore();
 if(opt.inset){ctx.globalAlpha=1;opt.inset({ctx,X,Y,left,right,top,bottom,w,h,color,yAxis});}
 // Raster uses exactly the detected peak indices used for the metrics.
 // At overview zoom, several peaks may occupy the same screen pixel; draw
 // one tick per pixel per workflow, never merge between workflows.
 if(raster){
  ctx.save();ctx.font='10px system-ui';ctx.textBaseline='middle';ctx.textAlign='right';ctx.fillStyle=color('--muted');
  ctx.fillText('Peaks',left-5,8+(raster-5)/2);
  ctx.beginPath();ctx.rect(left,8,right-left,raster-5);ctx.clip();
  primary.forEach((a,row)=>{
   const indices=a.peaks||[],first=bound(a.x,lo),end=bound(a.x,hi,true),y=8+row*5;
   ctx.strokeStyle=a.color;ctx.globalAlpha=.85;ctx.lineWidth=1;ctx.beginPath();let prev=-Infinity;
   for(let j=bound(indices,first);j<indices.length&&indices[j]<end;j++){
    const i=indices[j];if(!Number.isFinite(a.x[i]))continue;
    const pixel=Math.min(Math.floor(right)-1,Math.max(Math.ceil(left),Math.floor(X(a.x[i]))));if(pixel===prev)continue;prev=pixel;
    ctx.moveTo(pixel+.5,y);ctx.lineTo(pixel+.5,y+3);
   }
   ctx.stroke();
  });
  ctx.restore();
 }
 if(opt.endLabels){
  const labels=primary.filter(a=>a.endLabel).map(a=>({a,anchor:Y(a.y.at(-1)),y:Y(a.y.at(-1))})).sort((a,b)=>a.y-b.y);
  const min=top+5,max=bottom-5,gap=Math.min(13,(max-min)/Math.max(1,labels.length-1));
  for(let i=0;i<labels.length;i++)labels[i].y=Math.max(min,Math.min(max,labels[i].y),i?labels[i-1].y+gap:min);
  if(labels.length&&labels.at(-1).y>max){labels.at(-1).y=max;for(let i=labels.length-2;i>=0;i--)labels[i].y=Math.min(labels[i].y,labels[i+1].y-gap);}
  ctx.font='10px system-ui';ctx.textBaseline='middle';ctx.textAlign='left';ctx.lineWidth=.7;
  for(const {a,anchor,y} of labels){const x=X(a.x.at(-1));ctx.strokeStyle=a.color;ctx.fillStyle=a.color;ctx.beginPath();ctx.moveTo(x+4,anchor);ctx.lineTo(right+3,y);ctx.stroke();ctx.fillText(a.endLabel,right+5,y);}
 }
 if(opt.channelLabels){
  // Direct channel labels replace the heading and separate legend.
  ctx.font='10px system-ui';ctx.textBaseline='middle';ctx.textAlign='left';
  const labels=primary.map(a=>({a,y:Y(a.y[0])})).filter(l=>Number.isFinite(l.y)).sort((a,b)=>a.y-b.y);
  const min=top+7,max=bottom-7,gap=16;
  labels.forEach((l,i)=>{l.y=Math.max(min,Math.min(max,l.y+(i===0?-17:17)));if(i)l.y=Math.max(l.y,labels[i-1].y+gap);});
  if(labels.length&&labels.at(-1).y>max){const shift=labels.at(-1).y-max;labels.forEach(l=>l.y-=shift);}
  ctx.lineJoin='round';ctx.lineWidth=3;ctx.strokeStyle=color('--bg');
  for(const {a,y} of labels){ctx.fillStyle=a.color;ctx.strokeText(a.name,left+9,y);ctx.fillText(a.name,left+9,y);}
 }
}
const workflowTraceAlpha=.70;
function curves(list,field,kind){const rr=[];for(const w of runWorkflows){const q=list.filter(a=>a.workflowId===w.id).map(a=>field==='event'?a.metrics.event[kind]:a.metrics.peaks).filter(a=>a&&(field==='event'?a.curve:a.shape));if(!q.length)continue;const units=new Set(field==='event'?['Z']:list.filter(a=>a.workflowId===w.id).map(a=>a.metrics.units));const arr=q[0].rel.map((_,i)=>q.reduce((s,a)=>s+(field==='event'?a.curve[i]:a.shape[i]),0)/q.length);rr.push({x:q[0].rel,y:arr,color:w.color,alpha:workflowTraceAlpha,name:w.name,units:[...units].join('/')});}return rr;}
const normalizedCache=new WeakMap(),traceDisplayCache=new WeakMap();
function fixedTraceScale(series){
 const stats=series.map(({y})=>{if(!traceDisplayCache.has(y))traceDisplayCache.set(y,C.traceDisplayStats(y));return traceDisplayCache.get(y);}).filter(Boolean);
 if(!stats.length)return {};
 const lo=Math.min(...stats.map(s=>s.lo)),hi=Math.max(...stats.map(s=>s.hi)),pad=(hi-lo||Math.max(Math.abs(lo)*.01,1e-9))*.08;
 return {yBounds:[lo-pad,hi+pad],anchorY:C.mean(stats.map(s=>s.center))};
}
const visibleRuns=list=>list.filter(r=>workflows.some(w=>w.id===r.workflowId&&w.selected));
const differentZScales=list=>new Set(list.filter(r=>r.metrics?.units==='Z').map(r=>runWorkflows.find(w=>w.id===r.workflowId)?.steps.find(s=>s.type==='z'&&s.enabled)?.params.mode??'percentile')).size>1;
function renderLegend(legend){
 const key=JSON.stringify(legend.map(w=>[w.id,w.name,w.color]));
 if(key!==legendKey){
  legendKey=key;$('legend').innerHTML=legend.map(w=>'<button type="button" data-trace="'+esc(w.id)+'" aria-label="Show or hide '+esc(w.name)+'"><i style="background:'+esc(w.color)+'"></i>'+esc(w.name)+'</button>').join('');
 }
 for(const b of $('legend').querySelectorAll('[data-trace]')){
  const visible=!!workflows.find(w=>w.id===b.dataset.trace)?.selected;b.setAttribute('aria-pressed',String(visible));
  b.title=(visible?'Hide ':'Show ')+b.textContent+' in plots';
 }
}
$('legend').onclick=e=>{
 const b=e.target.closest('button[data-trace]');if(!b)return;
 toggleWorkflowVisibility(b.dataset.trace);
};
const MIN_TRACE_ZOOM=5; // manual zoom limit, not a dropdown preset
function viewRange(total,start=0,span='all'){
 total=Math.max(0,total||0);const width=span==='all'?total:Math.min(total,Math.max(MIN_TRACE_ZOOM,Number(span)||total));
 const lo=Math.max(0,Math.min(total-width,Number(start)||0));return {lo,hi:lo+width,span:width,total};
}
function setWindowValue(select,span){
 const value=span==='all'?'all':String(Math.max(MIN_TRACE_ZOOM,Math.round(Number(span)*10)/10));
 for(const option of [...select.options])if(option.dataset.custom&&option.value!==value)option.remove();
 if(![...select.options].some(o=>o.value===value)){
  const option=document.createElement('option');option.value=value;option.dataset.custom='1';option.hidden=option.disabled=Number(value)<60;option.textContent=Number(value)>=60?(Number(value)/60).toFixed(1).replace(/\.0$/,'')+' min':value+' s';select.append(option);
 }
 select.value=value;return value;
}
// Both charts share the same time window and navigation state.
function getProcessedView(){return viewRange(currentRec()?.t.at(-1)||0,$('time-slider').value,$('window').value);}
function getRawView(){return getProcessedView();}
function setRawView(start,span){setProcessedView(start,span);}
function setProcessedView(start,span){pausePlayback();if(span!=='all'&&Number(span)<MIN_TRACE_ZOOM){start=Number(start)+(Number(span)-MIN_TRACE_ZOOM)/2;span=MIN_TRACE_ZOOM;}setWindowValue($('window'),span);const v=viewRange(currentRec()?.t.at(-1)||0,start,$('window').value),slider=$('time-slider');slider.max=Math.max(0,v.total-v.span);slider.value=v.lo;renderTraces();}
function renderTraces(skipRaw=false){
 const r=currentRec(),valid=ok().filter(a=>a.recordId===r?.id),v=getProcessedView(),{lo,hi,span:win,total:maxT}=v,slider=$('time-slider');
 slider.max=Math.max(0,maxT-win);slider.value=lo;slider.disabled=!r||win>=maxT;$('play').disabled=slider.disabled;$('window').disabled=!r;$('trace-chart').tabIndex=r?0:-1;$('trace-chart').setAttribute('aria-disabled',String(!r));if($('play').disabled&&playing)pausePlayback();$('time-label').textContent=r?duration(lo)+' – '+duration(hi):'';
 const cachedIds=new Set([...cache.values()].filter(a=>a.recordId===r?.id&&!a.error).map(a=>a.workflowId));const legend=r?workflows.filter(w=>cachedIds.has(w.id)||valid.some(a=>a.workflowId===w.id)):[];
 if(!skipRaw)renderRaw();
 const kind=$('event-type').value,markers=r?Object.entries(r.events).flatMap(([k,ts])=>ts.map(t=>({t,active:k===kind}))):[];
 renderLegend(legend);
 // Keep raster ordering consistent with the visible legend even after reordering workflows.
 const order=new Map(legend.map((w,i)=>[w.id,i]));
 const visible=visibleRuns(valid).slice().sort((a,b)=>(order.get(a.workflowId)??0)-(order.get(b.workflowId)??0));
 $('trace-chart').parentElement.style.setProperty('--peak-raster-height',peakRasterHeight(visible.length)+'px');
 const units=new Set(visible.map(a=>a.out.units));const mixed=units.size>1;const normalized=out=>{if(!normalizedCache.has(out)){const m=C.mean(out.y),s=C.sd(out.y);normalizedCache.set(out,out.y.map(v=>(v-m)/Math.max(s,1e-15)));}return normalizedCache.get(out);};
 const processed=visible.map(a=>({x:r.t,y:mixed?normalized(a.out):a.out.y,color:workflowBy(a.workflowId).color,alpha:workflowTraceAlpha,peaks:a.metrics.peaks.indices}));
 chart('trace-chart',processed,{lo,hi,...(win<maxT?{expandY:false}:fixedTraceScale(processed)),markers,showPeaks:true,rightPadding:traceRightPadding(),yLabel:visible.length?(mixed||units.has('Z')?'Fluorescence (Z)':'Fluorescence ('+[...units][0]+')'):'Fluorescence (Z)',xLabel:win<60?'Time (s)':'Time (min)',xUnit:win<60?1:60,xTicks:4,empty:valid.length?'All traces hidden':r?'Results update automatically':'Load a recording'});
 const traceCanvas=$('trace-chart'),plot=traceCanvas._plot;traceCanvas.parentElement.style.setProperty('--trace-legend-center',plot?(plot.top+plot.bottom)/2+'px':'50%');traceCanvas.parentElement.style.setProperty('--trace-legend-height',plot?Math.max(24,plot.bottom-plot.top)+'px':'100%');
 if(!skipRaw)renderCorrelation(r,v);
 $('trace-chart').title='Drag a box to zoom in time. Swipe or scroll to pan. Double-click to show the full recording. Colored ticks above the signal mark detected spontaneous transients, one row per visible method in legend order. Overlapping ticks may merge at overview zoom. Y axis auto-scales to all visible traces when zoomed or panned. Full recording uses the 0.1st–99.9th percentiles with padding; extreme values may be clipped visually only.'+(mixed?' Mixed workflow units are standardized for display only.':'')+(differentZScales(visible)?' Z scales differ: baseline Z vs zero-relative RMS (Null-Z).':'');
}
// Post-event max on each trial, in the very same pre-event Z units
// as the mean waveform. Swarm X positions are categorical, not event latencies.
function trialMeanPeak(event){
 const peaks=(event?.trials??[]).map(t=>t.peak).filter(Number.isFinite);
 return peaks.length?C.mean(peaks):null;
}
function trialPeakSD(event){
 const peaks=(event?.trials??[]).map(t=>t.peak).filter(Number.isFinite);
 if(peaks.length<2)return null;
 const mean=C.mean(peaks);return Math.sqrt(peaks.reduce((sum,v)=>sum+(v-mean)**2,0)/(peaks.length-1));
}
// Independent amplitudes use a common fraction of the plot height below zero.
function waveformBounds(series){
 let lo=0,hi=0,seen=false;
 for(const s of series)for(const v of s.y)if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);seen=true;}
 if(!seen)return null;
 const pad=Math.max(.08,(hi-lo)*.055);return [lo-pad,hi+pad];
}
function summaryBounds(rows){
 if(!rows.length)return null;
 let lo=0,hi=0;
 for(const {center,lower,upper} of rows)for(const v of [center,lower,upper])if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}
 if(lo===hi){lo=-.5;hi=.5;}
 const range=hi-lo;return [lo-range*.04,hi+range*.20];
}
function alignedZeroBounds(bounds,fraction){
 const [lo,hi]=bounds??[-1,1],f=Math.max(.05,Math.min(.95,fraction)),span=Math.max(-lo/f,hi/(1-f),1e-6);
 return [-f*span,(1-f)*span];
}
function trialSummaryRows(list,kind){
 return runWorkflows.map(w=>({w,event:list.find(a=>a.workflowId===w.id)?.metrics.event[kind]})).map(({w,event})=>{const center=trialMeanPeak(event),sd=trialPeakSD(event);return {w,center,sd,lower:sd===null?null:center-sd,upper:sd===null?null:center+sd,n:(event?.trials??[]).filter(t=>Number.isFinite(t.peak)).length};}).filter(r=>Number.isFinite(r.center));
}
function commonOutcomeZero(list,kind){
 const prom=list.map(({metrics:{peaks:p}})=>({center:p.prom,lower:p.promQ1,upper:p.promQ3})).filter(p=>Number.isFinite(p.center));
 const ranges=[waveformBounds(curves(list,'peak')),waveformBounds(curves(list,'event',kind)),summaryBounds(prom),summaryBounds(trialSummaryRows(list,kind))].filter(Boolean);
 const f=ranges.map(([lo,hi])=>-lo/(hi-lo));
 return f.length?Math.max(.05,Math.min(.95,(Math.min(...f)+Math.max(...f))/2)):.2;
}
// A categorical summary strip sits outside the waveform's time axes.
function outcomePadding(id,count){
 const w=Math.max(180,$(id).getBoundingClientRect().width);
 return count?Math.min(Math.max(112,40+count*20),Math.max(88,w*.43)):14;
}
function drawOutcomeSummary({ctx,right,top,bottom,w,h,color},rows,title,unit,zeroFraction=.2){
 if(!rows.length)return;
 const sl=right+10,sr=w-31,gap=(sr-sl)/rows.length;
 if(gap<=0)return;
 const [lo,hi]=alignedZeroBounds(summaryBounds(rows),zeroFraction),range=hi-lo;
 const Y=v=>bottom-(v-lo)/range*(bottom-top);
 const target=range*.32,power=10**Math.floor(Math.log10(target)),scale=([5,2,1].find(k=>k*power<=target)??1)*power;
 ctx.save();ctx.globalAlpha=1;
 ctx.strokeStyle=color('--muted');ctx.lineWidth=.8;ctx.globalAlpha=.65;ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(sl,Y(0));ctx.lineTo(sr,Y(0));ctx.stroke();ctx.setLineDash([]);ctx.globalAlpha=1;
 ctx.font='10px system-ui';const maxWidth=Math.max(1,...rows.map(r=>ctx.measureText(r.center.toFixed(1)).width)),labelFont=Math.max(7,Math.min(10,Math.floor(10*(gap-1)/maxWidth)));
 const sx=w-13,anchor=hi>=scale?0:-scale,barBottom=Y(anchor),barTop=Y(anchor+scale);
 ctx.strokeStyle=color('--muted');ctx.lineWidth=1.1;ctx.beginPath();ctx.moveTo(sx,barTop);ctx.lineTo(sx,barBottom);ctx.moveTo(sx-2,barTop);ctx.lineTo(sx+2,barTop);ctx.moveTo(sx-2,barBottom);ctx.lineTo(sx+2,barBottom);ctx.stroke();
 ctx.fillStyle=color('--muted');ctx.font='9px system-ui';ctx.textBaseline='bottom';ctx.textAlign='right';ctx.fillText(Number(scale.toPrecision(2))+' '+unit,w-2,barTop-2);
 rows.forEach(({w,center,lower,upper},i)=>{
  const x=sl+(i+.5)*gap,y=Y(center);ctx.strokeStyle=w.color;ctx.fillStyle=w.color;ctx.lineWidth=2;ctx.lineCap='round';
  if(Number.isFinite(lower)&&Number.isFinite(upper)){ctx.globalAlpha=.8;ctx.beginPath();ctx.moveTo(x,Y(lower));ctx.lineTo(x,Y(upper));ctx.stroke();}
  ctx.globalAlpha=1;ctx.beginPath();ctx.arc(x,y,Math.min(3.5,Math.max(2,gap*.25)),0,Math.PI*2);ctx.fill();ctx.strokeStyle=color('--bg');ctx.lineWidth=.7;ctx.stroke();
  ctx.fillStyle=w.color;ctx.font=labelFont+'px system-ui';ctx.textAlign='center';ctx.textBaseline='bottom';ctx.fillText(center.toFixed(1),x,Y(Number.isFinite(upper)?Math.max(center,upper):center)-3);
 });
 // Keep the caption just above zero unless a marker, error line or value label
 // intersects it. If so, choose the closest clear position below zero.
 ctx.font='10px system-ui';const cx=(sl+sr)/2+4,half=ctx.measureText(title).width/2,captionHeight=12;
 const hits=(yTop,yBottom)=>rows.some(({center,lower,upper},i)=>{
  const x=sl+(i+.5)*gap,radius=Math.min(3.5,Math.max(2,gap*.25))+1;
  const intersects=(x0,x1,y0,y1)=>x0<=cx+half+2&&x1>=cx-half-2&&y0<=yBottom+2&&y1>=yTop-2;
  if(intersects(x-radius,x+radius,Y(center)-radius,Y(center)+radius))return true;
  if(Number.isFinite(lower)&&Number.isFinite(upper)&&intersects(x-2,x+2,Math.min(Y(lower),Y(upper)),Math.max(Y(lower),Y(upper))))return true;
  ctx.font=labelFont+'px system-ui';const valueHalf=ctx.measureText(center.toFixed(1)).width/2,valueBottom=Y(Number.isFinite(upper)?Math.max(center,upper):center)-3;
  return intersects(x-valueHalf,x+valueHalf,valueBottom-labelFont-2,valueBottom);
 });
 let captionBottom=Y(0)-4;
 if(hits(captionBottom-captionHeight,captionBottom)){
  captionBottom=Y(0)+4+captionHeight;
  while(captionBottom<h-5&&hits(captionBottom-captionHeight,captionBottom))captionBottom++;
  captionBottom=Math.min(captionBottom,h-5);
 }
 ctx.font='10px system-ui';ctx.fillStyle=color('--muted');ctx.textAlign='center';ctx.textBaseline='bottom';ctx.fillText(title,cx,captionBottom);
 ctx.restore();
}
function renderEvoked(list,kind,zeroFraction=.2){
 const ev=curves(list,'event',kind),rows=trialSummaryRows(list,kind);
 const bounds=alignedZeroBounds(waveformBounds(ev),zeroFraction);
 chart('event-chart',ev,{event:true,yLabel:'Fluorescence (Z)',xLabel:'Time (s)',yBounds:bounds,expandY:false,rightPadding:outcomePadding('event-chart',rows.length),topPadding:8,zeroLine:true,empty:'No aligned events with valid baselines',inset:args=>drawOutcomeSummary(args,rows,'Evoked max','Z',zeroFraction)});
 const post=runCfg?.post??5,pre=runCfg?.pre??3;
 $('event-chart').setAttribute('aria-label','Mean event-aligned response and mean individual post-event maximum with sample standard deviation in pre-event Z units. '+rows.map(({w,center,sd,n})=>w.name+': '+n+' trials, mean peak '+fmt(center)+' Z, SD '+fmt(sd)).join('; '));
 $('event-chart').title='Mean event-aligned Z response uses the main Y axis. Separate summary: dot = arithmetic mean of individual trial maxima from 0 to '+post+' s; vertical line = ±1 sample SD (omitted for fewer than two trials). Its own Z scale bar is at the right edge. Each trial uses its own '+pre+' s pre-event baseline.';
}
function renderRecordingMetrics(){
 syncWorkflowQC();
 const kind=$('event-type').value,rows=runWorkflows.map(w=>({w,r:results.find(a=>a.workflowId===w.id&&a.recordId===currentRec()?.id)})).filter(a=>a.r);
 const expanded=$('expanded-metrics');
 if(!rows.length){expanded.innerHTML='';if($('metrics-dialog').open)$('metrics-dialog').close();return;}
 const pair=(a,b,d=2)=>fmt(a,d)+' / '+fmt(b,d);
 const labels=[
  ['Peaks (n / min⁻¹)','Spontaneous transient count and rate outside event exclusion windows.',m=>fmt(m?.peaks?.count,0)+' / '+fmt(m?.peaks?.rate)],
  ['Prom. (SD)','Median spontaneous peak prominence in whole-trace SD.',m=>fmt(m?.peaks?.prom)],
  ['Rise / fall (s)','Half-height to peak / peak to half-height of the mean spontaneous transient.',m=>pair(m?.peaks?.rise,m?.peaks?.fall)],
  ['Evoked peak (Z; n)','Peak of the mean pre-event Z-scored response (valid event count).',m=>fmt(m?.event[kind]?.peak)+' ('+fmt(m?.event[kind]?.n,0)+')'],
  ['Evoked AUC (Z·s)','Mean signed area from stimulus onset to the end of the post-event window (pre-event Z × seconds).',m=>fmt(m?.event[kind]?.meanAUC)],
  ['Evoked effect','Mean early response divided by between-trial SD.',m=>fmt(m?.event[kind]?.effect)],
  ['Early / late (Z)','Mean event response in the first / last half of trials, in pre-event Z units.',m=>pair(m?.event[kind]?.early,m?.event[kind]?.late)],
  ['Ref r','Correlation between processed output and original reference channel.',m=>fmt(m?.referenceR,3)]
 ];
 if(!rows.some(({r})=>r.metrics?.event[kind]))labels.splice(3,4);
 else{
  const stability=m=>m?.event[kind]?.stability;
  labels.splice(7,0,
   ['Mean trial peak (Z)','Arithmetic mean of individual post-event maximum amplitudes (the trial-peak markers).',m=>fmt(trialMeanPeak(m?.event[kind]))],
   ['Trial peak SD (Z)','Sample standard deviation of trial maximum amplitudes (the vertical error lines).',m=>fmt(trialPeakSD(m?.event[kind]))],
   ['First 5 mean trial peak (Z)','Mean peak of the first five valid events. Requires at least ten valid events.',m=>fmt(stability(m)?.first)],
   ['Last 5 mean trial peak (Z)','Mean peak of the last five valid events. Requires at least ten valid events.',m=>fmt(stability(m)?.last)],
   ['Last − first mean peak (Z)','Last five minus first five mean trial peak.',m=>fmt(stability(m)?.delta)],
   ['Evoked peak change (%)','Percentage change from first to last five mean peaks; unavailable if the initial mean is nonpositive or too small.',m=>fmt(stability(m)?.percent)]);
 }
 if(rows.some(({r})=>r.metrics?.recovery)){
  labels.push(['GT trace error','Synthetic ground-truth normalized RMS error.',m=>fmt(m?.recovery?.traceNRMSE)],
   ['GT evoked / spont. error','Median synthetic ground-truth response / spontaneous transient error.',m=>pair(m?.recovery?.evoked?.error,m?.recovery?.spontaneous?.error)],
   ['GT early / late retained','Synthetic ground-truth evoked response retained, early / late recording.',m=>pair(m?.recovery?.evoked?.early,m?.recovery?.evoked?.late)]);
 }
 const statusText=r=>r.error||r.metrics?.warning?.join('; ')||'';
 if(rows.some(({r})=>statusText(r)))labels.push(['Status','Processing warnings and errors.',(m,r)=>r.skipped?'Unavailable':r.error?'Failed':statusText(r)?'Warning':'OK','status']);
 const qcHelp='Workflow-specific FPViz QC (0–100). Click a score for its component breakdown.';
 labels.push(['FPViz QC',qcHelp,m=>fmt(m?.qc?.value,0),'workflow-qc']);
 const makeTable=items=>'<thead><tr><th scope="col" aria-label="Metric"></th>'+rows.map(({w,r})=>'<th scope="col" style="color:'+esc(w.color)+'">'+esc(w.name)+'<small>'+esc(r.metrics?.units?'('+r.metrics.units+')':'')+'</small></th>').join('')+'</tr></thead><tbody>'+items.map(([label,help,value,type])=>'<tr><th scope="row" title="'+esc(help)+'">'+esc(label)+'</th>'+rows.map(({r})=>{
  const m=r.metrics,v=value(m,r);
  if(type==='status')return '<td class="'+(r.skipped?'':r.error?'metric-error':statusText(r)?'metric-warning':'')+'" title="'+esc(statusText(r)||'OK')+'">'+esc(v)+'</td>';
  if(type==='workflow-qc')return '<td title="'+esc(qcHelp+(m?.qc?.reason?' '+m.qc.reason:''))+'">'+(m?.qc?'<button type="button" class="qc-score '+qcClass(m.qc)+'" data-review="'+(m.qc.review?.flags?.length?'1':'0')+'" data-workflow-qc="'+esc(r.workflowId)+'" aria-label="FPViz QC: '+esc(v)+'" aria-haspopup="dialog">'+qcShield(m.qc)+'</button>':esc(v))+'</td>';
  return '<td>'+esc(v)+'</td>';
 }).join('')+'</tr>').join('')+'</tbody>';
 expanded.innerHTML=makeTable(labels);

}
$('metrics-close').onclick=()=>$('metrics-dialog').close();
for(const id of ['expanded-metrics','workflow-list'])$(id).addEventListener('click',e=>{const b=e.target.closest('[data-workflow-qc]');if(b){const r=results.find(r=>r.recordId===currentRec()?.id&&r.workflowId===b.dataset.workflowQc);showQC(r?.metrics?.qc,workflowBy(r?.workflowId)?.name);}});
let correlationCache=null;
function renderCorrelation(rec,view){
 const c=$('correlation-chart'),rect=c.getBoundingClientRect(),w=Math.max(160,rect.width),h=Math.max(112,rect.height),dpr=Math.min(devicePixelRatio||1,2);
 c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);const ctx=c.getContext('2d');ctx.scale(dpr,dpr);
 const css=getComputedStyle(document.documentElement),color=k=>css.getPropertyValue(k).trim();
 ctx.fillStyle=color('--bg');ctx.fillRect(0,0,w,h);ctx.font='10px system-ui';
 const row=ok().find(a=>a.recordId===rec?.id&&a.workflowId===active),series=row?.out?.qcCorrelation,method=workflowBy(active)||wf();
 $('correlation-method').textContent=method?.name||'Reference overlap';
 $('correlation-method').title='Selected analysis workflow. Click a workflow in the left panel to compare its reference overlap.';
 if(!correlationCache||correlationCache.series!==series||correlationCache.lo!==view.lo||correlationCache.hi!==view.hi)
  correlationCache={series,lo:view.lo,hi:view.hi,data:C.overlapWindow(series,view.lo,view.hi,rec?.t?.at(-1)??0,row?.metrics?.qc)};
 const data=correlationCache.data,a=data?.after,r=fmt(a?.r,2),q=data?.qc,badge=$('correlation-score');
 $('correlation-r').textContent='r = '+r;
 $('correlation-r').title='Final processed fluorescence vs acquired UV, using FPViz QC preparation.';
 const scoreText=fmt(q?.value,0),scoreLabel=q?.reason==='Slice QC requires at least 5 minutes'?'Slice QC · ≥5 min':'Slice QC';badge.innerHTML='<span class="slice-qc-label">'+esc(scoreLabel)+'</span><span class="qc-shield'+(scoreText.length>=3?' qc-shield-wide':'')+'"><span class="qc-shield-number">'+esc(scoreText)+'</span></span>';
 const breakdown=rec&&!rec.x?'Full slice QC requires a UV/reference channel.':Number.isFinite(q?.value)?'FPViz QC for displayed slice: '+fmt(q.value,1)+' / 100. Peak quality '+fmt(q.peakPoints,1)+' / 70; reference overlap '+fmt(q.referencePoints,1)+' / 30.':q?.reason||'FPViz QC for displayed slice unavailable.';
 badge.title=breakdown+(stale?' Previous workflow result.':'');
 badge.setAttribute('aria-label',badge.title);
 const empty=!rec?'Load a recording':!rec.x?'No UV/reference channel':row?'Reference overlap unavailable':'Waiting for selected workflow…';
 const summary=a?(method?.name||'Selected workflow')+' · After all processing. Both channels use the QC 5 Hz resampling and 30-second detrending, performed over the full recording before selecting the displayed window. '+a.n.toLocaleString()+' pairs. Pearson r = '+r+'. '+breakdown+' '+(a.points.length<a.n?'Dots thinned for display; fit and r use all pairs.':'Every pair shown.')+(stale?' Previous workflow result.':''):empty;
 c.title=summary;c.setAttribute('aria-label',summary);
 if(!a){ctx.fillStyle=color('--muted');ctx.textAlign='center';ctx.fillText(empty,w/2,Math.max(58,h/2));return;}
 const left=50,right=w-13,top=33,bottom=h-30;
 const pad=(lo,hi)=>Math.max((hi-lo)*.055,Math.abs(lo)*1e-9,1e-9);
 const xp=pad(a.xmin,a.xmax),yp=pad(a.ymin,a.ymax),xa=C.niceAxis(a.xmin-xp,a.xmax+xp,w<270?3:4),ya=C.niceAxis(a.ymin-yp,a.ymax+yp,Math.max(2,Math.min(6,Math.floor((bottom-top)/40))));
 const X=x=>left+(x-xa.lo)/(xa.hi-xa.lo)*(right-left),Y=y=>bottom-(y-ya.lo)/(ya.hi-ya.lo)*(bottom-top);
 const label=(v,step)=>Math.abs(v)>=1e5||(v!==0&&Math.abs(v)<1e-3)?v.toExponential(2):Number(v.toFixed(Math.min(10,Math.max(0,Math.ceil(-Math.log10(step))+1)))).toString();
 ctx.strokeStyle=color('--grid');ctx.lineWidth=.7;ctx.fillStyle=color('--muted');ctx.textBaseline='middle';ctx.textAlign='right';
 for(const y of ya.ticks){const p=Y(y);ctx.beginPath();ctx.moveTo(left,p);ctx.lineTo(right,p);ctx.stroke();ctx.fillText(label(y,ya.step),left-5,p);}
 ctx.textAlign='center';ctx.textBaseline='top';
 for(const x of xa.ticks){const p=X(x);ctx.beginPath();ctx.moveTo(p,top);ctx.lineTo(p,bottom);ctx.stroke();ctx.fillText(label(x,xa.step),p,bottom+5);}
 ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
 ctx.fillStyle=method?.color||'#38ad86';ctx.globalAlpha=a.points.length>2000?.22:.45;
 for(const [x,y] of a.points)ctx.fillRect(X(x)-.8,Y(y)-.8,1.6,1.6);
 if(Number.isFinite(a.slope)){ctx.globalAlpha=.95;ctx.strokeStyle=color('--text');ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(X(a.xmin),Y(a.my+a.slope*(a.xmin-a.mx)));ctx.lineTo(X(a.xmax),Y(a.my+a.slope*(a.xmax-a.mx)));ctx.stroke();}
 ctx.restore();ctx.textBaseline='middle';ctx.textAlign='center';ctx.fillStyle='#659df0';ctx.fillText('UV (detrended)',(left+right)/2,h-9);
 ctx.save();ctx.fillStyle='#38ad86';ctx.translate(10,(top+bottom)/2);ctx.rotate(-Math.PI/2);ctx.fillText('F (detrended)',0,0);ctx.restore();
}
function renderRaw(){
 const r=currentRec(),kind=$('event-type').value,markers=r?Object.entries(r.events).flatMap(([k,ts])=>ts.map(t=>({t,active:k===kind}))):[],view=getRawView();
 $('raw-chart').tabIndex=r?0:-1;$('raw-chart').setAttribute('aria-disabled',String(!r));
 chart('raw-chart',r?[{x:r.t,y:r.y,color:'#38ad86',width:1,name:'Fluorescence'},...(r.x?[{x:r.t,y:r.x,color:'#659df0',width:1,name:'Isosbestic',aux:true}]:[])]:[],{lo:view.lo,hi:view.hi,markers,rightPadding:traceRightPadding(),splitChannels:true,yLabel:'Fluorescence',rightYLabel:'Isosbestic',xLabel:view.span<60?'Time (s)':'Time (min)',xUnit:view.span<60?1:60,xTicks:5,empty:'Load a recording'});
}
// A drag selects a time interval on either chart; a short click on raw still
// centers the shared time window.
const rawCanvas=$('raw-chart'),processedCanvas=$('trace-chart');
function bindPlotZoom(canvas,box,mode){
 let drag=null;
 const current=()=>mode==='raw'?getRawView():getProcessedView();
 const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
 const xFor=(d,x)=>clamp(x-d.rect.left-58,0,d.width);
 const timeFor=(d,x)=>d.view.lo+xFor(d,x)/d.width*d.view.span;
 const draw=(d,x)=>{const next=xFor(d,x),first=xFor(d,d.x);box.hidden=false;box.style.left=(58+Math.min(first,next))+'px';box.style.width=Math.abs(next-first)+'px';};
 canvas.onpointerdown=e=>{
  const rec=currentRec(),view=current(),rect=canvas.getBoundingClientRect(),width=Math.max(1,rect.width-58-traceRightPadding());
  if(!rec||!view.span||e.button!==0||!e.isPrimary||e.clientX<rect.left+58||e.clientX>rect.left+58+width||e.clientY<rect.top+8||e.clientY>rect.bottom-32)return;
  pausePlayback();drag={id:e.pointerId,recordId:rec.id,view,rect,width,x:e.clientX,touch:e.pointerType==='touch'};canvas.setPointerCapture(e.pointerId);
  if(e.pointerType==='mouse'){e.preventDefault();canvas.focus({preventScroll:true});}
 };
 canvas.onpointermove=e=>{const d=drag;if(d?.id!==e.pointerId||Math.abs(e.clientX-d.x)<4)return;if(d.touch){if(d.view.span<d.view.total)panView(mode,d.view.lo-(e.clientX-d.x)*d.view.span/d.width,true);}else draw(d,e.clientX);};
 const finish=(e,commit)=>{
  if(drag?.id!==e.pointerId)return;const d=drag;drag=null;box.hidden=true;
  if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
  if(!commit||currentRec()?.id!==d.recordId)return;
  if(d.touch){if(d.view.span<d.view.total&&Math.abs(e.clientX-d.x)>=4)panView(mode,d.view.lo-(e.clientX-d.x)*d.view.span/d.width);return;}
  if(Math.abs(xFor(d,e.clientX)-xFor(d,d.x))<5){if(mode==='raw'){const v=getProcessedView();if(v.span<v.total)setProcessedView(timeFor(d,e.clientX)-v.span/2,$('window').value);}return;}
  const x1=timeFor(d,d.x),x2=timeFor(d,e.clientX),lo=Math.min(x1,x2),span=Math.abs(x2-x1);
  if(mode==='raw')setRawView(lo,span);else setProcessedView(lo,span);
 };
 canvas.onpointerup=e=>finish(e,true);canvas.onpointercancel=e=>finish(e,false);canvas.onlostpointercapture=e=>finish(e,false);
 canvas.ondblclick=e=>{if(!currentRec())return;e.preventDefault();box.hidden=true;if(mode==='raw')setRawView(0,'all');else setProcessedView(0,'all');};
}
bindPlotZoom(rawCanvas,$('raw-zoom-box'),'raw');bindPlotZoom(processedCanvas,$('processed-zoom-box'),'processed');
let panFrame=0;
function panView(mode,position,coalesce=false){
 pausePlayback();const v=getProcessedView();$('time-slider').value=viewRange(v.total,position,v.span).lo;
 const draw=()=>{panFrame=0;renderTraces();};
 if(!coalesce){if(panFrame)cancelAnimationFrame(panFrame);draw();}else if(!panFrame)panFrame=requestAnimationFrame(draw);
}
for(const [canvas,mode] of [[rawCanvas,'raw'],[processedCanvas,'processed']])canvas.addEventListener('wheel',e=>{
 if(!currentRec()||e.ctrlKey||e.metaKey)return;
 const v=getProcessedView();if(v.span>=v.total)return;
 const rect=canvas.getBoundingClientRect(),width=Math.max(1,rect.width-58-traceRightPadding()),horizontal=Math.abs(e.deltaX)>Math.abs(e.deltaY)||e.shiftKey,d=e.deltaMode===1?16:e.deltaMode===2?rect.height:1;
 const delta=horizontal?(e.deltaX||e.deltaY)*d*v.span/width:e.deltaY*d*v.span/200,next=viewRange(v.total,v.lo+delta,v.span).lo;
 if(next===v.lo)return;e.preventDefault();panView(mode,next,true);
},{passive:false});
function plotKey(e,mode){
 if(!currentRec()||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
 const raw=getRawView();if(mode==='raw'&&raw.span>=raw.total)mode='processed';const v=mode==='raw'?raw:getProcessedView();if(v.span>=v.total)return;
 e.preventDefault();const next=e.key==='Home'?0:e.key==='End'?v.total-v.span:v.lo+(e.key==='ArrowLeft'?-1:1)*v.span*(e.shiftKey?1:.1);panView(mode,next);
}
rawCanvas.onkeydown=e=>plotKey(e,'raw');processedCanvas.onkeydown=e=>plotKey(e,'processed');
// Threshold control uses half-SD increments, 1 to 10 SD.
function setPeakThreshold(value){
 if(!Number.isFinite(value))return;
 peakThreshold=Math.max(1,Math.min(10,Math.round(value*2)/2));const slider=$('prominence-slider'),label=$('threshold-selection'),p=(10-peakThreshold)/9;
 slider.value=String(peakThreshold);slider.setAttribute('aria-valuetext',peakThreshold+' SD');label.textContent=peakThreshold+' SD';
 label.style.top='calc('+(p*100)+'% + '+(8-16*p)+'px)';
}
function refreshTransientResults(){
 if(!runCfg)return;
 const exclude=runCfg.exclude;
 results=peakThreshold===defaultPeakThreshold?baseResults.slice():baseResults.map(row=>{
  if(row.error||!row.metrics)return row;
  const rec=runRecords.find(r=>r.id===row.recordId);
  return {...row,metrics:{...row.metrics,peaks:{...C.transientMetrics(rec,row.out.y,peakThreshold,exclude,false,row.out.transientPrepared??(row.out.transientPrepared=C.prepareTransientMetrics(rec,row.out.y,exclude))),sweep:row.metrics.peaks.sweep}}};
 });
 runCfg={...runCfg,prominence:peakThreshold};
}
function spontaneousAxis(recordId,all,rows){
 let lo=0,hi=0,seen=false;
 for(const s of all)for(let i=0;i<s.x.length;i++)if(s.x[i]>=-1&&s.x[i]<=2&&Number.isFinite(s.y[i])){lo=Math.min(lo,s.y[i]);hi=Math.max(hi,s.y[i]);seen=true;}
 if(!seen)return C.niceAxis(-1,3,4);
 const pad=Math.max(.08,(hi-lo)*.055);
 return C.niceAxis(lo-pad,hi+pad,5,false);
}
const briefName=w=>w.name.replace(/\s+\d{4}$/,'');
function renderSpontaneous(list,zeroFraction=.2){
 const allRuns=ok().filter(a=>a.recordId===currentRec()?.id),series=curves(list,'peak'),all=curves(allRuns,'peak');
 const rows=runWorkflows.flatMap(w=>list.filter(r=>r.workflowId===w.id).map(r=>({w,p:r.metrics.peaks})));
 const valid=rows.filter(r=>Number.isFinite(r.p.rate));
 $('prominence-slider').disabled=!valid.length;
 const rowHeight=Math.max(220,130+rows.length*14);const transientRow=document.querySelector('.transient-row');transientRow.style.setProperty('--transient-height',rowHeight+'px');transientRow.style.setProperty('--kinetic-rows',String(rows.length));
 const rateSeries=valid.map(({w,p},i)=>({x:[i],y:[p.rate],color:w.color,scatterOnly:true}));
 const rateMax=Math.max(1,...valid.map(({p})=>p.rate));
 chart('threshold-chart',rateSeries,{lo:-.5,hi:Math.max(.5,valid.length-.5),yBounds:[0,rateMax*1.15],leftPadding:30,rightPadding:7,topPadding:13,categories:[],empty:'No peak rates',overlay:({ctx,X,Y,left,right,top,color})=>{
  const gap=(right-left)/Math.max(1,valid.length),barWidth=Math.min(28,gap*.7);
  valid.forEach(({w,p},i)=>{const x=X(i),y=Y(p.rate),bottom=Y(0);
   ctx.fillStyle=w.color;ctx.globalAlpha=.85;ctx.fillRect(x-barWidth/2,y,barWidth,Math.max(0,bottom-y));
   if(gap>=23){const label=fmt(p.rate,p.rate>=10?0:1);ctx.globalAlpha=1;ctx.font='9px system-ui';ctx.textAlign='center';ctx.textBaseline='bottom';ctx.fillStyle=w.color;ctx.fillText(label,x,Math.max(top+9,y-2));}
  });ctx.globalAlpha=1;
 }});
 $('threshold-chart').setAttribute('aria-label','Spontaneous peaks per minute at '+peakThreshold+' SD. '+valid.map(({w,p})=>w.name+': '+fmt(p.rate)+' peaks/min').join('; '));
 $('threshold-chart').title=valid.length?'Peak rate at '+peakThreshold+' SD. '+valid.map(({w,p})=>w.name+': '+fmt(p.rate)+' peaks/min').join(' · '):'No valid peak rates';
 const axis=C.niceAxis(...alignedZeroBounds(waveformBounds(all),zeroFraction),5,false);
 const prominence=rows.filter(({p})=>Number.isFinite(p.prom)).map(({w,p})=>({w,center:p.prom,lower:p.promQ1,upper:p.promQ3}));
 // The categorical prominence strip is outside the waveform's time axes.
 const plotSeries=series.length?series:prominence.length?[{x:[-1,2],y:[NaN,NaN],color:'transparent'}]:[];
 chart('peak-chart',plotSeries,{lo:-1,hi:2,yAxis:axis,yBounds:[axis.lo,axis.hi],event:true,yLabel:'Fluorescence (Z)',xLabel:'Time from peak (s)',xValues:[-1,0,1,2],rightPadding:outcomePadding('peak-chart',prominence.length),topPadding:8,zeroLine:true,empty:'No detected transients',overlay:({ctx,X,left,right,top,bottom,color})=>{
  const kinetics=rows.filter(({p})=>Number.isFinite(p.peakTime)&&(Number.isFinite(p.rise)||Number.isFinite(p.fall)));
  const mid=(top+bottom)/2,barTop=top+14,slot=Math.max(0,(mid-barTop)/Math.max(1,kinetics.length));
  const barHalf=Math.min(6,Math.max(1.6,slot*.42));ctx.font='10px system-ui';
  kinetics.forEach(({w,p},i)=>{
   const y=barTop+slot*(i+.5),x=X(p.peakTime),a=Number.isFinite(p.rise)?X(p.peakTime-p.rise):x,b=Number.isFinite(p.fall)?X(p.peakTime+p.fall):x;
   ctx.fillStyle=w.color;ctx.globalAlpha=.45;ctx.fillRect(Math.min(a,x),y-barHalf,Math.max(0,x-a),barHalf*2);ctx.globalAlpha=.25;ctx.fillRect(x,y-barHalf,Math.max(0,b-x),barHalf*2);ctx.globalAlpha=.8;ctx.fillRect(x-.65,y-barHalf,1.3,barHalf*2);
   if(i===kinetics.length-1){ctx.globalAlpha=1;ctx.fillStyle=color('--muted');ctx.textAlign='center';ctx.textBaseline='top';if(Number.isFinite(p.rise))ctx.fillText('Rise',Math.max(left+13,Math.min(x-12,(a+x)/2)),top+2);if(Number.isFinite(p.fall))ctx.fillText('Fall',Math.min(right-13,Math.max(x+12,(b+x)/2)),top+2);}
  });
 },inset:args=>drawOutcomeSummary(args,prominence,'Median Prominence','SD',zeroFraction)});
 $('peak-chart').setAttribute('aria-label','Mean transient and median prominence (SD). '+rows.map(({w,p})=>w.name+': rise '+fmt(p.rise)+' s, fall '+fmt(p.fall)+' s; median prominence '+fmt(p.prom)+' (IQR '+fmt(p.promQ1)+'–'+fmt(p.promQ3)+')').join('; '));
 $('peak-chart').title='Bars align to the peak of each mean transient: darker = half-height rise, lighter = peak to half-height fall. Median prominence markers and interquartile ranges have a separate SD scale bar. Vertical lines show the interquartile range, without caps. Their horizontal positions are categorical, not peak times. Colors match the processed trace legend.';
 $('prominence-slider').setAttribute('aria-valuetext',peakThreshold+' SD');
}
function updatePeakThreshold(){
 peakThresholdFrame=0;if(!runCfg||runCfg.prominence===peakThreshold)return;
 refreshTransientResults();renderTraces(true);renderRecordingMetrics();const list=visibleRuns(ok().filter(a=>a.recordId===currentRec()?.id)),kind=$('event-type').value,zero=commonOutcomeZero(list,kind);renderSpontaneous(list,zero);renderEvoked(list,kind,zero);
}
function choosePeakThreshold(value){setPeakThreshold(value);if(runCfg?.prominence!==peakThreshold&&!peakThresholdFrame)peakThresholdFrame=requestAnimationFrame(updatePeakThreshold);}
const prominenceSlider=$('prominence-slider');
setPeakThreshold(peakThreshold);
prominenceSlider.oninput=()=>choosePeakThreshold(Number(prominenceSlider.value));
function renderPlots(){if(entryMode==='rate'){renderRate();return;}renderTraces();const r=currentRec(),valid=ok().filter(a=>a.recordId===r?.id);
 const list=visibleRuns(valid),kind=$('event-type').value,zero=commonOutcomeZero(list,kind);renderRecordingMetrics();renderSpontaneous(list,zero);renderEvoked(list,kind,zero);
 const pre=runCfg?.pre??3,post=runCfg?.post??5,skipped=list.reduce((n,r)=>n+(r.metrics.event[kind]?.excludedBaseline??0),0);$('event-note').textContent=skipped?skipped+' trial'+(skipped===1?'':'s')+' excluded across visible workflows (invalid pre-event SD).':'';
}
function metrics(row,kind){const m=row.metrics,v=m?.event[kind],rec=m?.recovery;return [v?.n,v?.peak,v?.effect,v?.early,v?.late,m?.peaks.rate,m?.peaks.prom,m?.peaks.rise,m?.peaks.fall,m?.referenceR,rec?.traceNRMSE,rec?.evoked?.error,rec?.spontaneous?.error,rec?.evoked?.early,rec?.evoked?.late,m?.peaks.count,v?.stability?.first,v?.stability?.last,v?.stability?.delta,v?.stability?.percent,v?.meanAUC,trialMeanPeak(v),trialPeakSD(v)];}
const columns=['Events','Evoked peak (Z)','Evoked effect','Early response (Z)','Late response (Z)','Peaks/min','Prom. SD','Rise (s)','Fall (s)','Ref r','GT trace error','GT evoked error','GT spont. error','GT early retained','GT late retained','Spontaneous peaks','First 5 mean trial peak (Z)','Last 5 mean trial peak (Z)','Last − first mean trial peak (Z)','Evoked peak change (%)','Mean signed evoked AUC (Z·s)','Mean trial peak (Z)','Trial peak SD (Z)'];
function syncMetricExports(){['export-metrics','export-session'].forEach(id=>$(id).disabled=stale||!results.length);}
const csvVal=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
function metricsCSV(){const kind=$('event-type').value;return [['Recording','Workflow','Units','Event type','Evoked normalization','Evoked baseline (s)','Evoked excluded baseline trials','Prominence threshold (SD)',...columns,'FPViz QC','Review flags','Status'],...results.map(r=>[recordBy(r.recordId)?.name,workflowBy(r.workflowId)?.name,r.metrics?.units,kind,r.metrics?.event[kind]?.normalization,r.metrics?.event[kind]?.baselineSeconds,r.metrics?.event[kind]?.excludedBaseline,runCfg?.prominence,...metrics(r,kind),r.metrics?.qc?.value,r.metrics?.qc?.review?.flags?.map(f=>f.label+' — '+f.detail).join('; '),r.error||r.metrics?.warning.join('; ')||'OK'])].map(r=>r.map(csvVal).join(',')).join('\n');}
$('export-metrics').onclick=()=>download('FPX-benchmark.csv',metricsCSV(),'text/csv');
$('export-session').onclick=()=>download('FPX-comparison.json',JSON.stringify({format:'FPX comparison',version:C.VERSION,workflows:runWorkflows,settings:runCfg,recordings:runRecords.map(r=>({id:r.id,name:r.name,rate:r.rate,source:r.source,config:r.config,n:r.t.length,events:r.events})),results:results.map(r=>({recordId:r.recordId,workflowId:r.workflowId,error:r.error,skipped:r.skipped,metrics:r.metrics?{...r.metrics,event:Object.fromEntries(Object.entries(r.metrics.event).map(([k,v])=>[k,{...v,rel:Array.from(v.rel),curve:v.curve?Array.from(v.curve):null}])),peaks:{...r.metrics.peaks,rel:r.metrics.peaks.rel?Array.from(r.metrics.peaks.rel):null,shape:r.metrics.peaks.shape?Array.from(r.metrics.peaks.shape):null}}:null}))},null,2),'application/json');
function themeUI(){$('theme-light-switch').checked=document.documentElement.dataset.theme==='light';}
$('settings-toggle').onclick=()=>{themeUI();FPXAnalytics.refresh();$('settings-drawer').showModal()};
$('settings-close').onclick=()=>$('settings-drawer').close();
$('settings-drawer').onclick=e=>{if(e.target===$('settings-drawer')&&(e.clientX>$('settings-drawer').getBoundingClientRect().right))$('settings-drawer').close()};
$('theme-light-switch').onchange=e=>{const mode=e.target.checked?'light':'dark';document.documentElement.dataset.theme=mode;try{localStorage.setItem('fpx-theme',mode)}catch{}themeUI();renderPlots()};
const appHeader=document.querySelector('.app-header');const sizeHeader=()=>document.documentElement.style.setProperty('--header-height',appHeader.getBoundingClientRect().height+'px');sizeHeader();new ResizeObserver(sizeHeader).observe(appHeader);
let timer;const plotResize=new ResizeObserver(()=>{clearTimeout(timer);timer=setTimeout(renderPlots,80)});for(const el of document.querySelectorAll('.results,.raw-overview,.processed-panel .chart-container.large,.rate-panel,.correlation-view,.transient-row,#threshold-chart'))plotResize.observe(el);renderWorkflows();renderRecords();renderPlots();syncMetricExports();



