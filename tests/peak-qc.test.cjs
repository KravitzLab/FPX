'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),zlib=require('node:zlib'),P=require('../assets/peak-qc'),T=require('../assets/technical-qc'),C=require('../assets/core.js'),I=require('../assets/import.js');
const near=(a,b,tol)=>assert(Math.abs(a-b)<tol,`${a} vs ${b}`);
const r=C.synthetic({duration:180,rate:10,noise:.002,motion:.003,bleach:.1,degrade:0},42);
const q=P.score(r);
assert.equal(q.original.value,55);near(q.peak.value,89.36449452187819,1e-6);
near(q.peak.features.excess,6.570835282064511,1e-7);
near(q.peak.features.ratio,2.2039060207690504,1e-7);
assert.deepEqual(q.peak.components.map(c=>c.max),[50,30,20]);
near(q.peak.value,q.peak.components.reduce((s,c)=>s+c.points,0),1e-10);
const reversed={...r,y:r.y.map(v=>2-v)};
assert(P.features(reversed).peakQuality < q.peak.features.peakQuality);
const bad={...r,x:r.x.map(()=>1)};assert.equal(P.score(bad).peak.value,null);
const short={...r,t:r.t.slice(0,300),x:r.x.slice(0,300),y:r.y.slice(0,300)};assert.equal(P.score(short).peak.value,null);
// All real bundled examples score; verify frozen results against the original engine.
const expected=[[83,79.0,83.0],[76,48.1,74.5],[91,82.7,93.6],[88,79.2,71.6],[79,93.9,87.8],[56,41.1,50.4],[98,69.1,97.9],[86,66.6,77.9],[94,72.1,96.2],[49,69.8,80.9]];
for(let i=1;i<=10;i++){
 const raw=zlib.gunzipSync(Buffer.from(fs.readFileSync(__dirname+'/../samples/mason-'+i+'.gz.b64','utf8'),'base64')).toString('utf8');
 const rec=I.parseCSV(raw,'Mason '+i,'s'),q=P.score(rec),t=T.score(rec);
 assert.equal(q.original.value,expected[i-1][0]);near(t.value,expected[i-1][1],.06);near(q.peak.value,expected[i-1][2],.06);
}
console.log('Three recording scores: synthetic, polarity, missing data, and all ten real examples passed.');

// Same processing, positive-affine normalization only: identical QC.
const scores=[];
for(const mode of ['whole','percentile','null']){
 const w=C.preset('FPViz original');w.steps.find(s=>s.type==='z').params.mode=mode;
 const out=C.run(r,w),q=P.workflowScore(r,out);assert(Number.isFinite(q.value));scores.push(q.value);assert(q.features.noise>0);
}
near(scores[0],scores[1],1e-8);near(scores[0],scores[2],1e-8);
const other=P.workflowScore(r,C.run(r,C.preset('Pyfiber 2023')));assert(Math.abs(other.value-scores[0])>.01);
console.log('Workflow QC: normalization invariance and processing sensitivity passed.');

// Production workflow scorer: flags independent of score, identical to FPViz.
const Shared=require('../assets/peak-qc-shared');
const out=C.run(r,C.preset('FPViz original'));
const current=Shared.score(r,out,true),without=Shared.score(r,out,false,false);
assert.equal(current.protocol,'peak-quality-workflow-70-30-v1');
assert.deepEqual(current.components.map(c=>c.max),[70,30]);
near(current.value,without.value,1e-10);
near(current.components[0].points,.7*current.features.peakQuality,1e-10);
assert.deepEqual(Shared.REVIEW_THRESHOLDS,{highFraction:.4,sharpMax:12,motion:.85});
assert.equal(current.review.highFraction,current.spectrum.fraction);
assert(Array.isArray(current.review.flags));
console.log('70/30 production score and review-only independence passed.');
const rate5=C.synthetic({duration:180,rate:5,noise:.002,motion:.003,bleach:.1,degrade:0},42);
near(Shared.review(rate5).highThreshold,2/15,1e-10);
near(current.review.highThreshold,.4,1e-10);
assert.equal(Shared.review(rate5,true).spectrum.fraction,Shared.review(rate5).highFraction);
