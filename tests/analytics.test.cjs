const assert=require('node:assert/strict'),{createAnalytics}=require('../assets/analytics.js'),{randomUUID}=require('node:crypto');
const setup=({privacy={},initial=[],blocked=false,location={origin:'https://kravitzlab.github.io',pathname:'/FPX/'}}={})=>{
 const data=new Map(initial),queued=[],sent=[];
 const storage={getItem:k=>{if(blocked)throw Error('blocked');return data.get(k)??null},setItem:(k,v)=>{if(blocked)throw Error('blocked');data.set(k,v)},removeItem:k=>data.delete(k)};
 const api=createAnalytics({storage,navigator:privacy,location,crypto:{randomUUID},version:()=>'0.1.16',schedule:f=>queued.push(f),fetch:async(url,opts)=>sent.push({url,opts,body:JSON.parse(opts.body)})});
 return {api,data,sent,flush:()=>{while(queued.length)queued.shift()()}};
};
const a=setup(),r={id:'1',source:'upload',t:[0,3600]},f={name:'secret.csv',size:500,lastModified:42};
assert.equal(a.api.enabled(),true);a.flush();assert.deepEqual(a.sent.map(x=>x.body.event),['visit']);
a.api.imported(f,r);a.api.imported(f,r);a.api.analyzed(r);a.api.analyzed(r);a.api.imported(f,{...r,source:'synthetic'});a.flush();
assert.deepEqual(a.sent.map(x=>x.body.event),['visit','import','analysis']);
for(const x of a.sent){assert.equal(x.url,'https://analytics.lex-kravitz.workers.dev/');assert.equal(x.body.app,'FPX');assert.equal(x.opts.credentials,'omit');assert.equal(x.opts.referrerPolicy,'no-referrer');assert(!x.opts.body.includes('secret.csv'));assert.deepEqual(Object.keys(x.body).sort(),['app','event','event_id','recording_hours','recordings','session_id','session_type','version','visitor_id'].sort())}
assert.equal(a.sent[1].body.recording_hours,1);
a.api.imported({...f,name:'another.csv'},{...r,id:'2'});a.api.set(false);a.flush();assert.equal(a.sent.length,3);assert(!a.data.has('fpx-analytics-visitor-v1'));assert.equal(a.data.get('fpx-analytics-choice-v1'),'no');
const persisted=setup({initial:[...a.data]});assert.equal(persisted.api.enabled(),false);persisted.api.imported(f,r);persisted.flush();assert.equal(persisted.sent.length,0);persisted.api.set(true);persisted.flush();assert.deepEqual(persisted.sent.map(x=>x.body.event),['visit']);
for(const privacy of [{globalPrivacyControl:true},{doNotTrack:'1'}]){const p=setup({privacy});p.api.set(true);p.flush();assert.equal(p.sent.length,0);assert.equal(p.api.enabled(),false)}
const local=setup({location:{origin:'http://127.0.0.1:8765',pathname:'/'}});local.flush();assert.equal(local.api.enabled(),false);assert.equal(local.sent.length,0);
const blocked=setup({blocked:true});blocked.flush();assert.equal(blocked.api.enabled(),false);assert.equal(blocked.sent.length,0);
const cancelled=setup();cancelled.api.set(false);cancelled.flush();assert.equal(cancelled.sent.length,0);
console.log('Default-on analytics, saved opt-out, privacy signals, data minimization and deduplication passed.');
