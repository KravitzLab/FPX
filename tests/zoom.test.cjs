'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
// The two Explore plots share one zoom window, including arbitrary drag selections.
{
 const vm=require('node:vm'),source=fs.readFileSync(__dirname+'/../assets/app.js','utf8');
 const code=source.slice(source.indexOf('const MIN_TRACE_ZOOM='),source.indexOf('function renderTraces('))+
  source.slice(source.indexOf("const rawCanvas=$('raw-chart'),processedCanvas=$('trace-chart');"),source.indexOf('function setPeakThreshold('));
 const nodes=new Map(),make=()=>({value:'0',style:{},hidden:false,options:[],focus(){},setPointerCapture(id){this.capture=id},hasPointerCapture(id){return this.capture===id},releasePointerCapture(){this.capture=null},getBoundingClientRect(){return {left:0,top:0,bottom:200,width:736,height:200}},addEventListener(k,fn){this[k]=fn},append(o){this.options.push(o);o.remove=()=>this.options.splice(this.options.indexOf(o),1)}});
 const $=id=>{if(!nodes.has(id))nodes.set(id,make());return nodes.get(id)};
 for(const id of ['window']){const el=$(id);for(const value of ['all','60','300','900','1800'])el.append({value,dataset:{}});}
 $('window').value='60';
 const rec={id:'r',t:[0,1800]},frames=[];let rawDraws=0,processedDraws=0;
 const ctx={currentRec:()=>rec,$,document:{createElement:()=>({dataset:{}})},pausePlayback(){},renderRaw(){rawDraws++},renderTraces(){processedDraws++;ctx.renderRaw()},traceRightPadding:()=>78,requestAnimationFrame:fn=>{frames.push(fn);return frames.length},cancelAnimationFrame(){}};
 vm.runInNewContext(code,ctx);
 const same=(lo,span)=>{for(const v of [ctx.getRawView(),ctx.getProcessedView()]){assert.equal(v.lo,lo);assert.equal(v.span,span);}};
 same(0,60);ctx.setRawView(500,300);same(500,300);ctx.setProcessedView(550,60);same(550,60);
 const drag=(id,x1,x2)=>{const c=$(id),event=x=>({button:0,isPrimary:true,pointerId:1,pointerType:'mouse',clientX:x,clientY:80,preventDefault(){}});c.onpointerdown(event(x1));c.onpointermove(event(x2));c.onpointerup(event(x2));};
 ctx.setRawView(500,300);drag('raw-chart',158,458);same(550,150);
 ctx.setProcessedView(550,60);drag('trace-chart',508,208);same(565,30);
 assert.equal($('raw-zoom-box').hidden,true);assert.equal($('processed-zoom-box').hidden,true);
 ctx.setRawView(100,60);drag('raw-chart',158,178);same(108.5,5);
 const custom=$('window').options.find(o=>o.dataset.custom);
 assert.equal(custom.value,'5');assert.equal(custom.textContent,'5 s');assert.equal(custom.hidden,true);assert.equal(custom.disabled,true);
 assert($('window').options.filter(o=>!o.disabled&&!o.hidden&&o.value!=='all').every(o=>Number(o.value)>=60));
 ctx.setProcessedView(200,60);drag('trace-chart',158,218);same(210,6);
 ctx.setProcessedView(200,60);drag('trace-chart',158,168);same(208,5);
 ctx.panView('processed',300);same(300,5);ctx.setRawView(1799,2);same(1795,5);
 ctx.setProcessedView(0,1);same(0,5);assert.equal(ctx.viewRange(3,0,5).span,3);
 ctx.setProcessedView(0,60);same(0,60);assert.equal($('window').options.some(o=>o.dataset.custom),false);
 ctx.setProcessedView(1790,60);same(1740,60);ctx.setProcessedView(0,'all');same(0,1800);
 ctx.setProcessedView(900,60);ctx.panView('raw',1000);same(1000,60);ctx.panView('processed',1100);same(1100,60);
 drag('raw-chart',158,458);same(1110,30);
 const swipe=(id,x1,x2)=>{const c=$(id),event=x=>({button:0,isPrimary:true,pointerId:2,pointerType:'touch',clientX:x,clientY:80,preventDefault(){}});c.onpointerdown(event(x1));c.onpointermove(event(x2));c.onpointerup(event(x2));};
 ctx.setProcessedView(600,60);swipe('trace-chart',458,158);same(630,60);swipe('raw-chart',158,458);same(600,60);
 const scroll=id=>$(id).wheel({deltaX:300,deltaY:0,deltaMode:0,preventDefault(){}});scroll('trace-chart');same(630,60);scroll('raw-chart');same(660,60);
 const doubleClick=id=>$(id).ondblclick({preventDefault(){}});
 doubleClick('trace-chart');same(0,1800);ctx.setRawView(900,300);doubleClick('raw-chart');same(0,1800);
 const html=fs.readFileSync(__dirname+'/../index.html','utf8');
 const presetHTML=html.match(/<select id="window"[^>]*>([\s\S]*?)<\/select>/)[1];
 assert.deepEqual([...presetHTML.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]),['all','60','300','900','1800']);
 assert(!html.includes('id="sync-zoom"'));assert(!html.includes('id="raw-window-size"'));assert(!html.includes('id="unit-note"'));assert.equal((html.match(/id="window"/g)||[]).length,1);
 assert(html.indexOf('id="raw-chart"')<html.indexOf('id="time-slider"')&&html.indexOf('id="time-slider"')<html.indexOf('id="trace-chart"'));
 assert(rawDraws>0&&processedDraws>0);console.log('Always synchronized zoom, shared control, double-click resets, drag selections, timeline position and edge clamping passed.');
}
