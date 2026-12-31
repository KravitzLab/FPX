'use strict';
(function(root){
const N=typeof module!=='undefined'?require('./numerics.js'):root.FPVizNumerics;
const VERSION='0.2.36';
const defaults={bleach:{model:'double',mode:'divide'},filter:{mode:'low',cutoff:2,high:2,order:2,window:.25},regress:{method:'ols',tuning:1.4,iterations:100,freqMin:10,freqMax:100},dff:{mode:'prediction'},z:{mode:'percentile',percentile:25,window:15}};
const step=(type,p={})=>({type,enabled:true,params:{...defaults[type],...p}});
const presetName=name=>name==='FPViz legacy'||name==='FPViz original'?'FPViz':name;
const preset=(name)=>({name:presetName(name),steps:presetName(name)==='FPViz'?[step('bleach',{mode:'subtract'}),step('regress'),step('z'),step('filter')]:name==='Keevers 2025'?[step('filter',{cutoff:3}),step('regress',{method:'irls'}),step('dff'),step('z',{mode:'null'})]:name==='GuPPy 2021'?[step('filter',{mode:'moving',window:.25}),step('regress'),step('dff'),step('z',{mode:'whole'})]:name==='pMAT 2021'?[step('regress'),step('z',{mode:'rolling'})]:name==='PhAT 2023'?[step('bleach'),step('regress',{method:'iqr'}),step('dff')]:name==='Pyfiber 2023'?[step('regress',{method:'dual-z'})]:name==='Simpson 2024'?[step('filter',{cutoff:10,nyquistFallback:true}),step('bleach',{mode:'subtract'}),step('regress'),step('z',{mode:'whole'})]:name==='Donka 2025'?[step('regress',{method:'frequency',frequencyFallback:'ols'}),step('dff'),step('filter',{mode:'band',cutoff:.0051,high:2.286,order:3,paddingFraction:.1,nyquistFallback:true})]:name==='Direct IRLS'?[step('filter'),step('regress',{method:'irls'}),step('dff'),step('z')]:[step('bleach'),step('filter'),step('regress',{method:name==='Double + IRLS'?'irls':'ols'}),step('dff'),step('z')]});
const mean=N.mean,med=a=>N.medianInPlace(Float64Array.from(a)),sd=a=>N.sampleSD(a,mean(a));
const range=(a,b,dt)=>Float64Array.from({length:Math.floor((b-a)/dt+1e-7)+1},(_,i)=>a+i*dt);
const finite=a=>a.every(Number.isFinite),max=a=>a.reduce((v,x)=>Math.max(v,x),-Infinity);
const min=a=>a.reduce((v,x)=>Math.min(v,x),Infinity);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
// Structural validation for editing. Parameter values are deliberately separate:
 // a temporary invalid number should not prevent a legal reorder.
const stageRank={bleach:0,regress:1,dff:2,z:3};
function orderError(steps){
 if(!Array.isArray(steps)||steps.length<1||steps.length>25)return 'A workflow needs 1–25 steps';
 let single=false,fit=false,physical=false,normalized=false;
 for(const s of steps){if(!s||!defaults[s.type])return 'Unknown processing step';if(!s.enabled)continue;
  if(s.type==='bleach'&&(single||normalized))return 'Bleaching must precede regression and Z-score';
  if(s.type==='regress'){if(single||normalized)return 'Reference regression requires two unnormalized channels';single=true;fit=s.params?.method!=='dual-z';}
  if(s.type==='dff'){if(!fit||normalized||physical)return 'ΔF/F requires regression and must precede Z-score';physical=true;}
  if(s.type==='z'){if(normalized)return 'Use one Z-score step';single=true;normalized=true;}
 }
 return '';
}
function movedSteps(steps,from,to){const next=steps.slice();const [s]=next.splice(from,1);next.splice(to,0,s);return next;}
function allowedPositions(steps,from){
 if(!Number.isInteger(from)||from<0||from>=steps.length)return [];
 const rank=stageRank[steps[from].type],positions=[];
 for(let to=0;to<steps.length;to++){
  if(to===from){positions.push(to);continue;}
  const candidate=movedSteps(steps,from,to);if(orderError(candidate))continue;
  // Even disabled phase-specific tiles should not cross another processing phase.
  if(rank!==undefined&&candidate.some((s,i)=>i!==to&&stageRank[s.type]!==undefined&&(i<to?stageRank[s.type]>rank:stageRank[s.type]<rank)))continue;
  positions.push(to);
 }
 return positions;
}
function insertionPositions(steps,step){const out=[];for(let i=0;i<=steps.length;i++){const next=steps.slice();next.splice(i,0,step);if(orderError(next))continue;const rank=stageRank[step.type];if(rank!==undefined&&next.some((s,j)=>j!==i&&stageRank[s.type]!==undefined&&(j<i?stageRank[s.type]>rank:stageRank[s.type]<rank)))continue;out.push(i);}return out;}
// View the same flat execution order as processing groups and filter gaps.
const phaseTypes=[['bleach'],['regress'],['dff','z']];
function workflowLayout(steps){
 const main=[],slots=[[]],groups=[];
 for(let i=0;i<steps.length;i++){
  const type=steps[i].type;
  if(type==='filter'){slots.at(-1).push(i);continue;}
  const phase=phaseTypes.findIndex(types=>types.includes(type));
  main.push(i);slots.push([]);
  if(groups.at(-1)?.phase!==phase)groups.push({phase,indices:[]});
  groups.at(-1).indices.push(i);
 }
 // Keep an empty sandbox available, without rearranging imported steps.
 for(let phase=0;phase<phaseTypes.length;phase++)if(!groups.some(g=>g.phase===phase)){
  const pos=groups.findIndex(g=>g.phase>phase);groups.splice(pos<0?groups.length:pos,0,{phase,indices:[]});
 }
 return {main,slots,groups};
}
function stageInsertion(steps,group,type){
 if(!phaseTypes[group.phase]?.includes(type))return -1;
 const valid=insertionPositions(steps,step(type));
 const ids=group.indices;
 if(!ids.length)return valid.at(-1)??-1;
 // A phase with more than one run (e.g. imported disabled tiles) stays local.
 const layout=workflowLayout(steps),first=layout.main.indexOf(ids[0]),last=layout.main.indexOf(ids.at(-1));
 const lower=first>0?layout.main[first-1]+1:0,upper=layout.main[last+1]??steps.length;
 return valid.filter(i=>i>=lower&&i<=upper).at(-1)??-1;
}
function filterGapInsertion(steps,gap){
 const {main}=workflowLayout(steps);return Number.isInteger(gap)&&gap>=0&&gap<=main.length?(main[gap]??steps.length):-1;
}
function reorderedGroup(steps,indices,from,to){
 const ordered=movedSteps(indices,from,to),next=steps.slice();
 indices.forEach((i,j)=>next[i]=steps[ordered[j]]);
 return next;
}
function groupPositions(steps,indices,from){
 const index=indices[from],valid=allowedPositions(steps,index);
 return indices.map((i,j)=>j).filter(j=>valid.includes(indices[j])&&!orderError(reorderedGroup(steps,indices,from,j)));
}
// Subtraction removes the positive baseline needed by ΔF/F. When editing
// or migrating a workflow, make the correction compatible before processing.
function compatibleBleaching(steps){
 const incompatible=Array.isArray(steps)&&steps.some(s=>s?.type==='dff'&&s.enabled)&&steps.some(s=>s?.type==='bleach'&&s.params?.mode==='subtract');
 if(!incompatible)return {steps,changed:false};
 return {steps:steps.map(s=>s.type==='bleach'&&s.params?.mode==='subtract'?{...s,params:{...s.params,mode:'divide'}}:s),changed:true};
}
function editorSteps(steps){
 const result=steps.map(s=>{const params={...defaults[s.type],...s.params};if(s.type==='bleach'||s.type==='z'){delete params.start;delete params.end;}return {...s,params};});
 for(const type of ['bleach','regress','dff','z']){
  if(result.some(s=>s.type===type)||result.length>=25)continue;
  const disabled={...step(type),enabled:false};
  const rank=stageRank[type],at=result.findIndex(s=>stageRank[s.type]>rank);result.splice(at<0?result.length:at,0,disabled);
 }
 // Preserve every existing filter and its execution order; only fill missing
 // gaps with bypassed filters. In particular, restoring an old workflow
 // must not enable any additional filtering or change its numerical output.
 const padded=[],gaps=workflowLayout(result);let spare=25-result.length;
 for(let gap=0;gap<gaps.slots.length;gap++){
  const filters=gaps.slots[gap];
  if(filters.length)padded.push(...filters.map(i=>result[i]));
  else if(spare>0){padded.push({...step('filter'),enabled:false});spare--;}
  if(gap<gaps.main.length)padded.push(result[gaps.main[gap]]);
 }
 return compatibleBleaching(padded).steps;
}
function hadTimeRange(steps){return steps.some(s=>['bleach','z'].includes(s.type)&&(Number(s.params?.start||0)!==0||Number(s.params?.end||0)!==0));}
function toggleStep(steps,index){
 const s=steps[index];if(!s)return {steps,error:'Unknown step'};
 const next=steps.map((v,i)=>i===index?{...v,enabled:!v.enabled}:v);let note='';
 // ΔF/F needs a preceding reference fit: bypass it when bypassing the fit,
 // and restore a preceding regression when explicitly enabling ΔF/F.
 if(s.type==='regress'&&s.enabled&&!next.some(v=>v.type==='regress'&&v.enabled)){
  let changed=false;for(let i=0;i<next.length;i++)if(next[i].type==='dff'&&next[i].enabled){next[i]={...next[i],enabled:false};changed=true;}
  if(changed)note='ΔF/F also turned off (requires regression).';
 }
 if(s.type==='dff'&&!s.enabled&&!next.slice(0,index).some(v=>v.type==='regress'&&v.enabled)){
  const i=next.findIndex((v,i)=>i<index&&v.type==='regress');
  if(i>=0){next[i]={...next[i],enabled:true};note='Regression also turned on (required by ΔF/F).';}
 }
 if(s.type==='dff'&&!s.enabled){for(let i=0;i<index;i++)if(next[i].type==='regress'&&next[i].enabled&&next[i].params.method==='dual-z'){next[i]={...next[i],params:{...next[i].params,method:'ols'}};note=[note,'Regression switched to OLS (required by ΔF/F).'].filter(Boolean).join(' ');}}
 const compatible=compatibleBleaching(next);
 if(compatible.changed)note=[note,'Bleaching correction switched to Divide (required by ΔF/F).'].filter(Boolean).join(' ');
 const error=orderError(compatible.steps);return {steps:error?steps:compatible.steps,error,note:error?'':note};
}
function validateWorkflow(w){
 if(!w||typeof w.name!=='string'||!Array.isArray(w.steps)||!w.steps.length||w.steps.length>25)throw Error('Invalid workflow');
 if(w.steps.some(s=>s?.type==='dff'&&s.enabled)&&w.steps.some(s=>s?.type==='bleach'&&s.enabled&&s.params?.mode==='subtract'))throw Error('ΔF/F requires Divide bleaching correction (or no bleaching).');
 let single=false,fit=false,physical=false,normalized=false;
 for(const s of w.steps){if(!defaults[s.type]||typeof s.enabled!=='boolean'||!s.params)throw Error('Invalid workflow step');if(!s.enabled)continue;
  const p={...defaults[s.type],...s.params};
  if(s.type==='bleach'){if(single||normalized)throw Error('Bleaching correction must precede regression and Z-score');if(!['single','double'].includes(p.model)||!['divide','subtract'].includes(p.mode))throw Error('Invalid bleaching option');}
  if(s.type==='regress'){if(single||normalized)throw Error('Reference regression needs two unnormalized channels');single=true;fit=p.method!=='dual-z';if(!['ols','irls','lowess','iqr','dual-z','frequency'].includes(p.method))throw Error('Invalid regression method');if(p.method==='frequency'&&!(Number.isFinite(p.freqMin)&&Number.isFinite(p.freqMax)&&p.freqMin>0&&p.freqMax>p.freqMin))throw Error('Frequency scaling requires positive, increasing frequency limits');if(!(p.tuning>=.5&&p.tuning<=10&&Number.isInteger(p.iterations)&&p.iterations>=1&&p.iterations<=500))throw Error('IRLS: tuning 0.5–10, iterations 1–500');}
  if(s.type==='dff'){if(!fit||normalized||physical)throw Error('ΔF/F requires a preceding regression and must precede Z-score');physical=true;if(!['prediction','median'].includes(p.mode))throw Error('Invalid ΔF/F denominator');}
  if(s.type==='z'){if(normalized)throw Error('Use one Z-score step');single=true;normalized=true;if(!['percentile','null','whole','rolling'].includes(p.mode))throw Error('Invalid Z-score mode');if(p.mode==='percentile'&&!(p.percentile>0&&p.percentile<=100))throw Error('Z-score percentile must be >0 and ≤100');if(p.mode==='rolling'&&!(p.window>=1&&p.window<=300))throw Error('Rolling window must be 1–300 s');}
  if(s.type==='filter'){if(p.mode==='moving'){if(!(p.window>=.01&&p.window<=30))throw Error('Moving average window must be 0.01–30 s');}else if(!['low','high','band'].includes(p.mode)||!Number.isInteger(p.order)||p.order<1||p.order>4||!(p.cutoff>0)||!(p.high>0)||(p.mode==='band'&&p.high<=p.cutoff))throw Error('Filter: valid cutoffs and order 1–4 required');}
 }
 return true;
}
function singleExp(t,y){
 const scale=max(y);if(!(scale>0))throw Error('Bleaching fit requires positive signal');
 const v=y.map(x=>x/scale),ym=mean(v),vv=mean(v.map(x=>x*x));
 function calc(logtau,params=false){const tau=Math.exp(logtau);let u=0,uu=0,uv=0;for(let i=0;i<t.length;i++){const q=Math.exp(-t[i]/tau);u+=q;uu+=q*q;uv+=q*v[i];}u/=t.length;uu/=t.length;uv/=t.length;const a=clamp((uv-u*ym)/Math.max(uu-u*u,1e-20),0,1),c=clamp(ym-a*u,0,1);let best=[a,c],cost=Infinity;for(const [A,C] of [[a,c],[0,clamp(ym,0,1)],[1,clamp(ym-u,0,1)],[clamp(uv/Math.max(uu,1e-20),0,1),0],[clamp((uv-u)/Math.max(uu,1e-20),0,1),1]]){const z=vv+A*A*uu+C*C+2*A*C*u-2*A*uv-2*C*ym;if(z<cost){cost=z;best=[A,C];}}return params?[best[1]*scale,best[0]*scale,tau]:cost;}
 const lo=Math.log(Math.max(.05,t[1]-t[0])),hi=Math.log(36000),grid=range(lo,hi,(hi-lo)/29);let i=0;for(let j=1;j<grid.length;j++)if(calc(grid[j])<calc(grid[i]))i=j;
 let a=grid[Math.max(i-1,0)],b=grid[Math.min(i+1,grid.length-1)];for(let j=0;j<35;j++){const c=a+(b-a)*.382,d=b-(b-a)*.382;if(calc(c)<calc(d))b=d;else a=c;}return calc((a+b)/2,true);
}
function bleach(t,y,p){
 const tt=t,yy=y,mx=max(yy);if(t.length<12)throw Error('Recording has fewer than 12 samples');
 let fitted;
 if(p.model==='single'){const [c,A,tau]=singleExp(tt,yy);fitted=t.map(x=>c+A*Math.exp(-x/tau));}
 else{const result=N.fitExponentialResult(tt,yy,mx,'fast');fitted=t.map(x=>N.doubleExponential(x,result.parameters));}
 if(p.mode==='divide'&&min(fitted)<=.05*Math.abs(med(y)))throw Error('Invalid/near-zero bleaching baseline; use a different model');
 return {v:y.map((v,i)=>p.mode==='divide'?v/fitted[i]:v-fitted[i]),fitted};
}
// Forward/backward boxcar; odd reflection preserves linear trends at the ends.
function movingAverage(v,r,seconds){
 const n=Math.max(1,Math.round(r*seconds));if(n===1)return v.slice();
 if(n>=v.length)throw Error('Recording too short for moving average');
 const pass=a=>{const out=new Float64Array(a.length);let sum=0;for(let j=0;j<n;j++)sum+=j===0?a[0]:2*a[0]-a[j];out[0]=sum/n;for(let i=1;i<a.length;i++){const j=i-n;sum+=a[i]-(j>=0?a[j]:2*a[0]-a[-j]);out[i]=sum/n;}return out;};
 return pass(pass(v).reverse()).reverse();
}
function scaleGain(gain,scale){if(gain)for(let i=0;i<gain.length;i++)gain[i]/=scale;}
function wholeZ(y,gain){const m=mean(y),scale=Math.sqrt(mean(y.map(v=>(v-m)**2)));if(!(scale>0))throw Error('Whole-session SD is zero');scaleGain(gain,scale);return y.map(v=>(v-m)/scale);}
function iqrReference(x,y){const q=(a,p)=>N.quantileInPlace(Float64Array.from(a),p),dx=q(x,.75)-q(x,.25),dy=q(y,.75)-q(y,.25);if(!(dx>0))throw Error('Reference IQR is zero');const b=dy/dx,a=med(y)-b*med(x);return x.map(v=>a+b*v);}
// pMAT spike-count branch: median of staggered, window-median-centered residuals.
function rollingZ(y,rate,seconds,gain){
 const w=Math.max(2,Math.round(rate*seconds)),phases=Math.min(100,w),events=[],active=new Float64Array(phases),out=new Float64Array(y.length);
 const segment=(a,b)=>med(y.subarray(a,Math.min(b,y.length)));
 for(let k=0;k<phases;k++){const off=Math.floor(k*w/phases),end=off||w;active[k]=segment(0,end);for(let j=end;j<y.length;j+=w)events.push([j,k,segment(j,j+w)]);}
 events.sort((a,b)=>a[0]-b[0]);let pos=0,e=0;
 while(pos<y.length){while(e<events.length&&events[e][0]===pos){active[events[e][1]]=events[e][2];e++;}const end=e<events.length?events[e][0]:y.length,base=med(active);for(;pos<end;pos++)out[pos]=y[pos]-base;}
 const center=mean(out),scale=mean(out.map(v=>Math.abs(v-center)));if(!(scale>0))throw Error('Rolling mean absolute deviation is zero');scaleGain(gain,scale);return out.map(v=>v/scale);
}
// Estimate a single scale from one-sided squared FFT amplitudes of centered channels.
function frequencyReference(x,y,rate,lo=10,hi=100){
 if(rate/2<=lo*(1+1e-9))throw Error('Frequency scaling requires sampling above '+(2*lo)+' Hz');
 const length=x.length,n=2**Math.ceil(Math.log2(length));
 if(length!==y.length||n<2||n>2**23)throw Error('Frequency scaling requires matched channels and at most 8,388,608 samples');
 const real=new Float64Array(n),imag=new Float64Array(n);
 function bandPower(values){
  real.fill(0);imag.fill(0);const center=mean(values);let j=0;
  for(let i=0;i<n;i++){
   if(i<length)real[j]=values[i]-center;
   let bit=n/2;while(bit>=1&&(j&bit)){j^=bit;bit/=2;}if(bit>=1)j^=bit;
  }
  for(let size=2;size<=n;size*=2){
   const half=size/2,angle=-2*Math.PI/size;
   for(let k=0;k<half;k++){
    const c=Math.cos(k*angle),d=Math.sin(k*angle);
    for(let i=k;i<n;i+=size){const q=i+half,tr=c*real[q]-d*imag[q],ti=c*imag[q]+d*real[q];real[q]=real[i]-tr;imag[q]=imag[i]-ti;real[i]+=tr;imag[i]+=ti;}
   }
  }
  let power=0,bins=0;
  for(let k=1;k<=n/2;k++){const f=k*rate/n;if(f<=lo||f>=hi)continue;power+=(k===n/2?1:4)*(real[k]**2+imag[k]**2);bins++;}
  if(!bins)throw Error('No FFT samples in the requested scaling band');
  if(!(power>0&&Number.isFinite(power)))throw Error('No usable high-frequency power for reference scaling');
  return power/bins;
 }
 const scale=Math.sqrt(bandPower(y)/bandPower(x)),xm=mean(x),ym=mean(y);
 if(!Number.isFinite(scale))throw Error('Invalid frequency scale');
 return {estimated:x.map(v=>ym+scale*(v-xm)),scale};
}
// PASTa supplies normalized frequencies to MATLAB butter(): round(f/floor(fs/2),6).
// Convert back to Hz for FPX's stable second-order-section implementation.
// If that convention would make a filter invalid, use the actual Nyquist instead.
function pastaFilterParams(p,rate){
 const nyquist=Math.floor(rate/2);
 if(!(nyquist>0))return null;
 const normalized=f=>Math.round(f/nyquist*1e6)/1e6;
 const low=normalized(p.cutoff),high=p.mode==='band'?normalized(p.high):null;
 if(!(low>0&&low<1)||(high!==null&&!(high>low&&high<1)))return null;
 return {...p,cutoff:low*rate/2,...(high===null?{}:{high:high*rate/2})};
}
// Resolve sampling-rate adaptations without mutating the saved workflow.
function effectiveStep(rec,s){
 if(!rec||!s.enabled)return {step:s,note:''};
 const p={...defaults[s.type],...s.params},rate=rec.rate;
 const adjusted=(params,note)=>({step:{...s,params:{...p,...params}},note});
 const hz=v=>Number(v.toPrecision(5))+' Hz';
 if(s.type==='regress'&&p.method==='frequency'&&p.frequencyFallback==='ols'){
  if(!rec.x)return {step:s,note:'No UV/reference channel: skipping the reference correction and percent fluorescence change.'};
  if(rate/2<=p.freqMin*(1+1e-9))return adjusted({method:'ols'},'Using a standard linear fit (OLS): at '+hz(rate)+' sampling, the fast noise above '+hz(p.freqMin)+' cannot be measured.');
 }
 if(s.type==='filter'&&p.nyquistFallback&&p.mode!=='moving'&&rate>0){
  const limit=rate/2*(1-1e-9),safe=.4*rate;
  if(p.mode==='band'&&p.high>=limit){
   const low=p.cutoff<safe?p.cutoff:safe/2;
   return adjusted({cutoff:low,high:safe},'Band-pass filter changed from '+hz(p.cutoff)+'–'+hz(p.high)+' to '+hz(low)+'–'+hz(safe)+' to work with '+hz(rate)+' sampling.');
  }
  if(p.mode!=='band'&&p.cutoff>=limit)return adjusted({cutoff:safe},(p.mode==='high'?'High-pass':'Low-pass')+' filter changed from '+hz(p.cutoff)+' to '+hz(safe)+' to work with '+hz(rate)+' sampling.');
  if(p.paddingFraction===.1&&!pastaFilterParams(p,rate))return adjusted({},'PASTa’s MATLAB cutoff rounding is not usable at '+hz(rate)+' sampling. FPX uses the actual sampling rate to design this filter.');
 }
 return {step:s,note:''};
}
const adaptationNotes=(rec,w)=>rec?w.steps.map(s=>effectiveStep(rec,s).note).filter(Boolean):[];
function migrateAdaptivePreset(w){
 // Upgrade only the known built-ins; keep user-defined workflows and edited cutoffs.
 if(!['Simpson 2024','Donka 2025'].includes(w.name))return w;
 return {...w,steps:w.steps.map(s=>{
  const p=s.params||{};
  if(w.name==='Simpson 2024'&&s.type==='filter'&&p.syntheticOnly){const {syntheticOnly,...rest}=p;return {...s,params:{...rest,nyquistFallback:true}};}
  if(w.name==='Donka 2025'&&s.type==='regress'&&p.method==='frequency'&&p.frequencyFallback===undefined)return {...s,params:{...p,frequencyFallback:'ols'}};
  if(w.name==='Donka 2025'&&s.type==='filter'&&p.paddingFraction===.1&&p.nyquistFallback===undefined)return {...s,params:{...p,nyquistFallback:true}};
  return s;
 })};
}
function availability(rec,w){
 const frequency=w.steps.find(s=>s.enabled&&s.type==='regress'&&s.params?.method==='frequency');
 if(frequency&&frequency.params?.frequencyFallback!=='ols'){const p={...defaults.regress,...frequency.params};if(!rec.x)return 'UV required for frequency scaling';if(rec.rate/2<=p.freqMin*(1+1e-9))return 'Frequency scaling needs >'+(2*p.freqMin)+' Hz sampling';}
 const special=w.steps.some(s=>s.enabled&&s.type==='filter'&&s.params?.syntheticOnly);return special&&rec.source!=='synthetic'?'Synthetic only · published 10 Hz filter requires >20 Hz':special&&rec.rate<=20?'Synthetic sampling must exceed 20 Hz for the 10 Hz filter':'';}
function filt(v,r,p){
 if(p.mode==='moving')return movingAverage(v,r,p.window);
 if(p.cutoff>=r/2||(p.mode==='band'&&p.high>=r/2))throw Error('Cutoff must be below Nyquist ('+(r/2).toFixed(2)+' Hz)');
 // PASTa pads 10% of the signal at either end, then applies high- and low-pass
 // filtfilt consecutively. Its normalized cutoff and classical filtfilt edge
 // length are specific to this preset; do not change other FPX workflows.
 const pasta=p.paddingFraction===.1;
 const settings=pasta?(pastaFilterParams(p,r)||p):p;
 const edge=3*(p.order+(pasta?0:1)),pad=pasta?Math.floor(v.length*.1):0;
 if(pad){
  const extended=new Float64Array(v.length+2*pad);extended.set(v,pad);
  for(let i=0;i<pad;i++){extended[i]=v[pad-1-i];extended[v.length+pad+i]=v[v.length-1-i];}
  return butterFilter(extended,r,settings,edge,pasta).slice(pad,pad+v.length);
 }
 return butterFilter(v,r,settings,edge,pasta);
}
function butterFilter(v,r,p,edge,pasta){
 if(v.length<=edge+(pasta?0:1))throw Error('Recording too short for this filter');
 const lp=(a,f)=>N.zeroPhase(a,N.butterworth(p.order,f,r),undefined,edge);
 const hp=(a,f)=>{const base=N.butterworth(p.order,r/2-f,r),sections=base.sections.map(s=>({a:s.a.map((x,i)=>i%2?-x:x),b:s.b.map((x,i)=>i%2?-x:x)})),v=new Float64Array(a.length+2*edge);v.set(a,edge);for(let i=0;i<edge;i++){v[i]=2*a[0]-a[edge-i];v[edge+a.length+i]=2*a.at(-1)-a[a.length-2-i];}
 for(const dir of [1,-1])for(const sec of sections){const start=dir===1?0:v.length-1,end=dir===1?v.length:-1,initial=v[start],gain=sec.b.reduce((a,b)=>a+b,0)/sec.a.reduce((a,b)=>a+b,0),state=new Float64Array(sec.a.length-1);for(let j=state.length-1;j>=0;j--)state[j]=(state[j+1]||0)+(sec.b[j+1]-sec.a[j+1]*gain)*initial;for(let i=start;i!==end;i+=dir){const x=v[i],y=sec.b[0]*x+state[0];for(let j=0;j<state.length;j++)state[j]=(state[j+1]||0)+sec.b[j+1]*x-sec.a[j+1]*y;v[i]=y;}}return v.slice(edge,edge+a.length);};
 return p.mode==='low'?lp(v,p.cutoff):p.mode==='high'?hp(v,p.cutoff):lp(hp(v,p.cutoff),p.high);
}
function irls(x,y,tuning,limit){
 const n=x.length,xm=mean(x),ym=mean(y),xs=sd(x),ys=sd(y);if(!(xs>0))throw Error('Reference is constant');const u=x.map(v=>(v-xm)/xs),v=y.map(v=>v-ym),adj=u.map(z=>Math.sqrt(Math.max(.25,1-(1+z*z)/n))),res=new Float64Array(n),tmp=new Float64Array(n),w=new Float64Array(n);let a=0,b=0;
 for(let i=0;i<n;i++)b+=u[i]*v[i];b/=n-1;
 let converged=false,k=0;
 for(;k<limit;k++){
  for(let i=0;i<n;i++)res[i]=tmp[i]=(v[i]-a-b*u[i])/adj[i];
  const m=N.medianInPlace(tmp);for(let i=0;i<n;i++)tmp[i]=Math.abs(res[i]-m);const sc=Math.max(N.medianInPlace(tmp)/.67448975,1e-14*Math.max(1,ys));
  let sw=0,su=0,sv=0;for(let i=0;i<n;i++){const z=res[i]/(tuning*sc);w[i]=Math.max(0,1-z*z)**2;sw+=w[i];su+=w[i]*u[i];sv+=w[i]*v[i];}
  if(sw<3)throw Error('IRLS insufficient support');const ux=su/sw,vy=sv/sw;let num=0,den=0;for(let i=0;i<n;i++){const q=u[i]-ux;num+=w[i]*q*(v[i]-vy);den+=w[i]*q*q;}if(den<1e-20)throw Error('IRLS singular fit');const bn=num/den,an=vy-bn*ux,done=Math.max(Math.abs(an-a),Math.abs(bn-b))<1e-7*Math.max(ys,1e-12);a=an;b=bn;if(done){converged=true;k++;break;}
 }
 return {estimated:u.map(z=>ym+a+b*z),converged,iterations:k};
}
function zscore(t,y,p,gain){if(t.length<12)throw Error('Recording has fewer than 12 samples');if(p.mode==='null'){const rms=Math.sqrt(mean(y.map(v=>v*v)));if(!(rms>0)||!Number.isFinite(rms))throw Error('Null-Z requires a finite nonzero RMS');scaleGain(gain,rms);return y.map(v=>v/rms);}const v=y.slice(),q=N.quantileInPlace(v,p.percentile/100),base=y.filter(x=>x<=q),avg=mean(base),s=sd(base);if(!(s>0))throw Error('Baseline SD is zero');scaleGain(gain,s);return y.map(x=>(x-avg)/s);}
function corr(a,b){try{return N.regression(a,b).r;}catch{return NaN;}}
function run(rec,w,onProgress){
 validateWorkflow(w);const unavailable=availability(rec,w);if(unavailable)throw Error(unavailable);const {t,rate}=rec;let y=rec.y.slice(),x=rec.x?.slice()??null,prediction=null,physical=null,units='AU',single=false,warning=adaptationNotes(rec,w),traceStages=[],qcInput=null;const gain=new Float64Array(y.length).fill(1);
 if(!x)warning.push('No UV/reference channel; reference-dependent stages bypassed');
 for(const original of w.steps){const s=effectiveStep(rec,original).step;if(!s.enabled)continue;if(!x&&['regress','dff'].includes(s.type)){onProgress?.();continue;}const p={...defaults[s.type],...s.params};
  if(s.type==='bleach'){const b=bleach(t,y,p);y=b.v;if(x)x=bleach(t,x,p).v;if(p.mode==='divide')for(let i=0;i<gain.length;i++)gain[i]/=b.fitted[i];units=p.mode==='divide'?'ratio':'AU';}
  if(s.type==='filter'){y=filt(y,rate,p);if(!single&&x)x=filt(x,rate,p);if(prediction&&!physical)prediction=filt(prediction,rate,p);if(physical)physical=filt(physical,rate,p);}
  if(s.type==='regress'){qcInput={signal:y,reference:x};if(p.method==='dual-z'){const ref=wholeZ(x);y=wholeZ(y,gain).map((v,i)=>v-ref[i]);single=true;units='Z';}else{let q;if(p.method==='irls'){q=irls(x,y,p.tuning,p.iterations);if(!q.converged)warning.push('IRLS reached iteration limit ('+q.iterations+')');}else if(p.method==='lowess')q=N.lowess(x,y);else if(p.method==='iqr')q={estimated:iqrReference(x,y)};else if(p.method==='frequency'){q=frequencyReference(x,y,rate,p.freqMin,p.freqMax);if(q.scale>3)warning.push('Frequency scale '+q.scale.toFixed(2)+'×; check for overscaling');}else{const f=N.regression(x,y);q={estimated:x.map(v=>f.intercept+f.slope*v)};}prediction=q.estimated;const before=y;y=y.map((v,i)=>v-prediction[i]);if(!finite(y)||!finite(prediction))throw Error('Non-finite regression output');single=true;}}
  if(s.type==='dff'){const denom=p.mode==='median'?new Float64Array(y.length).fill(med(prediction)):prediction;if(!(min(denom)>.05*Math.abs(med(prediction)))||min(denom)<=0)throw Error('Invalid ΔF/F denominator. Use positive channel ratios or raw fluorescence before regression.');for(let i=0;i<gain.length;i++)gain[i]*=100/denom[i];y=y.map((v,i)=>100*v/denom[i]);physical=y.slice();units='% ΔF/F';}
  if(s.type==='z'){qcInput??={signal:y,reference:x};y=p.mode==='whole'?wholeZ(y,gain):p.mode==='rolling'?rollingZ(y,rate,p.window,gain):zscore(t,y,p,gain);units='Z';single=true;}
  if(!finite(y))throw Error('Non-finite processing output');
  traceStages.push(s.type);onProgress?.();
 }
 const out={y,physical,units,warning,referenceR:rec.x?corr(y,rec.x):null,traceStages};Object.defineProperty(out,'qcInput',{value:qcInput??{signal:y,reference:x}});Object.defineProperty(out,'qcGain',{value:med(gain)});onProgress?.();return out;
}
function epoch(t,y,e,rel,pre){const v=N.interpolate(rel,t,y,true,e);if(!finite(v))return null;const b=v.filter((_,i)=>rel[i]<-pre*.1);const ref=mean(b);return v.map(x=>x-ref);}
function average(rows,n){if(!rows.length)return null;const a=new Float64Array(n);for(const r of rows)for(let i=0;i<n;i++)a[i]+=r[i]/rows.length;return a;}
function eventTrials(rec,y,kind,pre=3,post=5){
 const rel=range(-pre,post,.05),events=[],rows=[];let excludedBaseline=0;
 for(const e of rec.events[kind]||[]){
  if(e-pre<rec.t[0]||e+post>rec.t.at(-1))continue;
  const row=N.interpolate(rel,rec.t,y,true,e);
  const base=row.filter((_,i)=>rel[i]<0);
  if(!finite(base)){excludedBaseline++;continue;}
  if(!finite(row))continue;
  const center=mean(base),scale=sd(base),magnitude=max(base.map(Math.abs));
  // Reject flat or numerically indistinguishable baseline samples, not low-noise but valid trials.
  if(base.length<2||!Number.isFinite(scale)||!(scale>Math.max(Number.MIN_VALUE,32*Number.EPSILON*magnitude))){excludedBaseline++;continue;}
  const normalized=row.map(v=>(v-center)/scale);
  if(!finite(normalized)){excludedBaseline++;continue;}
  rows.push(normalized);events.push(e);
 }
 return {rel,rows,events,excludedBaseline};
}
// Signed trapezoidal area of the same pre-event Z-scored epoch.
function postEventAUC(rel,row,post){
 let auc=0;
 for(let i=1;i<rel.length;i++){
  const a=rel[i-1],b=rel[i],lo=Math.max(0,a),hi=Math.min(post,b);
  if(hi<=lo)continue;
  const slope=(row[i]-row[i-1])/(b-a),y0=row[i-1]+slope*(lo-a),y1=row[i-1]+slope*(hi-a);
  auc+=(y0+y1)*(hi-lo)/2;
 }
 return auc;
}
// First and last five complete, chronological event peaks; the middle trials
// are deliberately ignored. Percentage change is suppressed for nonpositive
// or near-zero initial means (less than 5% of the largest absolute endpoint-trial peak).
function eventStability(trials=[]){
 const ordered=trials.filter(t=>Number.isFinite(t.time)&&Number.isFinite(t.peak)).sort((a,b)=>a.time-b.time),n=ordered.length;
 if(n<10)return {n,first:null,last:null,delta:null,percent:null};
 const firstFive=ordered.slice(0,5),lastFive=ordered.slice(-5),first=mean(firstFive.map(t=>t.peak)),last=mean(lastFive.map(t=>t.peak)),delta=last-first;
 const scale=Math.max(...[...firstFive,...lastFive].map(t=>Math.abs(t.peak)));
 return {n,first,last,delta,percent:first>0&&first>=.05*scale?100*delta/first:null,firstTimes:firstFive.map(t=>t.time),lastTimes:lastFive.map(t=>t.time)};
}
function epochs(rec,y,kind,pre=3,post=5){const {rel,rows,events,excludedBaseline}=eventTrials(rec,y,kind,pre,post),curve=average(rows,rel.length),normalization={units:'Z',normalization:'pre-event-z',baselineSeconds:pre,excludedBaseline};if(!curve)return {rel,curve:null,n:0,trials:[],stability:eventStability(),...normalization};
 const trials=rows.map((row,i)=>({time:events[i],auc:postEventAUC(rel,row,post),peak:max(row.filter((_,j)=>rel[j]>=0&&rel[j]<=post))}));
 const amps=rows.map(v=>mean(v.filter((_,i)=>rel[i]>=0&&rel[i]<=Math.min(1.5,post)))),mu=mean(amps),half=Math.floor(amps.length/2);return {rel,curve,n:rows.length,trials,...normalization,meanAUC:mean(trials.map(t=>t.auc)),stability:eventStability(trials),peak:max(curve.filter((_,i)=>rel[i]>=0)),mean:mu,effect:amps.length>1&&sd(amps)>0?mu/sd(amps):null,early:half?mean(amps.slice(0,half)):null,late:half?mean(amps.slice(-half)):null};
}
// Half-height times of the displayed peak-aligned mean, using FPViz's endpoint
// baseline and nearest interpolated crossings. Unobserved crossings stay null.
function halfPeakTimes(rel,shape){
 const missing={rise:null,fall:null};if(!shape||shape.length<3||rel.length!==shape.length||!shape.every(Number.isFinite))return missing;
 let peak=0;for(let i=1;i<shape.length;i++)if(shape[i]>shape[peak])peak=i;
 const baseline=(shape[0]+shape.at(-1))/2,amplitude=shape[peak]-baseline;
 if(!(amplitude>0)||peak===0||peak===shape.length-1)return missing;
 const half=baseline+amplitude/2,cross=i=>rel[i-1]+(half-shape[i-1])/(shape[i]-shape[i-1])*(rel[i]-rel[i-1]);
 let rise=null,fall=null;
 for(let i=peak;i>0;i--)if(shape[i-1]<half&&shape[i]>=half){rise=rel[peak]-cross(i);break;}
 for(let i=peak+1;i<shape.length;i++)if(shape[i-1]>half&&shape[i]<=half){fall=cross(i)-rel[peak];break;}
 return {rise:rise>0?rise:null,fall:fall>0?fall:null};
}
// Reuse one prominence scan for the threshold sweep; the refractory rule is
// evaluated independently at every threshold, exactly as for the selected peaks.
function selectTransientPeaks(candidates,threshold,minGap,countOnly=false){
 const peaks=countOnly?null:[];let last=null,count=0;
 for(const p of candidates){if(p[1]<threshold)continue;
  if(last&&p[0]-last[0]<minGap){if(p[1]>last[1]){last=p;if(peaks)peaks[peaks.length-1]=p;}}
  else{last=p;count++;if(peaks)peaks.push(p);}
 }
 return countOnly?count:peaks;
}
// Finer resolution below 1 SD, where most of the rate changes occur.
const transientThresholds=Object.freeze([...Array.from({length:21},(_,i)=>i/20),...Array.from({length:36},(_,i)=>1+(i+1)/4)]);
function prepareTransientMetrics(rec,y,exclude=5){
 const s=sd(y);if(!(s>0))return {z:null,candidates:[],eligible:0,minGap:rec.rate*.25};
 const avg=mean(y),z=y.map(v=>(v-avg)/s),all=Object.values(rec.events).flat().sort((a,b)=>a-b),pk=N.findPeaks(z,0,z.length,0);let idx=0,eligible=0;const good=new Uint8Array(z.length);
 for(let i=0;i<z.length;i++){while(idx<all.length&&all[idx]<rec.t[i]-exclude)idx++;if(idx===all.length||all[idx]>rec.t[i]+exclude){good[i]=1;eligible++;}}
 return {z,candidates:pk.filter(p=>good[p[0]]),eligible,minGap:rec.rate*.25};
}
function transientMetrics(rec,y,threshold=1.5,exclude=5,includeSweep=false,prepared=null){
 const prep=prepared??prepareTransientMetrics(rec,y,exclude),{z,candidates,eligible,minGap}=prep;
 if(!z)return {count:0,rate:0,prom:null,promQ1:null,promQ3:null,indices:[],shape:null,rise:null,fall:null,...(includeSweep?{sweep:transientThresholds.map(t=>({threshold:t,rate:0,count:0}))}:{})};
 const peaks=selectTransientPeaks(candidates,threshold,minGap),toRate=count=>eligible?count*60/(eligible/rec.rate):null,rel=range(-1,3,.05);
 // Reuse peak-aligned epochs during interactive threshold changes. The
 // bounded cache is created only on the UI side, never sent from the worker.
 const epochCache=prepared&&!includeSweep?(prep.epochCache??=new Map()):null;
 const rows=peaks.slice(0,2000).map(p=>{
  const i=p[0];if(epochCache?.has(i))return epochCache.get(i);
  const row=epoch(rec.t,z,rec.t[i],rel,1);if(epochCache&&epochCache.size<4000)epochCache.set(i,row);return row;
 }).filter(Boolean),shape=average(rows,rel.length),proms=peaks.map(p=>p[1]);
 const quartile=q=>proms.length?N.quantileInPlace(Float64Array.from(proms),q):null;
 let peakTime=null;if(shape){let i=0;for(let j=1;j<shape.length;j++)if(shape[j]>shape[i])i=j;peakTime=rel[i];}
 return {count:peaks.length,rate:toRate(peaks.length),prom:proms.length?med(proms):null,promQ1:quartile(.25),promQ3:quartile(.75),indices:peaks.map(p=>p[0]),rel,shape,peakTime,...halfPeakTimes(rel,shape),...(includeSweep?{sweep:transientThresholds.map(t=>{const count=selectTransientPeaks(candidates,t,minGap,true);return {threshold:t,count,rate:toRate(count)};})}:{})};
}
function recovery(rec,out){
 if(!rec.truth||!out.physical)return null;const p=out.physical.map(x=>x/100),t=rec.truth;const err=(a,b)=>Math.sqrt(mean(a.map((x,i)=>(x-b[i])**2))/Math.max(1e-24,mean(b.map(x=>x*x))));
 const result={traceNRMSE:err(p,t)};
 for(const [kind,es] of Object.entries(rec.truthEvents||{})){const rel=range(-1,3,.05),rows=[];for(const e of es){const a=epoch(rec.t,p,e,rel,1),b=epoch(rec.t,t,e,rel,1);if(!a||!b)continue;let j=20;for(let i=20;i<b.length;i++)if(Math.abs(b[i])>Math.abs(b[j]))j=i;if(Math.abs(b[j])<1e-8)continue;rows.push({e,ret:a[j]/b[j],error:err(a.slice(20),b.slice(20))});}
 if(rows.length){const mid=rec.t.at(-1)/2,early=rows.filter(x=>x.e<mid),late=rows.filter(x=>x.e>=mid);result[kind]={n:rows.length,error:med(rows.map(x=>x.error)),retained:med(rows.map(x=>x.ret)),early:early.length?med(early.map(x=>x.ret)):null,late:late.length?med(late.map(x=>x.ret)):null};}}
 return result;
}
function analyze(rec,out,cfg,onProgress,includeReferenceSeries=false){const event={};for(const k of Object.keys(rec.events))event[k]=epochs(rec,out.y,k,cfg.pre,cfg.post);onProgress?.();
 const P=typeof module!=='undefined'?require('./peak-qc.js'):root.FPXPeakQC;const qc=P.workflowScore(rec,out,includeReferenceSeries);onProgress?.();const prepared=prepareTransientMetrics(rec,out.y,cfg.exclude);out.transientPrepared=prepared;const peaks=transientMetrics(rec,out.y,cfg.prominence,cfg.exclude,true,prepared);onProgress?.();const recovered=recovery(rec,out);onProgress?.();
 return {event,peaks,qc,recovery:recovered,referenceR:out.referenceR,units:out.units,warning:out.warning};}
function rng(seed){let a=seed|0;return ()=>{a|=0;a=a+0x6D2B79F5|0;let x=Math.imul(a^a>>>15,1|a);x=x+Math.imul(x^x>>>7,61|x)^x;return ((x^x>>>14)>>>0)/4294967296;};}
// Deterministic parameter variation for the random example button. The
// underlying generator still accepts exact settings and a reproducible seed.
function randomSyntheticConfig(seed){
 const random=rng(seed^0x51f15e),between=(a,b)=>Math.round((a+(b-a)*random())*10000)/10000;
 return {duration:3600,rate:20,seed,bleach:between(.15,1.05),mismatch:between(.02,.65),motion:between(.003,.075),noise:between(.001,.009),degrade:between(0,.55),coupling:between(0,1.3),biologicalDecline:between(0,.3)};
}
function synthetic(opts={},seed=42){
 const p={duration:3600,rate:20,bleach:.65,mismatch:.3,motion:.035,noise:.003,degrade:.3,coupling:.5,biologicalDecline:0,seed,...opts},rnd=rng(seed),r=+p.rate,n=Math.round(p.duration*r);if(n<100||n>500000||!(r>4))throw Error('Synthetic size or rate out of range');
 const t=range(0,(n-1)/r,1/r),y=new Float64Array(n),x=y.slice(),truth=y.slice(),move=y.slice(),ev=[],sp=[];
 const gaussian=()=>Math.sqrt(-2*Math.log(Math.max(rnd(),1e-12)))*Math.cos(2*Math.PI*rnd());let m=0;for(let i=0;i<n;i++){m=.94*m+.34*gaussian();move[i]=p.motion*m;}
 function add(arr,e,amp,rise,decay){for(let i=Math.max(0,Math.ceil(e*r));i<Math.min(n,(e+8)*r);i++){const d=t[i]-e;arr[i]+=amp*(1-Math.exp(-d/rise))*Math.exp(-d/decay);}}
 // Separate seeded schedules prevent spontaneous events from being cue-locked.
 // A short randomized lead-in permits evoked analysis even in short examples.
 const cueRandom=rng(seed^0x75a260d),spRandom=rng(seed^0x1b7c43a);
 for(let e=30+15*cueRandom();e<p.duration-8;e+=120+60*cueRandom()){
  ev.push(e);const f=1-p.biologicalDecline*e/p.duration;
  add(truth,e,.035*f,.08,.65);add(move,e,p.motion*p.coupling,.1,.8);
 }
 // Independent renewal process: 3 s refractory period + exponential 9 s
 // mean wait (about 5 transients/minute), including occasional cue overlap.
 const wait=()=>3-9*Math.log(Math.max(1e-12,1-spRandom()));
 for(let e=wait();e<p.duration-5;e+=wait()){
  sp.push(e);const f=1-p.biologicalDecline*e/p.duration;
  add(truth,e,(spRandom()<.15?-1:1)*(.012+spRandom()*.035)*f,.05+spRandom()*.08,.3+spRandom()*.8);
 }
 for(let i=0;i<n;i++){const q=t[i]/p.duration,fy=(1+p.bleach*(.7*Math.exp(-t[i]/110)+.3*Math.exp(-t[i]/10)))*(1-p.degrade*q),fx=.8*(1+p.bleach*(.7*Math.exp(-t[i]/(110*(1-p.mismatch*.7)))+.3*Math.exp(-t[i]/(10*(1+p.mismatch*2)))))*(1-p.degrade*q*.5);x[i]=fx*(1+move[i])+p.noise*gaussian();y[i]=fy*(1+truth[i])*(1+move[i]*(1+p.degrade*q))+p.noise*(1+p.degrade*q)*gaussian();}
 return {name:'Synthetic '+seed,t,y,x,rate:r,events:{Cue:ev},truth,truthEvents:{evoked:ev,spontaneous:sp},source:'synthetic',config:p};
}
// Display-only ticks on a conventional 1/2/5 × 10^n scale.
// Display-only full-recording bounds. Keep extreme tails out of the axis calculation
// without changing samples, peak detection or any quantitative metric.
function traceDisplayStats(y){
 const values=finite(y)?Float64Array.from(y):Float64Array.from(y).filter(Number.isFinite);
 if(!values.length)return null;
 const lo=N.quantileInPlace(values,.001),hi=N.quantileInPlace(values,.999);
 let sum=0,n=0;for(const v of values)if(v>=lo&&v<=hi){sum+=v;n++;}
 return {lo,hi,center:n?sum/n:(lo+hi)/2};
}
// Diagnostic paired series are the actual whole-recording QC inputs.
function qcCorrelationSeries(rec,out,w,series){
 if(!series)return null;
 const t=Float64Array.from({length:series.x.length},(_,i)=>rec.t[0]+i/series.rate);
 return {...series,t,recordingDuration:rec.t.at(-1)-rec.t[0]+1/rec.rate};
}
function overlapWindow(series,lo,hi,total,wholeQC=null){
 if(!series)return null;
 const full=lo<=series.t[0]+1e-8&&hi>=total-1e-8;
 const span=full?(series.recordingDuration??(total-series.t[0])):hi-lo;
 // Include every prepared sample at full extent, even a final resampled point
 // lying just beyond the last original sample.
 if(full){lo=-Infinity;hi=Infinity;}
 const xs={t:series.t,x:series.x};
 const after=windowCorrelation({...xs,y:series.y},lo,hi);
 const r=after?.r,points=Number.isFinite(r)?30*clamp((.85-Math.abs(r))/.8,0,1):null;
 let qc=null;
 if(span<300-1e-8){
  qc={value:null,reason:"Slice QC requires at least 5 minutes"};
 }else if(full&&wholeQC&&Number.isFinite(wholeQC.value)){
  qc={value:wholeQC.value,peakPoints:wholeQC.components.find(c=>c.key==='peak_quality')?.points,referencePoints:wholeQC.components.find(c=>c.key==='reference_overlap')?.points};
 }else if(series.peakSignal){
  const shared=typeof module!=='undefined'?require('./peak-qc-shared.js'):root.FPSharedPeakQC;
  const bound=(v,upper)=>{let a=0,b=series.t.length;while(a<b){const m=(a+b)>>1;if(series.t[m]<v||(upper&&series.t[m]===v))a=m+1;else b=m;}return a;};
  qc=shared.sliceScore(series.peakSignal.subarray(bound(lo,false),bound(hi,true)),r);
 }
 return {after,points,qc};
}
// Fit both channels independently over the full recording, before reference correction.
function debleachedPair(rec){
 if(!rec?.t?.length||rec.t.length!==rec.y?.length||rec.t.length!==rec.x?.length)throw Error('Paired recording required');
 const params={model:'double',mode:'subtract'},y=bleach(rec.t,rec.y,params).v,x=bleach(rec.t,rec.x,params).v;
 if(y.some(v=>!Number.isFinite(v))||x.some(v=>!Number.isFinite(v)))throw Error('Nonfinite bleaching fit');
 return {x,y};
}
// Pearson correlation and OLS fit in one inclusive time window.
// Fit and bounds use every finite pair; only the displayed dots are thinned.
function windowCorrelation(rec,lo,hi,maxPoints=5000){
 if(!rec?.t?.length||!rec.x||!rec.y)return null;
 const {t,x,y}=rec;
 const bound=(value,upper)=>{let a=0,b=t.length;while(a<b){const m=(a+b)>>1;if(t[m]<value||(upper&&t[m]===value))a=m+1;else b=m;}return a;};
 const start=bound(lo,false),end=bound(hi,true),stride=Math.max(1,Math.ceil((end-start)/Math.max(1,maxPoints)));
 let n=0,mx=0,my=0,sxx=0,syy=0,sxy=0,xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
 const points=[];
 for(let i=start;i<end;i++){
  const a=x[i],b=y[i];if(!Number.isFinite(a)||!Number.isFinite(b))continue;
  n++;const dx=a-mx,dy=b-my;mx+=dx/n;my+=dy/n;sxx+=dx*(a-mx);syy+=dy*(b-my);sxy+=dx*(b-my);
  xmin=Math.min(xmin,a);xmax=Math.max(xmax,a);ymin=Math.min(ymin,b);ymax=Math.max(ymax,b);
  if((i-start)%stride===0||i===end-1)points.push([a,b]);
 }
 if(!n)return null;
 const r=n>1&&sxx>0&&syy>0?Math.max(-1,Math.min(1,sxy/Math.sqrt(sxx*syy))):null;
 const slope=n>1&&sxx>0?sxy/sxx:null;
 return {n,points,xmin,xmax,ymin,ymax,mx,my,r,slope};
}
function niceAxis(min,max,target=4,expand=false){
 if(!Number.isFinite(min)||!Number.isFinite(max)||max<min)return {lo:0,hi:1,step:1,ticks:[0,1]};
 if(max===min){const pad=Math.max(Math.abs(min)*.01,1e-9);min-=pad;max+=pad;}
 const rough=(max-min)/Math.max(1,target),base=10**Math.floor(Math.log10(rough)),step=[1,2,5,10].reduce((a,b)=>Math.abs(Math.log(b*base/rough))<Math.abs(Math.log(a*base/rough))?b:a)*base;
 const lo=expand?Math.floor(min/step+1e-9)*step:min,hi=expand?Math.ceil(max/step-1e-9)*step:max;
 const ticks=[];for(let i=Math.ceil(lo/step-1e-9),end=Math.floor(hi/step+1e-9);i<=end&&ticks.length<50;i++)ticks.push(i*step||0);
 return {lo,hi,step,ticks};
}
const api={VERSION,niceAxis,windowCorrelation,qcCorrelationSeries,overlapWindow,debleachedPair,traceDisplayStats,defaults,step,preset,validateWorkflow,orderError,movedSteps,allowedPositions,insertionPositions,workflowLayout,stageInsertion,filterGapInsertion,reorderedGroup,groupPositions,phaseTypes,editorSteps,compatibleBleaching,hadTimeRange,toggleStep,run,analyze,synthetic,randomSyntheticConfig,epochs,eventTrials,eventStability,transientThresholds,prepareTransientMetrics,transientMetrics,halfPeakTimes,recovery,range,med,sd,mean,filt,irls,wholeZ,rollingZ,iqrReference,frequencyReference,movingAverage,availability,effectiveStep,adaptationNotes,migrateAdaptivePreset};root.FPXCore=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);



