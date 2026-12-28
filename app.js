
const IS_MARVEL = document.documentElement.dataset.universe === "marvel";
const STORAGE = {
  data: IS_MARVEL ? "starpath.marvel.timeline.v1" : "starpath.timeline.v3",
  watched: IS_MARVEL ? "starpath.marvel.watched.v1" : "starpath.watched.v3",
  current: IS_MARVEL ? "starpath.marvel.current.v1" : "starpath.current.v3",
  initialized: IS_MARVEL ? "starpath.marvel.initialized.v1" : "starpath.initialized.v3"
};

const $ = s => document.querySelector(s);
const state = { data:null, items:[], index:0, watched:new Set() };

function legacyKeyFor(item){
  return [item.show||"", item.episode||"", item.title||""].join("|").toLowerCase().replace(/\s+/g," ").trim();
}
const STAR_CARD_CURRENT="starpath.current-card.v1";
const STAR_MOVIE_MIGRATED="starpath.movie-card-migration.v1";
const STAR_MOVIE_BACKUP="starpath.movie-progress-backup.v1";
const STAR_MOVIE_REVIEW="starpath.movie-progress-review.v1";
function isBundledStarWars(){
  return !IS_MARVEL && state.data && state.data.sourceNote!=="Imported master chronology";
}
// A stable row identity for this chronology, distinct from watch-once content identity.
// Save the exact card even when a title is repeated elsewhere.
function cardKeyFor(item){
  return `star-card:${Number(item.position)}|${legacyKeyFor(item)}`;
}
function keyFor(item){
  // Movie break rows (including resume-only cues) are independently tracked.
  // Same-episode repeats, especially the optional Porgs! shortcut, remain watch-once.
  return isBundledStarWars() && movieBreakFor(item) ? cardKeyFor(item) : legacyKeyFor(item);
}
function migrateMovieProgress(){
  if(!isBundledStarWars() || localStorage.getItem(STAR_MOVIE_MIGRATED)) return;
  const groups=new Map();
  for(const item of state.items){
    if(!movieBreakFor(item)) continue;
    const key=legacyKeyFor(item);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(item);
  }
  const original=[...state.watched];
  // Save the complete prior state before changing any watched flag. A repeated
  // legacy title cannot establish which individual footage/cue was completed.
  if(!localStorage.getItem(STAR_MOVIE_BACKUP)){
    localStorage.setItem(STAR_MOVIE_BACKUP,JSON.stringify({
      watched:original,
      current:localStorage.getItem(STORAGE.current),
      initialized:localStorage.getItem(STORAGE.initialized)
    }));
  }
  const migrated=new Set(original);
  const unresolved=[];
  for(const [legacy,items] of groups){
    if(!migrated.has(legacy)) continue;
    migrated.delete(legacy);
    if(items.length===1) migrated.add(cardKeyFor(items[0]));
    else unresolved.push({legacy,positions:items.map(x=>x.position)});
  }
  // Retain a prior review record if this migration is interrupted and repeated.
  const priorReview=localStorage.getItem(STAR_MOVIE_REVIEW);
  if(unresolved.length && !priorReview) localStorage.setItem(STAR_MOVIE_REVIEW,JSON.stringify(unresolved));
  localStorage.setItem(STORAGE.watched,JSON.stringify([...migrated]));
  localStorage.setItem(STAR_MOVIE_MIGRATED,"1");
  state.watched=migrated;
}
function movieReviewPending(){
  return isBundledStarWars() && !!localStorage.getItem(STAR_MOVIE_REVIEW);
}
function esc(s=""){ return String(s).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }
function toast(msg){
  const el=$("#toast"); el.textContent=msg; el.classList.add("show");
  clearTimeout(toast.t); toast.t=setTimeout(()=>el.classList.remove("show"),1800);
}
function save(){
  localStorage.setItem(STORAGE.data, JSON.stringify(state.data));
  localStorage.setItem(STORAGE.watched, JSON.stringify([...state.watched]));
  const cur=state.items[state.index];
  if(cur){
    // Keep the old bookmark field compatible; augment it with the exact row.
    localStorage.setItem(STORAGE.current,legacyKeyFor(cur));
    if(isBundledStarWars()) localStorage.setItem(STAR_CARD_CURRENT,cardKeyFor(cur));
  }
}
function loadSaved(){
  try{ state.watched=new Set(JSON.parse(localStorage.getItem(STORAGE.watched)||"[]")); }
  catch{ state.watched=new Set(); }
}
// Migrate saved Season 1 keys when the bundled Disney+ split premiere is installed.
function migrateResistanceProgress(data){
  if(IS_MARVEL || !data.resistanceProgressMigration) return;
  const marker="starpath.resistance-split-premiere.v1";
  if(localStorage.getItem(marker)) return;
  const mapping=data.resistanceProgressMigration;
  const oldWatched=[...state.watched];
  for(const oldKey of oldWatched){
    if(!Object.prototype.hasOwnProperty.call(mapping,oldKey)) continue;
    state.watched.delete(oldKey);
    for(const newKey of mapping[oldKey]) state.watched.add(newKey);
  }
  const current=localStorage.getItem(STORAGE.current);
  if(current && Object.prototype.hasOwnProperty.call(mapping,current)){
    localStorage.setItem(STORAGE.current,mapping[current][0]);
  }
  localStorage.setItem(STORAGE.watched,JSON.stringify([...state.watched]));
  localStorage.setItem(marker,"1");
}
function findCurrentIndex(){
  if(isBundledStarWars()){
    const exact=localStorage.getItem(STAR_CARD_CURRENT);
    const legacy=localStorage.getItem(STORAGE.current);
    if(exact && legacy){
      const i=state.items.findIndex(x=>cardKeyFor(x)===exact && legacyKeyFor(x)===legacy);
      if(i>=0) return i;
    }
  }
  const explicit=Number(state.data?.currentPosition);
  if(explicit){
    const ei=state.items.findIndex(x=>Number(x.position)===explicit);
    if(ei>=0 && !localStorage.getItem(STORAGE.current)) return ei;
  }
  const saved=localStorage.getItem(STORAGE.current);
  if(saved){
    const i=state.items.findIndex(x=>legacyKeyFor(x)===saved || keyFor(x)===saved); if(i>=0) return i;
  }
  const m=state.data.currentMatch;
  if(m){
    const i=state.items.findIndex(x =>
      (x.show||"").toLowerCase()===m.show.toLowerCase() &&
      (x.episode||"").toLowerCase()===m.episode.toLowerCase() &&
      (x.title||"").toLowerCase().includes(m.title.toLowerCase())
    );
    if(i>=0) return i;
  }
  const i=state.items.findIndex(x=>!state.watched.has(keyFor(x)));
  return i>=0?i:0;
}
function backlogPositions(){
  return new Set((state.data.backlogPositions||[]).map(Number));
}
function applyInitialState(){
  if(localStorage.getItem(STORAGE.initialized)) return;
  const through=Number(state.data.initialWatchedThrough)||0;
  const backlog=backlogPositions();
  const forcedUnmarked=new Set((state.data.specialUnmarkedPositions||[]).map(Number));
  state.items.forEach(x=>{
    const p=Number(x.position)||0;
    if(p <= through && !backlog.has(p) && !forcedUnmarked.has(p)) state.watched.add(keyFor(x));
  });
  localStorage.setItem(STORAGE.initialized,"1");
}
function masterTotal(){
  return Number(state.data.masterTotal)||state.items.length;
}
function absoluteWatchedCount(){
  if(state.items.length < masterTotal()){
    const first=state.items[0]?.position||1;
    let inferred=Math.max(0,first-1);
    const sliceWatched=state.items.filter(x=>state.watched.has(keyFor(x))).length;
    return Math.min(masterTotal(), inferred+sliceWatched);
  }
  return state.items.filter(x=>state.watched.has(keyFor(x))).length;
}
// Bundled chronology metadata is additive: preserve user-imported titles, watch state and progress.
const chronologyEraDates = [
  [83,"c. 233–232 BBY"],[235,"Prequel era · c. 40–19 BBY"],
  [302,"Early Empire · c. 19–10 BBY"],[425,"Rebellion era · c. 13–1 BBY"],
  [437,"Original trilogy · c. 3–4 ABY"],[484,"New Republic · c. 9 ABY"],
  [485,"New Republic · after c. 9 ABY"],[Infinity,"Sequel era · c. 34–35 ABY"]
];
function estimatedChronology(item){
  if(IS_MARVEL) return "";
  const p=Number(item.position);
  if(!Number.isFinite(p))return "";
  return chronologyEraDates.find(([end])=>p<=end)?.[1]||"";
}
function isUpcoming(item){
  if(!IS_MARVEL) return false;
  if(item.releaseAt) return new Date(item.releaseAt).getTime() > Date.now();
  if(item.releaseDate) return new Date(item.releaseDate+"T23:59:59-04:00").getTime() > Date.now();
  return false;
}
// Presentation only: the existing bundled cut points, titles, and watch keys stay intact.
const MOVIE_BREAKS = {
  "427": {
    "start": "Beginning",
    "end": "01:00:56",
    "next": "#428 · The Path Ahead",
    "return": "#429 · Resume at 01:00:56",
    "title": "Episode V: The Empire Strikes Back"
  },
  "429": {
    "start": "01:00:56",
    "finish": true,
    "title": "Resume The Empire Strikes Back"
  },
  "431": {
    "start": "Beginning",
    "end": "01:06:18",
    "next": "#432 · Ewok Escape",
    "return": "#433 · Resume at 01:06:18",
    "title": "Episode VI: Return of the Jedi"
  },
  "433": {
    "start": "01:06:18",
    "finish": true,
    "title": "Resume Return of the Jedi"
  },
  "507": {
    "start": "Beginning",
    "end": "00:16:43",
    "next": "#508–509 · Sands of Jakku, BB-8 Bandits",
    "return": "#510 · Resume at 00:16:43",
    "title": "Episode VII: The Force Awakens"
  },
  "510": {
    "start": "00:16:43",
    "end": "00:49:20",
    "cue": 511,
    "next": "#512 · Tracker Trouble",
    "return": "#513 · Resume at 00:49:20",
    "title": "Resume The Force Awakens"
  },
  "511": {
    "start": "00:16:43",
    "end": "00:49:20",
    "next": "#512 · Tracker Trouble",
    "return": "#513 · Resume at 00:49:20",
    "title": "Episode VII: The Force Awakens"
  },
  "513": {
    "start": "00:49:20",
    "end": "01:10:50–01:11:05",
    "next": "#514–515 · Resistance S1E20–21",
    "return": "#516 · Resume at the same point",
    "title": "Resume The Force Awakens"
  },
  "516": {
    "start": "01:10:50–01:11:05",
    "end": "01:20:55",
    "next": "#517 · Resistance S2E1",
    "return": "#518 · Resume at 01:20:55",
    "title": "The Force Awakens — Resistance crossover continuation"
  },
  "518": {
    "start": "01:20:55",
    "end": "01:42:55",
    "cue": 519,
    "next": "#520 · Perilous Pursuit",
    "return": "#521 · Resume at 01:42:55",
    "title": "The Force Awakens — resume after Resistance S2E1"
  },
  "519": {
    "start": "01:20:55",
    "end": "01:42:55",
    "next": "#520 · Perilous Pursuit",
    "return": "#521 · Resume at 01:42:55",
    "title": "Episode VII: The Force Awakens"
  },
  "521": {
    "start": "01:42:55",
    "finish": true,
    "title": "Resume The Force Awakens"
  },
  "522": {
    "start": "Beginning",
    "end": "00:51:40",
    "next": "#523–524 · Porg Problems and Porgs!",
    "return": "#525 · Resume at 00:51:40",
    "title": "Episode VIII: The Last Jedi"
  },
  "525": {
    "start": "00:51:40",
    "end": "00:54:03",
    "cue": 526,
    "next": "#527 · Shuttle Shock",
    "return": "#528 · Resume at 00:54:03–00:54:04",
    "title": "Resume The Last Jedi"
  },
  "526": {
    "start": "00:51:40",
    "end": "00:54:03",
    "next": "#527 · Shuttle Shock",
    "return": "#528 · Resume at 00:54:03–00:54:04",
    "title": "Episode VIII: The Last Jedi"
  },
  "528": {
    "start": "00:54:03–00:54:04",
    "end": "00:57:37",
    "cue": 529,
    "optional": true,
    "next": "#530 · Porgs! (only if not watched at #524)",
    "return": "#531 · Otherwise keep playing",
    "title": "Resume The Last Jedi"
  },
  "529": {
    "start": "00:54:03–00:54:04",
    "end": "00:57:37",
    "optional": true,
    "next": "#530 · Porgs! (only if not watched at #524)",
    "return": "#531 · Otherwise keep playing",
    "title": "Episode VIII: The Last Jedi"
  },
  "531": {
    "start": "00:57:37–00:57:38",
    "finish": true,
    "keepPlaying": true,
    "title": "Resume The Last Jedi"
  }
};
function movieBreakFor(item){
  if(IS_MARVEL || state.data?.sourceNote==="Imported master chronology" || item.show!=="Movie") return null;
  const guide=MOVIE_BREAKS[item.position];
  return guide?.title===item.title ? guide : null;
}
function movieBreakSummary(guide){
  if(!guide) return "";
  const start=guide.start==="Beginning"?"START: Beginning":`RESUME: ~${guide.start}`;
  const end=guide.finish?"FINISH MOVIE":`${guide.optional?"OPTIONAL PAUSE":"PAUSE"}: ~${guide.end}`;
  return `${start} · ${end}`;
}
function renderMovieBreak(item){
  const guide=movieBreakFor(item), card=$("#card"), notes=$("#instructionBox");
  let panel=$("#movieBreakGuide");
  card.classList.toggle("has-movie-break",!!guide);
  if(!guide){ if(panel)panel.classList.add("hidden"); return; }
  if(!panel){
    panel=document.createElement("div");
    panel.id="movieBreakGuide";
    panel.className="movie-break-guide";
    notes.before(panel);
  }
  panel.classList.remove("hidden");
  const begins=guide.start==="Beginning";
  panel.innerHTML=`
    <div class="movie-break-heading">${guide.cue?"RESUME CUE":guide.finish?"FINAL MOVIE SEGMENT":"MID-MOVIE BREAK"}</div>
    <div class="movie-break-times">
      <div class="movie-break-time movie-start"><span>${begins?"START AT":"RESUME AT"}</span><strong>${begins?"Beginning":"~"+esc(guide.start)}</strong></div>
      <div class="movie-break-time ${guide.finish?"movie-finish":"movie-pause"}"><span>${guide.finish?"WATCH TO":guide.optional?"OPTIONAL PAUSE AT":"PAUSE AT"}</span><strong>${guide.finish?"End of movie":"~"+esc(guide.end)}</strong></div>
    </div>
    ${guide.cue?`<div class="movie-break-cue">Same movie segment as #${guide.cue}. Tap Resume cue to record this navigation step (or Next if already checked); the following card tracks the footage separately.</div>`:""}
    ${guide.next?`<div class="movie-break-next"><span>${guide.optional?"IF NEEDED, WATCH NEXT":"WATCH NEXT"}</span>${esc(guide.next)}</div>`:""}
    ${guide.return?`<div class="movie-break-return">${esc(guide.return)}</div>`:""}
    ${guide.keepPlaying?'<div class="movie-break-return">Already watched Porgs! at #524? Just keep playing.</div>':""}
    <div class="movie-break-small">Times are approximate. Use the scene cue below if your player differs.</div>`;
}

function render(){
  const item=state.items[state.index];
  if(!item) return;
  const watched=state.watched.has(keyFor(item));
  $("#eraBadge").textContent=(IS_MARVEL && item.type ? item.type+" · " : "")+(item.era||"Chronology");
  $("#timing").textContent=item.timing||estimatedChronology(item);
  $("#position").textContent=`Item ${item.position||state.index+1} of ${masterTotal()}`;
  $("#show").textContent=item.show||"Star Wars";
  $("#episode").textContent=item.episode||"";
  $("#title").textContent=item.title||item.raw||"";
  $("#title").classList.toggle("hidden",!(item.title||item.raw));
  if(item.instructions){
    $("#instructions").textContent=item.instructions;
    $("#instructionBox").classList.remove("hidden");
  } else $("#instructionBox").classList.add("hidden");
  renderMovieBreak(item);
  $("#watchedStamp").classList.toggle("hidden",!watched);
  const upcoming=isUpcoming(item);
  $("#watchedBtn").disabled=!!upcoming;
  $("#watchedBtn").textContent=upcoming?"⏳ Upcoming":watched?"↶ Mark unwatched":movieBreakFor(item)?.cue?"✓ Resume cue":"✓ Watched";
  $("#prevBtn").disabled=state.index===0;
  $("#nextBtn").disabled=state.index===state.items.length-1;
  const wc=absoluteWatchedCount();
  $("#progressText").textContent=`${wc} watched • ${Math.max(0,masterTotal()-wc)} remaining`;
  $("#loadedText").textContent=state.items.length===masterTotal()?"Full master loaded":`${state.items.length} loaded`;
  $("#progressBar").style.width=`${Math.min(100,(wc/masterTotal())*100)}%`;
  $("#sliceNote").textContent=state.items.length===masterTotal()
    ?(IS_MARVEL?"MCU progress stays separate from Star Wars. Saved on this device.":"Full chronology loaded. Progress is saved on this device.")
    : `Verified current slice loaded (${state.items[0]?.position||"?"}–${state.items.at(-1)?.position||"?"}). Import the corrected master list once to unlock the full timeline.`;
  if(movieReviewPending()) $("#sliceNote").textContent+=" Older movie marks with repeated titles were preserved in your progress backup; review those movie cards individually.";
  save();
}
function go(i){ if(i<0||i>=state.items.length)return; state.index=i; render(); window.scrollTo({top:0,behavior:"smooth"}); }
function nextUnwatched(){
  const backlog=backlogPositions();
  const i=state.items.findIndex(x=>!backlog.has(Number(x.position)) && !state.watched.has(keyFor(x)));
  go(i>=0?i:state.items.length-1);
}
function toggleWatched(){
  const item=state.items[state.index], k=keyFor(item);
  if(isUpcoming(item)) return;
  if(state.watched.has(k)){ state.watched.delete(k); render(); toast("Marked unwatched"); return; }
  state.watched.add(k);
  if(state.index<state.items.length-1){ state.index++; render(); toast("Watched ✓"); }
  else { render(); toast("Timeline complete ✓"); }
}
function renderTimeline(filter=""){
  const q=filter.trim().toLowerCase();
  const list=$("#timelineList"); list.innerHTML="";
  state.items.forEach((item,i)=>{
    const blob=[item.show,item.episode,item.title,item.era,item.timing||estimatedChronology(item)].join(" ").toLowerCase();
    if(q && !blob.includes(q)) return;
    const b=document.createElement("button");
    b.className="timeline-item"+(i===state.index?" current":"");
    const done=state.watched.has(keyFor(item));
    b.innerHTML=`<span class="timeline-number">${esc(item.position||i+1)}</span>
      <span><div class="timeline-title">${esc(item.show)}${item.episode?` · ${esc(item.episode)}`:""}</div>
      <div class="timeline-meta">${esc(item.title||"")}</div><div class="timeline-meta">${esc(item.timing||estimatedChronology(item))}</div>${movieBreakFor(item)?`<div class="timeline-movie-break">${esc(movieBreakSummary(movieBreakFor(item)))}</div>`:""}</span>
      <span class="timeline-check">${done?"✓":""}</span>`;
    b.onclick=()=>{ $("#timelineDialog").close(); go(i); };
    list.appendChild(b);
  });
}
function renderEras(){
  const map=new Map();
  state.items.forEach((x,i)=>{ const e=x.era||"Chronology"; if(!map.has(e))map.set(e,{i,count:0}); map.get(e).count++; });
  const el=$("#eraList"); el.innerHTML="";
  [...map.entries()].forEach(([era,v])=>{
    const b=document.createElement("button"); b.className="era-choice";
    b.innerHTML=`<span><strong>${esc(era)}</strong><small>${v.count} loaded item${v.count===1?"":"s"}</small></span><span>›</span>`;
    b.onclick=()=>{ $("#eraDialog").close(); go(v.i); };
    el.appendChild(b);
  });
}
function parseItemText(text, position, era){
  const clean=text.replace(/\s+/g," ").trim();
  let instructions="";
  let main=clean;
  const noteMatch=clean.match(/\s+(?:WATCH NOTE|Watch|Timestamp|Stop at|Resume at)\s*[:—-]\s*(.+)$/i);
  if(noteMatch){ instructions=noteMatch[1].trim(); main=clean.slice(0,noteMatch.index).trim(); }
  const m=main.match(/^(.*?)\s+[—–-]\s+(S\d+\s*E\d+|S\d+E\d+)\s*[—–:-]?\s*[“"]?(.+?)[”"]?$/i);
  if(m) return {position,era,show:m[1].trim(),episode:m[2].replace(/\s+/g,"").toUpperCase(),title:m[3].trim(),instructions,timing:""};
  const m2=main.match(/^(.*?)\s+[—–-]\s+[“"]?(.+?)[”"]?$/);
  if(m2) return {position,era,show:m2[1].trim(),episode:"",title:m2[2].trim(),instructions,timing:""};
  return {position,era,show:"Star Wars",episode:"",title:main,instructions,timing:"",raw:clean};
}
function parseMasterText(text){
  const lines=text.replace(/\r/g,"").split("\n");
  let era="Chronology", pendingNum=null, chunks=[], current=null;
  const flush=()=>{ if(current){ chunks.push(parseItemText(current.text.join(" "),current.position,current.era)); current=null; } };
  for(let raw of lines){
    let line=raw.trim(); if(!line) continue;
    if(/era\b/i.test(line) && !/^\d/.test(line) && line.length<90){
      era=line.replace(/^#+\s*/,"").replace(/[~*_]/g,"").trim(); continue;
    }
    const onlyNum=line.match(/^(\d{1,4})[\s.)-]*$/);
    if(onlyNum){ flush(); pendingNum=Number(onlyNum[1]); continue; }
    const withNum=line.match(/^(\d{1,4})[\s.)-]+\s*(.+)$/);
    if(withNum){
      flush(); current={position:Number(withNum[1]),era,text:[withNum[2]]}; pendingNum=null; continue;
    }
    if(pendingNum!==null){ flush(); current={position:pendingNum,era,text:[line]}; pendingNum=null; continue; }
    if(current) current.text.push(line);
  }
  flush();
  return chunks.filter(x=>x.title);
}
function normalizeImported(data){
  let items=Array.isArray(data)?data:data.items;
  if(!Array.isArray(items)||!items.length) throw new Error("No timeline items found.");
  items=items.map((x,i)=>({
    position:Number(x.position)||i+1,
    era:x.era||"Chronology",
    show:x.show||x.series||"Star Wars",
    episode:x.episode||"",
    title:x.title||x.name||x.raw||"",
    instructions:x.instructions||x.note||"",
    timing:x.timing||x.date||"",
    type:x.type||"",
    releaseDate:x.releaseDate||"",
    releaseAt:x.releaseAt||""
  }));
  return {
    name:data.name||(IS_MARVEL?"MCU Chronological Watch":"Julie’s Star Wars Chronological Watch"),
    version:1,
    masterTotal:items.length,
    sourceNote:"Imported master chronology",
    currentMatch:IS_MARVEL?null:(state.data?.currentMatch||{show:"The Mandalorian",episode:"S3E4",title:"The Foundling"}),
    preWatchedTitles:[],
    initialWatchedThrough:state.data?.initialWatchedThrough||0,
    currentPosition:state.data?.currentPosition||null,
    items
  };
}
function installData(data){
  // Imported chronologies keep the original content-based tracking semantics.
  // If switching from the bundled list, copy a movie title's old-format flag
  // only when ALL rows sharing it were marked; retain exact flags for recovery.
  if(isBundledStarWars()){
    const groups=new Map();
    for(const item of state.items){
      if(!movieBreakFor(item)) continue;
      const key=legacyKeyFor(item);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(item);
    }
    for(const [legacy,items] of groups){
      if(items.every(item=>state.watched.has(cardKeyFor(item)))) state.watched.add(legacy);
    }
    localStorage.removeItem(STAR_CARD_CURRENT);
  }
  state.data=normalizeImported(data);
  state.items=state.data.items.sort((a,b)=>a.position-b.position);
  applyInitialState();
  state.index=findCurrentIndex();
  save(); render(); toast(`Imported ${state.items.length} timeline items`);
}
async function importFile(file){
  const text=await file.text();
  if(file.name.toLowerCase().endsWith(".json")){
    installData(JSON.parse(text));
  }else{
    const items=parseMasterText(text);
    installData({items,name:IS_MARVEL?"MCU Chronological Watch":"Julie’s Star Wars Chronological Watch"});
  }
}
function exportProgress(){
  const payload={
    format:"star-path-progress",
    version:isBundledStarWars()?2:1,
    exportedAt:new Date().toISOString(),
    current:state.items[state.index]||null,
    watched:[...state.watched],
    timelineName:state.data.name,
    masterTotal:masterTotal()
  };
  if(isBundledStarWars()){
    payload.currentCardKey=cardKeyFor(state.items[state.index]);
    const backup=localStorage.getItem(STAR_MOVIE_BACKUP);
    const review=localStorage.getItem(STAR_MOVIE_REVIEW);
    if(backup)payload.legacyMovieProgressBackup=JSON.parse(backup);
    if(review)payload.legacyMovieReview=JSON.parse(review);
  }
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
  const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download="star-path-progress.json"; a.click(); URL.revokeObjectURL(a.href);
  toast("Progress backup exported");
}
async function init(){
  loadSaved();
  // Refresh the bundled chronology on each visit, while keeping watched/current keys
  // and any deliberately imported custom timeline intact.
  let savedData=null, bundledData=null;
  try{ savedData=JSON.parse(localStorage.getItem(STORAGE.data)||"null"); }catch{}
  try{
    const response=await fetch(IS_MARVEL?"marvel-list.json":"starwars-list.json",{cache:"no-store"});
    if(response.ok) bundledData=await response.json();
  }catch{}
  const imported=savedData?.sourceNote==="Imported master chronology";
  const data=imported ? savedData : (bundledData||savedData);
  if(!data || !Array.isArray(data.items)){
    document.body.innerHTML = '<main class="app-shell"><section class="watch-card"><div><div class="eyebrow">STAR PATH</div><h2>Timeline could not load</h2><p style="color:#b7b3ca;line-height:1.5">Open Star Path from its hosted site so the chronology file can load.</p></div></section></main>';
    return;
  }
  state.data=data; state.items=data.items||[]; if(!imported){ migrateResistanceProgress(data); migrateMovieProgress(); } applyInitialState(); state.index=findCurrentIndex(); render();

  $("#prevBtn").onclick=()=>go(state.index-1);
  $("#nextBtn").onclick=()=>go(state.index+1);
  $("#watchedBtn").onclick=toggleWatched;
  $("#currentBtn").onclick=nextUnwatched;
  $("#timelineBtn").onclick=()=>{ renderTimeline(); $("#timelineDialog").showModal(); setTimeout(()=>$("#searchBox").focus(),60); };
  $("#eraBtn").onclick=()=>{ renderEras(); $("#eraDialog").showModal(); };
  $("#menuBtn").onclick=()=>$("#toolsDialog").showModal();
  $("#searchBox").oninput=e=>renderTimeline(e.target.value);
  document.querySelectorAll(".close-dialog").forEach(b=>b.onclick=()=>b.closest("dialog").close());
  $("#importBtn").onclick=()=>$("#fileInput").click();
  $("#fileInput").onchange=async e=>{ if(e.target.files[0]){ try{ await importFile(e.target.files[0]); $("#toolsDialog").close(); }catch(err){ toast("Import failed: "+err.message); } e.target.value=""; } };
  $("#pasteBtn").onclick=()=>{ $("#toolsDialog").close(); $("#pasteDialog").showModal(); };
  $("#parsePasteBtn").onclick=()=>{ try{ const items=parseMasterText($("#pasteArea").value); if(!items.length)throw new Error("No numbered items found"); installData({items}); $("#pasteDialog").close(); }catch(err){ toast(err.message); } };
  $("#exportBtn").onclick=exportProgress;
  $("#resetBtn").onclick=()=>{
    if(!confirm(IS_MARVEL?"Clear Marvel watched progress and return to the beginning?":"Clear all Star Wars watched progress and start at item 1? Marvel progress will not change.")) return;
    state.watched=new Set();
    localStorage.removeItem(STORAGE.current);
    if(IS_MARVEL){
      localStorage.removeItem(STORAGE.initialized);
      applyInitialState();
      state.index=findCurrentIndex();
    }else{
      // A deliberate reset must not reapply the historical watched baseline.
      if(isBundledStarWars()){
        localStorage.removeItem(STAR_CARD_CURRENT);
        localStorage.removeItem(STAR_MOVIE_REVIEW);
      }
      localStorage.setItem(STORAGE.initialized,"1");
      state.index=0;
    }
    render();
    toast("Progress reset");
  };
  document.querySelectorAll("dialog").forEach(d=>d.addEventListener("click",e=>{ if(e.target===d)d.close(); }));
  if("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(()=>{});
}
init();
