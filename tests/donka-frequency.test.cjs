const assert=require('node:assert/strict');
const C=require('../assets/core.js');
const preset=C.preset('Donka 2025');
assert.deepEqual(preset.steps.map(s=>s.type),['regress','dff','filter']);
assert(C.validateWorkflow(preset));
assert(C.validateWorkflow({...preset,steps:C.editorSteps(preset.steps)}));
// Direct DFT for a non-power-of-two length, independent of FPX's FFT.
const rate=64,n=173;
const x=Float64Array.from({length:n},(_,i)=>400+Math.sin(i*2*Math.PI*14/rate)+.2*Math.cos(i*2*Math.PI*25/rate));
const y=x.map((v,i)=>500+2.5*(v-400)+.4*Math.sin(i*2*Math.PI*12.3/rate));
function power(a,lo,hi){
 const nn=2**Math.ceil(Math.log2(a.length)),avg=a.reduce((s,v)=>s+v,0)/a.length;let total=0;
 for(let k=1;k<=nn/2;k++){if(k*rate/nn<=lo||k*rate/nn>=hi)continue;let r=0,q=0;
  for(let i=0;i<a.length;i++){r+=(a[i]-avg)*Math.cos(2*Math.PI*k*i/nn);q+=(a[i]-avg)*Math.sin(2*Math.PI*k*i/nn);}
  total+=(k===nn/2?1:4)*(r*r+q*q);
 }
 return total;
}
for(const [lo,hi] of [[10,100],[12,28],[10,rate/2]]) {
 const expected=Math.sqrt(power(y,lo,hi)/power(x,lo,hi));
 assert(Math.abs(C.frequencyReference(x,y,rate,lo,hi).scale-expected)<1e-12);
}
assert(Math.abs(C.frequencyReference(x,x.map(v=>500+2.5*(v-400)),rate).scale-2.5)<1e-12);
for(const r of [5,10,15,20,20+1e-10]){
 const recording={rate:r,x};assert.equal(C.availability(recording,preset),'');assert.equal(C.effectiveStep(recording,preset.steps[0]).step.params.method,'ols');
}
assert.equal(C.availability({rate:30,x:null},preset),'');
assert(C.adaptationNotes({rate:30,x:null},preset).some(n=>n.includes('No UV')));
assert.throws(()=>C.frequencyReference(new Float64Array(n).fill(400),y,rate),/usable high-frequency power/);
const rec=C.synthetic({duration:600,rate:30},73),out=C.run(rec,preset);
assert.equal(C.availability(rec,preset),'');
assert.deepEqual(out.y,C.run(rec,{...preset,steps:C.editorSteps(preset.steps)}).y);
assert(out.y.every(Number.isFinite));assert.equal(out.units,'% ΔF/F');assert.deepEqual(out.traceStages,['regress','dff','filter']);
for(const rate of [5,10,15,20,30]){
 const r=C.synthetic({duration:120,rate},91);
 for(const name of ['Simpson 2024','Donka 2025']){
  const w=C.preset(name),out=C.run({...r,source:'file'},w),notes=C.adaptationNotes(r,w),effective={...w,steps:w.steps.map(s=>C.effectiveStep(r,s).step)};
  assert(out.y.every(Number.isFinite),name+' at '+rate);
  assert.deepEqual(out.y,C.run(r,effective).y);
  assert.equal(notes.length,rate<=20?(name==='Donka 2025'&&rate===5?2:1):0);
  assert.equal(C.availability(r,w),'');
  assert.equal(w.steps[0].params.method,name==='Donka 2025'?'frequency':undefined);
 }
}
const metrics=C.analyze(rec,out,{pre:3,post:5,prominence:2.5,exclude:5},null,true);
assert(metrics.qc);assert(metrics.peaks);assert(metrics.event.Cue);
// Reference checkpoints independently generated with NumPy's one-sided FFT and
// SciPy butter/sosfiltfilt, using PASTa's MATLAB source at commit 6227117.
// The source uses normalized cutoffs rounded against floor(fs/2), symmetric
// 10% record padding, high-pass then low-pass, and 3*order filtfilt edges.
// For 4–5 Hz, use FPX's documented safe-cutoff/true-Nyquist adaptations.
// Include a 1017.25 Hz TDT-like rate to detect low-frequency filter conditioning.
const parityFixtures=[{"rate":4,"n":723,"scale":null,"indices":[0,1,2,7,9,10,72,239,362,578,712,720,721,722],"values":[-0.1688442980458176,-0.19123915540714392,-0.1072398762987028,0.0701424798472427,0.13763407920331872,0.18691526656115842,0.3275752333357924,0.38614845933727554,0.2048534604400769,0.5318516485344515,-0.2648782876784772,-0.3737188656619238,-0.4433726558176768,-0.36365321496488523],"rms":0.3081620413292435},{"rate":5,"n":903,"scale":null,"indices":[0,1,2,9,10,90,298,452,722,892,900,901,902],"values":[-0.12937940914531956,-0.14659365936583607,-0.10283822059091036,0.12445596873210883,0.1875615847200386,0.2953870294889267,0.46166107852357796,0.18693910391874896,0.4024217209601781,-0.3247908142175978,-0.3626274616100639,-0.37513445134537987,-0.3599184656491318],"rms":0.30238596795061623},{"rate":10,"n":1803,"scale":null,"indices":[0,1,2,9,10,18,180,595,902,1442,1792,1800,1801,1802],"values":[-0.13764152746645333,-0.15368606362979492,-0.1722563204497393,-0.03717319756244098,0.0010709920607967615,0.0882609371728196,0.30165338261368274,0.40307043900468525,0.2588590383571806,0.4975011254492505,-0.35083658729395595,-0.3916298443149993,-0.372118704060797,-0.38777872964833304],"rms":0.303252603657155},{"rate":19.7,"n":3549,"scale":null,"indices":[0,1,2,9,10,35,355,1171,1774,2839,3538,3546,3547,3548],"values":[-0.07507206119936173,-0.08044259417440285,-0.09305460695554507,-0.032996109766770365,-0.007412711616191459,0.1561690617242717,0.29287621615740345,0.39080199670507093,0.3206619512925872,0.490726994917064,-0.3430610220953042,-0.3607797375409762,-0.3281233919893919,-0.30955969183001353],"rms":0.3015884407279845},{"rate":20,"n":3603,"scale":null,"indices":[0,1,2,9,10,36,360,1189,1802,2882,3592,3600,3601,3602],"values":[-0.11593825870618751,-0.12185409178829898,-0.13308962512356398,-0.08900662461037476,-0.07096592040204014,0.10028103875765598,0.31598279201017215,0.3866182113114883,0.3059609322285264,0.4479172168635262,-0.3547705000937521,-0.36895109418876226,-0.33843785729181053,-0.3205742096104695],"rms":0.3015110784944669},{"rate":21,"n":3783,"scale":2.4023993415394007,"indices":[0,1,2,9,10,38,378,1248,1892,3026,3772,3780,3781,3782],"values":[-0.17169004779023855,-0.17266030003160832,-0.1754157722137618,-0.17310368607759105,-0.14227862032497546,0.057896344457452904,0.3175068845027136,0.44756985635678653,0.315711577056012,0.4095009379235769,-0.3257657790577224,-0.35715269184626575,-0.33160218008568354,-0.3162540754595437],"rms":0.3035863675732156},{"rate":25,"n":4503,"scale":2.101652828697361,"indices":[0,1,2,9,10,45,450,1486,2252,3602,4492,4500,4501,4502],"values":[-0.09308407987179491,-0.09111035706027756,-0.08890245327539367,-0.10669158585604248,-0.08890037405788087,0.15619188677457246,0.3140113883370567,0.3795121836850658,0.3009778490464274,0.4500355526089565,-0.36744067415716025,-0.400670430801827,-0.3866754412526251,-0.37844211262707295],"rms":0.30111672341128104},{"rate":29.97,"n":5397,"scale":2.319334531366021,"indices":[0,1,2,9,10,54,540,1781,2698,4318,5386,5394,5395,5396],"values":[-0.1607907445332265,-0.15899203561613687,-0.15663720706859072,-0.19139128901803634,-0.18996406875250038,0.0765275091953025,0.30680611575532635,0.43056080518313594,0.3057076788473569,0.4050720999760294,-0.34257982103213847,-0.3813877565831724,-0.3712840095866109,-0.36516531509037903],"rms":0.3023302326303904},{"rate":30,"n":5403,"scale":2.3275398917866066,"indices":[0,1,2,9,10,54,540,1783,2702,4322,5392,5400,5401,5402],"values":[-0.10976186246106479,-0.10905006505738435,-0.10844014950577693,-0.14072393036692754,-0.1382636510705048,0.12092295217872562,0.3337680330414582,0.42132110362539354,0.3003264614179518,0.4156592118689512,-0.35206002790160423,-0.3737167822084377,-0.3644874226790865,-0.35907373355189187],"rms":0.30077691024466585},{"rate":64,"n":11523,"scale":2.284732872754447,"indices":[0,1,2,9,10,115,1152,3803,5762,9218,11512,11520,11521,11522],"values":[-0.09316282338997033,-0.09302186020299984,-0.09281674770674196,-0.0971873281006577,-0.09960117042946592,0.1358553156740134,0.3266511679839542,0.3943367925251106,0.2910150425641982,0.4638987112182953,-0.42884270254499973,-0.4315481455803601,-0.4310358708280087,-0.4307795093281973],"rms":0.3017988172930202},{"rate":100,"n":18003,"scale":2.284583640361845,"indices":[0,1,2,9,10,180,1800,5941,9002,14402,17992,18000,18001,18002],"values":[-0.1057170715593995,-0.10564983394159935,-0.10555460202712262,-0.1057355423053149,-0.10619560026569916,0.1259001360892523,0.32645994098545333,0.409572561126129,0.29160070852678477,0.421136823059312,-0.4165391471283547,-0.4162268496443965,-0.4160733694250029,-0.4159867113786846],"rms":0.30072151410027437},{"rate":200,"n":36003,"scale":2.2845603076027396,"indices":[0,1,2,9,10,360,3600,11881,18002,28802,35992,36000,36001,36002],"values":[-0.11250726175904886,-0.11248423855632099,-0.11245504548859492,-0.11219380133378637,-0.11217544219606916,0.118601080634475,0.31895959369969323,0.40310935674463927,0.28972976720266047,0.4440825908494828,-0.4327873014912871,-0.43308906647335527,-0.4330971254629246,-0.4331048191120351],"rms":0.3015892730804996},{"rate":1017.25,"n":183108,"scale":2.284819173626523,"indices":[0,1,2,9,10,1831,18311,60426,91554,146486,183097,183105,183106,183107],"values":[-0.13353782016347476,-0.13353389104470303,-0.13352977033188124,-0.13349574000112543,-0.1334901816345962,0.09799896774412065,0.3054538790694386,0.4010140326997989,0.29104458983235076,0.45887612324765176,-0.4495339231230702,-0.44961417398065856,-0.4496194903192499,-0.4496237663789946],"rms":0.30293257035982435}];
for (const f of parityFixtures){
 const {rate,n}=f,t=Float64Array.from({length:n},(_,i)=>i/rate),pi=2*Math.PI;
 const uv=t.map(t=>500+8*Math.exp(-t/150)+.9*Math.sin(pi*.2*t)+.3*Math.sin(pi*12.3*t)+.15*Math.cos(pi*34.5*t));
 const signal=t.map((t,i)=>700+2.1*(uv[i]-500)+3*Math.sin(pi*.071*t)+.4*Math.sin(pi*2.2*t)+.3*Math.cos(pi*17.5*t));
 const result=C.run({t,rate,x:uv,y:signal},preset);
 if(f.scale!==null)assert(Math.abs(C.frequencyReference(uv,signal,rate).scale-f.scale)<1e-9,'PASTa scale parity at '+rate+' Hz');
 const tolerance=rate>200?1e-6:1e-8;
 for(let i=0;i<f.indices.length;i++)assert(Math.abs(result.y[f.indices[i]]-f.values[i])<tolerance,'PASTa filtering parity at '+rate+' Hz, sample '+f.indices[i]);
 assert(Math.abs(Math.sqrt(C.mean(result.y.map(v=>v*v)))-f.rms)<tolerance,'PASTa output RMS parity at '+rate+' Hz');
}
console.log('Donka FFT scaling, Nyquist guards, complete workflow and independent PASTa filter parity passed (13 sampling rates).');
