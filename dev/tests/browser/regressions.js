// Offline IndexedDB and UI tests. Run with Playwright and Chromium, no live accounts or server.
//   node dev/tests/browser/regressions.js
// Set PLAYWRIGHT and CHROME to use a local package or browser.
'use strict';
let chromium;
try { ({ chromium } = require(process.env.PLAYWRIGHT || 'playwright')); }
catch (error) { console.error('Install Playwright or set PLAYWRIGHT to its absolute path.', error.message); process.exit(2); }
const fs = require('node:fs'), path = require('node:path');
const ROOT=path.resolve(__dirname,'../../..'), origin='https://mixer.test/';
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const field=(p,name)=>p.getByLabel(name,{exact:true});
const tab=(p,name)=>p.getByRole('tab',{name});
const go=async(p,hash,sel)=>{await p.evaluate(h=>location.hash=h,hash); await p.locator(sel).first().waitFor({state:'visible'});};
const results=[];
if (!fs.existsSync(path.join(ROOT, 'app', 'core.js')) || !fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error('Supply the directory of a MIXER checkout as the first argument.');
  process.exit(2);
}
function report(id,problem,obs){results.push({id,status:problem?'REPRO':'OK',obs});console.log(problem ? 'FAIL' : 'ok  ',id,problem ? JSON.stringify(obs) : '');}
async function init(browser,id,w=390,h=844,colorScheme='light'){
  const ctx=await browser.newContext({viewport:{width:w,height:h},colorScheme,isMobile:w<=480,hasTouch:w<=480,reducedMotion:'reduce',serviceWorkers:'block'});
  // Observe every tab, including exceptions during navigation and in a second tab.
  ctx.on('weberror',event=>{
    console.error('pageerror:',id,event.error().message);
    results.push({id,status:'ERROR'});
  });
  await ctx.route('**/*',async r=>{
    const url=r.request().url();
    if(!url.startsWith(origin)) return r.abort();
    const file=path.resolve(ROOT,new URL(url).pathname.slice(1)||'index.html');
    if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.fulfill({status:404,body:''});
    return r.fulfill({path:file});
  });
  ctx.setDefaultTimeout(15000);
  const p=await ctx.newPage();
  await p.goto(origin);await p.locator('button:text-is("Create a playlist")').waitFor();
  await p.evaluate(()=>{S.genres=[{id:132,name:'Pop'},{id:152,name:'Rock'}];});
  return {p,ctx};
}
async function seed(p,n=1,pend=3,cap=10,name='After Hours'){
  return p.evaluate(async({n,pend,cap,name})=>{
    const dir=emptyDir();dir.text='Dance pop with a strong beat';dir.form.genres=[{id:132,name:'Pop'}];
    const pl=Core.createPlaylist({name,method:'NATURAL_LANGUAGE',direction:dir,capacity:cap,engine:{mode:'classic'}});
    const tracks=Array.from({length:n+pend},(_,i)=>({id:'it:'+(i+1),t:'Track '+(i+1),a:'Artist '+(i+1),dur:202,lang:{main:'en',langs:['en']},y:2024,exp:'explicit'}));
    for(const t of tracks)S.tr.set(t.id,t);
    Core.appendCandidates(pl,tracks,{batchId:'initial'},getTrack);Core.approve(pl,tracks.slice(0,n).map(t=>t.id));
    S.pls.set(pl.id,pl);S.meta.order.unshift(pl.id);
    await saveMeta([{store:'kv',key:'pl:'+pl.id,value:pl},...tracks.map(t=>({store:'tracks',value:t}))]);render();return pl.id;
  },{n,pend,cap,name});
}
async function examine(browser,id,fn){
  let c;
  try{c=await init(browser,id);await fn(c.p,c.ctx);}
  catch(e){console.error('ERROR',id,e.message);results.push({id,status:'ERROR'});}
  finally{if(c)await c.ctx.close();}
}
async function run(browser){

  await examine(browser,'dialog',async p=>{
    await seed(p);await p.locator('.pl').click();await button(p,'Add songs').click();
    await field(p,'Search by song or artist').focus(); await p.waitForTimeout(65);
    const trail=[];
    for(let i=0;i<4;i++){await p.keyboard.press('Tab');trail.push(await p.evaluate(()=>[!!document.activeElement.closest('[role=dialog]'),document.activeElement.ariaLabel||document.activeElement.innerText?.slice(0,16)||document.activeElement.tagName]));}
    report('DIALOG-TAB',trail.some(x=>!x[0]),trail);
    await p.goBack();await p.waitForTimeout(140);
    const remaining=await p.locator('.sheet.addsongs').isVisible();
    report('DIALOG-BACK',remaining||!await button(p,'Add songs').isVisible(),{home:await p.title(),oldDialog:remaining});
  });

  await examine(browser,'search',async p=>{
    await button(p,'Create a playlist').click(); await p.getByText('From artists and songs',{exact:true}).click();
    await p.evaluate(()=>{Artists.quick=async()=>[];Catalog.searchAll=async q=>{const r={tracks:[{id:'it:'+q,t:q,a:'Artist'}]};return q==='First'?new Promise(res=>window.finishFirst=()=>res(r)):r;}});
    const q=field(p,'Search songs and artists');await q.fill('First');await q.press('Enter');await p.waitForFunction(()=>!!window.finishFirst);
    await q.fill('Second');await q.press('Enter');await p.getByText('Second',{exact:true}).waitFor();
    await p.evaluate(()=>window.finishFirst());await p.waitForTimeout(60);
    const current=await q.inputValue(),display=await p.locator('.res .t').first().innerText();
    report('SEARCH-ORDER',current!==display,{current,display});
  });

  await examine(browser,'description',async p=>{
    await button(p,'Create a playlist').click();await p.getByText('Describe it',{exact:true}).click();
    await field(p,'Playlist name').fill('New mix');const desc=field(p,'Description');
    await desc.fill('Music from 1990 to 1999');await button(p,'Read my description').click();await button(p,'Read it again').waitFor();
    const old=await p.evaluate(()=>S.create.st.dir.form.era);
    await desc.fill('Music from 2010 to 2019');
    await p.evaluate(()=>{Engines.Classic.generate=async()=>({found:0,checked:0});});
    await button(p,'Create and find songs').click();await p.waitForTimeout(275);
    if(!await p.locator('.tabs').isVisible()){await button(p,'Keep my filters').waitFor();
      await button(p,'Read it again').click();
      await p.waitForFunction(()=>S.create.st.dir.form.era?.[0]===2010);
      report('DIRECTION-STALE',false,{created:false});return;}
    const saved=await p.evaluate(()=>{const d=S.pls.get(S.route.id).direction;return [d.text,d.form.era]});
    report('DIRECTION-STALE',saved[0].includes('2010')&&!!old&&JSON.stringify(old)===JSON.stringify(saved[1]),{old,saved});
  });

  await examine(browser,'backup',async p=>{
    await seed(p,0,0,10,'First');await seed(p,0,0,10,'Second');
    const obs=await p.evaluate(async()=>{
      const names=ids=>ids.map(id=>S.pls.get(id)?.name);const before=names(S.meta.order);
      let raw;download=(name,data)=>raw=data;await saveBackup();
      const backup=JSON.parse(raw);confirmSheet=async()=>true;
      await restoreBackup({text:async()=>raw});
      const after=names((await DB.get('kv','meta')).value.order);return {before,saved:names(backup.meta.order),after};
    });
    report('BACKUP-ORDER',JSON.stringify(obs.before)!==JSON.stringify(obs.after),obs);
  });

  await examine(browser,'invalid-track',async p=>{
    const obs=await p.evaluate(async()=>{
      const pl=Core.createPlaylist({name:'Archive',capacity:10,direction:emptyDir()});const t={id:'it:9001',a:'A',t:'Song'};
      Core.addManual(pl,t,()=>t);
      let prompt='';confirmSheet=async o=>{prompt=o.text;return true;};
      await restoreBackup({text:async()=>JSON.stringify({app:'prendete-mix',v:3,playlists:[pl],tracks:[{id:t.id,a:'A'}]})});
      const saved=(await DB.get('kv','pl:'+pl.id)).value;
      return {warned:prompt.includes('no details')||!prompt,count:saved?.order.length,track:(await DB.get('tracks',t.id)).found};
    });
    report('BACKUP-MISSING',!obs.warned||obs.count!==0,obs);
  });

  await examine(browser,'settings',async p=>{
    await go(p,'#/settings','input[type=password]');
    const ai=await p.evaluate(()=>{const k=Object.keys(Engines.PROVIDERS).find(x=>!Engines.PROVIDERS[x].wip);Engines.PROVIDERS[k].models=async()=>{throw new Error('Simulated provider failure');};return Engines.PROVIDERS[k].label;});
    const fld=field(p,ai+' key');await fld.fill('test-only');await fld.locator('..').getByRole('button').click();await p.waitForTimeout(70);
    const visible=await p.getByText('Simulated provider failure').isVisible();
    report('AI-ERROR',!visible,{provider:ai,visible});
    await p.evaluate(()=>{DB.update=async()=>{throw new Error('Simulated write failure');};});
    const store=field(p,'Apple Music store');await store.selectOption('ca');await p.waitForTimeout(80);
    const obs=await p.evaluate(async()=>({toast:document.querySelector('#toast').innerText,selected:Catalog.SETTINGS.country,saved:(await DB.get('kv','meta')).value.country}));
    report('SETTINGS-SAVE',obs.toast==='Saved.'||obs.selected!==obs.saved,obs);
  });

  await examine(browser,'preview',async p=>{
    await seed(p);await p.locator('.pl').click();
    await p.evaluate(()=>{window.calls=0;sampleUrl=async()=>{window.calls++;return null;};});
    const play=button(p,'Play sample of Track 1');await play.click();await p.getByText(/No sample found/).waitFor();
    await play.click();await p.waitForTimeout(160);
    const obs=await p.evaluate(()=>({sampleLookups:window.calls,silent:A.src===SILENT,paused:A.paused,control:document.querySelector('#pplay').ariaLabel}));
    report('PREVIEW-RETRY',obs.sampleLookups<2||obs.silent||!obs.paused,obs);
  });

  // The app sees only a fixture server. Capture what it would send for an existing remote list.
  await examine(browser,'Spotify',async p=>{
    const obs=await p.evaluate(async()=>{
      const writes=[];let lookups=0;
      Spotify.configure({id:'fixture',tok:{at:'demo',rt:'demo',exp:Date.now()+600000},save:()=>{}});
      window.fetch=async(url,opt={})=>{
        if(opt.method==='PUT'||opt.method==='POST'){
          writes.push({method:opt.method,uris:JSON.parse(opt.body).uris});return new Response('{}',{status:200});
        }
        lookups++;return new Response(JSON.stringify({error:{message:'unavailable'}}),{status:503});
      };
      const outcomes=[];
      for(const partial of [false,true]){
        const tracks=[{id:'it:7',a:'Fake artist',t:'Song'}];
        if(partial)tracks.push({id:'it:8',t:'Known',a:'F',spv:3,spid:'f'.repeat(22),spProof:{sp:'f'.repeat(22),a:'F',t:'Known'}});
        try{const res=await Spotify.savePlaylist({name:'Demo',id:'fixture',tracks});outcomes.push({added:res.added,missing:res.missing.length});}catch(e){outcomes.push({error:e.message});}
      }
      return {lookups,writes,outcomes};
    });
    report('SPOTIFY-REPLACE',!obs.lookups||obs.writes.length>0||obs.outcomes.some(x=>!x.error),obs);
  });

  await examine(browser,'selection',async(p,ctx)=>{
    const id=await seed(p);await go(p,'#/p/'+id+'/recs','.rcard');
    await button(p,'List').click();await button(p,'Select songs').click();await p.locator('.ckb').first().check();
    const key=await p.locator('.row:has(.ckb:checked)').getAttribute('data-k');
    await p.locator('.ckb:checked').evaluate(x=>x.blur());
    const other=await ctx.newPage();await other.goto(p.url());await other.locator('.rcard').waitFor();
    const otherKey=await other.locator('.rcard').getAttribute('data-k');
    if(key!==otherKey)throw new Error('Selection order changed');
    await button(other,'Approve').click();
    await p.waitForFunction(({id,key})=>Core.stateOf(S.pls.get(id),key)==='APPROVED',{id,key});
    await p.waitForTimeout(100);
    const checked=await p.locator('.ckb:checked').count(),stale=await button(p,'Reject 1').isVisible();
    if(stale)await button(p,'Reject 1').click();await p.waitForTimeout(200);
    const state=await p.evaluate(async({id,key})=>Core.stateOf((await DB.get('kv','pl:'+id)).value,key),{id,key});
    report('SELECTION-TABS',checked||stale||state!=='APPROVED',{key,checked,stale,state});
  });

  await examine(browser,'direction reset',async p=>{
    const id=await seed(p,10,0,10);await p.locator('.pl').click();
    await p.evaluate(async id=>{
      const snap=clone(S.pls.get(id));snap.name='Prior undo';
      await DB.tx([{store:'kv',key:'snap:'+id,value:snap}]);S.snaps.set(id,snap);
      S.tmp.set('it:90',{id:'it:90',a:'New Artist',t:'New song',dur:200});
      saveDirection(id,{dir:emptyDir(),must:['it:90'],unmust:[]});
    },id);
    await button(p,'Reset curation…').click();await button(p,'Reset curation').click();await p.waitForTimeout(250);
    const obs=await p.evaluate(async id=>{const pl=(await DB.get('kv','pl:'+id)).value,undo=await DB.get('kv','snap:'+id);
      return {count:pl.order.length,hasNew:pl.order.includes('it:90'),toast:document.querySelector('#toast').innerText,undo:undo.found};},id);
    report('RESET-FULL',!obs.hasNew||obs.count!==1||!obs.undo,obs);
  });

  await examine(browser,'identity',async p=>{
    const obs=await p.evaluate(()=>{
      const a={id:'it:100',t:'Neon',a:'One',dur:200,isrc:'USAAA2000001'},b={id:'dz:101',t:'Neon (feat. Two)',a:'One; Two',dur:204,isrc:'USAAA2000002'};
      const c={...a,id:'dz:102'},get=id=>[a,b,c].find(x=>x.id===id);
      const pl=Core.createPlaylist({name:'Mix',direction:emptyDir(),capacity:10});
      Core.addManual(pl,a,get);let addCode;
      try{Core.addManual(pl,b,get);}catch(e){addCode=e.code;}
      const independent=Core.createPlaylist({name:'Mix 2',direction:emptyDir(),capacity:10});Core.addManual(independent,a,get);
      const snap=Core.remove(independent,[a.id]);Core.addManual(independent,c,get);Core.unremove(independent,snap);
      return {catalogSeparate:Catalog.clash(a,b),coreSame:Core.sameRecording(a,b),addCode,afterUndo:independent.order.map(x=>get(x).isrc)};
    });
    report('VERSION-MERGE',!obs.catalogSeparate||obs.coreSame||!!obs.addCode,{catalogSeparate:obs.catalogSeparate,coreSame:obs.coreSame,addCode:obs.addCode});
    report('UNDO-TWIN',new Set(obs.afterUndo).size<obs.afterUndo.length,obs.afterUndo);
  });

  await examine(browser,'anchor order',async p=>{
    const id=await seed(p,44,0,50);
    const obs=await p.evaluate(async id=>{
      const pl=S.pls.get(id);pl.direction=emptyDir();const newSong={id:'it:45',t:'Manual song',a:'Other',dur:210};
      S.tr.set(newSong.id,newSong);Core.addManual(pl,newSong,getTrack);
      Catalog.themesOf=async()=>null;
      const ctx={latest:()=>pl,getTrack,saveTracks:async()=>{},never:[],stopped:()=>true};
      const list=async()=>(await Engines.buildProfile(ctx)).anchors.map(t=>t.id);
      const before=await list();Core.reorder(pl,'it:45',0);const after=await list();
      return {approved:pl.order.length,anchors:before.length,dropped:before.filter(x=>!after.includes(x)),gained:after.filter(x=>!before.includes(x))};
    },id);
    report('ANCHOR-ORDER',obs.anchors!==40||!!obs.dropped.length||!!obs.gained.length,obs);
  });

  await examine(browser,'stale generation',async(p,ctx)=>{
    const id=await seed(p);await go(p,'#/p/'+id+'/recs','.rcard');
    const other=await ctx.newPage();await other.goto(p.url());await other.locator('.rcard').waitFor();
    // Both jobs have the same direction and epoch. Only the second round owns the queue.
    const begin=async(page,key,hold)=>page.evaluate(async({id,key,hold})=>{
      Engines.Classic.generate=async(ctx,opt)=>{
        if(hold)await new Promise(resolve=>window.releaseBatch=resolve);
        const t={id:key,t:'New '+key,a:'Artist '+key,dur:210,y:2024};
        const r=await opt.onBatch([{t}]);return {found:r.added,checked:1};
      };
      window.runBatch=startJob(id,'recal');if(!hold)await window.runBatch;
    },{id,key,hold});
    await begin(p,'it:401',true);await p.waitForFunction(()=>!!window.releaseBatch);
    await begin(other,'it:402',false);
    await p.evaluate(async()=>{window.releaseBatch();await window.runBatch;});
    const obs=await p.evaluate(async id=>{const pl=(await DB.get('kv','pl:'+id)).value;
      return {round:pl.round,songs:Core.idsIn(pl,'PENDING').map(k=>[k,pl.rels[k].round])};},id);
    if(!obs.songs.some(x=>x[0]==='it:402'))throw new Error('Second batch not accepted');
    report('ROUND-TABS',obs.songs.some(x=>x[0]==='it:401'),obs);
  });

  await examine(browser,'handed-over queue',async(p,ctx)=>{
    const id=await seed(p);await go(p,'#/p/'+id+'/recs','.rcard');
    const other=await ctx.newPage();await other.goto(p.url());await other.locator('.rcard').waitFor();
    await p.evaluate(id=>{
      Engines.Classic.generate=async()=>new Promise(()=>{window.holding=true;});startJob(id,'recal');
    },id);
    await p.waitForFunction(()=>window.holding);
    await other.waitForFunction(id=>Core.counts(S.pls.get(id)).pending===0,id);
    await p.close();
    const obs=await other.evaluate(async id=>{
      Engines.Classic.generate=async()=>{throw new Error('Simulated outage');};
      await startJob(id,'recal');
      const pl=(await DB.get('kv','pl:'+id)).value;
      return {pending:Core.counts(pl).pending,retained:pl.cleared?.rels?.length||0,round:pl.round};
    },id);
    report('ROUND-RECOVERY',obs.pending!==3,obs);
  });

  await examine(browser,'playing results',async p=>{
    await seed(p);await p.locator('.pl').click();
    await p.evaluate(()=>{sampleUrl=async()=>SILENT;Catalog.searchAll=async()=>({tracks:[20,21].map(n=>({id:'it:'+n,t:'Preview '+n,a:'Test artist'}))});});
    await button(p,'Add songs').click();const q=field(p,'Search by song or artist');await q.fill('Preview');await q.press('Enter');
    for(const n of [20,21]){
      await button(p,'Play sample of Preview '+n).click();
      await p.waitForFunction(n=>P.k==='it:'+n&&!A.paused&&!P.loading&&document.querySelector('.songresults [data-k="it:'+n+'"].playing'),n);
    }
    const obs=await p.evaluate(()=>({current:P.k,indicators:Array.from(document.querySelectorAll('.songresults .playing .eq')).filter(e=>e.offsetWidth>0).map(x=>x.closest('[data-k]').dataset.k)}));
    report('PLAYING-ROWS',obs.indicators.length!==1||obs.indicators[0]!==obs.current,obs);
  });

  await examine(browser,'range input',async p=>{
    await button(p,'Create a playlist').click();await p.getByText('Describe it',{exact:true}).click();
    await button(p,'Use the form instead').click();await field(p,'Playlist name').fill('Range');
    const genre=button(p,'Pop');await genre.focus();await p.keyboard.press('Space');
    const active=await p.evaluate(()=>({focus:document.activeElement.tagName,selected:document.querySelector('[aria-label="Genres"] [aria-pressed=true]')?.innerText}));
    report('FILTER-FOCUS',active.focus!=='BUTTON'||active.selected!=='Pop',active);
    for(const [label,value] of [['Lowest BPM','180'],['Highest BPM','90'],['From year','2024'],['To year','2000']]){
      const f=field(p,label);await f.fill(value);await f.blur();
    }
    await p.evaluate(()=>{Engines.Classic.generate=async()=>({found:0,checked:0});});
    await button(p,'Create and find songs').click();await p.waitForTimeout(300);
    const obs=await p.evaluate(async()=>{if(!S.route.id)return {created:false};const f=(await DB.get('kv','pl:'+S.route.id)).value.direction.form;return {created:true,bpm:f.bpm,era:f.era};});
    report('RANGE-ORDER',obs.created||!await field(p,'Lowest BPM').evaluate(e=>e.getAttribute('aria-invalid')==='true'),obs);
  });

  await examine(browser,'failed removal',async p=>{
    await p.evaluate(async()=>{S.meta.keys={...S.meta.keys,lastfm:'FAKE-FOR-TEST'};await saveMeta();});
    await go(p,'#/settings','input[type=password]');
    await p.evaluate(()=>{DB.update=async()=>{throw new Error('Simulated write failure');};});
    await button(p,'Last.fm options').click();await p.getByRole('menuitem',{name:'Remove the key'}).click();await p.waitForTimeout(140);
    const obs=await p.evaluate(async()=>({toast:document.querySelector('#toast').innerText,stillStored:!!(await DB.get('kv','meta')).value.keys?.lastfm}));
    report('KEY-REMOVAL',!obs.stillStored||!obs.toast.includes('failed'),obs);
  });

  await examine(browser,'catalog gap',async p=>{
    await seed(p);await p.locator('.pl').click();
    await p.evaluate(()=>{
      window.spotifyHits=0;window.isrcChecks=0;
      Catalog.Deezer.search=async()=>{throw new Error('Network failed');};Catalog.ITunes.search=async()=>[];
      Spotify.ready=()=>true;Spotify.searchTracks=async()=>{window.spotifyHits++;return [{sp:'demo',t:'Orchids',a:'Demo band',isrc:'USAAA2100007'}];};
      Catalog.Deezer.byIsrc=async()=>{window.isrcChecks++;return null;};
    });
    await button(p,'Add songs').click();const q=field(p,'Search by song or artist');await q.fill('Orchids');await q.press('Enter');
    await p.waitForFunction(()=>window.isrcChecks>0);await p.waitForTimeout(60);
    const obs=await p.evaluate(()=>({hits:window.spotifyHits,checks:window.isrcChecks,text:document.querySelector('.addsongs [role=status]').innerText,rows:document.querySelectorAll('.songresults .res').length}));
    report('CATALOG-GAP',!obs.hits||obs.rows!==0||!obs.text.includes('verify'),obs);
  });

  await examine(browser,'local search and bulk actions',async p=>{
    const id=await seed(p,230,2,250);
    await p.evaluate(id=>Core.reject(S.pls.get(id),['it:231','it:232']),id);
    await p.locator('.pl').click();await button(p,'Arrange').click();
    const q=field(p,'Find in playlist');
    await p.locator('.ckb').first().check();await q.fill('artist 230');
    const filtered=await p.locator('.row').count(),hiddenSelection=await p.locator('.batch').count();
    const locked=await button(p,'Move Track 230 up').isDisabled();
    await button(p,'Clear search').click();
    report('LOCAL-FILTER',filtered!==1||hiddenSelection||!locked||await p.locator('.row').count()!==230,{filtered,hiddenSelection,locked});
    await tab(p,/Rejected/).click();
    await field(p,'Find in rejected').fill('231');
    report('REJECTED-FILTER',await p.locator('.row').count()!==1||!await p.locator('[data-k="it:231"]').isVisible());
  });

  await examine(browser,'playlist actions',async p=>{
    const id=await seed(p,10,2,10);
    await go(p,'#/p/'+id+'/recs','.rcard');
    const more=button(p,'More for this playlist'), menu=name=>p.getByRole('menuitem',{name});
    await more.click();
    const ready=await menu('Save to Spotify').isEnabled();
    await menu('Save to Spotify').click();
    const login=button(p,'Log in with Spotify');
    await login.waitFor();
    report('SPOTIFY-SETUP',!ready||!await login.isEnabled()||await field(p,'Spotify Client ID').count()>0||
      /developer dashboard|redirect uri|client id/i.test(await p.locator('.spconnect').innerText()));
    await button(p,'Close').click();
    await p.evaluate(id=>{
      const pl=S.pls.get(id);
      S.jobs.set(id,{kind:'recal',msg:'Service details'});
      S.meta.keys.spotify={id:'fixture',pls:{}};
      Spotify.configure({id:'fixture',tok:{at:'at',rt:'rt',exp:Date.now()+600000},save:()=>{}});
      window.writes=[];
      for(const k of pl.order){
        const t=getTrack(k);
        Spotify.attach(t,{...t,sp:String(k.split(':')[1]).padStart(22,'0')});
      }
      window.fetch=async(url,opt={})=>{
        if(url.endsWith('/me/playlists'))return Response.json({id:'local'});
        if(url.endsWith('/items')){writes.push([opt.method,JSON.parse(opt.body).uris.length]);return Response.json({});}
        throw Error('unhandled request');
      };
      render();
    },id);
    await more.click();await menu('Save to Spotify').click();
    await p.waitForFunction(()=>writes.length===1&&!spotifySaves.size);
    await p.evaluate(id=>{Core.setStatus(S.pls.get(id),'COMPLETED');render();},id);
    await more.click();await menu('Update on Spotify').click();
    await p.waitForFunction(()=>writes.length===2&&!spotifySaves.size);
    const obs=await p.evaluate(()=>({writes,progress:document.querySelector('#jobmsg')?.textContent}));
    report('SAVE-UPDATE-DURING-JOB',JSON.stringify(obs.writes)!==JSON.stringify([['POST',10],['PUT',10]])||obs.progress!=='Finding songs…',obs);
    await p.evaluate(id=>{S.jobs.delete(id);spotifyReports.delete(id);report(id,'Detailed background work');},id);
    const quiet=await p.locator('main').innerText();
    report('QUIET-REVIEW',/Service details|Detailed background work|Skip pauses|Random fill|Recalibrate replaces/.test(quiet),quiet);
    await more.click();await menu('Last run').click();
    report('RUN-DETAILS',!(await p.getByRole('dialog').innerText()).includes('Detailed background work'));
  });

  await examine(browser,'Spotify login and return',async p=>{
    const id=await seed(p,1,1,10);
    const writes=[],loginId=await p.locator('meta[name="spotify-client-id"]').getAttribute('content');
    if(!/^[a-f0-9]{32}$/.test(loginId))throw Error("Missing site client ID");
    await go(p,'#/p/'+id+'/playlist','.addpick');
    let auth,token,access=403,changed=false;
    await p.route('https://accounts.spotify.com/authorize?**',async r=>{
      auth=new URL(r.request().url()).searchParams;
      const back=origin+'?code=demo&state='+encodeURIComponent(auth.get('state'));
      // Navigate in a separate request so the test origin stays intercepted.
      await r.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(back)+')</script>'});
    });
    await p.route('https://accounts.spotify.com/api/token',async r=>{
      token=new URLSearchParams(r.request().postData());
      await r.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{access_token:'test',refresh_token:'test',expires_in:3600}});
    });
    await p.route('https://api.spotify.com/**',async r=>{
      const req=r.request(),path=new URL(req.url()).pathname;
      const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,PUT,OPTIONS'};
      if(req.method()==='OPTIONS')return r.fulfill({headers,status:204});
      if(path==='/v1/me'){
        if(changed)await p.evaluate(id=>{S.pls.get(id).order=[];},id);
        return r.fulfill({headers,status:access,json:{id:'demo',display_name:'Tester'}});
      }
      if(path==='/v1/search')return r.fulfill({headers,json:{tracks:{items:[{id:'c'.repeat(22),name:'Track 1',artists:[{name:'Artist 1'}],explicit:true,duration_ms:202000}]}}});
      writes.push([req.method(),path,req.postDataJSON()]);
      await r.fulfill({headers,json:{id:'saved'}});
    });
    const login=async()=>{
      await button(p,'More for this playlist').click();
      await p.getByRole('menuitem',{name:'Save to Spotify'}).click();
      await button(p,'Log in with Spotify').click();
      await p.waitForFunction(()=>typeof S!=='undefined'&&S.route&&!S.ui.spBusy&&location.hash.endsWith('/playlist'));
    };
    await login();
    report('SPOTIFY-ACCESS-DENIED',writes.length!==0||await p.evaluate(()=>Spotify.ready()||!!S.meta.keys.spotify?.tok));
    access=200;changed=true;await login();
    report('SPOTIFY-STALE-RETURN',writes.length!==0||!await p.evaluate(()=>Spotify.ready()));
    await p.evaluate(()=>Spotify.disconnect());
    await p.waitForFunction(async()=>!(await DB.get("kv","meta")).value.keys.spotify.tok);
    await p.reload();await p.locator('.addpick').first().waitFor();
    changed=false;await login();
    await p.waitForFunction(()=>!!S.meta.keys.spotify?.pls&&!spotifySaves.size);
    report('SPOTIFY-PKCE',auth.get('client_id')!==loginId||auth.get('redirect_uri')!==origin||
      token.get('client_id')!==loginId||!token.get('code_verifier')||token.has('client_secret')||new URL(p.url()).search!=='');
    report('SPOTIFY-RESUME',writes.length!==2||writes[0][1]!=='/v1/me/playlists'||writes[0][2].public!==false||
      writes[1][1]!=='/v1/playlists/saved/items'||writes[1][2].uris.join()!=='spotify:track:'+'c'.repeat(22),writes);
  });

  await examine(browser,'unverified Spotify transfer',async p=>{
    const id=await seed(p,1,0,10);
    await go(p,'#/p/'+id+'/playlist','.addpick');
    await p.evaluate(id=>{
      const t=getTrack(S.pls.get(id).order[0]);
      Object.assign(t,{t:'Not Like Us',a:'Kendrick Lamar',dur:274,isrc:'USUG12400910'});
      S.meta.keys.spotify={id:'fixture',pls:{[id]:'remote'}};
      Spotify.configure({id:'fixture',tok:{at:'demo',rt:'demo',exp:Date.now()+600000},save:()=>{}});
      window.writes=[];
      window.fetch=async(url,opt={})=>{
        if(url.endsWith('/items')){writes.push([opt.method,JSON.parse(opt.body).uris]);return Response.json({});}
        const item={id:'z'.repeat(22),name:'Not Like Cheddar',artists:[{name:'Wrong artist'}],duration_ms:274000,explicit:true};
        if(url.includes('/tracks/'))return Response.json({...item,id:'a'.repeat(22),name:t.t,artists:[{name:t.a}],external_ids:{isrc:t.isrc}});
        return Response.json({tracks:{items:[item]}});
      };
      render();
    },id);
    const start=async()=>{await button(p,'More for this playlist').click();await p.getByRole('menuitem',{name:'Update on Spotify'}).click();};
    await start();await button(p,'Find Not Like Us').click();
    await button(p,'Use Not Like Cheddar by Wrong artist').click();
    await p.getByRole('dialog',{name:'Use this recording?'}).waitFor();
    await button(p.getByRole('dialog',{name:'Use this recording?'}),'Cancel').click();
    report('SPOTIFY-NO-SUBSTITUTION',await p.evaluate(()=>writes.length>0));
    const q=field(p,'Song, artist or Spotify link');
    await q.fill('https://open.spotify.com/track/'+'a'.repeat(22)+'?si=example');await q.press('Enter');
    await button(p,'Use Not Like Us by Kendrick Lamar').click();
    await button(p,'Replace with 1 song').click();
    await p.waitForFunction(()=>!spotifySaves.size);
    const writes=await p.evaluate(()=>window.writes);
    report('SPOTIFY-REVIEW-LINK',JSON.stringify(writes)!==JSON.stringify([['PUT',['spotify:track:'+'a'.repeat(22)]]]),writes);
    await start();await button(p,'Cancel').click();await p.waitForFunction(()=>!spotifySaves.size);
    report('SPOTIFY-REVIEW-CANCEL',await p.evaluate(()=>writes.length!==1));
  });

  await examine(browser,'Spotify automatic retry',async p=>{
    const id=await seed(p,1,0,10);
    await go(p,'#/p/'+id+'/playlist','.addpick');
    await p.evaluate(id=>{
      const t=getTrack(S.pls.get(id).order[0]);
      S.meta.keys.spotify={id:'fixture',pls:{}};
      Spotify.configure({id:'fixture',tok:{at:'demo',rt:'demo',exp:Date.now()+600000},save:()=>{}});
      Spotify.attach(t,{...t,sp:'x'.repeat(22)});
      window.tries=[];window.requests=[];
      window.fetch=async (url,o={})=>{
        if(url.endsWith('/me/playlists')){
          tries.push(Date.now());
          if(tries.length===1)return Response.json({error:{status:429}},{status:429,headers:{'Retry-After':'2'}});
          return Response.json({id:'private'});
        }
        requests.push([o.method,JSON.parse(o.body).uris]);
        return Response.json({});
      };
      render();
    },id);
    await button(p,'More for this playlist').click();
    await p.getByRole('menuitem',{name:'Save to Spotify'}).click();
    await p.locator('.sp-progress').filter({hasText:'Retrying at'}).waitFor();
    const canStop=await button(p,'Cancel').isVisible();
    await p.waitForFunction(()=>!spotifySaves.size);
    const obs=await p.evaluate(()=>({tries,requests,notice:document.querySelector('.jobreport')?.innerText}));
    report('SPOTIFY-RETRY',!canStop||obs.tries.length!==2||obs.tries[1]-obs.tries[0]<2000||obs.requests.length!==1||!obs.notice.includes('Saved on Spotify'),obs);
  });

  await examine(browser,'Spotify catalog quota',async p=>{
    const id=await seed(p,2,0,10);
    await go(p,'#/p/'+id+'/playlist','.addpick');
    await p.evaluate(id=>{
      S.meta.keys.spotify={id:'fixture',pls:{[id]:'existing'}};
      Spotify.configure({id:'fixture',tok:{at:'demo',rt:'demo',exp:Date.now()+600000},save:()=>{}});
      const [first,second]=S.pls.get(id).order.map(getTrack);
      Spotify.attach(first,{...first,sp:'a'.repeat(22)});
      Object.assign(second,{t:'Not Like Us',a:'Kendrick Lamar',dur:274,isrc:'USUG12400910'});
      window.reads=0;window.writes=[];
      window.fetch=async (url,opt={})=>{
        if(url.includes('api.reccobeats.com/v1/track?')){
          const hit={isrc:second.isrc,trackTitle:second.t,durationMs:274192,artists:[{name:second.a}],href:'https://open.spotify.com/track/'+'b'.repeat(22)};
          return Response.json({content:[hit,{...hit,trackTitle:'Not Like Cheddar',durationMs:48018,href:'https://open.spotify.com/track/'+'z'.repeat(22)}]});
        }
        if(url.endsWith('/items')){writes.push([opt.method,JSON.parse(opt.body).uris]);return Response.json({});}
        reads++;
        return Response.json({error:{reason:'QUOTA_EXCEEDED'}},{status:429,headers:{'Retry-After':'1200'}});
      };
      render();
    },id);
    const review=async()=>{
      await button(p,'More for this playlist').click();
      await p.getByRole('menuitem',{name:'Update on Spotify'}).click();
      await button(p,'Use catalog matches').waitFor();
    };
    await review();
    const issues=[];
    for(const [width,height] of [[320,568],[390,844],[844,390]]){
      await p.setViewportSize({width,height});
      const obs=await p.evaluate(()=>{
        const dim=s=>document.querySelector(s).getBoundingClientRect();
        return {h:dim('.reviewlist').height,over:dim('.spmatch .foot').bottom-innerHeight,scroll:document.querySelector('.spmatch').scrollWidth-innerWidth};
      });
      if(obs.h<44||obs.over>0||obs.scroll>0)issues.push({width,...obs});
    }
    report('SPOTIFY-QUOTA-LAYOUT',issues.length>0,issues);
    await button(p,'Cancel').click();
    await p.waitForFunction(()=>!spotifySaves.size);
    report('SPOTIFY-QUOTA-CANCEL',await p.evaluate(()=>writes.length!==0));
    await review();
    await button(p,'Use catalog matches').click();
    await button(p,'Replace with 2 songs').click();
    await p.waitForFunction(()=>!spotifySaves.size);
    const obs=await p.evaluate(id=>({reads,writes,verified:Spotify.verified(getTrack(S.pls.get(id).order[1]))}),id);
    report('SPOTIFY-QUOTA-REVIEW',obs.reads!==1||obs.verified||JSON.stringify(obs.writes)!==JSON.stringify([['PUT',['spotify:track:'+'a'.repeat(22),'spotify:track:'+'b'.repeat(22)]]]),obs);
  });

  await examine(browser,'review layout',async p=>{
    const issues=[];
    for(const [width,height] of [[320,568],[390,844],[844,390]]){
      await p.setViewportSize({width,height});
      const obs=await p.evaluate(()=>{
        const tracks=Array.from({length:20},(_,i)=>({t:'Title '+i,a:'Artist '+i}));
        reviewSpotify(tracks,210,new Set(),true);
        const rect=s=>document.querySelector(s).getBoundingClientRect();
        const list=rect('.reviewlist'),note=rect('.warning'),actions=rect('.spmatch .foot');
        return {h:list.height,gap:note.top-list.bottom,foot:actions.top-note.bottom,over:actions.bottom-innerHeight};
      });
      if(obs.h<58||obs.gap<0||obs.foot<0||obs.over>0)issues.push({width,...obs});
      await button(p,'Cancel').click();
    }
    report('SPOTIFY-REVIEW-LAYOUT',issues.length>0,issues);
  });

  await examine(browser,'toolbar placement',async p=>{
    const id=await seed(p,3,5,10);
    await go(p,'#/p/'+id+'/playlist','.addpick');
    for(const [name,key] of [[/Playlist,/,'playlist'],[/Rejected/,'rejected'],[/Playlist settings/,'settings'],[/Recommendations/,'recs']]){
      await tab(p,name).click();
      await p.waitForFunction(k=>S.route.tab===k,key);
      const visible=await button(p,'Random fill').isVisible();
      report('FILL-PLACEMENT-'+key,visible!==(key==='playlist'));
    }
    const issues=[];
    for(const mode of ['Cards','List']){
      await button(p,mode).click();
      // Check both sides of each toolbar breakpoint, including the view switch at 355px.
      for(const width of [320,355,356,360,365,366,390,412,420,421,480,650,660,661,690,844,1366]){
        await p.setViewportSize({width,height:800});
        await p.waitForFunction(()=>!!document.querySelector('.compact-sort')===(innerWidth<=660));
        const obs=await p.evaluate(()=>{
          const box=s=>document.querySelector(s).getBoundingClientRect(),a=box('.recal'),b=box('.tool select');
          return {w:innerWidth,y:a.y-b.y,off:a.right-innerWidth,h:a.height,sort:b.width};
        });
        const canSwitch=await button(p,mode==='Cards'?'List':'Cards').isVisible();
        const canSelect=mode!=='List'||await button(p,'Select songs').isVisible();
        if(!canSwitch||!canSelect||Math.abs(obs.y)>2||obs.off>0||obs.h<44||obs.sort<70)issues.push({mode,...obs});
      }
    }
    report('RECALIBRATE-NEXT-TO-SORT',issues.length>0,issues);
  });

  await examine(browser,'direct save and CSV',async p=>{
    const id=await seed(p,1,0,10);
    const obs=await p.evaluate(async id=>{
      const pl=S.pls.get(id), song=getTrack(pl.order[0]);
      const correct='a'.repeat(22),bad='b'.repeat(22);
      Object.assign(song,{t:'Not Like Us',a:'Kendrick Lamar',dur:274,spid:bad,spv:2,isrc:'TEST00000001'});
      const wrong={name:'Not Like Cheddar',artists:[{name:'Someone else'}],duration_ms:274000,explicit:true,id:bad,external_ids:{isrc:song.isrc}};
      const right={...wrong,id:correct,name:song.t,artists:[{name:song.a}]};
      const writes=[];
      S.meta.keys.spotify={id:'fixture',pls:{}};
      Spotify.configure({id:'fixture',tok:{at:'demo',rt:'demo',exp:Date.now()+600000},save:()=>{}});
      window.fetch=async(url,opt={})=>{
        if(url.includes('/me/playlists'))return Response.json({id:'local'});
        if(url.endsWith('/items')){writes.push([opt.method,JSON.parse(opt.body).uris]);return Response.json({});}
        return Response.json({tracks:{items:url.includes('isrc')?[wrong]:[wrong,right]}});
      };
      await saveToSpotify(pl);await saveToSpotify(pl);
      return {writes,expected:[['POST',['spotify:track:'+correct]],['PUT',['spotify:track:'+correct]]],csv:toCsv([song])};
    },id);
    report('SPOTIFY-IDENTITY',JSON.stringify(obs.writes)!==JSON.stringify(obs.expected),obs);
    report('CSV-IDENTITY',!obs.csv.includes('1,Not Like Us,Kendrick Lamar,')||obs.csv.includes('Cheddar'),obs);
  });

  for(const [w,h] of [[320,568],[390,844],[844,390],[1366,768]]) {
    await examine(browser,'review controls '+w,async p=>{
      await p.setViewportSize({width:w,height:h});
      const id=await seed(p,3,2,10);
      await p.evaluate(()=>{getTrack('it:4').t='A long title (feat. Another Artist)';sampleUrl=async()=>SILENT;});
      await go(p,'#/p/'+id+'/recs','.rcard');
      if(w===844){
        await tab(p,/Playlist,/).click();
        await p.evaluate(()=>{Catalog.searchAll=async()=>({tracks:Array.from({length:8},(_,i)=>({id:'it:'+(i+50),t:'One '+i,a:'Artist',y:2026,exp:'explicit'}))});});
        await button(p,'Add songs').click();
        const q=field(p,'Search by song or artist');await q.fill('One');await q.press('Enter');
        await p.locator('.songresults .res').first().waitFor();
        const shown=await p.evaluate(()=>[...document.querySelectorAll('.songresults .res')].filter(e=>e.getBoundingClientRect().bottom<=e.parentElement.getBoundingClientRect().bottom+1).length);
        report('LANDSCAPE-RESULTS',shown<4,{shown});return;
      }
      await p.locator('.big').click();await p.locator('#player').waitFor();
      const obs=await p.evaluate(()=>{
        const box=document.querySelector('.decide').getBoundingClientRect(),top=document.querySelector('#player').getBoundingClientRect().top;
        return {bottom:box.bottom,top,overflow:document.documentElement.scrollWidth-innerWidth};
      });
      report('PLAYER-CONTROLS-'+w,obs.overflow>0||obs.bottom>obs.top+1,obs);
      await button(p,'Skip').click();
      await p.waitForFunction(id=>Core.counts(S.pls.get(id)).pending===1,id);
      await button(p,'Skip').click();await p.locator('.rcard').waitFor({state:'detached'});
      await button(p,'Recalibrate').waitFor();
    });
  }
}

async function main() {
  const b = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: ['--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    await run(b);
    const counts = {};
    for (const x of results) counts[x.status] = (counts[x.status] || 0) + 1;
    console.log(JSON.stringify({ counts }));
    process.exitCode = counts.ERROR ? 2 : counts.REPRO || !counts.OK ? 1 : 0;
  } finally {
    await b.close();
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 2; });
