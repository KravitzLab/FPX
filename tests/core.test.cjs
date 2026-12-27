const assert=require('node:assert/strict');const C=require('../assets/core.js'),I=require('../assets/import.js'),fs=require('fs'),zlib=require('zlib');
const cfg={pre:3,post:5,prominence:1.5,exclude:5};
const a=C.synthetic({duration:120,rate:20},42),b=C.synthetic({duration:120,rate:20},42);assert.deepEqual(a.y,b.y);
for(const name of ['FPViz legacy','Double + OLS','Double + IRLS','Direct IRLS']){const q=C.run(a,C.preset(name));assert.equal(q.y.length,a.t.length);assert(q.y.every(Number.isFinite));const m=C.analyze(a,q,cfg);assert(m.event.Cue.n>0);assert(m.peaks.rate>=0);if(name!=='FPViz legacy')assert(Number.isFinite(m.recovery.traceNRMSE));}
const invalid={name:'Invalid',steps:[C.step('dff')]};assert.throws(()=>C.validateWorkflow(invalid),/requires/);
for(const method of ['ols','irls','lowess']){const q=C.run(a,{name:'test',steps:[C.step('bleach',{model:'single'}),C.step('regress',{method}),C.step('dff'),C.step('filter',{mode:'band',cutoff:.1,high:2})]});assert(q.y.every(Number.isFinite));}
const t=Float64Array.from({length:1000},(_,i)=>i===0?1:1);const h=C.filt(t,20,{mode:'high',cutoff:2,order:2,high:4});assert(Math.max(...h.map(Math.abs))<1e-8);
const csv='Time_ms,Fluorescence,Isosbestic,Event_cue\n'+Array.from({length:100},(_,i)=>[i*50,1+Math.sin(i/10),1+Math.cos(i/10),i===30?1:0].join(',')).join('\n');const rec=I.parseCSV(csv,'test.csv');assert(Math.abs(rec.rate-20)<1e-9);assert.deepEqual(rec.events.cue,[1.5]);assert.equal(rec.t.length,100);
for(let i=1;i<=3;i++){const file=fs.readFileSync(__dirname+'/../samples/mason-'+i+'.gz.b64','utf8'),raw=zlib.gunzipSync(Buffer.from(file,'base64')).toString();const r=I.parseCSV(raw,'Mason '+i,'s');assert(r.t.length>10000);assert(Object.values(r.events).flat().length>=5);for(const n of ['FPViz legacy','Double + OLS','Double + IRLS'])assert(C.run(r,C.preset(n)).y.every(Number.isFinite));}
console.log('Core, import, sample and pipeline tests passed.');


// Worker subset scheduling: a changed workflow must not rerun unrelated pairs.
{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),sent=[],called=[];
 const self={postMessage:m=>sent.push(m)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/worker.js'),'utf8'),{self,importScripts(){},FPXCore:{run(r,w){called.push([r.id,w.id]);return {y:[1]};},analyze(){return {warning:[]};}}});
 self.onmessage({data:{records:[{id:'r1'},{id:'r2'}],workflows:[{id:'w1'},{id:'w2'}],cfg:{},jobs:[{recordId:'r1',workflowId:'w2'},{recordId:'r2',workflowId:'w1'}]}});
 require('node:assert/strict').deepEqual(called,[['r1','w2'],['r2','w1']]);
 require('node:assert/strict').equal(sent[1].total,2);require('node:assert/strict').equal(sent[2].type,'complete');
 console.log('Selective worker jobs passed.');
}

// The editor permits only structurally valid moves; filter positions remain flexible.
{
 const w=C.preset('Double + OLS'),steps=w.steps;
 assert.deepEqual(C.allowedPositions(steps,0),[0,1]);
 assert.deepEqual(C.allowedPositions(steps,1),[0,1,2,3,4]);
 assert.deepEqual(C.allowedPositions(steps,2),[1,2]);
 assert.deepEqual(C.allowedPositions(steps,3),[3]);
 assert.deepEqual(C.allowedPositions(steps,4),[4]);
 assert.match(C.orderError(steps.map((s,i)=>i===2?{...s,enabled:false}:s)),/requires regression/);
 assert.match(C.orderError(steps.filter(s=>s.type!=='regress')),/requires regression/);
 assert.deepEqual(C.insertionPositions(steps,C.step('regress')),[]);
 assert.deepEqual(C.insertionPositions(steps,C.step('filter')),[0,1,2,3,4,5]);
 assert.deepEqual(C.insertionPositions(steps.filter(s=>s.type!=='bleach'),C.step('bleach')),[0,1]);
 function permutations(a){return a.length?a.flatMap((v,i)=>permutations(a.filter((_,j)=>j!==i)).map(rest=>[v,...rest])):[[]];}
 for(const seq of permutations(steps)){
  let valid=true;try{C.validateWorkflow({name:'permutation',steps:seq});}catch{valid=false;}
  assert.equal(!C.orderError(seq),valid);
  if(valid)for(let from=0;from<seq.length;from++)for(const to of C.allowedPositions(seq,from))assert.doesNotThrow(()=>C.validateWorkflow({name:'move',steps:C.movedSteps(seq,from,to)}));
 }
 const disabled=steps.map((s,i)=>i===0?{...s,enabled:false}:s);
 assert.deepEqual(C.allowedPositions(disabled,0),[0,1]);
 console.log('Workflow sandbox order, dependency and filter-placement tests passed.');
}
