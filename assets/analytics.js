// Optional, default-on hosted-site usage reporting. No recording data or filenames leave the browser.
(function(root){
 'use strict';
 function createAnalytics(env){
  const {storage,navigator,location,crypto,fetch,schedule,version}=env;
  const endpoint='https://analytics.lex-kravitz.workers.dev/';
  const choice='fpx-analytics-choice-v1',visitorKey='fpx-analytics-visitor-v1';
  let visitor=null,session=null,visited=false,generation=0,disabled=false;
  const files=new Map(),seen={import:new Set(),analysis:new Set()};
  const read=k=>{try{return storage.getItem(k)}catch{return undefined}};
  const write=(k,v)=>{try{storage.setItem(k,v);return true}catch{return false}};
  const remove=k=>{try{storage.removeItem(k)}catch{}};
  const privateBrowser=()=>navigator.globalPrivacyControl===true||navigator.doNotTrack==='1'||env.doNotTrack==='1';
  const hosted=()=>location.origin==='https://kravitzlab.github.io'&&location.pathname.startsWith('/FPX/');
  const available=()=>hosted()&&!privateBrowser()&&read(choice)!==undefined;
  const enabled=()=>available()&&!disabled&&read(choice)!=='no';
  function ids(){
   if(!visitor){visitor=read(visitorKey);if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(visitor||'')){visitor=crypto.randomUUID();if(!write(visitorKey,visitor)){visitor=null;return false}}}
   session??=crypto.randomUUID();return true;
  }
  function send(event,recordings=0,recording_hours=0){
   if(!enabled())return;try{if(!ids())return;const v=version();if(!v)return;
    const data={app:'FPX',version:v,event,event_id:crypto.randomUUID(),visitor_id:visitor,session_id:session,recordings,recording_hours,session_type:null},epoch=generation;
    schedule(()=>{if(epoch!==generation||!enabled())return;try{fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),credentials:'omit',referrerPolicy:'no-referrer',keepalive:true}).catch(()=>{})}catch{}});
   }catch{}
  }
  function visit(){if(enabled()&&!visited){visited=true;send('visit')}}
  function record(event,key,rec){if(!enabled()||seen[event].has(key))return;seen[event].add(key);visit();send(event,1,Math.round(rec.t.at(-1)/36)/100)}
  // A ZIP File may supply many recordings. Preserve the entry's distinct local
  // path in the dedup key. Nothing in these keys is included in send().
  function imported(file,rec,path){if(!enabled()||!file||!rec||rec.source!=='upload')return;const key=JSON.stringify(['upload',file.name,file.size,file.lastModified,path||file.name]);files.set(rec.id,key);record('import',key,rec)}
  function analyzed(rec){
   if(!enabled()||!rec)return;
   let key=files.get(rec.id);
   if(rec.source==='KravitzLab example')key=JSON.stringify(['example',rec.name]);
   else if(rec.source==='synthetic'){
    const p=rec.config??{};key=JSON.stringify(['synthetic',rec.name,Object.keys(p).sort().map(k=>[k,p[k]])]);
   }
   if(key)record('analysis',key,rec);
  }
  function set(on){
   if(on&&available()&&write(choice,'yes')){disabled=false;visit()}
   else{disabled=true;write(choice,'no');remove(visitorKey);generation++;visitor=session=null;visited=false;files.clear();seen.import.clear();seen.analysis.clear()}
  }
  if(privateBrowser())remove(visitorKey);visit();
  return {enabled,available,privateBrowser,hosted,set,imported,analyzed};
 }
 if(typeof module!=='undefined')module.exports={createAnalytics};
 else{
  let storage;try{storage=root.localStorage}catch{storage={getItem:()=>{throw Error('Storage unavailable')},setItem:()=>{throw Error('Storage unavailable')},removeItem:()=>{}}}
  const api=createAnalytics({storage,navigator:root.navigator,location:root.location,crypto:root.crypto,fetch:root.fetch.bind(root),schedule:fn=>setTimeout(fn,0),version:()=>document.querySelector('.version')?.textContent.match(/\d+\.\d+\.\d+/)?.[0],doNotTrack:root.doNotTrack});
  const cb=document.getElementById('analytics-consent'),status=document.getElementById('analytics-status');
  function refresh(){cb.checked=api.enabled();cb.disabled=!api.available();status.textContent=api.privateBrowser()?'Off because of your browser privacy settings.':!api.hosted()?'Usage sharing is off when FPX is not hosted.':!api.available()?'Usage sharing is off because browser storage is unavailable.':'';status.hidden=!status.textContent}
  cb.onchange=()=>{api.set(cb.checked);refresh()};refresh();root.FPXAnalytics={...api,refresh};
 }
})(globalThis);

