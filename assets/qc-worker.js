'use strict';
importScripts('numerics.js?v=0.1.60','fpviz-qc.js?v=0.1.60','technical-qc.js?v=0.1.60','peak-qc.js?v=0.1.60');
self.onmessage=({data})=>{
 try{self.postMessage(FPXPeakQC.score(data));}
 catch(e){self.postMessage({original:{value:null,reason:e.message},peak:{value:null,reason:e.message}});}
};
