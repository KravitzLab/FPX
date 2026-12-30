'use strict';
const assert=require('node:assert/strict');
const I=require('../assets/import.js');
const csv='Time,Fluorescence,Isosbestic\n'+Array.from({length:100},(_,i)=>[i/10,100+Math.sin(i/5),80+Math.cos(i/10)].join(',')).join('\n');
const events='TimeStamp,Name,State\n2,Input1,0\n2.1,Input1,1';
const file=(name,contents)=>new File([contents],name);
const entryFile=(name,contents,fail=false)=>({name,isFile:true,file(ok,err){queueMicrotask(()=>fail?err(Error('Access denied')):ok(file(name,contents)));}});
const dir=(name,batches)=>({name,isDirectory:true,createReader(){let i=0;return {readEntries(ok){queueMicrotask(()=>ok(batches[i++]||[]));}};}});
(async()=>{
 let captured=0,modernCalled=0,placeholderCalled=0,progress=[];
 const sessionA=dir('A',[[entryFile('Fluorescence.csv',csv),entryFile('Events.csv',events),entryFile('bad.csv','',true)]]);
 const sessionB=dir('B',[[entryFile('Fluorescence.csv',csv)]]);
 const root=dir('Experiment',[[sessionA], [sessionB]]);
 const item={kind:'file',webkitGetAsEntry(){captured++;return root;},getAsFileSystemHandle(){modernCalled++;return new Promise(()=>{});},getAsFile(){placeholderCalled++;return file('Experiment','');}};
 const pending=I.droppedFiles({items:[item],files:[file('Experiment','')]},n=>progress.push(n));
 assert.equal(captured,1,'capture must occur synchronously during drop');
 let deadline;const result=await Promise.race([pending,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('folder scan stalled after unreadable sibling')),1000);})]).finally(()=>clearTimeout(deadline));
 assert.equal(modernCalled,0,'legacy folders must not request a competing handle');
 assert.equal(placeholderCalled,0,'directory is not a regular File');
 assert.deepEqual(result.map(f=>f.path),['Experiment/A/Fluorescence.csv','Experiment/A/Events.csv','Experiment/B/Fluorescence.csv']);
 assert.deepEqual(progress,[1,2,3]);assert.equal(result.scanErrors.length,1);
 const imported=await I.importFiles(result);assert.equal(imported.records.length,2);assert.equal(imported.records[0].eventSource,'Events.csv');assert.equal(imported.records[0].name,'Experiment / A / Fluorescence.csv');assert.equal(imported.errors.length,1);
 // Multi-batch traversal, independent roots, hidden metadata and ordinary ZIPs.
 const children=Array.from({length:125},(_,i)=>entryFile('recording'+i+'.csv',csv));
 const batchDir=dir('Large',[children.slice(0,100),children.slice(100),[dir('.metadata',[[entryFile('ignore.csv',csv)]])]]);
 const zip=file('archive.zip','test');
 const mixed=await I.droppedFiles({items:[{kind:'file',webkitGetAsEntry:()=>batchDir},{kind:'file',getAsFile:()=>zip}],files:[zip]});
 assert.equal(mixed.length,126);assert.equal(mixed[124].path,'Large/recording124.csv');assert.equal(mixed[125].path,'archive.zip');assert.equal(await mixed[125].slice(0,4).text(),'test');
 // Browser that provides only the modern directory API.
 const modern={name:'Modern',kind:'directory',async *values(){yield {name:'recording.csv',kind:'file',getFile:async()=>file('recording.csv',csv)};}};
 const modernFiles=await I.droppedFiles({items:[{kind:'file',getAsFileSystemHandle:()=>Promise.resolve(modern)}],files:[]});
 assert.equal(modernFiles[0].path,'Modern/recording.csv');
 const picked=file('Fluorescence.csv',csv);Object.defineProperty(picked,'webkitRelativePath',{value:'Picked/A/Fluorescence.csv'});
 const flat=await I.droppedFiles({items:[],files:[picked]});assert.equal(flat[0].path,'Picked/A/Fluorescence.csv');
 console.log('Folder drops: synchronous entry capture, nested recordings, event pairing, unreadable siblings, 125 entries in multiple batches, mixed ZIP, modern-only and flat folder imports passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
