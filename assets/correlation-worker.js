'use strict';
importScripts('numerics.js?v=0.2.20','core.js?v=0.2.20');
self.onmessage=({data})=>{try{const {x,y}=FPXCore.debleachedPair(data);self.postMessage({x,y},[x.buffer,y.buffer]);}catch(e){self.postMessage({error:e.message});}};

