'use strict';
importScripts('numerics.js?v=0.2.25','technical-qc.js?v=0.2.25','fpviz-qc.js?v=0.2.25','peak-qc-shared.js?v=0.2.25','peak-qc.js?v=0.2.25','core.js?v=0.2.25');
self.onmessage=({data})=>{
 if(data.mode==='rate'){
  // Run the full standard FPViz pipeline and score before taking any preview.
  const rec=data.record,workflow=FPXCore.preset('FPViz'),totalUnits=workflow.steps.filter(s=>s.enabled).length+2;
  let doneUnits=0;const tick=()=>self.postMessage({type:'progress',doneUnits:++doneUnits,totalUnits});
  try{
   const out=FPXCore.run(rec,workflow,tick),qc=FPXPeakQC.workflowScore(rec,out);tick();
   // Keep the full processed waveform for panning, not just the first five minutes.
   // QC is calculated from the original full-precision result above.
   const stats=FPXCore.traceDisplayStats(out.y),span=stats?stats.hi-stats.lo:0,pad=Math.max(span*.05,Math.abs(stats?.center??0)*.001,1e-9);
   const bounds=stats?[stats.lo-pad,stats.hi+pad]:null,y=Float32Array.from(out.y);
   self.postMessage({type:'rated',qc,preview:{y,units:out.units,bounds}},[y.buffer]);
  }catch(e){self.postMessage({type:'rating-error',error:e.message});}
  return;
 }
 const {records,workflows,cfg}=data,jobs=data.jobs||records.flatMap(r=>workflows.map(w=>({recordId:r.id,workflowId:w.id}))),total=jobs.length;
 const rs=new Map(records.map(r=>[r.id,r])),ws=new Map(workflows.map(w=>[w.id,w]));let n=0,doneUnits=0;
 // Each enabled processing step, final correlation, and four analysis phases.
 const unitsFor=w=>(w?.steps||[]).filter(s=>s.enabled).length+5;
 const totalUnits=jobs.reduce((sum,j)=>sum+unitsFor(ws.get(j.workflowId)),0);
 const progress=()=>self.postMessage({type:'progress',doneUnits,totalUnits});
 progress();
 for(const {recordId,workflowId} of jobs){
  const rec=rs.get(recordId),workflow=ws.get(workflowId),units=unitsFor(workflow);let done=0,result;
  const tick=()=>{if(done<units){done++;doneUnits++;progress();}};
  try{const out=FPXCore.run(rec,workflow,tick),metrics=FPXCore.analyze(rec,out,cfg,tick,true);const series=metrics.qc.referenceSeries;delete metrics.qc.referenceSeries;try{out.qcCorrelation=FPXCore.qcCorrelationSeries(rec,out,workflow,series);}catch(e){out.qcCorrelationError=e.message;}result={out,metrics};}
  catch(e){result={error:e.message};}
  // A failed workflow is finished too; its remaining phases are skipped.
  if(done<units){doneUnits+=units-done;progress();}
  self.postMessage({type:'result',recordId,workflowId,...result,done:++n,total});
 }
 self.postMessage({type:'complete'});
};




