'use strict';
importScripts('numerics.js?v=0.1.19','fpviz-qc.js?v=0.1.19','core.js?v=0.1.19');
self.onmessage=({data})=>{
 const {records,workflows,cfg}=data,jobs=data.jobs||records.flatMap(r=>workflows.map(w=>({recordId:r.id,workflowId:w.id}))),total=jobs.length;
 const rs=new Map(records.map(r=>[r.id,r])),ws=new Map(workflows.map(w=>[w.id,w]));let n=0;
 for(const {recordId,workflowId} of jobs){try{const rec=rs.get(recordId),workflow=ws.get(workflowId),out=FPXCore.run(rec,workflow),metrics=FPXCore.analyze(rec,out,cfg);self.postMessage({type:'result',recordId,workflowId,out,metrics,done:++n,total});}catch(e){self.postMessage({type:'result',recordId,workflowId,error:e.message,done:++n,total});}}
 self.postMessage({type:'complete'});
};
