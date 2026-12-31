'use strict';
(function(root){
const N=typeof module!=='undefined'?require('./numerics.js'):root.FPVizNumerics;
const PROTOCOL='technical-rms-v1',ANCHORS=Object.freeze({noise:0.00658942508402577,referenceLow:0.0020332891091302805,referenceHigh:0.2260202705920978,coincidenceLow:.1,coincidenceHigh:.6});
const quant=(x,p)=>N.quantileInPlace(Float64Array.from(x),p),med=x=>quant(x,.5),clamp=x=>Math.max(0,Math.min(1,x));
const diff=x=>Float64Array.from({length:x.length-1},(_,i)=>x[i+1]-x[i]);
const mad=x=>{const m=med(x);return 1.4826*quant(Float64Array.from(x,v=>Math.abs(v-m)),.5);};
function inspectChannel(t,x,scale=1){
 if(t.length!==x.length||t.length<2)return {invalid:true,reason:'Missing channel',n:t.length};
 const dt=[],n=x.length;let nonmonotonic=0,nonfinite=0,lo=Infinity,hi=-Infinity,nonpositive=0;
 for(let i=0;i<n;i++){if(!Number.isFinite(x[i])||!Number.isFinite(t[i]))nonfinite++;if(x[i]<=0)nonpositive++;lo=Math.min(lo,x[i]);hi=Math.max(hi,x[i]);if(i){const d=(t[i]-t[i-1])*scale;if(d>0)dt.push(d);else nonmonotonic++;}}
 if(!dt.length||nonfinite)return {invalid:true,reason:'Invalid or nonfinite samples/timestamps',n,nonmonotonic,nonfinite};
 const nominal=med(dt),limit=Math.max(.5,3*nominal);let gaps=0,maxGap=0,start=0,longest=0,atMin=0,atMax=0;
 for(let i=0;i<n;i++){if(x[i]===lo)atMin++;if(x[i]===hi)atMax++;
  if(i){const d=(t[i]-t[i-1])*scale;maxGap=Math.max(maxGap,d);if(d>limit)gaps++;
   if(x[i]!==x[i-1]||d<=0||d>limit){longest=Math.max(longest,(t[i-1]-t[start])*scale+nominal);start=i;}
  }
 }
 longest=Math.max(longest,(t[n-1]-t[start])*scale+nominal);
 const rail=Math.max(atMin,atMax)/n,median=med(x),flat=lo===hi;
 return {n,nominalRate:1/nominal,median,flat,rail,longestHold:longest,gaps,maxGap,nonmonotonic,nonpositiveFraction:nonpositive/n,invalid:flat||rail>=.9||!(median>0),reason:flat?'Constant channel':rail>=.9?'Channel occupies an observed extreme for ≥90% of samples':!(median>0)?'Nonpositive raw fluorescence baseline; fractional QC is not defined':null};
}
function inspect(t,y,x,scale=1,missingRows=0){
 return {source:'original aligned samples',signal:inspectChannel(t,y,scale),reference:x?.length?inspectChannel(t,x,scale):null,missingRows};
}
// SciPy resample_poly style: rational up/down, Kaiser(beta=5) FIR, 10*max(up,down)
// half length, zero-phase centered convolution and linear edge extrapolation.
function ratio(rate){
 if(Math.abs(rate-Math.round(rate))/rate<.001)rate=Math.round(rate);
 const target=5/rate;let up=1,down=1,err=Infinity;
 for(let q=1;q<=3000;q++){const p=Math.round(target*q);if(p<1)continue;const e=Math.abs(target-p/q);if(e<err){up=p;down=q;err=e;}if(e<1e-14)break;}
 return [up,down];
}
function bessel0(x){let a=1,s=1;for(let i=1;i<40;i++){a*=x*x/(4*i*i);s+=a;if(a<s*1e-15)break;}return s;}
function resample5(x,rate){
 const [up,down]=ratio(rate);if(up===down)return Float64Array.from(x);
 const m=Math.max(up,down),half=10*m,filter=new Float64Array(2*half+1),den=bessel0(5);let sum=0;
 for(let i=-half;i<=half;i++){const u=i/m,k=i===0?1:Math.sin(Math.PI*u)/(Math.PI*u);const v=k*bessel0(5*Math.sqrt(Math.max(0,1-(i/half)**2)))/den;filter[i+half]=v;sum+=v;}
 for(let i=0;i<filter.length;i++)filter[i]*=up/sum;
 const y=new Float64Array(Math.ceil(x.length*up/down)),last=x.length-1,slope=(x[last]-x[0])/last;
 for(let i=0;i<y.length;i++){const k=i*down,first=Math.ceil((k-half)/up),end=Math.floor((k+half)/up);let s=0;
  for(let j=first;j<=end;j++){const v=j<0?x[0]+j*slope:j>last?x[last]+(j-last)*slope:x[j];s+=v*filter[k-j*up+half];}
  y[i]=s;
 }
 return y;
}
function detrend(x){const half=75,w=151,out=new Float64Array(x.length),last=x.length-1;let s=half*x[0];for(let j=0;j<=half;j++)s+=x[Math.min(last,j)];
 for(let i=0;i<x.length;i++){out[i]=x[i]-s/w;s+=x[Math.min(last,i+half+1)]-x[Math.max(0,i-half)];}
 return out;
}
function features(y,x){
 const ly=med(y),lx=med(x);if(!(ly>0&&lx>0))throw Error('Nonpositive fluorescence baseline in retained recording');
 const d=diff(y),quiet=Float64Array.from({length:d.length-4},(_,i)=>(Math.abs(d[i])+Math.abs(d[i+4]))/2),cut=quant(quiet,.25),selected=[];
 for(let i=0;i<quiet.length;i++)if(quiet[i]<=cut)selected.push(d[i+2]);
 const noise=mad(selected)/Math.SQRT2/ly,lp=N.butterworth(2,1.6,5);
 const fl=detrend(N.zeroPhase(y,lp).map(v=>v/ly)),fr=detrend(N.zeroPhase(x,lp).map(v=>v/lx));
 const refamp=quant(fr.map(Math.abs),.95),dx=diff(fl),dr=diff(fr),refCut=quant(dr.map(Math.abs),.85),signalCut=quant(dx.map(Math.abs),.85),indices=[];
 for(let i=6;i<dr.length-6;i++)if(Math.abs(dr[i])>=refCut&&Math.abs(dr[i])>1e-12)indices.push(i);
 let coinc=0;
 if(indices.length>=10)for(let lag=-3;lag<=3;lag++){let hits=0;for(const i of indices)if(Math.abs(dx[i+lag])>=signalCut)hits++;coinc=Math.max(coinc,Math.max(0,(hits/indices.length-.15)/.85));}
 return {noise,refamp,coinc};
}
function score(record){
 const integrity=record.integrity||{...inspect(record.t,record.y,record.x),source:record.source==='synthetic'?'generated samples':'original aligned samples'},warnings=[];
 const result={protocol:PROTOCOL,value:null,integrity,warnings,components:[],rate:5,anchors:ANCHORS};
 for(const [label,ch] of [['Fluorescence',integrity.signal],['Reference',integrity.reference]]){
  if(ch?.invalid)return {...result,reason:label+': '+ch.reason};
  if(ch?.longestHold>=2-1e-8)warnings.push(label+': repeated samples for '+ch.longestHold.toFixed(1)+' s');
  if(ch?.rail>=.01)warnings.push(label+': '+(100*ch.rail).toFixed(1)+'% at an observed extreme (possible clipping/quantization)');
  if(ch?.gaps)warnings.push(label+': '+ch.gaps+' timestamp gap(s)');
  if(ch?.nonmonotonic)warnings.push(label+': '+ch.nonmonotonic+' non-increasing timestamps');
  if(ch?.nonpositiveFraction>.05)warnings.push(label+': many nonpositive values; confirm the instrument baseline');
 }
 if(integrity.missingRows)warnings.push(integrity.missingRows+' nonfinite/empty row(s) omitted during import');
 if(integrity.retainedFraction<.999)warnings.push('Only '+(100*integrity.retainedFraction).toFixed(1)+'% of finite rows retained (longest continuous segment)');
 if(!(record.rate>=4.995&&record.rate<=1000))return {...result,reason:'Requires 5–1000 Hz input; validated primarily at 5–20 Hz'};
 if(!record.x?.length)return {...result,reason:'No UV/reference channel; full QC requires paired samples'};
 const duration=record.t.at(-1)-record.t[0];if(!(duration>=59.5))return {...result,reason:'At least 60 seconds of continuous paired samples required'};
 if(record.y.every(v=>v===record.y[0])||record.x.every(v=>v===record.x[0]))return {...result,reason:'Constant channel in retained continuous segment'};
 if(duration<179.5)warnings.push('Less than 3 minutes; provisional estimate');
 try{
  const y=resample5(record.y,record.rate),x=resample5(record.x,record.rate),f=features(y,x);
  const penalties=[50*f.noise/(f.noise+ANCHORS.noise),30*clamp(Math.log10(Math.max(f.refamp,1e-12)/ANCHORS.referenceLow)/Math.log10(ANCHORS.referenceHigh/ANCHORS.referenceLow)),20*clamp((f.coinc-ANCHORS.coincidenceLow)/(ANCHORS.coincidenceHigh-ANCHORS.coincidenceLow))];
  const values=[f.noise,f.refamp,f.coinc],labels=['Quiet-pair noise','Reference activity','Signal/reference coincidence'],max=[50,30,20];
  if(!penalties.every(Number.isFinite))throw Error('Nonfinite QC estimate');
  const components=labels.map((name,i)=>({name,max:max[i],points:max[i]-penalties[i],risk:penalties[i]/max[i],raw:values[i]}));
  return {...result,components,value:100*(1-Math.sqrt(components.reduce((s,c)=>s+c.max/100*c.risk**2,0))),additiveValue:100-penalties.reduce((s,v)=>s+v,0),duration};
 }catch(e){return {...result,reason:e.message};}
}
const api={PROTOCOL,ANCHORS,inspectChannel,inspect,resample5,features,score};root.FPXTechnicalQC=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);

