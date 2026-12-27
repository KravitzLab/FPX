'use strict';
importScripts('numerics.js?v=0.1.1','core.js?v=0.1.1');
self.onmessage=({data})=>{const {records,workflows,cfg}=data,total=records.length*workflows.length;let n=0;for(const rec of records)for(const workflow of workflows){try{const out=FPXCore.run(rec,workflow),metrics=FPXCore.analyze(rec,out,cfg);self.postMessage({type:'result',recordId:rec.id,workflowId:workflow.id,out,metrics,done:++n,total});}catch(e){self.postMessage({type:'result',recordId:rec.id,workflowId:workflow.id,error:e.message,done:++n,total});}}self.postMessage({type:'complete'});};
