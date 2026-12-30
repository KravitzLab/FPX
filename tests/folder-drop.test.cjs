'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const I=require('../assets/import.js');
const csv='Time,Fluorescence,Isosbestic\n'+Array.from({length:100},(_,i)=>[i/10,100+Math.sin(i/5),80+Math.cos(i/10)].join(',')).join('\n');
const events='TimeStamp,Name,State\n2,Input1,0\n2.1,Input1,1';
const file=(name,contents)=>new File([contents],name);
const entryFile=(path,contents,fail=false)=>({name:path.split('/').at(-1),fullPath:path,isFile:true,file(ok,err){queueMicrotask(()=>fail?err(Error('Access denied')):ok(file(this.name,contents)));}});
const dir=(name,batches)=>({name,isDirectory:true,createReader(){let i=0;return {readEntries(ok){queueMicrotask(()=>ok(batches[i++]||[]));}};}});
// Exercise the actual app drop handler on all three zones. Native Firefox
// FileSystemEntry objects are represented by asynchronous directory batches.
const app=fs.readFileSync(__dirname+'/../assets/app.js','utf8');
const binding=app.slice(app.indexOf('function bindDrop('),app.indexOf("for(const id of ['files','folders'])"));
const zones=new Map(),calls=[],messages=[],progress=[];
const $=id=>{if(!zones.has(id))zones.set(id,{classList:{add(){},remove(){}},contains(){return false}});return zones.get(id)};
const context={I,$,loadEpoch:0,load:(files,mode)=>calls.push({files,mode}),loadStatus:(message,error)=>messages.push({message,error}),showReadProgress(info){progress.push(info)}};
vm.runInNewContext(binding,context);
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function drop(id,transfer){
 let prevented=0;const zone=$(id);
 zone.ondragover({preventDefault(){prevented++}});
 zone.ondrop({preventDefault(){prevented++},dataTransfer:transfer});
 assert.equal(prevented,2);
 await settle();
}
(async()=>{
 for(const [id,mode] of [['rate-drop','rate'],['explore-drop','explore'],['drop','explore']]){
  calls.length=0;
  const root=dir('Experiment',[[dir('A',[[entryFile('/Experiment/A/Fluorescence.csv',csv)],[entryFile('/Experiment/A/Events.csv',events)]])],[dir('B',[[entryFile('/Experiment/B/Fluorescence.csv',csv)]])]]);
  let captured=0,active=true;
  const transfer={items:[{kind:'file',webkitGetAsEntry(){assert(active,'capture must be synchronous');captured++;return root;},getAsFileSystemHandle(){throw Error('modern API must not be accessed')},getAsFile(){throw Error('directory cannot be opened as a normal file')}}],get files(){throw Error('do not read a directory placeholder from FileList')}};
  const pending=drop(id,transfer);active=false;await pending;
  assert.equal(captured,1);assert.equal(calls.length,1);assert(progress.some(p=>p.phase==='Scanning'));assert(progress.some(p=>p.phase==='Opening'&&p.fraction===1));assert.equal(calls[0].mode,mode);
  const result=calls[0].files;assert.deepEqual(Array.from(result,f=>f.path),['Experiment/A/Fluorescence.csv','Experiment/A/Events.csv','Experiment/B/Fluorescence.csv']);
  const imported=await I.importFiles(result);
  assert.equal(imported.records.length,2);assert.equal(imported.records[0].eventSource,'Events.csv');
  assert.equal(imported.records[0].name,'Experiment / A / Fluorescence.csv');
 }
 // Every readEntries batch is consumed, and unsupported files ignored.
 const children=Array.from({length:125},(_,i)=>entryFile('/Large/recording'+i+'.csv',csv));
 const root=dir('Large',[children.slice(0,100),children.slice(100),[entryFile('/Large/.DS_Store',''),entryFile('/Large/notes.pdf','')]]);
 const zip=file('archive.zip','test');
 const collected=await I.collectEntries([root,entryFile('/archive.zip','test')]);
 assert.equal(collected.entries.length,126);assert.equal(collected.skipped,2);
 const mixed=I.folderFiles(collected.entries);
 assert.equal(mixed[124].path,'Large/recording124.csv');assert.equal(mixed[125].path,'archive.zip');assert.equal(await mixed[125].slice(0,4).text(),'test');
 // Verify ordered bounded-concurrency acquisition, including delayed file callbacks.
 let active=0,peak=0;
 const delayed=Array.from({length:24},(_,i)=>({name:'record'+i+'.csv',fullPath:'/Delayed/record'+i+'.csv',isFile:true,file(ok){active++;peak=Math.max(peak,active);setTimeout(()=>{active--;ok(file(this.name,csv));},4+(i%3));}}));
 const scanProgress=[];
 const concurrent=await I.collectEntries([dir('Delayed',[delayed])],p=>scanProgress.push(p));
 assert.equal(peak,8);assert.equal(active,0);
 assert.deepEqual(concurrent.entries.map(e=>e.path),delayed.map(e=>e.fullPath.slice(1)));
 assert.equal(scanProgress.filter(p=>p.phase==='Scanning').at(-1).found,24);
 assert.deepEqual(scanProgress.filter(p=>p.phase==='Opening').map(p=>p.done),[0,8,16,24]);
 // Standalone ordinary files take the original FileList path, not traversal.
 calls.length=0;await drop('rate-drop',{items:[{kind:'file',webkitGetAsEntry:()=>entryFile('/archive.zip','test')}],files:[zip]});
 assert.equal(calls.length,1);assert.equal(calls[0].files[0],zip);
 const picked=file('Fluorescence.csv',csv);Object.defineProperty(picked,'webkitRelativePath',{value:'Picked/A/Fluorescence.csv'});
 assert.equal((await I.importFiles([picked])).records[0].name,'Picked / A / Fluorescence.csv');
 // Match FPViz error handling: directory access errors are surfaced, not swallowed.
 calls.length=0;messages.length=0;
 await drop('rate-drop',{items:[{kind:'file',webkitGetAsEntry:()=>dir('Bad',[[entryFile('/Bad/no.csv','',true)]])}],files:[]});
 assert.equal(calls.length,0);assert.match(messages.at(-1).message,/Access denied/);
 messages.length=0;
 await drop('rate-drop',{items:[{kind:'file',webkitGetAsEntry:()=>null}],files:[file('Folder','')]});
 assert.match(messages.at(-1).message,/folder entries/);
 console.log('FPViz folder traversal and all three FPX drop handlers passed: nested directories, synchronous entry capture, 125 files, ZIP fallback, folder picker, and actionable errors.');
})().catch(e=>{console.error(e);process.exitCode=1;});
