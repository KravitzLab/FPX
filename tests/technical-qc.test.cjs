'use strict';
const assert=require('node:assert/strict'),T=require('../assets/technical-qc.js'),C=require('../assets/core.js'),I=require('../assets/import.js');
function fixture(rate){
 const t=Float64Array.from({length:Math.round(180*rate)},(_,i)=>i/rate),y=new Float64Array(t.length),x=y.slice();let state=42;
 const next=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296-.5;};
 for(let i=0;i<t.length;i++){const v=t[i];y[i]=1.1+.012*Math.sin(2*Math.PI*.3*v)+.002*Math.cos(2*Math.PI*2.3*v)+.003*next();x[i]=.9+.009*Math.sin(2*Math.PI*.3*v+.2)+.002*next();}
 return {t,y,x,rate};
}
const close=(a,b,tol)=>assert(Math.abs(a-b)<tol,`${a} vs ${b}`);
// Reference values from independent SciPy resample_poly, sosfiltfilt, and NumPy quantiles.
const expected=[[5,0.0015563416800824421,0.010302968179499999,0.3028322440087146],[10,0.0013035404932932302,0.010178682936204813,0.3064091308165058],[20,0.0013581766339715335,0.01010522766321334,0.4427244582043343],[30,0.0012871003283786194,0.01010377942837321,0.4604157452454666],[19.7,0.0012043291152856789,0.010154776616893573,0.4029850746268656]];
for(const [rate,...values] of expected){
 const record=fixture(rate),s=T.score(record);
 assert.equal(s.components.length,3);assert(s.value>=0&&s.value<=100);
 s.components.forEach((c,i)=>close(c.raw,values[i],1e-8));
 close(s.additiveValue,s.components.reduce((a,c)=>a+c.points,0),1e-9);
 close(s.value,100*(1-Math.sqrt(s.components.reduce((a,c)=>a+c.max/100*c.risk**2,0))),1e-9);
 const gain={...record,y:record.y.map(x=>x*100),x:record.x.map(x=>x*2)};
 close(T.score(gain).value,s.value,1e-7);
}
const clean=C.synthetic({duration:180,rate:10,noise:.001,motion:.003,bleach:.1,degrade:0},42),noisy=C.synthetic({duration:180,rate:10,noise:.03,motion:.003,bleach:.1,degrade:0},42);
assert(T.score(clean).value>T.score(noisy).value+15);
const previous=T.score(clean);C.run(clean,C.preset('FPViz original'));C.run(clean,C.preset('Keevers 2025'));assert.deepEqual(T.score(clean),previous);
const r=fixture(10),constant={...r,y:r.y.map(()=>1)};assert.equal(T.score(constant).value,null);assert.match(T.score(constant).reason,/Constant/);
assert.equal(T.score({...r,rate:2}).value,null);
assert.equal(T.score({...r,t:r.t.slice(0,300),y:r.y.slice(0,300),x:r.x.slice(0,300)}).value,null);
const h={...r,y:r.y.slice()};h.y.fill(h.y[19],20,40);assert(T.score(h).warnings.some(w=>w.includes('repeated samples')));
const clip={...r,y:r.y.slice()};const threshold=Array.from(clip.y).sort((a,b)=>a-b)[Math.floor(.95*clip.y.length)];clip.y=clip.y.map(v=>Math.min(v,threshold));assert(T.score(clip).warnings.some(w=>w.includes('possible clipping')));
const g={...r,t:r.t.map((v,i)=>v+(i>800?2:0))};assert(T.score(g).warnings.some(w=>w.includes('timestamp gap')));
const raw='Time_s,Fluorescence,Isosbestic\n'+Array.from(r.t,(t,i)=>[t+(i>1500?2:0),h.y[i],r.x[i]].join(',')).join('\n');const imported=I.parseCSV(raw,'test.csv');assert(imported.integrity.signal.gaps===1);assert(imported.integrity.signal.longestHold>=2);assert(imported.integrity.retainedFraction<1);assert(T.score(imported).warnings.some(w=>w.includes('longest continuous segment')));
console.log('Technical QC numerical parity, fixed score, gain invariance, noise and integrity tests passed.');
