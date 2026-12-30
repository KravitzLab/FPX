// Data adapter for the unchanged FPViz QC report renderer (qc-report.js).
// FPX retains the complete processed preview, so report windows follow each card.
function recordingName(record) {
 const parts=record.path.split('/'),parent=parts.at(-2);
 const generic=/^(fluorescence|photometry|signal)\.csv$/i.test(record.photo.name);
 return generic&&parent&&!/\.zip$/i.test(parent)?parent:record.photo.name;
}
function formatPeakTime(seconds) {
 const value=Math.max(0,Math.round(seconds));
 const hours=Math.floor(value/3600),minutes=Math.floor(value%3600/60),secs=value%60;
 return hours?hours+':'+String(minutes).padStart(2,'0')+':'+String(secs).padStart(2,'0'):minutes+':'+String(secs).padStart(2,'0');
}
const FPVizBatch=(()=>{
  function qcWindow(info, seconds, requestedStart) {
    const first=info.first,last=info.last,duration=Math.max(0,last-first);
    const span=seconds==null?duration:Math.min(duration,Math.max(0,seconds));
    const start=Math.max(first,Math.min(last-span,Number.isFinite(requestedStart)?requestedStart:first));
    return {start,end:start+span,span,canPan:span<duration-1e-6};
  }
  function panTrace(data,index,seconds,start) {
    const window=qcWindow(data.info,seconds,start);
    const original=(data.panNorm??data.norm)?.[index]?.series[0];
    if(!original)return null;
    if(!window.canPan)return data.norm?.[index]?.series[0]??original;
    const {envelope,x,y}=original;
    if(envelope){
      const n=envelope.low.length,step=(envelope.end-envelope.start)/Math.max(1,n-1);
      const lo=Math.max(0,Math.min(n-1,Math.ceil((window.start-envelope.start)/step-1e-8)));
      const hi=Math.max(lo+1,Math.min(n,Math.floor((window.end-envelope.start)/step+1e-8)+1));
      // Subarray views avoid copying buffers on every animation frame.
      const clipped=Object.fromEntries(Object.entries(envelope).map(([k,v])=>
        [k,ArrayBuffer.isView(v)?v.subarray(lo,hi):v]));
      clipped.start=window.start;clipped.end=window.end;
      return {...original,envelope:clipped};
    }
    const xx=[],yy=[];
    for(let i=0;i<x.length;i++){
      if(!Number.isFinite(x[i])||!Number.isFinite(y[i])){
        if(xx.length&&xx.at(-1)!==null){xx.push(null);yy.push(null);}
        continue;
      }
      if(x[i]<window.start)continue;
      if(x[i]>window.end)break;
      xx.push(x[i]);yy.push(y[i]);
    }
    return {...original,x:xx,y:yy};
  }

 return {qcWindow,panTrace};
})();
const FPXRateReport=(()=>{
 function order(records,results,mode){
  const rows=records.slice(),score=r=>results.get(r.id)?.qc?.value,flags=r=>results.get(r.id)?.qc?.review?.flags?.length??0;
  if(mode==='name')rows.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
  else if(mode==='flags')rows.sort((a,b)=>flags(b)-flags(a));
  else if(mode==='low'||mode==='high')rows.sort((a,b)=>{const x=score(a),y=score(b);if(!Number.isFinite(x))return Number.isFinite(y)?1:0;if(!Number.isFinite(y))return -1;return mode==='low'?x-y:y-x;});
  return rows;
 }
 function series(t,y,start,end){
  if(!t?.length||!y?.length)return null;
  let lo=Infinity,hi=-Infinity;const x=[],v=[];
  for(let i=0;i<t.length;i++){if(t[i]<start)continue;if(t[i]>end)break;if(!Number.isFinite(y[i])){x.push(null);v.push(null);continue;}x.push(t[i]);v.push(y[i]);lo=Math.min(lo,y[i]);hi=Math.max(hi,y[i]);}
  return Number.isFinite(lo)?{x,y:v,limits:{full:[lo,hi]}}:null;
 }
 function row(rec,result,index,start){
  const first=rec.t[0],last=rec.t.at(-1),path=rec.name,preview=result?.preview,qc=result?.qc;
  const record={path,photo:{name:path.split('/').at(-1)}};
  const info={first,last,raw_first:first,duration:last-first,rate:rec.rate,norm:!!preview,channels:[{label:'CH1',wave:rec.wave??''}]};
  const score=qc?{...qc,value:Number.isFinite(qc.value)?Math.round(qc.value):null,factors:(qc.components??[]).map(c=>({...c,weight:c.max}))}:null;
  const flags=score?.review?.flags??[],quality=score?[{score,flagged:flags.flatMap(f=>f.periods??[]).map(({start,end})=>({start,end})),reviewViews:flags.filter(f=>Number.isFinite(f.time)).map(f=>{
    const radius=f.key==='motion'?10:6,lo=Math.max(first,f.time-radius),hi=Math.min(last,f.time+radius);
    return {key:f.key,start:lo,end:hi,raw:[series(rec.t,rec.y,lo,hi),series(rec.t,rec.x,lo,hi)],corrected:series(rec.t,preview?.y,lo,hi)};
  })}]:[];
  // Limit memory to the selected five-minute view, but keep the original clock.
  const window=FPVizBatch.qcWindow(info,300,start),trace=series(rec.t,preview?.y,window.start,window.end);
  return {record,index,options:{percentile:25},qcDurations:['300'],qcPan:[window.start],data:{info,quality,norm:trace?[{series:[trace]}]:[],eventPreview:Object.values(rec.events??{}).map(times=>({times}))}};
 }
 return {order,row};
})();
if(typeof module!=='undefined')module.exports=FPXRateReport;
