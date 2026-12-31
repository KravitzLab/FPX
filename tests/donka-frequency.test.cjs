const assert=require('node:assert/strict');
const C=require('../assets/core.js');
const preset=C.preset('Donka 2025');
assert.deepEqual(preset.steps.map(s=>s.type),['regress','dff','filter']);
assert(C.validateWorkflow(preset));
assert(C.validateWorkflow({...preset,steps:C.editorSteps(preset.steps)}));
// Direct DFT for a non-power-of-two length, independent of FPX's FFT.
const rate=64,n=173;
const x=Float64Array.from({length:n},(_,i)=>400+Math.sin(i*2*Math.PI*14/rate)+.2*Math.cos(i*2*Math.PI*25/rate));
const y=x.map((v,i)=>500+2.5*(v-400)+.4*Math.sin(i*2*Math.PI*12.3/rate));
function power(a,lo,hi){
 const nn=2**Math.ceil(Math.log2(a.length)),avg=a.reduce((s,v)=>s+v,0)/a.length;let total=0;
 for(let k=1;k<=nn/2;k++){if(k*rate/nn<=lo||k*rate/nn>=hi)continue;let r=0,q=0;
  for(let i=0;i<a.length;i++){r+=(a[i]-avg)*Math.cos(2*Math.PI*k*i/nn);q+=(a[i]-avg)*Math.sin(2*Math.PI*k*i/nn);}
  total+=(k===nn/2?1:4)*(r*r+q*q);
 }
 return total;
}
for(const [lo,hi] of [[10,100],[12,28],[10,rate/2]]) {
 const expected=Math.sqrt(power(y,lo,hi)/power(x,lo,hi));
 assert(Math.abs(C.frequencyReference(x,y,rate,lo,hi).scale-expected)<1e-12);
}
assert(Math.abs(C.frequencyReference(x,x.map(v=>500+2.5*(v-400)),rate).scale-2.5)<1e-12);
for(const r of [5,10,15,20,20+1e-10]){
 const recording={rate:r,x};assert.equal(C.availability(recording,preset),'');assert.equal(C.effectiveStep(recording,preset.steps[0]).step.params.method,'ols');
}
assert.equal(C.availability({rate:30,x:null},preset),'');
assert(C.adaptationNotes({rate:30,x:null},preset).some(n=>n.includes('No UV')));
assert.throws(()=>C.frequencyReference(new Float64Array(n).fill(400),y,rate),/usable high-frequency power/);
const rec=C.synthetic({duration:600,rate:30},73),out=C.run(rec,preset);
assert.equal(C.availability(rec,preset),'');
assert.deepEqual(out.y,C.run(rec,{...preset,steps:C.editorSteps(preset.steps)}).y);
assert(out.y.every(Number.isFinite));assert.equal(out.units,'% ΔF/F');assert.deepEqual(out.traceStages,['regress','dff','filter']);
for(const rate of [5,10,15,20,30]){
 const r=C.synthetic({duration:120,rate},91);
 for(const name of ['Simpson 2024','Donka 2025']){
  const w=C.preset(name),out=C.run({...r,source:'file'},w),notes=C.adaptationNotes(r,w),effective={...w,steps:w.steps.map(s=>C.effectiveStep(r,s).step)};
  assert(out.y.every(Number.isFinite),name+' at '+rate);
  assert.deepEqual(out.y,C.run(r,effective).y);
  assert.equal(notes.length,rate<=20?1:0);
  assert.equal(C.availability(r,w),'');
  assert.equal(w.steps[0].params.method,name==='Donka 2025'?'frequency':undefined);
 }
}
const metrics=C.analyze(rec,out,{pre:3,post:5,prominence:2.5,exclude:5},null,true);
assert(metrics.qc);assert(metrics.peaks);assert(metrics.event.Cue);
console.log('Donka FFT scaling, Nyquist guards, and complete workflow passed.');
