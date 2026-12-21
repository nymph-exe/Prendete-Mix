// Evaluate only retrieval from the bundled song table. See classic-context.md.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,"../..");
const Core=global.Core=require(root+'/app/core.js'), Cat=global.Catalog=require(root+'/app/catalog.js'), A=require(root+'/app/assess.js'), E=require(root+'/app/engines.js');
const read=(dir,file)=>JSON.parse(fs.readFileSync(root+'/data/songs/'+dir+'/'+file.toString(16).padStart(3,'0')+'.json'));
const entries=new Map();
for(let i=0;i<512;i++)for(const [k,v] of Object.entries(read('k',i)))entries.set(k,v);
const ns=Array.from({length:246},(_,i)=>read('n',i)).flat();
const names=ns.map(([t,a],id)=>({t,a,id,key:Cat.SongTable.key(t,a),lead:Core.norm(Core.firstArtist(a))}));
const context=require(root+'/app/context.js');
const cache=new Map();
function of(t){
 if(cache.has(t.key))return cache.get(t.key);
 const e=entries.get(t.key);
 const l=e&&{id:parseInt(e[2],36),n:e[0],sim:e[1].split(' ').slice(0,40).map(z=>{const [id,s]=z.split(':');return {t:names[parseInt(id,36)],s:+s/100}})};
 cache.set(t.key,l);return l
}
const discounts=Array.from({length:28},(_,i)=>1/Math.log2(i+2));
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const hash=x=>crypto.createHash('sha256').update(String(x)).digest().readUInt32BE(0);
const {DATA='art',PART='dev',LIMIT='999999',N='12'}=process.env;
if (!["art","tidy"].includes(DATA) || !["dev","test"].includes(PART) ||
    !Number.isInteger(+N) || +N<5 || !process.argv[2]) throw Error("See classic-context.md for inputs");
function* targets(){
 const seen=new Set(),keys=new Map();
 const source=DATA==='art'?fs.readFileSync(process.argv[2],"utf8").trim().split('\n'):JSON.parse(fs.readFileSync(process.argv[2],"utf8")).map(x=>[hash("tidy-"+x.id),x.id,Object.values(x.tracks)]);
 for(let p of source){
   let [a,id,tracks]=typeof p==='string'?JSON.parse(p):p;
   if((a%3===0)!==(PART==='dev')||seen.has(a))continue;
   if(DATA==='tidy'&&tracks.length<(+N+10))continue;
   const unique=new Map();
   for(const {t,a} of tracks){
     const m=t+"\t"+a;
     if(!keys.has(m))keys.set(m,Core.versionTags(t).length?null:Cat.SongTable.key(t,a));
     const k=keys.get(m);
     if(k&&!unique.has(k))unique.set(k,{t,a,id:k,key:k});
   }
   const arr=[...unique.values()];
   if(arr.length<(DATA==='art'?10:+N+10))continue;
   const visible=DATA==='art'?Math.min(+N,arr.length-5):+N;
   if(arr.slice(0,visible).filter(t=>entries.has(t.key)).length<2)continue;
   seen.add(a);yield [id,arr,visible];
   if(seen.size>=+LIMIT)break
 }
}
const rng=A.rng(986);
function rank(groups,known,hold,vector) {
  const rows=new Map();
  for (const g of groups) {
    const list=g.sim.filter(x=>!known.has(x.t.key));
    const max=Math.max(1e-9,...list.map(x=>x.s));
    list.forEach(({t,s},i)=>{
      const row=rows.get(t.key)||{t,tableId:t.id,per:{table:0}};
      row.per.table+=(s/max||.5)/(1+.06*i);
      rows.set(t.key,row);
    });
  }
  const arr=[...rows.values()];
  const sorted=()=>arr.slice().sort((a,b)=>b.per.table-a.per.table);
  const metrics=order=>{
    const hits=order.map(x=>+hold.has(x.t.key)), m=hits.slice(0,20);
    return [m.reduce((s,x,i)=>s+x*discounts[i],0)/discounts.slice(0,hold.size).reduce((s,x)=>s+x,0),
        m.reduce((s,x)=>s+x,0)/hold.size,hits.reduce((s,x)=>s+x,0)/hold.size,
        new Set(order.slice(0,20).map(x=>x.t.lead)).size,order.length];
  };
  const before=metrics(sorted().slice(0,28));
  const applied=context.refine(arr,groups.map(g=>g.id),vector);
  const after=applied?metrics(context.shortlist(sorted(),g=>g.t.lead)):before;
  return {before,after,applied};
}
async function main(){
 const vector=await context.load(Cat.SONG_V);
 if (!vector) throw Error("No matching compact vectors");
 const results=[];
 for(const [id,arr,n] of targets()){
   Math.random=A.rng(hash(id));
   const seeds=arr.slice(0,n),known=new Set(seeds.map(x=>x.key)),hold=new Set(arr.slice(n,n+(DATA==='art'?5:10)).map(x=>x.key));
   const groups=E.seedSongs({ev:{manual:seeds},pl:{round:1},refs:[]},12).map(of).filter(Boolean);
   results.push(rank(groups,known,hold,vector));
 }
 if(!results.length)throw Error("No eligible playlists");
 console.log(DATA,PART,N,"lists",results.length,"used context",results.filter(r=>r.applied).length);
 for(const [k,name] of ["nDCG@20","Recall@20","Recall@28","Artists@20","Slots"].entries()){
   const a=results.map(r=>r.before[k]), b=results.map(r=>r.after[k]), ds=b.map((x,i)=>x-a[i]);
   const ci=Array.from({length:5000},()=>{let sum=0;for(let j=0;j<ds.length;j++)sum+=ds[Math.floor(rng()*ds.length)];return sum/ds.length;}).sort((a,b)=>a-b);
   console.log(name,...[mean(a),mean(b),mean(ds),ci[125],ci[4874]].map(x=>x.toFixed(6)));
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});
