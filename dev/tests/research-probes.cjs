// Observational probes for the known Classic limits (style relations, exclusions, negation, reader coverage, identity).
// Recording evidence is passed as the run passes it: a Map from song ID to what its own tags showed ({ present } or { silent }).
// Prints what the current code does; not a pass/fail test, so run.js doesn't pick it up. Run: node dev/tests/research-probes.cjs
const C = globalThis.Core = require('../../app/core.js');
globalThis.Catalog = require('../../app/catalog.js');
const T = globalThis.Themes = require('../../app/themes.js');
const E = require('../../app/engines.js');
const R = require('../../app/reader.js');
const Snd = require('../../app/sound.js');
const S = {want:['reggaeton'], broad:[], notS:[], taste:[],
  ref:.3, strict:true, info:true};
const pairs = [
 ['reggaeton','latin trap'], ['house','deep house'],
 ['techno','hard techno'], ['afrobeats','amapiano'],
 ['indie folk','indie rock'], ['classic rock','hard rock'],
 ['r&b','neo soul'], ['salsa','bachata'], ['dancehall','reggae'],
 ['shoegaze','dream pop'], ['pop','k-pop'], ['techno','house']
];
console.table(pairs.map(([a,b],i)=>{
 const id=990100+i;
 E.ART.set(id,{v:[[b,1]],at:Date.now()});
 const s={...S,want:[a]};
 return {requested:a,tag:b,similarity:E.tagSim(a,b),
   fit:E.styleFit(id,s).wf,allowed:E.styleOkAt({aid:[id]},s)};
}));
const ex={...S,want:[],notS:['reggaeton'],strict:false,info:false};
E.ART.set(990201,{v:[['reggaeton',1]],at:Date.now()});
E.ART.set(990202,{v:[['jazz',1]],at:Date.now()});
console.table([
 {id:'synthetic-non-reggaeton',aid:[990201],rec:null},
 {id:'synthetic-unknown-reggaeton',aid:[990202],rec:{present:true}},
 {id:'unknown',aid:[990203]}
].map(t=>({id:t.id,allowed:E.styleOkAt(t,ex),
  evidence:E.styleEvidence(t,ex,new Map(t.rec?[[t.id,t.rec]]:[]))})));
const a='I miss you and cry alone. I feel pain and regret. I cannot let go and I am lonely.';
const b='I never cry or feel pain. I am not lonely. I do not miss you and feel no regret.';
const filler=' the day is here and the sky is blue and there is a place where we can walk and talk and look at the trees.';
console.log('Lexical contrast',T.of((a+filler).repeat(3),'en'),T.of((b+filler).repeat(3),'en'));
const requests=[
 'songs expressing grief regardless of tempo','songs about loss and mourning',
 'songs about resilience and overcoming adversity','songs expressing nostalgia for childhood',
 'music for reading without lyrics','music for a funeral that sounds uplifting',
 'songs about grief but no sad songs','happy music about losing someone',
 'sad songs with high energy','instrumental music with no vocals',
 'reggaeton, no trap','music to dance to, no reggaeton'
];
console.table(requests.map(x=>({request:x,summary:R.read(x).summary,traits:JSON.stringify(R.read(x).traits)})));
for(const f of [{e:.3,v:.2},{e:.9,v:.2},{e:.9,v:.8},undefined]){
 const p={tgt:{},moodT:[{v:[0,.4],e:[0,.62]}],prof:{}};
 console.log('Mood',f,E.fitOf({f},p),E.fitOf({f},{...p,tgt:{e:[.65,1]}}));
}
const f={e:.85,d:.8,v:.75,ac:.1,sc:.3,bpm:110,m:1};
const th=o=>Object.fromEntries(T.KEYS.map(k=>[k,o[k]||0]));
const anchor={f,th:th({sad:.9}),exp:'clean'};
const D=E.directionOf([{t:anchor,w:2},{t:anchor,w:1}]);
for(const t of [anchor,{f,exp:'clean'},
 {f,th:th({love:.9}),exp:'clean'},
 {f:{e:.15,d:.15,v:.15,ac:.9,sc:.05,bpm:60,m:0},th:th({sad:.9}),exp:'clean'}])
 console.log('Direction',E.dirFit(t,D));
for(const n of [0,3,4,5]){
 const key=C.norm(C.firstArtist('Example artist'));
 const take=E.fillTaker(new Map([[key,n]]),5);
 console.log('Cap',n,[1,2,3].map(i=>take({id:'t'+i,t:'Test track '+i,a:'Example artist',aid:[88001]})));
}
const take=E.fillTaker(new Map(),5);
console.log('Same-name artist collision',[1,2,3].map(i=>take({id:'t'+i,t:'Different track '+i,a:'Same Name',aid:[88000+i]})));
console.log('Class count',Snd.CLASSES.length);
for(const label of ['Latin Trap','Dembow','Drill','Amapiano','Bachata','Afrobeats','Corrido','Banda'])
 console.log(label,Snd.CLASSES.filter(c=>c.toLowerCase().endsWith('---'+label.toLowerCase())));
