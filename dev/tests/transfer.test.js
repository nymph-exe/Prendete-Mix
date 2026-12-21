// Direct transfers, search pooling and account boundaries. No network.
const assert = require("node:assert/strict");
const SP = require("../../app/spotify.js");
let count = 0, calls = 0;
const check = (label, value) => { assert.ok(value, label); count++; console.log("ok  " + label); };
const source = {t:"Not Like Us",a:"Kendrick Lamar",isrc:"USUG12400910",dur:274,exp:"explicit"};
const right = { type:"track",id:"r".repeat(22),name:source.t, artists:[{name:source.a}], external_ids:{isrc:source.isrc}, duration_ms:274000, explicit:true };
const wrong = { ...right, id:"x".repeat(22),name:"Not Like Cheddar" };
const signIn = name => SP.configure({id:"test",tok:{rt:name,at:name,exp:Date.now()+600000}});
const response = (items,best) => Response.json({tracks:{items},best_match:{items:[best]}});
const rejected = async p => p.then(()=>null,err=>err);
(async () => {
  signIn("A");
  const eq = (a,b) => SP.same({...source,...a},{...SP.parse(right),...b});
  check("subtitles and movement names matter even with a shared code", !eq({t:"Of Matter - Proxy"},{t:"Of Matter - Retrospect"}));
  check("different remix credits never collapse", !eq({t:"Example (A Remix)"},{t:"Example (B Remix)"}));
  check("clean labels and explicit tracks do not mix", !eq({t:"Not Like Us (Clean)"},{}));
  check("compound names are not truncated", !eq({a:"Earth, Wind & Fire"},{a:"Earth"}) && eq({a:"Earth, Wind & Fire"},{a:"Earth, Wind & Fire"}));
  check("a genuine joint credit can move between artist fields", eq({a:"A & B"},{a:"A; B"}));
  check("apostrophes can move with timing and recording evidence", eq({t:"Don't"},{t:"Dont"}) &&
    !eq({t:"Don't",isrc:null},{t:"Dont"}) && !eq({t:"Don't",dur:279},{t:"Dont"}));
  check("remaster labels with matching metadata are benign", eq({t:"Not Like Us - 2025 Remaster"},{}));
  check("malformed saved URIs never go into a playlist write",
    !SP.verified({...source,spv:3,spid:"bad",spProof:{...SP.parse(right),sp:"bad"}}));
  const queries = [];
  global.fetch=async url=>{
    calls++;
    const q=new URL(url).searchParams;
    queries.push(q.get("best_match"));
    return response([wrong],right);
  };
  const tracks=[{id:"one",...source},{id:"two",...source}];
  await SP.matchAll(tracks,{strict:true});
  check("identical concurrent searches share one call", calls===1 && queries[0]==="true");
  check("an extra verified result can rescue a miss", tracks.every(t=>SP.verified(t)&&t.spid===right.id));
  global.fetch=async()=>response([right],wrong);
  const other={id:"three",...source};
  await SP.match(other,true);
  check("a misleading best match cannot override a regular result",other.spid===right.id);
  global.fetch=async()=>response([right],right);
  check("a duplicate best match is not displayed twice",(await SP.searchTracks("query")).length===1);
  global.fetch=async url=>new URL(url).searchParams.has("best_match")?Response.json({},{status:400}):response([right]);
  check("a search endpoint without the optional parameter still works",(await SP.findTracks("query"))[0].sp===right.id);
  const linked = Array.from({length:205},(_,i)=>({
    ...source, id:"dz:"+i, t:"Song "+i, f:{sp:"https://open.spotify.com/track/"+String(i).padStart(22,"0")}
  }));
  const sizes=[], single=[];
  global.fetch=async url=>{
    const u=new URL(url);
    if (u.pathname==="/v1/tracks") {
      const ids=u.searchParams.get("ids").split(",");
      sizes.push(ids.length);
      return Response.json({tracks:ids.map(id=>({...right,id,name:+id===72?"Wrong song":"Song "+Number(id)}))});
    }
    single.push(u.pathname);
    return response([{...right,name:"Song 72"}]);
  };
  await SP.matchAll(linked,{strict:true});
  check("205 linked songs use three bounded requests", sizes.join() === "100,100,5" && single.join()==="/v1/search");
  check("a bad bulk result is recovered independently", linked.every(SP.verified) && linked[72].spid===right.id);
  let reviewed=false, writes=0;
  global.fetch=async(url,opt)=>{
    if(opt.method!=="GET")writes++;
    return response([{...right,external_ids:{isrc:"OTHER"}}],wrong);
  };
  const pending={id:"four",...source};
  const error=await rejected(SP.savePlaylist({id:"saved",tracks:[other,pending],review:async(rows,n,failures,options)=>{
    reviewed=rows[0]===pending&&options.get(pending).some(x=>x.sp===right.id);
    signIn("B");
    return new Map();
  }}));
  check("ambiguous results are returned to review without becoming matches",reviewed&&!SP.verified(pending));
  check("changing the connected account during review stops all writes",error?.code==="NOAUTH"&&!writes);
  let start, complete;
  const refresh=new Promise(resolve=>{start=resolve;});
  SP.configure({tok:{rt:"expired",exp:0}});
  global.fetch=()=>new Promise(resolve=>{complete=resolve;start();});
  const renewing=rejected(SP.me());
  await refresh;
  SP.disconnect();
  complete(Response.json({access_token:"late",refresh_token:"late"}));
  check("a delayed refresh cannot reconnect a signed-out user",(await renewing)?.code==="NOAUTH"&&!SP.ready());
  signIn("C");
  let attempts=0;
  global.fetch=async()=>{attempts++;return Response.json({error:{reason:"QUOTA_EXCEEDED"}},{status:429,headers:{"Retry-After":"2"}});};
  const a=await rejected(SP.searchTracks("a")), b=await rejected(SP.searchTracks("b"));
  check("a quota response suspends subsequent reads without replay", a?.status===429&&b?.status===429&&attempts===1);
  console.log(count+" passed, 0 failed");
})().catch(e=>{console.error("FAIL",e);process.exitCode=1;});
