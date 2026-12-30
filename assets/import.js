'use strict';
(function(root){
const C=typeof module!=='undefined'?require('./core.js'):root.FPXCore;
const T=typeof module!=='undefined'?require('./technical-qc.js'):root.FPXTechnicalQC;
function split(line,sep){const out=[];let q=false,v='';for(let i=0;i<line.length;i++){let c=line[i];if(c==='"'){if(q&&line[i+1]==='"'){v+='"';i++;}else q=!q;}else if(c===sep&&!q){out.push(v.trim());v='';}else v+=c;}out.push(v.trim());return out;}
// Prefer explicit headers. For unlabelled timestamps, the usual session
// duration is 10–300 min; the sampling interval prevents short ms files or
// long second files from being mistaken for implausibly slow/fast recordings.
function inferTimeUnit(header,rawDt,rawSpan,unit='auto'){
 if(unit==='ms'||unit==='s')return {unit,reason:'specified'};
 const h=header.toLowerCase().replace(/[^a-z0-9]/g,'');
 if(/(?:ms|milliseconds)$/.test(h)&&h!=='timestamps')return {unit:'ms',reason:'header'};
 if(/^time(?:stamp)?(?:s|sec|seconds)$/.test(h)&&h!=='timestamps')return {unit:'s',reason:'header'};
 const choices=[{unit:'s',scale:1},{unit:'ms',scale:.001}].map(c=>({...c,rate:1/(rawDt*c.scale),duration:rawSpan*c.scale}));
 const plausible=choices.filter(c=>c.rate>=1&&c.rate<=1000);
 if(plausible.length===1)return {unit:plausible[0].unit,reason:'sampling interval'};
 const pool=plausible.length?plausible:choices,typical=pool.filter(c=>c.duration>=600&&c.duration<=18000);
 if(typical.length===1)return {unit:typical[0].unit,reason:'10–300 min duration'};
 const distance=c=>Math.abs(Math.log(c.duration/Math.min(18000,Math.max(600,c.duration))));
 const best=pool.slice().sort((a,b)=>distance(a)-distance(b))[0];
 return {unit:best.unit,reason:'estimated from duration and sampling interval'};
}
function parseCSV(text,name,unit='auto'){
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(v=>v.trim()),norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,''),find=(h,patterns)=>h.findIndex(x=>patterns.some(p=>p.test(x)));
 let head=-1,idx,sep,headers;
 for(let i=0;i<Math.min(12,lines.length);i++){const d=lines[i].includes('\t')?'\t':lines[i].includes(';')&&!lines[i].includes(',')?';':',',raw=split(lines[i],d),h=raw.map(norm),ti=find(h,[/^time(stamp)?(sec|s|ms|seconds|milliseconds)?$/]),yi=find(h,[/^fluorescence$/, /^signal$/, /^ch1(470|465|490)(nm)?$/, /^470(nm)?$/, /^465(nm)?$/, /^signal470$/, /^calcium$/, /^green$/]),xi=find(h,[/^isosbestic$/, /^reference$/, /^uv$/, /^ch1(405|410|415)(nm)?$/, /^405(nm)?$/, /^410(nm)?$/, /^415(nm)?$/, /^reference405$/]);if(ti>=0&&yi>=0&&xi>=0){head=i;idx=[ti,yi,xi];sep=d;headers=raw;break;}}
 if(head<0)throw Error('Could not detect Time, Fluorescence/470 and Isosbestic/410 columns');
 const eventCols=headers.map((v,i)=>({v,i})).filter(({v,i})=>!idx.includes(i)&&/^(event|ttl|cue|trigger|tone)/i.test(v));const t=[],y=[],x=[],events=Object.create(null),last={},rwdEdges=[];let missingRows=0;
 for(let i=head+1;i<lines.length;i++){const p=split(lines[i],sep);if(idx.some(j=>!p[j]||!Number.isFinite(+p[j]))){missingRows++;continue;}const a=+p[idx[0]];t.push(a);y.push(+p[idx[1]]);x.push(+p[idx[2]]);for(const {v,i:j} of eventCols){const val=p[j];if(!val){last[j]=null;continue;}if(/^events?$/i.test(v)){const marks=val.split(';').map(m=>m.trim().match(/^(.+)\*\d+\*([01])$/));if(marks.every(Boolean)){for(const m of marks)rwdEdges.push({time:a,name:m[1],state:+m[2]});last[j]=null;continue;}}const numeric=Number(val),isNum=Number.isFinite(numeric),label=v.replace(/^event[_ : -]*/i,'')||'Event',k=isNum?label:val.trim();if(isNum){if(numeric!==0&&last[j]!==numeric)(events[k]??=[]).push(a);last[j]=numeric;}else{if(last[j]!==val&&!/^(none|nan|false)$/i.test(val))(events[k]??=[]).push(a);last[j]=val;}}}
 if(t.length<24)throw Error('Not enough finite rows');
 const dif=[];for(let i=1;i<t.length;i++)if(t[i]>t[i-1])dif.push(t[i]-t[i-1]);if(!dif.length)throw Error('Non-increasing timestamps');
 const rawDt=C.med(dif);
 let a=0,b=1,begin=0;for(let i=1;i<=t.length;i++){if(i===t.length||t[i]<=t[i-1]||t[i]-t[i-1]>3*rawDt){if(i-begin>b-a){a=begin;b=i;}begin=i;}}
 if(b-a<24)throw Error('No continuous recording with 24 samples');
 const inferred=inferTimeUnit(headers[idx[0]],rawDt,t[b-1]-t[a],unit),scale=inferred.unit==='ms'?.001:1,dt=rawDt*scale,rate=1/dt;
 if(!(rate>0&&rate<100000))throw Error('Invalid sampling rate');
 const n=Math.floor((t[b-1]-t[a])/rawDt+1e-5)+1;if(n>2000000)throw Error('Recording exceeds 2 million samples; split it before importing');
 const grid=Float64Array.from({length:n},(_,i)=>i*dt),origin=t[a],yy=new Float64Array(n),xx=new Float64Array(n);let j=a+1;for(let i=0;i<n;i++){const v=origin+grid[i]/scale;while(j<b-1&&t[j]<v)j++;const f=Math.min(1,Math.max(0,(v-t[j-1])/(t[j]-t[j-1])));yy[i]=y[j-1]+(y[j]-y[j-1])*f;xx[i]=x[j-1]+(x[j]-x[j-1])*f;}
 for(const k of Object.keys(events))events[k]=events[k].filter(v=>v>=t[a]&&v<=t[b-1]).map(v=>(v-origin)*scale);
 for(const edge of rwdEdges)edge.time=(edge.time-origin)*scale;
 for(const [key,times] of Object.entries(rwdPulseEvents(rwdEdges,grid.at(-1),dt))) (events[key]??=[]).push(...times);
 for(const times of Object.values(events))times.sort((a,b)=>a-b);
 const integrity=T.inspect(t,y,x,scale,missingRows);integrity.retainedFraction=(b-a)/t.length;
 return {name,t:grid,y:yy,x:xx,rate,events,integrity,source:'upload',timeUnit:inferred.unit,note:'Uniform grid '+rate.toFixed(2)+' Hz · '+(b-a)+'/'+t.length+' finite rows in longest continuous run · '+(scale===.001?'ms':'s')+' input ('+inferred.reason+')',origin,scale,eventSource:'Fluorescence columns'};
}
async function unzip(buf,onProgress){const dv=new DataView(buf),bytes=new Uint8Array(buf);let e=buf.byteLength-22;while(e>=Math.max(0,buf.byteLength-65557)&&dv.getUint32(e,true)!==0x06054b50)e--;if(e<0||dv.getUint32(e,true)!==0x06054b50)throw Error('Invalid ZIP');
 const count=dv.getUint16(e+10,true),out=[];let at=dv.getUint32(e+16,true),total=0;
 for(let i=0;i<count;i++){if(onProgress){onProgress(i/count);if(i%8===0)await new Promise(resolve=>setTimeout(resolve,0));}if(dv.getUint32(at,true)!==0x02014b50)throw Error('Invalid ZIP directory');const flags=dv.getUint16(at+8,true),method=dv.getUint16(at+10,true),size=dv.getUint32(at+20,true),plain=dv.getUint32(at+24,true),len=dv.getUint16(at+28,true),extra=dv.getUint16(at+30,true),comment=dv.getUint16(at+32,true),off=dv.getUint32(at+42,true),name=new TextDecoder().decode(bytes.subarray(at+46,at+46+len));at+=46+len+extra+comment;if(!/\.(csv|tsv|txt)$/i.test(name)||name.includes('__MACOSX/'))continue;if(flags&1)throw Error('Encrypted ZIP not supported');total+=plain;if(total>300e6)throw Error('ZIP expands beyond 300 MB');const start=off+30+dv.getUint16(off+26,true)+dv.getUint16(off+28,true),data=bytes.subarray(start,start+size);let raw;if(method===0)raw=data;else if(method===8)raw=await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();else continue;out.push({name,text:new TextDecoder().decode(raw)});}
 onProgress?.(1);return out;
}
// RWD stores active-low TTL pulses as State 0 (onset), then State 1 (offset).
// Keep distinct input names if the recording has more than one TTL input.
function rwdPulseEvents(edges,end,embeddedDt=0){
 const out=Object.create(null),pending=new Map(),names=new Set(edges.map(e=>e.name));
 const emit=(name,on,width)=>{
  if(!Number.isFinite(on)||on<0||on>end)return;
  const w=width*1000,tolerance=embeddedDt*1000+1;
  let pulse=w>=75&&w<=150?'pulse100':w>=300&&w<=700?'pulse500':null;
  if(!pulse&&embeddedDt&&Number.isFinite(w)&&w>=0){const target=Math.abs(w-100)<=Math.abs(w-500)?100:500;if(Math.abs(w-target)<=tolerance)pulse='pulse'+target;}
  const label=pulse?(names.size>1?name+' '+pulse:pulse):name;
  (out[label]??=[]).push(on);
 };
 for(const e of edges){if(e.state===0){if(pending.has(e.name))emit(e.name,pending.get(e.name),NaN);pending.set(e.name,e.time);}else if(e.state===1&&pending.has(e.name)){const on=pending.get(e.name);pending.delete(e.name);emit(e.name,on,e.time-on);}}
 for(const [name,on] of pending)emit(name,on,NaN);
 for(const values of Object.values(out))values.sort((a,b)=>a-b);
 return out;
}
function attachRWD(rec,text){
 const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>l.trim());
 if(!lines.length)throw Error('Events.csv is empty; remove it to use embedded events');
 const sep=lines[0].includes('\t')?'\t':',',h=split(lines[0],sep).map(x=>x.toLowerCase().replace(/[^a-z0-9]/g,''));
 const ti=h.findIndex(x=>/^time(?:stamp)?(?:ms|s|sec|seconds|milliseconds)?$/.test(x)),si=h.indexOf('state'),ni=h.indexOf('name');
 if(ti<0||si<0)throw Error('Events.csv needs TimeStamp and State columns');
 const unit=/ms$|milliseconds$/.test(h[ti])?.001:/seconds$|sec$|^time(?:stamp)?s$/.test(h[ti])?1:rec.scale;
 const edges=[];
 for(const line of lines.slice(1)){const row=split(line,sep);if(!row[ti]||!row[si]||!Number.isFinite(+row[ti])||!['0','1'].includes(row[si]))continue;edges.push({time:+row[ti]*unit-rec.origin*rec.scale,name:row[ni]||'Input',state:+row[si]});}
 if(lines.length>1&&!edges.length)throw Error('Events.csv contains no valid TTL rows');
 edges.sort((a,b)=>a.time-b.time);
 rec.events=rwdPulseEvents(edges,rec.t.at(-1));rec.eventSource='Events.csv';
 rec.note+=' · Events.csv (exact TTL timestamps)';
}
function attachNativeIntegrity(rec,text){
 const lines=text.trim().split(/\r?\n/),h=split(lines[0],',').map(v=>v.toLowerCase()),ti=h.indexOf('timestamp'),li=h.indexOf('lights'),ci=h.indexOf('channel1');
 if(ti<0||li<0||ci<0)return;
 const channels={signal:{t:[],v:[]},reference:{t:[],v:[]}};
 for(const line of lines.slice(1)){const p=split(line,','),light=+p[li],ch=light===470?channels.signal:[405,410,415].includes(light)?channels.reference:null;
  if(ch&&p[ti]&&p[ci]&&Number.isFinite(+p[ti])&&Number.isFinite(+p[ci])){ch.t.push(+p[ti]);ch.v.push(+p[ci]);}
 }
 if(channels.signal.t.length<2||channels.reference.t.length<2)return;
 const native={source:'native unaligned RWD samples',signal:T.inspectChannel(channels.signal.t,channels.signal.v,rec.scale),reference:T.inspectChannel(channels.reference.t,channels.reference.v,rec.scale)};
 rec.integrity={...rec.integrity,...native,aligned:rec.integrity};
}
function filePath(f){return (f.path||f.webkitRelativePath||f.name).replace(/\\/g,'/').replace(/^\/+/, '');}
function base(path){return path.split('/').at(-1).toLowerCase();}
function parent(path){return path.slice(0,path.lastIndexOf('/')+1);}
function isData(path){return /\.(csv|tsv|txt)$/i.test(path)&&!path.includes('__MACOSX/')&&!base(path).startsWith('._');}
// Browser directory drops use the FileSystemEntry API. Read every batch, not just the first 100.
async function droppedFiles(transfer){
 const entries=Array.from(transfer.items||[]).filter(i=>i.kind==='file').map(i=>i.webkitGetAsEntry?.()||null);
 const flat=Array.from(transfer.files||[]);
 if(!entries.length||entries.some(e=>!e))return flat;
 const files=[];
 async function visit(entry){
  if(entry.isFile){if(!/\.(csv|tsv|txt|zip)$/i.test(entry.name))return;const f=await new Promise((resolve,reject)=>entry.file(resolve,reject));files.push({name:f.name,path:entry.fullPath,size:f.size,lastModified:f.lastModified,text:()=>f.text(),arrayBuffer:()=>f.arrayBuffer()});}
  else if(entry.isDirectory){const reader=entry.createReader();for(;;){const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));if(!batch.length)break;for(const child of batch)await visit(child);}}
 }
 for(const entry of entries)await visit(entry);
 return files;
}
async function importFiles(files,unit='auto',onProgress){
 const entries=[],errors=[],records=[],recordFiles=[];
 const report=(phase,done,total,offset)=>onProgress?.({phase,done,total,fraction:offset+.5*(total?Math.min(1,done/total):1)});
 const breathe=()=>new Promise(resolve=>setTimeout(resolve,0));
 for(let i=0;i<files.length;i++){
  const f=files[i],path=filePath(f);report('Reading',i,files.length,0);if(onProgress)await breathe();
  try{if(/\.zip$/i.test(path))entries.push(...(await unzip(await f.arrayBuffer(),onProgress?fraction=>report('Reading',i+fraction,files.length,0):undefined)).map(e=>({...e,name:path+'/'+e.name,sourceFile:f})));else if(isData(path))entries.push({name:path,text:await f.text(),sourceFile:f});}
  catch(e){errors.push(path+': '+e.message);}
  report('Reading',i+1,files.length,0);
 }
 const siblings=new Map();for(const f of entries){const dir=parent(f.name);if(!siblings.has(dir))siblings.set(dir,new Map());siblings.get(dir).set(base(f.name),f);}
 const candidates=entries.filter(f=>{const label=base(f.name),group=siblings.get(parent(f.name));return label!=='events.csv'&&label!=='fluorescence-unaligned.csv'&&!( /^fluorescence[_-].*\.csv$/i.test(label)&&group.has('fluorescence.csv'));});
 for(let i=0;i<candidates.length;i++){
  const f=candidates[i],label=base(f.name),group=siblings.get(parent(f.name));report('Parsing',i,candidates.length,.5);if(onProgress)await breathe();
  let rec;try{rec=parseCSV(f.text,f.name.split('/').at(-1),unit);}catch(e){errors.push(f.name+': '+e.message);continue;}
  const ev=group.get('events.csv'),native=group.get('fluorescence-unaligned.csv');
  try{if(ev)attachRWD(rec,ev.text);if(native)attachNativeIntegrity(rec,native.text);}catch(e){errors.push(f.name+': '+e.message);continue;}
  if(label==='fluorescence.csv'&&parent(f.name)){const folders=parent(f.name).split('/').filter(Boolean);rec.name=(folders.at(-2)&&!folders.at(-2).toLowerCase().endsWith('.zip')?folders.at(-2)+' / ':'')+folders.at(-1)+' / '+rec.name;}
  records.push(rec);recordFiles.push(f.sourceFile);
 }
 report('Parsing',candidates.length,candidates.length,.5);
 return {records,errors,recordFiles};
}
async function importSingle(files,unit='auto'){
 const {records,errors,recordFiles}=await importFiles(files,unit);
 if(records.length>1)throw Error('Multiple recordings found. Choose one recording folder, ZIP or CSV.');
 if(!records.length)throw Error(errors[0]||'No valid recording found.');
 return {record:records[0],errors,file:recordFiles[0]};
}
const api={inferTimeUnit,parseCSV,unzip,importFiles,importSingle,attachRWD,droppedFiles};root.FPXImport=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
