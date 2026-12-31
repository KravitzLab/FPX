'use strict';
(function(root){
const C=typeof module!=='undefined'?require('./core.js'):root.FPXCore;
const T=typeof module!=='undefined'?require('./technical-qc.js'):root.FPXTechnicalQC;
function split(line,sep){const out=[];let q=false,v='';for(let i=0;i<line.length;i++){let c=line[i];if(c==='"'){if(q&&line[i+1]==='"'){v+='"';i++;}else q=!q;}else if(c===sep&&!q){out.push(v.trim());v='';}else v+=c;}out.push(v.trim());return out;}
// Prefer explicit headers. For unlabelled timestamps, the usual session
// duration is 10–300 min; the sampling interval prevents short ms files or
// long second files from being mistaken for implausibly slow/fast recordings.
function inferTimeUnit(header,rawDt,rawSpan,unit='auto'){
 if(unit==='ms'||unit==='s'||unit==='min')return {unit,reason:'specified'};
 const h=header.toLowerCase().replace(/[^a-z0-9]/g,'');
 if(/(?:ms|msec|milliseconds)$/.test(h)&&h!=='timestamps')return {unit:'ms',reason:'header'};
 if(/(?:min|mins|minutes)$/.test(h))return {unit:'min',reason:'header'};
 if(/(?:sec|secs|seconds)$/.test(h)||(!h.endsWith('timestamps')&&/^(?:(?:elapsed|relative|recording|sample|acquisition|experiment)?time(?:stamp)?|t)s$/.test(h)))return {unit:'s',reason:'header'};
 const choices=[{unit:'s',scale:1},{unit:'ms',scale:.001}].map(c=>({...c,rate:1/(rawDt*c.scale),duration:rawSpan*c.scale}));
 const plausible=choices.filter(c=>c.rate>=1&&c.rate<=1000);
 if(plausible.length===1)return {unit:plausible[0].unit,reason:'sampling interval'};
 const pool=plausible.length?plausible:choices,typical=pool.filter(c=>c.duration>=600&&c.duration<=18000);
 if(typical.length===1)return {unit:typical[0].unit,reason:'10–300 min duration'};
 const distance=c=>Math.abs(Math.log(c.duration/Math.min(18000,Math.max(600,c.duration))));
 const best=pool.slice().sort((a,b)=>distance(a)-distance(b))[0];
 return {unit:best.unit,reason:'estimated from duration and sampling interval'};
}
// Identify channel labels before inferring from numeric structure. Wavelengths
// identify optical channels, not arbitrary CH1/CH2, and event/index columns
// are never considered candidate analogue signals.
const columnKey=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
const timeLabel=h=>/^(?:(?:elapsed|relative|recording|sample|acquisition|experiment)?time(?:stamp)?s?|t)(?:sec|secs|s|seconds|ms|msec|milliseconds|min|mins|minutes)?$/.test(h);
const signalLabel=h=>/^(?:fluorescence|fluorescencesignal|fluo|fluor|f|signal|signalchannel|calcium|calciumsignal|gcamp|green|dff|df[f]?overf)(?:au|raw|z|volts|v)?$/.test(h)||/(?:465|470|490)(?:nm)?(?:signal|fluorescence|led|channel|ch[0-9]+|au|v)?$/.test(h)||/^(?:465|470|490)(?:nm)?(?:signal|fluorescence|led|channel|ch[0-9]+|au|v)/.test(h);
const refLabel=h=>/^(?:isosbestic|isosbesticchannel|reference|referencechannel|referencesignal|uv|uvchannel|uvsignal|control|controlchannel)(?:au|raw|volts|v)?$/.test(h)||/(?:405|410|415)(?:nm)?(?:reference|uv|isosbestic|signal|led|channel|ch[0-9]+|au|v)?$/.test(h)||/^(?:405|410|415)(?:nm)?(?:reference|uv|isosbestic|signal|led|channel|ch[0-9]+|au|v)/.test(h);
const metadataLabel=h=>/^(?:event|ttl|cue|trigger|tone|state|index|frame|sample(?:number|index|id)?|row|counter|trial|subject|animal|session|xposition|yposition|position|speed|motion|behavior|behaviour|label|unnamed|flags?|marker|digital|sync)/.test(h);
const numeric=v=>v!==undefined&&v!==''&&Number.isFinite(Number(v));
function columnProfile(rows,j){
 const values=rows.map(row=>row[j]).filter(numeric).map(Number),n=values.length;
 if(n<Math.min(10,rows.length)||n<rows.length*.75)return {usable:false};
 let inc=0,dec=0,changes=0;const steps=[];
 for(let i=1;i<n;i++){const d=values[i]-values[i-1];if(d>0){inc++;steps.push(d);}if(d<0)dec++;if(d!==0)changes++;}
 const dt=steps.length?C.med(steps):0,regular=steps.length?steps.filter(d=>Math.abs(d-dt)<=Math.max(dt*.1,1e-9)).length/steps.length:0;
 const unique=new Set(values).size;
 return {usable:true,analog:unique>=Math.min(5,n)&&changes>=Math.min(5,n-1),time:inc>=.95*(n-1)&&regular>=.7,dt,integer:values.every(Number.isInteger),dec};
}
function inferColumns(lines){
 let best=null,ambiguous='';
 for(let i=0;i<Math.min(40,lines.length-2);i++){
  for(const sep of [',','\t',';']){
   const raw=split(lines[i],sep);if(raw.length<2||raw.length>1000)continue;
   if(raw.every(v=>v===''||numeric(v))&&!raw.every(numeric))continue;
   const headerless=raw.every(numeric),headers=headerless?raw.map((_,j)=>'Column '+(j+1)):raw,h=headers.map(columnKey);
   if(headerless&&i>0&&split(lines[i-1],sep).length===raw.length)continue;
   const rows=lines.slice(i+(headerless?0:1),i+(headerless?0:1)+80).map(l=>split(l,sep)).filter(r=>r.length===raw.length);
   if(rows.length<3)continue;
   const profile=headers.map((_,j)=>columnProfile(rows,j)),valid=profile.map((p,j)=>p.usable?j:-1).filter(j=>j>=0);
   const named=fn=>valid.filter(j=>!headerless&&fn(h[j]));
   const times=named(timeLabel),signals=named(signalLabel).filter(j=>!times.includes(j)),refs=named(refLabel).filter(j=>!times.includes(j)&&!signals.includes(j));
   const plain=valid.filter(j=>!times.includes(j)&&!signals.includes(j)&&!refs.includes(j)&&!metadataLabel(h[j]));
   let ti=times.length===1?times[0]:-1,yi=signals.length===1?signals[0]:-1,xi=refs.length===1?refs[0]:-1;
   if(times.length>1||signals.length>1||refs.length>1){ambiguous='Multiple possible time, fluorescence, or UV columns. Rename the intended columns.';continue;}
   if(ti<0){
    // A sample counter is not a timestamp. Unlabelled regular time must be
    // uniquely distinguishable; unit-step integers can simply be row indices.
    const candidates=plain.filter(j=>profile[j].time&&(!profile[j].integer||profile[j].dt>1));
    if(candidates.length===1)ti=candidates[0];
   }
   if(ti<0)continue;
   if(yi<0){
    const candidates=plain.filter(j=>j!==ti&&profile[j].analog&&(times.length===1||!profile[j].time));
    if(candidates.length===1)yi=candidates[0];
    else {ambiguous='Could not identify a unique fluorescence channel. Label it Fluorescence or 470.';continue;}
   }
   if(yi===ti||xi===ti||yi===xi)continue;
   const score=100*(times.length+signals.length+refs.length)+20*(!headerless)+5*(xi>=0)-i*.1;
   if(!best||score>best.score)best={head:i-(headerless?1:0),idx:[ti,yi,xi],sep,headers,score,headerless,inferred:!times.length||!signals.length,ignored:plain.filter(j=>j!==ti&&j!==yi&&j!==xi&&profile[j].analog).map(j=>headers[j])};
  }
 }
 if(!best)throw Error((ambiguous||'Could not identify time and fluorescence columns.')+' Use a CSV with Time (s), Fluorescence, and optional UV (405/410) columns. See How to format data.');
 return best;
}
function parseCSV(text,name,unit='auto'){
 const lines=text.replace(/^\uFEFF/,'').split(/\r\n|\n|\r/).filter(v=>v.trim());
 const {head,idx,sep,headers,headerless,inferred:inferredColumns,ignored}=inferColumns(lines),hasReference=idx[2]>=0;
 const eventCols=headers.map((v,i)=>({v,i})).filter(({v,i})=>!idx.includes(i)&&/^(event|ttl|cue|trigger|tone)/i.test(v));const t=[],y=[],x=[],events=Object.create(null),last={},rwdEdges=[];let missingRows=0;
 for(let i=head+1;i<lines.length;i++){const p=split(lines[i],sep);if(idx.some(j=>j>=0&&!numeric(p[j]))){missingRows++;continue;}const a=+p[idx[0]];t.push(a);y.push(+p[idx[1]]);if(hasReference)x.push(+p[idx[2]]);for(const {v,i:j} of eventCols){const val=p[j];if(!val){last[j]=null;continue;}if(/^events?$/i.test(v)){const marks=val.split(';').map(m=>m.trim().match(/^(.+)\*\d+\*([01])$/));if(marks.every(Boolean)){for(const m of marks)rwdEdges.push({time:a,name:m[1],state:+m[2]});last[j]=null;continue;}}const numeric=Number(val),isNum=Number.isFinite(numeric),label=v.replace(/^event[_ : -]*/i,'')||'Event',k=isNum?label:val.trim();if(isNum){if(numeric!==0&&last[j]!==numeric)(events[k]??=[]).push(a);last[j]=numeric;}else{if(last[j]!==val&&!/^(none|nan|false)$/i.test(val))(events[k]??=[]).push(a);last[j]=val;}}}
 if(t.length<24)throw Error('Fewer than 24 finite sample rows. Check the time and fluorescence columns. See How to format data.');
 const dif=[];for(let i=1;i<t.length;i++)if(t[i]>t[i-1])dif.push(t[i]-t[i-1]);if(!dif.length)throw Error('Timestamps must be increasing numeric values. See How to format data.');
 const rawDt=C.med(dif);
 let a=0,b=1,begin=0;for(let i=1;i<=t.length;i++){if(i===t.length||t[i]<=t[i-1]||t[i]-t[i-1]>3*rawDt){if(i-begin>b-a){a=begin;b=i;}begin=i;}}
 if(b-a<24)throw Error('No continuous recording with 24 samples. Check timestamps and empty rows. See How to format data.');
 const inferred=inferTimeUnit(headers[idx[0]],rawDt,t[b-1]-t[a],unit),scale=inferred.unit==='ms'?.001:inferred.unit==='min'?60:1,dt=rawDt*scale,rate=1/dt;
 if(!(rate>0&&rate<100000))throw Error('Invalid sampling rate. Label Time (s), Time (ms), or Time (min). See How to format data.');
 const n=Math.floor((t[b-1]-t[a])/rawDt+1e-5)+1;if(n>2000000)throw Error('Recording exceeds 2 million samples; split it before importing');
 const grid=Float64Array.from({length:n},(_,i)=>i*dt),origin=t[a],yy=new Float64Array(n),xx=hasReference?new Float64Array(n):null;let j=a+1;for(let i=0;i<n;i++){const v=origin+grid[i]/scale;while(j<b-1&&t[j]<v)j++;const f=Math.min(1,Math.max(0,(v-t[j-1])/(t[j]-t[j-1])));yy[i]=y[j-1]+(y[j]-y[j-1])*f;if(hasReference)xx[i]=x[j-1]+(x[j]-x[j-1])*f;}
 for(const k of Object.keys(events))events[k]=events[k].filter(v=>v>=t[a]&&v<=t[b-1]).map(v=>(v-origin)*scale);
 for(const edge of rwdEdges)edge.time=(edge.time-origin)*scale;
 for(const [key,times] of Object.entries(rwdPulseEvents(rwdEdges,grid.at(-1),dt))) (events[key]??=[]).push(...times);
 for(const times of Object.values(events))times.sort((a,b)=>a-b);
 const integrity=T.inspect(t,y,hasReference?x:null,scale,missingRows);integrity.retainedFraction=(b-a)/t.length;
 const columns={time:headers[idx[0]],fluorescence:headers[idx[1]],uv:hasReference?headers[idx[2]]:null};
 const importWarnings=[...(inferred.reason==='estimated from duration and sampling interval'?['Time unit estimated as '+inferred.unit+'; label the timestamp units to confirm.']:[]),...(inferredColumns?['Inferred columns: '+columns.time+' → Time; '+columns.fluorescence+' → Fluorescence. Verify these labels.']:[]),...(!hasReference?['No UV/reference channel detected. Reference regression, ΔF/F and full QC are unavailable.']:[]),...(ignored.length?['Unrecognized numeric columns ignored: '+ignored.join(', ')+'. Label UV/405/410 if present.']:[])];
 return {name,t:grid,y:yy,x:xx,rate,events,integrity,columns,importWarnings,source:'upload',timeUnit:inferred.unit,note:'Uniform grid '+rate.toFixed(2)+' Hz · '+(b-a)+'/'+t.length+' finite rows in longest continuous run · '+inferred.unit+' input ('+inferred.reason+') · Time: '+columns.time+' · Fluorescence: '+columns.fluorescence+' · UV: '+(columns.uv||'not detected'),origin,scale,eventSource:'Fluorescence columns'};
}
// ZIP directory is read first; member data is inflated only when needed.
// Keep a per-member safety guard, not an aggregate decompression limit.
const zipMemberLimit=300e6;
async function zipEntries(file,onProgress){
 const archive=typeof file.slice==='function'&&Number.isFinite(file.size)?file:new Blob([await file.arrayBuffer()]);
 const read=async(start,end)=>{
  if(start<0||end<start||end>archive.size)throw Error('Invalid ZIP offset');
  return archive.slice(start,end).arrayBuffer();
 };
 if(archive.size<22)throw Error('Invalid ZIP');
 const tailStart=Math.max(0,archive.size-65557),tail=await read(tailStart,archive.size),end=new DataView(tail);
 let e=tail.byteLength-22;
 while(e>=0&&(end.getUint32(e,true)!==0x06054b50||e+22+end.getUint16(e+20,true)!==tail.byteLength))e--;
 if(e<0)throw Error('Invalid ZIP');
 const count=end.getUint16(e+10,true),dirSize=end.getUint32(e+12,true),dirOffset=end.getUint32(e+16,true);
 if(end.getUint16(e+4,true)||end.getUint16(e+6,true)||count===65535||dirSize===0xffffffff||dirOffset===0xffffffff)throw Error('ZIP64 or split ZIP not supported; unzip and drop the folders instead');
 if(dirSize>64e6||dirOffset+dirSize>tailStart+e)throw Error('Invalid or oversized ZIP directory');
 const directory=await read(dirOffset,dirOffset+dirSize),dv=new DataView(directory),bytes=new Uint8Array(directory),decoder=new TextDecoder(),entries=[];
 let at=0;
 for(let i=0;i<count;i++){
  if(onProgress){onProgress(i/count);if(i%64===0)await new Promise(resolve=>setTimeout(resolve,0));}
  if(at+46>dv.byteLength||dv.getUint32(at,true)!==0x02014b50)throw Error('Invalid ZIP directory');
  const flags=dv.getUint16(at+8,true),method=dv.getUint16(at+10,true),size=dv.getUint32(at+20,true),plain=dv.getUint32(at+24,true),len=dv.getUint16(at+28,true),extra=dv.getUint16(at+30,true),comment=dv.getUint16(at+32,true),off=dv.getUint32(at+42,true);
  if(at+46+len+extra+comment>dv.byteLength)throw Error('Invalid ZIP member');
  const name=decoder.decode(bytes.subarray(at+46,at+46+len)).replace(/\\/g,'/');
  at+=46+len+extra+comment;
  if(!isData(name))continue;
  entries.push({name,text:async()=>{
   if(flags&1)throw Error('Encrypted ZIP member not supported');
   if(plain>zipMemberLimit)throw Error('Individual ZIP file expands beyond 300 MB; split this recording before importing');
   const local=new DataView(await read(off,off+30));
   if(local.getUint32(0,true)!==0x04034b50)throw Error('Invalid ZIP member header');
   const start=off+30+local.getUint16(26,true)+local.getUint16(28,true);
   if(start+size>dirOffset)throw Error('Invalid ZIP member data');
   const member=archive.slice(start,start+size);
   if(method===0){if(size!==plain)throw Error('Invalid ZIP member size');return member.text();}
   if(method!==8)throw Error('Unsupported ZIP compression method');
   const reader=member.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),decoder=new TextDecoder();
   let length=0,text='';
   try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>plain||length>zipMemberLimit)throw Error('ZIP member exceeds its declared size');text+=decoder.decode(value,{stream:true});}
    if(length!==plain)throw Error('ZIP member size mismatch');return text+decoder.decode();
   }catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
  }});
 }
 onProgress?.(1);return entries;
}
// Compatibility helper for callers that explicitly want materialized ZIP text.
async function unzip(buf,onProgress){
 const entries=await zipEntries(new Blob([buf]),onProgress);
 const out=[];for(const e of entries)out.push({name:e.name,text:await e.text()});return out;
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
// Use FPViz's FileSystemEntry traversal; acquire File objects in small batches.
const folderInput = name => /\.(csv|zip|tsv|txt)$/i.test(name) && !name.startsWith('.');
async function collectEntries(roots,onProgress) {
  const selected=[],entries=[];
  let skipped=0,folders=0;
  const scanProgress=()=>onProgress?.({phase:'Scanning',found:selected.length,folders});
  async function walk(entry) {
    if (entry.isDirectory) {
      folders++;scanProgress();
      const reader=entry.createReader();
      for (;;) {
        const batch=await new Promise((resolve,reject)=>reader.readEntries(resolve,reject));
        if (!batch.length) break;
        for (const child of batch) await walk(child);
      }
    } else if (folderInput(entry.name)) {
      selected.push(entry);scanProgress();
    } else skipped++;
  }
  for (const root of roots) await walk(root);
  // Browser-provided entry objects remain valid after directory traversal.
  // Open at most eight File objects together, preserving source order.
  const total=selected.length,batchSize=8;
  const opening=done=>onProgress?.({phase:'Opening',done,total,fraction:total?done/total:1});
  opening(0);
  for (let i=0;i<total;i+=batchSize) {
    const batch=await Promise.all(selected.slice(i,i+batchSize).map(async entry=>{
      const file=await new Promise((resolve,reject)=>entry.file(resolve,reject));
      return {file,path:entry.fullPath.replace(/^\//,'')};
    }));
    entries.push(...batch);opening(entries.length);
  }
  return {entries,skipped};
}
// Adapt FPViz's {file,path} pairs to the FPX importer's file-like interface.
function folderFiles(entries){
 return entries.map(({file,path})=>({name:file.name,path,size:file.size,lastModified:file.lastModified,text:()=>file.text(),arrayBuffer:()=>file.arrayBuffer(),...(typeof file.slice==='function'?{slice:(start,end)=>file.slice(start,end)}:{})}));
}
async function importFiles(files,unit='auto',onProgress){
 const entries=[],errors=[...(files.scanErrors??[])],records=[],recordFiles=[],recordPaths=[];
 const report=(phase,done,total,offset)=>onProgress?.({phase,done,total,fraction:offset+.5*(total?Math.min(1,done/total):1)});
 const breathe=()=>new Promise(resolve=>setTimeout(resolve,0));
 for(let i=0;i<files.length;i++){
  const f=files[i],path=filePath(f);report('Reading',i,files.length,0);if(onProgress)await breathe();
  try{if(/\.zip$/i.test(path))entries.push(...(await zipEntries(f,onProgress?fraction=>report('Reading',i+fraction,files.length,0):undefined)).map(e=>({...e,name:path+'/'+e.name,sourceFile:f})));else if(isData(path))entries.push({name:path,text:()=>f.text(),sourceFile:f});}
  catch(e){errors.push(path+': '+e.message);}
  report('Reading',i+1,files.length,0);
 }
 const siblings=new Map();for(const f of entries){const dir=parent(f.name);if(!siblings.has(dir))siblings.set(dir,new Map());siblings.get(dir).set(base(f.name),f);}
 const candidates=entries.filter(f=>{const label=base(f.name),group=siblings.get(parent(f.name));return label!=='events.csv'&&label!=='fluorescence-unaligned.csv'&&!( /^fluorescence[_-].*\.csv$/i.test(label)&&group.has('fluorescence.csv'));});
 for(let i=0;i<candidates.length;i++){
  const f=candidates[i],label=base(f.name),group=siblings.get(parent(f.name));report('Parsing',i,candidates.length,.5);if(onProgress)await breathe();
  let rec;try{rec=parseCSV(await f.text(),f.name.split('/').at(-1),unit);}catch(e){errors.push(f.name+': '+e.message);continue;}
  const ev=group.get('events.csv'),native=group.get('fluorescence-unaligned.csv');
  try{if(ev)attachRWD(rec,await ev.text());if(native)attachNativeIntegrity(rec,await native.text());}catch(e){errors.push(f.name+': '+e.message);continue;}
  if(label==='fluorescence.csv'&&parent(f.name)){const folders=parent(f.name).split('/').filter(Boolean);rec.name=(folders.at(-2)&&!folders.at(-2).toLowerCase().endsWith('.zip')?folders.at(-2)+' / ':'')+folders.at(-1)+' / '+rec.name;}
  records.push(rec);recordFiles.push(f.sourceFile);recordPaths.push(f.name);
 }
 report('Parsing',candidates.length,candidates.length,.5);
 return {records,errors,recordFiles,recordPaths};
}
async function importSingle(files,unit='auto'){
 const {records,errors,recordFiles}=await importFiles(files,unit);
 if(records.length>1)throw Error('Multiple recordings found. Choose one recording folder, ZIP or CSV.');
 if(!records.length)throw Error(errors[0]||'No valid recording found.');
 return {record:records[0],errors,file:recordFiles[0]};
}
const api={inferTimeUnit,parseCSV,unzip,zipEntries,importFiles,importSingle,attachRWD,collectEntries,folderFiles};root.FPXImport=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);


