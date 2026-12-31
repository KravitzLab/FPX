'use strict';
importScripts('numerics.js?v=0.2.28','core.js?v=0.2.28');
self.onmessage=({data})=>{try{const {x,y}=FPXCore.debleachedPair(data);self.postMessage({x,y},[x.buffer,y.buffer]);}catch(e){self.postMessage({error:e.message});}};


