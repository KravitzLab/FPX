'use strict';
importScripts('numerics.js?v=0.1.61','fpviz-qc.js?v=0.1.61','technical-qc.js?v=0.1.61','peak-qc.js?v=0.1.61');
self.onmessage=({data})=>{
 try{self.postMessage(FPXPeakQC.score(data).peak);}
 catch(e){self.postMessage({value:null,reason:e.message});}
};
