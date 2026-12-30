const assert=require('node:assert/strict');const C=require('../assets/core.js'),I=require('../assets/import.js'),fs=require('fs'),zlib=require('zlib');
const cfg={pre:3,post:5,prominence:1.5,exclude:5};
const a=C.synthetic({duration:120,rate:20},42),b=C.synthetic({duration:120,rate:20},42);assert.deepEqual(a.y,b.y);
for(const name of ['FPViz original','Double + OLS','Double + IRLS','Direct IRLS']){const q=C.run(a,C.preset(name));assert.equal(q.y.length,a.t.length);assert(q.y.every(Number.isFinite));const m=C.analyze(a,q,cfg);assert(m.event.Cue.n>0);assert(Number.isFinite(m.qc.value));assert(m.peaks.rate>=0);if(name!=='FPViz original')assert(Number.isFinite(m.recovery.traceNRMSE));}
const invalid={name:'Invalid',steps:[C.step('dff')]};assert.throws(()=>C.validateWorkflow(invalid),/requires/);
for(const method of ['ols','irls','lowess']){const q=C.run(a,{name:'test',steps:[C.step('bleach',{model:'single'}),C.step('regress',{method}),C.step('dff'),C.step('filter',{mode:'band',cutoff:.1,high:2})]});assert(q.y.every(Number.isFinite));}
const t=Float64Array.from({length:1000},(_,i)=>i===0?1:1);const h=C.filt(t,20,{mode:'high',cutoff:2,order:2,high:4});assert(Math.max(...h.map(Math.abs))<1e-8);
const csv='Time_ms,Fluorescence,Isosbestic,Event_cue\n'+Array.from({length:100},(_,i)=>[i*50,1+Math.sin(i/10),1+Math.cos(i/10),i===30?1:0].join(',')).join('\n');const rec=I.parseCSV(csv,'test.csv');assert(Math.abs(rec.rate-20)<1e-9);assert.deepEqual(rec.events.cue,[1.5]);assert.equal(rec.t.length,100);
for(let i=1;i<=10;i++){const file=fs.readFileSync(__dirname+'/../samples/mason-'+i+'.gz.b64','utf8'),raw=zlib.gunzipSync(Buffer.from(file,'base64')).toString();const r=I.parseCSV(raw,'Mason '+i,'s');assert(r.t.length>10000);assert(Object.values(r.events).flat().length>=5);for(const n of ['FPViz original','Double + OLS','Double + IRLS'])assert(C.run(r,C.preset(n)).y.every(Number.isFinite));}
console.log('Core, import, sample and pipeline tests passed.');


// Worker subset scheduling: a changed workflow must not rerun unrelated pairs.
{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),sent=[],called=[];
 const self={postMessage:m=>sent.push(m)};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/worker.js'),'utf8'),{self,importScripts(){},FPXCore:{run(r,w,tick){called.push([r.id,w.id]);tick();return {y:[1]};},analyze(r,o,c,tick){for(let i=0;i<4;i++)tick();return {warning:[]};}}});
 self.onmessage({data:{records:[{id:'r1'},{id:'r2'}],workflows:[{id:'w1'},{id:'w2'}],cfg:{},jobs:[{recordId:'r1',workflowId:'w2'},{recordId:'r2',workflowId:'w1'}]}});
 require('node:assert/strict').deepEqual(called,[['r1','w2'],['r2','w1']]);
 const results=sent.filter(m=>m.type==='result'),progress=sent.filter(m=>m.type==='progress');
 assert.equal(results[1].total,2);assert.equal(sent.at(-1).type,'complete');
 assert.deepEqual(progress.map(m=>m.doneUnits),Array.from({length:11},(_,i)=>i));assert(progress.every(m=>m.totalUnits===10));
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

// Filter gaps are a representation of the same flat execution order.
{
 for(const name of ['FPViz original','Double + OLS','Double + IRLS','Direct IRLS']){
  const steps=C.preset(name).steps,{main,slots,groups}=C.workflowLayout(steps);
  const combined=slots.flatMap((filters,gap)=>[...filters,...(gap<main.length?[main[gap]]:[])]);
  assert.deepEqual(combined,steps.map((_,i)=>i));assert.equal(groups.length,3);
  for(let gap=0;gap<slots.length;gap++){
   const at=C.filterGapInsertion(steps,gap),next=steps.slice();next.splice(at,0,C.step('filter'));
   assert.equal(C.orderError(next),'');assert.equal(C.workflowLayout(next).slots[gap].length,slots[gap].length+1);
  }
  for(const g of groups)for(const type of Object.keys(C.defaults)){
   const at=C.stageInsertion(steps,g,type);
   if(at>=0){assert(C.phaseTypes[g.phase].includes(type));const next=steps.slice();next.splice(at,0,C.step(type));assert.equal(C.orderError(next),'');}
  }
 }
 const steps=[C.step('bleach'),C.step('filter'),C.step('bleach',{model:'single'}),C.step('filter'),C.step('regress'),C.step('dff'),C.step('z'),C.step('filter')];
 const {groups,slots}=C.workflowLayout(steps);assert.deepEqual(slots, [[],[1],[3],[],[],[7]]);
 assert.deepEqual(C.groupPositions(steps,groups[0].indices,0),[0,1]);
 const swapped=C.reorderedGroup(steps,groups[0].indices,0,1);assert.equal(swapped[0].params.model,'single');assert.strictEqual(swapped[1],steps[1]);assert.strictEqual(swapped[3],steps[3]);assert.equal(C.orderError(swapped),'');
 assert.deepEqual(C.groupPositions(steps,groups[2].indices,0),[0]);
 const filtersOnly=[C.step('filter')];assert.equal(C.workflowLayout(filtersOnly).groups.length,3);assert.equal(C.filterGapInsertion(filtersOnly,0),1);
 for(let from of [1,3,7])for(let to of C.allowedPositions(steps,from)){const next=C.movedSteps(steps,from,to);assert.equal(C.orderError(next),'');assert.deepEqual(next.filter(s=>s.type!=='filter'),steps.filter(s=>s.type!=='filter'));}
 console.log('Separate filter timeline and sandbox insertion tests passed.');
}

// Individual AUC values use exactly the same windows, interpolation and pre-event
// Z-scoring as the event-aligned average (not a second normalization).
{
 const rec=C.synthetic({duration:120,rate:20},91),out=C.run(rec,C.preset('Double + OLS')),x=C.eventTrials(rec,out.y,'Cue',3,5),m=C.epochs(rec,out.y,'Cue',3,5);
 assert.equal(x.rows.length,m.n);assert.equal(x.events.length,m.n);assert.deepEqual(m.trials.map(v=>v.time),x.events);assert.deepEqual(x.rel,m.rel);
 for(let j=0;j<x.rel.length;j++)assert(Math.abs(x.rows.reduce((v,row)=>v+row[j]/x.rows.length,0)-m.curve[j])<1e-10);
 const edge={...rec,events:{Cue:[0,12,rec.t.at(-1)]}};assert.deepEqual(C.eventTrials(edge,out.y,'Cue',3,5).events,[12]);
 assert.equal(C.eventTrials(rec,out.y,'missing',3,5).rows.length,0);
 const meanAUC=C.mean(m.trials.map(v=>v.auc));assert.equal(m.meanAUC,meanAUC);let area=0;for(let j=1;j<m.rel.length;j++)if(m.rel[j-1]>=0)area+=(m.curve[j-1]+m.curve[j])*(m.rel[j]-m.rel[j-1])/2;
 assert(Math.abs(meanAUC-area)<1e-9);
 assert.deepEqual(C.epochs(edge,out.y,'Cue',3,5).trials.map(t=>t.time),[12]);assert.deepEqual(C.epochs(rec,out.y,'missing',3,5).trials,[]);
 const t=C.range(0,50,.05),y=t.map((v,i)=>v>=10&&v<=15?3+2*(v-10):v>=30&&v<=35?3-(v-30):(v>=7&&v<10||v>=27&&v<30)?3+(i%2?1:-1):3),fixture={t,events:{test:[0,10,30,50]}};
 const exact=C.epochs(fixture,y,'test',3,5),localSD=Math.sqrt(60/59);assert.equal(exact.n,2);assert.deepEqual(exact.trials.map(v=>v.time),[10,30]);assert(Math.abs(exact.trials[0].auc-25/localSD)<1e-9);assert(Math.abs(exact.trials[1].auc+12.5/localSD)<1e-9);assert(Math.abs(exact.trials[0].peak-10/localSD)<1e-9);assert(Math.abs(exact.trials[1].peak)<1e-9);
 assert.equal(exact.normalization,'pre-event-z');assert.equal(exact.units,'Z');assert.equal(exact.baselineSeconds,3);assert.equal(exact.excludedBaseline,0);
 const rows=C.eventTrials(fixture,y,'test',3,5).rows;for(const row of rows){const b=row.filter((_,i)=>exact.rel[i]<0);assert(Math.abs(C.mean(b))<1e-12);assert(Math.abs(C.sd(b)-1)<1e-12);}
 const scaled=C.epochs(fixture,y.map(v=>100*v+7),'test',3,5);for(let i=0;i<exact.curve.length;i++)assert(Math.abs(exact.curve[i]-scaled.curve[i])<1e-10);
 const flat=C.epochs(fixture,y.map(()=>3),'test',3,5);assert.equal(flat.n,0);assert.equal(flat.excludedBaseline,2);assert.equal(flat.curve,null);
 console.log('Evoked trial AUC, signed area, edge exclusion and alignment tests passed.');
}

// The unified editor supplies disabled placeholders while preserving execution.
{
 const rec=C.synthetic({duration:120,rate:20},104);
 for(const name of ['FPViz original','Double + OLS','Double + IRLS','Direct IRLS']){
  const w=C.preset(name),steps=C.editorSteps(w.steps);
  assert.equal(steps.length,9);assert.equal(steps.filter(s=>s.type==="filter").length,5);assert.deepEqual(C.editorSteps(steps),steps);
  assert.deepEqual(steps.filter(s=>s.enabled),w.steps);
  assert.deepEqual(C.run(rec,w).y,C.run(rec,{...w,steps}).y);
  const reg=steps.findIndex(s=>s.type==='regress'),dff=steps.findIndex(s=>s.type==='dff'),off=C.toggleStep(steps,reg);
  assert.equal(off.error,'');assert.equal(off.steps[reg].enabled,false);assert.equal(off.steps[dff].enabled,false);
  const on=C.toggleStep(off.steps,dff);assert.equal(on.error,'');assert(on.steps[reg].enabled&&on.steps[dff].enabled);
  const f=steps.findIndex(s=>s.type==='filter'&&s.enabled);assert.equal(C.toggleStep(steps,f).steps[f].enabled,false); const all=steps.map(s=>s.type==='filter'?{...s,enabled:true}:s);assert.equal(C.orderError(all),'');assert.equal(C.run(rec,{...w,steps:all}).traceStages.filter(t=>t==='filter').length,5);
  for(const to of C.allowedPositions(steps,f))assert.equal(C.orderError(C.movedSteps(steps,f,to)),'');
 }
 const old=C.preset('Double + OLS');old.steps[0].params.start=5;old.steps[0].params.end=60;
 assert(C.hadTimeRange(old.steps));const migrated=C.editorSteps(old.steps);assert(!C.hadTimeRange(migrated));
 assert.deepEqual(C.run(rec,old).y,C.run(rec,C.preset('Double + OLS')).y);
 console.log('Single-row editor, optional steps, full-recording fits and dependencies passed.');
}

(async()=>{
 const file={name:'test.csv',text:async()=>csv};
 const one=await I.importSingle([file]);assert.equal(one.record.name,'test.csv');
 await assert.rejects(I.importSingle([file,file]),/Multiple recordings/);
 const importProgress=[];const multi=await I.importFiles([file,{...file,name:'second.csv'}],'auto',p=>importProgress.push(p));assert.equal(importProgress[0].fraction,0);assert.equal(importProgress.at(-1).fraction,1);assert(importProgress.every((p,i)=>i===0||p.fraction>=importProgress[i-1].fraction));assert(importProgress.some(p=>p.phase==='Parsing'&&p.fraction>.5));assert.equal(multi.records.length,2);assert.deepEqual(multi.records.map(r=>r.name),['test.csv','second.csv']);
 await assert.rejects(I.importSingle([{name:'bad.csv',text:async()=> 'bad'}]),/detect|valid/);
 // Two RWD sessions with the same filenames must keep their events separate.
 const aligned='TimeStamp,Events,CH1-410,CH1-470\n'+Array.from({length:300},(_,i)=>[i*100,i===50?'Input1*2*0':i===51?'Input1*2*1':'',80+i/100,100+Math.sin(i/10)].join(',')).join('\n');
 const mk=(name,relative,text)=>({name,webkitRelativePath:relative,text:async()=>text});
 const recording=await I.importFiles([
 mk('Fluorescence.csv','A/session/Fluorescence.csv',aligned),
 mk('Events.csv','A/session/Events.csv','TimeStamp,Name,State\n10025,Input1,0\n10125,Input1,1'),
 mk('Fluorescence_copy.csv','A/session/Fluorescence_copy.csv',aligned),
 mk('Fluorescence.csv','B/session/Fluorescence.csv',aligned),
 mk('Events.csv','B/session/Events.csv','TimeStamp,Name,State\n20050,Input1,0\n20550,Input1,1'),
 mk('Fluorescence.csv','C/session/Fluorescence.csv',aligned),
 mk('Events.csv','C/session/Events.csv','invalid')
 ]);
 assert.equal(recording.records.length,2);assert.equal(recording.errors.length,1);
 assert.equal(recording.records[0].eventSource,'Events.csv');assert(Math.abs(recording.records[0].events.pulse100[0]-10.025)<1e-9);
 assert(Math.abs(recording.records[1].events.pulse500[0]-20.05)<1e-9);assert(!recording.records[1].events.pulse100);
 // Folder drag-and-drop must support both APIs, multiple roots and multiple directory batches.
 const ff=(name,text)=>({name,size:text.length,text:async()=>text,arrayBuffer:async()=>Buffer.from(text).buffer});
 const legacyFile=(name,text,fail=false)=>({name,isFile:true,file(ok,err){if(fail)err(Error('Access denied'));else ok(ff(name,text));}});
 const legacyDir=(name,batches)=>({name,isDirectory:true,createReader(){let i=0;return {readEntries(ok){ok(batches[i++]??[]);}};}});
 const modernFile=(name,text)=>({name,kind:'file',getFile:async()=>ff(name,text)});
 const modernDir=(name,children)=>({name,kind:'directory',async *values(){yield*children;}});
 const legacy=legacyDir('Legacy',[[legacyDir('Session A',[[legacyFile('Fluorescence.csv',aligned),legacyFile('unreadable.csv','',true)],[legacyFile('Events.csv','TimeStamp,Name,State\n10025,Input1,0\n10125,Input1,1')]])],[legacyDir('Session B',[[legacyFile('Fluorescence.csv',aligned)]])]]);
 const modern=modernDir('Modern',[modernDir('Session C',[modernFile('Fluorescence.csv',aligned),modernFile('Events.csv','TimeStamp,Name,State\n20050,Input1,0\n20550,Input1,1')])]);
 let captured=0;const found=[];
 const dropped=await I.droppedFiles({items:[{kind:'file',getAsFileSystemHandle(){captured++;return Promise.reject(Error('Unsupported'));},webkitGetAsEntry:()=>legacy},{kind:'file',getAsFileSystemHandle(){captured++;return Promise.resolve(modern);},webkitGetAsEntry:()=>null},{kind:'file',getAsFile:()=>ff('standalone.csv',csv)}],files:[]},n=>found.push(n));
 assert.equal(captured,2);assert.equal(dropped.length,6);assert.equal(dropped.scanErrors.length,1);assert.deepEqual(found,[1,2,3,4,5,6]);
 assert(dropped.some(f=>f.path==='Legacy/Session A/Events.csv'));assert(dropped.some(f=>f.path==='Modern/Session C/Fluorescence.csv'));
 const droppedBatch=await I.importFiles(dropped);assert.equal(droppedBatch.records.length,4);assert.equal(droppedBatch.errors.length,1);assert.equal(droppedBatch.records[0].eventSource,'Events.csv');assert.equal(droppedBatch.records[2].eventSource,'Events.csv');
 const flat=await I.droppedFiles({items:[],files:[{...ff('Fluorescence.csv',aligned),webkitRelativePath:'Folder/Session/Fluorescence.csv'}]});assert.equal(flat[0].path,'Folder/Session/Fluorescence.csv');
 await assert.rejects(I.droppedFiles({items:[{kind:'file',getAsFile:()=>ff('Folder','')}],files:[]}),/Browser did not expose this folder/);
 // An unresolved modern handle must not block a working legacy directory.
 const stalled=await I.droppedFiles({items:[{kind:'file',getAsFileSystemHandle:()=>new Promise(()=>{}),webkitGetAsEntry:()=>legacyDir('Stalled',[[legacyFile('Fluorescence.csv',aligned)]])}],files:[]});
 assert.equal(stalled[0].path,'Stalled/Fluorescence.csv');
 const mixed=await I.droppedFiles({items:[{kind:'file',webkitGetAsEntry:()=>legacyDir('Dropped',[[legacyFile('Fluorescence.csv',aligned)]])}],files:[{...ff('Fluorescence.csv',aligned),webkitRelativePath:'Picked/Session/Fluorescence.csv'}]});
 assert.equal((await I.importFiles(mixed)).records.length,2);
 // Directory picker FileLists bypass the drag APIs and preserve nested paths.
 const picked=await I.importFiles([mk('Fluorescence.csv','Picked/Session/Fluorescence.csv',aligned),mk('Events.csv','Picked/Session/Events.csv','TimeStamp,Name,State\n10025,Input1,0\n10125,Input1,1')]);
 assert.equal(picked.records[0].eventSource,'Events.csv');
 const html=fs.readFileSync(__dirname+'/../index.html','utf8');
 assert(/id="folders" type="file" webkitdirectory multiple hidden/.test(html));
 assert.equal((html.match(/data-browse="folder"/g)||[]).length,3);
 assert.equal((html.match(/data-browse="files"/g)||[]).length,3);
 const fallback=await I.importSingle([mk('Fluorescence.csv','D/session/Fluorescence.csv',aligned)]);
 assert.equal(fallback.record.eventSource,'Fluorescence columns');assert.equal(fallback.record.events.pulse100[0],5);
 // ZIP directory entries are lazy; oversized or duplicate members do not reject unrelated recordings.
 const zipped=members=>{
  const locals=[],directory=[];let offset=0;
  for(const {name,text,plainOverride,stored} of members){
   const path=Buffer.from(name),raw=Buffer.from(text),data=stored?raw:zlib.deflateRawSync(raw),plain=plainOverride??raw.length,method=stored?0:8;
   const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(method,8);local.writeUInt32LE(data.length,18);local.writeUInt32LE(plain,22);local.writeUInt16LE(path.length,26);
   const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(method,10);central.writeUInt32LE(data.length,20);central.writeUInt32LE(plain,24);central.writeUInt16LE(path.length,28);central.writeUInt32LE(offset,42);
   locals.push(local,path,data);directory.push(central,path);offset+=local.length+path.length+data.length;
  }
  const dir=Buffer.concat(directory),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(members.length,8);end.writeUInt16LE(members.length,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);return new Blob([...locals,dir,end]);
 };
 const archive=zipped([{name:'A/session/Fluorescence.csv',text:aligned},{name:'A/session/Events.csv',text:'TimeStamp,Name,State\n10025,Input1,0\n10125,Input1,1',stored:true},{name:'A/session/Fluorescence-copy.csv',text:'ignored',plainOverride:299e6},{name:'A/session/Fluorescence_copy2.csv',text:'ignored',plainOverride:299e6},{name:'B/session/Fluorescence.csv',text:aligned},{name:'too-large.csv',text:'invalid',plainOverride:301e6},{name:'corrupt.csv',text:'invalid',plainOverride:2}]);
 const zipFile={name:'batch.zip',size:archive.size,slice:(start,end)=>archive.slice(start,end),arrayBuffer:async()=>{throw Error('Whole archive must not be read');}};
 const entries=await I.zipEntries(zipFile);assert.equal(entries.length,7);assert.equal(typeof entries[0].text,'function');assert.equal(await entries[0].text(),aligned);
 const zipProgress=[],batch=await I.importFiles([zipFile],'auto',p=>zipProgress.push(p));assert.equal(batch.records.length,2);assert.equal(batch.errors.length,2);assert(batch.errors.some(e=>e.includes('Individual ZIP file')));assert(batch.errors.some(e=>e.includes('declared size')));assert.equal(batch.records[0].eventSource,'Events.csv');assert.equal(batch.records[1].eventSource,'Fluorescence columns');assert.equal(zipProgress.at(-1).fraction,1);assert(zipProgress.every((p,i)=>i===0||p.fraction>=zipProgress[i-1].fraction));
 console.log('Single and batch recording import, lazy ZIP extraction beyond aggregate 300 MB, RWD companion isolation, fallback and partial-failure checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1});

// Mean transient half-height kinetics: asymmetric, interpolated, and missing crossings.
{
 const t=[-1,-.5,0,.5,1,1.5,2],wave=[0,1,4,3,2,1,0];
 const k=C.halfPeakTimes(t,wave);
 assert(Math.abs(k.rise-1/3)<1e-9);assert.equal(k.fall,1);
 assert.deepEqual(C.halfPeakTimes(t,null),{rise:null,fall:null});
 const partial=C.halfPeakTimes(t,[0,1,4,3.9,3.8,3.7,3.6]);assert(partial.rise>0);assert.equal(partial.fall,null);
 assert.deepEqual(C.halfPeakTimes(t,[1,1,1,1,1,1,1]),{rise:null,fall:null});
 const m=C.transientMetrics(a,a.y);assert('rise' in m&&'fall' in m);
}
console.log('Mean transient half-height kinetics passed.');

// Automatic time inference prioritizes explicit headers and avoids slow-rate
// misinterpretations of short millisecond recordings.
{
 const I=require('../assets/import.js');
 for(const [header,dt,span,expected] of [
 ['Time_s',2,10000,'s'],['Time_ms',.1,1200,'ms'],
 ['Time',.1,3600,'s'],['Time',100,3600000,'ms'],
 ['Time',50,15000,'ms'],['Time',.05,300,'s'],
 ['Time',1,7200,'s'],['Time',1,7200000,'ms'],
 ['Timestamp',.1,1200,'s'],['Time (milliseconds)',100,1200000,'ms']
 ])assert.equal(I.inferTimeUnit(header,dt,span).unit,expected);
 const input=['Time_s,Fluorescence,Isosbestic',...Array.from({length:40},(_,i)=>[i*2,100+i,90+i].join(','))].join('\n');
 assert.equal(I.parseCSV(input,'slow').rate,.5);
}
console.log('Automatic recording time unit inference passed.');

// Random examples vary both the seed and artifact settings, while exact
// configurations and seed remain reproducible.
{
 const first=C.randomSyntheticConfig(123),second=C.randomSyntheticConfig(456);
 assert.deepEqual(first,C.randomSyntheticConfig(123));assert.equal(first.duration,3600);assert.notEqual(first.motion,second.motion);assert.notEqual(first.noise,second.noise);
 const x=C.synthetic(first,first.seed),y=C.synthetic(second,second.seed);
 assert.equal(x.t.length,72000);assert(Math.abs(x.t.at(-1)-3599.95)<1e-8);assert.notDeepEqual(x.y,y.y);assert.notDeepEqual(x.events.Cue,y.events.Cue);assert.deepEqual(x.truthEvents,C.synthetic(first,first.seed).truthEvents);assert.deepEqual(x.y,C.synthetic(first,first.seed).y);
 for(const seed of [1,123,456,999999]){
  const p=C.randomSyntheticConfig(seed),r=C.synthetic(p,p.seed);
  assert(r.x.every(Number.isFinite)&&r.y.every(Number.isFinite));
  const cues=r.events.Cue,sp=r.truthEvents.spontaneous;
  assert.deepEqual(cues,r.truthEvents.evoked);assert(cues.length>=20&&cues.length<=30);
  assert(cues[0]>=30&&cues[0]<=45);
  assert(cues.slice(1).every((e,i)=>e-cues[i]>=120&&e-cues[i]<=180));
  assert(sp.length>=200&&sp.length<=420);
  assert(sp.slice(1).every((e,i)=>e-sp[i]>=3));
  for(let quarter=0;quarter<4;quarter++)assert(sp.filter(e=>e>=quarter*900&&e<(quarter+1)*900).length>=35);
  assert(sp.filter(e=>cues.every(c=>Math.abs(e-c)>5)).length>sp.length*.8);
  assert(sp.some(e=>cues.every(c=>Math.abs(e-c)>30)));
 }
}
console.log('Random synthetic configuration and exact seed reproducibility passed.');

assert.equal(C.preset('FPViz legacy').name,'FPViz');
assert.deepEqual(C.preset('FPViz legacy'),C.preset('FPViz original'));

// Rounded graph ticks preserve the exact time window and contain all y data.
const rounded=C.niceAxis(-3.6,18.1,4,true);
assert.deepEqual(rounded.ticks,[-5,0,5,10,15,20]);
assert(rounded.lo<=-3.6&&rounded.hi>=18.1);
const xTicks=C.niceAxis(2.3,62.3,6);
assert.deepEqual(xTicks.ticks,[10,20,30,40,50,60]);
assert.equal(xTicks.lo,2.3);assert.equal(xTicks.hi,62.3);
assert.deepEqual(C.niceAxis(-1,3,4).ticks,[-1,0,1,2,3]);
assert.deepEqual(C.niceAxis(0,6,3).ticks,[0,2,4,6]);
assert(C.niceAxis(.00091,.00108,4,true).ticks.every(Number.isFinite));

// Progress instrumentation must not change the numerical outputs.
{const w=C.preset('Double + IRLS');let n=0;const out=C.run(a,w,()=>n++),metrics=C.analyze(a,out,cfg,()=>n++);assert.equal(n,w.steps.filter(s=>s.enabled).length+5);const baseline=C.run(a,w);assert.deepEqual(out,baseline);assert.deepEqual(metrics,C.analyze(a,baseline,cfg));}

// Changing spontaneous peak threshold uses the same processed trace and
// never changes the FPViz QC or event-aligned response.
{const w=C.preset('Double + OLS'),r=C.synthetic({duration:600,rate:20},123),out=C.run(r,w),lo=C.analyze(r,out,{...cfg,prominence:1.5}),hi=C.analyze(r,out,{...cfg,prominence:8});assert(hi.peaks.count<lo.peaks.count);assert.deepEqual(lo.qc,hi.qc);assert.deepEqual(lo.event,hi.event);assert.deepEqual(hi.peaks,C.transientMetrics(r,out.y,8,cfg.exclude));}

 // Evoked stability uses chronological, disjoint complete groups; ignores middle trials.
 {const trials=Array.from({length:12},(_,i)=>({time:i,peak:i<5?4:i>=7?2:99})).reverse();
 const s=C.eventStability(trials);assert.equal(s.n,12);assert.equal(s.first,4);assert.equal(s.last,2);assert.equal(s.delta,-2);assert.equal(s.percent,-50);assert.deepEqual(s.firstTimes,[0,1,2,3,4]);assert.deepEqual(s.lastTimes,[7,8,9,10,11]);
 assert.equal(C.eventStability(trials.slice(0,9)).first,null);assert.equal(C.eventStability([...trials.slice(0,9),{time:99,peak:NaN}]).n,9);
 const ten=Array.from({length:10},(_,i)=>({time:i,peak:i<5?0:1}));assert.equal(C.eventStability(ten).percent,null);assert.equal(C.eventStability(ten).delta,1);
 assert.equal(C.eventStability(ten.map(t=>({...t,peak:t.time<5?.001:1}))).percent,null);
 assert.equal(C.eventStability(ten.map(t=>({...t,peak:t.time<5?-1:2}))).percent,null);
 assert.equal(C.eventStability(ten.map(t=>({...t,peak:2}))).percent,0);}
 console.log('Evoked response stability passed.');

 // The original subtract-only benchmark is preserved, but enabling ΔF/F converts
 // subtraction to division before processing, including imported legacy workflows.
 {const original=C.preset('FPViz original'),padded=C.editorSteps(original.steps),bi=padded.findIndex(s=>s.type==='bleach'),di=padded.findIndex(s=>s.type==='dff');
 assert.equal(padded[bi].params.mode,'subtract');assert.equal(padded[di].enabled,false);
 const on=C.toggleStep(padded,di);assert.equal(on.error,'');assert(on.note.includes('Divide'));assert.equal(on.steps[bi].params.mode,'divide');assert.equal(padded[bi].params.mode,'subtract');
 assert.doesNotThrow(()=>C.validateWorkflow({...original,steps:on.steps}));assert(C.run(a,{...original,steps:on.steps}).y.every(Number.isFinite));
 const invalid=on.steps.map((s,i)=>i===bi?{...s,params:{...s.params,mode:'subtract'}}:s);assert.throws(()=>C.validateWorkflow({...original,steps:invalid}),/Divide bleaching/);
 const migration=C.compatibleBleaching(invalid);assert(migration.changed);assert.equal(migration.steps[bi].params.mode,'divide');assert.equal(invalid[bi].params.mode,'subtract');assert.equal(C.compatibleBleaching(padded).changed,false);
 const off=C.toggleStep(on.steps,di);assert.equal(off.steps[bi].params.mode,'divide');assert.equal(off.steps[di].enabled,false);
 const custom=C.editorSteps([C.step('regress',{method:'irls',tuning:3,iterations:50})]);const irls=custom.find(s=>s.type==='regress');assert.equal(irls.params.tuning,3);assert.equal(irls.params.iterations,50);assert.equal(C.defaults.regress.tuning,1.4);assert.equal(C.defaults.regress.iterations,100);}
 console.log('ΔF/F bleaching compatibility and IRLS defaults passed.');

 // Keevers 2025: 3 Hz raw-filtered IRLS, fitted ΔF/F, and the paper's RMS-relative null Z.
 {const w=C.preset('Keevers 2025');assert.deepEqual(w.steps.map(s=>s.type),['filter','regress','dff','z']);assert.equal(w.steps[0].params.cutoff,3);assert.equal(w.steps[1].params.tuning,1.4);assert.equal(w.steps[3].params.mode,'null');
 const r=C.synthetic({duration:600,rate:20},42),out=C.run(r,w),dff=C.run(r,{...w,steps:w.steps.slice(0,-1)});assert.equal(out.units,'Z');assert.equal(dff.units,'% ΔF/F');const rms=Math.sqrt(C.mean(dff.y.map(v=>v*v)));assert(Math.abs(C.mean(out.y.map(v=>v*v))-1)<1e-10);assert.deepEqual(out.y,dff.y.map(v=>v/rms));assert.deepEqual(C.run(r,{...w,steps:C.editorSteps(w.steps)}).y,out.y);assert(C.analyze(r,out,cfg).event.Cue.n>0);}
 console.log('Keevers 2025 workflow and null-Z normalization passed.');

// Fixed full-recording bounds reject sparse display-only artifacts and preserve inputs.
{
 const y=Float64Array.from({length:10000},(_,i)=>Math.sin(i/15)*3+1),original=y.slice();
 y[125]=100000;y[8457]=-100000;const before=y.slice(),s=C.traceDisplayStats(y);assert(s.lo>=-2.001&&s.lo<-1.9);assert(s.hi<=4.001&&s.hi>3.9);assert(Math.abs(s.center-1)<.03);assert.deepEqual(y,before);
 const clean=C.traceDisplayStats(original);assert(Math.abs(clean.lo-s.lo)<.01);assert(Math.abs(clean.hi-s.hi)<.01);
 const scaled=C.traceDisplayStats(y.map(v=>3*v+7));assert(Math.abs(scaled.lo-(s.lo*3+7))<1e-8);assert(Math.abs(scaled.hi-(s.hi*3+7))<1e-8);assert(Math.abs(scaled.center-(s.center*3+7))<1e-8);
 assert.deepEqual(C.traceDisplayStats(new Float64Array([2,2,2])),{lo:2,hi:2,center:2});assert.equal(C.traceDisplayStats([NaN,Infinity]),null);
 console.log('Fixed robust trace display limits passed.');
}

// Literature-inspired presets: preserve the processing sequence in the editor.
{
 const names=['FPViz original','Keevers 2025','GuPPy 2021','pMAT 2021','PhAT 2023','Pyfiber 2023','Simpson 2024'];
 const r=C.synthetic({duration:120,rate:30},42);
 for(const name of names){
  const w=C.preset(name),out=C.run(r,w),padded=C.run(r,{...w,steps:C.editorSteps(w.steps)});
  assert.deepEqual(out.y,padded.y,name);assert(out.y.every(Number.isFinite),name);
  assert(C.analyze(r,out,cfg).event.Cue.n>0,name);
 }
 const x=Float64Array.from([1,2,3,5,9]),y=x.map(v=>2*v+7);
 assert.deepEqual(C.iqrReference(x,y),y);
 const z=C.wholeZ(y);assert(Math.abs(C.mean(z))<1e-12);assert(Math.abs(C.mean(z.map(v=>v*v))-1)<1e-12);
 const dual=C.run(r,C.preset('Pyfiber 2023')),ref=C.wholeZ(r.x);assert.deepEqual(dual.y,C.wholeZ(r.y).map((v,i)=>v-ref[i]));
 const steps=C.editorSteps(C.preset('Pyfiber 2023').steps),toggle=C.toggleStep(steps,steps.findIndex(s=>s.type==='dff'));
 assert(!toggle.error);assert.equal(toggle.steps.find(s=>s.type==='regress').params.method,'ols');
 const impulse=new Float64Array(101);impulse[50]=1;const ma=C.movingAverage(impulse,20,.25);
 assert(Math.abs(ma[50]-.2)<1e-12);for(let j=0;j<5;j++)assert(Math.abs(ma[50-j]-ma[50+j])<1e-12);
 const input=Float64Array.from({length:187},(_,i)=>Math.sin(i/7)+i*.02),w=30,base=input.map((v,i)=>{
  const centers=Array.from({length:w},(_,off)=>{const a=Math.max(0,Math.floor((i-off)/w)*w+off),b=Math.min(input.length,Math.floor((i-off)/w)*w+off+w);return C.med(input.slice(a,b));});
  return v-C.med(centers);
 });
 const mean=C.mean(base),scale=C.mean(base.map(v=>Math.abs(v-mean))),rolling=C.rollingZ(input,10,3);assert(rolling.every((v,i)=>Math.abs(v-base[i]/scale)<1e-12));
 assert.match(C.availability(a,C.preset('Simpson 2024')),/> 20 Hz|exceed 20 Hz/);
 assert.match(C.availability({...r,source:'file'},C.preset('Simpson 2024')),/Synthetic only/);
 assert.equal(C.availability(r,C.preset('Simpson 2024')),'');
 for(let i=1;i<=10;i++){
  const raw=zlib.gunzipSync(Buffer.from(fs.readFileSync(__dirname+'/../samples/mason-'+i+'.gz.b64','utf8'),'base64')).toString(),rec=I.parseCSV(raw,'Mason '+i,'s');
  for(const name of names.slice(0,-1)){
   if(i===10&&name==='PhAT 2023'){assert.throws(()=>C.run(rec,C.preset(name)),/Invalid ΔF\/F denominator/);continue;}
   const out=C.run(rec,C.preset(name));assert(out.y.every(Number.isFinite),name+' '+i);
   const m=C.analyze(rec,out,cfg);assert(m.event.pulse100.n>0,name+' '+i);assert(Number.isFinite(m.event.pulse100.meanAUC),name+' '+i);
  }
  assert.match(C.availability(rec,C.preset('Simpson 2024')),/Synthetic only/);
 }
 console.log('Seven synthetic workflows and 59 real-recording workflows passed; one PhAT fit correctly rejected an unsafe denominator, with Simpson correctly unavailable on real recordings.');
}


// Quick rating must retain the full processed trace for independent 5-minute panning.
{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),sent=[];
 const rec={t:Float64Array.from({length:501},(_,i)=>i)},out={y:Float64Array.from({length:501},(_,i)=>Math.sin(i)),units:'Z'};
 const self={postMessage:(m,transfer)=>sent.push({m,transfer})};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../assets/worker.js'),'utf8'),{self,importScripts(){},Float32Array,FPXCore:{preset:()=>({steps:[]}),run:r=>{assert.equal(r,rec);return out},traceDisplayStats:y=>{assert.equal(y,out.y);return {lo:-1,hi:1,center:0}}},FPXPeakQC:{workflowScore:(r,o)=>{assert.equal(r,rec);assert.equal(o,out);return {value:87}}}});
 self.onmessage({data:{mode:'rate',record:rec}});
 const rated=sent.find(x=>x.m.type==='rated');assert(rated);assert.equal(rated.m.qc.value,87);assert.equal(rated.m.preview.y.length,501);assert(Math.abs(rated.m.preview.y[500]-out.y[500])<1e-6);assert.equal(rated.m.preview.units,'Z');assert(rated.m.preview.bounds[0]<-1&&rated.m.preview.bounds[1]>1);assert.equal(rated.transfer[0],rated.m.preview.y.buffer);
 console.log('Full-recording quick rating preview and fixed display range passed.');
}

// The two Explore plots share one zoom window, including arbitrary drag selections.
{
 const vm=require('node:vm'),source=fs.readFileSync(__dirname+'/../assets/app.js','utf8');
 const code=source.slice(source.indexOf('function viewRange('),source.indexOf('function renderTraces(){'))+
  source.slice(source.indexOf("const rawCanvas=$('raw-chart'),processedCanvas=$('trace-chart');"),source.indexOf('function setPeakThreshold('));
 const nodes=new Map(),make=()=>({value:'0',style:{},hidden:false,options:[],focus(){},setPointerCapture(id){this.capture=id},hasPointerCapture(id){return this.capture===id},releasePointerCapture(){this.capture=null},getBoundingClientRect(){return {left:0,top:0,bottom:200,width:736,height:200}},addEventListener(k,fn){this[k]=fn},append(o){this.options.push(o);o.remove=()=>this.options.splice(this.options.indexOf(o),1)}});
 const $=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)};
 for(const id of ['window']){const el=$(id);for(const value of ['all','5','10','15','30','60','300','900','1800'])el.append({value,dataset:{}});}
 $('window').value='60';
 const rec={id:'r',t:[0,1800]},frames=[];let rawDraws=0,processedDraws=0;
 const ctx={currentRec:()=>rec,$,document:{createElement:()=>({dataset:{}})},pausePlayback(){},renderRaw(){rawDraws++},renderTraces(){processedDraws++;ctx.renderRaw()},traceRightPadding:78,requestAnimationFrame:fn=>{frames.push(fn);return frames.length},cancelAnimationFrame(){}};
 vm.runInNewContext(code,ctx);
 const same=(lo,span)=>{for(const v of [ctx.getRawView(),ctx.getProcessedView()]){assert.equal(v.lo,lo);assert.equal(v.span,span);}};
 same(0,60);ctx.setRawView(500,300);same(500,300);ctx.setProcessedView(550,60);same(550,60);
 const drag=(id,x1,x2)=>{const c=$(id),event=x=>({button:0,isPrimary:true,pointerId:1,pointerType:'mouse',clientX:x,clientY:80,preventDefault(){}});c.onpointerdown(event(x1));c.onpointermove(event(x2));c.onpointerup(event(x2));};
 ctx.setRawView(500,300);drag('raw-chart',158,458);same(550,150);
 ctx.setProcessedView(550,60);drag('trace-chart',508,208);same(565,30);
 assert.equal($('raw-zoom-box').hidden,true);assert.equal($('processed-zoom-box').hidden,true);
 ctx.setProcessedView(1790,60);same(1740,60);ctx.setProcessedView(0,'all');same(0,1800);
 ctx.setProcessedView(900,60);ctx.panView('raw',1000);same(1000,60);ctx.panView('processed',1100);same(1100,60);
 drag('raw-chart',158,458);same(1110,30);
 const swipe=(id,x1,x2)=>{const c=$(id),event=x=>({button:0,isPrimary:true,pointerId:2,pointerType:'touch',clientX:x,clientY:80,preventDefault(){}});c.onpointerdown(event(x1));c.onpointermove(event(x2));c.onpointerup(event(x2));};
 ctx.setProcessedView(600,60);swipe('trace-chart',458,158);same(630,60);swipe('raw-chart',158,458);same(600,60);
 const scroll=id=>$(id).wheel({deltaX:300,deltaY:0,deltaMode:0,preventDefault(){}});scroll('trace-chart');same(630,60);scroll('raw-chart');same(660,60);
 const doubleClick=id=>$(id).ondblclick({preventDefault(){}});
 doubleClick('trace-chart');same(0,1800);ctx.setRawView(900,300);doubleClick('raw-chart');same(0,1800);
 const html=fs.readFileSync(__dirname+'/../index.html','utf8');
 assert(!html.includes('id="sync-zoom"'));assert(!html.includes('id="raw-window-size"'));assert(!html.includes('id="unit-note"'));assert.equal((html.match(/id="window"/g)||[]).length,1);
 assert(html.indexOf('id="raw-chart"')<html.indexOf('id="time-slider"')&&html.indexOf('id="time-slider"')<html.indexOf('id="trace-chart"'));
 assert(rawDraws>0&&processedDraws>0);console.log('Always synchronized zoom, shared control, double-click resets, drag selections, timeline position and edge clamping passed.');
}


// Transient Y limits stay fixed across workflow toggles and threshold changes.
{
 const vm=require('node:vm'),source=fs.readFileSync(__dirname+'/../assets/app.js','utf8'),ctx={};
 vm.runInNewContext(source.slice(source.indexOf('let spontaneousScale=null;'),source.indexOf('function renderSpontaneous(')),ctx);
 const s=(y)=>[{x:[-1,0,2],y}];
 assert.equal(JSON.stringify(ctx.fixedSpontaneousBounds('r',s([-.5,1.2,0]))),'[-1,3]');
 assert.equal(JSON.stringify(ctx.fixedSpontaneousBounds('r',s([-4,8,0]))),'[-1,3]');
 assert.equal(JSON.stringify(ctx.fixedSpontaneousBounds('r',[])),'[-1,3]');
 assert.equal(JSON.stringify(ctx.fixedSpontaneousBounds('next',s([-2,5,0]))),'[-2.25,5.25]');
 console.log('Fixed mean spontaneous transient Y-axis across workflow and threshold changes passed.');
}

// Batch rating progress includes the current worker's real processing stages.
{
 const vm=require('node:vm'),source=fs.readFileSync(__dirname+'/../assets/app.js','utf8'),nodes=new Map(),workers=[];
 const $=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,setAttribute(){}});return nodes.get(id)};
 const ctx={batchRecords:[{id:'a'},{id:'b'},{id:'c'}],batchRates:new Map(),entryMode:'rate',ratingIndex:-1,rateStageFraction:0,$,performance:{now:()=>0},worker:null,busy:false,FPXAnalytics:{analyzed(){}},C:{VERSION:'test'},status(){},renderRate(){ctx.updateRateProgress()},stopPending(){ctx.worker=null},setProcessingProgress(){},Worker:class{constructor(){workers.push(this)}postMessage(){}}};
 vm.runInNewContext(source.slice(source.indexOf('function updateRateProgress('),source.indexOf('function qcRawSpectrum(')),ctx);
 ctx.rateNext();assert.equal($('rate-progress-wrap').hidden,false);assert.equal($('rate-batch-progress').max,3);assert.equal($('rate-batch-progress').value,0);
 workers[0].onmessage({data:{type:'progress',doneUnits:2,totalUnits:4}});assert.equal($('rate-batch-progress').value,.5);
 workers[0].onmessage({data:{type:'rated',qc:{value:90}}});assert.equal($('rate-batch-progress').value,1);assert.equal($('rate-progress-count').textContent,'Rating 2 of 3…');
 workers[1].onmessage({data:{type:'rating-error',error:'test'}});assert.equal($('rate-batch-progress').value,2);
 workers[2].onmessage({data:{type:'progress',doneUnits:3,totalUnits:4}});assert.equal($('rate-batch-progress').value,2.75);
 workers[2].onmessage({data:{type:'rated',qc:{value:80}}});assert.equal($('rate-batch-progress').value,3);assert.equal($('rate-progress-count').textContent,'All 3 recordings rated');assert.equal($('rate-progress-wrap').hidden,true);
 ctx.batchRecords=[{id:'a'}];ctx.updateRateProgress();assert.equal($('rate-progress-wrap').hidden,true);
 console.log('Batch rating progress, stage updates, errors and single-recording visibility passed.');
}

// The FPX rating report uses the exact FPViz renderer with a data adapter.
(async()=>{
 const vm=require('node:vm'),adapter=require('../assets/rate-report.js');
 const rec={name:'Session 2/Fluorescence.csv',id:'r',rate:10,t:Array.from({length:701},(_,i)=>i),y:Array.from({length:701},(_,i)=>Math.sin(i)),x:Array.from({length:701},(_,i)=>Math.cos(i)),events:{pulse100:[350]}};
 const result={qc:{value:86.8,components:[{key:'peak_quality',points:60.4,max:70},{key:'reference_overlap',points:26.4,max:30}],review:{flags:[{key:'sharp_artifact',label:'Possible sharp artifacts',detail:'Four episodes',time:350,periods:[{start:349,end:351}]}]}},preview:{y:Float32Array.from(rec.y)}};
 const records=[rec,{...rec,id:'b',name:'Session 10'},{...rec,id:'c',name:'Session 1'}],ratings=new Map([['r',result],['b',{qc:{value:95,review:{flags:[]}}}],['c',{error:'Unavailable'}]]);
 assert.deepEqual(adapter.order(records,ratings,'high').map(r=>r.id),['b','r','c']);
 assert.deepEqual(adapter.order(records,ratings,'low').map(r=>r.id),['r','b','c']);
 assert.deepEqual(adapter.order(records,ratings,'name').map(r=>r.id),['c','r','b']);
 assert.deepEqual(adapter.order(records,ratings,'flags').map(r=>r.id),['r','b','c']);assert.deepEqual(records.map(r=>r.id),['r','b','c']);
 const row=adapter.row(rec,result,0,275);assert.equal(row.qcPan[0],275);assert.equal(row.data.norm[0].series[0].x[0],275);assert.equal(row.data.norm[0].series[0].x.at(-1),575);
 assert.equal(row.data.quality[0].score.value,87);assert.equal(row.data.quality[0].score.factors[0].weight,70);assert.equal(row.data.quality[0].reviewViews[0].raw[0].x[0],344);
 assert.deepEqual(row.data.eventPreview,[{times:[350]}]);
 const canvas={width:0,height:0,toBlob(cb){cb(new Blob([Uint8Array.of(255,216,255,217)],{type:'image/jpeg'}))}};
 const context=new Proxy({canvas,measureText:s=>({width:String(s).length*4})},{get:(o,k)=>k in o?o[k]:()=>{}});
 canvas.getContext=()=>context;const sandbox={Blob,document:{createElement:()=>canvas}};
 vm.createContext(sandbox);for(const file of ['qc-report.js','rate-report.js'])vm.runInContext(fs.readFileSync(__dirname+'/../assets/'+file,'utf8'),sandbox);
 const build=vm.runInContext('FPVizReport.build',sandbox);
 const rows=[row,...Array.from({length:10},(_,i)=>adapter.row({...rec,id:'u'+i},i===0?{error:'Unavailable'}:{...result,qc:{...result.qc,review:{flags:[]}}},i+1,0))];
 const progress=[];const pdf=await build(rows,'Highest QC',rows.length,(i,n)=>progress.push([i,n]));
 assert.equal(pdf.type,'application/pdf');const text=await pdf.text();assert(text.startsWith('%PDF-1.4'));assert(text.includes('/Count 3'));assert.equal((text.match(/\/Subtype \/Link/g)||[]).length,2);assert.deepEqual(progress,[[1,3],[2,3],[3,3]]);
 console.log('FPViz-compatible PDF, sorting, displayed windows, multi-page layout and review navigation passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
