'use strict';
(function(root){
const N=typeof module!=='undefined'?require('./numerics.js'):root.FPVizNumerics;
const T=typeof module!=='undefined'?require('./technical-qc.js'):root.FPXTechnicalQC;
const Q=typeof module!=='undefined'?require('./fpviz-qc.js'):root.FPVizEngine;
const PROTOCOL='peak-quality-50-30-20-v1',clamp=x=>Math.max(0,Math.min(1,x));
const med=x=>N.quantileInPlace(Float64Array.from(x),.5);
const quant=(x,p)=>N.quantileInPlace(Float64Array.from(x),p);
function detrend(x){
 const n=x.length,half=75,at=i=>x[i<0?-i-1:i>=n?2*n-i-1:i];let sum=0;
 for(let i=-half;i<=half;i++)sum+=at(i);
 return Float64Array.from(x,(v,i)=>{const y=v-sum/151;sum+=at(i+half+1)-at(i-half);return y;});
}
function excursions(z,k){
 const center=med(z),peaks=[];
 for(const [i,p] of N.findPeaks(z,0,z.length,1e-12)){
  if(i<15||i+15>=z.length)continue;
  const h=Math.min(p,z[i]-center,z[i]-med(z.subarray(i-15,i)),z[i]-med(z.subarray(i+1,i+16)));
  if(h<1e-12)continue;
  const cut=z[i]-.5*h;let l=i-1,r=i+1,ratio=null;
  while(l>=i-15&&z[l]>cut)l--;
  while(r<=i+15&&z[r]>cut)r++;
  if(l>=i-15&&r<=i+15){
   const rise=i-(l+(cut-z[l])/Math.max(z[l+1]-z[l],1e-15)),decay=r-1+(z[r-1]-cut)/Math.max(z[r-1]-z[r],1e-15)-i;
   if(rise>0&&decay>0)ratio=decay/rise;
  }
  peaks.push({h,ratio});
 }
 const top=peaks.sort((a,b)=>b.h-a.h||(b.ratio??0)-(a.ratio??0)).slice(0,k);
 const heights=Float64Array.from({length:k},(_,i)=>top[i]?.h||0);
 return {height:med(heights),top};
}
function quietNoise(y){
 const d=Float64Array.from({length:y.length-1},(_,i)=>y[i+1]-y[i]);
 const flank=Float64Array.from({length:d.length-4},(_,i)=>(Math.abs(d[i])+Math.abs(d[i+4]))/2),cut=quant(flank,.25);
 const selected=[];for(let i=0;i<flank.length;i++)if(flank[i]<=cut)selected.push(d[i+2]);
 const middle=med(selected);return 1.4826*med(selected.map(v=>Math.abs(v-middle)))/Math.SQRT2;
}
function features(record){
 const y=T.resample5(record.y,record.rate),x=T.resample5(record.x,record.rate),noise=quietNoise(y);
 const a=detrend(y),b=detrend(x);let xy=0,xx=0;
 for(let i=0;i<a.length;i++){xy+=a[i]*b[i];xx+=b[i]*b[i];}
 const slope=xy/Math.max(xx,1e-24),z=N.zeroPhase(a.map((v,i)=>v-slope*b[i]),N.butterworth(2,2,5));
 return peakFeatures(z,noise);
}
function peakFeatures(z,noise){
 const count=z.length/90,floor=Math.floor(count),k=Math.max(5,count-floor===.5?floor+floor%2:Math.round(count));
 const pos=excursions(z,k),neg=excursions(z.map(v=>-v),k);
 const ratios=pos.top.map(p=>p.ratio).filter(v=>v!==null);
 const ratio=ratios.length>=5?Math.exp(med(ratios.map(Math.log))):null;
 const excess=Math.max(0,pos.height-neg.height)/Math.max(noise,1e-12);
 const shape=ratio===null?0:clamp(Math.log(ratio)/Math.log(1.2));
 return {positive:pos.height,negative:neg.height,noise,excess,ratio,shape,shapeCount:ratios.length,k,peakQuality:100*clamp(excess/6)*(.8+.2*shape)};
}
function original(record){
 const e=Q.createEngine(),lines=['Time,Fluorescence,Isosbestic'];
 for(let i=0;i<record.t.length;i++)lines.push([record.t[i],record.y[i],record.x[i]].join(','));
 e('load',{text:lines.join('\n'),name:'recording.csv',unit:'s'});e('fit',{fitMethod:'fast'});e('motion',{method:'ols'});
 const q=e('quality_data',{})[0].score;
 return {value:q.value,base:q.base,protocol:q.protocol,reason:q.reason??null,factors:q.factors,caps:q.caps};
}
function score(record){
 let old={value:null,reason:'Original FPViz QC unavailable'},peak={protocol:PROTOCOL,value:null,components:[]};
 try{old=original(record);}catch(e){old.reason=e.message;}
 const tech=record.technicalQC||T.score(record);
 peak.warnings=tech.warnings;
 if(tech.value===null)return {original:old,peak:{...peak,reason:tech.reason}};
 try{
  const f=features(record),factor=key=>old.factors?.find(v=>v.key===key);
  const power=factor('low_fraction'),reference=factor('reference_r');
  // Missing original peaks do not veto the new score; its peak term handles sparse signals.
  if(!Number.isFinite(power?.points)||!Number.isFinite(reference?.points))throw Error('Power or reference overlap not estimable');
  const components=[{name:'Peak quality',max:50,quality:f.peakQuality},{name:'Low-frequency power',max:30,quality:100*power.points/power.weight,raw:power.value},{name:'Reference overlap',max:20,quality:100*reference.points/reference.weight,raw:reference.value}].map(c=>({...c,points:c.max*c.quality/100}));
  peak={...peak,features:f,components,value:components.reduce((sum,c)=>sum+c.points,0)};
 }catch(e){peak.reason=e.message;}
 return {original:old,peak};
}
// Workflow score uses the actual processed trace, with the acquisition noise
// floor converted to processed units. Filtering cannot erase that floor.
const rawCache=new WeakMap();
function workflowScore(record,out){
 const result={protocol:'peak-quality-workflow-50-30-20-v1',value:null,components:[]};
 try{
  let raw=rawCache.get(record);
  if(!raw){const guard=T.score(record);raw={guard,noise:guard.value===null?null:quietNoise(T.resample5(record.y,record.rate)),ref:guard.value===null?null:detrend(T.resample5(record.x,record.rate))};rawCache.set(record,raw);}
  result.warnings=raw.guard.warnings;
  if(raw.guard.value===null)throw Error(raw.guard.reason);
  const gain=out.qcGain;
  if(!(gain>0)||!Number.isFinite(gain))throw Error('Processed noise scale unavailable');
  // Express the trace in input-equivalent units to preserve invariance to
  // constant positive scaling/offset; variable denominators use median gain.
  const center=med(out.y),v=out.y.map(y=>(y-center)/gain);
  if(!v.some(y=>y!==v[0]))throw Error('Processed trace is flat');
  const z=T.resample5(v,record.rate),noise=Math.max(raw.noise,quietNoise(z));
  const f=peakFeatures(z,noise);
  const power=Q.workflowLowPower(v,record.rate),r=N.regression(raw.ref,detrend(z)).r;
  if(!Number.isFinite(power)||!Number.isFinite(r))throw Error('Power or residual reference overlap not estimable');
  const components=[{name:'Peak quality',max:50,quality:f.peakQuality},{name:'Low-frequency power',max:30,quality:100*clamp((power-.5)/.4),raw:power},{name:'Residual reference overlap',max:20,quality:100*clamp((.85-Math.abs(r))/.8),raw:r}].map(c=>({...c,points:c.max*c.quality/100}));
  return {...result,features:f,components,value:components.reduce((sum,c)=>sum+c.points,0)};
 }catch(e){return {...result,reason:e.message};}
}
const api={PROTOCOL,features,original,score,workflowScore};root.FPXPeakQC=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
