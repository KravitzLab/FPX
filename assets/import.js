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
 const eventCols=headers.map((v,i)=>({v,i})).filter(({v,i})=>!idx.includes(i)&&/^(event|ttl|cue|trigger|tone)/i.test(v));const t=[],y=[],x=[],events={},last={};let missingRows=0;
 for(let i=head+1;i<lines.length;i++){const p=split(lines[i],sep);if(idx.some(j=>!p[j]||!Number.isFinite(+p[j]))){missingRows++;continue;}const a=+p[idx[0]];t.push(a);y.push(+p[idx[1]]);x.push(+p[idx[2]]);for(const {v,i:j} of eventCols){const val=p[j];if(!val){last[j]=null;continue;}const numeric=Number(val),isNum=Number.isFinite(numeric),label=v.replace(/^event[_ : -]*/i,'')||'Event',k=isNum?label:val.trim();if(isNum){if(numeric!==0&&last[j]!==numeric)(events[k]??=[]).push(a);last[j]=numeric;}else{if(last[j]!==val&&!/^(none|nan|false)$/i.test(val))(events[k]??=[]).push(a);last[j]=val;}}}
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
 const integrity=T.inspect(t,y,x,scale,missingRows);integrity.retainedFraction=(b-a)/t.length;
 return {name,t:grid,y:yy,x:xx,rate,events,integrity,source:'upload',timeUnit:inferred.unit,note:'Uniform grid '+rate.toFixed(2)+' Hz · '+(b-a)+'/'+t.length+' finite rows in longest continuous run · '+(scale===.001?'ms':'s')+' input ('+inferred.reason+')',origin,scale};
}
async function unzip(buf){const dv=new DataView(buf),bytes=new Uint8Array(buf);let e=buf.byteLength-22;while(e>=Math.max(0,buf.byteLength-65557)&&dv.getUint32(e,true)!==0x06054b50)e--;if(e<0||dv.getUint32(e,true)!==0x06054b50)throw Error('Invalid ZIP');
 const count=dv.getUint16(e+10,true),out=[];let at=dv.getUint32(e+16,true),total=0;
 for(let i=0;i<count;i++){if(dv.getUint32(at,true)!==0x02014b50)throw Error('Invalid ZIP directory');const flags=dv.getUint16(at+8,true),method=dv.getUint16(at+10,true),size=dv.getUint32(at+20,true),plain=dv.getUint32(at+24,true),len=dv.getUint16(at+28,true),extra=dv.getUint16(at+30,true),comment=dv.getUint16(at+32,true),off=dv.getUint32(at+42,true),name=new TextDecoder().decode(bytes.subarray(at+46,at+46+len));at+=46+len+extra+comment;if(!/\.(csv|tsv|txt)$/i.test(name)||name.includes('__MACOSX/'))continue;if(flags&1)throw Error('Encrypted ZIP not supported');total+=plain;if(total>300e6)throw Error('ZIP expands beyond 300 MB');const start=off+30+dv.getUint16(off+26,true)+dv.getUint16(off+28,true),data=bytes.subarray(start,start+size);let raw;if(method===0)raw=data;else if(method===8)raw=await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();else continue;out.push({name,text:new TextDecoder().decode(raw)});}
 return out;
}
function attachRWD(rec,text){const l=text.trim().split(/\r?\n/),h=split(l[0],',').map(x=>x.toLowerCase()),ti=h.findIndex(x=>/timestamp|^time$/.test(x)),si=h.indexOf('state');if(ti<0||si<0)return;const pairs=l.slice(1).map(v=>split(v,',')).map(v=>[+v[ti],+v[si]]);for(let i=0;i<pairs.length-1;i++){const [t,s]=pairs[i],[t2,s2]=pairs[i+1];if(s!==0||s2!==1)continue;const w=t2-t,k=w>=75&&w<=150?'pulse100':w>=300&&w<=700?'pulse500':null,e=(t-rec.origin)*rec.scale;if(k&&e>=0&&e<=rec.t.at(-1))(rec.events[k]??=[]).push(e);}}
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
async function importFiles(files,unit='auto'){const entries=[];for(const f of files){if(/\.zip$/i.test(f.name))entries.push(...await unzip(await f.arrayBuffer()));else entries.push({name:f.name,text:await f.text()});}const records=[],errors=[];for(const f of entries){if(/(?:^|\/)Events\.csv$/i.test(f.name)||/Fluorescence-unaligned\.csv$/i.test(f.name))continue;try{const rec=parseCSV(f.text,f.name.split('/').at(-1),unit);const ev=entries.find(v=>v.name===f.name.replace(/[^/]+$/,'Events.csv'));if(ev)attachRWD(rec,ev.text);const native=entries.find(v=>v.name===f.name.replace(/[^/]+$/,'Fluorescence-unaligned.csv'));if(native)attachNativeIntegrity(rec,native.text);records.push(rec);}catch(e){errors.push(f.name+': '+e.message);}}return {records,errors};}
async function importSingle(files,unit='auto'){
 if(files.length!==1)throw Error('Choose one recording file at a time.');
 const {records,errors}=await importFiles(files,unit);
 if(records.length>1)throw Error('This ZIP contains multiple recordings. Choose one recording.');
 if(!records.length)throw Error(errors[0]||'No valid recording found.');
 return {record:records[0],errors};
}
const api={inferTimeUnit,parseCSV,unzip,importFiles,importSingle,attachRWD};root.FPXImport=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);

