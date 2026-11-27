'use strict';
const TYPES = ['İtiş 1', 'Çekiş 1', 'Bacak', 'İtiş 2', 'Çekiş 2'];
const STORAGE_KEY = 'spor-defteri-v1';
const BACKUP_KEY = 'spor-defteri-v1-backup-before-v2';
const BACKUP_V3_KEY = 'spor-defteri-v1-backup-before-v3';
const SCHEMA_VERSION = 3;
const $ = selector => document.querySelector(selector);
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
}
const emptyState = () => ({ schemaVersion: SCHEMA_VERSION, drafts: {}, sessions: [], programs:{}, reminders:[], theme:'dark' });
function setText(s) {
  if (!s) return '';
  if (typeof s.text === 'string') return s.text;
  if (typeof s.raw === 'string') return s.raw;
  const w = s.weight == null ? '' : String(s.weight);
  const r = s.reps == null ? '' : String(s.reps);
  if (!w && !r) return '';
  return `${w || '—'}${s.unit ? ' '+s.unit : ''}×${r || '—'}`;
}
// Display only: the original text in drafts, sessions and backups stays untouched.
function formatSet(text) {
  if(/[\r\n]/.test(text))return text;
  const m=text.match(/^[ \t]*(\d+(?:[.,]\d+)?)[ \t]*(kg|lbs?)?(?:[ \t]*[x×*][ \t]*|[ \t]+)(\d+)[ \t]*(kg|lbs?)?[ \t]*$/i);
  if(!m || (m[2] && m[4]))return text;
  const unit=(m[2] || m[4] || '').toLowerCase();
  return `${m[1]}${unit.startsWith('lb')?'lbs':unit}*${m[3]}`;
}
// Groups: <count>x<reps> [intensity], joined by +; an optional final "son set" overrides the last row.
function parseTarget(text) {
  if(typeof text!=='string' || !text.trim() || text.length>120)return null;
  let body=text.trim(), lastIntensity='';
  const last=body.match(/\s+son\s+set\s+([^+]+)$/i);
  if(last){lastIntensity=last[1].trim().replace(/\s+/g,' ');body=body.slice(0,last.index);}
  if(/\bson\s+set\b/i.test(body+' '+lastIntensity) || /\d\s*[x×*]/i.test(lastIntensity))return null;
  const groups=[];
  for(const part of body.split('+')) {
    const m=part.trim().match(/^(\d+)\s*[x×*]\s*(max|\d+(?:\s*-\s*\d+)?)(?:\s+(.+))?$/i);
    if(!m)return null;
    const count=Number(m[1]), reps=m[2].toLowerCase().replace(/\s/g,''), intensity=(m[3] || '').trim().replace(/\s+/g,' ');
    if(count<1 || count>30 || /\d\s*[x×*]/i.test(intensity))return null;
    if(reps!=='max' && reps.split('-').some(n=>Number(n)<1 || Number(n)>999))return null;
    if(reps.includes('-') && Number(reps.split('-')[0])>Number(reps.split('-')[1]))return null;
    groups.push({count,reps,intensity});
  }
  const totalSets=groups.reduce((n,g)=>n+g.count,0);
  if(totalSets>30)return null;
  const hints=groups.flatMap(g=>Array.from({length:g.count},()=>[g.reps,g.intensity].filter(Boolean).join(' · ')));
  if(lastIntensity)hints[hints.length-1]=`${groups.at(-1).reps} · ${lastIntensity}`;
  const same=groups.every(g=>g.intensity===groups[0].intensity);
  let summary=groups.map(g=>`${g.count}×${g.reps}${!same && g.intensity?' · '+g.intensity:''}`).join(' + ');
  if(same && groups[0].intensity)summary+=' · '+groups[0].intensity;
  if(lastIntensity)summary+=' · son set '+lastIntensity;
  return {groups,totalSets,hints,summary};
}
const TARGET_DEFAULTS = {
  'İtiş 1':[['Bench Press','4x6-8 RIR 1-2 son set failure'],['Incline Dumbbell Press','4x6-8 RIR 1-2 son set failure'],['Cable Cross','3x12-15 failure'],['Overhead Press','4x8-10 RIR 1-2'],['Lateral Raise','4x12-15 beyond failure'],['Rear Delt','3x12-15 beyond failure'],['Triceps Pushdown','4x8-10 failure']],
  'Çekiş 1':[['Lat Pulldown','4x8-10 RIR 1-2 son set failure'],['Barbell Row','4x8-10 RIR 1-2 son set failure'],['Cable Row','3x12-15 failure'],['Rope Pullover','3x12-15 failure'],['Pull Up','1xmax failure'],['Barbell Curl','4x8-10 RIR 1 son set failure'],['Dumbbell Curl','4x8-10 RIR 1 son set failure']],
  'Bacak':[['Squat','4x8-10 RIR 1-2 + 2x12-15 RIR 1-2'],['Leg Press','4x8-10 RIR 1-2 + 2x12-15 RIR 1-2'],['Leg Curl','5x12-15 failure'],['Calf Raise','4x15-20 failure']],
  'İtiş 2':[['Incline Dumbbell Press','4x6-8 RIR 1-2'],['Cable Cross','3x12-15 failure'],['Overhead Press','4x8-10 RIR 1-2'],['Lateral Raise','3x8-10 failure + 3x12-15 beyond failure'],['Rear Delt','3x12-15 failure'],['Triceps Pushdown','4x8-10 failure']],
  'Çekiş 2':[['Lat Pulldown','4x8-10 RIR 1-2 son set failure'],['Cable Row','4x12-15 failure'],['Romanian Deadlift','4x8-10 RIR 1-2'],['Dumbbell Curl','4x8-10 failure'],['Leg Press','5x8-10 RIR 1-2'],['Calf Raise','4x15-20 failure']]
};
const targetName = name => name.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}]/gu,'').replace(/dumbell/g,'dumbbell');
const TARGET_ALIASES = new Map([['Triceps Düz Bar','Triceps Pushdown'],['V Barbell Curl','Barbell Curl'],['RDL','Romanian Deadlift'],['Barfiks','Pull Up']].map(([a,b])=>[targetName(a),targetName(b)]));
function defaultTarget(type,name) {
  const key=targetName(name), normalized=TARGET_ALIASES.get(key) || key;
  const match=entries=>entries.find(([name])=>targetName(name)===normalized);
  return (match(TARGET_DEFAULTS[type] || []) || match(Object.values(TARGET_DEFAULTS).flat()))?.[1];
}
function fillProgramTargets() {
  const changed=new Set();
  for(const [type,entries] of Object.entries(state.programs))for(const e of entries)if(e.target===undefined) {
    const target=defaultTarget(type,e.name);
    if(target!==undefined){e.target=target;e.targetSets=parseTarget(target).totalSets;changed.add(type);}
  }
  return changed;
}
// VERIFIED SOURCE: the user sent this table on 10 Nov 2026 ("bu liste kanka"); kept as data/guray-hypertrophy-no1.png
// and outputs/v5-approved-source.json. Text is copied from the image; never derive it from workout frequency.
const VERIFIED_SOURCE = {
  'İtiş 1':[['Bench Press','4x6-8 RIR 1-2 son set failure'],['Incline Dumbbell Press','4x6-8 RIR 1-2 son set failure'],['Cable Cross','3x12-15 Failure'],['Overhead Press','4x8-10 RIR 1-2'],['Lateral Raise','4x12-15 Beyond failure'],['Rear Delt','3x12-15 Beyond failure'],['Triceps Pushdown','4x8-10 Failure']],
  'Çekiş 1':[['Lat Pulldown','4x8-10 RIR 1-2 son set failure'],['Barbell Row','4x8-10 RIR 1-2 son set failure'],['Cable Row','3x12-15 Failure'],['Rope Pullover','3x12-15 Failure'],['Pull Up','1xmax Failure'],['Barbell Curl','4x8-10 RIR 1 Failure'],['Dumbbell Curl','4x8-10 RIR 1 Failure']],
  'Bacak':[['Squat','4x8-10 RIR 1-2 + 2x12-15 RIR 1-2'],['Leg Press','4x8-10 RIR 1-2 + 2x12-15 RIR 1-2'],['Leg Curl','5x12-15 Failure'],['Calf Raise','4x15-20 Failure']],
  'İtiş 2':[['Incline Dumbbell Press','4x6-8 RIR 1-2'],['Cable Cross','3x12-15 Failure'],['Overhead Press','4x8-10 RIR 1-2'],['Lateral Raise','3x8-10 Failure + 3x12-15 Beyond failure'],['Rear Delt','3x12-15 Failure'],['Triceps Pushdown','4x8-10 Failure']],
  'Çekiş 2':[['Lat Pulldown','4x8-10 RIR 1-2 son set failure'],['Cable Row','4x12-15 Failure'],['Romanian Deadlift','4x8-10 RIR 1-2'],['Dumbbell Curl','4x8-10 Failure'],['Leg Press','5x8-10 RIR 1-2'],['Calf Raise','4x15-20 Failure']]
};
const ORIGINAL_PROGRAM = deepFreeze({id:'guray-hypertrophy-no1',version:'user-confirmed-2026-11-10',status:'verified',title:'GURAY’s HYPHERTROPHY no.1',url:'data/guray-hypertrophy-no1.png',
  programs:Object.fromEntries(TYPES.map((type,ti)=>[type,VERIFIED_SOURCE[type].map(([name,target],i)=>({id:`reference-${ti}-${i}`,name,target,targetSets:parseTarget(target).totalSets}))]))});
const sameTarget = (a,b) => String(a || '').toLocaleLowerCase('tr').replace(/[×*]/g,'x').replace(/\s+/g,' ').trim()===String(b || '').toLocaleLowerCase('tr').replace(/[×*]/g,'x').replace(/\s+/g,' ').trim();
function deepFreeze(value) { Object.values(value).forEach(v=>{if(v && typeof v==='object')deepFreeze(v);});return Object.freeze(value); }
const clone = value => JSON.parse(JSON.stringify(value));
function sourceMetadata() { const {id,version,status,title,url}=ORIGINAL_PROGRAM;return {id,version,status,title,url}; }
function referenceEntries(type) {
  return ORIGINAL_PROGRAM.programs[type].map(r=>{
    const known=imported.flatMap(s=>s.exercises).find(e=>targetName(e.name)===targetName(r.name));
    return {id:known?.id || r.id,name:r.name,target:r.target,targetSets:r.targetSets,referenceId:r.id,origin:'reference',hidden:false};
  });
}
function activeVariant(type) { const lib=state.variantLibraries?.[type];return lib?.variants.find(v=>v.id===lib.selectedId); }
function entryIdentity(type,e,previous) {
  const ref=ORIGINAL_PROGRAM.programs[type].find(r=>r.id===(e.referenceId || previous?.referenceId)) || ORIGINAL_PROGRAM.programs[type].find(r=>targetName(r.name)===(TARGET_ALIASES.get(targetName(e.name)) || targetName(e.name)));
  const exact=ref && targetName(ref.name)===targetName(e.name) && sameTarget(ref.target,e.target) && ref.targetSets===e.targetSets;
  return {...e,origin:ref?(exact?'reference':'modified'):'custom',...(ref?{referenceId:ref.id}:{}),hidden:!!e.hidden};
}
function materialize(entries) { return entries.filter(e=>!e.hidden).map(({id,name,targetSets,target})=>({id,name,targetSets,...(target!==undefined?{target}:{})})); }
function planFor(type) { const v=activeVariant(type);return {id:v?.id || 'legacy',name:v?.name || `${type} 1.1`,source:clone(v?.source || sourceMetadata()),entries:clone(v?.entries || state.programs[type] || [])}; }
function stampPlan(d,force=false) {
  if(force || !d.planSnapshot){d.planSnapshot=planFor(d.typeGuess);d.programSnapshot=clone(state.programs[d.typeGuess] || []);}
  d.remainingPlanSnapshot=planFor(d.typeGuess);
}
function hasContent(d) { return d.exercises.some(e=>e.sets.some(s=>setText(s).trim())) || !!d.noteInput?.trim() || state.reminders.some(n=>n.originId===d.id && n.id!==d.id+'-pending-note' && n.text.trim()); }
function markInput(d,e,s) {
  const now=new Date().toISOString();
  if(!d.firstInputAt && hasContent(d))d.firstInputAt=now;
  d.lastEditAt=now;
  if(!d.planSnapshot)stampPlan(d);
  if(e && s && s.text.trim()) {
    const entry=(d.remainingPlanSnapshot?.entries || []).find(p=>p.id===e.id) || {id:e.id,name:e.name,targetSets:Math.max(1,Math.min(30,e.sets.length)),target:'',origin:'custom',hidden:false};
    s.planSnapshot ||= {id:d.remainingPlanSnapshot.id,name:d.remainingPlanSnapshot.name,source:clone(d.remainingPlanSnapshot.source),entries:[clone(entry)]};
    e.planSnapshot ||= clone(s.planSnapshot);
  } else if(e && s) {
    delete s.planSnapshot;
    const performed=e.sets.find(row=>row.text.trim() && row.planSnapshot);
    if(performed)e.planSnapshot=clone(performed.planSnapshot);else delete e.planSnapshot;
  }
}
function exerciseOrigin(e) { return e.planSnapshot?.entries.find(p=>p.id===e.id)?.origin || activeVariant(selectedType)?.entries.find(p=>p.id===e.id)?.origin || 'custom'; }
function originLabel(origin,status=ORIGINAL_PROGRAM.status) { return origin==='reference'?(status==='verified'?'Özgün':'Referans taslağı'):origin==='modified'?'Değiştirildi':'Kişisel'; }
function exerciseTarget(e) { return (state.programs[selectedType] || []).find(p=>p.id===e.id)?.target || e.planSnapshot?.entries.find(p=>p.id===e.id)?.target || ''; }
function validateSource(s) {
  if(!s || typeof s!=='object' || !['pending','verified','legacy'].includes(s.status) || ['id','version','title','url'].some(k=>typeof s[k]!=='string') || !s.id || !s.version)throw Error('source');
}
function validateEntries(entries) {
  if(!Array.isArray(entries))throw Error('entries');
  validateState({...emptyState(),programs:{Bacak:materialize(entries)}});
  if(new Set(entries.map(e=>e?.id)).size!==entries.length)throw Error('entry ids');
  for(const e of entries){
    if(!e || !['reference','modified','custom'].includes(e.origin) || typeof e.hidden!=='boolean' || (e.referenceId!==undefined && (typeof e.referenceId!=='string' || !e.referenceId)) || (e.origin!=='custom' && !e.referenceId))throw Error('origin');
    validateState({...emptyState(),programs:{Bacak:[{...e,hidden:false}]}});
  }
}
function validatePlan(p) {
  if(!p || typeof p.id!=='string' || !p.id || typeof p.name!=='string' || !p.name.trim())throw Error('plan');
  validateSource(p.source);validateEntries(p.entries);
}
function validateV5(saved) {
  if(saved.archiveReceipts!==undefined){
    if(!saved.archiveReceipts || typeof saved.archiveReceipts!=='object' || Array.isArray(saved.archiveReceipts))throw Error('archive receipts');
    for(const [key,r] of Object.entries(saved.archiveReceipts))if(!/^\d{4}-\d{2}-\d{2}:/.test(key) || !TYPES.includes(key.slice(11)) || !r || typeof r.signature!=='string' || !validISO(r.at))throw Error('archive receipt');
  }
  if(saved.variantLibraries!==undefined) {
    if(!saved.variantLibraries || typeof saved.variantLibraries!=='object' || Array.isArray(saved.variantLibraries))throw Error('libraries');
    for(const [type,lib] of Object.entries(saved.variantLibraries)) {
      if(!TYPES.includes(type) || !lib || !Array.isArray(lib.variants) || !lib.variants.length || typeof lib.selectedId!=='string' || !lib.variants.some(v=>v.id===lib.selectedId) || new Set(lib.variants.map(v=>v.id)).size!==lib.variants.length)throw Error('library');
      lib.variants.forEach(validatePlan);
    }
  }
  for(const r of [...Object.values(saved.drafts),...saved.sessions]) {
    for(const field of ['firstInputAt','lastEditAt','lastDepartureAt','createdAt','savedAt','manualSavedAt','manualUpdatedAt','archivedAt','updatedAt','timestamp'])if(r[field]!==undefined && !validISO(r[field]))throw Error('time');
    if(r.archiveSignature!==undefined && typeof r.archiveSignature!=='string')throw Error('archive signature');
    for(const field of ['planSnapshot','remainingPlanSnapshot'])if(r[field]!==undefined)validatePlan(r[field]);
    for(const e of r.exercises){if(e.planSnapshot!==undefined)validatePlan(e.planSnapshot);for(const s of e.sets)if(s.planSnapshot!==undefined)validatePlan(s.planSnapshot);}
  }
}
function validISO(value) { return typeof value==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)); }
function validateState(saved) {
  if (!saved || !saved.drafts || typeof saved.drafts !== 'object' || Array.isArray(saved.drafts) || !Array.isArray(saved.sessions)) throw Error('shape');
  if (saved.schemaVersion !== undefined && ![1,2,3].includes(saved.schemaVersion)) throw Error('version');
  if(saved.journalEpoch!=null && (typeof saved.journalEpoch!=='string' || !/^[a-zA-Z0-9-]{1,80}$/.test(saved.journalEpoch)))throw Error('epoch');
  if (saved.schemaVersion === 3) {
    if (!saved.programs || typeof saved.programs !== 'object' || Array.isArray(saved.programs) || !Array.isArray(saved.reminders) || !['dark','light'].includes(saved.theme)) throw Error('settings');
    for (const [type,p] of Object.entries(saved.programs)) {
      if (!TYPES.includes(type) || !Array.isArray(p) || new Set(p.map(e=>e?.id)).size!==p.length) throw Error('program');
      for (const e of p) if (!e || typeof e.id!=='string' || typeof e.name!=='string' || !e.name.trim() || !Number.isInteger(e.targetSets) || e.targetSets<1 || e.targetSets>30 || (e.target!==undefined && (typeof e.target!=='string' || e.target.length>120))) throw Error('program entry');
      if(new Set(p.map(e=>e.name.trim().replace(/\s+/g,' ').toLocaleLowerCase('tr'))).size!==p.length) throw Error('duplicate name');
    }
    for (const n of saved.reminders) if (!n || typeof n.id!=='string' || typeof n.text!=='string' || !['next','type','week'].includes(n.scope) || typeof n.originId!=='string' || !TYPES.includes(n.type) || !Number.isFinite(Date.parse(n.createdAt)) || (n.scope==='week' && !Number.isFinite(Date.parse(n.expiresAt))) || (n.consumedBy!=null && typeof n.consumedBy!=='string')) throw Error('reminder');
  }
  for (const r of [...Object.values(saved.drafts), ...saved.sessions]) {
    if (!r || typeof r.id !== 'string' || typeof r.date !== 'string' || typeof r.typeGuess !== 'string' || !Array.isArray(r.exercises)) throw Error('record');
    if (r.note != null && typeof r.note !== 'string') throw Error('note');
    if (r.notes != null && (!Array.isArray(r.notes) || !r.notes.every(n => typeof n === 'string'))) throw Error('notes');
    if (r.personalNotes != null && (!Array.isArray(r.personalNotes) || !r.personalNotes.every(n=>n && typeof n.id==='string' && typeof n.text==='string'))) throw Error('personal notes');
    if (r.programSnapshot != null && (!Array.isArray(r.programSnapshot) || !r.programSnapshot.every(e=>e && typeof e.id==='string' && typeof e.name==='string'))) throw Error('snapshot');
    if (r.sharedAt!==undefined && (typeof r.sharedAt!=='string' || !Number.isFinite(Date.parse(r.sharedAt)))) throw Error('shared date');
    for (const field of ['programKey','noteInput','noteScope']) if (r[field]!=null && typeof r[field]!=='string') throw Error('draft field');
    for (const e of r.exercises) {
      if (!e || typeof e.id !== 'string' || typeof e.name !== 'string' || !Array.isArray(e.sets)) throw Error('exercise');
      if (e.extra!=null && typeof e.extra!=='boolean') throw Error('extra');
      if (e.rawHeading!=null && typeof e.rawHeading!=='string') throw Error('heading');
      if (e.note != null && typeof e.note !== 'string') throw Error('note');
      if (e.notes != null && (!Array.isArray(e.notes) || !e.notes.every(n => typeof n === 'string'))) throw Error('notes');
      for (const s of e.sets) {
        if (!s || typeof s !== 'object' || Array.isArray(s) || (saved.schemaVersion >= 2 && typeof s.text !== 'string')) throw Error('set');
        for (const field of ['text','raw']) if (s[field] != null && typeof s[field] !== 'string') throw Error('text');
        for (const field of ['weight','reps']) if (s[field] != null && !['string','number'].includes(typeof s[field])) throw Error('number');
        if(s.number!=null && (!Number.isInteger(s.number) || s.number<1))throw Error('row number');
      }
    }
  }
  validateV5(saved);
  if(saved.seed!=null) {
    if(!Array.isArray(saved.seed))throw Error('seed');
    validateState({schemaVersion:1,drafts:{},sessions:saved.seed});
  }
}
function appendNote(e, text) {
  if (!text.trim()) return;
  const empty = e.sets.find(s => !s.text.trim());
  if (empty) empty.text = text;
  else e.sets.push({text});
}
function migrate(saved) {
  const next = JSON.parse(JSON.stringify(saved));
  if (!saved.schemaVersion || saved.schemaVersion === 1) for (const r of [...Object.values(next.drafts), ...next.sessions]) {
    for (const e of r.exercises) {
      e.sets = e.sets.map(s => ({...s, text: setText(s)}));
      for (const note of [e.note, ...(e.notes || [])].filter(Boolean)) appendNote(e, note);
    }
    const notes = [r.note, ...(r.notes || [])].filter(Boolean);
    if (notes.some(n => n.trim())) {
      if (!r.exercises.length) r.exercises.push({id:'legacy-notes',name:'Not',sets:[]});
      for (const note of notes) appendNote(r.exercises[0], note);
    }
  }
  next.schemaVersion = SCHEMA_VERSION;
  next.programs ||= {};
  next.reminders ||= [];
  next.theme ||= 'dark';
  return next;
}
let storageBlocked = false;
function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return emptyState();
    const saved = JSON.parse(raw);
    validateState(saved);
    if (saved.schemaVersion === SCHEMA_VERSION) return saved;
    // Backup must succeed before any migrated state can replace the old key.
    if ((!saved.schemaVersion || saved.schemaVersion===1) && localStorage.getItem(BACKUP_KEY) === null) localStorage.setItem(BACKUP_KEY, raw);
    if (localStorage.getItem(BACKUP_V3_KEY) === null) localStorage.setItem(BACKUP_V3_KEY, raw);
    return migrate(saved);
  } catch {
    storageBlocked = true;
    return emptyState();
  }
}
let state = loadState();
let snapshotRaw=null;try{snapshotRaw=localStorage.getItem(STORAGE_KEY);}catch{storageBlocked=true;}
const UI_KEY='spor-defteri-ui-v1', JOURNAL_PREFIX='spor-defteri-draft-v1:';
let checkpointTimer=null, uiTimer=null, journalErrors=new Set();
const pendingJournals=new Map();
function journalPrefix() { return JOURNAL_PREFIX+(state.journalEpoch || 'initial')+':'; }
function restoreJournals() {
  const prefix=journalPrefix();
  for(let i=0;i<localStorage.length;i++) {
    const key=localStorage.key(i); if(!key?.startsWith(prefix))continue;
    try {
      const raw=localStorage.getItem(key), entry=JSON.parse(raw), d=entry.draft;
      if(entry.version!==1 || !d || !TYPES.includes(d.typeGuess) || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || key!==prefix+d.date+':'+d.typeGuess)throw Error('journal');
      validateState({...emptyState(),drafts:{one:d}});
      state.drafts[d.date+':'+d.typeGuess]=d; pendingJournals.set(key,raw);
    } catch { journalErrors.add(key); }
  }
}
try{restoreJournals();}catch{storageBlocked=true;}
function writeDraft(schedule=true,d=null) {
  if(storageBlocked)return persist();
  d ||= draft();
  const key=journalPrefix()+d.date+':'+d.typeGuess;
  if(journalErrors.has(key)){notify('Taslak günlüğü bozuk; eski veri korunuyor. Önce yedek al.');return false;}
  try {
    if(localStorage.getItem(STORAGE_KEY)!==snapshotRaw){notify('Başka sekme kayıt yaptı. Son metin açık sayfada; yedek alıp yeniden aç.');return false;}
    if(localStorage.getItem(key)!==(pendingJournals.get(key) ?? null)){notify('Başka sekme taslağı değiştirdi. Son metin açık sayfada; yedek al.');return false;}
    const raw=JSON.stringify({version:1,draft:d});
    localStorage.setItem(key,raw); pendingJournals.set(key,raw);
    if(schedule && !checkpointTimer) checkpointTimer=setTimeout(()=>{checkpointTimer=null;persist();},1200);
    return true;
  }catch{notify('Son giriş cihaza yazılamadı; sayfayı kapatma ve yedek al.');return false;}
}
function readUI() {
  try {const u=JSON.parse(localStorage.getItem(UI_KEY));
    if(!u || !['home','workout'].includes(u.view) || !TYPES.includes(u.type) || !Number.isFinite(u.y) || u.y<0)return null;
    if(u.anchor && (typeof u.anchor.id!=='string' || !Number.isFinite(u.anchor.offset) || Math.abs(u.anchor.offset)>100000 || !Number.isInteger(u.anchor.row) || u.anchor.row<0 || u.anchor.row>10000))return null;
    return u;
  }catch{return null;}
}
function saveUI() {
  const y=Math.max(0,window.scrollY || 0);let anchor=null;
  if(view==='workout') {
    const cards=[...document.querySelectorAll('.card')];
    const card=cards.find(c=>c.getBoundingClientRect().bottom>75);
    if(card){const e=draft().exercises[Number(card.dataset.card)];
      const rows=[...card.querySelectorAll('textarea')];
      const row=Math.max(0,rows.findIndex(r=>r.getBoundingClientRect().bottom>75));
      const node=rows[row] || card;
      if(e)anchor={id:e.id,row,offset:node.getBoundingClientRect().top};
    }
  }
  try{localStorage.setItem(UI_KEY,JSON.stringify({view,type:selectedType,y,anchor}));return true;}
  catch{notify('Ekran konumu saklanamadı; depolamayı kontrol et.');return false;}
}
function restoreUIPosition(u) {
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    let y=u.y;
    if(view==='workout' && u.anchor){const i=draft().exercises.findIndex(e=>e.id===u.anchor.id);
      const card=[...document.querySelectorAll('.card')].find(c=>Number(c.dataset.card)===i);
      const node=card?.querySelectorAll('textarea')[u.anchor.row] || card;
      if(node)y=(window.scrollY || 0)+node.getBoundingClientRect().top-u.anchor.offset;
    }
    const max=Math.max(0,(document.documentElement.scrollHeight || 0)-(window.innerHeight || 0));
    window.scrollTo(0,Math.min(max,Math.max(0,y)));updatePrevious();
  }));
}
function captureInputs() {
  if(view!=='workout')return;
  for(const input of document.querySelectorAll('textarea[data-index]')) {
    const e=draft().exercises[Number(input.closest('.card').dataset.card)];
    const s=e?.sets[Number(input.dataset.index)];
    if(s && s.text!==input.value){s.text=input.value;markInput(draft(),e,s);}
  }
  if((draft().noteInput || '')!==$('#note-text').value){draft().noteInput=$('#note-text').value;markInput(draft());}
  draft().noteScope=$('#note-scope').value || 'next';
}
function flush() {captureInputs();const j=view!=='workout' || writeDraft();const u=saveUI();const full=persist();return j && u && full;}

let imported = [], programs = {};
let selectedType = TYPES[0], currentDay = localDate();
let view = 'home';
let drag = null, scrollPending = false;
function notify(message) { $('#status').textContent = message; }
function persist() {
  if (storageBlocked) {
    if(cloud?.ready){invalidateHistory();scheduleCloudPush();notify('Bu tarayıcı yerel kayda izin vermiyor; girişler buluta kaydediliyor.');return true;}
    notify('Tarayıcı kaydı okunamadı veya güvenli yedeği alınamadı. Eski verinin üzerine yazılmadı. Yeni girişler yalnızca açık sayfada; sayfayı kapatma.'); return false;
  }
  if(checkpointTimer){clearTimeout(checkpointTimer);checkpointTimer=null;}
  if(view==='workout' && !writeDraft(false))return false;
  try {
    if(journalErrors.size)throw Error('corrupt journal');
    if(localStorage.getItem(STORAGE_KEY)!==snapshotRaw){notify('Başka sekme kayıt yaptı. Bu sekmenin taslağı günlükte; yedek alıp yeniden aç.');return false;}
    for(const [key,raw] of pendingJournals)if(localStorage.getItem(key)!==raw){notify('Başka sekme taslağı değiştirdi. Yedek alıp yeniden aç.');return false;}
    const raw=JSON.stringify(state);localStorage.setItem(STORAGE_KEY,raw);snapshotRaw=raw;
    for(const [key,value] of pendingJournals)if(localStorage.getItem(key)===value)localStorage.removeItem(key);
    pendingJournals.clear();invalidateHistory();scheduleCloudPush();return true;
  }catch{notify('Tam kayıt tamamlanamadı. Yazılabilen taslak günlüğü korunuyor; yedek al, sayfayı kapatma.');return false;}
}
const blankSet = () => ({text:''});
function makeExercise(source) {
  const match = (source.rawHeading || '').match(/(?:normalde|notmalde)\s*(\d+)\s*set/i);
  const count = source.targetSets || (match ? Number(match[1]) : source.sets.length);
  return {id:source.id,name:source.name,sets:Array.from({length:count || 1},blankSet)};
}
function draftKey() { return `${currentDay}:${selectedType}`; }
function draft() {
  if (!state.drafts[draftKey()]) state.drafts[draftKey()] = {
    id:`local-${currentDay}-${TYPES.indexOf(selectedType)}`,date:currentDay,typeGuess:selectedType,
    exercises:(state.programs[selectedType] || []).map(makeExercise), programKey:programKey(selectedType)
  };
  if (state.drafts[draftKey()].programKey!==programKey(selectedType)) reconcileDraft(state.drafts[draftKey()],selectedType);
  if(!state.drafts[draftKey()].planSnapshot)stampPlan(state.drafts[draftKey()]);
  return state.drafts[draftKey()];
}
function programKey(type) { return JSON.stringify(state.programs[type] || []); }
function reconcileDraft(d,type) {
  if(!d.planSnapshot)stampPlan(d);
  const filled=hasContent(d);
  const old=d.exercises, program=state.programs[type] || [];
  d.exercises=program.map(p=>{
    const e=old.find(e=>e.id===p.id) || makeExercise(p);
    if(!e.sets.some(s=>setText(s).trim()))e.name=p.name;
    e.extra=false;
    const lastWritten=e.sets.reduce((last,s,i)=>setText(s)!==''?i:last,-1);
    e.sets=e.sets.slice(0,Math.max(p.targetSets,lastWritten+1));
    while(e.sets.length<p.targetSets) e.sets.push(blankSet());
    return e;
  });
  for (const e of old) if (!program.some(p=>p.id===e.id) && (e.extra || e.sets.some(s=>setText(s)!==''))) { e.extra=true; d.exercises.push(e); }
  d.programKey=programKey(type);
  stampPlan(d,!filled);
}
function initializePrograms() {
  state.variantLibraries ||= {};
  for (const type of TYPES) {
    if (!Object.hasOwn(state.programs,type)) state.programs[type]=materialize(referenceEntries(type));
  }
  programs=state.programs;
  const changed=fillProgramTargets();
  for(const type of TYPES) {
    if(!state.variantLibraries[type]) {
      // First v5 open: 1.1 is Güray's verified list and becomes the default. A different
      // pre-v5 personal list is kept intact as 1.2 so nothing the user built is lost.
      const id='variant-'+crypto.randomUUID();
      const reference=referenceEntries(type), legacy=state.programs[type].map(e=>entryIdentity(type,e));
      const variants=[{id,name:`${type} 1.1`,source:sourceMetadata(),entries:reference}];
      const same=legacy.length===reference.length && legacy.every((e,i)=>e.origin==='reference' && e.referenceId===reference[i].referenceId);
      if(!same && legacy.length){
        for(const r of reference)if(!legacy.some(e=>e.referenceId===r.referenceId))legacy.push({...r,hidden:true});
        variants.push({id:'variant-'+crypto.randomUUID(),name:`${type} 1.2 · eski listem`,source:sourceMetadata(),entries:legacy});
      }
      state.variantLibraries[type]={selectedId:id,variants};
      state.programs[type]=materialize(reference);
      if(!same)changed.add(type);
    }
  }
  for (const d of Object.values(state.drafts)) {
    if (d.programKey==null) {
      d.programKey=programKey(d.typeGuess);
      for (const e of d.exercises) e.extra=!(state.programs[d.typeGuess] || []).some(p=>p.id===e.id);
      // Legacy drafts with a matching program also receive the new row counts; unrelated legacy drafts keep their order.
      if(d.date===currentDay && changed.has(d.typeGuess) && d.exercises.some(e=>!e.extra))reconcileDraft(d,d.typeGuess);
    } else if(d.date===currentDay && changed.has(d.typeGuess)) reconcileDraft(d,d.typeGuess);
  }
}
const normalizeName = name => name.trim().replace(/\s+/g,' ').toLocaleLowerCase('tr');
// Hevy bağlantıları (27.11.2026). Hareket adı → Hevy hareket kimliği; kart, hevy.com/exercise/<kimlik> sayfasını açar.
// Küçük fotoğraflar data/hareket/<kimlik>-0.jpg ve -1.jpg: free-exercise-db (kamu malı), başlangıç ve bitiş pozu.
// Hevy'nin kendi videoları lisanslı olduğu için kopyalanmaz, yalnız Hevy'deki sayfaya bağlanılır.
const HEVY_EXERCISE={'bench press':'79D0BB3A','incline dumbbell press':'07B38369','cable cross':'651F844C','overhead press':'059E835D','lateral raise':'422B08F1','rear delt':'D8281C62','triceps pushdown':'93A552C6','lat pulldown':'6A6C31A5','barbell row':'55E6546F','cable row':'0393F233','rope pullover':'9273BA17','pull up':'1B2B1E7C','barbell curl':'A5AC6449','dumbbell curl':'37FCC2BB','romanian deadlift':'72CFFAD5','rdl':'72CFFAD5','leg press':'0EB695C9','yatay leg press':'0EB695C9','leg press (yatay)':'0EB695C9','calf raise':'AA52E8D2','squat':'D04AC939','leg curl':'B8127AD1','leg extension':'75A4F6C4','hack squat':'1E42FD5F','seated leg curl':'11A123F3','leg curl (oturarak)':'11A123F3','oturarak leg curl':'11A123F3','smith rdl':'0B9B92BA','smith romanian deadlift':'0B9B92BA','romanian deadlift (smith)':'0B9B92BA','hip adduction':'8BEBFED6'};
// Gün → Hevy rutin bağlantısı (hevy.com/routine/<kod>); telefonda Hevy uygulamasını açar. Rutini olmayan günde bağlantı görünmez.
const HEVY_ROUTINE={'Çekiş 1':'ebrUfrwpr0Y','Çekiş 2':'ebrUfrwpr0Y'};
// İngilizce adlarda Türkçe küçük harf (I→ı) eşleşmeyi bozmasın diye ayrı anahtar.
const hevyKey = name => String(name || '').trim().replace(/\s+/g,' ').toLowerCase().replace(/̇/g,'').replace(/ı/g,'i');
const hevyId = name => HEVY_EXERCISE[hevyKey(name)] || '';
function knownExercises() {
  return [...Object.values(state.programs).flat(),...Object.values(state.drafts).flatMap(r=>r.exercises),...allRecords().flatMap(r=>r.exercises)];
}
function resolveExercise(name) {
  return knownExercises().find(e=>normalizeName(e.name)===normalizeName(name)) || {id:'custom-'+crypto.randomUUID(),name:name.trim(),sets:[]};
}
let recordsCache=null, recordsSource=null, recordsSessions=null, historyIndex=new Map();
function invalidateHistory(){recordsCache=null;historyIndex.clear();}
function allRecords() {
  if(!recordsCache || recordsSource!==imported || recordsSessions!==state.sessions){
    recordsSource=imported;recordsSessions=state.sessions;historyIndex.clear();
    recordsCache=[...imported,...state.sessions].sort((a,b)=>b.date.localeCompare(a.date) || (b.timestamp || '').localeCompare(a.timestamp || '') || (b.time || '').localeCompare(a.time || ''));
    for(const r of recordsCache)for(const id of new Set(r.exercises.map(e=>e.id))){if(!historyIndex.has(id))historyIndex.set(id,[]);historyIndex.get(id).push(r);}
  }return recordsCache;
}
function matchingExercises(record,id) { return record.exercises.filter(e => e.id === id); }
function historyFor(id) { allRecords(); return (historyIndex.get(id) || []).filter(r => r.id !== draft().id && !(r.source === 'local' && r.date === currentDay && r.typeGuess === selectedType) && matchingExercises(r,id).length); }
function references(id,index) {
  return historyFor(id).slice(0,4).map(r => {
    const entries = matchingExercises(r,id).map(e => {
      const s = e.sets.find((s,i) => (s.number ?? i+1) === index+1);
      return {text:formatSet(setText(s)),context:[e.rawHeading,...(e.notes || []),...(s?.attributionNote ? [s.attributionNote] : [])].filter(Boolean).join('\n')};
    });
    const present = entries.filter(v => v.text.trim());
    return {
      text:present.length ? present.map(v => v.text).join(' / ') : '—',
      context:[!present.length ? 'Bu kayıtta bu satır yok' : '',...entries.map(v => [v.context,v.text].filter(Boolean).join('\n')),...(r.notes || [])].filter(Boolean).join('\n')
    };
  });
}
function referenceHTML(id,index) {
  const refs = references(id,index);
  return refs.length ? `<div class="history">${refs.map(v => `<button class="chip" data-action="reference" data-text="${escapeHTML(v.text)}" data-context="${escapeHTML(v.context)}" title="${escapeHTML(v.text)} · dokun: satıra yaz">${escapeHTML(v.text)}</button>`).join('')}</div>` : '';
}
// Most recent completed record of this exercise (today's draft excluded): the "geçen sefer".
function lastSets(id) {
  const r=historyFor(id)[0];if(!r)return null;
  const sets=matchingExercises(r,id).flatMap(e=>e.sets.map(s=>formatSet(setText(s)).trim()));
  return {date:r.date,sets};
}
let lastFill=null;
// Fill only empty rows, so nothing typed today is ever overwritten; extra rows are added when last time had more.
function fillFromLast(d,e) {
  const last=lastSets(e.id);if(!last || !last.sets.some(Boolean))return 0;
  const before=e.sets.map(s=>s.text);let filled=0;
  while(e.sets.length<last.sets.length)e.sets.push(blankSet());
  last.sets.forEach((text,j)=>{const s=e.sets[j];if(text && !s.text.trim()){s.text=text;markInput(d,e,s);filled++;}});
  if(!filled){e.sets.length=Math.max(before.length,1);return 0;}
  lastFill={key:draftKey(),items:[...(lastFill?.key===draftKey() && lastFill.batch?lastFill.items:[]),{id:e.id,before}],batch:true};
  return filled;
}
function undoFill() {
  if(!lastFill || lastFill.key!==draftKey())return;
  const d=draft();
  for(const item of lastFill.items){const e=d.exercises.find(x=>x.id===item.id);if(!e)continue;e.sets=item.before.map(text=>({text}));for(const s of e.sets)markInput(d,e,s);}
  lastFill=null;d.lastEditAt=new Date().toISOString();persist();render();notify('Geri alındı.');
}
function notifyUndo(message) {
  $('#status').textContent=message+' ';
  const b=document.createElement('button');b.id='undo-fill';b.className='inline-action';b.textContent='Geri al';b.addEventListener('click',undoFill);$('#status').append(b);
}
function rowHTML(e,s,index,target=parseTarget(exerciseTarget(e))) {
  const hint=target?.hints[index] || '';
  return `<div class="row"><div class="row-body"><div class="set-field${hint?' has-target':''}"><textarea rows="1" data-index="${index}" aria-label="${escapeHTML(e.name)}, ${index+1}. satır${hint?', hedef: '+escapeHTML(hint):''}" placeholder="…">${escapeHTML(s.text)}</textarea>${hint?`<span class="set-hint" aria-hidden="true">${escapeHTML(hint)}</span>`:''}</div>${referenceHTML(e.id,index)}</div><button class="delete" data-action="delete-row" data-index="${index}" aria-label="Satırı sil">×</button></div>`;
}
function resize(input) {
  const field=input.parentElement, hint=field?.querySelector('.set-hint');
  // CSSOM properties work with the existing style-src 'self' policy; HTML style attributes do not.
  if(hint)field.style.setProperty('--hint-space',`min(${Math.min(130,hint.textContent.length*6+16)}px,calc(100% - 64px))`);
  input.style.height='auto'; input.style.height=`${Math.max(32,input.scrollHeight+2,(hint?.offsetHeight || 0)+16)}px`;
}
function render() {
  cancelDrag();
  document.documentElement.dataset.theme=state.theme;
  $('#home').hidden=view!=='home'; $('#workout').hidden=view!=='workout'; $('#back').hidden=view==='home';
  $('#workout-title').textContent=view==='workout'?(activeVariant(selectedType)?.name || selectedType):'';
  const routine=view==='workout'?HEVY_ROUTINE[selectedType]:'', routineLink=$('#hevy-routine');
  if(routineLink){routineLink.hidden=!routine;if(routine)routineLink.href=`https://hevy.com/routine/${routine}`;}
  $('#source-status').textContent=ORIGINAL_PROGRAM.status==='verified'?'': 'Kaynak bekleniyor · Referans taslağı doğrulanmadı';
  $('#home').innerHTML=TYPES.map((t,i)=>`<button class="workout-choice" data-type="${i}">${t}<span class="home-version">${escapeHTML(activeVariant(t)?.name || "")} ›</span></button>`).join('');
  if (view==='home') { $('#previous').hidden=true; return; }
  $('#cards').innerHTML = draft().exercises.map((e,i) => {
    const target=exerciseTarget(e), parsed=parseTarget(target);
    const hv=hevyId(e.name), hevyURL=hv?`https://hevy.com/exercise/${hv}`:'', photo=hv && selectedType==='Bacak';
    return `<section class="card ${exerciseOrigin(e)==="reference"?"":"personal-movement"}" data-card="${i}"><div class="card-head"><button class="handle" aria-label="${escapeHTML(e.name)} sırasını sürükleyerek değiştir">⠿</button>${photo?`<a class="ex-thumb" href="${hevyURL}" target="_blank" rel="noopener" aria-label="${escapeHTML(e.name)}: Hevy'de hareketi aç"><img src="data/hareket/${hv}-0.jpg" alt="" loading="lazy"><img src="data/hareket/${hv}-1.jpg" alt="" loading="lazy"></a>`:''}<div class="card-title"><h2>${escapeHTML(e.name)}</h2><small class="origin-label">${originLabel(exerciseOrigin(e),(e.planSnapshot || activeVariant(selectedType))?.source.status)}${hv?` · <a class="hevy-link" href="${hevyURL}" target="_blank" rel="noopener">Hevy ↗</a>`:''}</small>${target?`<p class="target-summary">${escapeHTML(parsed?.summary || target)}</p>`:''}</div><details class="menu"><summary aria-label="Hareket işlemleri">⋯</summary><div class="actions"><button data-action="up">Yukarı taşı</button><button data-action="down">Aşağı taşı</button><button data-action="history">Geçmiş</button><button data-action="remove">Bugünden çıkar</button></div></details></div><div class="rows">${e.sets.map((s,j)=>rowHTML(e,s,j,parsed)).join('')}</div><div class="card-foot"><button class="add-row" data-action="add-row">+ satır</button>${lastSets(e.id)?.sets.some(Boolean)?`<button class="add-row fill-last" data-action="fill-last" aria-label="${escapeHTML(e.name)} boş satırlarını geçen seferki gibi doldur">↺ geçen seferki</button>`:''}</div></section>`;
  }).join('');
  document.querySelectorAll('textarea').forEach(resize);
  renderExtras(); renderReminders();
  $('#note-text').value=draft().noteInput || '';
  $('#note-scope').value=draft().noteScope || 'next';
  resize($('#note-text'));
  $('#own-notes').innerHTML=state.reminders.filter(n=>n.originId===draft().id).map(n=>`<p class="small full-text">${escapeHTML(n.text)}</p>`).join('');
  updatePrevious();
}
function openModal(title,html) { $('#modal-title').textContent=title; $('#modal-content').innerHTML=html; if (!$('#modal').open) $('#modal').showModal(); }
function openHistory(e) {
  openModal(e.name,historyFor(e.id).map(r => `<article class="past"><small>${escapeHTML(r.date)}</small>${matchingExercises(r,e.id).map(x=>`<p>${escapeHTML([x.rawHeading,...x.sets.map(s=>formatSet(setText(s))),...(x.notes || [])].filter(Boolean).join('\n'))}</p>`).join('')}<p>${escapeHTML((r.notes || []).join('\n'))}</p><details><summary>Ham kayıt</summary><pre>${escapeHTML(r.rawText || '')}</pre></details></article>`).join('') || 'Kayıt yok.');
}
function openAddExercise() {
  const names = new Map();
  for (const r of allRecords()) for (const e of r.exercises) if (!names.has(e.id)) names.set(e.id,e);
  openModal('Bugüne hareket ekle',`<form id="add-form"><label for="past-exercise">Geçmişten</label><select id="past-exercise"><option value="">Seç…</option>${[...names].filter(([id])=>!draft().exercises.some(e=>e.id===id)).map(([id,e])=>`<option value="${escapeHTML(id)}">${escapeHTML(e.name)}</option>`).join('')}</select><label for="new-name">Veya yeni isim</label><input id="new-name" maxlength="100"><p id="add-error"></p><button class="modal-submit">Ekle</button></form>`);
  $('#add-form').addEventListener('submit',event=>{
    event.preventDefault();
    if (ensureDay()) { $('#modal').close(); return; }
    const name=$('#new-name').value.trim();
    const known=name ? [...names.values()].find(e=>e.name.toLocaleLowerCase('tr')===name.toLocaleLowerCase('tr')) : names.get($('#past-exercise').value);
    const source=known || (name ? resolveExercise(name) : null);
    if (!source || draft().exercises.some(e=>e.id===source.id)) { $('#add-error').textContent='Bir hareket seç veya farklı isim yaz.'; return; }
    draft().exercises.push({...makeExercise(source),extra:!(state.programs[selectedType] || []).some(p=>p.id===source.id)}); persist(); $('#modal').close(); render();
  });
}
function saveWorkout() {
  if (ensureDay()) return;
  const d=draft();
  // Inputs are already synchronously journaled by input events; no DOM rerender here.
  const record=upsertDraft(d,'manual');
  if(!record){notify('Kaydetmek için bir satıra metin yaz veya kendine not ekle.');return;}
  invalidateHistory(); renderReminders(); renderExtras();
  if (persist()) { notify('Kaydedildi.'); runBotShortcut(record); return record; }
}
// ---- Telegram botu: kayıttan sonra Telegram, botun sohbetinde antrenman metni yazılı açılır; kullanıcı Gönder'e basar.
// Mesajı kullanıcının kendisi gönderir: botlar kendi attıkları mesajları okuyamadığı için bilgisayardaki aktarıcı ancak böyle görür.
const BOT_KEY='spor-bot-username';
function botUsername(){try{return (localStorage.getItem(BOT_KEY) || '').trim().replace(/^@/,'').replace(/[^A-Za-z0-9_]/g,'').slice(0,40);}catch{return '';}}
function runBotShortcut(record){
  const bot=botUsername();if(!bot || typeof location==='undefined')return;
  // tg:// cihaz içinde kalır: metin sadece Telegram uygulamasının mesaj kutusuna yazılır.
  try{location.href=`tg://resolve?domain=${bot}&text=${encodeURIComponent(sessionShareText(record))}`;}catch{}
}
function upsertDraft(d,mode) {
  const existing=state.sessions.find(r=>r.source==='local' && (r.id===d.id || (r.date===d.date && r.typeGuess===d.typeGuess)));
  if(!hasContent(d) && !existing)return null;
  if(!d.planSnapshot)stampPlan(d);
  const snapshot=clone(d.programSnapshot || []), now=new Date().toISOString();
  const exercises=d.exercises.map(e=>({id:e.id,name:e.name,rawHeading:e.name,extra:!!e.extra || !snapshot.some(p=>p.id===e.id),...(e.planSnapshot?{planSnapshot:clone(e.planSnapshot)}:{}),sets:e.sets.map((s,i)=>({...clone(s),number:i+1,text:s.text,raw:s.text})).filter(s=>s.text.trim())})).filter(e=>e.sets.length);
  const pendingId=d.id+'-pending-note';
  const personalNotes=state.reminders.filter(n=>n.originId===d.id && n.id!==pendingId).map(n=>({id:n.id,text:n.text,scope:n.scope}));
  if(d.noteInput?.trim()) {
    personalNotes.push({id:pendingId,text:d.noteInput,scope:d.noteScope || 'next'});
    const reminder={id:pendingId,text:d.noteInput,scope:d.noteScope || 'next',type:d.typeGuess,originId:d.id,createdAt:d.firstInputAt || now};
    if(reminder.scope==='week')reminder.expiresAt=new Date(Date.parse(reminder.createdAt)+7*86400000).toISOString();
    const old=state.reminders.find(n=>n.id===pendingId);
    if(old)Object.assign(old,reminder);else state.reminders.push(reminder);
  } else state.reminders=state.reminders.filter(n=>n.id!==pendingId);
  const index=state.sessions.findIndex(r=>r.source==='local' && (r.id===d.id || (r.date===d.date && r.typeGuess===d.typeGuess)));
  const previous=state.sessions[index];
  const changed=!previous || JSON.stringify([exercises,personalNotes])!==JSON.stringify([previous.exercises,previous.personalNotes]);
  const record={...previous,id:previous?.id || d.id,date:d.date,typeGuess:d.typeGuess,source:'local',timestamp:previous?.timestamp || now,createdAt:previous?.createdAt || previous?.timestamp || now,savedAt:now,updatedAt:changed?now:(previous?.updatedAt || now),programSnapshot:clone(previous?.programSnapshot || snapshot),planSnapshot:clone(previous?.planSnapshot || d.planSnapshot),remainingPlanSnapshot:clone(d.remainingPlanSnapshot || d.planSnapshot),personalNotes,exercises,rawText:workoutRawText(exercises)};
  for(const k of ['firstInputAt','lastEditAt','lastDepartureAt'])if(d[k])record[k]=d[k];
  if(mode==='manual'){record.manualSavedAt=previous?.manualSavedAt || now;record.manualUpdatedAt=now;}else record.archivedAt=now;
  if(index<0)state.sessions.push(record);else state.sessions[index]=record;
  for(const n of eligibleReminders(d))if(n.scope!=='week')n.consumedBy=d.id;
  invalidateHistory();return record;
}
function draftSignature(d) { return JSON.stringify([d.exercises,d.noteInput || '',state.reminders.filter(n=>n.originId===d.id && n.id!==d.id+'-pending-note').map(n=>[n.id,n.text,n.scope])]); }
function archivePriorDays(today=localDate(),forcePersist=false) {
  const touched=[],previousReceipts=clone(state.archiveReceipts || {});
  for(const original of Object.values(state.drafts)) {
    if(original.date>=today || !TYPES.includes(original.typeGuess) || (!hasContent(original) && !state.sessions.some(r=>r.source==='local' && r.date===original.date && r.typeGuess===original.typeGuess)))continue;
    const signature=draftSignature(original), key=original.date+':'+original.typeGuess;
    if(state.archiveReceipts?.[key]?.signature===signature)continue;
    const d=clone(original);
    if(!d.planSnapshot) {
      d.planSnapshot={id:'legacy',name:'Önceki kişisel program · kaynak bilinmiyor',source:{id:'legacy',version:'unknown',status:'legacy',title:'Kaynak kaydedilmemiş',url:''},entries:(d.programSnapshot || d.exercises).map(e=>({id:e.id,name:e.name,targetSets:Math.min(30,e.targetSets || e.sets?.length || 1),target:e.target || '',origin:'custom',hidden:false}))};
      d.programSnapshot ||= materialize(d.planSnapshot.entries);d.remainingPlanSnapshot=clone(d.planSnapshot);
    }
    // Journal the original dated draft before writing history, even when home is visible.
    if(!writeDraft(false,original)){state.archiveReceipts=previousReceipts;return false;}
    const record=upsertDraft(d,'archive');
    touched.push(key);state.archiveReceipts ||= {};state.archiveReceipts[key]={signature,at:record.archivedAt};
  }
  if(!touched.length)return forcePersist?persist():true;
  if(persist())return true;
  state.archiveReceipts=previousReceipts;
  return false;
}
let midnightTimer=null;
function scheduleMidnight() {
  if(midnightTimer)clearTimeout(midnightTimer);
  const now=new Date(), next=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
  midnightTimer=setTimeout(()=>{midnightTimer=null;ensureDay();scheduleMidnight();},Math.max(1,next-now+30));
}
function observeDeparture() {
  captureInputs();
  const d=state.drafts[draftKey()];
  if(d && hasContent(d)) {
    d.lastDepartureAt=new Date().toISOString();
    const r=state.sessions.find(r=>r.source==='local' && r.date===d.date && r.typeGuess===d.typeGuess);if(r)r.lastDepartureAt=d.lastDepartureAt;
    if(view!=='workout' && !writeDraft(false,d))return false;
  }
  return flush();
}
function timingHTML(r) {
  const fields=[['firstInputAt','İlk giriş'],['lastEditAt','Son düzenleme'],['lastDepartureAt','Son gözlenen ayrılış'],['createdAt','Kayıt oluştu'],['savedAt','Son kayıt'],['manualSavedAt','İlk elle kayıt'],['manualUpdatedAt','Son elle kayıt'],['archivedAt','Arşivlendi']];
  return `<p class="small record-times">${fields.filter(([k])=>r[k]).map(([k,label])=>`${label}: ${escapeHTML(new Date(r[k]).toLocaleString('tr-TR'))}`).join('<br>')}</p>`;
}
function workoutRawText(exercises) { return exercises.map(e=>[e.name,...e.sets.map(s=>s.text)].join('\n')).join('\n\n'); }
function sessionShareText(r) {
  const [year,month,day]=r.date.split('-').map(Number);
  const date=new Date(year,month-1,day).toLocaleDateString('tr-TR',{day:'numeric',month:'long',year:'numeric',weekday:'long'});
  const parts=[`${r.typeGuess} · ${date}`];
  for(const e of r.exercises) {
    const sets=e.sets.map(setText).filter(text=>text.trim()).map(formatSet);
    if(sets.length)parts.push([e.name.toLocaleUpperCase('tr'),...sets].join('\n'));
  }
  const notes=(r.personalNotes || []).map(n=>n.text).filter(text=>text.trim());
  if(notes.length)parts.push(notes.map(text=>'Not: '+text).join('\n'));
  return parts.join('\n\n');
}
function setSessionShared(r,shared) {
  const record=state.sessions.find(s=>s.id===r.id && s.source==='local');if(!record)return false;
  const previous=record.sharedAt;
  if(shared)record.sharedAt=new Date().toISOString();else delete record.sharedAt;
  invalidateHistory();
  if(persist())return true;
  if(previous===undefined)delete record.sharedAt;else record.sharedAt=previous;
  invalidateHistory();return false;
}
async function shareSession(r,refresh=()=>{}) {
  const text=sessionShareText(r);
  if(typeof navigator!=='undefined' && typeof navigator.share==='function') {
    try {
      // No await before share: the workout save and this call retain the click's user activation.
      await navigator.share({text});
      if(setSessionShared(r,true)){refresh();notify('Paylaşıldı.');}
    } catch(error) { if(error?.name!=='AbortError')notify('Paylaşım tamamlanamadı. Tekrar dene.'); }
    return;
  }
  try {
    if(typeof navigator==='undefined' || !navigator.clipboard?.writeText)throw Error('clipboard');
    await navigator.clipboard.writeText(text);notify("Mesaj kopyalandı; Telegram'a yapıştır.");
  } catch { openModal('Mesajı kopyala',`<p>Metni seçip kopyala ve Telegram'a yapıştır.</p><textarea class="share-text" rows="12" readonly aria-label="Paylaşılacak mesaj">${escapeHTML(text)}</textarea>`); }
}
function shareWorkout() { const record=saveWorkout();if(record)return shareSession(record); }
function moveExercise(from,to) {
  const list=draft().exercises;
  if (from===to || from<0 || to<0 || from>=list.length || to>=list.length) return false;
  list.splice(to,0,list.splice(from,1)[0]);
  return true;
}
function updatePrevious() {
  if (view!=='workout') { $('#previous').hidden=true; return; }
  const cards=[...document.querySelectorAll('.card')];
  // The sticky header (~50px) plus the "previous" bar cover the top of the screen.
  const current=cards.findIndex(c=>c.getBoundingClientRect().bottom>100);
  const prev=draft().exercises[current-1];
  const values=prev?.sets.map(s=>s.text).filter(s=>s.trim()) || [];
  const button=$('#previous');
  button.hidden=!values.length;
  if (values.length) { button.textContent=`${prev.name} · ${values.map(formatSet).join(' · ')}`; button.dataset.index=String(current-1); }
}
function ensureDay() {
  const next=localDate();
  if (next===currentDay) return false;
  // Inputs still on screen belong to yesterday, including the event that noticed midnight.
  for (const input of document.querySelectorAll('textarea[data-index]')) {
    const e=draft().exercises[Number(input.closest('.card').dataset.card)];
    const s=e?.sets[Number(input.dataset.index)];if(s && s.text!==input.value){s.text=input.value;markInput(draft(),e,s);}
  }
  captureInputs();
  const archived=archivePriorDays(next);
  currentDay=next; render(); saveUI();scheduleMidnight();
  if (archived && persist()) notify('Yeni gün açıldı; dolu önceki taslaklar geçmişe kaydedildi.');
  return true;
}
function resumeDay() {if(!ensureDay())archivePriorDays();scheduleMidnight();}
function cancelDrag() {
  if (!drag) return;
  const old=drag; drag=null;
  cancelAnimationFrame(old.frame);
  old.card.classList.remove('dragging');
  if (old.capture.hasPointerCapture(old.pointerId)) old.capture.releasePointerCapture(old.pointerId);
  // On cancel restore the original DOM order, state has not been mutated yet.
  for (const card of old.order) $('#cards').append(card);
}
function dragStep() {
  if (!drag) return;
  const d=drag;
  if (d.y<65) window.scrollBy(0,-8); else if(d.y>window.innerHeight-65) window.scrollBy(0,8);
  const other=[...$('#cards').children].filter(c=>c!==d.card);
  const before=other.find(c=>d.y<c.getBoundingClientRect().top+c.getBoundingClientRect().height/2);
  if (before) $('#cards').insertBefore(d.card,before); else $('#cards').append(d.card);
  d.frame=requestAnimationFrame(dragStep);
}
function bindEvents() {
  $('#home').addEventListener('click',event=>{
    const button=event.target.closest('[data-type]'); if (!button) return;
    ensureDay(); selectedType=TYPES[Number(button.dataset.type)]; view='workout'; render(); if(persist()) notify(''); window.scrollTo(0,0); saveUI();
  });
  $('#back').addEventListener('click',()=>{view='home'; render(); persist(); window.scrollTo(0,0); saveUI();});
  $('#settings').addEventListener('click',openSettings);
  $('#note-text').addEventListener('input',event=>{if(ensureDay())return;const d=draft();if(d.noteInput!==event.target.value){d.noteInput=event.target.value;markInput(d);}resize(event.target);writeDraft();});
  $('#note-scope').addEventListener('change',event=>{if(ensureDay())return;draft().noteScope=event.target.value;writeDraft();});
  $('#note-form').addEventListener('submit',event=>{event.preventDefault();if(ensureDay())return;addPersonalNote($('#note-text').value,$('#note-scope').value);render();});
  $('#ghosts').addEventListener('click',event=>{const b=event.target.closest('[data-ghost]');if(!b || ensureDay())return; const g=ghostsFor(draft()).find(g=>g.exercise.id===b.dataset.ghost);if(!g)return;draft().exercises.push({id:g.exercise.id,name:g.exercise.name,extra:true,sets:Array.from({length:Math.max(1,...g.exercise.sets.map((s,i)=>s.number || i+1))},blankSet)});persist();render();});
  $('#reminders').addEventListener('click',event=>{
    const b=event.target.closest('[data-note]');if(!b)return;const n=state.reminders.find(n=>n.id===b.dataset.note);if(!n)return;
    if(b.dataset.dismiss){n.dismissed=true;persist();renderReminders();}else openModal('Kendine not',`<p class="full-text">${escapeHTML(n.text)}</p><button id="dismiss-note" class="modal-submit">Gördüm · kaldır</button>`);
    if(!b.dataset.dismiss) $('#dismiss-note').addEventListener('click',()=>{n.dismissed=true;persist();$('#modal').close();renderReminders();});
  });
  $('#cards').addEventListener('input',event=>{
    const input=event.target;
    if (!input.matches('textarea[data-index]')) return;
    if (ensureDay()) return;
    const d=draft(),e=d.exercises[Number(input.closest('.card').dataset.card)],s=e.sets[Number(input.dataset.index)];
    if(s.text!==input.value){s.text=input.value;markInput(d,e,s);}
    resize(input); writeDraft();
  });
  $('#cards').addEventListener('keydown',event=>{
    if (event.key!=='Enter' || event.shiftKey || event.isComposing || !event.target.matches('textarea')) return;
    event.preventDefault(); if (ensureDay()) return;
    const input=event.target, card=input.closest('.card');
    const e=draft().exercises[Number(card.dataset.card)], i=Number(input.dataset.index);
    if (!e.sets[i+1]) { e.sets.push(blankSet()); card.querySelector('.rows').insertAdjacentHTML('beforeend',rowHTML(e,e.sets.at(-1),i+1)); persist(); }
    card.querySelectorAll('textarea')[i+1].focus();
  });
  $('#cards').addEventListener('click',event=>{
    const button=event.target.closest('[data-action]'); if (!button) return;
    if (ensureDay()) return;
    const card=button.closest('.card'), i=Number(card.dataset.card), e=draft().exercises[i];
    const action=button.dataset.action;
    if (action==='reference') {
      // Tapping a history bubble writes that value into its own row; "Geri al" restores the old text.
      const text=button.dataset.text, input=text && text!=='—'?button.closest('.row')?.querySelector?.('textarea[data-index]'):null;
      if(!input || !text || text==='—'){openModal(e.name,`<div class="full-text">${escapeHTML(text)}</div>${button.dataset.context ? `<pre>${escapeHTML(button.dataset.context)}</pre>`:''}`);return;}
      const s=e.sets[Number(input.dataset.index)];if(!s)return;
      lastFill={key:draftKey(),items:[{id:e.id,before:e.sets.map(x=>x.text)}]};
      s.text=text;markInput(draft(),e,s);input.value=text;resize(input);writeDraft();
      notifyUndo(`${e.name} ${Number(input.dataset.index)+1}. satıra yazıldı: ${text}.`);return;
    }
    if (action==='fill-last') {
      const n=fillFromLast(draft(),e);lastFill&&(lastFill.batch=false);
      persist();render();
      if(n)notifyUndo(`${e.name}: ${n} boş satır geçen seferki gibi dolduruldu.`);else notify(`${e.name}: doldurulacak boş satır yok.`);
      return;
    }
    if (action==='history') { card.querySelector('details').open=false; openHistory(e); return; }
    if (action==='add-row') e.sets.push(blankSet());
    else if (action==='delete-row') {if(e.sets[Number(button.dataset.index)]?.text.trim())draft().lastEditAt=new Date().toISOString();e.sets.splice(Number(button.dataset.index),1);}
    else if (action==='remove') {if(e.sets.some(s=>s.text.trim()))draft().lastEditAt=new Date().toISOString();draft().exercises.splice(i,1);}
    else if (action==='up') moveExercise(i,i-1);
    else if (action==='down') moveExercise(i,i+1);
    persist(); render();
  });
  $('#cards').addEventListener('pointerdown',event=>{
    const handle=event.target.closest('.handle'); if (!handle || event.button!==0 || drag) return;
    if (ensureDay()) return;
    event.preventDefault();
    const card=handle.closest('.card');
    drag={handle,card,capture:$('#cards'),pointerId:event.pointerId,y:event.clientY,order:[...$('#cards').children],from:Number(card.dataset.card)};
    card.classList.add('dragging'); drag.capture.setPointerCapture(event.pointerId); drag.frame=requestAnimationFrame(dragStep);
  });
  $('#cards').addEventListener('pointermove',event=>{if(drag && event.pointerId===drag.pointerId) drag.y=event.clientY;});
  $('#cards').addEventListener('pointerup',event=>{
    if (!drag || event.pointerId!==drag.pointerId) return;
    const from=drag.from,to=[...$('#cards').children].indexOf(drag.card);
    cancelDrag(); if (ensureDay()) return; moveExercise(from,to); persist(); render();
  });
  $('#cards').addEventListener('pointercancel',cancelDrag);
  $('#cards').addEventListener('lostpointercapture',cancelDrag);
  $('#previous').addEventListener('click',()=>{document.querySelectorAll('.card')[Number($('#previous').dataset.index)]?.scrollIntoView({behavior:'smooth',block:'start'});});
  $('#add-exercise').addEventListener('click',()=>{if(!ensureDay()) openAddExercise();});
  $('#fill-all')?.addEventListener('click',()=>{
    if(ensureDay())return;captureInputs();const d=draft();lastFill=null;let n=0;
    for(const e of d.exercises)n+=fillFromLast(d,e);
    persist();render();
    if(n)notifyUndo(`${n} boş satır geçen seferki gibi dolduruldu.`);else notify('Doldurulacak boş satır yok ya da bu hareketlerin geçmişi yok.');
  });
  $('#rest-timer')?.addEventListener('click',toggleRestTimer);
  $('#save-workout').addEventListener('click',saveWorkout);
  $('#share-workout').addEventListener('click',shareWorkout);
  $('#close-modal').addEventListener('click',()=>$('#modal').close());
  window.addEventListener('scroll',()=>{if(!scrollPending){scrollPending=true;requestAnimationFrame(()=>{scrollPending=false;updatePrevious();if(!uiTimer)uiTimer=setTimeout(()=>{uiTimer=null;saveUI();},180);});}},{passive:true});
  let resizeFrame=0;
  const resizeActive=()=>{if(!resizeFrame)resizeFrame=requestAnimationFrame(()=>{resizeFrame=0;const a=document.activeElement;if(a?.tagName==='TEXTAREA')resize(a);});};
  window.addEventListener('resize',resizeActive);
  window.visualViewport?.addEventListener('resize',resizeActive);
  window.addEventListener('pagehide',observeDeparture);
  window.addEventListener('pageshow',resumeDay);
  window.addEventListener('focus',resumeDay);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)observeDeparture();else resumeDay();});
}
// Ghosts are derived only from completed records, never from drafts or screen visits.
function ghostsFor(d) {
  const records=allRecords().filter(r=>r.typeGuess===d.typeGuess && r.id!==d.id && !(r.source==='local' && r.date===d.date && r.typeGuess===d.typeGuess));
  const seen=new Set(), result=[], program=state.programs[d.typeGuess] || [];
  records.forEach((r,age)=>{
    for (const e of r.exercises) {
      if(seen.has(e.id)) continue;
      seen.add(e.id);
      const extra=typeof e.extra==='boolean'?e.extra:!(r.programSnapshot || program).some(p=>p.id===e.id);
      if(age<2 && extra && e.sets.some(s=>setText(s).trim()) && !program.some(p=>p.id===e.id) && !d.exercises.some(x=>x.id===e.id)) result.push({exercise:e,age,recordId:r.id});
    }
  });
  return result;
}
function renderExtras() {
  if(view!=='workout')return;
  $('#ghosts').innerHTML=ghostsFor(draft()).map(g=>`<section class="card ghost ghost-${g.age+1}"><div class="card-head"><h2>${escapeHTML(g.exercise.name)}</h2><button data-ghost="${escapeHTML(g.exercise.id)}" aria-label="${escapeHTML(g.exercise.name)} bugüne ekle">+ Bugüne ekle</button></div><small>Ekstra hatırası · ${g.age+1}/2</small><div class="full-text">${g.exercise.sets.map((s,i)=>`${s.number || i+1}. ${escapeHTML(formatSet(setText(s)))}`).join('<br>')}</div></section>`).join('');
}
function eligibleReminders(d,now=Date.now()) {
  return state.reminders.filter(n=>n.originId!==d.id && !n.dismissed && !n.consumedBy && n.createdAt.slice(0,10)<=d.date && (n.scope!=='type' || n.type===d.typeGuess) && (n.scope!=='week' || Date.parse(n.expiresAt)>now));
}
function renderReminders() {
  if(view!=='workout')return;
  const notes=eligibleReminders(draft());
  $('#reminders').innerHTML=notes.length?`<div class="note-summary"><button data-note="${escapeHTML(notes[0].id)}">Notun${notes.length>1?` (${notes.length})`:''}: ${escapeHTML(notes[0].text)}</button><button data-note="${escapeHTML(notes[0].id)}" data-dismiss="yes" aria-label="Notu gördüm">×</button></div>`:'';
}
function addPersonalNote(text,scope='next') {
  if(!text.trim() || !['next','type','week'].includes(scope))return false;
  const d=draft(), now=new Date();
  const n={id:crypto.randomUUID(),text,scope,type:d.typeGuess,originId:d.id,createdAt:now.toISOString()};
  if(scope==='week') n.expiresAt=new Date(now.getTime()+7*86400000).toISOString();
  state.reminders=state.reminders.filter(r=>r.id!==d.id+'-pending-note');
  state.reminders.push(n); d.noteInput=''; d.noteScope=scope;markInput(d);
  // Notes survive even when no numeric set or completed workout exists yet.
  const saved=state.sessions.find(r=>r.id===d.id);
  if(saved) { saved.personalNotes=(saved.personalNotes || []).filter(r=>r.id!==d.id+'-pending-note');saved.personalNotes.push({id:n.id,text:n.text,scope:n.scope});saved.updatedAt=now.toISOString();saved.lastEditAt=now.toISOString(); }
  if(persist()) notify('Not eklendi.'); return true;
}
function openSettings() {
  openModal('Ayarlar',`<nav class="settings-list"><button id="program-settings">Programlar</button><button id="original-settings">Özgün kaynağı gör · kaynak durumu</button><button id="history-settings">Geçmiş</button><button id="backup-settings">Yedek / İçe aktar</button><button id="install-settings">Telefona / tablete / bilgisayara ekle</button></nav><label for="theme">Tema</label><select id="theme"><option value="dark">Koyu</option><option value="light">Açık</option></select><label for="rest-seconds">Dinlenme sayacı (⏱)</label><select id="rest-seconds">${[45,60,90,120,150,180,240].map(n=>`<option value="${n}"${n===restSeconds()?' selected':''}>${n<60?n+' sn':Math.floor(n/60)+' dk'+(n%60?' '+n%60+' sn':'')}</option>`).join('')}</select><label for="bot-username">Kaydedince Telegram botu (kullanıcı adı, boşsa kapalı)</label><input id="bot-username" maxlength="41" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sportakipcisi_bot" value="${escapeHTML(botUsername())}"><p class="small">${escapeHTML(cloudSummary())}</p><p class="small">Son gözlenen ayrılış, tarayıcının bildirdiği zamandır; işletim sisteminin kapatma anı garanti edilemez. Gece yarısında kapalıysa dolu taslaklar sonraki açılışta arşivlenir.</p>${state.drafts[draftKey()]?timingHTML(state.drafts[draftKey()]):""}`);
  $('#theme').value=state.theme;
  $('#theme').addEventListener('change',event=>{state.theme=event.target.value;document.documentElement.dataset.theme=state.theme;persist();});
  $('#rest-seconds')?.addEventListener('change',event=>{try{localStorage.setItem(REST_KEY,event.target.value);}catch{}paintRest();});
  $('#bot-username')?.addEventListener('change',event=>{try{localStorage.setItem(BOT_KEY,event.target.value.trim());}catch{}event.target.value=botUsername();notify(botUsername()?'Kaydedince Telegram bota hazır mesajla açılacak.':'Bot gönderimi kapalı.');});
  $('#program-settings').addEventListener('click',()=>openProgramEditor());
  $('#original-settings').addEventListener('click',()=>openOriginal());
  $('#history-settings').addEventListener('click',openSessionHistory);
  $('#backup-settings').addEventListener('click',openBackupSettings);
  $('#install-settings').addEventListener('click',openInstallSettings);
}
function updateProgram(type,entries,variantId=activeVariant(type)?.id,name) {
  if(!TYPES.includes(type)) throw Error('Antrenman türü geçersiz.');
  ensureDay();
  const program=entries.map(e=>{
    const target=e.target===undefined?(state.programs[type] || []).find(p=>p.id===e.id)?.target:e.target;
    return {id:e.id,name:e.name.trim(),targetSets:Number(e.targetSets),...(target!==undefined?{target}:{})};
  });
  validateState({...state,programs:{...state.programs,[type]:program}});
  const variant=state.variantLibraries[type].variants.find(v=>v.id===variantId);
  if(!variant)throw Error('Sürüm bulunamadı.');
  if(name!==undefined && (typeof name!=='string' || !name.trim() || name.length>80))throw Error('Sürüm adı gerekli.');
  const d=state.drafts[`${currentDay}:${type}`];
  if(d && !d.planSnapshot)stampPlan(d);
  const next=program.map((e,i)=>entryIdentity(type,{...e,referenceId:entries[i].referenceId},variant.entries.find(p=>p.id===e.id)));
  for(const e of variant.entries)if(e.referenceId && !next.some(p=>p.id===e.id || p.referenceId===e.referenceId))next.push({...e,hidden:true});
  variant.entries=next;if(name!==undefined)variant.name=name.trim();
  if(variant.id===state.variantLibraries[type].selectedId){state.programs[type]=program;if(d)reconcileDraft(d,type);}
  programs=state.programs; return persist();
}
function createVariant(type,from='selected') {
  const lib=state.variantLibraries[type], id='variant-'+crypto.randomUUID();
  const base=from==='reference'?{entries:referenceEntries(type),source:sourceMetadata()}:(lib.variants.find(v=>v.id===from) || activeVariant(type));
  lib.variants.push({id,name:`${type} 1.${lib.variants.length+1}`,source:clone(base.source),entries:clone(base.entries)});
  return {id,saved:persist()};
}
function activateVariant(type,id) {
  ensureDay();captureInputs();
  const lib=state.variantLibraries[type],variant=lib.variants.find(v=>v.id===id);if(!variant)throw Error('variant');
  const d=state.drafts[currentDay+':'+type];if(d && !d.planSnapshot)stampPlan(d);
  lib.selectedId=id;state.programs[type]=materialize(variant.entries);programs=state.programs;
  if(d)reconcileDraft(d,type);
  const saved=persist();render();return saved;
}
function restoreReference(type,variantId,referenceId) {
  const variant=state.variantLibraries[type].variants.find(v=>v.id===variantId);
  const hidden=variant.entries.find(e=>e.referenceId===referenceId && e.hidden);if(!hidden)return false;
  const entries=variant.entries.filter(e=>!e.hidden).concat({...hidden,hidden:false});
  return updateProgram(type,entries,variantId);
}
function openOriginal(type=selectedType) {
  const source=ORIGINAL_PROGRAM;
  openModal('Özgün kaynak · salt okunur',`<button id="original-back">‹ Programlar</button><p class="small">${source.status==='verified'?'Doğrulanmış özgün kaynak':'Kaynak bekleniyor · Aşağıdaki eski hedef tablosu DOĞRULANMAMIŞ referans taslağıdır. Güray Aydın’ın kesin programı olarak kullanılmamalı.'}</p><p>${escapeHTML(source.title)} · ${escapeHTML(source.version)}</p>${source.url?`<details><summary>Özgün tablo görseli</summary><img src="${escapeHTML(source.url)}" alt="${escapeHTML(source.title)} tablosu" class="source-image"></details>`:''}${TYPES.map(t=>`<h3>${t}</h3>${source.programs[t].map(e=>`<p><strong>${escapeHTML(e.name)}</strong><br>${escapeHTML(e.target)}</p>`).join('')}`).join('')}`);
  $('#original-back').addEventListener('click',()=>openProgramEditor(type));
}
function openProgramEditor(type=selectedType,variantId=activeVariant(type)?.id) {
  const lib=state.variantLibraries[type], variant=lib.variants.find(v=>v.id===variantId);
  let editing=clone(variant.entries.filter(e=>!e.hidden)),variantName=variant.name;
  const read=()=>{ variantName=$('#variant-name').value || variantName;for(const [i,e] of editing.entries()) { e.name=$(`#program-name-${i}`).value; e.targetSets=Number($(`#program-count-${i}`).value); e.target=$(`#program-target-${i}`).value; } };
  const paint=()=>{
    openModal('Programlar',`<label for="program-type">Antrenman</label><select id="program-type">${TYPES.map(t=>`<option${t===type?' selected':''}>${t}</option>`).join('')}</select><p class="small">Kalıcı program. Dolu bugünkü satırlar korunur; kaldırılan dolu hareket bugün ekstra kalır.</p><p class="small">Hedef: 4x8-10 RIR 1-2. Grupları + ile ayır; son satır için son set failure ekle. Geçerli hedef set sayısını doldurur; sayıyı ayrıca değiştirebilirsin.</p><form id="program-form"><div id="program-rows">${editing.map((e,i)=>`<div class="program-row"><small class="origin-label program-origin">${originLabel(entryIdentity(type,e,e).origin,variant.source.status)}</small><input id="program-name-${i}" aria-label="Hareket ismi" value="${escapeHTML(e.name)}" required maxlength="100" list="known-names"><input id="program-count-${i}" aria-label="Hedef set sayısı" type="number" inputmode="numeric" min="1" max="30" value="${e.targetSets}" required><label class="program-target" for="program-target-${i}">Hedef<input id="program-target-${i}" data-target-index="${i}" value="${escapeHTML(e.target || '')}" placeholder="4x8-10 RIR 1-2" maxlength="120"></label><div><button type="button" data-edit="up" data-i="${i}" aria-label="Yukarı taşı">↑</button><button type="button" data-edit="down" data-i="${i}" aria-label="Aşağı taşı">↓</button><button type="button" data-edit="remove" data-i="${i}" aria-label="Sil">×</button></div></div>`).join('')}</div><datalist id="known-names">${[...new Set(knownExercises().map(e=>e.name))].map(name=>`<option value="${escapeHTML(name)}"></option>`).join('')}</datalist><button type="button" id="program-add">+ Hareket</button><button class="modal-submit">Sürümü kaydet</button><p id="program-error" role="status"></p></form>`);
    $('#program-type').addEventListener('change',e=>openProgramEditor(e.target.value));
    const manager=`<div class="variant-manager"><label for="variant-select">Sürüm</label><select id="variant-select">${lib.variants.map(v=>`<option value="${escapeHTML(v.id)}"${v.id===variant.id?' selected':''}>${escapeHTML(v.name)}${v.id===lib.selectedId?' · varsayılan':''}</option>`).join('')}</select><label for="variant-name">Sürüm adı</label><input id="variant-name" maxlength="80" value="${escapeHTML(variantName)}"><div class="session-actions"><button id="variant-new">Yeni sürüm · kopyala</button><button id="variant-reference">Referanstan yeni sürüm</button><button id="variant-default">Varsayılan yap</button><button id="view-original">Özgün kaynağı gör</button></div><p class="small">${ORIGINAL_PROGRAM.status==='verified'?'Özgün kaynak doğrulandı.':'Kaynak bekleniyor · Referans taslağı doğrulanmadı.'} Varsayılan sonraki antrenmanda doğrudan açılır. Bugünün dolu satırları ve ilk planı korunur; kalan plan seçilen sürüme geçer.</p>${variant.entries.filter(e=>e.hidden).map(e=>`<button data-restore-reference="${escapeHTML(e.referenceId)}">↶ ${escapeHTML(e.name)} · geri getir</button>`).join('')}</div>`;
    $('#modal-content').innerHTML=manager+$('#modal-content').innerHTML;
    // Rebind after inserting controls: innerHTML replaces the day selector too.
    $('#program-type').addEventListener('change',e=>openProgramEditor(e.target.value));
    $('#variant-select').addEventListener('change',e=>openProgramEditor(type,e.target.value));
    $('#variant-name').value=variantName;
    $('#variant-new').addEventListener('click',()=>{const result=createVariant(type,variant.id);openProgramEditor(type,result.id);if(!result.saved)notify('Yeni sürüm yalnız açık sayfada; yedek al.');});
    $('#variant-reference').addEventListener('click',()=>{const result=createVariant(type,'reference');openProgramEditor(type,result.id);if(!result.saved)notify('Yeni sürüm yalnız açık sayfada; yedek al.');});
    $('#variant-default').addEventListener('click',()=>{
      // Save pending form edits first so "Varsayılan yap" never silently drops them.
      read();
      const pending=JSON.stringify(editing.map(e=>[e.name.trim(),Number(e.targetSets),e.target || '']))!==JSON.stringify(variant.entries.filter(e=>!e.hidden).map(e=>[e.name,Number(e.targetSets),e.target || '']));
      if(pending || variantName.trim()!==variant.name){
        try{
          const resolved=editing.map(e=>{const known=knownExercises().find(x=>normalizeName(x.name)===normalizeName(e.name));return {...e,id:known?.id || e.id || resolveExercise(e.name).id};});
          updateProgram(type,resolved,variant.id,variantName);
        }catch{$('#program-error').textContent='Önce değişiklikleri düzelt: isimleri ve 1–30 set sayılarını kontrol et.';return;}
      }
      const saved=activateVariant(type,variant.id);openProgramEditor(type,variant.id);if(saved)notify(pending?'Değişiklikler kaydedildi, varsayılan sürüm seçildi.':'Varsayılan sürüm seçildi.');});
    $('#view-original').addEventListener('click',()=>openOriginal(type));
    document.querySelectorAll('[data-restore-reference]').forEach(b=>b.addEventListener('click',()=>{const saved=restoreReference(type,variant.id,b.dataset.restoreReference);openProgramEditor(type,variant.id);if(saved)notify('Hareket geri getirildi.');}));
    $('#program-add').addEventListener('click',()=>{read();editing.push({id:'',name:'',targetSets:3});paint();});
    $('#program-rows').addEventListener('input',event=>{
      const input=event.target;if(!input.matches('input[data-target-index]'))return;
      const i=Number(input.dataset.targetIndex), parsed=parseTarget(input.value);editing[i].target=input.value;
      if(parsed){editing[i].targetSets=parsed.totalSets;$(`#program-count-${i}`).value=String(parsed.totalSets);}
    });
    $('#program-rows').addEventListener('click',event=>{
      const b=event.target.closest('[data-edit]');if(!b)return;read();const i=Number(b.dataset.i), to=b.dataset.edit==='up'?i-1:i+1;
      if(b.dataset.edit==='remove') editing.splice(i,1); else if(to>=0 && to<editing.length) editing.splice(to,0,editing.splice(i,1)[0]);paint();
    });
    $('#program-form').addEventListener('submit',event=>{
      event.preventDefault();read();
      try {
        // Retain ids for renames; typing an existing historical name reuses its id.
        const resolved=editing.map(e=>{
          const known=knownExercises().find(x=>normalizeName(x.name)===normalizeName(e.name));
          return {...e,id:known?.id || e.id || resolveExercise(e.name).id};
        });
        const saved=updateProgram(type,resolved,variant.id,variantName);render();openProgramEditor(type,variant.id);$('#program-error').textContent=saved?'Sürüm kaydedildi.':'Program yalnız açık sayfada değişti; tarayıcıya yazılamadı. Sayfayı kapatma.';
      }catch { $('#program-error').textContent='İsimleri ve 1–30 set sayılarını kontrol et. Aynı hareketi iki kez ekleme.'; }
    });
  };
  paint();
}
function recordHTML(r) {
  const notes=[...(r.notes || []),...(r.note?[r.note]:[]),...(r.personalNotes || []).map(n=>n.text)];
  return `<small>${escapeHTML(r.date)} · ${escapeHTML(r.typeGuess)}${r.planSnapshot?" · "+escapeHTML(r.planSnapshot.name):""} · ${r.source==='local'?'Yerel':'Telegram kaydı'}</small>${r.source==='local'?`<p class="small">${escapeHTML(sessionStatus(r))}</p><div class="session-actions"><button id="share-session" class="modal-submit">Paylaş</button><button id="edit-session" class="modal-submit">Düzenle</button></div><label class="session-shared"><input id="session-shared" type="checkbox"${r.sharedAt?' checked':''}>Telegram'a gönderildi</label>`:''}${timingHTML(r)}${recordedPlanHTML(r)}${r.remainingPlanSnapshot && r.remainingPlanSnapshot.id!==r.planSnapshot?.id?`<p class="small">Kalan plan: ${escapeHTML(r.remainingPlanSnapshot.name)} · dolu satırlarda ilk kaynak korunur.</p>`:""}${r.exercises.map(e=>`<article class="past"><strong>${escapeHTML(e.name)}</strong>${e.extra===true?'<small> · ekstra</small>':''}<p>${escapeHTML([e.rawHeading!==e.name?e.rawHeading:'',...e.sets.map((s,i)=>`${s.number || i+1}. ${formatSet(setText(s))}`),...(e.notes || []),e.note].filter(Boolean).join('\n'))}</p></article>`).join('')}${notes.length?`<p class="full-text">${escapeHTML(notes.join('\n'))}</p>`:''}${r.rawText?`<details><summary>Ham kayıt</summary><pre>${escapeHTML(r.rawText)}</pre></details>`:''}`;
}
function recordedPlanHTML(r) {
  if(!r.planSnapshot)return '';
  const p=r.planSnapshot, changed=r.remainingPlanSnapshot && JSON.stringify(r.remainingPlanSnapshot)!==JSON.stringify(p);
  return `<details class="small"><summary>Kayıttaki plan · ${escapeHTML(p.name)}</summary><p>${escapeHTML(p.source.title)} · ${escapeHTML(p.source.version)} · ${p.source.status==='verified'?'Doğrulanmış':p.source.status==='pending'?'Doğrulanmamış referans taslağı':'Kaynak bilinmiyor'}</p>${p.entries.map(e=>`<p>${escapeHTML(e.name)} · ${originLabel(e.origin,p.source.status)}${e.hidden?' · gizli':''}<br>${escapeHTML(e.target || '')}</p>`).join('')}${changed?`<p>Kalan plan: ${escapeHTML(r.remainingPlanSnapshot.name)}. Dolu satırların kendi plan bilgisi korunur.</p>`:''}</details>`;
}
function sessionStatus(r) {
  if(r.source!=='local')return 'Telegram kaydı';
  if(!r.sharedAt)return 'Gönderilmedi';
  const stale=Date.parse(r.updatedAt)>Date.parse(r.sharedAt);
  return `✓ Telegram'a gönderildi${stale?' · sonra düzenlendi':''} · ${new Date(r.sharedAt).toLocaleString('tr-TR',{day:'numeric',month:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'})}`;
}
function openSessionDetail(r) {
  openModal('Antrenman geçmişi',`<button id="history-back">‹ Liste</button>${recordHTML(r)}`);
  $('#history-back').addEventListener('click',openSessionHistory);
  if(r.source!=='local')return;
  $('#share-session').addEventListener('click',()=>shareSession(r,()=>openSessionDetail(state.sessions.find(s=>s.id===r.id) || r)));
  $('#session-shared').addEventListener('change',event=>{setSessionShared(r,event.target.checked);openSessionDetail(r);});
  $('#edit-session').addEventListener('click',()=>openSessionEdit(r));
}
function saveSessionEdit(r,rows,notes,added=[]) {
  if(r.source!=='local' || !state.sessions.includes(r))return false;
  captureInputs();
  const d=r.date===localDate()?state.drafts[r.date+':'+r.typeGuess]:null;
  const exercises=[...r.exercises,...added].map((e,i)=>{
    const texts=rows[i];
    let matching=d?.exercises.find(x=>x.id===e.id);
    // A new exercise added from history must also appear in today's open draft, otherwise the next draft sync would drop it.
    if(!matching && d && i>=r.exercises.length){matching={id:e.id,name:e.name,extra:!!e.extra,sets:[]};d.exercises.push(matching);}
    if(matching)matching.sets=Array.from({length:Math.max(matching.sets.length,texts.length)},(_,j)=>({...matching.sets[j],text:texts[j] ?? ''}));
    return {...e,sets:texts.map((text,j)=>({number:j+1,text,raw:text,...(e.sets[j]?.planSnapshot?{planSnapshot:clone(e.sets[j].planSnapshot)}:{})})).filter(s=>s.text.trim())};
  }).filter(e=>e.sets.length);
  if(notes) {
    r.personalNotes=notes.filter(n=>n.text.trim()).map(n=>({...n}));
    for(const n of notes) {
      const reminder=state.reminders.find(x=>x.id===n.id);
      if(reminder){if(n.text.trim())reminder.text=n.text;else state.reminders=state.reminders.filter(x=>x!==reminder);}
      if(d && n.id===d.id+'-pending-note')d.noteInput=n.text;
    }
  }
  r.exercises=exercises;r.rawText=workoutRawText(exercises);r.updatedAt=new Date().toISOString();r.lastEditAt=r.updatedAt;r.manualUpdatedAt=r.updatedAt;r.savedAt=r.updatedAt;if(d)d.lastEditAt=r.updatedAt;
  const archivedDraft=state.drafts[r.date+':'+r.typeGuess],receipt=state.archiveReceipts?.[r.date+':'+r.typeGuess];
  if(r.date<localDate() && archivedDraft && receipt)receipt.signature=draftSignature(archivedDraft);
  invalidateHistory();
  const saved=persist();
  if(d && view==='workout' && currentDay===r.date && selectedType===r.typeGuess)render();
  if(saved){notify('Kaydedildi.');return true;}return false;
}
function openSessionEdit(r) {
  if(r.source!=='local')return;
  const rows=r.exercises.map(e=>e.sets.map(setText)),notes=clone(r.personalNotes || []);
  const added=[]; // exercises added in this edit form; saved together with r.exercises
  const all=()=>[...r.exercises,...added];
  const field=(i,j)=>`<textarea rows="1" data-edit-exercise="${i}" data-edit-set="${j}" aria-label="${escapeHTML(all()[i].name)}, ${j+1}. satır">${escapeHTML(rows[i][j])}</textarea>`;
  const sectionHTML=(e,i)=>`<section class="session-edit-exercise"><h3>${escapeHTML(e.name)}${e.extra===true?'<small> · ekstra</small>':''}</h3><div class="session-edit-rows">${rows[i].map((_,j)=>field(i,j)).join('')}</div><button type="button" class="add-row" data-add-session-row="${i}">+ satır</button></section>`;
  // Candidates for "+ Hareket ekle": every exercise the app knows (program + history) that this session doesn't have yet.
  const candidates=()=>{const seen=new Map();for(const e of knownExercises())if(e.id && !seen.has(e.id) && !all().some(x=>x.id===e.id))seen.set(e.id,e);return [...seen.values()];};
  const optionsHTML=()=>candidates().map(e=>`<option value="${escapeHTML(e.id)}">${escapeHTML(e.name)}</option>`).join('');
  openModal('Antrenmanı düzenle',`<form id="session-edit-form">${notes.map((n,i)=>`<label for="history-note-${i}">Not</label><textarea id="history-note-${i}" rows="2" data-edit-note="${i}">${escapeHTML(n.text)}</textarea>`).join("")}${r.exercises.map(sectionHTML).join('')}<section id="session-add-area" class="session-edit-exercise"><h3>+ Hareket ekle</h3><label for="session-add-select">Listeden</label><select id="session-add-select"><option value="">Seç…</option>${optionsHTML()}</select><label for="session-add-name">Veya yeni isim</label><input id="session-add-name" maxlength="100"><p id="session-add-error"></p><button type="button" class="add-row" data-add-session-exercise="1">Hareketi ekle</button></section><div class="session-actions"><button class="modal-submit">Kaydet</button><button type="button" id="session-edit-cancel" class="modal-submit">Vazgeç</button></div></form>`);
  $('#session-edit-form').addEventListener('input',event=>{
    const input=event.target;
    if(input.dataset.editNote!==undefined){notes[Number(input.dataset.editNote)].text=input.value;resize(input);return;}
    if(!input.matches('textarea[data-edit-set]'))return;
    rows[Number(input.dataset.editExercise)][Number(input.dataset.editSet)]=input.value;resize(input);
  });
  $('#session-edit-form').addEventListener('click',event=>{
    const button=event.target.closest('[data-add-session-row]');
    if(button){
      const i=Number(button.dataset.addSessionRow), j=rows[i].length;rows[i].push('');
      button.parentElement.querySelector('.session-edit-rows').insertAdjacentHTML('beforeend',field(i,j));
      return;
    }
    if(!event.target.closest('[data-add-session-exercise]'))return;
    const select=$('#session-add-select'),name=$('#session-add-name').value.trim(),error=$('#session-add-error');
    const known=name?knownExercises().find(e=>normalizeName(e.name)===normalizeName(name)):knownExercises().find(e=>e.id===select.value);
    const source=known || (name?resolveExercise(name):null);
    if(!source){error.textContent='Bir hareket seç veya yeni isim yaz.';return;}
    if(all().some(e=>e.id===source.id || normalizeName(e.name)===normalizeName(source.name))){error.textContent='Bu hareket zaten bu antrenmanda var.';return;}
    const exercise={id:source.id,name:source.name,rawHeading:source.name,extra:!(state.programs[r.typeGuess] || []).some(p=>p.id===source.id),sets:[]};
    added.push(exercise);rows.push(['']);
    const i=r.exercises.length+added.length-1;
    $('#session-add-area').insertAdjacentHTML('beforebegin',sectionHTML(exercise,i));
    select.innerHTML=`<option value="">Seç…</option>${optionsHTML()}`;$('#session-add-name').value='';error.textContent='';
  });
  $('#session-edit-form').addEventListener('submit',event=>{event.preventDefault();if(saveSessionEdit(r,rows,notes,added))openSessionDetail(r);});
  $('#session-edit-cancel').addEventListener('click',()=>openSessionDetail(r));
  document.querySelectorAll('#session-edit-form textarea').forEach(resize);
}
function openSessionHistory() {
  const records=allRecords();
  openModal('Geçmiş',`<div id="session-list">${records.map((r,i)=>`<button class="history-session" data-record="${i}">${escapeHTML(r.date)} · ${escapeHTML(r.typeGuess)}<small>${escapeHTML(sessionStatus(r))}</small></button>`).join('') || 'Kayıt yok.'}</div>`);
  $('#session-list').addEventListener('click',event=>{const b=event.target.closest('[data-record]');if(b)openSessionDetail(records[Number(b.dataset.record)]);});
}
function backupPayload() {
  captureInputs();
  return {format:'antrenman-backup',version:1,exportedAt:new Date().toISOString(),state:JSON.parse(JSON.stringify(state)),seed:imported,recoveryJournals:journalCopies()};
}
function journalCopies() {
  const copies=[];
  for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(JOURNAL_PREFIX))copies.push([key,localStorage.getItem(key)]);}
  return copies;
}
function parseBackup(value) {
  const payload=typeof value==='string'?JSON.parse(value):value;
  if(!payload || payload.format!=='antrenman-backup' || payload.version!==1) throw Error('Bu dosya uygulamanın JSON yedeği değil.');
  validateState(payload.state);
  const next=migrate(payload.state);
  if(payload.seed!=null) {
    if(!Array.isArray(payload.seed)) throw Error('Telegram verisi geçersiz.');
    // Seed sets have raw values, so validate using the compatible legacy shape.
    validateState({drafts:{},sessions:payload.seed,schemaVersion:1});
  }
  const seen=new Set();
  next.sessions=next.sessions.filter(r=>{const key=r.source==='local'?`${r.source}:${r.date}:${r.typeGuess}`:r.id;if(seen.has(key))return false;seen.add(key);return true;});
  return {next,seed:payload.seed};
}
function importBackup(value) {
  const {next,seed}=parseBackup(value); // Validate everything before any storage mutation.
  const original=localStorage.getItem(STORAGE_KEY);
  const key='spor-defteri-v1-backup-before-import';
  if(original!==null && localStorage.getItem(key)===null) localStorage.setItem(key,original);
  // Keep a separate exact pre-import copy for each import, including subsequent restores.
  if(original!==null) localStorage.setItem(`${key}-${crypto.randomUUID()}`,original);
  if(seed) next.seed=seed;
  next.journalEpoch=crypto.randomUUID();
  localStorage.setItem(key+'-journals-'+crypto.randomUUID(),JSON.stringify(journalCopies()));
  const raw=JSON.stringify(next);localStorage.setItem(STORAGE_KEY,raw);
  if(checkpointTimer){clearTimeout(checkpointTimer);checkpointTimer=null;}
  snapshotRaw=raw;pendingJournals.clear();journalErrors.clear();
  state=next; storageBlocked=false; if(seed) imported=seed;
  initializePrograms(); invalidateHistory(); view='home'; render(); persist(); saveUI();
}
// Inside a Claude artifact plain <a download> links are blocked; the downloads capability asks the viewer instead.
async function downloadJSON(text,name) {
  const dl=typeof window!=='undefined' && typeof window.claude?.use==='function'?await window.claude.use('downloads').catch(()=>null):null;
  if(dl){try{await dl.save({filename:name,data:text});return 'saved';}catch(error){if(error?.code==='cancelled' || error?.code==='declined')return 'cancelled';}}
  if(!dl && !(typeof window!=='undefined' && window.claude)){
    const blob=new Blob([text],{type:'application/json'}), url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);return 'saved';
  }
  return 'fallback';
}
function openBackupSettings() {
  openModal('Yedek / İçe aktar',`<p>Bulut eşitleme açıkken yedek şart değil, ama istediğinde JSON dosyası olarak kaydedebilirsin.</p><button id="export-backup" class="modal-submit">JSON yedeği kaydet</button><p id="export-result" class="small" role="status"></p><textarea id="export-text" class="share-text" readonly hidden aria-label="Yedek metni"></textarea><h3>Eski uygulamadan geçmişini al</h3><p class="small">Eski adreste (chatgpt.site) Ayarlar → Yedek / İçe aktar → JSON yedeği indir. Sonra burada dosyayı seç. İçe aktarma buradaki programları, taslakları, geçmişi, notları ve temayı dosyadakiyle <strong>değiştirir</strong> ve buluta gönderir. Önceki hâl tarayıcıda ayrıca saklanır.</p><label for="import-backup">Yedek JSON seç</label><input id="import-backup" type="file" accept="application/json,.json"><div id="import-confirm" hidden><p id="import-preview"></p><div class="session-actions"><button id="import-yes" class="modal-submit">Evet, içe aktar</button><button id="import-no" class="modal-submit">Vazgeç</button></div></div><p id="backup-result" role="status"></p>`);
  $('#export-backup').addEventListener('click',async()=>{
    const text=storageBlocked && !cloud?.ready?localStorage.getItem(STORAGE_KEY):JSON.stringify(backupPayload(),null,2);
    const result=await downloadJSON(text || '',`antrenman-${localDate()}${storageBlocked && !cloud?.ready?'-ham-kurtarma':''}.json`);
    if(result==='saved')$('#export-result').textContent='Yedek kaydedildi.';
    else if(result==='cancelled')$('#export-result').textContent='Kaydetme iptal edildi.';
    else{const area=$('#export-text');area.hidden=false;area.value=text || '';area.select();$('#export-result').textContent='Dosya kaydedilemedi. Metin aşağıda seçili; kopyalayıp bir dosyaya yapıştırabilirsin.';try{await navigator.clipboard.writeText(text || '');$('#export-result').textContent='Dosya kaydedilemedi; yedek metni panoya kopyalandı.';}catch{}}
  });
  let pending=null;
  $('#import-backup').addEventListener('change',async event=>{
    try {
      const file=event.target.files[0]; if(!file)return;const text=await file.text();const preview=parseBackup(text);
      pending=text;$('#import-preview').textContent=`${preview.next.sessions.length} kayıt ve programların içe alınacak. Buradaki veriler dosyadakiyle değişecek. Devam edilsin mi?`;$('#import-confirm').hidden=false;$('#backup-result').textContent='';
    } catch { pending=null;$('#import-confirm').hidden=true;$('#backup-result').textContent='İçe alınamadı. Bu dosya uygulamanın JSON yedeği değil ya da bozuk; mevcut durum değiştirilmedi.'; }
  });
  $('#import-no').addEventListener('click',()=>{pending=null;$('#import-confirm').hidden=true;$('#import-backup').value='';});
  $('#import-yes').addEventListener('click',()=>{
    if(!pending)return;
    try{importBackup(pending);pending=null;$('#modal').close();notify('Yedek içe alındı'+(cloud?.ready?' ve buluta gönderiliyor.':'.'));}
    catch{$('#backup-result').textContent='İçe alınamadı. Depolama yetersiz olabilir; mevcut durum değiştirilmedi.';}
  });
}
let swRegistration=null, updateRequested=false, swRegistrationError='';
async function offlineStatus() {
  try {
    if(!('serviceWorker' in navigator) || !('caches' in window)) return 'Çevrimdışı kullanım bu tarayıcıda henüz hazır değil.';
    if(swRegistrationError) return 'Çevrimdışı kurulum başlatılamadı. Bu bağlantıyı Safari’de internet açıkken yeniden aç.';
    const reg=await navigator.serviceWorker.getRegistration('/');
    const statusTarget=$('#offline-status');
    if(statusTarget) {
      statusTarget.dataset.registration=reg?.active?.state || reg?.waiting?.state || reg?.installing?.state || 'absent';
      statusTarget.dataset.controlled=String(Boolean(navigator.serviceWorker.controller));
    }
    if(reg?.installing) return 'Çevrimdışı dosyalar hazırlanıyor. Biraz sonra bu bölümü yeniden kontrol et.';
    if(reg?.waiting) return 'Yeni sürüm hazır. Güncellemeyi uygula düğmesine basabilirsin.';
    if(!reg?.active || !navigator.serviceWorker.controller) return 'Çevrimdışı henüz hazır değil. İlk kurulumdan sonra bu adresi yeniden aç.';
    const keys=await caches.keys(), names=keys.filter(k=>k==='spor-pwa-v5-0');
    const required=['/','/app.js','/styles.css','/data/telegram-workouts.json','/manifest.webmanifest','/icons/apple-touch-icon.png','/icons/icon-192.png','/icons/icon-512.png'];
    for(const name of names) {const cache=await caches.open(name);const hit=await Promise.all(required.map(p=>cache.match(p)));if(hit.every(r=>r?.ok))return 'Çevrimdışı hazır: uygulama dosyaları önbellekte. Verilerin bu cihazda saklanır.';}
    return 'Çevrimdışı henüz hazır değil; uygulama dosyalarının önbelleği tamamlanmamış.';
  }catch{return 'Çevrimdışı durum doğrulanamadı.';}
}
async function openInstallSettings() {
  if(typeof window!=='undefined' && window.claude){
    openModal('Telefona / tablete / bilgisayara ekle','<p><strong>iPhone / iPad:</strong> Bu bağlantıyı Safari’de aç (claude.ai’ye aynı hesapla giriş yapılmış olsun) → Paylaş → Ana Ekrana Ekle → Ekle.</p><p><strong>Android:</strong> Chrome’da aç → ⋮ menü → Ana ekrana ekle.</p><p><strong>Bilgisayar:</strong> Chrome/Edge’de aç → adres çubuğundaki yıldız ile yer imlerine ekle; ya da Claude uygulamasında Artifacts listesinden aç.</p><p class="small">Her cihazda aynı Claude hesabıyla giriş yap; programlar, sürümler, notlar ve geçmiş bulutta eşitlenir. İnternet yokken yazdıkların cihazda kalır, bağlanınca gönderilir.</p><p class="small">'+escapeHTML(cloudSummary())+'</p>');
    return;
  }
  openModal('Telefona ekle','<p>iPhone’da bu HTTPS adresini Safari ile aç → Paylaş → Ana Ekrana Ekle → Ekle.</p><p>İlk açılışı internet varken yap. Ana ekrandan açınca veriler bu adreste yerel saklanır; başka adresten otomatik gelmez.</p><p id="offline-status" role="status">Çevrimdışı durum kontrol ediliyor…</p><button id="apply-update" hidden>Güncellemeyi uygula</button><button id="persist-storage">Kalıcı depolama iste</button><p id="storage-result" class="small"></p>');
  const apply=$('#apply-update');apply.hidden=!swRegistration?.waiting;
  apply.addEventListener('click',()=>{if(!swRegistration?.waiting || !flush())return;updateRequested=true;swRegistration.waiting.postMessage({type:'SKIP_WAITING'});});
  $('#persist-storage').addEventListener('click',async()=>{let text='Bu tarayıcı kalıcı depolama isteğini desteklemiyor.';
    try{if(navigator.storage?.persist)text=await navigator.storage.persist()?'Kalıcı depolama izni verildi. Yine de JSON yedeği al.':'İzin verilmedi; veriler tarayıcı tarafından silinebilir. JSON yedeği al.';}catch{text='Depolama izni alınamadı.';}
    $('#storage-result').textContent=text;
  });
  const target=$('#offline-status');target.textContent=await offlineStatus();
}
async function setupPWA() {
  if(typeof navigator==='undefined' || !('serviceWorker' in navigator))return;
  try {
    navigator.serviceWorker.addEventListener?.('message',event=>{
      if(event.data?.type!=='PWA_INSTALL_ERROR')return;
      swRegistrationError=String(event.data.message || 'Dosyalar indirilemedi');
      console.warn('Çevrimdışı dosyalar:',swRegistrationError);
      const target=$('#offline-status');
      if(target)target.textContent='Çevrimdışı dosyalar indirilemedi. İnternet bağlantısını kontrol edip uygulamayı yeniden aç.';
    });
    navigator.serviceWorker.addEventListener?.('controllerchange',()=>{if(updateRequested){updateRequested=false;window.location.reload();}});
    swRegistration=await navigator.serviceWorker.register('/sw.js');
    const update=()=>{if(swRegistration.waiting)notify('Yeni sürüm hazır. Ayarlar → Telefona ekle → Güncellemeyi uygula.');};
    update();swRegistration.addEventListener('updatefound',()=>{const worker=swRegistration.installing;worker?.addEventListener('statechange',update);});
  }catch(error) { swRegistrationError=String(error?.message || error); console.warn('Çevrimdışı kurulum:',swRegistrationError); }
}
// ---- Dinlenme sayacı: tek dokunuş başlatır, tekrar dokunuş durdurur. Süre cihaz başına saklanır. ----
const REST_KEY='spor-rest-seconds';
let rest={timer:null,end:0};
function restSeconds(){try{const n=Number(localStorage.getItem(REST_KEY));return [45,60,90,120,150,180,240].includes(n)?n:90;}catch{return 90;}}
function paintRest(){
  const b=$('#rest-timer');if(!b)return;
  if(!rest.timer){b.textContent='⏱';b.classList?.remove('running');b.setAttribute?.('aria-label',`Dinlenme sayacını başlat (${restSeconds()} sn)`);return;}
  const left=Math.max(0,Math.ceil((rest.end-Date.now())/1000));
  b.textContent=`⏱ ${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`;b.classList?.add('running');b.setAttribute?.('aria-label','Dinlenme sayacını durdur');
  if(!left){clearInterval(rest.timer);rest.timer=null;paintRest();notify('Dinlenme bitti, sıradaki set.');restSignal();}
}
function restSignal(){
  try{navigator.vibrate?.([200,100,200]);}catch{}
  try{const C=window.AudioContext || window.webkitAudioContext;if(!C)return;const ctx=new C(),o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=880;g.gain.value=0.15;o.connect(g);g.connect(ctx.destination);o.start();o.stop(ctx.currentTime+0.35);setTimeout(()=>ctx.close?.(),800);}catch{}
}
function toggleRestTimer(){
  if(rest.timer){clearInterval(rest.timer);rest.timer=null;paintRest();notify('Sayaç durdu.');return;}
  rest.end=Date.now()+restSeconds()*1000;rest.timer=setInterval(paintRest,250);paintRest();
}

// ---- Bulut eşitleme: Claude artifact veritabanı, kişiye özel alan (data/users/<id>). ----
// Yalnız window.claude varsa çalışır; testlerde ve eski adreste uygulama aynen yerel çalışır.
// Varlıklar: lib0..lib4 (gün sürümleri), rem (notlar), theme; sessions/<id>; drafts/<gün>_<tür>.
// Kural: cihazın son eşitlediği hâlinden değişmiş yerel varlık kazanır ve gönderilir; değişmemişse buluttaki yeni hâl alınır.
var cloud=null;
const SYNC_META_KEY='spor-sync-v1';
const CLOUD_TEXT={off:'',connecting:'☁ bağlanıyor',ok:'☁ eşit',saving:'☁ kaydediliyor',offline:'☁ çevrimdışı',error:'☁ hata'};
function setCloudStatus(s){if(!cloud)return;cloud.status=s;const el=$('#cloud-status');if(el){el.textContent=CLOUD_TEXT[s] || '';el.dataset.state=s;el.title={ok:'Telefon, tablet ve bilgisayar eşit',offline:'Bağlantı yok; girişler cihazda saklanıyor, bağlanınca gönderilecek',error:'Bulut eşitlemesi başarısız; veriler cihazda duruyor'}[s] || '';}}
function readSyncMeta(){try{const m=JSON.parse(localStorage.getItem(SYNC_META_KEY));if(m && m.sig && typeof m.sig==='object')return m;}catch{}return {sig:{}};}
function writeSyncMeta(){try{localStorage.setItem(SYNC_META_KEY,JSON.stringify(cloud.meta));}catch{}}
const cloudId=id=>String(id).replace(/[^A-Za-z0-9_\-.~:@+]/g,'_').slice(0,190) || 'x';
function coreEntities(){
  const out={rem:JSON.stringify(state.reminders || []),theme:JSON.stringify(state.theme || 'dark')};
  TYPES.forEach((t,i)=>{if(state.variantLibraries?.[t])out['lib'+i]=JSON.stringify(state.variantLibraries[t]);});
  return out;
}
function scheduleCloudPush(){if(!cloud?.ready)return;clearTimeout(cloud.timer);cloud.timer=setTimeout(pushCloud,1500);}
async function pushCloud(){
  if(!cloud?.ready)return;if(cloud.busy){cloud.again=true;return;}
  cloud.busy=true;
  try{
    const now=new Date().toISOString(),ents=coreEntities(),changes={};
    for(const [k,json] of Object.entries(ents))if(cloud.meta.sig[k]!==json)changes[k]={json,stamp:now};
    const sessions=state.sessions.filter(r=>r.source==='local' && cloud.meta.sig['s:'+r.id]!==JSON.stringify(r));
    const drafts=Object.values(state.drafts).filter(d=>d.date===currentDay && hasContent(d) && cloud.meta.sig['d:'+d.date+':'+d.typeGuess]!==JSON.stringify(d));
    if(!Object.keys(changes).length && !sessions.length && !drafts.length){setCloudStatus('ok');return;}
    setCloudStatus('saving');
    if(Object.keys(changes).length){
      if(cloud.coreExists)await cloud.core.update({ents:changes});
      else{await cloud.core.set({v:1,ents:Object.fromEntries(Object.entries(ents).map(([k,json])=>[k,{json,stamp:now}]))});cloud.coreExists=true;for(const [k,json] of Object.entries(ents))cloud.meta.sig[k]=json;}
      for(const [k,v] of Object.entries(changes))cloud.meta.sig[k]=v.json;
      writeSyncMeta();
    }
    for(const r of sessions){const json=JSON.stringify(r);await cloud.core.collection('sessions').doc(cloudId(r.id)).set({json,stamp:r.updatedAt || r.savedAt || now});cloud.meta.sig['s:'+r.id]=json;writeSyncMeta();}
    for(const d of drafts){const json=JSON.stringify(d);await cloud.core.collection('drafts').doc(d.date+'_'+TYPES.indexOf(d.typeGuess)).set({json,stamp:d.lastEditAt || now});cloud.meta.sig['d:'+d.date+':'+d.typeGuess]=json;writeSyncMeta();}
    setCloudStatus('ok');
  }catch(error){
    setCloudStatus(error?.code==='unavailable'?'offline':'error');
    if(error?.code==='quota_exceeded')notify('Bulut alanı doldu; yeni girişler bu cihazda saklanıyor. Yedek al.');
    else if(error?.code==='unavailable')setTimeout(scheduleCloudPush,8000);
  }finally{cloud.busy=false;if(cloud.again){cloud.again=false;scheduleCloudPush();}}
}
// Applies remote changes atomically: everything is validated before the page state changes.
function adoptRemote(mutate){
  const before=JSON.stringify(state);
  try{
    const changed=mutate();if(!changed)return false;
    validateState(state);
    programs=state.programs;invalidateHistory();persist();
    const typing=document.activeElement?.tagName==='TEXTAREA' && view==='workout';
    if(typing)cloud.pendingRender=true;else render();
    return true;
  }catch{state=JSON.parse(before);programs=state.programs;invalidateHistory();return false;}
}
function applyCore(snap){
  cloud.coreExists=snap.exists;
  const ents=snap.exists?(snap.data()?.ents || {}):{};
  adoptRemote(()=>{
    let changed=false;const local=coreEntities();
    for(const [k,v] of Object.entries(ents)){
      if(!v || typeof v.json!=='string' || local[k]===v.json){if(v?.json)cloud.meta.sig[k]=v.json;continue;}
      const dirty=cloud.meta.sig[k]!==undefined && local[k]!==cloud.meta.sig[k];
      if(dirty)continue; // bu cihazdaki değişiklik kazanır, birazdan gönderilir
      const value=JSON.parse(v.json);
      if(k==='rem'){if(!Array.isArray(value))continue;state.reminders=value;}
      else if(k==='theme'){if(!['dark','light'].includes(value))continue;state.theme=value;}
      else if(/^lib[0-4]$/.test(k)){
        const type=TYPES[Number(k.slice(3))],lib=value;
        if(!lib || !Array.isArray(lib.variants) || !lib.variants.some(x=>x.id===lib.selectedId))continue;
        state.variantLibraries[type]=lib;state.programs[type]=materialize(lib.variants.find(x=>x.id===lib.selectedId).entries);
      } else continue;
      cloud.meta.sig[k]=v.json;changed=true;
    }
    return changed;
  });
  writeSyncMeta();
}
function applySessions(snap){
  adoptRemote(()=>{
    let changed=false;
    for(const doc of snap.docs){
      const v=doc.data();if(typeof v?.json!=='string')continue;
      let r;try{r=JSON.parse(v.json);}catch{continue;}
      if(!r || r.source!=='local' || typeof r.id!=='string')continue;
      const i=state.sessions.findIndex(x=>x.id===r.id),key='s:'+r.id;
      if(i<0){state.sessions.push(r);cloud.meta.sig[key]=v.json;changed=true;continue;}
      const mine=JSON.stringify(state.sessions[i]);
      if(mine===v.json){cloud.meta.sig[key]=v.json;continue;}
      const dirty=cloud.meta.sig[key]!==undefined && mine!==cloud.meta.sig[key];
      if(dirty && (state.sessions[i].updatedAt || '')>=(r.updatedAt || ''))continue;
      state.sessions[i]=r;cloud.meta.sig[key]=v.json;changed=true;
    }
    return changed;
  });
  writeSyncMeta();
}
function applyDrafts(snap){
  adoptRemote(()=>{
    let changed=false;
    for(const doc of snap.docs){
      const v=doc.data();if(typeof v?.json!=='string')continue;
      let d;try{d=JSON.parse(v.json);}catch{continue;}
      if(!d || d.date!==currentDay || !TYPES.includes(d.typeGuess))continue;
      const key=d.date+':'+d.typeGuess,mine=state.drafts[key];
      if(mine && JSON.stringify(mine)===v.json){cloud.meta.sig['d:'+key]=v.json;continue;}
      if(view==='workout' && draftKey()===key)captureInputs();
      if(mine && (mine.lastEditAt || '')>=(d.lastEditAt || ''))continue;
      state.drafts[key]=d;cloud.meta.sig['d:'+key]=v.json;changed=true;
    }
    return changed;
  });
  writeSyncMeta();
}
async function startCloud(){
  if(typeof window==='undefined' || typeof window.claude?.use!=='function')return;
  cloud={status:'off',ready:false,meta:readSyncMeta(),coreExists:false,busy:false,again:false,timer:null,pendingRender:false};
  setCloudStatus('connecting');
  try{
    const [db,user]=await Promise.all([window.claude.use('db'),window.claude.use('user')]);
    const uid=db && user?await user.id():null;
    if(!db || !uid){setCloudStatus('off');cloud.unavailable=true;return;}
    if(cloud.meta.uid && cloud.meta.uid!==uid)cloud.meta={sig:{}};
    cloud.meta.uid=uid;cloud.core=db.doc('data/users/'+uid+'/spor');
    const slow=setTimeout(()=>{if(!cloud.ready)setCloudStatus('offline');},10000);
    cloud.core.onSnapshot(snap=>{
      applyCore(snap);
      if(!snap.metadata.fromCache && !cloud.ready){cloud.ready=true;clearTimeout(slow);scheduleCloudPush();}
      if(cloud.ready && cloud.status!=='saving')setCloudStatus('ok');
    },()=>setCloudStatus('error'));
    cloud.core.collection('sessions').onSnapshot(applySessions,()=>setCloudStatus('error'));
    cloud.core.collection('drafts').onSnapshot(applyDrafts,()=>setCloudStatus('error'));
    document.addEventListener('focusout',()=>{if(cloud.pendingRender)setTimeout(()=>{if(cloud.pendingRender && document.activeElement?.tagName!=='TEXTAREA'){cloud.pendingRender=false;render();}},300);});
    window.addEventListener('online',scheduleCloudPush);
  }catch{setCloudStatus('error');}
}
function cloudSummary(){
  if(!cloud)return 'Bulut eşitleme bu adreste yok. Veriler yalnız bu tarayıcıda saklanır; JSON yedeğiyle taşıyabilirsin.';
  if(cloud.unavailable)return 'Bulut eşitleme kapalı: claude.ai’de giriş yapılmamış görünüyor. Veriler yalnız bu cihazda.';
  return {ok:'Bulut eşitleme açık: programların, sürümlerin, notların, bugünkü girişlerin ve geçmişin telefon, tablet ve bilgisayarda aynı. İnternet yokken cihazda saklanır, bağlanınca gönderilir.',saving:'Bulut eşitleme açık · şu an gönderiliyor.',offline:'Bulut eşitleme açık ama şu an bağlantı yok. Girişler cihazda saklanıyor, bağlanınca gönderilecek.',error:'Bulut eşitlemesi hata verdi. Veriler cihazda duruyor; sayfayı yeniden açınca tekrar denenecek.',connecting:'Buluta bağlanıyor…'}[cloud.status] || '';
}

async function init() {
  let seedError='';
  try {
    const response=await fetch('data/telegram-workouts.json');
    if (!response.ok) throw Error('Antrenman verisi yüklenemedi.');
    imported=state.seed || (await response.json()).records;
  } catch { imported=state.seed || []; seedError='Telegram geçmişi yüklenemedi. Kayıtlı yerel program ve veriler kullanılabilir; bağlantını kontrol et.'; }
  const resume=readUI();if(resume){selectedType=resume.type;view=resume.view;}
  initializePrograms(); bindEvents(); render(); archivePriorDays(localDate(),true);scheduleMidnight(); if(resume)restoreUIPosition(resume); setupPWA(); startCloud(); paintRest();
  if(seedError && !storageBlocked)notify(seedError);
}
init();

