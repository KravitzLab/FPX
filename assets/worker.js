'use strict';
importScripts('numerics.js?v=0.1.65','technical-qc.js?v=0.1.65','fpviz-qc.js?v=0.1.65','peak-qc-shared.js?v=0.1.65','peak-qc.js?v=0.1.65','core.js?v=0.1.65');
self.onmessage=({data})=>{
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
  try{const out=FPXCore.run(rec,workflow,tick),metrics=FPXCore.analyze(rec,out,cfg,tick);result={out,metrics};}
  catch(e){result={error:e.message};}
  // A failed workflow is finished too; its remaining phases are skipped.
  if(done<units){doneUnits+=units-done;progress();}
  self.postMessage({type:'result',recordId,workflowId,...result,done:++n,total});
 }
 self.postMessage({type:'complete'});
};


