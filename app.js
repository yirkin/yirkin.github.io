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
// Kartta hedefin altındaki set düzeni satırı (07.12.2026, kullanıcı: "hareketin yanına 1 set ısınma 2 set tükeniş yazsın").
// Yalnız ısınma/çok gruplu ya da "son set" hedeflerde görünür; düz "3x8-10" zaten hedef satırında okunuyor.
function setPlanText(parsed) {
  if(!parsed || !(parsed.groups.length>1 || /\bson set\b/.test(parsed.summary)))return '';
  const label=i=>/ısınma|isinma/i.test(i)?' ısınma':/failure|tükeniş/i.test(i)?' tükeniş':'';
  let text=parsed.groups.map(g=>`${g.count} set${label(g.intensity)}`).join(' + ');
  const last=parsed.summary.match(/ · son set (.+)$/);
  if(last)text+=` · son set ${/failure|tükeniş/i.test(last[1])?'tükeniş':last[1]}`;
  return text;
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
function exerciseTarget(e) { const p=state.programs[selectedType] || []; return p.find(x=>x.id===e.id)?.target || e.planSnapshot?.entries.find(x=>x.id===e.id)?.target || (e.altOf && p.find(x=>x.id===e.altOf)?.target) || ''; }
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
    pendingJournals.clear();invalidateHistory();scheduleCloudPush();scheduleExport();return true;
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
const MACHINE_LEG_ID='variant-bacak-makineli-2026-11-26';
const MACHINE_LEG=[['Hack Squat','3x6-8 RIR 2'],['Yatay Leg Press','3x10 RIR 1-2'],['Oturarak Leg Curl','3x8-12 RIR 0-1 son set failure'],['Smith RDL','3x8-10 RIR 2'],['Leg Extension','3x10-12 RIR 0-1 son set failure'],['Hip Adduction','2x12-15 RIR 0-1']];
// Kullanıcı salona yalnız bacak günü gidiyor; diğer günler dambıl, bar, kablo ve halat (28.11.2026).
// [ad, hedef, kimlik]: kimlik yoksa aynı adlı mevcut hareketin kimliği alınır, eski kayıtlar yanında görünür.
// Isınma setleri satır değil (bacak günündeki gibi); kaç tane olduğu plan dosyasında.
// 28.11.2026 akşam: kol hareketleri Kadir'in programından (kullanıcı: "kadir hangi günde hangi kol hareketini yapıyorsa aynısını koy").
// İtiş 2'de triceps bloğu Kadir'in, Çekiş 1'de biceps ve önkol bloğu Kadir'in; pullover ve tek kol pulldown Çekiş 2'ye taşındı.
// 4.1 çekiş günlerinin kol bloğu (Kadir'in çekiş günü, 29.11.2026). Kimlikler 2.1/3.0/4.0'daki kol hareketleriyle aynı, geçmiş devam eder.
const KADIR_ARMS=[
  ['Seated Incline Hammer Curl (Dumbbell)','4x6-10 failure','cekis1-incline-hammer'],
  // 01.12.2026: ev kısıtı kalktığı için Kadir'in gerçek hareketine (Preacher Curl, Machine) döndü; kimlik aynı kaldı (eski EZ Bar Curl'ün devamı).
  ['Preacher Curl (Machine)','3x6-7 failure','cekis1-ez-bar-curl'],
  ['Seated Incline Hammer Curl (Dumbbell) · 2. tur','3x7 failure','cekis1-incline-hammer-2'],
  ['Reverse Curl (Cable)','4x7-10 failure','cekis1-reverse-curl'],
  ['Behind the Back Wrist Curl (Cable)','3x8 failure','cekis1-arkadan-bilek-curl'],
  ['Behind the Back Reverse Wrist Curl (Cable)','3x10 failure · ters tutuş','cekis1-arkadan-ters-bilek-curl']];
// Her hareket gün gün ayrı izlenir (kullanıcı 29.11.2026: "ayrı izlensin"; plan: gün + hareket adı). Salı eski kimlikleri tutar, Cumartesi kendi kimliğini alır.
const KADIR_ARMS_CMT=KADIR_ARMS.map(([n,t,id])=>[n,t,id.replace('cekis1-','cekis2-ev-')]);
// Önceden eklenmiş sürümde kimliği değişen satırlar (gün gün ayrı izleme). [gün, sürüm, eski kimlik, yeni kimlik]. Bugünkü taslak da yeni kimliğe geçer.
const ID_PATCHES=[['İtiş 1','variant-itis1-ev41-2026-11-29','itis2-tek-kol-kablo-lateral','itis1-tek-kol-kablo-lateral'],
  ['İtiş 1','variant-itis1-ev41-2026-11-29','itis2-halat-pushdown','itis1-halat-pushdown'],
  ...KADIR_ARMS.map(([,,id],i)=>['Çekiş 2','variant-cekis2-ev41-2026-11-29',id,KADIR_ARMS_CMT[i][2]])];
const NO_MACHINE_UPDATES=[
  {type:'İtiş 2',id:'variant-itis2-kadir-2026-11-28',name:'İtiş 2 2.1 · omuz, makinesiz',entries:[
    ['Shoulder Press (Dumbbell)','4x6-8 RIR 1-2','itis2-dambil-omuz-press'],
    ['Bench Press (Dumbbell)','3x8-10 RIR 2','itis2-dambil-bench'],
    ['Lateral Raise','3x8-10 RIR 0-1 + 2x12 RIR 0-1 son set failure'],
    ['Low Cable Fly Crossovers','2x10-12 RIR 0-1 son set failure','itis2-alttan-kablo-fly'],
    ['Rear Delt Reverse Fly (Cable)','3x10-12 RIR 0-1 son set failure','itis2-kablo-rear-delt'],
    ['Skullcrusher (Barbell)','3x6-15 son set failure','itis2-skullcrusher'],
    ['Triceps Rope Pushdown','3x6-7 son set failure','itis2-halat-pushdown'],
    ['Triceps Pushdown','3x6-7 son set failure']]},
  {type:'İtiş 1',id:'variant-itis1-makinesiz-2026-11-28',name:'İtiş 1 2.0 · makinesiz',entries:[
    ['Bench Press','4x6-8 RIR 1-2 son set failure'],
    ['Incline Dumbbell Press','4x6-8 RIR 1-2 son set failure'],
    ['Cable Cross','3x12-15 failure'],
    ['Overhead Press (Barbell)','4x8-10 RIR 1-2','itis1-ayakta-bar-press'],
    ['Lateral Raise','4x12-15 beyond failure'],
    ['Rear Delt Reverse Fly (Dumbbell)','3x12-15 beyond failure','itis1-dambil-rear-delt'],
    ['Triceps Pushdown','4x8-10 failure']]},
  // 5 günlük program (diyetisyen/plan/haftalik-program-5-gun.md): Salı dikey çekiş + biceps, Cumartesi yatay çekiş + bacak.
  // Kullanıcı barfiks çekemiyor: Pull Up yerine tek kol kablo pulldown (kiloları çift kolla karşılaştırılamaz, geçmiş bağlanmadı).
  // Çekiş 2, Çekiş 1'den önce: Rope Pullover kimliğini Çekiş 1 listesinden alır, geçmişi yanında kalır.
  {type:'Çekiş 2',id:'variant-cekis2-kadir-2026-11-28',name:'Çekiş 2 2.1 · makinesiz',entries:[
    ['Cable Row (V-bar)','4x8-10 RIR 1-2 son set failure',null,'Cable Row'],
    ['Lat Pulldown - Close Grip','3x8-10 RIR 1-2','cekis2-dar-pulldown'],
    ['Single Arm Lat Pulldown','2x8-10 her kol son set failure','cekis1-tek-kol-pulldown'],
    ['Rope Pullover','2x10-12 son set failure'],
    ['Romanian Deadlift (Barbell)','3x8-10 RIR 2',null,'Romanian Deadlift'],
    ['Bulgarian Split Squat (Dumbbell)','3x8 RIR 2 her bacak','cekis2-bulgarian-split-squat']]},
  {type:'Çekiş 1',id:'variant-cekis1-kadir-2026-11-28',name:'Çekiş 1 2.1 · makinesiz',entries:[
    ['Lat Pulldown','4x8-10 RIR 1-2 son set failure'],
    ['Barbell Row','4x8-10 RIR 2'],
    ['Seated Incline Hammer Curl (Dumbbell)','4x6-10 son set failure','cekis1-incline-hammer'],
    ['EZ Bar Curl','3x6-7 son set failure','cekis1-ez-bar-curl'],
    ['Seated Incline Hammer Curl (Dumbbell) · 2. tur','3x7 son set failure','cekis1-incline-hammer-2'],
    ['Reverse Curl (Cable)','4x7-10 son set failure','cekis1-reverse-curl'],
    ['Behind the Back Wrist Curl (Cable)','3x8 son set failure','cekis1-arkadan-bilek-curl'],
    ['Behind the Back Reverse Wrist Curl (Cable)','3x10 son set failure','cekis1-arkadan-ters-bilek-curl']]},
  // 3.0 (28.11.2026 gece): Güray'ın 2026 Hypertrophy Max programı iskelet, kollar Kadir'den, makinesiz (diyetisyen/plan/haftalik-program-5-gun.md, sürüm 2).
  // Kullanıcı onayladı: "uygulamaya eklettir hızlıca, animasyon gerek yok, Hevy linkleri yeter". 2.x sürümleri listede kalır.
  // Sıra önemli: İtiş 2 Cable Cross'un, Çekiş 1 V-bar row'un kimliğini henüz değişmemiş eski listeden alır.
  // İtiş 1'in ilk iki ve İtiş 2'nin ilk hareketi ilk 3-4 hafta 3 set, sonra 2'ye inecek (kullanıcı söyleyince).
  {type:'İtiş 2',id:'variant-itis2-hmax-2026-11-28',name:'İtiş 2 3.0 · makinesiz',entries:[
    ['Seated Overhead Press (Barbell)','3x6-8 RIR 1','itis2-oturarak-bar-press'],
    ['Single Arm Lateral Raise (Cable)','3x8-10 failure','itis2-tek-kol-kablo-lateral'],
    ['Front Raise (Cable)','2x8-10 failure','itis2-kablo-front-raise'],
    ['Face Pull','2x8-10 failure','face-pull'],
    ['Cable Fly Crossovers','2x8-10 failure',null,'Cable Cross'],
    ['Shrug (Barbell)','2x7-8 failure','itis2-bar-shrug'],
    ['Triceps Rope Pushdown','3x6-8 failure','itis2-halat-pushdown'],
    ['Overhead Triceps Extension (Cable)','3x8-10 failure','itis2-bas-ustu-triceps']]},
  {type:'İtiş 1',id:'variant-itis1-hmax-2026-11-28',name:'İtiş 1 3.0 · makinesiz',entries:[
    ['Bench Press (Dumbbell)','3x6-8 RIR 1','itis2-dambil-bench'],
    ['Incline Bench Press (Barbell)','3x6-8 RIR 1',null,'Incline Bench Press'],
    ['Shoulder Press (Dumbbell)','2x6-8 RIR 1','itis2-dambil-omuz-press'],
    ['Lateral Raise (Dumbbell)','3x8-10 failure',null,'Lateral Raise'],
    ['Skullcrusher (Barbell)','3x6-10 son set failure','itis2-skullcrusher'],
    ['Triceps Pushdown','3x6-8 failure']]},
  {type:'Çekiş 1',id:'variant-cekis1-hmax-2026-11-28',name:'Çekiş 1 3.0 · makinesiz',entries:[
    ['Lat Pulldown (Cable)','2x6-8 failure',null,'Lat Pulldown'],
    ['Chest Supported Incline Row (Dumbbell)','2x6-8 failure','gogus-destekli-row'],
    ['Seated Cable Row - V Grip (Cable)','1x8-10 failure',null,['Cable Row (V-bar)','Cable Row']],
    ['Seated Incline Hammer Curl (Dumbbell)','2x6-10 failure','cekis1-incline-hammer'],
    ['EZ Bar Biceps Curl','2x6-8 failure','cekis1-ez-bar-curl'],
    ['Reverse Curl (Cable)','2x8-10 failure · süperset','cekis1-reverse-curl'],
    ['Behind the Back Wrist Curl (Cable)','2x8-10 failure · süperset','cekis1-arkadan-bilek-curl']]},
  {type:'Çekiş 2',id:'variant-cekis2-hmax-2026-11-28',name:'Çekiş 2 3.0 · makinesiz',entries:[
    ['Chest Supported Incline Row (Dumbbell)','2x6-8 failure','gogus-destekli-row'],
    ['Lat Pulldown - Close Grip (Cable)','3x6-8 failure','cekis2-dar-pulldown'],
    ['Romanian Deadlift (Barbell)','2x8-10 RIR 2',null,['Romanian Deadlift (Barbell)','Romanian Deadlift']],
    ['Bicep Curl (Cable)','2x6-8 failure','cekis2-kablo-curl'],
    ['Seated Incline Hammer Curl (Dumbbell)','2x6-8 failure','cekis1-incline-hammer'],
    ['Behind the Back Reverse Wrist Curl (Cable)','2x8-10 failure','cekis1-arkadan-ters-bilek-curl'],
    ['Bulgarian Split Squat (Dumbbell)','2x8 RIR 2 her bacak','cekis2-bulgarian-split-squat']]},
  // 4.0 · ev (29.11.2026): Programlayıcı'nın programı (diyetisyen/plan/haftalik-program-5-gun.md 4.0). Evdeki ekipman: Smith, kablo, bar, dambıl 15 kg.
  // Bacak değişmez. İlk hareketler ilk 3-4 hafta 3 set, sonra 2 (kullanıcı söyleyince). 3.0 ve 2.x sürümleri listede kalır.
  // Bilek curl'ler 3.0'daki adlarıyla kalır (geçmiş ve ters tutuş animasyonu); Hevy'de ikisi de Behind the Back Wrist Curl (Barbell).
  // Sıra önemli: İtiş 1 Cable Fly Crossovers'ın kimliğini İtiş 2'nin henüz değişmemiş 3.0 listesinden alır.
  {type:'İtiş 1',id:'variant-itis1-ev-2026-11-29',name:'İtiş 1 4.0 · ev',entries:[
    ['Bench Press (Smith Machine)','3x6-8 RIR 1','itis1-smith-bench'],
    ['Incline Bench Press (Smith Machine)','3x6-8 RIR 1','itis1-smith-incline'],
    ['Cable Fly Crossovers','2x8-10 failure',null,'Cable Fly Crossovers'],
    ['Lateral Raise (Dumbbell)','3x8-10 failure',null,'Lateral Raise (Dumbbell)'],
    ['Skullcrusher (Barbell)','3x6-10 son set failure','itis2-skullcrusher'],
    ['Triceps Pushdown','3x6-8 failure'],
    ['Cable Crunch','3x10-12 RIR 1','itis1-kablo-crunch']]},
  {type:'Çekiş 1',id:'variant-cekis1-ev-2026-11-29',name:'Çekiş 1 4.0 · ev',entries:[
    ['Lat Pulldown (Cable)','3x6-8 RIR 1',null,'Lat Pulldown (Cable)'],
    ['Bent Over Row (Barbell)','3x6-8 RIR 1',null,'Barbell Row'],
    ['Seated Cable Row - V Grip (Cable)','2x8-10 failure',null,'Seated Cable Row - V Grip (Cable)'],
    ['Seated Incline Hammer Curl (Dumbbell)','3x6-10 failure','cekis1-incline-hammer'],
    ['EZ Bar Biceps Curl','2x6-8 failure','cekis1-ez-bar-curl'],
    ['Reverse Curl (Cable)','2x8-10 failure · süperset','cekis1-reverse-curl'],
    ['Behind the Back Wrist Curl (Cable)','2x8-10 failure · süperset','cekis1-arkadan-bilek-curl']]},
  {type:'İtiş 2',id:'variant-itis2-ev-2026-11-29',name:'İtiş 2 4.0 · ev',entries:[
    ['Overhead Press (Smith Machine)','3x6-8 RIR 1','itis2-smith-omuz-press'],
    ['Single Arm Lateral Raise (Cable)','3x8-10 failure','itis2-tek-kol-kablo-lateral'],
    ['Front Raise (Cable)','2x8-10 failure · tek kol, sırayla','itis2-kablo-front-raise'],
    ['Face Pull','2x8-10 failure','face-pull'],
    ['Low Cable Fly Crossovers','2x8-10 failure','itis2-alttan-kablo-fly'],
    ['Shrug (Barbell)','2x7-8 failure','itis2-bar-shrug'],
    ['Triceps Rope Pushdown','3x6-8 failure','itis2-halat-pushdown'],
    ['Overhead Triceps Extension (Cable)','3x8-10 failure','itis2-bas-ustu-triceps']]},
  {type:'Çekiş 2',id:'variant-cekis2-ev-2026-11-29',name:'Çekiş 2 4.0 · ev',entries:[
    ['Lat Pulldown - Close Grip (Cable)','3x6-8 RIR 1','cekis2-dar-pulldown'],
    ['Chest Supported Incline Row (Dumbbell)','2x8-10 failure','gogus-destekli-row'],
    ['Romanian Deadlift (Barbell)','2x6-8 RIR 2',null,['Romanian Deadlift (Barbell)','Romanian Deadlift']],
    ['Bulgarian Split Squat (Dumbbell)','2x8 RIR 2 her bacak','cekis2-bulgarian-split-squat'],
    ['Seated Incline Hammer Curl (Dumbbell)','2x6-8 failure','cekis1-incline-hammer'],
    ['Behind the Back Reverse Wrist Curl (Cable)','2x8-10 failure','cekis1-arkadan-ters-bilek-curl']]},
  // 4.1 (29.11.2026): sadece Pazartesi değişti (Programlayıcı, kullanıcının isteğiyle). Oturarak Smith omuz press eklendi ve Cuma'dakinden
  // ayrı izlenir (kendi kimliği). Dambıl lateral yerine tek kol kablo lateral; halat pushdown eklendi. İkisi de Cuma'dakinden ayrı izlenir (ID_PATCHES).
  {type:'İtiş 1',id:'variant-itis1-ev41-2026-11-29',name:'İtiş 1 4.1 · ev',entries:[
    ['Bench Press (Smith Machine)','3x6-8 RIR 1','itis1-smith-bench'],
    ['Incline Bench Press (Smith Machine)','3x6-8 RIR 1','itis1-smith-incline'],
    ['Cable Fly Crossovers','2x8-10 failure',null,'Cable Fly Crossovers'],
    ['Overhead Press (Smith Machine)','2x6-8 RIR 1 · oturarak','itis1-smith-omuz-press'],
    ['Single Arm Lateral Raise (Cable)','3x8-10 failure','itis1-tek-kol-kablo-lateral'],
    ['Skullcrusher (Barbell)','3x6-10 son set failure','itis2-skullcrusher'],
    ['Triceps Rope Pushdown','3x6-8 failure','itis1-halat-pushdown'],
    ['Triceps Pushdown','3x6-8 failure'],
    ['Cable Crunch','3x10-12 RIR 1','itis1-kablo-crunch']]},
  // Çekiş 4.1 (29.11.2026, Programlayıcı, kullanıcının isteğiyle): Salı bar row'dan sonra tek kol dambıl row (başlangıç 15 kg).
  // İki çekiş gününde kol bloğu Kadir'in çekiş günüyle birebir aynı, süperset yok. Hammer curl'ün 2. turu Kadir'in 2.1'indeki gibi ayrı izlenir
  // ('· 2. tur' adı, cekis1-incline-hammer-2). Kol hareketleri gün gün ayrı izlenir (Cumartesi: KADIR_ARMS_CMT). Cumartesi Güray bazlı yeniden yazıldı.
  // İlk yayınlanan Salı 4.1'i (dambıl row'lu, eski kol bloklu) aynı gün bu liste değiştirdi: SUPERSEDED_VARIANTS.
  {type:'Çekiş 1',id:'variant-cekis1-ev41b-2026-11-29',name:'Çekiş 1 4.1 · ev',entries:[
    ['Lat Pulldown (Cable)','3x6-8 RIR 1',null,'Lat Pulldown (Cable)'],
    ['Bent Over Row (Barbell)','3x6-8 RIR 1',null,'Bent Over Row (Barbell)'],
    ['Dumbbell Row','2x8-10 failure · her kol · 1 sn sık, 3 sn indir','cekis1-dambil-row'],
    ['Seated Cable Row - V Grip (Cable)','2x8-10 failure',null,'Seated Cable Row - V Grip (Cable)'],
    ...KADIR_ARMS]},
  {type:'Çekiş 2',id:'variant-cekis2-ev41-2026-11-29',name:'Çekiş 2 4.1 · ev',entries:[
    ['Chest Supported Incline Row (Dumbbell)','3x8-10 RIR 1 · üstte 1 sn bekle','gogus-destekli-row'],
    ['Lat Pulldown - Close Grip (Cable)','3x6-8 RIR 1','cekis2-dar-pulldown'],
    ['Romanian Deadlift (Barbell)','2x6-8 RIR 2',null,['Romanian Deadlift (Barbell)','Romanian Deadlift']],
    ['Bulgarian Split Squat (Dumbbell)','2x8 RIR 2 her bacak','cekis2-bulgarian-split-squat'],
    ...KADIR_ARMS_CMT]},
  // İtiş 2 4.1 (29.11.2026, Programlayıcı, kullanıcının isteğiyle): Smith incline eklendi, sıra değişti; kol kısmı Pazartesi'nin (ve Kadir'in) aynısı,
  // baş üstü triceps çıktı (alternatif olarak kalır). Incline, skullcrusher ve düz bar pushdown Pazartesi'dekilerden ayrı izlenir (kendi kimlikleri).
  {type:'İtiş 2',id:'variant-itis2-ev41-2026-11-29',name:'İtiş 2 4.1 · ev',entries:[
    ['Overhead Press (Smith Machine)','3x6-8 RIR 1','itis2-smith-omuz-press'],
    ['Single Arm Lateral Raise (Cable)','3x8-10 failure','itis2-tek-kol-kablo-lateral'],
    ['Incline Bench Press (Smith Machine)','2x6-8 RIR 1','itis2-smith-incline'],
    ['Low Cable Fly Crossovers','2x8-10 failure','itis2-alttan-kablo-fly'],
    ['Front Raise (Cable)','2x8-10 failure · tek kol, sırayla','itis2-kablo-front-raise'],
    ['Face Pull','2x8-10 failure','face-pull'],
    ['Shrug (Barbell)','2x7-8 failure','itis2-bar-shrug'],
    ['Skullcrusher (Barbell)','3x6-10 son set failure','itis2-ev-skullcrusher'],
    ['Triceps Rope Pushdown','3x6-8 failure','itis2-halat-pushdown'],
    ['Triceps Pushdown','3x6-8 failure','itis2-ev-duz-pushdown']]},
  // 5.0 · spor salonu (01.12.2026, bu oturumdan): ev kısıtı kalktı, normal salon. Sadece İtiş 1 güncellendi (kullanıcı hızlıca istedi).
  // Berkay'ın göğüs öncelikli Push A yapısı + Kadir'in skullcrusher'ı (triceps bloğunun 1/3'ü, diğer 2/3'ü İtiş 2'de duruyor, henüz değişmedi).
  // Hevy linki ve animasyon bilerek eklenmedi (kullanıcı istemedi). Çekiş 1/2, Bacak, İtiş 2 henüz güncellenmedi, eski (4.1 · ev) hali geçerli.
  {type:'İtiş 1',id:'variant-itis1-salon-2026-12-01',name:'İtiş 1 5.0 · spor salonu',entries:[
    ['Incline Dumbbell Press','3x6-8 RIR 1'],
    ['Bench Press','3x6-8 RIR 1 son set failure'],
    ['Cable Fly Crossovers','1x15 + 1x12 + 1x10 son set failure',null,['Cable Fly Crossovers','Cable Cross']],
    ['Shoulder Press (Machine)','2x6-8 RIR 1','itis1-makine-omuz-press'],
    ['Single Arm Lateral Raise (Cable)','2x10-12 RIR 1','itis1-tek-kol-kablo-lateral'],
    ['Skullcrusher (Barbell)','3x6-15 son set failure','itis2-ev-skullcrusher']]},
  // 5.1 · spor salonu (01.12.2026, aynı gün): Berkay'dan (WhatsApp) güncel tavsiye — ön omuz zaten 2 pres hareketinde (Incline DB + Bench)
  // çalışıyor, o yüzden ayrı ön omuz/lateral tek başına yetmez: "arka omuz + lateral" ikilisi, ağır kilo, 2-3 set. Diğer hareketler aynı
  // kimliklerle korundu (geçmiş kaybolmaz); sadece lateral satırı ikiye bölündü.
  {type:'İtiş 1',id:'variant-itis1-salon51-2026-12-01',name:'İtiş 1 5.1 · spor salonu',entries:[
    ['Incline Dumbbell Press','3x6-8 RIR 1'],
    ['Bench Press','3x6-8 RIR 1 son set failure'],
    ['Cable Fly Crossovers','1x15 + 1x12 + 1x10 son set failure',null,['Cable Fly Crossovers','Cable Cross']],
    ['Shoulder Press (Machine)','2x6-8 RIR 1','itis1-makine-omuz-press'],
    ['Rear Delt Reverse Fly (Machine)','3x8-10 RIR 1','itis1-makine-rear-delt'],
    ['Single Arm Lateral Raise (Cable)','3x8-10 RIR 1','itis1-tek-kol-kablo-lateral'],
    ['Skullcrusher (Barbell)','3x6-15 son set failure','itis2-ev-skullcrusher']]},
  // 5.2 · spor salonu (01.12.2026, aynı gün): kullanıcı netleştirdi — (1) Cable Crossover piramit DEĞİL, düz set; (2) omuzda 3 ayrı
  // hareket (press+rear delt+lateral) fazla geldi, İtiş 1 göğüs günü olduğu için Shoulder Press ÇIKARILDI (incline+bench zaten ön omuzu
  // yeterince çalıştırıyor, Berkay'ın WhatsApp'taki görüşüyle de uyumlu: "ön omzun zaten çalışıyo preslerde"). Lateral raise tek kol
  // kablodan çift kol dambıle döndü. Triceps'e Kadir'in kalan 2 hareketi de eklendi (düz bar + halat pushdown) — artık İtiş 1'de Kadir'in
  // 3 triceps hareketinin hepsi var; İtiş 2'deki aynı hareketler (rope+düz bar) şimdilik dokunulmadı, çakışırsa kullanıcı söyleyince bakılır.
  {type:'İtiş 1',id:'variant-itis1-salon52-2026-12-01',name:'İtiş 1 5.2 · spor salonu',entries:[
    ['Incline Dumbbell Press','3x6-8 RIR 1'],
    ['Bench Press','3x6-8 RIR 1 son set failure'],
    ['Cable Fly Crossovers','3x10-12 failure',null,['Cable Fly Crossovers','Cable Cross']],
    ['Rear Delt Reverse Fly (Machine)','3x8-10 RIR 1','itis1-makine-rear-delt'],
    ['Lateral Raise (Dumbbell)','3x8-10 RIR 1',null,['Lateral Raise (Dumbbell)','Lateral Raise']],
    ['Skullcrusher (Barbell)','3x6-15 son set failure','itis2-ev-skullcrusher'],
    ['Triceps Pushdown','3x6-7 failure'],
    ['Triceps Rope Pushdown','3x6-7 failure','itis1-halat-pushdown']]},
  // 5.3 · spor salonu (01.12.2026, aynı gün): kullanıcı netleştirdi — Cable Crossover (yukarıdan halat/kablo) ile Pec Deck/Chest Fly
  // (makineye oturup kolları önde birleştirme) farklı hareketler; ikisi de ayrı ayrı kalsın, Chest Fly (Machine) eklendi.
  {type:'İtiş 1',id:'variant-itis1-salon53-2026-12-01',name:'İtiş 1 5.3 · spor salonu',entries:[
    ['Incline Dumbbell Press','3x6-8 RIR 1'],
    ['Bench Press','3x6-8 RIR 1 son set failure'],
    ['Cable Fly Crossovers','3x10-12 failure',null,['Cable Fly Crossovers','Cable Cross']],
    ['Chest Fly (Machine)','2x10-12 failure','itis1-pec-deck'],
    ['Rear Delt Reverse Fly (Machine)','3x8-10 RIR 1','itis1-makine-rear-delt'],
    ['Lateral Raise (Dumbbell)','3x8-10 RIR 1',null,['Lateral Raise (Dumbbell)','Lateral Raise']],
    ['Skullcrusher (Barbell)','3x6-15 son set failure','itis2-ev-skullcrusher'],
    ['Triceps Pushdown','3x6-7 failure'],
    ['Triceps Rope Pushdown','3x6-7 failure','itis1-halat-pushdown']]},
  // 5.4 · spor salonu (01.12.2026, aynı gün): kullanıcı set sayılarını son haline getirdi — Incline/Bench/Lateral zaten 3 sette doğruydu
  // (dokunulmadı); Chest Fly (Machine) 2'den 3 sete çıktı; Cable Crossover 3'ten 2 sete indi; triceps hareketleri zaten 2-3 set
  // aralığındaydı (dokunulmadı). Incline Press'teki piramit/ısınma fikri kullanıcı tarafından geri çekildi, uygulanmadı.
  {type:'İtiş 1',id:'variant-itis1-salon54-2026-12-01',name:'İtiş 1 5.4 · spor salonu',entries:[
    ['Incline Dumbbell Press','3x6-8 RIR 1'],
    ['Bench Press','3x6-8 RIR 1 son set failure'],
    ['Cable Fly Crossovers','2x10-12 failure',null,['Cable Fly Crossovers','Cable Cross']],
    ['Chest Fly (Machine)','3x10-12 failure','itis1-pec-deck'],
    ['Rear Delt Reverse Fly (Machine)','3x8-10 RIR 1','itis1-makine-rear-delt'],
    ['Lateral Raise (Dumbbell)','3x8-10 RIR 1',null,['Lateral Raise (Dumbbell)','Lateral Raise']],
    ['Skullcrusher (Barbell)','3x6-15 son set failure','itis2-ev-skullcrusher'],
    ['Triceps Pushdown','3x6-7 failure'],
    ['Triceps Rope Pushdown','3x6-7 failure','itis1-halat-pushdown']]},
  // 5.0 · genel salon (01.12.2026, bu oturumdan): Çekiş 1 — sırt Kadir'den birebir (set sayıları değiştirilmedi), kol bloğu da Kadir'in
  // tam hacmi (KADIR_ARMS, hiç düşürülmedi — kullanıcının net isteği). "Chest-Supported Row (Machine)" geçici: kullanıcının salonunda
  // bu makine yoksa gerçek adını söyleyecek, o zaman isim/id güncellenir.
  {type:'Çekiş 1',id:'variant-cekis1-salon-2026-12-01',name:'Çekiş 1 5.0 · genel salon',entries:[
    ['Lat Pulldown (Cable)','4x7-10 failure',null,'Lat Pulldown (Cable)'],
    ['Chest-Supported Row (Machine)','3x7-8 failure','cekis1-chest-supported-row'],
    ['Seated Cable Row - V Grip (Cable)','3x7-8 failure',null,'Seated Cable Row - V Grip (Cable)'],
    ['Rope Straight Arm Pulldown','3x7-8 failure','cekis1-rope-straight-arm-pulldown'],
    ['Back Extension (Weighted)','2x10 RIR 1-2','cekis1-back-extension'],
    ...KADIR_ARMS]},
  // 5.0 · genel salon: Çekiş 2 — sırt Berkay'dan (farklı açı, Salı'yla çakışmıyor), kol bloğu Kadir'in aynısı (Cumartesi'ye özel kimliklerle,
  // KADIR_ARMS_CMT), bacak ÇIKARILDI (kullanıcı: Berkay/Kadir de haftada tek gün bacak yapıyor, biz de öyle yapalım — tek bacak günü Çarşamba).
  {type:'Çekiş 2',id:'variant-cekis2-salon-2026-12-01',name:'Çekiş 2 5.0 · genel salon',entries:[
    ['Bent Over Row (Barbell)','3x6-8 RIR 1',null,'Bent Over Row (Barbell)'],
    ['Lat Pulldown - Close Grip (Cable)','3x6-8 RIR 1','cekis2-dar-pulldown'],
    ['Face Pull','2x12-15 failure','face-pull'],
    ...KADIR_ARMS_CMT]},
  // 5.0 · genel salon: İtiş 2 — omuz öncelikli (Berkay'ın Push B yapısı: DB shoulder press + lateral raise machine ana hareketler,
  // göğüs ikincil), triceps Kadir'in İtiş bloğunun kalan 2/3'ü (rope pushdown + düz bar pushdown; skullcrusher Pazartesi'de).
  {type:'İtiş 2',id:'variant-itis2-salon-2026-12-01',name:'İtiş 2 5.0 · genel salon',entries:[
    ['Shoulder Press (Dumbbell)','3x6-8 RIR 1','itis2-dambil-omuz-press'],
    ['Lateral Raise (Machine)','3x8-10 failure','itis2-lateral-raise-machine'],
    ['Incline Dumbbell Press','2x6-8 RIR 1'],
    ['Low Cable Fly Crossovers','2x10-12 failure','itis2-alttan-kablo-fly'],
    ['Triceps Rope Pushdown','3x6-7 failure','itis2-halat-pushdown'],
    ['Triceps Pushdown','3x6-7 failure'],
    ['Front Raise (Cable)','2x8-10 failure · tek kol, sırayla','itis2-kablo-front-raise'],
    ['Shrug (Barbell)','2x7-8 failure','itis2-bar-shrug']]},
  // 3.0 · genel salon: Bacak — mevcut "2.0 · makineli" (bacak-programi.md, kullanıcının kendi onaylı programı) aynı kimliklerle korunur,
  // tek eklenen Hip Thrust (kullanıcı: "eklensin, farketmez" — RDL'nin yanına, posterior chain grubu birlikte).
  {type:'Bacak',id:'variant-bacak-salon-2026-12-01',name:'Bacak 3.0 · genel salon',entries:[
    ['Hack Squat','3x6-8 RIR 2','bacak-makineli-1'],
    ['Yatay Leg Press','3x10 RIR 1-2','bacak-makineli-2'],
    ['Oturarak Leg Curl','3x8-12 RIR 0-1 son set failure','bacak-makineli-3'],
    ['Smith RDL','3x8-10 RIR 2','bacak-makineli-4'],
    ['Hip Thrust (Smith Machine)','3x10-12 RIR 1','bacak-hip-thrust'],
    ['Leg Extension','3x10-12 RIR 0-1 son set failure','bacak-makineli-5'],
    ['Hip Adduction','2x12-15 RIR 0-1','bacak-makineli-6']]},
  // 5.1 (02.12.2026): kullanıcı Seated Incline Hammer Curl'ün 2. turunu çıkardı; sırt ve kalan kol hareketleri aynı kimliklerle.
  {type:'Çekiş 1',id:'variant-cekis1-salon51-2026-12-02',name:'Çekiş 1 5.1 · genel salon',entries:[
    ['Lat Pulldown (Cable)','4x7-10 failure',null,'Lat Pulldown (Cable)'],
    ['Chest-Supported Row (Machine)','3x7-8 failure','cekis1-chest-supported-row'],
    ['Seated Cable Row - V Grip (Cable)','3x7-8 failure',null,'Seated Cable Row - V Grip (Cable)'],
    ['Rope Straight Arm Pulldown','3x7-8 failure','cekis1-rope-straight-arm-pulldown'],
    ['Back Extension (Weighted)','2x10 RIR 1-2','cekis1-back-extension'],
    ...KADIR_ARMS.filter(([n])=>!n.endsWith('· 2. tur'))]},
  {type:'Çekiş 2',id:'variant-cekis2-salon51-2026-12-02',name:'Çekiş 2 5.1 · genel salon',entries:[
    ['Bent Over Row (Barbell)','3x6-8 RIR 1',null,'Bent Over Row (Barbell)'],
    ['Lat Pulldown - Close Grip (Cable)','3x6-8 RIR 1','cekis2-dar-pulldown'],
    ['Face Pull','2x12-15 failure','face-pull'],
    ...KADIR_ARMS_CMT.filter(([n])=>!n.endsWith('· 2. tur'))]},
  // 6.0 · genel salon (07.12.2026): kullanıcı salonu bir hafta gezip beş günü kendisi yazdı (TASLAK-5.4-genel-salon.md, kök klasörde).
  // Isınma setleri artık satır: "1x6-8 ısınma + 3x6-8" ilk satırın sağında "ısınma" yazar, kartta "1 set ısınma + 3 set" görünür.
  // Isınmanın tekrarı söylenmedi, çalışma setinin aralığı yazıldı. Aynı hareket iki günde varsa kimlik ortak olabilir: geçmiş her günde
  // o günün kaydını gösterir (historyFor). Çekiş 1 ve Çekiş 2 aynı liste; kol kimlikleri Cumartesi'ye ayrı (eski Cumartesi geçmişi sürer).
  ...(()=>{
    const cekis=[
      ['Lat Pulldown (Cable)','4x7-10 failure',null,'Lat Pulldown (Cable)'],
      ['Chest-Supported Row (Machine)','3x7-8 failure','cekis1-chest-supported-row'],
      ['Seated Cable Row - V Grip (Cable)','3x7-8 failure',null,'Seated Cable Row - V Grip (Cable)'],
      ['Rope Straight Arm Pulldown','3x7-8 failure','cekis1-rope-straight-arm-pulldown'],
      ['Back Extension (Weighted)','2x10 RIR 1-2','cekis1-back-extension'],
      ['Seated Incline Hammer Curl (Dumbbell)','3x6-10 failure','cekis1-incline-hammer'],
      ['Seated Incline Curl (Dumbbell)','3x6-8 failure · bilek döndürerek','cekis1-incline-curl'],
      ['EZ Bar Biceps Curl','3x7-8 failure','cekis1-ez-bar-curl'],
      ['Reverse Curl (Cable)','4x7-8 failure','cekis1-reverse-curl'],
      ['Behind the Back Wrist Curl (Barbell)','3x8-10 failure','cekis1-bar-arkadan-bilek-curl'],
      ['Behind the Back Reverse Wrist Curl (Cable)','3x8-10 failure · ters tutuş','cekis1-arkadan-ters-bilek-curl']];
    const arms=new Set(['cekis1-incline-hammer','cekis1-incline-curl','cekis1-ez-bar-curl','cekis1-reverse-curl','cekis1-bar-arkadan-bilek-curl','cekis1-arkadan-ters-bilek-curl']);
    return [
      {type:'İtiş 1',id:'variant-itis1-salon60-2026-12-07',name:'İtiş 1 6.0 · genel salon',entries:[
        ['Bench Press','1x6-8 ısınma + 3x6-8'],
        ['Incline Dumbbell Press','1x6-8 ısınma + 3x6-8'],
        ['Cable Fly Crossovers','1x10-12 ısınma + 2x10-12 tükeniş',null,['Cable Fly Crossovers','Cable Cross']],
        ['Lateral Raise (Dumbbell)','3x8-10',null,['Lateral Raise (Dumbbell)','Lateral Raise']],
        ['Face Pull','3x12-15','face-pull'],
        ['Shrug (Dumbbell)','3x7-8','dambil-shrug'],
        ['Skullcrusher (Barbell)','3x6-15 son set failure','itis2-ev-skullcrusher'],
        ['Triceps Pushdown','3x6-7 failure'],
        ['Triceps Rope Pushdown','3x6-7 failure','itis1-halat-pushdown'],
        ['Knee Raise Parallel Bars','3x10-15','karin-knee-raise']]},
      {type:'Çekiş 1',id:'variant-cekis1-salon60-2026-12-07',name:'Çekiş 1 6.0 · genel salon',entries:cekis},
      {type:'Bacak',id:'variant-bacak-salon60-2026-12-07',name:'Bacak 6.0 · genel salon',entries:[
        ['Squat (Barbell)','2x6-8 ısınma + 3x6-8','bacak-bar-squat'],
        ['Yatay Leg Press','1x8-10 ısınma + 3x8-10','bacak-makineli-2'],
        ['Oturarak Leg Curl','1x8-12 ısınma + 3x8-12','bacak-makineli-3'],
        ['Leg Extension','1x10-12 ısınma + 3x10-12','bacak-makineli-5'],
        ['Hip Adduction (Cable)','2x12-15 RIR 0-1','bacak-kablo-hip-adduction']]},
      {type:'İtiş 2',id:'variant-itis2-salon60-2026-12-07',name:'İtiş 2 6.0 · genel salon',entries:[
        ['Shoulder Press (Machine)','1x6-8 ısınma + 3x6-8','itis1-makine-omuz-press'],
        ['Lateral Raise (Machine)','3x8-10','itis2-lateral-raise-machine'],
        ['Front Raise (Dumbbell)','3x6-8','itis2-dambil-front-raise'],
        ['Rear Delt Reverse Fly (Cable)','3x6-8','itis2-kablo-rear-delt'],
        ['Shrug (Dumbbell)','3x7-8','dambil-shrug'],
        ['Incline Dumbbell Press','3x6-8'],
        ['Low Cable Fly Crossovers','3x10-12','itis2-alttan-kablo-fly'],
        ['Skullcrusher (Barbell)','3x6-15 son set failure','itis2-ev-skullcrusher'],
        ['Triceps Pushdown','3x6-7 failure'],
        ['Triceps Rope Pushdown','3x6-7 failure','itis2-halat-pushdown'],
        ['Knee Raise Parallel Bars','3x10-15','karin-knee-raise']]},
      {type:'Çekiş 2',id:'variant-cekis2-salon60-2026-12-07',name:'Çekiş 2 6.0 · genel salon',
        entries:cekis.map(([n,t,id,same])=>[n,t,id && arms.has(id)?id.replace('cekis1-','cekis2-ev-'):id,same])}];
  })()
];
// Kısa süre yayında kalıp yerini yenisine bırakan sürümler: bir kere kaldırılır (yerine geleni aynı gün ekleniyor).
const SUPERSEDED_VARIANTS=new Set(['variant-cekis2-makinesiz-2026-11-28','variant-cekis1-makinesiz-2026-11-28',
  'variant-itis2-makinesiz-2026-11-28','variant-cekis1-makinesiz-v2-2026-11-28','variant-cekis2-makinesiz-v2-2026-11-28',
  'variant-cekis1-ev41-2026-11-29']);
const TARGET_PATCHES=[['İtiş 2','variant-itis2-ev-2026-11-29','Front Raise (Cable)','2x8-10 failure','2x8-10 failure · tek kol, sırayla'],
  // 29.11.2026: 4.1'de pushdown'lar Kadir gibi 3'er set (Programlayıcı, kullanıcının isteğiyle).
  ...['variant-itis1-ev41-2026-11-29','variant-itis2-ev41-2026-11-29'].flatMap(vid=>['Triceps Rope Pushdown','Triceps Pushdown'].map(n=>[vid.includes('itis1')?'İtiş 1':'İtiş 2',vid,n,'2x6-8 failure','3x6-8 failure']))];
function knownExerciseId(type,name) {
  const key=targetName(name);
  const inProgram=[...(state.programs[type] || []),...Object.values(state.programs).flat()].find(e=>targetName(e.name)===key);
  if(inProgram)return inProgram.id;
  // Seçili program o an başka bir sürümse (ör. kaldırılan bir sürümün yerine 1.1'e dönüldüyse) sürüm listelerindeki aynı adlı hareketin kimliği kullanılır, en yeni sürüm önce.
  const libs=[state.variantLibraries?.[type],...Object.values(state.variantLibraries || {})].filter(Boolean);
  const inVariant=libs.flatMap(l=>[...(l.variants || [])].reverse().flatMap(v=>v.entries || [])).find(e=>targetName(e.name)===key);
  if(inVariant)return inVariant.id;
  return [...imported,...state.sessions].flatMap(r=>r.exercises || []).find(e=>targetName(e.name)===key)?.id;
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
  // 27.11.2026: makineli bacak programı (diyetisyen/plan/bacak-programi.md) bir kere eklenir ve varsayılan olur.
  const leg=state.variantLibraries.Bacak;
  if(leg && typeof SKIP_LEG_MIGRATION==='undefined' && !leg.variants.some(v=>v.id===MACHINE_LEG_ID)) {
    const entries=MACHINE_LEG.map(([name,target],i)=>entryIdentity('Bacak',{id:`bacak-makineli-${i+1}`,name,target,targetSets:parseTarget(target).totalSets}));
    leg.variants.push({id:MACHINE_LEG_ID,name:'Bacak 2.0 · makineli',source:sourceMetadata(),entries});
    leg.selectedId=MACHINE_LEG_ID;state.programs.Bacak=materialize(entries);programs=state.programs;changed.add('Bacak');
  }
  // 28.11.2026: makinesiz üst vücut sürümleri (diyetisyen/plan/itis-2-programi.md) bir kere eklenir ve varsayılan olur.
  if(typeof SKIP_LEG_MIGRATION==='undefined')for(const [type,lib] of Object.entries(state.variantLibraries)){
    if(!lib?.variants?.some(v=>SUPERSEDED_VARIANTS.has(v.id)))continue;
    lib.variants=lib.variants.filter(v=>!SUPERSEDED_VARIANTS.has(v.id));
    if(!lib.variants.some(v=>v.id===lib.selectedId) && lib.variants.length){lib.selectedId=lib.variants[0].id;state.programs[type]=materialize(lib.variants[0].entries);programs=state.programs;changed.add(type);}
  }
  for(const u of NO_MACHINE_UPDATES){
    const lib=state.variantLibraries[u.type];
    if(!lib || typeof SKIP_LEG_MIGRATION!=='undefined' || lib.variants.some(v=>v.id===u.id))continue;
    const entries=u.entries.map(([name,target,id,sameAs],i)=>entryIdentity(u.type,{id:id || [].concat(sameAs || name).map(n=>knownExerciseId(u.type,n)).find(Boolean) || `${u.id}-${i+1}`,name,target,targetSets:parseTarget(target).totalSets}));
    lib.variants.push({id:u.id,name:u.name,source:sourceMetadata(),entries});
    lib.selectedId=u.id;state.programs[u.type]=materialize(entries);programs=state.programs;changed.add(u.type);
  }
  // Önceden eklenmiş sürümlerde sadece hedefi değişenler: kimlik ve sıra aynı kalır; set sayısı yeni hedeften gelir, bugünkü taslak ona uyar.
  if(typeof SKIP_LEG_MIGRATION==='undefined')for(const [type,vid,name,from,to] of TARGET_PATCHES){
    const lib=state.variantLibraries[type], en=lib?.variants.find(v=>v.id===vid)?.entries.find(e=>e.name===name && e.target===from);
    if(!en)continue;
    const sets=parseTarget(to).totalSets;
    en.target=to;en.targetSets=sets;
    if(lib.selectedId===vid)for(const p of state.programs[type] || [])if(p.id===en.id && p.target===from){p.target=to;if(p.targetSets!==sets){p.targetSets=sets;changed.add(type);}}
  }
  // Gün gün ayrı izleme (29.11.2026): eklenmiş sürümde satırın kimliği bir kere değişir; program ve o günün açık taslakları da yeni kimliğe geçer.
  if(typeof SKIP_LEG_MIGRATION==='undefined')for(const [type,vid,from,to] of ID_PATCHES){
    const lib=state.variantLibraries[type], en=lib?.variants.find(v=>v.id===vid)?.entries.find(e=>e.id===from);
    if(!en)continue;
    en.id=to;
    if(lib.selectedId!==vid)continue;
    for(const p of state.programs[type] || [])if(p.id===from)p.id=to;
    for(const d of Object.values(state.drafts))if(d.typeGuess===type)for(const x of d.exercises)if(x.id===from)x.id=to;
    changed.add(type);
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
const HEVY_EXERCISE={'bench press':'79D0BB3A','incline dumbbell press':'07B38369','cable cross':'651F844C','overhead press':'059E835D','lateral raise':'422B08F1','rear delt':'D8281C62','triceps pushdown':'93A552C6','lat pulldown':'6A6C31A5','barbell row':'55E6546F','cable row':'0393F233','rope pullover':'9273BA17','pull up':'1B2B1E7C','barbell curl':'A5AC6449','dumbbell curl':'37FCC2BB','romanian deadlift':'72CFFAD5','rdl':'72CFFAD5','leg press':'0EB695C9','yatay leg press':'0EB695C9','leg press (yatay)':'0EB695C9','calf raise':'AA52E8D2','squat':'D04AC939','leg curl':'B8127AD1','leg extension':'75A4F6C4','hack squat':'1E42FD5F','seated leg curl':'11A123F3','leg curl (oturarak)':'11A123F3','oturarak leg curl':'11A123F3','smith rdl':'0B9B92BA','smith romanian deadlift':'0B9B92BA','romanian deadlift (smith)':'0B9B92BA','hip adduction':'8BEBFED6',
  // Makinesiz günler (28.11.2026). Kimlikler: Hevy'nin kendi listesi (github.com/hevyapp/hevy-gpt), 27.11'de Hevy kütüphanesinden alınan liste
  // ve Hevy API'sinden üretilmiş açık kaynak eşleme (DuarteSantos8/openGym hevy-id-map.js; bilinen 6 kimlikle çapraz kontrol edildi).
  'overhead press (barbell)':'7B8D84E8','shoulder press (dumbbell)':'878CD1D0','bench press (dumbbell)':'3601968B','cable row (v-bar)':'0393F233',
  'romanian deadlift (barbell)':'2B4B7310','bulgarian split squat (dumbbell)':'B5D3A742','bulgarian split squat':'B5D3A742','rope straight arm pulldown':'9273BA17',
  'rear delt reverse fly (dumbbell)':'E5988A0A','rear delt reverse fly (cable)':'C315DC2A','lat pulldown - close grip':'4E5257DE','lat pulldown - close grip (cable)':'4E5257DE',
  'low cable fly crossovers':'293483AD','overhead triceps extension (cable)':'B5EFBF9C','single arm lat pulldown':'2EE45F81','ez bar curl':'01A35BF9','ez bar biceps curl':'01A35BF9',
  // Kadir'in kol hareketleri; kimlikler Kadir'in Hevy rutinindekiyle aynı (diyetisyen/bilgi-bankasi/hareketler/ham/hevy-katalog-ve-rutinler.json).
  // Hevy'de kablo bilek curl yok: Kadir ikisini de Behind the Back Wrist Curl (Barbell) diye giriyor, ters tutuşa not düşüyor.
  'seated incline hammer curl (dumbbell)':'C01F58D1','seated incline hammer curl (dumbbell) · 2. tur':'C01F58D1','reverse curl (cable)':'9F48F858',
  'behind the back wrist curl (cable)':'DDB29047','behind the back wrist curl (barbell)':'DDB29047','behind the back reverse wrist curl (cable)':'DDB29047',
  'skullcrusher (barbell)':'875F585F','triceps rope pushdown':'94B7239B',
  // 3.0 (Hypertrophy Max). Yeni kimlikler openGym eşlemesinden; bilinen 5 kimlikle (incline bar, oturarak bar press, face pull, lateral, cable fly) çapraz kontrol edildi.
  'lateral raise (dumbbell)':'422B08F1','lat pulldown (cable)':'6A6C31A5','seated cable row - v grip (cable)':'0393F233','incline bench press (barbell)':'50DFDFAB',
  'seated overhead press (barbell)':'91AF29E0','face pull':'BE640BA0','cable fly crossovers':'651F844C','chest supported incline row (dumbbell)':'914F3A96',
  'single arm lateral raise (cable)':'DE68C825','front raise (cable)':'DBB91A3C','shrug (barbell)':'0B841777','bicep curl (cable)':'ADA8623C',
  // 5.x · salon (01.12.2026): hevy-kimlikleri.tsv'den (29.11, hevy.com düzenleyicisi). Chest-Supported Row geçici adı → Seated Row (Machine), kullanıcının makinesi teyit bekliyor.
  'chest fly (machine)':'78683336','rear delt reverse fly (machine)':'D8281C62','chest-supported row (machine)':'1DF4A847','back extension (weighted)':'091737FA',
  'bent over row (barbell)':'55E6546F','lateral raise (machine)':'D5D0354D','hip thrust (smith machine)':'291ABA92','preacher curl (machine)':'1E9A6B8E',
  // 6.0 · genel salon (07.12.2026, hevy-kimlikleri.tsv). Makine omuz press → Hevy'de "Seated Shoulder Press (Machine)".
  'knee raise parallel bars':'98237BA2','seated incline curl (dumbbell)':'8BAB2735','squat (barbell)':'D04AC939','shoulder press (machine)':'9237BAD1'};
// data/hareket/<kimlik>-0/1.jpg dosyası olan kimlikler; Flow görseli olmayan her harekette (her gün) gösterilir.
const HAREKET_FOTO=new Set(['0393F233','059E835D','07B38369','0B9B92BA','0EB695C9','11A123F3','1B2B1E7C','1E42FD5F','37FCC2BB','422B08F1','55E6546F','651F844C','6A6C31A5','72CFFAD5','75A4F6C4','79D0BB3A','8BEBFED6','9273BA17','93A552C6','A5AC6449','AA52E8D2','B8127AD1','D04AC939','D8281C62',
  '78683336','1DF4A847','091737FA','878CD1D0','D5D0354D','291ABA92','1E9A6B8E',
  // 07.12.2026 (6.0 · genel salon ve alternatifler): free-exercise-db'den en yakın hareketin pozları; bazıları yakın eşdeğer (ör. tek bacak leg press → leg press).
  'ABEC557F','22578A94','8293E554','C315DC2A','98237BA2','8BAB2735','9237BAD1','046E25A2','112FC6B7','12017185','2EE45F81','32C4D4A2',
  '36E8F14E','3765684D','3FD83744','4F942934','552AB030','629AE73D','68F8A292','6B4C797E','7E3BC8B6','8B5BED30','9202CC23','9264ADA1',
  '9372FFAA','ADA8623C','B567DD46','B582299E','B5EFBF9C','BE289E45','C7973E0E','D0C4A899','D3E2AB55','D8460FA6','F1D60854','FAB6EB2F',
  '08590920','95F2E076','FFABC123','914F3A96','D2387AB1','50DFDFAB','BD86EFD5','0B841777','A05C064D','DBB91A3C','DDCC3821','3601968B','DCFF3E9F','BD5935CF','4F5866F8']);
// Gün → Hevy rutin bağlantısı (hevy.com/routine/<kod>); telefonda Hevy uygulamasını açar. Rutini olmayan günde bağlantı görünmez.
const HEVY_ROUTINE={'Çekiş 1':'ebrUfrwpr0Y','Çekiş 2':'ebrUfrwpr0Y'};
// İngilizce adlarda Türkçe küçük harf (I→ı) eşleşmeyi bozmasın diye ayrı anahtar.
const hevyKey = name => String(name || '').trim().replace(/\s+/g,' ').toLowerCase().replace(/̇/g,'').replace(/ı/g,'i');
const hevyId = name => HEVY_EXERCISE[hevyKey(name)] || '';
// ---- Alternatifler ve ekipman merdiveni (29.11.2026) ----
// Kullanıcı: programdaki harekete "onun yerine yapılabilecek serbest ağırlık ve makine (Smith, kablo) türevlerini gösteren minik bir tuş"
// ("neredeyse hiç kullanmayacağım ama programın içinde olsun"). Her alternatifin Hevy bağlantısı olur; adı HEVY_EXERCISE'te olmalı.
// Kimlikler openGym hevy-id-map.js eşlemesinden (29.11.2026); iki kimliği olan belirsiz adlar alınmadı.
// Evdeki ekipman (01-spor/analiz/2026-11-29-program-4.0-gorev.md): dambıl tek el 15 kg, hazır düz/Z bar 10-50 kg (10'ar),
// plakalı bar 20-90 kg (10'ar), Smith ~100 kg, çift kablo (sınırı bilinmiyor), ayarlı bench. Rack yok, serbest bar squat yazılmaz.
// 3.0 listesi Spor Takipçisi'nin geçici listesi; 4.0'da Programlayıcı'nın alternatifleri ve merdiveni bunun yerine geçer.
Object.entries({'bench press (smith machine)':'0FBF7195','bench press (barbell)':'79D0BB3A','floor press (barbell)':'D53F2886',
  'incline bench press (smith machine)':'3A6FA3D1','incline bench press (dumbbell)':'07B38369','overhead press (smith machine)':'B09A1304',
  'arnold press (dumbbell)':'A69FF221','lateral raise (cable)':'BE289E45','seated lateral raise (dumbbell)':'9372FFAA','skullcrusher (dumbbell)':'68F8A292',
  'jm press (barbell)':'74103F24','reverse grip triceps pushdown':'8B5BED30','single arm triceps pushdown (cable)':'552AB030','front raise (barbell)':'BD86EFD5',
  'reverse fly single arm (cable)':'9264ADA1','chest fly (dumbbell)':'12017185','incline chest fly (dumbbell)':'D3E2AB55','shrug (smith machine)':'742E5BD5',
  'shrug (dumbbell)':'ABEC557F','shrug (cable)':'FFABC123','triceps kickback (cable)':'EC3B69A3','triceps extension (dumbbell)':'3765684D',
  'single arm tricep extension (dumbbell)':'8347DFD1','triceps extension (barbell)':'2F8D3067','reverse grip lat pulldown (cable)':'046E25A2',
  'bent over row (barbell)':'55E6546F','bent over row (smith machine)':'EB813C91','single arm cable row':'D0C4A899','seated cable row - bar grip':'F1D60854',
  'hammer curl (dumbbell)':'7E3BC8B6','cross body hammer curl':'32C4D4A2','spider curl (barbell)':'2348AB72','reverse curl (barbell)':'112FC6B7',
  'reverse curl (dumbbell)':'B567DD46','seated wrist curl (barbell)':'95F2E076','seated palms up wrist curl':'1006DF48','romanian deadlift (smith machine)':'0B9B92BA',
  'romanian deadlift (dumbbell)':'72CFFAD5','cable pull through':'8C331CD8','single arm curl (cable)':'B33B526E','bicep curl (dumbbell)':'37FCC2BB',
  'reverse wrist curl (dumbbell)':'D8460FA6','seated wrist extension (barbell)':'9202CC23','split squat (dumbbell)':'20C1A3CB','squat (smith machine)':'DDCC3821',
  'reverse lunge (dumbbell)':'FFDA283B','pendulum squat (machine)':'30E293E3','leg press (machine)':'C7973E0E','single leg press (machine)':'3FD83744',
  'lying leg curl (machine)':'B8127AD1','single leg extensions':'629AE73D','hip adduction (cable)':'22578A94',
  // 4.0 · ev (Programlayıcı, 29.11.2026). Hammer Curl (Cable): Hevy'nin kendi listesi (hevy-gpt).
  'cable crunch':'23A48484','floor press (dumbbell)':'756EE329','single arm landmine press (barbell)':'1837BA23','seated chest flys (cable)':'6B4C797E',
  'crunch (weighted)':'D928C232','reverse crunch':'7952B5CD','pendlay row (barbell)':'018ADC12','seated cable row - bar wide grip':'C3BCABB3','dumbbell row':'F1E57334',
  'hammer curl (cable)':'36E8F14E','preacher curl (barbell)':'4F942934','preacher curl (dumbbell)':'FAB6EB2F','chest supported reverse fly (dumbbell)':'B582299E',
  'hip thrust (smith machine)':'291ABA92','seated overhead press (dumbbell)':'9930DF71',
  // Kadir'in Hevy rutininden (diyetisyen/bilgi-bankasi/hareketler/ham/hevy-katalog-ve-rutinler.json).
  'front raise (dumbbell)':'8293E554'}).forEach(([k,v])=>{if(!HEVY_EXERCISE[k])HEVY_EXERCISE[k]=v;});
// Programlayıcı'nın kilo artırma kuralının kısa hâli (diyetisyen/plan/haftalik-program-5-gun.md, 4.0).
const ALT_RULE='Kilo artırma: Bütün setlerde üst tekrar 2 ayrı haftada tutunca bir kademe artır, yeni kiloda alt tekrardan başla. Sonraki kilo yoksa önce tempo (3 sn indir, altta 1 sn bekle), sonra merdivende bir sonraki ekipman. İki seansta da bir set alt tekrarın altında kaldıysa bir kademe azalt. Alternatifle yapılan seans bu hesaba girmez.';
const alt=(ad,ekipman,ne)=>({ad,ekipman,ne});
// 3.0 listeleri (Spor Takipçisi'nin yazdığı, 29.11.2026). 3.0 sürümü seçilirse görünür; aynı adlı 4.0 listeleri aşağıda bunların yerine geçer.
const EX_ALT={
  // İtiş 1
  'bench press (dumbbell)':{alternatifler:[alt('Bench Press (Smith Machine)','Smith','15 kg dambıl yetmezse; tek başına tükenişte en güvenlisi'),alt('Bench Press (Barbell)','Plakalı bar','Smith doluysa; 20-90 kg, tükenişe yalnız gitme'),alt('Floor Press (Barbell)','Plakalı bar','Bar var ama durdurucu yoksa: yerde, düşme riski yok')],
    merdiven:['Dambıl: tek el 15 kg\'a kadar','15 kg\'da aralığın üstü 2 hafta kusursuz → Smith bench press','Smith doluysa → plakalı bar bench (20-90 kg)']},
  'incline bench press (barbell)':{alternatifler:[alt('Incline Bench Press (Smith Machine)','Smith','Son set tükenişse: durdurucu güvenliği'),alt('Incline Bench Press (Dumbbell)','Dambıl','Bar meşgulse; tek el 15 kg sınır')],
    merdiven:['Hazır bar 10-50 kg ya da plakalı bar 20-90 kg','Tek başına tükenişe gidiyorsan → Smith incline']},
  'shoulder press (dumbbell)':{alternatifler:[alt('Overhead Press (Smith Machine)','Smith','15 kg dambıl yetmezse'),alt('Seated Overhead Press (Barbell)','Hazır bar','Smith doluysa; 10-50 kg'),alt('Arnold Press (Dumbbell)','Dambıl','15 kg\'da kalıp zorluğu artırmak için')],
    merdiven:['Dambıl: tek el 15 kg\'a kadar','15 kg\'da aralığın üstü 2 hafta kusursuz → Smith omuz press','Smith doluysa → oturarak bar press (hazır bar)']},
  'lateral raise (dumbbell)':{alternatifler:[alt('Single Arm Lateral Raise (Cable)','Kablo','Hareket boyunca sabit gerilim'),alt('Lateral Raise (Cable)','Kablo','İki kol aynı anda'),alt('Seated Lateral Raise (Dumbbell)','Dambıl','Gövde sallanıyorsa oturarak')],
    merdiven:['Dambıl 15 kg\'a kadar yeter','Ara kilo yoksa önce tekrar, sonra tek kol kablo lateral']},
  'skullcrusher (barbell)':{alternatifler:[alt('Skullcrusher (Dumbbell)','Dambıl','Dirsek rahatsızsa ya da Z bar meşgulse'),alt('Overhead Triceps Extension (Cable)','Kablo','Dirsekte batma olursa'),alt('JM Press (Barbell)','Hazır bar','Daha ağır yüklemek için')],
    merdiven:['Z bar 10-50 kg (10\'ar)','10 kg atlama büyükse önce tekrar artır, sonra tek dambıl']},
  'triceps pushdown':{alternatifler:[alt('Triceps Rope Pushdown','Kablo, halat','Halatla, aşağıda bilekleri aç'),alt('Reverse Grip Triceps Pushdown','Kablo, düz bar','Ters tutuş'),alt('Single Arm Triceps Pushdown (Cable)','Kablo','Kablo ağırlığı biterse: tek kol')],
    merdiven:['Kablo (sınırı bilinmiyor)','Ağırlık biterse → tek kol pushdown']},
  // İtiş 2
  'seated overhead press (barbell)':{alternatifler:[alt('Overhead Press (Smith Machine)','Smith','Son set tükenişse güvenli'),alt('Shoulder Press (Dumbbell)','Dambıl','Bar meşgulse; tek el 15 kg sınır'),alt('Overhead Press (Barbell)','Hazır bar','Ayakta')],
    merdiven:['Hazır bar 10-50 kg','50 kg yetmezse → plakalı bar (20-90 kg) ya da Smith']},
  'single arm lateral raise (cable)':{alternatifler:[alt('Lateral Raise (Dumbbell)','Dambıl','Kablo doluysa; 15 kg yeter'),alt('Lateral Raise (Cable)','Kablo','İki kol aynı anda'),alt('Seated Lateral Raise (Dumbbell)','Dambıl','Gövde sallanıyorsa')],
    merdiven:['Kablo','Kablo meşgulse → dambıl lateral']},
  'front raise (cable)':{alternatifler:[alt('Front Raise (Barbell)','Hazır bar','Kablo doluysa; en hafif bar 10 kg')],
    merdiven:['Kablo','Kablo meşgulse → bar ile front raise']},
  'face pull':{alternatifler:[alt('Rear Delt Reverse Fly (Cable)','Kablo','Halat yoksa çapraz kablo'),alt('Rear Delt Reverse Fly (Dumbbell)','Dambıl','Kablo doluysa'),alt('Reverse Fly Single Arm (Cable)','Kablo','Tek kol, sol-sağ farkı varsa')],
    merdiven:['Kablo, halat','Kablo meşgulse → dambıl rear delt fly']},
  'cable fly crossovers':{alternatifler:[alt('Low Cable Fly Crossovers','Kablo','Aşağıdan yukarı: üst göğüs'),alt('Chest Fly (Dumbbell)','Dambıl','Kablo doluysa; 15 kg yeter'),alt('Incline Chest Fly (Dumbbell)','Dambıl, bench 30°','Kablo doluysa, üst göğüs')],
    merdiven:['Kablo','Kablo meşgulse → dambıl fly']},
  'shrug (barbell)':{alternatifler:[alt('Shrug (Smith Machine)','Smith','Bar 90 kg\'ı da geçince (~100 kg)'),alt('Shrug (Dumbbell)','Dambıl','Bar meşgulse; 15 kg az kalır'),alt('Shrug (Cable)','Kablo','Kablo boşsa')],
    merdiven:['Hazır bar 10-50 kg','50 yetmezse → plakalı bar (20-90 kg)','90 da yetmezse → Smith shrug']},
  'triceps rope pushdown':{alternatifler:[alt('Triceps Pushdown','Kablo, düz bar','Halat yoksa'),alt('Single Arm Triceps Pushdown (Cable)','Kablo','Ağırlık biterse'),alt('Triceps Kickback (Cable)','Kablo','Dirsek rahatsızsa')],
    merdiven:['Kablo (sınırı bilinmiyor)','Ağırlık biterse → tek kol pushdown']},
  'overhead triceps extension (cable)':{alternatifler:[alt('Triceps Extension (Dumbbell)','Dambıl','Kablo doluysa: tek dambıl iki elle'),alt('Single Arm Tricep Extension (Dumbbell)','Dambıl','Tek kol'),alt('Triceps Extension (Barbell)','Z bar','Kablo doluysa, daha ağır')],
    merdiven:['Kablo','Kablo meşgulse → baş üstü dambıl (15 kg); yetmezse Z bar']},
  // Çekiş 1
  'lat pulldown (cable)':{alternatifler:[alt('Lat Pulldown - Close Grip (Cable)','Kablo, V bar','Dar tutuş'),alt('Reverse Grip Lat Pulldown (Cable)','Kablo, düz bar','Ters tutuş: biraz pazı da'),alt('Single Arm Lat Pulldown','Kablo','Ağırlık biterse: tek kol')],
    merdiven:['Kablo (sınırı bilinmiyor)','Ağırlık biterse → tek kol pulldown']},
  'chest supported incline row (dumbbell)':{alternatifler:[alt('Bent Over Row (Barbell)','Plakalı bar','15 kg dambıl yetmezse'),alt('Bent Over Row (Smith Machine)','Smith','Bel yoruluyorsa sabit yol'),alt('Single Arm Cable Row','Kablo','Bar ve Smith doluysa')],
    merdiven:['Dambıl: tek el 15 kg\'a kadar','15 kg\'da aralığın üstü 2 hafta kusursuz → bar row (hazır bar 10-50, plakalı 20-90)','Bel yoruluyorsa → Smith row']},
  'seated cable row - v grip (cable)':{alternatifler:[alt('Seated Cable Row - Bar Grip','Kablo, düz bar','V bar yoksa'),alt('Single Arm Cable Row','Kablo','Ağırlık biterse: tek kol'),alt('Bent Over Row (Barbell)','Plakalı bar','Kablo doluysa')],
    merdiven:['Kablo','Ağırlık biterse → tek kol kablo row']},
  'seated incline hammer curl (dumbbell)':{alternatifler:[alt('Hammer Curl (Dumbbell)','Dambıl','Bench meşgulse: ayakta'),alt('Cross Body Hammer Curl','Dambıl','Çapraz: brakialis')],
    merdiven:['Dambıl 15 kg\'a kadar yeter']},
  'ez bar biceps curl':{alternatifler:[alt('Bicep Curl (Cable)','Kablo','Z bar meşgulse'),alt('Spider Curl (Barbell)','Z bar, bench 45°','Gövde sallanıyorsa: göğüs bench\'te'),alt('Bicep Curl (Dumbbell)','Dambıl','Bilek rahatsızsa')],
    merdiven:['Z bar 10-50 kg (10\'ar)','10 kg atlama büyükse → önce tekrar, sonra kablo curl']},
  'reverse curl (cable)':{alternatifler:[alt('Reverse Curl (Barbell)','Z bar','Kablo doluysa'),alt('Reverse Curl (Dumbbell)','Dambıl','Bilek rahatsızsa')],
    merdiven:['Kablo','Kablo meşgulse → Z bar ile reverse curl']},
  'behind the back wrist curl (cable)':{alternatifler:[alt('Behind the Back Wrist Curl (Barbell)','Hazır bar','Kablo doluysa'),alt('Seated Wrist Curl (Barbell)','Hazır bar','Oturarak, önkol dizde'),alt('Seated Palms Up Wrist Curl','Dambıl','Tek kol')],
    merdiven:['Kablo','Kablo meşgulse → arkadan bar ile']},
  // Çekiş 2
  'lat pulldown - close grip (cable)':{alternatifler:[alt('Lat Pulldown (Cable)','Kablo, düz bar','V bar yoksa geniş tutuş'),alt('Reverse Grip Lat Pulldown (Cable)','Kablo, düz bar','Ters tutuş'),alt('Single Arm Lat Pulldown','Kablo','Ağırlık biterse: tek kol')],
    merdiven:['Kablo (sınırı bilinmiyor)','Ağırlık biterse → tek kol pulldown']},
  'romanian deadlift (barbell)':{alternatifler:[alt('Romanian Deadlift (Smith Machine)','Smith','90 kg yetmezse ya da sabit yol istersen'),alt('Romanian Deadlift (Dumbbell)','Dambıl','Bar meşgulse; 15 kg hafif, tempo ile'),alt('Cable Pull Through','Kablo, halat','Bel yorgunsa')],
    merdiven:['Hazır bar 10-50 kg','50 yetmezse → plakalı bar (20-90 kg)','90 da yetmezse → Smith RDL']},
  'bicep curl (cable)':{alternatifler:[alt('EZ Bar Biceps Curl','Z bar','Kablo doluysa'),alt('Single Arm Curl (Cable)','Kablo','Tek kol'),alt('Bicep Curl (Dumbbell)','Dambıl','Kablo doluysa')],
    merdiven:['Kablo','Kablo meşgulse → Z bar curl']},
  'behind the back reverse wrist curl (cable)':{alternatifler:[alt('Reverse Wrist Curl (Dumbbell)','Dambıl','Kablo doluysa'),alt('Seated Wrist Extension (Barbell)','Hazır bar','Oturarak, önkol dizde')],
    merdiven:['Kablo','Kablo meşgulse → dambıl ters bilek curl']},
  'bulgarian split squat (dumbbell)':{alternatifler:[alt('Split Squat (Dumbbell)','Dambıl','Denge zorsa: arka ayak yerde'),alt('Squat (Smith Machine)','Smith','15 kg dambıl hafif kalırsa'),alt('Reverse Lunge (Dumbbell)','Dambıl','Bench meşgulse')],
    merdiven:['Dambıl: tek el 15 kg (toplam 30)','15 kg\'da aralığın üstü 2 hafta kusursuz → önce tempo (3 sn indir), sonra Smith squat']},
  // Bacak (salon, makineli; program değişmez, sadece makine doluysa)
  'hack squat':{alternatifler:[alt('Squat (Smith Machine)','Smith','Hack squat doluysa'),alt('Pendulum Squat (Machine)','Makine','Salonda varsa')]},
  'yatay leg press':{alternatifler:[alt('Leg Press (Machine)','Makine (45°)','Yatay doluysa'),alt('Single Leg Press (Machine)','Makine','Sol-sağ farkı varsa')]},
  'oturarak leg curl':{alternatifler:[alt('Lying Leg Curl (Machine)','Makine','Oturarak doluysa')]},
  'smith rdl':{alternatifler:[alt('Romanian Deadlift (Barbell)','Bar','Smith doluysa'),alt('Romanian Deadlift (Dumbbell)','Dambıl','Bar da doluysa')]},
  'leg extension':{alternatifler:[alt('Single Leg Extensions','Makine','Sol-sağ farkı varsa')]},
  'hip adduction':{alternatifler:[alt('Hip Adduction (Cable)','Kablo, ayak bileği aparatı','Makine doluysa')]}
};
// 4.0 · ev, son hâli (Programlayıcı: diyetisyen/plan/haftalik-program-5-gun.md "Alternatifler ve merdiven", 29.11.2026). Aynı adlı 3.0 listelerinin yerine geçer.
// Front Raise (Dumbbell) kimliği Kadir'in Hevy rutininden. Plate Front Raise DBF9273A: Hevy'nin kendi listesinden (Hevy bağlantısı sohbeti, 29.11;
// 01-spor/veri-aktarimi/hevy-kimlikleri.tsv). Uygulamadaki bütün kimlikler o listeyle karşılaştırıldı, hepsi doğru.
HEVY_EXERCISE['plate front raise']='DBF9273A';
Object.assign(EX_ALT,{
  // İtiş 1
  'bench press (smith machine)':{alternatifler:[alt('Floor Press (Barbell)','Plakalı bar','Smith dolu ya da bozuk (sehpasız bar bench güvenli değil)'),alt('Bench Press (Dumbbell)','Dambıl','Deload haftası ya da ısınma; 15 kg yetmez'),alt('Floor Press (Dumbbell)','Dambıl','Omuz hassasken')],
    merdiven:['Smith zaten en üst basamak','Önce tekrar artır, sonra +plaka','Plaka bitince ya da kademe büyükse tempo']},
  'incline bench press (smith machine)':{alternatifler:[alt('Incline Bench Press (Dumbbell)','Dambıl, bench 15-30°','Smith dolu; 15 kg ile tempo'),alt('Bench Press (Smith Machine)','Smith, düz bench','Bench açısı ayarlanamıyorsa'),alt('Single Arm Landmine Press (Barbell)','Plakalı bar, köşe','Smith yok, bar bir köşeye dayanabiliyorsa')],
    merdiven:['Dambıl 15 kg yetmediği için Smith\'ten başlar','Tekrar → +plaka → tempo']},
  'cable fly crossovers':{alternatifler:[alt('Seated Chest Flys (Cable)','Kablo, bench','Ayakta denge bozuluyorsa'),alt('Chest Fly (Dumbbell)','Dambıl','Değişiklik için; 15 kg fly için yeter')],
    merdiven:['Kablo: pim pim artır','Tempo','Kablo sınırı dolarsa → dambıl fly']},
  'lateral raise (dumbbell)':{alternatifler:[alt('Lateral Raise (Cable)','Kablo','15 kg kusursuz olunca'),alt('Single Arm Lateral Raise (Cable)','Kablo','Tek tek daha temiz'),alt('Seated Lateral Raise (Dumbbell)','Dambıl','Savurma oluyorsa')],
    merdiven:['Dambıl','15 kg\'da tempo','Sonra kablo']},
  'skullcrusher (barbell)':{alternatifler:[alt('Skullcrusher (Dumbbell)','Dambıl, bench','Z bar kademesi çok büyük ya da dirsek rahatsız (tek dambıllı hâli)'),alt('Triceps Extension (Dumbbell)','Dambıl','Baş üstü, uzun baş'),alt('Overhead Triceps Extension (Cable)','Kablo, halat','Dirsek ağrırsa')],
    merdiven:['Z bar 20 → 30 → 40 → 50','Kademe büyük: önce 10 tekrar, sonra tempo']},
  'triceps pushdown':{alternatifler:[alt('Single Arm Triceps Pushdown (Cable)','Kablo','Değişiklik için'),alt('Reverse Grip Triceps Pushdown','Kablo, düz bar','Berkay\'ın hareketi; değişiklik istersen')],
    merdiven:['Kablo: pim pim artır','Tempo']},
  'cable crunch':{alternatifler:[alt('Crunch (Weighted)','Dambıl göğüste','Değişiklik için'),alt('Reverse Crunch','Ekipmansız','Bel rahatsızsa')],
    merdiven:['Kablo: pim pim artır','Tempo']},
  // Çekiş 1
  'lat pulldown (cable)':{alternatifler:[alt('Single Arm Lat Pulldown','Kablo','Değişiklik için; her kol bütün ağırlığı alır'),alt('Reverse Grip Lat Pulldown (Cable)','Kablo, düz bar','Omuz rahatsızsa'),alt('Rope Straight Arm Pulldown','Kablo, halat','Biceps çok yorgunsa, sadece kanat')],
    merdiven:['Kablo: pim pim artır','Tempo','Tek kol']},
  'bent over row (barbell)':{alternatifler:[alt('Bent Over Row (Smith Machine)','Smith','90 kg kusursuz ya da bel yoruluyor'),alt('Pendlay Row (Barbell)','Plakalı bar','Her tekrar yerden; bel için daha rahat'),alt('Seated Cable Row - Bar Wide Grip','Kablo, düz bar','Bel ağrısı varsa')],
    merdiven:['Dambıl 15 kg yetmez','Plakalı bar 40 → 90 (10\'ar)','90 kusursuz → Smith row']},
  // Çekiş 1 4.1: tek kol dambıl row (Programlayıcı).
  'dumbbell row':{alternatifler:[alt('Single Arm Cable Row','Kablo','15 kg tempoyla kusursuz olunca'),alt('Bent Over Row (Smith Machine)','Smith','Değişiklik için; iki kol birden')],
    merdiven:['Dambıl 12,5 → 15 → 15 kg\'da tempo → kablo']},
  'seated cable row - v grip (cable)':{alternatifler:[alt('Single Arm Cable Row','Kablo','Değişiklik için'),alt('Dumbbell Row','Dambıl, bench','Değişiklik için; 15 kg ile tempo'),alt('Seated Cable Row - Bar Grip','Kablo, düz bar','V bar yoksa')],
    merdiven:['Kablo: pim pim artır','Tempo','Tek kol']},
  'seated incline hammer curl (dumbbell)':{alternatifler:[alt('Hammer Curl (Dumbbell)','Dambıl','Bench dolu'),alt('Hammer Curl (Cable)','Kablo, halat','15 kg kusursuz olunca'),alt('Cross Body Hammer Curl','Dambıl','Değişiklik istersen')],
    merdiven:['Dambıl','15 kg\'da tempo','Sonra kablo']},
  'ez bar biceps curl':{alternatifler:[alt('Preacher Curl (Barbell)','Z bar, bench sırtı 45-60°','Kadir\'in preacher curl\'üne en yakın'),alt('Bicep Curl (Cable)','Kablo','Z bar kademesi büyük kalırsa (pim pim artar)'),alt('Preacher Curl (Dumbbell)','Dambıl, bench sırtı','Tek kol')],
    merdiven:['Z bar 20 → 30 → 40','Kademe büyük: önce tekrar, sonra tempo','Sonra kablo curl']},
  'reverse curl (cable)':{alternatifler:[alt('Reverse Curl (Barbell)','Z bar','Z bar ile'),alt('Reverse Curl (Dumbbell)','Dambıl','Değişiklik için')],
    merdiven:['Kablo: pim pim artır','Tempo']},
  'behind the back wrist curl (cable)':{alternatifler:[alt('Seated Wrist Curl (Barbell)','Hazır bar','Hazır bar 10-20 kg ile'),alt('Seated Palms Up Wrist Curl','Dambıl','Dambılla')],
    merdiven:['Kablo: pim pim artır','Tempo']},
  // İtiş 2
  'overhead press (smith machine)':{alternatifler:[alt('Seated Overhead Press (Dumbbell)','Dambıl, bench 75-90°','Smith dolu; 15 kg ile tempo'),alt('Arnold Press (Dumbbell)','Dambıl','15 kg\'ı daha zor yapmak için'),alt('Single Arm Landmine Press (Barbell)','Plakalı bar, köşe','Omuz hassasken')],
    merdiven:['Dambıl 15 kg yetmez → Smith','Tekrar → +plaka → tempo']},
  'single arm lateral raise (cable)':{alternatifler:[alt('Lateral Raise (Cable)','Kablo','İki kol aynı anda'),alt('Lateral Raise (Dumbbell)','Dambıl','Değişiklik için'),alt('Seated Lateral Raise (Dumbbell)','Dambıl','Savurma oluyorsa')],
    merdiven:['Kablo: pim pim artır','Tempo']},
  'front raise (cable)':{alternatifler:[alt('Front Raise (Dumbbell)','Dambıl','Kadir\'in orijinali; değişiklik için'),alt('Front Raise (Barbell)','Hazır bar','Hazır bar 10-20 kg'),alt('Plate Front Raise','Plaka','Plakayla')],
    merdiven:['Kablo: pim pim artır','Tempo']},
  'face pull':{alternatifler:[alt('Rear Delt Reverse Fly (Cable)','Kablo','Güray\'ın tercihi, savurmadan'),alt('Reverse Fly Single Arm (Cable)','Kablo','Tek tek'),alt('Chest Supported Reverse Fly (Dumbbell)','Dambıl, bench 30°','Değişiklik için')],
    merdiven:['Kablo: pim pim artır','Tempo']},
  'low cable fly crossovers':{alternatifler:[alt('Incline Chest Fly (Dumbbell)','Dambıl, bench 30°','Değişiklik için'),alt('Cable Fly Crossovers','Kablo','Makarayı ayarlamak istemezsen')],
    merdiven:['Kablo: pim pim artır','Tempo','Sonra dambıl']},
  'shrug (barbell)':{alternatifler:[alt('Shrug (Smith Machine)','Smith','90 kg kusursuz olunca'),alt('Shrug (Cable)','Kablo','Bel yorgunsa'),alt('Shrug (Dumbbell)','Dambıl','Sadece ısınma ya da tempo; 15 kg az')],
    merdiven:['Plakalı bar 60 → 90','90 kusursuz → Smith shrug']},
  'triceps rope pushdown':{alternatifler:[alt('Triceps Pushdown','Kablo, düz bar','Halat yoksa'),alt('Single Arm Triceps Pushdown (Cable)','Kablo','Değişiklik için')],
    merdiven:['Kablo: pim pim artır','Tempo']},
  'overhead triceps extension (cable)':{alternatifler:[alt('Triceps Extension (Dumbbell)','Dambıl','Değişiklik için; iki elle tek dambıl'),alt('Single Arm Tricep Extension (Dumbbell)','Dambıl','15 kg\'da tek kol daha zor'),alt('Skullcrusher (Dumbbell)','Dambıl, bench','Baş üstü omzu rahatsız ediyorsa')],
    merdiven:['Kablo: pim pim artır','Tempo','Tek kol']},
  // Çekiş 2
  'lat pulldown - close grip (cable)':{alternatifler:[alt('Single Arm Lat Pulldown','Kablo','Değişiklik için'),alt('Reverse Grip Lat Pulldown (Cable)','Kablo, düz bar','V bar yoksa')],
    merdiven:['Kablo: pim pim artır','Tempo','Tek kol']},
  'chest supported incline row (dumbbell)':{alternatifler:[alt('Seated Cable Row - Bar Wide Grip','Kablo, düz bar','15 kg kusursuz olunca'),alt('Bent Over Row (Smith Machine)','Smith','Değişiklik için (RDL\'den önce beli yorar, hafif tut)'),alt('Dumbbell Row','Dambıl, bench','Tek kol, bench\'e dayanarak')],
    merdiven:['Dambıl 15 kg','Tempo (üstte 2 sn bekle)','Sonra kablo']},
  'romanian deadlift (barbell)':{alternatifler:[alt('Romanian Deadlift (Smith Machine)','Smith','90 kg kusursuz (Çarşamba\'dakiyle aynı hareket)'),alt('Romanian Deadlift (Dumbbell)','Dambıl','Deload haftası'),alt('Cable Pull Through','Kablo, halat','Bel yorgunsa')],
    merdiven:['Plakalı bar 60 → 90','90 kusursuz → Smith RDL']},
  'bulgarian split squat (dumbbell)':{alternatifler:[alt('Split Squat (Dumbbell)','Dambıl','Denge sorunu varsa'),alt('Squat (Smith Machine)','Smith','2 × 15 kg kusursuz olunca'),alt('Hip Thrust (Smith Machine)','Smith, bench','Diz rahatsızsa')],
    merdiven:['Dambıl 10 → 15','Tempo','Smith split squat']},
  'behind the back reverse wrist curl (cable)':{alternatifler:[alt('Reverse Wrist Curl (Dumbbell)','Dambıl','Değişiklik için'),alt('Seated Wrist Extension (Barbell)','Hazır bar','Hazır bar 10 kg')],
    merdiven:['Kablo: pim pim artır','Tempo']}
});
// Panelde merdiven: Programlayıcı'nın hareket başına tek satırı (01-spor/programlar/calisma/4.0-panel-metinleri.md).
Object.entries({'bench press (smith machine)':'Başlangıç 60 kg (bar 10 + yan başına 20+5) · Smith üst basamak · tekrar → +10 kg (yan başına 5) → tempo · Smith doluysa Floor Press (Barbell)',
  'incline bench press (smith machine)':'Başlangıç Pazartesi 50 kg (yan başına 20), Cuma 40-50 kg · 15 kg dambıl yetmez, Smith\'ten başla · tekrar → +10 kg (yan başına 5) → tempo','cable fly crossovers':'Kablo pim → tempo · değişiklik için 15 kg dambıl fly',
  'lateral raise (dumbbell)':'Dambıl +2,5 kg → 15 kg\'da tempo → kablo lateral','skullcrusher (barbell)':'Z bar 20 → 30 → 40 → 50 · kademe büyük: önce 10 tekrar, sonra tempo · dirsek rahatsızsa tek dambıl',
  'triceps pushdown':'Kablo pim → tempo → tek kol','cable crunch':'Kablo pim → tempo','lat pulldown (cable)':'Kablo pim → tempo → tek kol pulldown',
  'bent over row (barbell)':'Plakalı bar 40 → 90 (+10) → Smith row · bel yorulursa Smith','seated cable row - v grip (cable)':'Kablo pim → tempo → tek kol cable row',
  'seated incline hammer curl (dumbbell)':'Dambıl +2,5 kg → 15 kg\'da tempo → kablo hammer','ez bar biceps curl':'Z bar 20 → 30 → 40 · kademe büyük: önce tekrar, sonra tempo → kablo curl',
  'reverse curl (cable)':'Kablo pim → tempo','behind the back wrist curl (cable)':'Kablo pim → tempo','overhead press (smith machine)':'Başlangıç 30-40 kg (yan başına 10 ya da 10+5) · 15 kg dambıl yetmez, Smith\'ten başla · tekrar → +10 kg (yan başına 5) → tempo',
  'single arm lateral raise (cable)':'Kablo pim → tempo · değişiklik için dambıl lateral','front raise (cable)':'Kablo pim → tempo · değişiklik için dambıl front raise (Kadir\'in orijinali)',
  'face pull':'Kablo pim → tempo · yavaş çek, savurma','low cable fly crossovers':'Kablo pim → tempo · değişiklik için incline dambıl fly','shrug (barbell)':'Plakalı bar 60 → 90 (+10) → Smith shrug',
  'triceps rope pushdown':'Kablo pim → tempo → tek kol','overhead triceps extension (cable)':'Kablo pim → tempo → tek kol dambıl extension',
  'lat pulldown - close grip (cable)':'Kablo pim → tempo → tek kol pulldown','chest supported incline row (dumbbell)':'Dambıl +2,5 kg → 15 kg\'da üstte 2 sn bekle → geniş tutuş cable row',
  'romanian deadlift (barbell)':'Plakalı bar 60 → 90 (+10) → Smith RDL · tükeniş yok','bulgarian split squat (dumbbell)':'Dambıl 2 × 10 → 2 × 15 (+2,5 kg) → tempo → Smith squat',
  'behind the back reverse wrist curl (cable)':'Kablo pim → tempo'}).forEach(([k,v])=>{if(EX_ALT[k])EX_ALT[k].merdiven=[v];});
// Adla bulunamazsa aynı Hevy kimliğini taşıyan tek hareketin listesi (eski adlar: Cable Cross → Cable Fly Crossovers gibi).
// 6.0 · genel salon (07.12.2026): yeni hareketlerin alternatifleri; her birinin Hevy kimliği ve fotoğrafı var. Varsa eski listenin yerine geçmez.
Object.entries({
  'squat (barbell)':[alt('Squat (Smith Machine)','Smith','Rack doluysa ya da tek başına ağır gidiyorsan'),alt('Hack Squat','Makine','Bel yorgunsa'),alt('Yatay Leg Press','Makine','Squat hiç olmuyorsa')],
  'hip adduction (cable)':[alt('Hip Adduction (Machine)','Makine','Salonda makine varsa'),alt('Squat (Dumbbell)','Dambıl, geniş (sumo) duruş','Kablo doluysa: ayaklar geniş, parmak uçları dışa')],
  'knee raise parallel bars':[alt('Hanging Knee Raise','Barfiks barı','Alet doluysa: bara asılıp dizleri çek'),alt('Cable Crunch','Kablo, halat','Ağırlıkla çalışmak istersen'),alt('Lying Knee Raise','Bench','Kolların yorulduysa')],
  'shrug (dumbbell)':[alt('Shrug (Barbell)','Bar','Daha ağır yüklemek için'),alt('Shrug (Cable)','Kablo','Dambıl doluysa')],
  'front raise (dumbbell)':[alt('Front Raise (Cable)','Kablo','Hareket boyunca sabit gerilim'),alt('Front Raise (Barbell)','Bar ya da plaka','Dambıl doluysa')],
  'rear delt reverse fly (cable)':[alt('Rear Delt Reverse Fly (Machine)','Makine (reverse pec deck)','Kablo doluysa'),alt('Face Pull','Kablo, halat','Üst sırt da çalışsın istersen'),alt('Chest Supported Reverse Fly (Dumbbell)','Dambıl, eğimli bench','Kablo ve makine doluysa')],
  'shoulder press (machine)':[alt('Shoulder Press (Dumbbell)','Dambıl','Makine doluysa'),alt('Overhead Press (Smith Machine)','Smith','Ağır gitmek için')],
  'lateral raise (machine)':[alt('Lateral Raise (Dumbbell)','Dambıl','Makine doluysa'),alt('Single Arm Lateral Raise (Cable)','Kablo','Sabit gerilim, tek kol')],
  'seated incline curl (dumbbell)':[alt('Bicep Curl (Dumbbell)','Dambıl, ayakta','Bench doluysa; yine bilek döndürerek'),alt('Bicep Curl (Cable)','Kablo','Dambıl doluysa')],
  'behind the back wrist curl (barbell)':[alt('Behind the Back Wrist Curl (Cable)','Kablo','Bar doluysa'),alt('Seated Wrist Curl (Barbell)','Bar, oturarak','Arkadan tutuş rahatsızsa')],
  'bench press':[alt('Bench Press (Smith Machine)','Smith','Bench doluysa ya da tek başına tükenişe gidiyorsan'),alt('Bench Press (Dumbbell)','Dambıl','Bar doluysa')],
  'incline dumbbell press':[alt('Incline Bench Press (Barbell)','Bar','Dambıl doluysa'),alt('Incline Bench Press (Smith Machine)','Smith','Tek başına ağır gidiyorsan')],
  'chest-supported row (machine)':[alt('Chest Supported Incline Row (Dumbbell)','Dambıl, eğimli bench','Makine doluysa'),alt('Seated Cable Row - Bar Grip','Kablo, düz bar','Makine yoksa'),alt('Dumbbell Row','Dambıl, tek kol','Bench boşsa')],
  'rope straight arm pulldown':[alt('Straight Arm Lat Pulldown (Cable)','Kablo, düz bar','Halat yoksa'),alt('Single Arm Lat Pulldown','Kablo, tek kol','Değişiklik için')],
  'back extension (weighted)':[alt('Back Extension (Hyperextension)','Hiperekstansiyon sehpası, ağırlıksız','Bel yorgunsa'),alt('Back Extension (Machine)','Makine','Sehpa doluysa')]
}).forEach(([k,list])=>{if(!EX_ALT[k])EX_ALT[k]={alternatifler:list};});
Object.entries({'hanging knee raise':'08590920','lying knee raise':'BD5935CF','squat (dumbbell)':'DCFF3E9F','hip adduction (machine)':'8BEBFED6','front raise (barbell)':'BD86EFD5',
  'straight arm lat pulldown (cable)':'D2387AB1','back extension (hyperextension)':'4F5866F8','back extension (machine)':'A05C064D'})
  .forEach(([k,v])=>{if(!HEVY_EXERCISE[k])HEVY_EXERCISE[k]=v;});
const EX_ALT_BY_ID=(()=>{const seen=new Map();for(const k of Object.keys(EX_ALT)){const id=HEVY_EXERCISE[k];if(!id)continue;seen.set(id,seen.has(id)?null:k);}return seen;})();
function exAlternatives(name) {
  const key=hevyKey(name), byId=EX_ALT_BY_ID.get(hevyId(name));
  const a=EX_ALT[key] || (byId?EX_ALT[byId]:null);
  return a && (a.alternatifler?.length || a.merdiven?.length) ? a : null;
}
function altPhotoHTML(id) {
  if(id && typeof FLOW_MEDIA!=='undefined' && FLOW_MEDIA.has(id))return `<span class="alt-thumb" aria-hidden="true"><img src="data/flow/${id}.jpg" alt="" loading="lazy"></span>`;
  return id && HAREKET_FOTO.has(id)?`<span class="alt-thumb" aria-hidden="true"><img src="data/hareket/${id}-0.jpg" alt="" loading="lazy"><img src="data/hareket/${id}-1.jpg" alt="" loading="lazy"></span>`:'';
}
function openAlternatives(e,index) {
  // 07.12.2026 düzeltme: alternatife geçilen satırda da bu pencere açılır (önceden açılmıyordu, geri dönülemiyordu).
  // Liste her zaman asıl hareketinkidir; en üstte "asıl harekete dön" durur, şu an yapılan alternatif işaretlenir.
  const base=e.altOf?{id:e.altOf,name:e.altOfName || e.name}:e;
  const a=exAlternatives(base.name);if(!a)return;
  // Günün programında zaten olan alternatif (ör. 4.1 Pazartesi: halat ve düz bar pushdown ikisi de var) düğme yerine not gösterir.
  const inDay=new Set((state.programs[selectedType] || []).filter(p=>p.id!==base.id).map(p=>normalizeName(p.name)));
  const now=normalizeName(e.name);
  const item=(x,j,back)=>{const id=hevyId(x.ad);const action=normalizeName(x.ad)===now?'<span class="small">şu an bu</span>':!back && inDay.has(normalizeName(x.ad))?'<span class="small">bugünkü listede</span>':`<button class="inline-action" data-alt-use="${j}" aria-label="${back?'Asıl harekete dön: ':'Bugün bunu yap: '}${escapeHTML(x.ad)}">${back?'Asıl harekete dön':'Bugün bunu yap'}</button>`;
    return `<li class="alt-item">${altPhotoHTML(id)}<div class="alt-text"><strong>${escapeHTML(x.ad)}</strong> <span class="alt-eq">${escapeHTML(x.ekipman)}</span>${x.ne?`<span class="small alt-when">${escapeHTML(x.ne)}</span>`:''}</div><div class="alt-actions">${id?`<a class="hevy-link" href="https://hevy.com/exercise/${id}" target="_blank" rel="noopener">Hevy ↗</a>`:''}${action}</div></li>`;};
  const choices=[...(e.altOf?[{ad:base.name,ekipman:'programdaki',ne:'',back:true}]:[]),...(a.alternatifler || [])];
  const rows=choices.map((x,j)=>item(x,j,x.back)).join('');
  openModal(`${base.name} · alternatifler`,`${rows?`<ul class="alt-list">${rows}</ul>`:''}${a.merdiven?.length?`<h3>Ekipman merdiveni</h3><ol class="alt-ladder">${a.merdiven.map(m=>`<li>${escapeHTML(m)}</li>`).join('')}</ol>`:''}<p class="small">${escapeHTML(a.kural || ALT_RULE)}</p><p class="small">"Bugün bunu yap" sadece bugünkü listeyi değiştirir, program aynı kalır. Alternatifin geçmişi kendi adıyla tutulur.</p>`);
  $('#modal-content').onclick=event=>{
    const b=event.target.closest?.('[data-alt-use]');if(!b)return;
    const x=choices[Number(b.dataset.altUse)];if(x)useAlternative(e.id,index,x,base);
  };
}
// Bugünlük değişim: alternatif aynı yere girer; asıl hareketin yazılmış satırı varsa o kalır, alternatif altına eklenir.
function useAlternative(id,index,x,base={id,name:''}) {
  if(ensureDay()){$('#modal').close();return;}
  const d=draft(), i=d.exercises[index]?.id===id?index:d.exercises.findIndex(e=>e.id===id);
  const e=d.exercises[i];if(!e){$('#modal').close();return;}
  // Asıl harekete dönüş: programdaki kimlik ve ad geri gelir, "alternatif" işareti kalkar.
  const back=x.back===true;
  const source=back?{id:base.id}:resolveExercise(x.ad);
  if(d.exercises.some(y=>y.id===source.id)){notify(`${x.ad} bugün zaten listede.`);$('#modal').close();return;}
  const inProgram=(state.programs[selectedType] || []).some(p=>p.id===source.id);
  const next={id:source.id,name:x.ad,extra:!inProgram,sets:Array.from({length:Math.max(1,e.sets.length)},blankSet)};
  if(!back){next.altOf=base.id;next.altOfName=base.name || e.name;}
  const typed=e.sets.some(s=>setText(s).trim());
  if(typed)d.exercises.splice(i+1,0,next);else d.exercises.splice(i,1,next);
  persist();$('#modal').close();render();
  notify(typed?`${x.ad} eklendi; ${e.name} yazdığın satırlarla duruyor.`:back?`${x.ad} hareketine geri dönüldü.`:`Bugün ${e.name} yerine ${x.ad}. Program değişmedi.`);
}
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
// Bacak 2.0 hareketleri eski karşılıklarının geçmişini de gösterir (Squat → Hack Squat, Leg Press → Yatay Leg Press...).
// Kayıtlar tarih sırasıyla karışık gelir; yeni hareketin kendi kaydı oldukça en yeni o olur. Eski kayıt kendi adıyla (rawHeading) görünür.
const HISTORY_LINKS={'bacak-makineli-1':['squat'],'bacak-makineli-2':['leg-press'],'bacak-makineli-3':['leg-curl'],'bacak-makineli-4':['romanian-deadlift'],'bacak-makineli-5':['leg-extension'],
  'itis2-bas-ustu-triceps':['triceps-ustten','arka-kol-ustten'],'cekis1-ez-bar-curl':['v-barbell-curl','barbell-curl'],'cekis2-dar-pulldown':['lat-pulldown'],
  'cekis1-incline-hammer':['hammer-curl'],'cekis1-incline-hammer-2':['hammer-curl'],
  // Cumartesi'nin kendi kol kimlikleri (29.11.2026): programdan önceki eski kayıtlar (Salı'nınkiyle aynı başlangıç), Salı'nın 4.x kayıtları değil.
  'cekis2-ev-incline-hammer':['hammer-curl'],'cekis2-ev-incline-hammer-2':['hammer-curl'],'cekis2-ev-ez-bar-curl':['v-barbell-curl','barbell-curl']};
const historyIds=id=>[id,...(HISTORY_LINKS[id] || [])];
function matchingExercises(record,id) { const ids=historyIds(id); return record.exercises.filter(e => ids.includes(e.id)); }
function historyFor(id) {
  allRecords();const ids=historyIds(id);
  const pool=ids.length===1?(historyIndex.get(id) || []):(()=>{const hit=new Set(ids.flatMap(i=>historyIndex.get(i) || []));return recordsCache.filter(r=>hit.has(r));})();
  const all=pool.filter(r => r.id !== draft().id && !(r.source === 'local' && r.date === currentDay && r.typeGuess === selectedType) && matchingExercises(r,id).length);
  // Aynı hareket iki günde varsa (ör. incline İtiş 1 ve İtiş 2) her gün kendi kaydını görür; o günde hiç kaydı yoksa diğer günlerinki gösterilir.
  const sameDay=all.filter(r=>r.typeGuess===selectedType);
  return sameDay.length?sameDay:all;
}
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
    const hv=hevyId(e.name), hevyURL=hv?`https://hevy.com/exercise/${hv}`:'', guide=exGuide(e.name), fk=flowKey(e.name), photo=hv && !fk && HAREKET_FOTO.has(hv);
    return `<section class="card ${exerciseOrigin(e)==="reference"?"":"personal-movement"}" data-card="${i}"><div class="card-head"><button class="handle" aria-label="${escapeHTML(e.name)} sırasını sürükleyerek değiştir">⠿</button>${photo?(guide?`<button class="ex-thumb" data-action="guide" aria-label="${escapeHTML(e.name)}: nasıl yapılır, hangi kaslar"><img src="data/hareket/${hv}-0.jpg" alt="" loading="lazy"><img src="data/hareket/${hv}-1.jpg" alt="" loading="lazy"></button>`:`<a class="ex-thumb" href="${hevyURL}" target="_blank" rel="noopener" aria-label="${escapeHTML(e.name)}: Hevy'de hareketi aç"><img src="data/hareket/${hv}-0.jpg" alt="" loading="lazy"><img src="data/hareket/${hv}-1.jpg" alt="" loading="lazy"></a>`):''}${fk?`<button class="ex-thumb ex-flow" data-action="guide" aria-label="${escapeHTML(e.name)}: nasıl yapılır, hangi kaslar"><img src="data/flow/${fk}.jpg" alt="" loading="lazy"></button>`:guide && ANIMS[guide.anim] && !photo?`<button class="ex-thumb ex-anim" data-action="guide" aria-label="${escapeHTML(e.name)}: nasıl yapılır, hangi kaslar">${exAnimSVG(guide,'thumb-svg')}</button>`:''}<div class="card-title"><h2>${escapeHTML(e.name)}</h2><small class="origin-label">${originLabel(exerciseOrigin(e),(e.planSnapshot || activeVariant(selectedType))?.source.status)}${hv?` · <a class="hevy-link" href="${hevyURL}" target="_blank" rel="noopener">Hevy ↗</a>`:''}${exAlternatives(e.altOfName || e.name)?` · <button class="alt-link" data-action="alternatives" aria-label="${escapeHTML(e.name)}: alternatifler ve ekipman merdiveni">⇄ ${e.altOf?'değiştir / geri dön':'alternatif'}</button>`:''}</small>${e.altOf?`<p class="target-summary small">Bugün ${escapeHTML(e.altOfName || '')} yerine</p>`:''}${target?`<p class="target-summary">${escapeHTML(parsed?.summary || target)}</p>`:''}${setPlanText(parsed)?`<p class="set-plan">${escapeHTML(setPlanText(parsed))}</p>`:''}</div><details class="menu"><summary aria-label="Hareket işlemleri">⋯</summary><div class="actions"><button data-action="up">Yukarı taşı</button><button data-action="down">Aşağı taşı</button><button data-action="history">Geçmiş</button><button data-action="remove">Bugünden çıkar</button></div></details></div><div class="rows">${e.sets.map((s,j)=>rowHTML(e,s,j,parsed)).join('')}</div><div class="card-foot"><button class="add-row" data-action="add-row">+ satır</button>${lastSets(e.id)?.sets.some(Boolean)?`<button class="add-row fill-last" data-action="fill-last" aria-label="${escapeHTML(e.name)} boş satırlarını geçen seferki gibi doldur">↺ geçen seferki</button>`:''}</div></section>`;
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
    if (action==='guide') { openExerciseGuide(e); return; }
    if (action==='alternatives') { openAlternatives(e,i); return; }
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
  document.addEventListener('visibilitychange',()=>{if(document.hidden)observeDeparture();else resumeDay();exportOnVisibility(document.hidden);});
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
  openModal('Ayarlar',`<nav class="settings-list"><button id="program-settings">Programlar</button><button id="original-settings">Özgün kaynağı gör · kaynak durumu</button><button id="history-settings">Geçmiş</button><button id="backup-settings">Yedek / İçe aktar</button><button id="export-settings">Bilgisayara otomatik gönderim</button><button id="install-settings">Telefona / tablete / bilgisayara ekle</button></nav><label for="theme">Tema</label><select id="theme"><option value="dark">Koyu</option><option value="light">Açık</option></select><label for="rest-seconds">Dinlenme sayacı (⏱)</label><select id="rest-seconds">${[45,60,90,120,150,180,240].map(n=>`<option value="${n}"${n===restSeconds()?' selected':''}>${n<60?n+' sn':Math.floor(n/60)+' dk'+(n%60?' '+n%60+' sn':'')}</option>`).join('')}</select><label for="bot-username">Kaydedince Telegram botu (kullanıcı adı, boşsa kapalı)</label><input id="bot-username" maxlength="41" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sportakipcisi_bot" value="${escapeHTML(botUsername())}"><p class="small">${escapeHTML(cloudSummary())}</p><p class="small">Son gözlenen ayrılış, tarayıcının bildirdiği zamandır; işletim sisteminin kapatma anı garanti edilemez. Gece yarısında kapalıysa dolu taslaklar sonraki açılışta arşivlenir.</p>${state.drafts[draftKey()]?timingHTML(state.drafts[draftKey()]):""}`);
  $('#theme').value=state.theme;
  $('#theme').addEventListener('change',event=>{state.theme=event.target.value;document.documentElement.dataset.theme=state.theme;persist();});
  $('#rest-seconds')?.addEventListener('change',event=>{try{localStorage.setItem(REST_KEY,event.target.value);}catch{}paintRest();});
  $('#bot-username')?.addEventListener('change',event=>{try{localStorage.setItem(BOT_KEY,event.target.value.trim());}catch{}event.target.value=botUsername();notify(botUsername()?'Kaydedince Telegram bota hazır mesajla açılacak.':'Bot gönderimi kapalı.');});
  $('#program-settings').addEventListener('click',()=>openProgramEditor());
  $('#original-settings').addEventListener('click',()=>openOriginal());
  $('#history-settings').addEventListener('click',openSessionHistory);
  $('#backup-settings').addEventListener('click',openBackupSettings);
  $('#export-settings')?.addEventListener('click',openExportSettings);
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
  openModal('Geçmiş',`<div id="session-list">${records.map((r,i)=>`<button class="history-session" data-record="${i}">${escapeHTML(r.date)} · ${escapeHTML(r.typeGuess)}<small>${escapeHTML(sessionStatus(r))}</small></button>`).join('') || 'Kayıt yok. Eski geçmişini getirmek için Ayarlar → Yedek / İçe aktar → Kodla geçmişi yükle.'}</div>`);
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
  openModal('Yedek / İçe aktar',`<p>${cloud?'Bulut eşitleme açıkken yedek şart değil, ama istediğinde JSON dosyası olarak kaydedebilirsin.':'Veriler yalnız bu telefonda duruyor. Ara ara JSON yedeği kaydet (ör. iCloud Drive\'a).'}</p><button id="export-backup" class="modal-submit">JSON yedeği kaydet</button><p id="export-result" class="small" role="status"></p><textarea id="export-text" class="share-text" readonly hidden aria-label="Yedek metni"></textarea><h3>Geçmişini getir</h3><button id="unlock-open" class="modal-submit">Kodla geçmişi yükle</button><p class="small">Claude'un verdiği kodla eski uygulama ve Telegram geçmişi yüklenir. Ya da bir yedek dosyası seç (eski uygulamada Ayarlar → Yedek / İçe aktar → JSON yedeği kaydet). Dosyadan içe aktarma buradaki programları, taslakları, geçmişi, notları ve temayı dosyadakiyle <strong>değiştirir</strong>${cloud?' ve buluta gönderir':''}. Önceki hâl ayrıca saklanır.</p><label for="import-backup">Yedek JSON seç</label><input id="import-backup" type="file" accept="application/json,.json"><div id="import-confirm" hidden><p id="import-preview"></p><div class="session-actions"><button id="import-yes" class="modal-submit">Evet, içe aktar</button><button id="import-no" class="modal-submit">Vazgeç</button></div></div><p id="backup-result" role="status"></p>`);
  $('#export-backup').addEventListener('click',async()=>{
    const text=storageBlocked && !cloud?.ready?localStorage.getItem(STORAGE_KEY):JSON.stringify(backupPayload(),null,2);
    const result=await downloadJSON(text || '',`antrenman-${localDate()}${storageBlocked && !cloud?.ready?'-ham-kurtarma':''}.json`);
    if(result==='saved')$('#export-result').textContent='Yedek kaydedildi.';
    else if(result==='cancelled')$('#export-result').textContent='Kaydetme iptal edildi.';
    else{const area=$('#export-text');area.hidden=false;area.value=text || '';area.select();$('#export-result').textContent='Dosya kaydedilemedi. Metin aşağıda seçili; kopyalayıp bir dosyaya yapıştırabilirsin.';try{await navigator.clipboard.writeText(text || '');$('#export-result').textContent='Dosya kaydedilemedi; yedek metni panoya kopyalandı.';}catch{}}
  });
  $('#unlock-open').addEventListener('click',()=>openUnlockHistory());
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
// ---- Kilitli geçmiş (28.11.2026): eski uygulama + Telegram geçmişi siteye şifreli konur (scripts/kilitle-gecmis.cjs).
// Site herkese açık; kod yalnız kullanıcıda. Bu cihazda girilmiş taslak ve kayıtlar yüklemede korunur.
const LOCKED_HISTORY_URL='data/gecmis-kilitli.json', WRONG_CODE='Kod yanlış. Tekrar dene.';
async function lockedHistory(){
  try{const r=await fetch(LOCKED_HISTORY_URL,{cache:'no-store'});if(!r.ok)return null;const box=await r.json();return box?.format==='spor-gecmis-kilitli' && box.ct?box:null;}catch{return null;}
}
function b64bytes(s){const bin=atob(s),out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out;}
const normalizeCode=code=>String(code || '').toLocaleLowerCase('tr').replace(/ı/g,'i').replace(/[^a-z0-9]/g,'');
async function unlockHistory(code,box){
  const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(normalizeCode(code)),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:b64bytes(box.salt),iterations:box.iter,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
  let plain;try{plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64bytes(box.iv)},key,b64bytes(box.ct));}catch{throw Error(WRONG_CODE);}
  const payload=JSON.parse(new TextDecoder().decode(plain));
  captureInputs();
  payload.state.drafts={...(payload.state.drafts || {}),...(state.drafts || {})};
  const ids=new Set(payload.state.sessions.map(r=>r.id));
  payload.state.sessions=[...payload.state.sessions,...state.sessions.filter(r=>!ids.has(r.id))];
  importBackup(payload);
  return allRecords().length;
}
async function openUnlockHistory(box){
  box=box || await lockedHistory();
  if(!box){openModal('Geçmişi yükle','<p>Bu adreste yüklenecek geçmiş bulunamadı. İnternet bağlantını kontrol et.</p>');return;}
  openModal('Geçmişin hazır',`<p>Eski uygulamadaki ve Telegram'daki <strong>${Number(box.count) || ''} antrenman</strong> yüklenmeye hazır. Claude'un verdiği kodu yaz.</p><label for="unlock-code">Kod</label><input id="unlock-code" class="unlock-code" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="abcde-fghij"><button id="unlock-go" class="modal-submit">Geçmişi yükle</button><p id="unlock-result" role="status"></p>`);
  const go=async()=>{
    const btn=$('#unlock-go');if(btn.disabled)return;btn.disabled=true;$('#unlock-result').textContent='Açılıyor…';
    try{const n=await unlockHistory($('#unlock-code').value,box);$('#modal').close();notify(`Geçmiş yüklendi: ${n} antrenman.`);}
    catch(error){$('#unlock-result').textContent=error?.message===WRONG_CODE?WRONG_CODE:'Yüklenemedi; mevcut durum değiştirilmedi.';btn.disabled=false;}
  };
  $('#unlock-go').addEventListener('click',go);
  $('#unlock-code').addEventListener('keydown',event=>{if(event.key==='Enter')go();});
}
async function offerLockedHistory(){
  if(allRecords().length)return;
  const box=await lockedHistory();
  if(box && !allRecords().length && !$('#modal').open)openUnlockHistory(box);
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
    const keys=await caches.keys(), names=keys.filter(k=>k.startsWith('spor-pwa-'));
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
    // Yeni sürüm açılışta ve uygulamaya geri dönünce kendiliğinden uygulanır (yazı yazılırken ya da pencere açıkken değil).
    // Antrenman sırasında sayfa yenilenmesin diye kullanırken yalnız haber verilir.
    const autoApply=()=>{
      if(!swRegistration.waiting || updateRequested || $('#modal')?.open || /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName || '') || !flush())return false;
      updateRequested=true;swRegistration.waiting.postMessage({type:'SKIP_WAITING'});return true;
    };
    const update=()=>{if(swRegistration.waiting)notify('Yeni sürüm hazır. Ayarlar → Telefona ekle → Güncellemeyi uygula.');};
    if(!autoApply())update();
    swRegistration.addEventListener('updatefound',()=>{const worker=swRegistration.installing;worker?.addEventListener('statechange',update);});
    document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(!autoApply())swRegistration.update?.().catch(()=>{});});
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

// ---- Bilgisayara otomatik gönderim (29.11.2026) ----
// Antrenmanlar kullanıcının ÖZEL GitHub deposuna tek dosya olarak yazılır (spor-takipcisi.json). Bilgisayardaki görev
// (disari/cek.ps1) oradan çekip 07-haftalik-takip/veri-toplama/gelen/ altına günlük dosya yazar.
// Erişim anahtarı yalnız bu cihazda durur: durum (state), yedek ve bulut eşitlemesi onu taşımaz; sadece api.github.com'a gider.
// Herkese açık depoya asla yazılmaz (her gönderimde deponun private olduğu sorulur).
// var: persist() bu satırdan önce çalışan kodda da çağrılabilir (const/let orada henüz tanımsız olurdu).
var EXPORT_KEY='spor-disari-v1',EXPORT_META_KEY='spor-disari-durum-v1',EXPORT_FILE='spor-takipcisi.json',EXPORT_DEFAULT_REPO='yirkin/spor-veri';
var exportTimer=null,exportBusy=false,exportAgain=false;
function exportConfig(){try{const c=JSON.parse(localStorage.getItem(EXPORT_KEY) || 'null');if(c && typeof c.token==='string' && c.token && /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(c.repo || ''))return c;}catch{}return null;}
function exportMeta(){try{return JSON.parse(localStorage.getItem(EXPORT_META_KEY) || '{}') || {};}catch{return {};}}
function writeExportMeta(m){try{localStorage.setItem(EXPORT_META_KEY,JSON.stringify(m));}catch{}}
function parseSetText(text){
  const metin=String(text).trim();
  const m=metin.match(/^(\d+(?:[.,]\d+)?)[ \t]*(kg|lbs?)?(?:[ \t]*[x×*][ \t]*|[ \t]+)(\d+)[ \t]*(kg|lbs?)?(?:[ \t]+(.*))?$/i);
  if(!m || (m[2] && m[4]))return {metin,kg:null,tekrar:null};
  let kg=Number(m[1].replace(',','.'));if(/^lb/i.test(m[2] || m[4] || ''))kg=Math.round(kg*0.45359*10)/10;
  return {metin,kg,tekrar:Number(m[3])};
}
function exportSession(r,draft=false){
  const hareketler=(r.exercises || []).map(e=>({ad:e.name,hevy_id:hevyId(e.name) || null,ekstra:!!e.extra,setler:(e.sets || []).map(setText).filter(t=>t.trim()).map(parseSetText)})).filter(e=>e.setler.length);
  const setler=hareketler.flatMap(e=>e.setler);
  const notlar=draft?[r.noteInput || '',...state.reminders.filter(n=>n.originId===r.id && n.id!==r.id+'-pending-note').map(n=>n.text)]:(r.personalNotes || []).map(n=>n.text);
  return {id:r.id,tarih:r.date,gun:r.typeGuess,program:r.planSnapshot?.name || '',durum:draft?'kaydedilmedi':'kaydedildi',kaynak:draft?'taslak':(r.source || 'eski'),
    ilk_giris:r.firstInputAt || null,son_giris:r.lastEditAt || null,kaydedildi:draft?null:(r.savedAt || null),guncellendi:draft?(r.lastEditAt || null):(r.updatedAt || null),
    toplam_set:setler.length,hacim_kg:Math.round(setler.reduce((n,s)=>n+(s.kg!=null && s.tekrar!=null?s.kg*s.tekrar:0),0)*10)/10,
    hareketler,notlar:notlar.filter(t=>typeof t==='string' && t.trim())};
}
function exportPayload(){
  try{if(view==='workout')captureInputs();}catch{}
  const byId=new Map();
  for(const r of state.sessions)if(r && r.id && r.date)byId.set(r.id,exportSession(r));
  // Kaydedilmemiş ama dolu taslak (antrenman yarıda ya da Kaydet'e basılmadı): kayıttan yeniyse onun yerine geçer.
  for(const d of Object.values(state.drafts)){
    if(!d?.id || !TYPES.includes(d.typeGuess) || !hasContent(d))continue;
    const saved=state.sessions.find(r=>r.source==='local' && (r.id===d.id || (r.date===d.date && r.typeGuess===d.typeGuess)));
    if(saved && (saved.updatedAt || saved.savedAt || '')>=(d.lastEditAt || ''))continue;
    byId.set(saved?.id || d.id,{...exportSession(d,true),id:saved?.id || d.id});
  }
  const antrenmanlar=[...byId.values()].sort((a,b)=>a.tarih.localeCompare(b.tarih) || a.id.localeCompare(b.id));
  let tz='';try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone || '';}catch{}
  return {format:'spor-takipcisi-disari',surum:1,gonderildi:new Date().toISOString(),saat_dilimi:tz,antrenmanlar};
}
function utf8Base64(text){
  const bytes=new TextEncoder().encode(text);let bin='';
  for(let i=0;i<bytes.length;i+=0x8000)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));
  return btoa(bin);
}
const EXPORT_ERRORS={401:'Anahtar geçersiz ya da süresi dolmuş; GitHub\'da yenisini oluşturup buraya yapıştır.',403:'Anahtarın bu depoya yazma izni yok (Contents: Read and write gerekli).',404:'Depo bulunamadı ya da anahtar bu depoyu görmüyor.',409:'Depo aynı anda değişti; birazdan tekrar denenecek.',422:'GitHub isteği kabul etmedi; birazdan tekrar denenecek.'};
function scheduleExport(delay=15000){if(!exportConfig())return;clearTimeout(exportTimer);exportTimer=setTimeout(()=>{exportTimer=null;pushExport();},delay);}
async function pushExport(force=false){
  const c=exportConfig();if(!c || typeof fetch!=='function')return 'kapalı';
  if(exportBusy){exportAgain=true;return 'meşgul';}
  const payload=exportPayload(),sig=JSON.stringify([c.repo,payload.antrenmanlar]),meta=exportMeta();
  if(!force && meta.sig===sig && !meta.error)return 'aynı';
  exportBusy=true;
  const fail=(message,code)=>{writeExportMeta({...meta,error:message,errorAt:new Date().toISOString()});if(code===409 || code===422)setTimeout(()=>scheduleExport(1000),20000);return 'hata';};
  try{
    const api='https://api.github.com/repos/'+c.repo,headers={Authorization:'Bearer '+c.token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
    if(c.repo.toLowerCase().endsWith('.github.io'))return fail('Bu depo herkese açık site; antrenman verisi oraya gönderilmez.');
    const repo=await fetch(api,{headers,cache:'no-store'});
    if(!repo.ok)return fail(EXPORT_ERRORS[repo.status] || 'GitHub yanıt vermedi ('+repo.status+').',repo.status);
    if((await repo.json())?.private!==true)return fail('Bu depo herkese açık. Antrenman verisi yalnız özel (private) depoya gönderilir.');
    const url=api+'/contents/'+EXPORT_FILE;
    const old=await fetch(url,{headers,cache:'no-store'});
    if(old.status!==200 && old.status!==404)return fail(EXPORT_ERRORS[old.status] || 'GitHub yanıt vermedi ('+old.status+').',old.status);
    const sha=old.status===200?(await old.json())?.sha:undefined;
    const put=await fetch(url,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({message:'Spor Defteri '+payload.gonderildi.slice(0,16).replace('T',' '),content:utf8Base64(JSON.stringify(payload,null,1)),...(sha?{sha}:{})})});
    if(!put.ok)return fail(EXPORT_ERRORS[put.status] || 'GitHub kaydetmedi ('+put.status+').',put.status);
    writeExportMeta({sig,at:payload.gonderildi,count:payload.antrenmanlar.length});
    return 'gönderildi';
  }catch{return fail('Bağlantı yok; internet gelince gönderilecek.');}
  finally{exportBusy=false;if(exportAgain){exportAgain=false;scheduleExport(2000);}}
}
function exportStatusText(){
  if(!exportConfig())return 'Kapalı.';
  const m=exportMeta(),when=t=>new Date(t).toLocaleString('tr-TR',{day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'});
  if(m.error)return 'Son deneme başarısız ('+when(m.errorAt)+'): '+m.error+(m.at?' Son başarılı gönderim: '+when(m.at)+'.':'');
  return m.at?'Açık. Son gönderim: '+when(m.at)+' · '+(m.count || 0)+' antrenman.':'Açık, henüz gönderilmedi.';
}
function openExportSettings(){
  const c=exportConfig();
  openModal('Bilgisayara otomatik gönderim',`<p>Antrenmanların kendi <strong>özel</strong> GitHub deponda tek bir dosyaya yazılır; bilgisayar her gün 23:30'da oradan alıp haftalık takibe koyar.</p><p class="small">Telefon arka planda gönderemez: uygulama açılınca, kaydedince ve uygulamadan çıkarken gönderir. Antrenmandan sonra uygulamayı bir kez açman yeter.</p><label for="export-repo">Depo (kullanıcı/ad)</label><input id="export-repo" maxlength="100" autocomplete="off" autocapitalize="off" spellcheck="false" value="${escapeHTML(c?.repo || EXPORT_DEFAULT_REPO)}"><label for="export-token">Erişim anahtarı (GitHub token)</label><input id="export-token" type="password" maxlength="300" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${c?'kayıtlı · değiştirmek için yenisini yapıştır':'github_pat_…'}"><button id="export-save" class="modal-submit">Kaydet ve şimdi gönder</button>${c?'<button id="export-off" class="modal-submit">Kapat ve anahtarı bu cihazdan sil</button>':''}<p id="export-status" class="small" role="status">${escapeHTML(exportStatusText())}</p><p class="small">Anahtar yalnız bu cihazda durur; yedeğe ve buluta girmez, sadece GitHub'a gider. Depo herkese açıksa gönderilmez.</p>`);
  const show=t=>{$('#export-status').textContent=t;};
  $('#export-save').addEventListener('click',async()=>{
    const repo=$('#export-repo').value.trim().replace(/^https?:\/\/github\.com\//i,'').replace(/\.git$/,'').replace(/\/+$/,''),typed=$('#export-token').value.trim(),token=typed || c?.token || '';
    if(!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo))return show('Depo adı "kullanıcı/ad" biçiminde olmalı.');
    if(!token)return show('Anahtarı yapıştır.');
    if(/\s/.test(token))return show('Anahtarda boşluk olmamalı; tamamını yeniden kopyala.');
    try{localStorage.setItem(EXPORT_KEY,JSON.stringify({repo,token}));}catch{return show('Bu tarayıcı ayarı kaydedemedi.');}
    $('#export-token').value='';show('Gönderiliyor…');
    await pushExport(true);show(exportStatusText());
  });
  $('#export-off')?.addEventListener('click',()=>{try{localStorage.removeItem(EXPORT_KEY);localStorage.removeItem(EXPORT_META_KEY);}catch{}clearTimeout(exportTimer);$('#modal').close();notify('Bilgisayara gönderim kapandı, anahtar silindi.');});
}
// Uygulamadan çıkarken hemen gönderir (iPhone birkaç saniye tanır); dönüşte ve açılışta kısa gecikmeyle.
function exportOnVisibility(hidden){if(!exportConfig())return;if(hidden){clearTimeout(exportTimer);exportTimer=null;pushExport();}else scheduleExport(3000);}

async function init() {
  let seedError='';
  try {
    const response=await fetch('data/telegram-workouts.json');
    if (!response.ok) throw Error('Antrenman verisi yüklenemedi.');
    imported=state.seed || (await response.json()).records;
  } catch { imported=state.seed || []; seedError='Telegram geçmişi yüklenemedi. Kayıtlı yerel program ve veriler kullanılabilir; bağlantını kontrol et.'; }
  const resume=readUI();if(resume){selectedType=resume.type;view=resume.view;}
  initializePrograms(); bindEvents(); render(); archivePriorDays(localDate(),true);scheduleMidnight(); if(resume)restoreUIPosition(resume); setupPWA(); startCloud(); paintRest(); scheduleExport(4000);
  if(seedError && !storageBlocked)notify(seedError);
  if(!cloud && !storageBlocked)offerLockedHistory();
}
// ---- Hareket rehberi ve animasyonlar (27.11.2026) ----
// Çizimler bu kodla üretilir, Hevy'nin videoları kopyalanmaz. Kas bilgisi: diyetisyen/arastirma/bacak/hareketler.json
// Ana/yardımcı kaslar Hevy'nin hareket sayfalarından (28.11.2026); araştırmanın farklı dediği yer 'not'ta. İpuçları: diyetisyen/plan/bacak-programi.md.
const MUSCLE_TR={quad:'Ön bacak (quadriceps)',rectus_femoris:'Rectus femoris (ön bacağın ortası)',hamstring:'Arka bacak (hamstring)',glute_max:'Kalça (gluteus maximus)',adductor:'İç bacak (adductor)',erector:'Bel (erector spinae)',core:'Karın (core)',gastrocnemius:'Baldır (gastrocnemius)',upper_back:'Üst sırt (trapez, rhomboid)',lats:'Kanat (latissimus dorsi)',
  chest:'Göğüs (pectoralis major)',front_delt:'Ön omuz (ön deltoid)',side_delt:'Yan omuz (yan deltoid)',rear_delt:'Arka omuz (arka deltoid)',traps:'Trapez (üst)',triceps:'Arka kol (triceps)',biceps:'Pazı (biceps)',forearm:'Önkol (brachioradialis)',
  brachialis:'Brakialis (pazının altı)',forearm_flex:'Önkol iç yüz (bilek bükücüler)',forearm_ext:'Önkol dış yüz (bilek açıcılar)',
  hip_flexor:'Kalça bükücüler (iliopsoas)',rotator:'Omuz döndürücüler (infraspinatus)'};
// Kas kartları (07.12.2026): Türkçe ad, bilimsel ad, yeri, işi. Bilgi standart anatomi kaynaklarından (Gray's Anatomy, OpenStax Anatomy & Physiology).
// Görseller data/kas/<kod>.jpg: Wikimedia Commons'tan, kamu malı ya da CC BY-SA (Anatomography/BodyParts3D vb.); kaynaklar data/kas/KAYNAK.md ve KAS_GORSEL'de.
const MUSCLE_INFO={
  chest:{tr:'Göğüs',sci:'Pectoralis major',yer:'Göğsün önü. Köprücük kemiğinden ve göğüs kemiğinden başlar, kol kemiğinin (humerus) önüne bağlanır. Üst kısmı (klavikular baş) köprücük kemiğinden gelir.',is:'Kolu öne ve içe getirir: itme, sarılma. Eğimli preste üst kısmı, düz ve aşağı açılı harekette alt kısmı daha çok çalışır.'},
  front_delt:{tr:'Ön omuz',sci:'Deltoideus, ön baş (pars clavicularis)',yer:'Omzun önü. Köprücük kemiğinin dış ucundan başlar, kolun dış yüzüne bağlanır.',is:'Kolu öne kaldırır. Bench ve omuz presinde de çalışır; o yüzden çoğu zaman yeterince çalışmış olur.'},
  side_delt:{tr:'Yan omuz',sci:'Deltoideus, yan (orta) baş (pars acromialis)',yer:'Omzun dış yanı. Kürek kemiğinin omuz çıkıntısından (akromiyon) kola iner.',is:'Kolu yana kaldırır. Omuzları geniş gösteren kas budur; presler az çalıştırır, yana açış gerekir.'},
  rear_delt:{tr:'Arka omuz',sci:'Deltoideus, arka baş (pars spinalis)',yer:'Omzun arkası. Kürek kemiğinin üstündeki çıkıntıdan (spina scapulae) kola gelir.',is:'Kolu geriye ve yana açar. Omzu arkadan dengeler, duruşu düzeltir; çekişlerde yardım eder.'},
  traps:{tr:'Trapez',sci:'Trapezius (üst, orta, alt lifler)',yer:'Enseden omuzlara ve sırtın ortasına kadar inen, elmas biçimli yüzeysel büyük kas.',is:'Üst lifler omuzları kulağa kaldırır (shrug). Orta ve alt lifler kürek kemiklerini geriye ve aşağı çeker.'},
  upper_back:{tr:'Üst sırt (kürek arası)',sci:'Rhomboideus major ve minor (+ orta trapez)',yer:'İki kürek kemiği ile omurga arasında, trapezin altında.',is:'Kürek kemiklerini geriye, birbirine doğru çeker. Kalın bir üst sırt ve dik duruş sağlar; row hareketlerinde çalışır.'},
  rotator:{tr:'Omuz döndürücüler',sci:'Infraspinatus ve teres minor (rotator manşet)',yer:'Kürek kemiğinin arka yüzünde, arka omzun altında.',is:'Kolu dışa döndürür ve omuz eklemini yerinde tutar. Face pull bu kasları da çalıştırır; omuz sağlığı için önemli.'},
  lats:{tr:'Kanat',sci:'Latissimus dorsi',yer:'Sırtın yanları ve alt yarısı. Bel ve leğen kemiğinden başlar, koltuk altından geçip kol kemiğinin önüne bağlanır. Vücudun en geniş kası.',is:'Kolu aşağı ve geriye çeker: pulldown, barfiks, row. Sırtı V görünümlü yapar.'},
  erector:{tr:'Bel kasları',sci:'Erector spinae (iliocostalis, longissimus, spinalis)',yer:'Omurganın iki yanında, leğen kemiğinden enseye kadar uzanan uzun kas sütunları.',is:'Gövdeyi dikleştirir ve beli düz tutar. Eğilip kalkarken omurgayı korur.'},
  core:{tr:'Karın',sci:'Rectus abdominis',yer:'Karnın önü. Göğüs kafesinin altından kasık kemiğine iner; "altı kas" görüntüsünü verir.',is:'Gövdeyi öne kıvırır, leğen kemiğini yukarı çeker. Ağır kaldırırken gövdeyi sabitler.'},
  hip_flexor:{tr:'Kalça bükücüler',sci:'Iliopsoas (psoas major + iliacus)',yer:'Karnın derininde. Bel omurlarından ve leğen kemiğinin iç yüzünden uyluk kemiğinin iç-üst kısmına iner.',is:'Kalçayı büker, dizi göğse çeker. Bacak kaldırmada bacağı bu kas kaldırır; karın ise leğen kemiğini yukarı kıvırınca çalışır.'},
  biceps:{tr:'Pazı (ön kol)',sci:'Biceps brachii (uzun baş + kısa baş)',yer:'Üst kolun önü. Kürek kemiğinden iki başla başlar, önkol kemiğine (radius) bağlanır.',is:'Dirseği büker ve avucu yukarı çevirir (supinasyon). Bileği döndürerek curl ve eğik sehpa curl uzun başı çok esnetir.'},
  brachialis:{tr:'Brakialis',sci:'Brachialis',yer:'Pazının altında, kol kemiğinin alt yarısının önünden dirseğin hemen altına (ulna). Dışarıdan pazı ile arka kol arasında görünür.',is:'Avuç hangi yöne bakarsa baksın dirseği büker. Büyüdükçe pazıyı yukarı iter, kolu kalın gösterir; hammer ve ters curl iyi çalıştırır.'},
  forearm:{tr:'Önkol üstü',sci:'Brachioradialis',yer:'Önkolun başparmak tarafı. Kol kemiğinin alt ucundan bileğe (radius) iner.',is:'Dirseği büker, en çok çekiç (hammer) ve üstten tutuşla. Önkolu üstten kalın gösterir.'},
  forearm_flex:{tr:'Önkol iç yüzü',sci:'Bilek bükücüler (flexor carpi radialis, flexor carpi ulnaris, palmaris longus, parmak bükücüler)',yer:'Önkolun avuç tarafı. İç dirsekten bileğe ve parmaklara iner.',is:'Bileği avuç tarafına büker ve kavrar: tutuş gücü.'},
  forearm_ext:{tr:'Önkol dış yüzü',sci:'Bilek açıcılar (extensor carpi radialis longus/brevis, extensor carpi ulnaris)',yer:'Önkolun el sırtı tarafı. Dış dirsekten bileğe iner.',is:'Bileği geriye açar, kavrarken bileği sabitler. Tenis dirseğiyle ilgili kas grubu.'},
  triceps:{tr:'Arka kol',sci:'Triceps brachii (uzun, yan ve iç baş)',yer:'Üst kolun arkası. Uzun baş kürek kemiğinden, öbür ikisi kol kemiğinden başlar; hepsi dirseğe bağlanır. Kolun hacminin büyük kısmıdır.',is:'Dirseği açar (iter). Uzun baş kol baş üstündeyken en çok esner.'},
  quad:{tr:'Ön bacak',sci:'Quadriceps femoris (rectus femoris, vastus lateralis, vastus medialis, vastus intermedius)',yer:'Uyluğun önü. Dört baş kalçadan ve uyluk kemiğinden başlar, diz kapağı üzerinden kaval kemiğine bağlanır.',is:'Dizi açar. Squat, leg press, merdiven çıkma ve sıçramanın ana kası.'},
  rectus_femoris:{tr:'Ön bacağın ortası',sci:'Rectus femoris',yer:'Uyluğun tam ön ortası. Leğen kemiğinden diz kapağına iner; quadriceps\'in iki eklemi geçen tek başı.',is:'Dizi açar ve kalçayı büker. Squat\'ta az, leg extension\'da çok çalışır.'},
  hamstring:{tr:'Arka bacak',sci:'Hamstring: biceps femoris, semitendinosus, semimembranosus',yer:'Uyluğun arkası. Oturma kemiğinden başlar, dizin arkasından kaval ve fibula kemiğine bağlanır.',is:'Dizi büker ve kalçayı açar. Koşu ve ani durmalarda önemli.'},
  glute_max:{tr:'Kalça',sci:'Gluteus maximus',yer:'Kalçanın yüzeydeki büyük kası. Leğen kemiğinin arkasından ve kuyruk sokumundan uyluk kemiğine bağlanır. Vücudun en büyük kası.',is:'Kalçayı açar: çömelmeden kalkma, merdiven, sıçrama. Derin squat\'ta daha çok çalışır.'},
  adductor:{tr:'İç bacak',sci:'Adductor grubu (adductor magnus, longus, brevis, gracilis, pectineus)',yer:'Uyluğun iç yüzü. Kasık kemiğinden uyluk kemiğinin iç-arka kenarına iner.',is:'Bacakları birbirine yaklaştırır, kalçayı dengeler. Yan adımlarda kasığı korur; adductor magnus squat\'ta kalkışa da yardım eder.'},
  gastrocnemius:{tr:'Baldır',sci:'Gastrocnemius (iç ve dış baş)',yer:'Bacağın arkası. Dizin arkasından başlar, Aşil tendonuyla topuğa bağlanır.',is:'Parmak ucuna kaldırır, dizi bükmeye yardım eder.'}
};
// Kısa Latince adlar: haritada ve kart görselinde Türkçenin altında, aynı büyüklükte yazar (07.12.2026, kullanıcı isteği).
const ANAT_LAT={chest:'Pectoralis major',front_delt:'Deltoideus',side_delt:'Deltoideus',rear_delt:'Deltoideus',traps:'Trapezius',upper_back:'Rhomboideus',
  rotator:'Infraspinatus',lats:'Latissimus dorsi',erector:'Erector spinae',core:'Rectus abdominis',hip_flexor:'Iliopsoas',biceps:'Biceps brachii',brachialis:'Brachialis',
  forearm:'Brachioradialis',forearm_flex:'Flexor carpi',forearm_ext:'Extensor carpi',triceps:'Triceps brachii',quad:'Quadriceps',rectus_femoris:'Rectus femoris',
  hamstring:'Biceps femoris',glute_max:'Gluteus maximus',adductor:'Adductores',gastrocnemius:'Gastrocnemius'};
// Kart görselinin üstündeki işaretler: k = kas burada, b = buradan başlar (kemik), s = buraya bağlanır (kemik).
// [x%, y%] 400x480 görsele göre; kemik adları Türkçe ve Latince. Standart anatomi (Gray's Anatomy, OpenStax).
const KAS_BAG={
  adductor:{k:[37,65],b:[47,48,'Kasık kemiği','Os pubis'],s:[31,80,'Uyluk kemiği, iç-arka yüzü','Linea aspera femoris']},
  biceps:{k:[79,48],b:[75,27,'Kürek kemiği','Scapula'],s:[84,65,'Önkolun dış kemiği','Radius']},
  brachialis:{k:[80,52],b:[78,40,'Pazu kemiği, ön yüzü','Humerus'],s:[82,66,'Önkolun iç kemiği','Ulna']},
  chest:{k:[62,52],b:[50,42,'Göğüs ve köprücük kemiği','Sternum, clavicula'],s:[73,47,'Pazu kemiğinin üstü','Humerus']},
  core:{k:[55,70],b:[50,83,'Kasık kemiği','Os pubis'],s:[50,57,'Alt kaburgaların ucu','Cartilagines costales']},
  erector:{k:[60,46],b:[60,79,'Leğen kemiği, kuyruk sokumu','Os sacrum, crista iliaca'],s:[54,12,'Kaburgalar, omurlar','Costae, vertebrae']},
  forearm:{k:[61,33],b:[61,9,'Pazu kemiğinin alt dış kenarı','Humerus'],s:[60,85,'Bilek, başparmak tarafı','Radius']},
  forearm_ext:{k:[47,23],b:[52,8,'Dirseğin dış çıkıntısı','Epicondylus lateralis'],s:[45,77,'İşaret parmağı tarak kemiği','Os metacarpale II']},
  forearm_flex:{k:[47,54],b:[41,23,'Dirseğin iç çıkıntısı','Epicondylus medialis'],s:[56,88,'El tarak kemikleri','Ossa metacarpalia']},
  front_delt:{k:[80,40],b:[72,33,'Köprücük kemiği','Clavicula'],s:[91,56,'Pazu kemiğinin ortası','Tuberositas deltoidea']},
  side_delt:{k:[92,44],b:[85,33,'Omuz başı kemiği','Acromion'],s:[90,57,'Pazu kemiğinin ortası','Tuberositas deltoidea']},
  rear_delt:{k:[86,41],b:[75,33,'Kürek kemiği çıkıntısı','Spina scapulae'],s:[90,55,'Pazu kemiğinin ortası','Tuberositas deltoidea']},
  gastrocnemius:{k:[56,60],b:[56,48,'Uyluk kemiği alt ucu, diz arkası','Condyli femoris'],s:[55,86,'Topuk kemiği (Aşil tendonu)','Calcaneus']},
  glute_max:{k:[57,20],b:[50,12,'Leğen kemiği, kuyruk sokumu','Os ilium, os sacrum'],s:[65,38,'Uyluk kemiğinin üstü','Femur']},
  hamstring:{k:[55,54],b:[51,25,'Oturma kemiği','Tuber ischiadicum'],s:[60,83,'Kamış kemiğinin başı','Caput fibulae']},
  hip_flexor:{k:[41,44],b:[47,27,'Bel omurları','Vertebrae lumbales'],s:[27,75,'Uyluk kemiğinin iç çıkıntısı','Trochanter minor']},
  lats:{k:[45,52],b:[50,80,'Alt sırt omurları, leğen kemiği','Vertebrae, crista iliaca'],s:[25,38,'Pazu kemiği, koltuk altı','Humerus']},
  quad:{k:[42,58],b:[50,17,'Leğen ve uyluk kemiğinin üstü','Os ilium, femur'],s:[52,88,'Diz kapağı → kaval kemiği','Patella, tibia']},
  rectus_femoris:{k:[45,56],b:[42,22,'Leğen kemiğinin ön çıkıntısı','Spina iliaca anterior'],s:[50,77,'Diz kapağı → kaval kemiği','Patella, tibia']},
  rotator:{k:[72,43],b:[65,50,'Kürek kemiğinin arka yüzü','Fossa infraspinata'],s:[85,37,'Pazu kemiğinin başı','Tuberculum majus']},
  traps:{k:[50,48],b:[50,27,'Kafatası tabanı, omurlar','Os occipitale, vertebrae'],s:[70,48,'Köprücük ve kürek kemiği','Clavicula, scapula']},
  triceps:{k:[70,54],b:[68,44,'Kürek kemiği, pazu kemiği arkası','Scapula, humerus'],s:[72,65,'Dirsek ucu','Olecranon (ulna)']},
  upper_back:{k:[55,65],b:[50,56,'Boyun-sırt omurları','Vertebrae C7–T5'],s:[62,75,'Kürek kemiğinin iç kenarı','Margo medialis scapulae']}
};
// Kas kartı görselleri: dosya, yazar, lisans (Wikimedia Commons sayfası: commons.wikimedia.org/wiki/File:<dosya>).
const KAS_GORSEL={
  chest:['Pectoralis major.png','Nikai','CC BY-SA 3.0'],front_delt:['Deltoid muscle frontal.png','Anatomography','CC BY-SA 2.1 JP'],side_delt:['Deltoid muscle frontal.png','Anatomography','CC BY-SA 2.1 JP'],
  rear_delt:['Deltoid muscle back2.png','Anatomography','CC BY-SA 2.1 JP'],traps:['Trapezius back2.png','Anatomography','CC BY-SA 2.1 JP'],upper_back:['Rhomboid muscles back.png','Anatomography','CC BY-SA 2.1 JP'],
  rotator:['Infraspinatus muscle back2.png','Anatomography','CC BY-SA 2.1 JP'],lats:['Latissimus dorsi muscle back.png','Anatomography','CC BY-SA 2.1 JP'],erector:['Gray389 - Erector spinae.png','Henry Vandyke Carter (Gray\'s Anatomy)','kamu malı'],
  core:['Rectus abdominis.png','Nikai','CC BY-SA 3.0'],hip_flexor:['Psoas major muscle01.png','Anatomography','CC BY-SA 2.1 JP'],biceps:['Biceps brachii muscle02.png','Anatomography','CC BY-SA 2.1 JP'],
  brachialis:['Brachialis muscle01.png','Anatomography','CC BY-SA 2.1 JP'],forearm:['Brachioradialis.png','Henry Vandyke Carter (Gray\'s Anatomy)','kamu malı'],forearm_flex:['Flexor-carpi-radialis.png','Gray\'s Anatomy, Selke düzenlemesi','kamu malı'],
  forearm_ext:['Extensor carpi radialis longus.png','Gray\'s Anatomy düzenlemesi','kamu malı'],triceps:['Triceps brachii.png','Nikai','CC BY-SA 3.0'],quad:['Quadriceps.png','Gray\'s Anatomy, Michael Gasperl renklendirmesi','kamu malı'],
  rectus_femoris:['Rectus femoris.png','Gray\'s Anatomy, Uwe Gille düzenlemesi','kamu malı'],hamstring:['Biceps femoris muscle long head.PNG','Mikael Häggström','kamu malı'],glute_max:['Gluteus maximus.png','Nikai','CC BY-SA 3.0'],
  adductor:['Anterior Hip Muscles 2.PNG','Beth ohara','CC BY-SA 3.0'],gastrocnemius:['Gastrocnemius.png','Nikai','CC BY-SA 3.0']
};
const EX_GUIDE={
  '1E42FD5F':{anim:'hack',ana:['quad'],yardimci:['glute_max','hamstring'],not:'Araştırmaya göre iç bacak (adductor) da yardım eder, derin inişte kalça daha çok çalışır.',ozet:'Makinede squat. Ön bacağı en güvenli şekilde ağır yükler; sırt pede yaslı olduğu için bel az yorulur.',
    adimlar:['Sırtını ve kalçanı pede yasla, omuzlar pedlerin altında.','Ayaklar omuz genişliğinde, platformun ortasında, burunlar hafif dışa.','Kilidi aç, karnını sık ve dizleri bükerek 2-3 saniyede in.','Paralel ya da biraz altına kadar in; diz parmak ucunu geçebilir.','Topuk ve ayak ortasından iterek kalk, tepede dizi kilitleme.'],
    hatalar:['Kalçanın pedden kalkması','Yarım tekrar yapmak','Dizlerin içe çökmesi'],isinma:'2 ısınma seti: boş kızak ×10, sonra çalışma kilosunun ~%60\'ı ×5.'},
  '0EB695C9':{anim:'press',ana:['quad'],yardimci:['hamstring','glute_max'],not:'Araştırma kalçayı da ana kas sayıyor, iç bacak da yardım ediyor. En aşağı indikçe kalça daha çok çalışır.',ozet:'Oturarak leg press. Ön bacak ve kalçayı beli yormadan çalıştırır.',
    adimlar:['Otur, sırtını ve başını arkalığa yasla.','Ayaklar platformda omuz genişliğinde.','Tutamakları tut, kilidi aç.','Platformu kontrollü bırak, en aşağıya kadar in.','Dizler ayak yönünde, topuklar basılı; dizi kilitlemeden it.'],
    hatalar:['Kuyruk sokumunun koltuktan kalkması','Dizi içe çökertmek','Yarım tekrar ve fazla kilo'],isinma:'1 ısınma seti.'},
  '11A123F3':{anim:'curl',ana:['hamstring'],yardimci:['gastrocnemius'],not:'Baldır sadece dizi bükerken yardım eder; ayrı baldır hareketi yapmana gerek yok.',ozet:'Oturarak leg curl. Arka bacağı yatarak yapılan curl\'den daha çok büyüttüğü gösterildi (Maeo 2021).',
    adimlar:['Sırtını arkalığa yasla, üst bacak pedi uyluğu sıkıca bastırsın.','Ped ayak bileğinin hemen üstünde, diz makinenin ekseninde.','Ayak uçlarını kendine doğru çek ve topukları aşağı-geriye çek.','Altta arka bacağı 1 saniye sık.','Pedi 2-3 saniyede tam uzanana kadar geri bırak, en uzun noktada esne.'],
    hatalar:['Kalçayı koltuktan kaldırmak','Yarım hareket ve hızlı bırakmak','Beli çukurlaştırmak'],isinma:'1 ısınma seti. Son set tükenişe kadar.'},
  '0B9B92BA':{anim:'rdl',ana:['hamstring'],yardimci:['glute_max','erector','upper_back','lats'],not:'Araştırma kalçayı da ana kas sayıyor. Üst sırt ve kanat barı vücuda yakın tutmak için sabit kasılır, bel düz kalsın diye bel kasları çalışır.',ozet:'Smith makinesinde Romanian deadlift. Kalçadan eğilerek arka bacağın uzun kısmını ve kalçayı çalıştırır.',
    adimlar:['Barı kalça hizasında tut, dizler hafif bükük.','Karnını sık, belini düz tut.','Kalçanı geriye sürerek barı bacağına yakın indir.','Arka bacakta gerilme gelince dur; yere kadar inme.','Kalçanı öne iterek kalk, tepede kalçanı sık.'],
    hatalar:['Beli yuvarlamak','Dizleri büküp squat\'a çevirmek','Barı bacaktan uzaklaştırmak'],isinma:'1 ısınma seti. Tükenişe gitme, 2 tekrar cepte kalsın.'},
  '75A4F6C4':{anim:'ext',ana:['quad'],yardimci:[],not:'Ön bacağın en çok ortadaki rectus femoris kısmını çalıştırır; squat ve leg press bu kısmı az çalıştırır.',ozet:'Leg extension. Squat ve leg press\'in az çalıştırdığı rectus femoris\'i (ön bacağın ortası) iyi çalıştırır.',
    adimlar:['Sırtını arkalığa yasla; sırtlığı biraz geri yatırırsan rectus femoris daha çok gerilir.','Diz makinenin ekseninde, ped ayak bileğinin hemen üstünde.','Ayak uçları karşıya bakarken dizini düz olana kadar aç.','Tepede 1 saniye sık.','Pedi 2-3 saniyede tam bükülene kadar bırak.'],
    hatalar:['Ağırlığı fırlatmak','Kalçayı koltuktan kaldırmak','Yarım hareket'],isinma:'1 ısınma seti. Son set tükenişe kadar.'},
  '8BEBFED6':{anim:'add',ana:['adductor'],yardimci:[],not:'Tenisteki yan adımlarda kasığı korumaya yardım eder.',ozet:'Hip adduction makinesi. İç bacağı çalıştırır; tenisteki yan hareketlerde kasık için iyi.',
    adimlar:['Makineye otur, sırtını arkalığa yasla.','Dizlerin iç tarafını pedlere koy, rahat açabildiğin en geniş açıdan başla.','Gövdeni sabit tutup bacaklarını birbirine doğru sık.','İçte 1 saniye bekle.','Yavaşça geri aç.'],
    hatalar:['Pedleri çarpıp sekmek','Çok ağır yükle hareketi kısaltmak','Beli koltuktan ayırmak'],isinma:'Isınma seti gerekmez.'}
};
// Makinesiz günler (28.11.2026). İpuçları: diyetisyen/plan/haftalik-program-5-gun.md ve genel antrenman bilgisi.
const UST='Tempo: 2-3 sn kontrollü indir, sallanma. Omuzda ya da dirsekte batma olursa bırak.';
const HEVY_MUSCLES=new Set(Object.keys(EX_GUIDE)); // kasları Hevy sayfasından doğrulanan bacak hareketleri; yenilerde genel bilgi
const curlSteps=bar=>[bar?'Barı omuz genişliğinde alttan tut.':'Dambılları yanlarda tut, avuçlar öne baksın.','Dik dur, dirsekler gövdenin yanında sabit.',bar?'Barı dirsekleri oynatmadan omuzlarına doğru kaldır.':'Dambılları omuza doğru kaldır, kalkarken avucu hafif dışa çevir.','Tepede 1 saniye sık.','2-3 saniyede kollar düz olana kadar indir.'];
const curlErr=['Gövdeyle savurmak','Dirsekleri öne kaydırmak','Yarım indirmek'];
Object.assign(EX_GUIDE,{
  '79D0BB3A':{anim:'bench',ana:['chest'],yardimci:['front_delt','triceps'],tempo:UST,not:'Son sette tükenişe gideceksen yanında tutan biri olsun ya da güvenlik barlarını tak.',ozet:'Düz bench\'te barla göğüs presi. Göğsü ağır yükle çalıştıran temel hareket.',
    adimlar:['Bench\'e uzan, gözlerin barın altında olsun; ayaklar yerde sabit.','Barı omuz genişliğinden biraz geniş tut, kürek kemiklerini geriye ve aşağı sıkıştır.','Barı raftan al, kollar düz şekilde omuzlarının üstüne getir.','Barı 2-3 saniyede göğsün alt kısmına indir; dirsekler gövdeye yaklaşık 45 derece.','Göğse değince durmadan geri it, tepede kolu kilitleme.'],
    hatalar:['Barı göğüste sektirmek','Kalçayı bench\'ten kaldırmak','Dirsekleri yana tam açmak (omzu zorlar)'],isinma:'2 ısınma seti: boş bar ×10, sonra çalışma kilosunun ~%60\'ı ×5.'},
  '3601968B':{anim:'bench',alet:'dambil',ana:['chest'],yardimci:['front_delt','triceps'],tempo:UST,ozet:'Düz bench\'te dambıl presi. Bara göre daha derin iner, iki kol ayrı çalışır.',
    adimlar:['Dambılları uyluklarına koyup otur, uzanırken göğsüne getir.','Kürek kemiklerini sıkıştır, ayaklar yerde.','Dambılları göğsün yanından yukarı it.','Tepede birbirine yaklaştır, kolları kilitleme.','2-3 saniyede göğsün yanına kadar indir.'],
    hatalar:['Dambılları yarım indirmek','Dirsekleri yana tam açmak','Kalçayı kaldırmak'],isinma:'1 ısınma seti: çalışma kilosunun yarısıyla ×8.'},
  '07B38369':{anim:'incline',alet:'dambil',ana:['chest'],yardimci:['front_delt','triceps'],tempo:UST,not:'Bench 30-45 derece olsun; dikleştikçe yük göğüsten omza kayar.',ozet:'Eğimli bench\'te dambıl presi. Göğsün üst kısmını çalıştırır.',
    adimlar:['Bench\'i 30-45 dereceye ayarla, dambılları uyluklarına koyup otur.','Sırtını yasla, dambılları göğsünün üst kısmının yanına getir.','Kürek kemiklerini sıkıştır, ayaklar yerde sabit.','Dambılları yukarı it, tepede birbirine yaklaştır ama çarpıştırma.','2-3 saniyede göğsün yanına kadar indir, altta hafif esnemeyi hisset.'],
    hatalar:['Bench\'i çok dik ayarlamak','Dambılları yarım indirmek','Belini bench\'ten çok kaldırmak'],isinma:'1 ısınma seti: çalışma kilosunun yarısıyla ×8.'},
  '651F844C':{anim:'cablecross',ana:['chest'],yardimci:['front_delt'],tempo:UST,not:'Ağır kilo yerine tam hareket ve sıkma önemli.',ozet:'Yüksek makaralardan çapraz kablo fly. Göğsü baştan sona gergin tutar.',
    adimlar:['Makaraları en yükseğe ayarla, iki tutamağı al ve ortada dur.','Bir adım öne çık, gövdeni hafif öne eğ; dirsekler hafif bükük kalsın.','Kolları geniş bir yay çizerek aşağı ve öne getir.','Eller göbek hizasında buluşunca 1 saniye göğsünü sık.','Kolları 2-3 saniyede geri aç, göğüste esneme hissedince dur.'],
    hatalar:['Dirsekleri büküp hareketi prese çevirmek','Gövdeyi sallayarak çekmek','Kolları omzun çok gerisine açmak'],isinma:'Isınma seti gerekmez; ilk seti hafif başla.'},
  '293483AD':{anim:'lowfly',ana:['chest'],yardimci:['front_delt'],tempo:UST,ozet:'Alçak makaralardan aşağıdan yukarı kablo fly. Göğsün üst kısmını çalıştırır.',
    adimlar:['Makaraları en alta ayarla, tutamakları al ve ortada bir adım öne çık.','Kollar aşağıda ve yanlarda, dirsekler hafif bükük.','Kolları yay çizerek öne ve yukarı getir.','Eller göğüs-çene hizasında buluşunca 1 saniye sık.','Yavaşça geri indir.'],
    hatalar:['Dirsekleri bükerek prese çevirmek','Omuzları kaldırmak','Belini geriye bükmek'],isinma:'Isınma seti gerekmez.'},
  '7B8D84E8':{anim:'ohp',ana:['front_delt'],yardimci:['side_delt','triceps','traps'],tempo:UST,not:'Belde ağrı olursa oturarak dambıl prese geç.',ozet:'Ayakta barla omuz presi. Omzun önünü ve yanını ağır yükle çalıştırır.',
    adimlar:['Barı köprücük kemiğinin üstünde, omuz genişliğinde tut; dirsekler barın biraz önünde.','Ayaklar kalça genişliğinde, karnını ve kalçanı sık.','Barı düz yukarı it, bar geçerken başını hafif geri çek.','Tepede bar başının tam üstünde olsun.','2-3 saniyede köprücük kemiğine indir.'],
    hatalar:['Belini geriye bükmek','Barı öne doğru itmek','Bacaklarla yaylanarak itmek'],isinma:'2 ısınma seti: boş bar ×10, çalışma kilosunun ~%60\'ı ×5.'},
  '878CD1D0':{anim:'dbpress',ana:['front_delt'],yardimci:['side_delt','triceps'],tempo:UST,ozet:'Oturarak dambılla omuz presi. Omzun önünü ve yanını çalıştırır, beli ayakta presten az yorar.',
    adimlar:['Bench\'i dik ayarla, dambılları uyluklarına koyup otur.','Dambılları kulak hizasına getir, avuçlar öne baksın.','Sırtını yasla, karnını sık.','Dambılları yukarı it, tepede birbirine yaklaştır.','2-3 saniyede kulak hizasına indir.'],
    hatalar:['Belini bench\'ten ayırıp kavis yapmak','Dambılları yarım indirmek','Dambılları tepede çarpıştırmak'],isinma:'1 ısınma seti: çalışma kilosunun yarısıyla ×8.'},
  '422B08F1':{anim:'lateral',ana:['side_delt'],yardimci:['traps'],tempo:UST,not:'Ağır kilo omzu kaldırıp trapezi çalıştırır; hafif ve kontrollü daha iyi.',ozet:'Dambılla yana açış. Omzun yan kısmını çalıştırır, omuzları genişletir.',
    adimlar:['Dambıllar yanlarda, dirsekler hafif bükük, gövde hafif öne eğik.','Omuzlarını kulaklarından uzak tut.','Kolları yana kaldır; dirsekler ellerden önde gitsin.','Omuz hizasına gelince 1 saniye dur.','2-3 saniyede yavaşça indir.'],
    hatalar:['Gövdeyi sallayıp savurmak','Omuzları kulağa kaldırmak','Omuz hizasının çok üstüne çıkmak'],isinma:'Isınma seti gerekmez.'},
  'DBB91A3C':{anim:'cablefront',ana:['front_delt'],yardimci:['side_delt'],tempo:UST,not:'Tek kol, sırayla: önce bir kolun bütün tekrarları, sonra öbür kol. Hevy\'de tek kol hâli yok, Front Raise (Cable) olarak girilir.',ozet:'Alçak makaradan tek kolla öne kaldırış. Omzun ön kısmını çalıştırır.',
    adimlar:['Makara en altta, tek tutamak takılı; makaraya sırtını dön.','Kablo bacaklarının arasından gelsin, kol düz, dirsek hafif bükük.','Kolu öne, omuz hizasına kadar kaldır.','Omuz hizasında 1 saniye dur.','2-3 saniyede yavaşça indir; bir kol bitince öbürüne geç.'],
    hatalar:['Gövdeyi geriye yatırıp savurmak','Omuz hizasının çok üstüne çıkmak','Omzu kulağa kaldırmak'],isinma:'Isınma seti gerekmez.'},
  'DE68C825':{anim:'cablelateral',ana:['side_delt'],yardimci:['traps'],tempo:UST,not:'Kablo en altta da omzu gergin tutar; kiloyu dambıldan hafif seç.',ozet:'Alçak makaradan tek kolla yana açış. Omzun yan kısmını hareketin her yerinde çalıştırır.',
    adimlar:['Makara en altta; makaraya yan dur, tutamağı uzak elinle tut.','Kablo gövdenin önünden geçsin, dirsek hafif bükük.','Kolu yana kaldır; dirsek elden önde gitsin.','Omuz hizasında 1 saniye dur.','2-3 saniyede yavaşça indir, kiloyu yığına oturtma.'],
    hatalar:['Gövdeyi makaradan uzağa yatırıp savurmak','Omzu kulağa kaldırmak','Altta kabloyu bırakıp gerginliği kaybetmek'],isinma:'Isınma seti gerekmez.'},
  'E5988A0A':{anim:'reardeltdb',ana:['rear_delt'],yardimci:['upper_back'],tempo:UST,not:'Bel yorulursa göğsünü eğimli bench\'e yaslayarak yap.',ozet:'Öne eğilerek dambılla ters fly. Omzun arka kısmını çalıştırır.',
    adimlar:['Dizleri hafif bük, gövdeni kalçadan öne eğ (yere neredeyse paralel); bel düz.','Kollar aşağı sarkık, avuçlar birbirine baksın, dirsekler hafif bükük.','Kolları yana aç; kürek kemiklerini fazla sıkıştırma, omzun arkası çalışsın.','Kollar gövde hizasına gelince 1 saniye dur.','Yavaşça indir.'],
    hatalar:['Gövdeyi kaldırıp savurmak','Dirsekleri çok büküp row\'a çevirmek','Ağır kilo seçmek'],isinma:'Isınma seti gerekmez.'},
  'C315DC2A':{anim:'reardeltc',ana:['rear_delt'],yardimci:['upper_back'],tempo:UST,ozet:'Kablolarla çapraz ters fly. Omzun arkasını baştan sona gergin tutar.',
    adimlar:['İki makarayı omuz hizasına ayarla, kabloları çaprazla: sağ elle sol kabloyu, sol elle sağ kabloyu tut.','Makaraların ortasında dur, kollar önde, omuz hizasında.','Kolları yana ve geriye aç, dirsekler hafif bükük.','Kollar gövde hizasına gelince 1 saniye dur.','Yavaşça öne bırak.'],
    hatalar:['Kürek kemiklerini fazla sıkıp sırta yüklenmek','Gövdeyle geri yaslanmak','Kolları omuz hizasının altına düşürmek'],isinma:'Isınma seti gerekmez.'},
  '93A552C6':{anim:'pushdown',ana:['triceps'],yardimci:[],tempo:UST,ozet:'Yüksek makarada düz barla triceps itişi.',
    adimlar:['Makarayı en yükseğe tak, barı omuz genişliğinde üstten tut.','Dirsekleri gövdenin yanına yapıştır, gövde hafif öne eğik.','Barı dirsekler sabit kalarak aşağı it.','Kollar düz olunca 1 saniye triceps\'i sık.','Ön kol yere paralel olana kadar yavaşça bırak.'],
    hatalar:['Dirsekleri öne-arkaya oynatmak','Gövdeyle bastırmak','Yarım hareket'],isinma:'1 ısınma seti.'},
  'B5EFBF9C':{anim:'ohext',ana:['triceps'],yardimci:[],tempo:UST,not:'Kol baş üstündeyken triceps\'in uzun başı en çok esner; bu yüzden pushdown\'dan daha çok büyütebilir (Maeo 2023).',ozet:'Kabloyla baş üstü triceps uzatma. Triceps\'in uzun başını esneterek çalıştırır.',
    adimlar:['Halatı alçak makaraya tak, makaraya sırtını dön.','Halatı başının arkasında tut, bir ayak önde, gövde hafif öne eğik.','Dirsekler başının yanında, yukarı ve öne baksın.','Dirsekleri oynatmadan kolları öne-yukarı uzat, 1 saniye sık.','Yavaşça başının arkasına bük, triceps\'te esnemeyi hisset.'],
    hatalar:['Dirsekleri yana açmak','Belini bükmek','Yarım hareket'],isinma:'1 ısınma seti.'},
  '6A6C31A5':{anim:'pulldown',ana:['lats'],yardimci:['upper_back','biceps','rear_delt'],tempo:UST,ozet:'Geniş tutuşla göğse çekiş. Kanadı çalıştırır; barfiks yerine en iyi seçenek.',
    adimlar:['Diz pedini uyluklarına oturacak şekilde ayarla.','Barı omuz genişliğinin 1,5 katı genişlikte üstten tut.','Gövdeni hafif geri yatır, göğsünü kaldır.','Kürek kemiklerini aşağı indir ve barı göğsünün üstüne çek.','Kollar tam uzanana kadar yavaşça bırak, üstte kanadı esnet.'],
    hatalar:['Gövdeyi çok geri atıp sallamak','Barı ensenin arkasına çekmek','Yarım çekmek'],isinma:'1 ısınma seti: hafif kiloyla ×10.'},
  '4E5257DE':{anim:'pulldownc',ana:['lats'],yardimci:['biceps','upper_back'],tempo:UST,ozet:'V-barla dar tutuş göğse çekiş. Geniş tutuştan farklı açıyla kanadı çalıştırır.',
    adimlar:['V-barı yüksek makaraya tak, diz pedini ayarla ve otur.','Kollar yukarıda tam uzansın, gövde hafif geri.','Dirsekleri aşağı ve gövdeye doğru çekerek V-barı göğsünün altına getir.','Altta 1 saniye sık.','Yavaşça yukarı bırak, kanadı esnet.'],
    hatalar:['Gövdeyle sallanmak','Yarım çekmek','Omuzları öne düşürmek'],isinma:'1 ısınma seti.'},
  '2EE45F81':{anim:'pulldown1',ana:['lats'],yardimci:['biceps','upper_back'],tempo:UST,not:'Barfiksin yerine. Önce zayıf kolla başla, öbür kol aynı tekrarı yapsın.',ozet:'Tek kolla yüksek makaradan çekiş. Kanadı tam esneterek çalıştırır.',
    adimlar:['Tek tutamağı yüksek makaraya tak, makaranın önüne otur.','Tutamağı tek elle tut, kol yukarıda tam uzansın ve kanat esnesin.','Dirseği kalçana doğru çekerek tutamağı omzunun yanına getir.','Altta 1 saniye kanadı sık.','Yavaşça kol tam uzanana kadar bırak.'],
    hatalar:['Gövdeyi yana bükerek çekmek','Elle çekip biceps\'e yüklenmek','Üstte esnemeden kesmek'],isinma:'Isınma seti gerekmez.'},
  'F1E57334':{anim:'dbrow',ana:['lats','upper_back'],yardimci:['rear_delt','biceps'],tempo:UST,not:'Her kolun setini ayrı yap. Üstte 1 sn sık, 3 saniyede indir; 15 kg hafif geliyorsa tempo zorlaştırır.',ozet:'Bench\'e dayanarak tek kolla dambıl çekişi. Kanadı ve üst sırtı çalıştırır, beli yormaz.',
    adimlar:['Bir el ve aynı taraf dizi bench\'te, öbür ayak yerde.','Gövde yere yakın paralel, bel düz.','Dambıl omzun altında, kol düz başlar.','Dirseği kalçana doğru çek, üstte 1 saniye sık.','3 saniyede kol düz olana kadar indir; bitince öbür kol.'],
    hatalar:['Gövdeyi döndürüp savurmak','Dambılı göğse çekmek','Omzu kulağa kaldırmak'],isinma:'Isınma seti gerekmez.'},
  '55E6546F':{anim:'bbrow',ana:['upper_back','lats'],yardimci:['rear_delt','biceps','erector'],tempo:UST,not:'Bel yorulursa göğüs destekli dambıl row\'a geç.',ozet:'Öne eğik barla çekiş. Üst sırtı ve kanadı ağır yükle çalıştırır.',
    adimlar:['Barı omuz genişliğinde tut, dizleri hafif bük.','Kalçadan öne eğil, gövde yere 30-45 derece; bel düz.','Bar dizlerin hemen önünde aşağı sarkık başlar.','Barı göbeğine çek, dirsekler geriye gitsin, üstte sırtı sık.','Yavaşça kollar düz olana kadar indir.'],
    hatalar:['Beli yuvarlamak','Gövdeyi kaldırıp savurmak','Barı göğse çekmek'],isinma:'1 ısınma seti. Tükenişe gitme, 2 tekrar cepte kalsın.'},
  '0393F233':{anim:'cablerow',ana:['upper_back','lats'],yardimci:['biceps','rear_delt'],tempo:UST,ozet:'V-barla oturarak kablo çekişi. Üst sırtı ve kanadı beli yormadan çalıştırır.',
    adimlar:['Otur, ayaklarını platforma koy, dizler hafif bükük.','V-barı tut; kollar önde uzanmış, gövde hafif öne.','Gövdeni dikleştir ve V-barı göbeğine çek; dirsekler gövdeye yakın.','Geride kürek kemiklerini 1 saniye sık.','Kollar uzanana kadar yavaşça bırak, sırtta esnemeyi hisset.'],
    hatalar:['Gövdeyi çok geri atıp sallamak','Beli yuvarlamak','Omuzları kulağa kaldırmak'],isinma:'1 ısınma seti.'},
  '9273BA17':{anim:'pullover',ana:['lats'],yardimci:['triceps','rear_delt'],tempo:UST,ozet:'Halatla kollar düz aşağı çekiş. Kanadı biceps\'i yormadan çalıştırır.',
    adimlar:['Halatı yüksek makaraya tak, iki ucundan tut, bir adım geri çekil.','Kalçadan hafif öne eğil; kollar önde-yukarıda, dirsekler hafif bükük.','Kolları düz tutarak halatı uyluklarına doğru indir.','Altta kanadı 1 saniye sık.','Kollar baş hizasına çıkana kadar yavaşça bırak, kanatta esnemeyi hisset.'],
    hatalar:['Dirsekleri büküp triceps itişine çevirmek','Gövdeyi sallamak','Üstte omuzları kulağa kaldırmak'],isinma:'Isınma seti gerekmez.'},
  '01A35BF9':{anim:'bicurl',alet:'ez',ana:['biceps'],yardimci:['brachialis','forearm'],tempo:UST,ozet:'EZ barla biceps curl. Bileği düz bardan daha az zorlar.',adimlar:curlSteps(true).map((s,i)=>i?s:'EZ barı omuz genişliğinde, eğimli yerlerinden alttan tut.'),hatalar:curlErr,isinma:'1 ısınma seti.'},
  '37FCC2BB':{anim:'bicurl',alet:'dambil',ana:['biceps'],yardimci:['brachialis','forearm'],tempo:UST,ozet:'Dambılla biceps curl. İki kol ayrı çalışır.',adimlar:curlSteps(false),hatalar:curlErr,isinma:'Isınma seti gerekmez.'},
  'A5AC6449':{anim:'bicurl',ana:['biceps'],yardimci:['brachialis','forearm'],tempo:UST,ozet:'Düz barla biceps curl.',adimlar:curlSteps(true),hatalar:curlErr,isinma:'1 ısınma seti.'},
  // Kadir'in kol hareketleri (28.11.2026). Kaslar ve ipuçları: diyetisyen/arastirma/ust-vucut/cekis-hareketler.json ve itis-hareketler.json.
  'C01F58D1':{anim:'inclinehammer',alet:'dambil',ana:['brachialis','biceps'],yardimci:['forearm'],tempo:UST,not:'Omuz gerilirse sehpayı 45 yerine 60 dereceye kaldır. Programda iki kez var: EZ curl\'den önce ve sonra (Kadir\'deki gibi).',ozet:'Eğik sehpada oturarak, avuçlar birbirine bakarak dambıl curl. Kollar gövdenin arkasından başladığı için pazı ve brakialis uzun hâlde çalışır.',
    adimlar:['Sehpayı 45-60 dereceye ayarla, otur ve sırtını yasla.','Dambıllar yanlarda sarkık, avuçlar birbirine baksın; kollar gövdenin biraz arkasında.','Dirsekler geride sabit kalsın, dambılları omza doğru kaldır.','Tepede 1 saniye sık.','2-3 saniyede tam açılana kadar indir.'],
    hatalar:['Dirseği öne kaçırmak','Sehpadan kalkıp sallanmak','Altta tam açmamak'],isinma:'İlk turda 1 ısınma seti.'},
  '9F48F858':{anim:'revcurl',ana:['forearm','brachialis'],yardimci:['biceps','forearm_ext'],tempo:UST,not:'Dış dirsekte ağrı olursa hammer curl\'e dön.',ozet:'Alçak makarada düz barla, üstten tutuşla curl. Önkolun üst tarafını ve brakialisi çalıştırır.',
    adimlar:['Alçak makaraya düz bar tak, barı omuz genişliğinde üstten (avuçlar aşağı) tut.','Dik dur, dirsekler gövdenin yanında, bilek düz.','Dirsekleri oynatmadan barı göğsüne doğru kaldır.','Tepede 1 saniye dur.','Yavaşça indir.'],
    hatalar:['Bileği geriye bükmek','Gövdeyle sallanmak','Fazla kilo'],isinma:'Isınma seti gerekmez.'},
  'DDB29047':{anim:'btbwrist',ana:['forearm_flex'],yardimci:[],tempo:'Tempo: yavaş ve kontrollü. Bilekte ya da dirsekte batma olursa bırak.',not:'Hevy\'de kablo sürümü yok; Hevy bağlantısı bar sürümüne gider, kaydı oradan gir.',ozet:'Alçak makaraya sırtını dönüp barı arkada tutarak bilek curl. Önkolun iç yüzünü (bilek bükücüleri) çalıştırır.',
    adimlar:['Alçak makaraya düz bar tak, makaraya sırtını dön.','Barı arkanda, avuçların bacaklarına bakacak şekilde tut; kollar düz.','Sadece bileği bükerek barı yukarı kıvır.','Bar parmak uçlarına kayarsa tekrar avucuna topla.','Yavaşça indir.'],
    hatalar:['Çok ağır kiloyla bileği zorlamak','Hızlı yapmak','Dirsekleri bükmek'],isinma:'Isınma seti gerekmez.'},
  'btb-ters':{anim:'btbwrist',ters:true,ana:['forearm_ext'],yardimci:[],tempo:'Tempo: yavaş ve kontrollü. Bilekte ya da dirsekte batma olursa bırak.',not:'Hevy\'de ayrı bir hareket değil: Kadir gibi Behind the Back Wrist Curl (Barbell) olarak gir, nota "ters tutuş" yaz. Bilek açıcılar tenis dirseği için de önemli, hafif tut.',ozet:'Arkadan bilek curl\'ün üstten tutuşlusu. Önkolun dış yüzünü (bilek açıcıları) çalıştırır.',
    adimlar:['Alçak makaraya sırtını dön, barı arkanda üstten tut (avuçlar arkaya baksın).','Kollar düz, omuzlar gevşek.','Sadece bileği geriye-yukarı aç.','Tepede 1 saniye dur.','Yavaşça indir.'],
    hatalar:['Kolu sallamak','Ağır kilo','Hızlı yapmak'],isinma:'Isınma seti gerekmez.'},
  '875F585F':{anim:'skull',ana:['triceps'],yardimci:[],tempo:UST,not:'Dirsek hassaslaşırsa 15-20 tekrara in ya da kabloyla baş üstü uzatmaya geç.',ozet:'Bench\'te uzanarak barla triceps uzatma. Kollar başın arkasına doğru gittiği için triceps\'in uzun başı da esner.',
    adimlar:['Bench\'e uzan, EZ barı omuzlarının üstünde kollar dik tut.','Üst kolları hafif başa doğru eğ ve orada sabitle.','Dirsekleri bükerek barı alnının üstüne, başının arkasına doğru 2-3 saniyede indir.','Dirsek açısını koruyarak kolları geri aç.','Üst kolu oynatmadan tekrarla.'],
    hatalar:['Dirsekleri yana açmak','Çok ağır kilo','Barı alnına dik indirip gerilimi bırakmak'],isinma:'1 ısınma seti.'},
  '94B7239B':{anim:'pushdown',alet:'halat',ana:['triceps'],yardimci:[],tempo:UST,ozet:'Yüksek makarada halatla triceps itişi. Bileği düz bardan az zorlar.',
    adimlar:['Halatı yüksek makaraya tak, iki ucundan tut.','Dirsekleri gövdenin yanına yapıştır, gövde hafif öne eğik.','Halatı aşağı it, altta uçları dışa ayır.','Kollar düz olunca 1 saniye sık.','Ön kol yere paralel olana kadar yavaşça bırak.'],
    hatalar:['Gövdeyi sallamak','Dirseği öne taşımak','Yarım hareket'],isinma:'Isınma seti gerekmez.'},
  '2B4B7310':{anim:'rdlbar',ana:['hamstring'],yardimci:['glute_max','erector'],slots:{x:8,y:34,anchor:'start'},ozet:'Barla Romanian deadlift. Kalçadan eğilerek arka bacağı ve kalçayı çalıştırır.',
    adimlar:['Barı kalça hizasında tut, dizler hafif bükük.','Karnını sık, belini düz tut.','Kalçanı geriye sürerek barı bacağına yakın indir.','Arka bacakta gerilme gelince dur; genelde diz altı.','Kalçanı öne iterek kalk, tepede kalçanı sık.'],
    hatalar:['Beli yuvarlamak','Dizleri büküp squat\'a çevirmek','Barı bacaktan uzaklaştırmak'],isinma:'1-2 ısınma seti. Tükenişe gitme, 2 tekrar cepte kalsın.'},
  'B5D3A742':{anim:'bss',ana:['quad'],yardimci:['glute_max','adductor'],not:'Ön ayak biraz daha öndeyse ve gövde öne eğikse kalça daha çok çalışır.',ozet:'Arka ayak bench\'te, dambılla tek bacak squat. Ön bacağı ve kalçayı tek tek çalıştırır.',
    adimlar:['Bench\'ten bir büyük adım öne çık, arka ayağının üstünü bench\'e koy.','Dambıllar yanlarda, gövde dik ya da hafif öne.','Ön dizini bükerek arka diz yere yaklaşana kadar in.','Ön ayağın topuğu ve ortasıyla iterek kalk.','Bir bacağın setini bitir, sonra diğerine geç.'],
    hatalar:['Ön dizin içe çökmesi','Ön topuğun yerden kalkması','Arka bacakla itmek'],isinma:'1 ısınma seti: dambılsız ×8 her bacak.'}
});
// 6.0 genel salon programında rehberi olmayan hareketler (07.12.2026). Kaslar: Hevy kataloğu ve free-exercise-db, gerekirse genel anatomi bilgisi.
// anim:null: kodla çizilmiş animasyon yok; Flow videosu gelene kadar pencerede fotoğraf görünür.
Object.assign(EX_GUIDE,{
  'BE640BA0':{anim:null,ana:['rear_delt','upper_back'],yardimci:['rotator','traps','biceps'],tempo:UST,not:'Hafif kiloyla, sıkarak yap. Omuz sağlığı için de iyi bir hareket.',ozet:'Halatla yüze çekiş. Arka omzu, kürek arasını ve omzu dışa döndüren küçük kasları çalıştırır.',
    adimlar:['Halatı yüksek makaraya (göz hizasının biraz üstü) tak, iki ucunu avuçlar aşağı bakacak şekilde tut.','Bir adım geri çekil, kollar önde düz, gövde dik.','Halatı yüzüne doğru çek; dirsekler omuz hizasında ve yanlara açık.','Sonda halatın uçlarını kulaklarının yanına ayır, elleri geriye döndür, 1 saniye sık.','Kollar düz olana kadar yavaşça bırak.'],
    hatalar:['Ağır kiloyla gövdeyi geriye atmak','Dirsekleri aşağı düşürüp row\'a çevirmek','Omuzları kulağa kaldırmak'],isinma:'Isınma seti gerekmez.'},
  'ABEC557F':{anim:null,ana:['traps'],yardimci:['forearm_flex'],tempo:'Tempo: yukarıda 1 sn sık, yavaş indir. Boyunda batma olursa bırak.',ozet:'Dambılla omuz silkme. Trapezin üst kısmını çalıştırır; boyun-omuz arası dolgunlaşır.',
    adimlar:['Dambılları yanlarda tut, avuçlar gövdeye baksın, kollar düz.','Dik dur, başını öne uzatma.','Omuzlarını düz yukarı, kulaklarına doğru kaldır.','Tepede 1 saniye sık.','Yavaşça tam aşağı indir, trapezi esnet.'],
    hatalar:['Omuzları çevirmek (gereksiz, eklemi zorlar)','Dirsekleri bükmek','Başı öne düşürmek'],isinma:'Isınma seti gerekmez.'},
  '98237BA2':{anim:null,ana:['core','hip_flexor'],yardimci:[],tempo:'Tempo: sallanmadan, 2 sn yavaş indir.',not:'Bacağı kaldıran kalça bükücülerdir; karnı çalıştırmak için tepede kalçanı öne kıvır, sadece dizi kaldırma.',ozet:'Paralel barlarda (dip istasyonu) havada asılı dururken dizleri göğse çekme. Karnın alt kısmını ve kalça bükücüleri çalıştırır.',
    adimlar:['Kollarını pedlere ya da barlara dayayıp havada dur, sırtın arkalığa yaslı.','Bacaklar aşağı sarkık, omuzlar kulaktan uzak.','Dizlerini bükerek göğsüne çek.','Tepede kalçanı hafifçe öne kıvır ve karnını 1 saniye sık.','Bacakları yavaşça indir, sallanma.'],
    hatalar:['Bacakları savurup sallanmak','Sadece dizi kaldırıp kalçayı kıvırmamak','Omuzları kulağa çökertmek'],isinma:'Isınma seti gerekmez.'},
  '1DF4A847':{anim:null,ana:['upper_back','lats'],yardimci:['rear_delt','biceps'],tempo:UST,not:'Göğüs pede dayalı olduğu için bel yorulmaz; sırtı ağır çalıştırmanın güvenli yolu.',ozet:'Göğüs destekli makinede çekiş. Kürek arasını ve kanadı beli yormadan çalıştırır.',
    adimlar:['Koltuğu, göğsün pede dayanınca tutamaklara kollar düz uzanacak yüksekliğe ayarla.','Göğsünü pede yasla, tutamakları tut.','Dirsekleri geriye çekerek tutamakları gövdene getir.','Geride kürek kemiklerini 1 saniye sık.','Kollar uzanana kadar yavaşça bırak, sırtta esnemeyi hisset.'],
    hatalar:['Göğsü pedden kaldırıp gövdeyle çekmek','Omuzları kulağa kaldırmak','Yarım çekmek'],isinma:'1 ısınma seti.'},
  '091737FA':{anim:null,ana:['erector'],yardimci:['glute_max','hamstring'],tempo:'Tempo: yavaş ve kontrollü. Belde batma olursa bırak.',not:'Plakayı göğsüne sarıl. Tepede beli geriye bükme, gövde bacaklarla düz bir çizgide dursun.',ozet:'Ağırlıkla sırt uzatma (hiperekstansiyon sehpası). Bel kaslarını, kalçayı ve arka bacağı çalıştırır.',
    adimlar:['Sehpayı, kalça kemiğin pedin hemen üstünde kalacak şekilde ayarla; ayaklar sabit.','Plakayı göğsüne sarıl.','Beli düz tutarak kalçadan öne eğil, arka bacakta gerilme gelince dur.','Kalçanı ve belini sıkarak gövdeni bacaklarla düz çizgiye kaldır.','Tepede 1 saniye dur, yavaşça in.'],
    hatalar:['Tepede beli geriye bükmek','Hızlı sallanmak','Çok ağır plaka'],isinma:'İlk seti ağırlıksız yap.'},
  '8BAB2735':{anim:null,alet:'dambil',ana:['biceps'],yardimci:['brachialis','forearm'],tempo:UST,not:'Bileği döndürmek (avuç yukarı ve dışa) pazının asıl işi olan supinasyonu ekler; altta avuç birbirine bakarak başla.',ozet:'Eğik sehpada oturarak bileği döndürerek dambıl curl. Kollar gövdenin arkasından başladığı için pazının uzun başı çok esner.',
    adimlar:['Sehpayı 45-60 dereceye ayarla, otur ve sırtını yasla.','Dambıllar yanlarda sarkık, avuçlar birbirine baksın; kollar gövdenin biraz arkasında.','Dirsekleri oynatmadan kaldırırken avucunu yukarı ve dışa çevir.','Tepede serçe parmağını dışa çevirip 1 saniye sık.','2-3 saniyede tam açılana kadar indir, avuç yeniden içe dönsün.'],
    hatalar:['Dirseği öne kaçırmak','Sehpadan kalkıp sallanmak','Altta tam açmamak'],isinma:'Isınma seti gerekmez (önceki curl ısıtır).'},
  'D04AC939':{anim:null,ana:['quad','glute_max'],yardimci:['adductor','erector','core'],tempo:'Tempo: 2-3 sn kontrollü in, altta zıplatma. Dizde ya da belde batma olursa bırak.',not:'Son sette tükenişe gideceksen güvenlik barlarını tak ya da yanında biri dursun. Derin indikçe kalça ve iç bacak daha çok çalışır.',ozet:'Serbest barla squat. Ön bacağı ve kalçayı ağır yükle çalıştıran temel hareket; gövdeyi de güçlendirir.',
    adimlar:['Barı trapezin üstüne yerleştir, omuz genişliğinden geniş tut, kürek kemiklerini sık.','Raftan al, 2 adım geri çık; ayaklar omuz genişliğinde, burunlar hafif dışa.','Derin nefes al, karnını sık; kalçayı geri ve aşağı göndererek in.','Dizler ayak yönünde; paralel ya da biraz altına kadar in.','Topuk ve ayak ortasından iterek kalk, gövde açısını koru.'],
    hatalar:['Dizlerin içe çökmesi','Topuğun kalkması','Beli yuvarlamak ya da kalçayı önce kaldırmak'],isinma:'2 ısınma seti: boş bar ×10, çalışma kilosunun ~%60\'ı ×5.'},
  '22578A94':{anim:null,ana:['adductor'],yardimci:[],tempo:UST,not:'Tenisteki yan adımlarda kasığı korumaya yardım eder. Bir bacak bitince öbürüne geç.',ozet:'Alçak makarada tek bacakla bacağı içe çekme. İç bacağı (adductor) çalıştırır.',
    adimlar:['Ayak bileği bandını alçak makaraya tak, makaraya yan dur ve bandı yakın bacağına geçir.','Makaraya tutun; bacak makaraya doğru açık başlar.','Bacağı düz tutarak öbür bacağın önünden geçecek şekilde içe çek.','İçte 1 saniye sık.','Yavaşça geri aç.'],
    hatalar:['Gövdeyi yana yatırmak','Hızlı sallamak','Dizi bükmek'],isinma:'Isınma seti gerekmez.'},
  '9237BAD1':{anim:null,ana:['front_delt'],yardimci:['side_delt','triceps'],tempo:UST,not:'Makine yolu sabit olduğu için tükenişe güvenle gidilir.',ozet:'Makinede omuz presi. Omzun önünü ve yanını çalıştırır; denge gerektirmez.',
    adimlar:['Koltuğu, tutamaklar omuz hizasında olacak şekilde ayarla.','Sırtını yasla, tutamakları omuz genişliğinde tut.','Tutamakları yukarı it, kolları kilitleme.','Tepede 1 saniye dur.','2-3 saniyede omuz hizasına indir.'],
    hatalar:['Sırtı pedden ayırıp beli bükmek','Yarım indirmek','Dirsekleri çok geriye açmak'],isinma:'1 ısınma seti: çalışma kilosunun yarısıyla ×8.'},
  'D5D0354D':{anim:null,ana:['side_delt'],yardimci:['traps'],tempo:UST,not:'Pedi kolunun dışına, dirseğin hemen üstüne koy; elle değil dirsekle kaldır.',ozet:'Makinede yana açış. Omzun yan kısmını hareketin her yerinde gergin tutar.',
    adimlar:['Koltuğu, omzun makinenin dönme ekseninde olacak şekilde ayarla.','Kolların dış yüzünü pedlere yasla, tutamakları hafifçe tut.','Kolları yana, omuz hizasına kadar kaldır.','Tepede 1 saniye dur.','2-3 saniyede yavaşça indir.'],
    hatalar:['Omuzları kulağa kaldırmak','Gövdeyi sallamak','Omuz hizasının çok üstüne çıkmak'],isinma:'Isınma seti gerekmez.'},
  '8293E554':{anim:null,alet:'dambil',ana:['front_delt'],yardimci:['side_delt','chest'],tempo:UST,not:'Ön omuz preslerde zaten çalışır; hafif ve kontrollü yap.',ozet:'Dambılla öne kaldırış. Omzun ön kısmını çalıştırır.',
    adimlar:['Dambıllar uyluklarının önünde, avuçlar aşağı ya da birbirine bakıyor.','Dik dur, dirsekler hafif bükük.','Dambılları öne, omuz hizasına kadar kaldır (iki kol birlikte ya da sırayla).','Omuz hizasında 1 saniye dur.','2-3 saniyede yavaşça indir.'],
    hatalar:['Gövdeyi geriye atıp savurmak','Omuz hizasının çok üstüne çıkmak','Omzu kulağa kaldırmak'],isinma:'Isınma seti gerekmez.'}
});
// Aynı Hevy kimliğini paylaşıp farklı yapılan hareketlerin kendi rehberi (Hevy bağlantısı yine ortak kimliğe gider).
const GUIDE_BY_NAME={'behind the back reverse wrist curl (cable)':'btb-ters'};
const exGuide = name => { const id=hevyId(name), key=GUIDE_BY_NAME[hevyKey(name)] || id;return key && EX_GUIDE[key] ? {id:key,hevy:id,...EX_GUIDE[key]} : null; };
// Google Flow animasyonları (29.11.2026, kullanıcı: "Hevy'deki gibi kaslı adam, çalışan kas kırmızı"). Flow'da kullanıcının hesabıyla üretildi:
// kare Nano Banana, 4 sn video Omni 1.2 Flash; ileri-geri döngü. Hevy'nin videoları kullanılmadı. Dosyalar data/flow/<Hevy kimliği>.jpg ve .mp4;
// ters bilek curl aynı Hevy kimliğini paylaştığı için "-ters" ekiyle ayrı. Komutlar: flow-videolar/komutlar.md.
const FLOW_MEDIA=new Set(['0FBF7195','3A6FA3D1','651F844C','B09A1304','DE68C825','875F585F','94B7239B','93A552C6','23A48484','6A6C31A5','55E6546F','F1E57334','0393F233','C01F58D1','01A35BF9','9F48F858','DDB29047','DDB29047-ters',
  '293483AD','DBB91A3C','BE640BA0','0B841777','914F3A96','4E5257DE','2B4B7310','B5D3A742','1E42FD5F','0EB695C9','11A123F3','0B9B92BA','75A4F6C4','8BEBFED6',
  // 6.0 genel salon (07.12.2026, Flow; aynı tarz). Son üçü Flow PRO hesabında üretildi.
  '79D0BB3A','07B38369','422B08F1','ABEC557F','98237BA2','1DF4A847','9273BA17','091737FA','8BAB2735','D04AC939','9237BAD1','C315DC2A',
  '22578A94','D5D0354D','8293E554']);
const flowKey = name => { const id=hevyId(name);if(!id)return null;const k=exGuide(name)?.ters?id+'-ters':id;return FLOW_MEDIA.has(k)?k:null; };
const AL={shin:32,thigh:34,trunk:44,up:21,fore:19,foot:11}, ANIM_FRAMES=48, ANIM_DUR='4.4s';
const C={bg:'#15171c',floor:'#2b2f37',mach:'#566070',machL:'#7d8796',body:'#b7bdc9',far:'#6c7482',prim:'#ff3b30',sec:'#ff9f0a',txt:'#c9ced6'};
const MUSCLE_SHORT={quad:'Ön bacak',rectus_femoris:'Rectus femoris',hamstring:'Arka bacak',glute_max:'Kalça',adductor:'İç bacak',erector:'Bel',core:'Karın',gastrocnemius:'Baldır',upper_back:'Üst sırt',lats:'Kanat',chest:'Göğüs',front_delt:'Ön omuz',side_delt:'Yan omuz',rear_delt:'Arka omuz',traps:'Trapez',triceps:'Arka kol',biceps:'Pazı',forearm:'Önkol',brachialis:'Brakialis',forearm_flex:'Önkol iç',forearm_ext:'Önkol dış',hip_flexor:'Kalça bükücü',rotator:'Döndürücü'};
const vdir=a=>[Math.cos(a*Math.PI/180),Math.sin(a*Math.PI/180)];
const vadd=(p,v,k=1)=>[p[0]+v[0]*k,p[1]+v[1]*k];
const vrot=v=>[-v[1],v[0]];
const vunit=(a,b)=>{const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy) || 1;return [dx/d,dy/d];};
const f1=n=>{const r=Math.round(n*10)/10;return (r===0?0:r).toString();};
const pt=p=>f1(p[0])+' '+f1(p[1]);
function mixPose(A,B,t) { const o={};for(const k in A)o[k]=Array.isArray(A[k])?A[k].map((v,i)=>v+(B[k][i]-v)*t):typeof A[k]==='number'?A[k]+(B[k]-A[k])*t:A[k];return o; }
function solvePose(p) {
  const hip=p.hip;let knee,ankle;
  if(p.ankle){
    ankle=p.ankle;const u=vunit(ankle,hip),d=Math.min(Math.hypot(hip[0]-ankle[0],hip[1]-ankle[1]),AL.shin+AL.thigh-.01);
    const a=(AL.shin*AL.shin-AL.thigh*AL.thigh+d*d)/(2*d),h=Math.sqrt(Math.max(0,AL.shin*AL.shin-a*a));
    knee=vadd(vadd(ankle,u,a),vrot(u),h);
  } else { knee=vadd(hip,vdir(p.thigh),-AL.thigh);ankle=vadd(knee,vdir(p.shin),-AL.shin); }
  const sh=vadd(hip,vdir(p.trunk),AL.trunk), neck=vadd(sh,vdir(p.trunk),5), head=vadd(sh,vdir(p.trunk),13), toe=vadd(ankle,vdir(p.foot),AL.foot);
  let elbow,hand;
  if(p.hd)[elbow,hand]=ik2(sh,vadd(sh,p.hd),AL.up,AL.fore,p.bend || 1);
  else if(p.hand){hand=p.hand(sh);elbow=vadd([(sh[0]+hand[0])/2,(sh[1]+hand[1])/2],vrot(vunit(sh,hand)),-1.5);}
  else {elbow=vadd(sh,vdir(p.up),AL.up);hand=vadd(elbow,vdir(p.fore),AL.fore);}
  const j={hip,knee,ankle,toe,sh,neck,head,elbow,hand,trunk:p.trunk};
  // Uzak kol ayrı hareket ederse (tek kol çekiş) ve arka bacak bench'teyse (Bulgarian split squat) kendi açıları.
  if(p.fhd){const fs=vadd(sh,FAR);[j.fElbow,j.fHand]=ik2(fs,vadd(fs,p.fhd),AL.up,AL.fore,p.bend || 1);}
  if(p.rAnkle){[j.rKnee,j.rAnkle]=ik2(vadd(hip,FAR),p.rAnkle,AL.thigh,AL.shin,-1);j.rToe=vadd(j.rAnkle,vdir(p.rFoot),AL.foot);}
  return j;
}
// İki parçalı uzuv: a'dan hedefe; bend +1/-1 dirseğin (dizin) hangi yana kırılacağı.
function ik2(a,target,l1,l2,bend) {
  const u=vunit(a,target),d=Math.max(2.5,Math.min(Math.hypot(target[0]-a[0],target[1]-a[1]),l1+l2-.01)),x=(l1*l1-l2*l2+d*d)/(2*d),h=Math.sqrt(Math.max(0,l1*l1-x*x)),m=vadd(vadd(a,u,x),vrot(u),h*bend);
  return [m,vadd(m,vunit(m,target),l2)];
}
const L=(a,b,w,c,cap='round')=>['line',{x1:f1(a[0]),y1:f1(a[1]),x2:f1(b[0]),y2:f1(b[1])},`stroke="${c}" stroke-width="${w}" stroke-linecap="${cap}"`];
const O=(c,r,fill,extra='')=>['circle',{cx:f1(c[0]),cy:f1(c[1])},`r="${r}" fill="${fill}" ${extra}`];
const R=(x,y,w,h,fill,rx=2)=>['rect',{x:f1(x),y:f1(y)},`width="${w}" height="${h}" rx="${rx}" fill="${fill}"`];
// Uzuv: iki ucu yuvarlak, kalından inceye konik gövde (a ucu ra, b ucu rb yarıçaplı).
function capsule(a,b,ra,rb,fill) {
  const u=vunit(a,b),n=vrot(u);
  return ['path',{d:`M${pt(vadd(a,n,ra))}L${pt(vadd(b,n,rb))}A${rb} ${rb} 0 0 0 ${pt(vadd(b,n,-rb))}L${pt(vadd(a,n,-ra))}A${ra} ${ra} 0 0 0 ${pt(vadd(a,n,ra))}Z`},`fill="${fill}"`];
}
// Kas karnı: uzvun ön (+1) ya da arka (-1) yüzünde iğ biçimli şekil; w büyüdükçe kas şişer.
function belly(a,b,side,off,s0,s1,w,c,op) {
  const u=vunit(a,b),n=vrot(u),len=Math.hypot(b[0]-a[0],b[1]-a[1]),at=(s,o)=>vadd(vadd(a,u,len*s),n,side*o),m=(s0+s1)/2;
  return {el:['path',{d:`M${pt(at(s0,off))}Q${pt(at(m,off+w))} ${pt(at(s1,off))}Q${pt(at(m,off-w*.55))} ${pt(at(s0,off))}Z`,opacity:f1(op)},`fill="${c}"`],anchor:at(m,off+w*.6),normal:vadd([0,0],n,side)};
}
const roleOf=(g,m)=>g.ana.includes(m)?'prim':g.yardimci.includes(m)?'sec':'';
const opOf=(r,t)=>r==='prim'?.55+.45*t:.35+.35*t;
function muscleParts(j,g,t) {
  const out=[],k=1+.3*t, add=(m,fn)=>{const r=roleOf(g,m);if(r)out.push({m,r,...fn(C[r],opOf(r,t))});};
  add('erector',(c,o)=>belly(j.hip,j.sh,-1,5.5,.05,.55,2.6*k,c,o));
  add('upper_back',(c,o)=>belly(j.hip,j.sh,-1,6.5,.68,1.02,2.6*k,c,o));
  add('lats',(c,o)=>belly(j.hip,j.sh,-1,1.5,.42,.86,3*k,c,o));
  add('core',(c,o)=>belly(j.hip,j.sh,1,5.5,.1,.55,2.6*k,c,o));
  add('glute_max',(c,o)=>belly(j.knee,j.hip,-1,3.5,.72,1.16,4.6*k,c,o));
  add('hamstring',(c,o)=>belly(j.knee,j.hip,-1,1.6,.1,.84,4.4*k,c,o));
  const q=roleOf(g,'quad') || roleOf(g,'rectus_femoris');
  if(q)out.push({m:roleOf(g,'quad')?'quad':'rectus_femoris',r:q,...belly(j.knee,j.hip,1,1.6,.1,.88,4.6*k,C[q],opOf(q,t))});
  add('adductor',(c,o)=>belly(j.knee,j.hip,-1,-.6,.42,.96,2.6*k,c,o));
  add('gastrocnemius',(c,o)=>belly(j.ankle,j.knee,-1,1.4,.5,.93,3.3*k,c,o));
  // Üst vücut (28.11.2026). Kolda +1 arka yüz (triceps), -1 ön yüz (biceps); kol kasları kolun üstüne çizilir.
  add('chest',(c,o)=>belly(j.hip,j.sh,1,4.6,.6,.97,3.6*k,c,o));
  add('traps',(c,o)=>belly(j.hip,j.sh,-1,3.4,.86,1.14,2.6*k,c,o));
  const arm=(m,fn)=>add(m,(c,o)=>({...fn(c,o),arm:true}));
  arm('front_delt',(c,o)=>belly(j.sh,j.elbow,-1,.4,-.16,.46,3.4*k,c,o));
  arm('side_delt',(c,o)=>belly(j.sh,j.elbow,1,-.45,-.22,.44,4*k,c,o));
  arm('rear_delt',(c,o)=>belly(j.sh,j.elbow,1,.4,-.16,.46,3.4*k,c,o));
  arm('triceps',(c,o)=>belly(j.sh,j.elbow,1,.6,.24,.94,3.6*k,c,o));
  arm('biceps',(c,o)=>belly(j.sh,j.elbow,-1,.6,.28,.92,3.8*k,c,o));
  arm('forearm',(c,o)=>belly(j.elbow,j.hand,-1,.4,.04,.62,3*k,c,o));
  arm('brachialis',(c,o)=>belly(j.sh,j.elbow,-1,-.5,.56,1.02,3*k,c,o));
  arm('forearm_flex',(c,o)=>belly(j.elbow,j.hand,-1,.3,.1,.85,2.8*k,c,o));
  arm('forearm_ext',(c,o)=>belly(j.elbow,j.hand,1,.3,.1,.85,2.8*k,c,o));
  return [...out.filter(p=>p.r==='prim'),...out.filter(p=>p.r!=='prim')];
}
const FAR=[2.5,-2.2];
function bodyEls(j,t,g,back=[],front=[]) {
  const f=p=>vadd(p,FAR), parts=muscleParts(j,g,t), fe=j.fElbow || f(j.elbow), fh=j.fHand || f(j.hand), fk=j.rKnee || f(j.knee), fa=j.rAnkle || f(j.ankle), ft=j.rToe || f(j.toe);
  const els=[...back,
    capsule(f(j.sh),fe,3.6,3,C.far),capsule(fe,fh,3,2.4,C.far),
    capsule(f(j.hip),fk,7.2,5,C.far),capsule(fk,fa,5,3.2,C.far),capsule(fa,ft,2.8,2,C.far),
    capsule(j.knee,j.ankle,5.2,3.3,C.body),capsule(j.hip,j.knee,7.6,5.2,C.body),capsule(j.hip,j.sh,8.2,9.6,C.body),
    capsule(j.sh,j.neck,3.6,3.6,C.body),O(j.head,8.2,C.body),
    ...parts.filter(p=>!p.arm).map(p=>p.el),capsule(j.ankle,j.toe,3,2.1,C.body),capsule(j.sh,j.elbow,3.8,3.1,C.body),capsule(j.elbow,j.hand,3.1,2.5,C.body),
    ...parts.filter(p=>p.arm).map(p=>p.el),...front];
  els.parts=parts;return els;
}
const stack=(x,lift)=>[R(x,96,20,42,C.floor,3),R(x+2,124-lift,16,5,C.machL,1),L([x+10,96],[x+10,124-lift],1.5,C.machL)];
const LABELS={
  down:{phases:[[1,.52],[1,.06],[0,.32],[0,.10]]},
  squeeze:{phases:[[1,.30],[1,.14],[0,.46],[0,.10]]}
};
const ANIMS={
  hack:{tempo:'down',labels:['İn · 2-3 sn','','İt · dizi kilitleme',''],A:{ankle:[128,126],hip:[89,78],trunk:-122,foot:-18,up:62,fore:-55},B:{ankle:[128,126],hip:[104,102],trunk:-122,foot:-18,up:62,fore:-55},
    draw(j,t,g){const back=vrot(vdir(-122)).map(v=>-v),r0=vadd([89,78],back,13);
      return bodyEls(j,t,g,[L(vadd(r0,vdir(-122),-62),vadd(r0,vdir(-122),40),4,C.mach),O(vadd(j.sh,back,15),10,C.floor,`stroke="${C.machL}" stroke-width="2"`),L(vadd(j.hip,back,8),vadd(vadd(j.sh,back,8),vdir(-122),5),6,C.machL),
        L(vadd(vadd(j.ankle,vdir(-18),-8),vrot(vdir(-18)),5),vadd(vadd(j.ankle,vdir(-18),17),vrot(vdir(-18)),5),5,C.mach),L([126,134],[136,138],4,C.mach)]);}},
  press:{tempo:'down',labels:['Bırak · 2-3 sn','','İt · dizi kilitleme',''],A:{hip:[62,100],ankle:[126,86],trunk:-128,foot:-84,up:95,fore:15},B:{hip:[62,100],ankle:[103,84],trunk:-128,foot:-80,up:95,fore:15},
    draw(j,t,g){const back=vrot(vdir(-128)).map(v=>-v);
      return bodyEls(j,t,g,[...stack(166,(1-t)*14),L([100,90],[164,90],3,C.mach),L(vadd(j.hip,back,10),vadd(vadd(j.hip,vdir(-128),50),back,10),6,C.machL),L([40,110],[80,110],6,C.machL),L([60,112],[60,138],4,C.mach)],
        [L([j.ankle[0]+4.5,j.ankle[1]-18],[j.ankle[0]+4.5,j.ankle[1]+7],5,C.mach)]);}},
  curl:{tempo:'squeeze',labels:['Topukları aşağı çek','Sık · 1 sn','Bırak · 2-3 sn',''],A:{hip:[66,96],thigh:180,shin:190,trunk:-100,foot:-75,up:80,fore:10},B:{hip:[66,96],thigh:180,shin:298,trunk:-100,foot:25,up:80,fore:10},
    draw(j,t,g){const back=vrot(vdir(-100)).map(v=>-v),ak=vunit(j.ankle,j.knee),roll=vadd(vadd(j.ankle,ak,6),vrot(ak),-9);
      return bodyEls(j,t,g,[...stack(160,t*14),L(vadd(j.hip,back,10),vadd(vadd(j.hip,vdir(-100),46),back,10),6,C.machL),L([44,106],[84,106],6,C.machL),L([64,108],[64,138],4,C.mach)],
        [O(vadd(j.knee,[-5,-10.5]),5.5,C.machL),L(j.knee,roll,3,C.mach),O(roll,5,C.machL),O(j.knee,2.5,C.mach)]);}},
  rdl:{tempo:'down',slots:{x:8,y:34,anchor:'start'},labels:['Kalçayı geri sür · in','','Kalçayı öne it · kalk',''],A:{ankle:[108,127],hip:[106,64],trunk:-90,foot:0,hand:sh=>[112,sh[1]+Math.sqrt(Math.max(0,1600-(112-sh[0])**2))]},B:{ankle:[108,127],hip:[80,73],trunk:-30,foot:0},
    draw(j,t,g){return bodyEls(j,t,g,[L([112,6],[112,138],4,C.mach),O(j.hand,14,C.floor,`stroke="${C.machL}" stroke-width="2.5"`)],[O(j.hand,3.5,C.machL)]);}},
  ext:{tempo:'squeeze',labels:['Dizini aç','Sık · 1 sn','İndir · 2-3 sn',''],A:{hip:[66,94],thigh:180,shin:277.4,trunk:-105,foot:10,up:80,fore:0},B:{hip:[66,94],thigh:180,shin:174.6,trunk:-105,foot:-75,up:80,fore:0},
    draw(j,t,g){const back=vrot(vdir(-105)).map(v=>-v),ak=vunit(j.ankle,j.knee),roll=vadd(vadd(j.ankle,ak,6),vrot(ak),9);
      return bodyEls(j,t,g,[...stack(160,t*14),L(vadd(j.hip,back,10),vadd(vadd(j.hip,vdir(-105),46),back,10),6,C.machL),L([44,104],[84,104],6,C.machL),L([64,106],[64,138],4,C.mach)],
        [L(j.knee,roll,3,C.mach),O(roll,5,C.machL),O(j.knee,2.5,C.mach)]);}},
  add:{tempo:'squeeze',labels:['Bacakları kapat','Sık · 1 sn','Yavaşça aç',''],
    draw(j,t,g){
      const els=[R(78,26,44,76,C.floor,8),L([74,103],[126,103],6,C.machL),L([100,106],[100,138],4,C.mach),...stack(170,t*14)], parts=[], kneeX=[56+33*t,144-33*t], hips=[[92,98],[108,98]];
      els.push(capsule([100,96],[100,60],11,13.5,C.body),capsule([100,50],[100,45],3.6,3.6,C.body),O([100,37],8.5,C.body));
      els.push(capsule([88,60],[80,94],3.8,3,C.body),capsule([112,60],[120,94],3.8,3,C.body));
      hips.forEach((h,i)=>{const k=[kneeX[i],110],f=[k[0],135];
        els.push(capsule(k,f,5.2,3.3,C.body),capsule(h,k,7.6,5.4,C.body),capsule(f,[f[0]+(i?5:-5),136],3,2,C.body));
        const r=roleOf(g,'adductor');if(r){const b=belly(k,h,i?-1:1,1.5,.08,.9,4.2*(1+.3*t),C[r],opOf(r,t));parts.push({m:'adductor',r,...b});els.push(b.el);}
        els.push(L([k[0]+(i?-8.5:8.5),100],[k[0]+(i?-8.5:8.5),121],6,C.machL));});
      els.parts=parts.slice(0,1);return els;}}
};
// ---- Makinesiz günlerin animasyonları (28.11.2026) ----
// Ayakta duranlar STAND ölçeğiyle küçültülür ki baş üstü kollar kareye sığsın; kas etiketleri ölçeksiz kalır.
const STAND={s:.84,tx:16,ty:23.4};
const plate=(p,r=13)=>O(p,r,C.floor,`stroke="${C.machL}" stroke-width="2.5"`), barEnd=p=>O(p,3.5,C.machL);
const dumbbell=p=>O(p,6,C.floor,`stroke="${C.machL}" stroke-width="2"`), grip=p=>O(p,2.6,C.machL);
const pulley=p=>O(p,4,C.floor,`stroke="${C.machL}" stroke-width="1.5"`), cable=(a,b)=>L(a,b,1,C.machL);
const benchPad=(x1,x2,y)=>[R(x1,y,x2-x1,6,C.machL,2),L([x1+8,y+6],[x1+8,140],3,C.mach),L([x2-8,y+6],[x2-8,140],3,C.mach)];
const tool=(g,p)=>g.alet==='dambil'?[dumbbell(p)]:[plate(p,g.alet==='ez'?10:13)], toolTip=(g,p)=>g.alet==='dambil'?grip(p):barEnd(p);
const backrest=(hip,trunk,from,to)=>{const u=vdir(trunk),b=vadd(hip,vrot(u),-11);return L(vadd(b,u,from),vadd(b,u,to),6,C.machL);};
const STANDP={hip:[100,68],ankle:[100,133],trunk:-90,foot:0}, PULL={hip:[88,102],ankle:[124,134],trunk:-100,foot:0};
const pulldownMachine=(j,t)=>[L([38,4],[104,4],4,C.mach),L([44,4],[44,140],4,C.mach),...stack(12,t*14),pulley([96,7]),cable([96,7],j.hand),R(68,107,38,6,C.machL,2),L([86,113],[86,140],3,C.mach)];
// Kol açıları ekranın solundaki kol için verilir, sağdaki aynalanır.
const armAng=(s,i,up,fore)=>{const m=a=>i?180-a:a,e=vadd(s,vdir(m(up)),AL.up);return [e,vadd(e,vdir(m(fore)),AL.fore)];};
// Önden ya da arkadan görünüş (lateral raise, kablo fly, rear delt). arm(omuz,i) -> [dirsek, el]; i=0 soldaki kol.
function frontFig(g,t,o) {
  const cx=100,top=o.top ?? 34,hipY=o.hipY ?? 72,k=1+.3*t,back=!!o.back,labels=[],tors=[],caps=[],armM=[];
  const add=(list,i,m,fn)=>{const r=roleOf(g,m);if(!r)return;const b=fn(C[r],opOf(r,t));list.push(b.el);if(i)labels.push({m,r,...b});};
  const sh=[[cx-13,top+1],[cx+13,top+1]], arms=sh.map((s,i)=>o.arm(s,i)), hands=arms.map(a=>a[1]);
  const legs=[0,1].flatMap(i=>{const s=i?1:-1,h=[cx+7.5*s,hipY-2],kn=[cx+(8.5+(o.knee || 0))*s,hipY+30],a=[cx+9.5*s,133];
    return [capsule(kn,a,5.2,3.3,C.body),capsule(h,kn,7.6,5.4,C.body),capsule(a,[a[0]+5*s,135],3,2,C.body)];});
  for(const i of [0,1]){const s=i?1:-1;
    if(!back)add(tors,i,'chest',(c,op)=>belly([cx+1.5*s,top+15],[cx+13*s,top+3],s,1,0,1,6*k,c,op));
    add(tors,i,'traps',(c,op)=>belly([cx+3*s,top-6],[cx+13*s,top],-s,0,0,1,4*k,c,op));
    if(back){add(tors,i,'upper_back',(c,op)=>belly([cx+2.5*s,top+3],[cx+2.5*s,top+22],-s,1,0,1,7*k,c,op));
      add(tors,i,'lats',(c,op)=>belly([cx+11*s,top+8],[cx+6*s,top+34],-s,-1,0,1,5*k,c,op));}
    add(caps,i,back?'rear_delt':'front_delt',(c,op)=>belly([cx+9.5*s,top-2],[cx+12*s,top+13],s,-.3,0,1,5*k,c,op));
    add(caps,i,'side_delt',(c,op)=>belly([cx+11*s,top-3],[cx+16*s,top+12],-s,1,0,1,5*k,c,op));
    add(armM,i,back?'triceps':'biceps',(c,op)=>belly(sh[i],arms[i][0],1,-.4,.3,.92,3.6*k,c,op));
  }
  const armEls=arms.flatMap(([e,h],i)=>[capsule(sh[i],e,3.8,3.1,C.body),capsule(e,h,3.1,2.5,C.body)]);
  const head=[capsule([cx,top-9],[cx,top-14],3.6,3.6,C.body),O([cx,o.headY ?? top-22],8.5,C.body)];
  const els=[...(o.under?.(hands) || []),...legs,...(o.headBehind?head:[]),...(o.behind?armEls:[]),capsule([cx,hipY],[cx,top],11,13.5,C.body),...(o.glutes?[capsule([cx-6,hipY+1],[cx+6,hipY+1],10.5,10.5,C.body)]:[]),...tors,
    ...(o.headBehind?[]:head),...(o.behind?[]:armEls),...caps,...armM,...(o.over?.(hands) || [])];
  els.parts=[...labels.filter(p=>p.r==='prim'),...labels.filter(p=>p.r!=='prim')];return els;
}
Object.assign(ANIMS,{
  bench:{tempo:'down',labels:['İndir · 2-3 sn','','İt · kolu kilitleme',''],A:{hip:[118,92],ankle:[150,134],trunk:180,foot:0,hd:[3,-39.5]},B:{hip:[118,92],ankle:[150,134],trunk:180,foot:0,hd:[19.7,-11]},
    draw(j,t,g){return bodyEls(j,t,g,[...benchPad(42,130,100),...tool(g,j.hand)],[toolTip(g,j.hand)]);}},
  incline:{tempo:'down',labels:['İndir · 2-3 sn','','İt · kolu kilitleme',''],A:{hip:[112,99],ankle:[150,134],trunk:-150,foot:0,hd:[3,-39.5]},B:{hip:[112,99],ankle:[150,134],trunk:-150,foot:0,hd:[17,-7]},
    draw(j,t,g){return bodyEls(j,t,g,[backrest([112,99],-150,-6,60),...benchPad(98,130,106),L(vadd(vadd([112,99],vrot(vdir(-150)),-13),vdir(-150),28),[84,140],3,C.mach),...tool(g,j.hand)],[toolTip(g,j.hand)]);}},
  ohp:{tempo:'squeeze',zoom:STAND,labels:['İt · başın üstüne','Tepede 1 sn','İndir · 2-3 sn',''],A:{...STANDP,hd:[9,2]},B:{...STANDP,hd:[1,-39.5]},
    draw(j,t,g){return bodyEls(j,t,g,[plate(j.hand,11)],[barEnd(j.hand)]);}},
  dbpress:{tempo:'squeeze',labels:['İt · başın üstüne','Tepede 1 sn','İndir · 2-3 sn',''],A:{hip:[92,100],ankle:[128,134],trunk:-95,foot:0,hd:[7,-3]},B:{hip:[92,100],ankle:[128,134],trunk:-95,foot:0,hd:[2,-39.5]},
    draw(j,t,g){return bodyEls(j,t,g,[backrest([92,100],-95,-4,50),...benchPad(70,110,106),dumbbell(j.hand)],[grip(j.hand)]);}},
  lateral:{tempo:'squeeze',zoom:STAND,labels:['Kolları yana kaldır','Omuz hizasında 1 sn','Yavaşça indir',''],
    draw(j,t,g){return frontFig(g,t,{arm:(s,i)=>armAng(s,i,102+74*t,98+70*t),over:hs=>hs.map(dumbbell)});}},
  // Tek kol kablo lateral (4.1, 29.11.2026): alçak makara karşı tarafta, kablo gövdenin önünden çalışan ele gelir; öbür kol aşağıda durur.
  cablelateral:{tempo:'squeeze',zoom:STAND,labels:['Kolu yana kaldır','Omuz hizasında 1 sn','Yavaşça indir',''],
    draw(j,t,g){const P=[168,128];return frontFig(g,t,{arm:(s,i)=>i?armAng(s,1,100,96):armAng(s,0,102+74*t,98+70*t),under:hs=>[pulley(P),cable(P,hs[0])],over:hs=>[grip(hs[0])]});}},
  cablecross:{tempo:'squeeze',zoom:STAND,labels:['Kolları aşağı-öne getir','Sık · 1 sn','Yavaşça aç',''],
    draw(j,t,g){const P=[[18,-14],[182,-14]];return frontFig(g,t,{arm:(s,i)=>armAng(s,i,216-144*t,204-144*t),under:hs=>[...P.map(pulley),...hs.map((h,i)=>cable(P[i],h))],over:hs=>hs.map(grip)});}},
  // Tek kol kablo front raise (29.11.2026): yandan görünüş; alçak makara arkada, kablo bacakların arasından ele gelir. Kol düz, omuz hizasına kadar.
  cablefront:{tempo:'squeeze',zoom:STAND,labels:['Kolu öne kaldır','Omuz hizasında 1 sn','Yavaşça indir',''],A:{...STANDP,up:92,fore:90},B:{...STANDP,up:2,fore:-4},
    draw(j,t,g){return bodyEls(j,t,g,[pulley([78,130]),cable([78,130],j.hand)],[grip(j.hand)]);}},
  lowfly:{tempo:'squeeze',zoom:STAND,labels:['Kolları öne-yukarı getir','Sık · 1 sn','Yavaşça indir',''],A:{...STANDP,trunk:-86,up:104,fore:96},B:{...STANDP,trunk:-86,up:-14,fore:-22},
    draw(j,t,g){return bodyEls(j,t,g,[pulley([86,128]),cable([86,128],j.hand)],[grip(j.hand)]);}},
  reardeltdb:{tempo:'squeeze',zoom:STAND,labels:['Kolları yana aç','Sık · 1 sn','Yavaşça indir',''],
    draw(j,t,g){return frontFig(g,t,{back:true,top:56,hipY:80,knee:3,headY:45,headBehind:true,glutes:true,arm:(s,i)=>armAng(s,i,94+84*t,90+80*t),over:hs=>hs.map(dumbbell)});}},
  reardeltc:{tempo:'squeeze',zoom:STAND,labels:['Kolları yana-geriye aç','Sık · 1 sn','Yavaşça bırak',''],
    draw(j,t,g){const P=[[-6,35],[206,35]];
      return frontFig(g,t,{back:true,behind:true,arm:(s,i)=>{const c=Math.cos((28+152*t)*Math.PI/180)*(i?-1:1);return [vadd(s,[c*21,1.5]),vadd(s,[c*40,3])];},under:hs=>[...P.map(pulley),...hs.map((h,i)=>cable(P[1-i],h))],over:hs=>hs.map(grip)});}},
  pushdown:{tempo:'squeeze',zoom:STAND,labels:['Aşağı it','Altta sık · 1 sn','Yavaşça bırak',''],A:{hip:[96,68],ankle:[98,133],trunk:-82,foot:0,up:90,fore:-22},B:{hip:[96,68],ankle:[98,133],trunk:-82,foot:0,up:86,fore:84},
    draw(j,t,g){return bodyEls(j,t,g,[pulley([134,-22]),cable([134,-22],j.hand)],g.alet==='halat'?[L(j.hand,vadd(j.hand,[-2.5-2.5*t,6]),2,C.mach),L(j.hand,vadd(j.hand,[2.5+2.5*t,6]),2,C.mach)]:[grip(j.hand)]);}},
  skull:{tempo:'down',labels:['İndir · alnına doğru','','Kolu aç',''],A:{hip:[118,92],ankle:[150,134],trunk:180,foot:0,up:-100,fore:-100},B:{hip:[118,92],ankle:[150,134],trunk:180,foot:0,up:-104,fore:-172},
    draw(j,t,g){return bodyEls(j,t,g,[...benchPad(42,130,100),plate(j.hand,10)],[barEnd(j.hand)]);}},
  inclinehammer:{tempo:'squeeze',labels:['Kaldır · dirsek geride','Sık · 1 sn','Yavaşça indir',''],A:{hip:[104,100],ankle:[140,134],trunk:-122,foot:0,up:92,fore:94},B:{hip:[104,100],ankle:[140,134],trunk:-122,foot:0,up:92,fore:-62},
    draw(j,t,g){return bodyEls(j,t,g,[backrest([104,100],-122,-6,58),...benchPad(88,124,106),L(vadd(vadd([104,100],vrot(vdir(-122)),-13),vdir(-122),26),[78,140],3,C.mach),dumbbell(j.hand)],[grip(j.hand)]);}},
  revcurl:{tempo:'squeeze',zoom:STAND,labels:['Üstten tutuşla kaldır','Sık · 1 sn','Yavaşça indir',''],A:{...STANDP,up:93,fore:95},B:{...STANDP,up:86,fore:-60},
    draw(j,t,g){return bodyEls(j,t,g,[pulley([132,128]),cable([132,128],j.hand)],[barEnd(j.hand)]);}},
  // Bilek curl: el ayrı bir parça olarak çizilir, yalnız bilek oynar. Düz tutuşta parmaklar öne, ters tutuşta arkaya kıvrılır.
  btbwrist:{tempo:'squeeze',zoom:STAND,labels:['Sadece bileği kıvır','Sık · 1 sn','Yavaşça indir',''],A:{...STANDP,up:113,fore:107},B:{...STANDP,up:113,fore:107},
    draw(j,t,g){const tip=vadd(j.hand,vdir(g.ters?100+70*t:100-70*t),9);return bodyEls(j,t,g,[pulley([34,128]),cable([34,128],tip)],[capsule(j.hand,tip,2.7,2.2,C.body),barEnd(tip)]);}},
  ohext:{tempo:'squeeze',zoom:STAND,labels:['Kolları öne-yukarı aç','Sık · 1 sn','Yavaşça bük',''],A:{hip:[92,70],ankle:[102,133],trunk:-64,foot:0,up:-66,fore:150},B:{hip:[92,70],ankle:[102,133],trunk:-64,foot:0,up:-62,fore:296},
    draw(j,t,g){return bodyEls(j,t,g,[pulley([30,128]),cable([30,128],j.hand)],[grip(j.hand)]);}},
  pulldown:{tempo:'squeeze',labels:['Göğse çek','Sık · 1 sn','Yavaşça bırak',''],A:{...PULL,hd:[8,-39.5]},B:{...PULL,hd:[13,3]},
    draw(j,t,g){return bodyEls(j,t,g,pulldownMachine(j,t),[O(vadd(j.knee,[2,-8.5]),5,C.machL),barEnd(j.hand)]);}},
  pulldownc:{tempo:'squeeze',labels:['Göğse çek','Sık · 1 sn','Yavaşça bırak',''],A:{...PULL,hd:[9,-39.5]},B:{...PULL,hd:[15,9]},
    draw(j,t,g){return bodyEls(j,t,g,pulldownMachine(j,t),[O(vadd(j.knee,[2,-8.5]),5,C.machL),grip(j.hand)]);}},
  pulldown1:{tempo:'squeeze',labels:['Dirseği kalçaya çek','Sık · 1 sn','Yavaşça bırak',''],A:{...PULL,hd:[5,-39.5],fhd:[18,35]},B:{...PULL,hd:[9,12],fhd:[18,35]},
    draw(j,t,g){return bodyEls(j,t,g,pulldownMachine(j,t),[O(vadd(j.knee,[2,-8.5]),5,C.machL),grip(j.hand)]);}},
  // Tek kol dambıl row (29.11.2026): öbür el ve diz bench'te, gövde yere yakın paralel; dambıl kalçaya çekilir.
  dbrow:{tempo:'squeeze',zoom:STAND,labels:['Dirseği kalçaya çek','Sık · 1 sn','3 sn indir',''],A:{hip:[66,72],ankle:[84,133],trunk:-14,foot:0,hd:[1,39]},B:{hip:[66,72],ankle:[84,133],trunk:-14,foot:0,hd:[-13,18]},
    draw(j,t,g){return bodyEls(j,t,g,[...benchPad(60,150,98),dumbbell(j.hand)],[grip(j.hand)]);}},
  bbrow:{tempo:'squeeze',zoom:STAND,labels:['Göbeğe çek','Sık · 1 sn','Yavaşça indir',''],A:{hip:[70,75],ankle:[100,133],trunk:-25,foot:0,hd:[0,39.5]},B:{hip:[70,75],ankle:[100,133],trunk:-25,foot:0,hd:[-12.9,19.6]},
    draw(j,t,g){return bodyEls(j,t,g,[plate(j.hand)],[barEnd(j.hand)]);}},
  cablerow:{tempo:'squeeze',labels:['Göbeğe çek','Sık · 1 sn','Yavaşça uzat',''],A:{hip:[66,112],ankle:[124,114],trunk:-72,foot:-80,hd:[37,8]},B:{hip:[66,112],ankle:[124,114],trunk:-92,foot:-80,hd:[14,27]},
    draw(j,t,g){return bodyEls(j,t,g,[...benchPad(40,92,118),L([132,98],[132,140],5,C.mach),pulley([140,106]),cable([140,106],j.hand)],[grip(j.hand)]);}},
  pullover:{tempo:'squeeze',zoom:STAND,labels:['Kolları uyluğa indir','Sık · 1 sn','Yavaşça kaldır',''],A:{hip:[86,70],ankle:[98,133],trunk:-62,foot:0,up:-50,fore:-42},B:{hip:[86,70],ankle:[98,133],trunk:-62,foot:0,up:96,fore:102},
    draw(j,t,g){return bodyEls(j,t,g,[pulley([150,-22]),cable([150,-22],j.hand)],[grip(j.hand)]);}},
  bicurl:{tempo:'squeeze',zoom:STAND,labels:['Kaldır · dirsek sabit','Sık · 1 sn','Yavaşça indir',''],A:{...STANDP,up:93,fore:95},B:{...STANDP,up:86,fore:-70},
    draw(j,t,g){return bodyEls(j,t,g,tool(g,j.hand),[toolTip(g,j.hand)]);}},
  rdlbar:{...ANIMS.rdl,draw(j,t,g){return bodyEls(j,t,g,[plate(j.hand,14)],[barEnd(j.hand)]);}},
  bss:{tempo:'down',zoom:STAND,labels:['İn · 2-3 sn','','Ön ayakla it · kalk',''],
    A:{hip:[94,71],ankle:[114,133],trunk:-82,foot:0,hd:[1,39],rAnkle:[50,95],rFoot:172},B:{hip:[86,95],ankle:[114,133],trunk:-76,foot:0,hd:[1,39],rAnkle:[50,95],rFoot:172},
    draw(j,t,g){return bodyEls(j,t,g,[...benchPad(22,62,100),dumbbell(j.hand)],[grip(j.hand)]);}}
});
// ---- Program 4.0 · ev animasyonları (29.11.2026): Smith makinesi ve kablo crunch ----
// Smith'te bar dikey rayda gider: el, omuza göre hep aynı yatay mesafede kalır, ray da elin hizasında durur.
const smithRail=x=>[L([x-3.5,-6],[x-3.5,140],3,C.mach),L([x+3.5,-6],[x+3.5,140],2,C.machL)];
Object.assign(ANIMS,{
  smithbench:{tempo:'down',labels:['İndir · 2-3 sn','','İt · kolu kilitleme',''],A:{hip:[118,92],ankle:[150,134],trunk:180,foot:0,hd:[10,-38.5]},B:{hip:[118,92],ankle:[150,134],trunk:180,foot:0,hd:[10,-13]},
    draw(j,t,g){return bodyEls(j,t,g,[...smithRail(j.hand[0]),...benchPad(42,130,100),plate(j.hand,12)],[barEnd(j.hand)]);}},
  smithincline:{tempo:'down',labels:['İndir · 2-3 sn','','İt · kolu kilitleme',''],A:{hip:[112,99],ankle:[150,134],trunk:-150,foot:0,hd:[9,-38.5]},B:{hip:[112,99],ankle:[150,134],trunk:-150,foot:0,hd:[9,-11]},
    draw(j,t,g){return bodyEls(j,t,g,[...smithRail(j.hand[0]),backrest([112,99],-150,-6,60),...benchPad(98,130,106),L(vadd(vadd([112,99],vrot(vdir(-150)),-13),vdir(-150),28),[84,140],3,C.mach),plate(j.hand,12)],[barEnd(j.hand)]);}},
  smithohp:{tempo:'squeeze',labels:['İt · başın üstüne','Tepede 1 sn','İndir · 2-3 sn',''],A:{hip:[92,100],ankle:[128,134],trunk:-95,foot:0,hd:[9,-4]},B:{hip:[92,100],ankle:[128,134],trunk:-95,foot:0,hd:[9,-38.5]},
    draw(j,t,g){return bodyEls(j,t,g,[...smithRail(j.hand[0]),backrest([92,100],-95,-4,50),...benchPad(70,110,106),plate(j.hand,11)],[barEnd(j.hand)]);}},
  // Diz çökerek kablo crunch: kalça yerinde kalır, gövde öne-aşağı kıvrılır; halat başın yanında.
  cablecrunch:{tempo:'squeeze',labels:['Karnı sıkarak kıvrıl','Altta sık · 1 sn','Yavaşça doğrul',''],A:{hip:[112,96],thigh:-90,shin:180,trunk:-104,foot:0,hd:[-6,-8],bend:-1},B:{hip:[112,96],thigh:-90,shin:180,trunk:-160,foot:0,hd:[-9,6],bend:-1},
    draw(j,t,g){return bodyEls(j,t,g,[R(98,132,62,6,C.floor,2),pulley([40,-14]),cable([40,-14],j.hand)],[L(j.hand,vadd(j.hand,[-1,6]),2,C.mach),L(j.hand,vadd(j.hand,[3,5]),2,C.mach)]);}}
});
Object.assign(EX_GUIDE,{
  '0FBF7195':{anim:'smithbench',ana:['chest'],yardimci:['front_delt','triceps'],tempo:UST,not:'Evde tek başına tükenişe gitmenin en güvenli yolu: güvenlik durdurucularını göğsünün biraz altına ayarla.',ozet:'Smith makinesinde düz bench press. Bar rayda gittiği için dengeyle uğraşmadan göğse yüklenirsin.',
    adimlar:['Bench\'i barın altına koy; bar göğsünün alt kısmının tam üstüne gelsin.','Barı omuz genişliğinden biraz geniş tut, kürek kemiklerini geriye ve aşağı sıkıştır.','Barı çevirip kancadan kurtar, kollar düz.','Barı 2-3 saniyede göğsün alt kısmına indir; dirsekler gövdeye yaklaşık 45 derece.','Göğse değince geri it, tepede kolu kilitleme; bitince barı çevirip kancaya as.'],
    hatalar:['Bench\'i yanlış yere koyup barı boyna indirmek','Kalçayı bench\'ten kaldırmak','Dirsekleri yana tam açmak'],isinma:'2 ısınma seti: boş bar ×10, sonra çalışma kilosunun ~%60\'ı ×5.'},
  '3A6FA3D1':{anim:'smithincline',ana:['chest'],yardimci:['front_delt','triceps'],tempo:UST,not:'Bench 15-30 derece olsun; dikleştikçe yük göğüsten omza kayar.',ozet:'Smith makinesinde eğimli bench press. Göğsün üst kısmını güvenle ağır yükler.',
    adimlar:['Bench\'i 15-30 dereceye ayarla, bar göğsünün üst kısmının üstüne gelecek yere koy.','Barı omuz genişliğinden biraz geniş tut, kürek kemiklerini sıkıştır.','Barı kancadan kurtar, kollar düz.','2-3 saniyede göğsün üst kısmına indir.','Geri it, tepede kolu kilitleme.'],
    hatalar:['Bench\'i çok dik ayarlamak','Barı boyna indirmek','Belini bench\'ten çok kaldırmak'],isinma:'1-2 ısınma seti: boş bar ×10, çalışma kilosunun yarısı ×5.'},
  'B09A1304':{anim:'smithohp',ana:['front_delt'],yardimci:['side_delt','triceps'],tempo:UST,not:'Bench 75-90 derece. Bar yüzünün biraz önünden geçsin; başını geri çekmene gerek kalmasın.',ozet:'Smith makinesinde oturarak omuz presi. 15 kg dambılın yetmediği yerde omzu güvenle ağır yükler.',
    adimlar:['Bench\'i 75-90 dereceye ayarla, barın altına bar çenene gelecek şekilde koy.','Barı omuz genişliğinden biraz geniş tut, dirsekler barın biraz önünde.','Sırtını yasla, karnını sık, barı kancadan kurtar.','Barı başının üstüne it, tepede kolu kilitleme.','2-3 saniyede çene-köprücük hizasına indir.'],
    hatalar:['Belini bench\'ten ayırıp kavis yapmak','Barı yarım indirmek','Bench\'i bardan uzak koyup barı öne itmek'],isinma:'2 ısınma seti: boş bar ×10, çalışma kilosunun ~%60\'ı ×5.'},
  '23A48484':{anim:'cablecrunch',ana:['core'],yardimci:[],tempo:'Tempo: altta 1 sn sık, 2-3 sn kontrollü doğrul. Belde batma olursa bırak.',not:'Kalçayla oturup kalkma; hareket karından gelsin. Ağırlığı kollarla çekmek yaygın hatadır.',ozet:'Diz çökerek halatla kablo crunch. Karnı ağırlıkla çalıştırır, kilo artırmak kolay.',
    adimlar:['Halatı yüksek makaraya tak, makaraya dönük diz çök.','Halatın uçlarını başının iki yanında tut; kollar sabit kalsın.','Kalçanı geriye oturtmadan karnını sıkarak gövdeni öne-aşağı kıvır, dirsekler uyluklarına yaklaşsın.','Altta 1 saniye karnını sık.','Yavaşça doğrul, karında esnemeyi hisset.'],
    hatalar:['Kalçayla oturup kalkmak','Kollarla çekmek','Hızlı yapmak'],isinma:'Isınma seti gerekmez; ilk seti hafif başla.'}
});
// Zaman çizelgesi: faz listesi [hedef t, süre payı]; eksantrik yavaş, sıkma anında kısa bekleme.
function timeline(tempo,tau) {
  let prev=0,start=0;const ph=LABELS[tempo].phases;
  for(let i=0;i<ph.length;i++){const [to,dur]=ph[i];if(tau<=start+dur+1e-9 || i===ph.length-1){const x=Math.min(1,Math.max(0,(tau-start)/dur));return {t:prev+(to-prev)*(1-Math.cos(Math.PI*x))/2,phase:i};}prev=to;start+=dur;}
}
// Büyük animasyonda kas adları boş bir köşede alt alta durur; ince çizgi kasın üstündeki noktaya gider.
function labelEls(parts,big,spec) {
  if(!big)return [];
  const s=spec.slots || {x:194,y:30,anchor:'end'};
  return parts.flatMap((p,i)=>{
    const y=s.y+i*13,name=MUSCLE_SHORT[p.m],w=name.length*4.1,start=[s.anchor==='end'?s.x-w-3:s.x+w+3,y-2.6];
    return [L(start,p.anchor,.7,C[p.r]),O(p.anchor,1.7,C[p.r]),['text',{x:String(s.x),y:String(y)},`font-size="7.5" font-weight="600" fill="${C[p.r]}" text-anchor="${s.anchor}"`,name]];
  });
}
const animCache=new Map();
function exAnimSVG(g,cls='') {
  if(!g)return '';
  const key=g.id+'|'+cls;if(!animCache.has(key))animCache.set(key,buildAnimSVG(g,cls));return animCache.get(key);
}
function animFrames(g,big) {
  const spec=ANIMS[g.anim],frames=[],phases=[],z=spec.zoom;let bodyCount=0;
  for(let i=0;i<=ANIM_FRAMES;i++){
    const {t,phase}=timeline(spec.tempo,(i%ANIM_FRAMES)/ANIM_FRAMES);
    const els=spec.draw(spec.A?solvePose(mixPose(spec.A,spec.B,t)):null,t,g);
    // Ölçekli çizimde etiket çizgisi kasın ekrandaki yerine gider.
    const parts=z?els.parts.map(p=>({...p,anchor:[p.anchor[0]*z.s+z.tx,p.anchor[1]*z.s+z.ty]})):els.parts;
    bodyCount=els.length;frames.push([...els,...labelEls(parts,big,spec)]);phases.push(phase);
  }
  return {frames,phases,spec,bodyCount};
}
function buildAnimSVG(g,cls) {
  const big=cls==='guide-svg',{frames,phases,spec,bodyCount}=animFrames(g,big),z=spec.zoom;
  const anim=(name,vals)=>vals.some(v=>v!==vals[0])?`<animate attributeName="${name}" values="${vals.join(';')}" dur="${ANIM_DUR}" repeatCount="indefinite"/>`:'';
  const els=frames[0].map((el,k)=>{
    const [tag,,fixed,text='']=el;let attrs='',kids='';
    for(const name of Object.keys(el[1])){const vals=frames.map(f=>f[k][1][name]);attrs+=` ${name}="${vals[0]}"`;kids+=anim(name,vals);}
    return `<${tag}${attrs} ${fixed}>${kids}${escapeHTML(text)}</${tag}>`;
  });
  const body=els.slice(0,bodyCount).join(''), rest=els.slice(bodyCount).join('');
  const tempo=big?spec.labels.map((label,i)=>label?`<text x="6" y="12" font-size="8" font-weight="700" fill="${C.txt}" opacity="${phases[0]===i?1:0}">${anim('opacity',phases.map(p=>p===i?1:0))}${escapeHTML(label)}</text>`:'').join(''):'';
  return `<svg class="${cls}" viewBox="0 0 200 150" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><rect width="200" height="150" fill="${C.bg}"/><rect y="138" width="200" height="12" fill="${C.floor}"/>${z?`<g transform="matrix(${z.s} 0 0 ${z.s} ${z.tx} ${z.ty})">${body}</g>`:body}${rest}${tempo}</svg>`;
}
// Detaylı ön/arka kas haritası (07.12.2026): her kas kendi şekliyle çizilir, çalışanlar kırmızı (çok) / turuncu (az);
// anatomi kitabındaki gibi kenarda adı yazar, ince çizgi kasın üstüne gider. all=true: bütün kasların adı (öğrenme).
// Yarım vücut çizilir (orta çizginin sağı), aynası alınır. Koordinatlar: baş tepesi y=0, ayak y≈290, orta çizgi x=0.
const ANAT_SHAPES=[
  // [kod, görünüş F=ön B=arka, yol]; kod null: hep nötr, sadece görünüş için
  ['traps','F','M7 40C14 44 26 48 34 51L28 54C20 52 12 50 7 48Z'],
  ['chest','F','M1 56L28 56C37 62 40 74 38 86C30 94 14 96 1 92Z'],
  ['front_delt','F','M30 54C38 51 45 55 46 63C46 72 43 80 41 85C39 74 35 64 29 58Z'],
  ['side_delt','F','M44 53C51 57 53 68 51 80L47 85C49 73 48 62 44 56Z'],
  ['lats','F','M30 94C36 95 38 101 36 110C33 113 30 108 28 101Z'],
  [null,'F','M17 96C25 98 30 106 29 120C27 134 23 146 18 152C19 132 19 112 17 96Z'],
  ['core','F','M1 96L16 96C18 112 18 132 17 150L1 158Z'],
  ['biceps','F','M40 87C46 85 51 92 52 104C52 112 50 117 47 120C43 116 41 106 40 96Z'],
  ['brachialis','F','M51 100C54 106 55 114 53 122L49 122C51 114 52 106 51 100Z'],
  ['forearm','F','M49 122C55 124 58 134 57 146L54 158C52 146 50 134 48 126Z'],
  ['forearm_flex','F','M43 124C47 126 50 138 52 150L53 168C48 160 44 146 42 132Z'],
  ['hip_flexor','F','M9 150L22 146C22 152 20 158 16 164L11 166Z'],
  ['adductor','F','M2 164C8 164 13 168 14 178C12 188 9 196 7 200C4 190 2 178 2 164Z'],
  ['quad','F','M24 164C32 162 36 176 35 192C34 204 30 212 27 216C25 200 23 182 24 164Z'],
  ['rectus_femoris','F','M14 166C20 164 24 176 25 192C25 202 23 208 21 212C17 204 14 186 14 166Z'],
  ['quad','F','M9 188C13 194 19 204 21 213C16 216 11 212 9 206Z'],
  [null,'F','M16 228C22 232 24 244 22 258L19 276C17 262 16 244 16 228Z'],
  ['gastrocnemius','F','M6 230C10 236 12 246 10 256C8 250 6 240 6 230Z'],
  ['traps','B','M0 36L8 40C18 46 28 50 36 52C30 56 22 60 14 68C8 80 4 94 0 104Z'],
  ['lats','B','M16 88C24 88 34 90 40 94C38 112 32 128 24 142L4 150L4 112C8 102 12 94 16 88Z'],
  ['upper_back','B','M1 58C6 60 10 64 13 70L15 88C10 90 4 94 1 96Z'],
  ['rotator','B','M15 68C22 64 30 62 36 62C36 70 32 80 26 86C20 86 16 80 15 72Z'],
  [null,'B','M26 87C32 85 38 87 40 91L34 95C30 93 28 91 26 89Z'],
  ['rear_delt','B','M32 54C40 52 47 58 48 66C47 74 44 80 41 84C40 72 37 62 32 58Z'],
  ['side_delt','B','M44 54C50 58 52 68 50 80L46 84C48 74 48 62 44 56Z'],
  ['erector','B','M1 104L7 104C9 122 9 142 7 158L1 160Z'],
  ['triceps','B','M40 86C48 82 53 92 53 104C53 112 50 118 46 121C42 114 40 100 40 86Z'],
  ['forearm_ext','B','M46 123C52 124 56 136 56 150L54 168C50 158 46 142 44 130Z'],
  ['glute_max','B','M2 152C14 146 30 148 34 160C36 172 30 182 18 186C10 186 4 182 2 178Z'],
  ['adductor','B','M2 186L6 188C6 198 8 210 9 216L3 208Z'],
  ['hamstring','B','M6 188C16 186 28 188 32 194C32 206 28 216 24 222L10 222C8 210 6 198 6 188Z'],
  ['gastrocnemius','B','M8 228C16 224 24 230 24 246C24 256 20 262 16 264C12 260 8 250 8 238Z'],
  [null,'B','M10 264C14 267 19 267 22 263L20 278L12 278Z']
];
// Etiketin gideceği nokta (yarım vücut koordinatı) ve hangi görünüşte etiketlenir.
const ANAT_ANCHOR={chest:['F',20,74],front_delt:['F',40,64],side_delt:['F',49,68],biceps:['F',46,104],brachialis:['F',52,113],forearm:['F',54,138],forearm_flex:['F',47,144],
  core:['F',9,122],hip_flexor:['F',15,156],adductor:['F',7,182],rectus_femoris:['F',19,186],quad:['F',30,192],
  traps:['B',12,50],rear_delt:['B',40,64],rotator:['B',26,74],upper_back:['B',7,78],lats:['B',26,112],erector:['B',5,132],triceps:['B',47,100],forearm_ext:['B',50,142],
  glute_max:['B',18,166],hamstring:['B',19,204],gastrocnemius:['B',16,244]};
const ANAT_LBL={chest:'Göğüs',front_delt:'Ön omuz',side_delt:'Yan omuz',rear_delt:'Arka omuz',traps:'Trapez',upper_back:'Kürek arası',rotator:'Döndürücüler',lats:'Kanat',erector:'Bel',core:'Karın',
  hip_flexor:'Kalça bükücü',biceps:'Pazı',brachialis:'Brakialis',forearm:'Önkol üstü',forearm_flex:'Önkol iç',forearm_ext:'Önkol dış',triceps:'Arka kol',quad:'Ön bacak',rectus_femoris:'Ön bacak ortası',
  hamstring:'Arka bacak',glute_max:'Kalça',adductor:'İç bacak',gastrocnemius:'Baldır'};
const ANAT_BODY='<ellipse cx="0" cy="18" rx="12.5" ry="17"/><path d="M0 32L8 32L9 42L0 42Z"/><path d="M0 40L8 40L36 50C44 52 48 60 46 72L40 90C38 110 30 126 26 136C30 142 34 150 34 158L0 164Z"/>'
  +'<path d="M36 50C48 51 54 64 54 80C56 96 56 108 54 122C58 134 60 150 56 168L57 184C55 191 49 191 48 184L48 170C44 150 42 134 42 122C40 108 40 96 40 84Z"/>'
  +'<path d="M1 158L34 155C38 176 36 200 30 216C28 222 28 226 26 232C26 250 22 266 20 280L23 290L10 290L12 278C10 262 6 244 6 228L6 218C4 200 1 184 1 166Z"/>';
// Harita v2 (07.12.2026 akşam): ön ve arka ayrı, tam genişlik; her etikette Türkçe (kalın) ve Latince (aynı boy) alt alta,
// iki yana dağıtılır, çizgi kasın üstündeki noktaya gider. all=false iken yalnız çalışan kası olan görünüş çizilir.
function wrapWords(s,n) { const out=[];let line='';for(const w of String(s).split(' ')){if(line && (line+' '+w).length>n){out.push(line);line=w;}else line=line?line+' '+w:w;}if(line)out.push(line);return out; }
function muscleMapSVG(g,all=false) {
  const X=160,Y0=10,LH=31,prim=m=>g.ana.includes(m) || (m==='rectus_femoris' && g.ana.includes('quad'));
  const role=m=>!m?'n':prim(m)?'p':g.yardimci.includes(m) || (m==='rectus_femoris' && g.yardimci.includes('quad'))?'s':'n';
  const fill={p:C.prim,s:C.sec,n:'#4a505c'};
  const half=v=>ANAT_SHAPES.filter(s=>s[1]===v).map(([m,,d])=>`<path d="${d}" fill="${fill[role(m)]}"/>`).join('')
    +(v==='F'?'<path d="M1 108H17M1 122H18M1 136H18M9 96V156" stroke="#1d2027" stroke-width=".7" fill="none"/>':'<path d="M46 96L47 117" stroke="#1d2027" stroke-width=".6" fill="none"/>');
  const view=v=>{
    const L=Object.keys(ANAT_ANCHOR).filter(m=>ANAT_ANCHOR[m][0]===v && (all || role(m)!=='n'))
      .map(m=>({m,lx:ANAT_ANCHOR[m][1],ay:Y0+ANAT_ANCHOR[m][2]})).sort((a,b)=>a.ay-b.ay);
    if(!L.length && !all)return '';
    // Sırayla, o yükseklikte daha boş olan yana koy; sonra her yanda üst üste binmesin diye aşağı it.
    const side={l:[],r:[]};
    for(const l of L){const end=s=>side[s].length?side[s].at(-1).y+LH:-99;l.s=end('l')<=end('r')?'l':'r';l.y=Math.max(l.ay-6,end(l.s));side[l.s].push(l);}
    for(const s of ['l','r']){const a=side[s];const over=a.length?a.at(-1).y+LH-300:0;if(over>0){for(const l of a)l.y-=over;for(let i=a.length-2;i>=0;i--)a[i].y=Math.min(a[i].y,a[i+1].y-LH);}}
    const lab=L.map(l=>{const r=role(l.m),col=r==='p'?'#ff6b61':r==='s'?'#ffb340':'#c3c8d1',F=l.s==='l',tr=ANAT_LBL[l.m],la=ANAT_LAT[l.m];
      const w=Math.max(tr.length*7,la.length*6.2),tx=F?4:316,ex=F?tx+w+3:tx-w-3,ax=F?X-l.lx:X+l.lx,kx=F?Math.max(ex+4,X-66):Math.min(ex-4,X+66),ly=l.y+12+5;
      return `<path d="M${ex} ${ly}H${kx}L${ax} ${l.ay}" stroke="${col}" stroke-width=".9" fill="none"/><circle cx="${ax}" cy="${l.ay}" r="2.4" fill="${col}" stroke="#15171c" stroke-width=".7"/>`
        +`<text x="${tx}" y="${l.y+12}" text-anchor="${F?'start':'end'}" font-size="12.5" font-weight="${r==='n'?500:700}" fill="${col}">${escapeHTML(tr)}</text>`
        +`<text x="${tx}" y="${l.y+26}" text-anchor="${F?'start':'end'}" font-size="12" font-style="italic" fill="${r==='n'?'#aab0ba':'#e6e8ec'}">${escapeHTML(la)}</text>`;}).join('');
    const fig=[1,-1].map(s=>`<g transform="translate(${X} ${Y0}) scale(${s} 1)"><g fill="#2a2e36">${ANAT_BODY}</g><g stroke="#1d2027" stroke-width=".6">${half(v)}</g></g>`).join('');
    return `<svg class="muscle-map" viewBox="0 0 320 318" role="img" aria-label="${v==='F'?'Ön':'Arka'}: çalışan kaslar" font-family="system-ui,-apple-system,sans-serif" xmlns="http://www.w3.org/2000/svg">${fig}${lab}<text x="${X}" y="314" text-anchor="middle" font-size="10" letter-spacing="1" fill="#8b93a1">${v==='F'?'ÖNDEN':'ARKADAN'}</text></svg>`;
  };
  return `<div class="muscle-maps">${view('F')}${view('B')}</div>`;
}
// İlk detaylı harita (07.12.2026 öğlen), yedek.
function muscleMapSVGv1(g,all=false) {
  const XF=118,XB=242,Y0=8,prim=m=>g.ana.includes(m) || (m==='rectus_femoris' && g.ana.includes('quad'));
  const role=m=>!m?'n':prim(m)?'p':g.yardimci.includes(m) || (m==='rectus_femoris' && g.yardimci.includes('quad'))?'s':'n';
  const fill={p:C.prim,s:C.sec,n:'#4a505c'};
  const half=v=>ANAT_SHAPES.filter(s=>s[1]===v).map(([m,,d])=>`<path d="${d}" fill="${fill[role(m)]}"/>`).join('')
    +(v==='F'?'<path d="M1 108H17M1 122H18M1 136H18M9 96V156" stroke="#1d2027" stroke-width=".7" fill="none"/>':'<path d="M46 96L47 117" stroke="#1d2027" stroke-width=".6" fill="none"/>');
  const fig=(x,v)=>[1,-1].map(s=>`<g transform="translate(${x} ${Y0}) scale(${s} 1)"><g fill="#2a2e36">${ANAT_BODY}</g><g stroke="#1d2027" stroke-width=".6">${half(v)}</g></g>`).join('');
  // Etiketler: önün adları solda (vücudun görüntüde sol yarısına), arkanınkiler sağda. Üst üste binmesin diye aşağı kaydırılır.
  const want=Object.keys(ANAT_ANCHOR).filter(m=>all || g.ana.includes(m) || g.yardimci.includes(m));
  const labels=v=>{
    const L=want.filter(m=>ANAT_ANCHOR[m][0]===v).map(m=>{const [,lx,ly]=ANAT_ANCHOR[m];return {m,ax:v==='F'?XF-lx:XB+lx,ay:Y0+ly};}).sort((a,b)=>a.ay-b.ay);
    let prev=-99;for(const l of L){l.y=Math.max(l.ay+3,prev+11);prev=l.y;}
    const over=L.length?L[L.length-1].y-300:0;if(over>0)for(const l of L)l.y-=over; // en alttaki taşarsa hepsi yukarı
    // Yazı kenarda (önde sola, arkada sağa yaslı); çizgi yazının bittiği yerden kola/gövdeye kadar uzanır, ucunda nokta.
    return L.map(l=>{const r=role(l.m),col=r==='p'?'#ff6b61':r==='s'?'#ffb340':'#9aa1ad',w=ANAT_LBL[l.m].length*4.7,F=v==='F';
      const tx=F?2:358,lx=F?tx+w+2:tx-w-2,kx=F?Math.max(lx+3,58):Math.min(lx-3,302);
      return `<path d="M${lx} ${l.y-3}H${kx}L${l.ax} ${l.ay}" stroke="${col}" stroke-width=".75" fill="none"/><circle cx="${l.ax}" cy="${l.ay}" r="1.8" fill="${col}" stroke="#15171c" stroke-width=".6"/>`
        +`<text x="${tx}" y="${l.y}" text-anchor="${F?'start':'end'}" font-size="8.6" font-weight="${r==='n'?400:700}" fill="${col}">${escapeHTML(ANAT_LBL[l.m])}</text>`;}).join('');
  };
  return `<svg class="muscle-map" viewBox="0 0 360 318" role="img" aria-label="Çalışan kaslar" font-family="system-ui,-apple-system,sans-serif" xmlns="http://www.w3.org/2000/svg">${fig(XF,'F')}${fig(XB,'B')}${labels('F')}${labels('B')}
    <text x="${XF}" y="314" text-anchor="middle" font-size="9" fill="#8b93a1">ÖN</text><text x="${XB}" y="314" text-anchor="middle" font-size="9" fill="#8b93a1">ARKA</text></svg>`;
}
// Eski basit harita (28.11.2026), yedek olarak duruyor.
function muscleMapSVGEski(g) {
  const role=m=>g.ana.includes(m) || (m==='rectus_femoris' && g.ana.includes('quad'))?C.prim:g.yardimci.includes(m)?C.sec:'#4a505c';
  const fig=cx=>`<circle cx="${cx}" cy="16" r="9" fill="#3a3f49"/><rect x="${cx-17}" y="28" width="34" height="54" rx="9" fill="#3a3f49"/><line x1="${cx-18}" y1="33" x2="${cx-25}" y2="82" stroke="#3a3f49" stroke-width="8" stroke-linecap="round"/><line x1="${cx+18}" y1="33" x2="${cx+25}" y2="82" stroke="#3a3f49" stroke-width="8" stroke-linecap="round"/>${[-1,1].map(s=>`<line x1="${cx+8*s}" y1="86" x2="${cx+9*s}" y2="128" stroke="#3a3f49" stroke-width="14" stroke-linecap="round"/><line x1="${cx+9*s}" y1="128" x2="${cx+9*s}" y2="160" stroke="#3a3f49" stroke-width="9" stroke-linecap="round"/>`).join('')}`;
  const pair=(cx,dx,cy,rx,ry,m)=>[-1,1].map(s=>`<ellipse cx="${cx+dx*s}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${role(m)}"/>`).join('');
  const front=45,back=135;
  return `<svg class="muscle-map" viewBox="0 0 180 176" role="img" aria-label="Çalışan kaslar" xmlns="http://www.w3.org/2000/svg">${fig(front)}${fig(back)}
    <ellipse cx="${front}" cy="62" rx="8" ry="14" fill="${role('core')}"/>${pair(front,9.5,108,5.5,15,'quad')}${pair(front,9.5,108,2.2,14,'rectus_femoris')}${pair(front,3.3,100,2.2,9,'adductor')}
    ${pair(front,7,28,4,2,'traps')}${pair(front,8,40,7,5,'chest')}${pair(front,19,34,3.6,4.5,'front_delt')}${pair(front,22.5,37,2.4,5,'side_delt')}${pair(front,20.5,48,3,7,'biceps')}${pair(front,22,56,2.4,3.4,'brachialis')}${pair(front,23.5,68,2.8,8,'forearm')}${pair(front,22.8,71,1.8,6.5,'forearm_flex')}${pair(back,23.5,69,2.8,8,'forearm_ext')}
    <ellipse cx="${back}" cy="29" rx="11" ry="3" fill="${role('traps')}"/>${pair(back,19,34,3.6,4.5,'rear_delt')}${pair(back,22.5,37,2.4,5,'side_delt')}${pair(back,20.5,49,3,7.5,'triceps')}
    <ellipse cx="${back}" cy="36" rx="9" ry="5" fill="${role('upper_back')}"/>${pair(back,11,54,4,11,'lats')}${pair(back,4,64,3,12,'erector')}${pair(back,7.5,90,7.5,7,'glute_max')}${pair(back,9.5,112,5.5,13,'hamstring')}${pair(back,9,139,4.5,9,'gastrocnemius')}
    <text x="${front}" y="174" text-anchor="middle" font-size="9" fill="#8b93a1">Ön</text><text x="${back}" y="174" text-anchor="middle" font-size="9" fill="#8b93a1">Arka</text></svg>`;
}
function openExerciseGuide(e) {
  // Küçük açılır pencere (29.11.2026): üstte Flow videosu (yoksa kodla çizilmiş animasyon), altında Hevy ve YouTube, hedef, kaslar; anlatım katlanır.
  const g=exGuide(e.name), fk=flowKey(e.name), hv=g?.hevy || hevyId(e.name);if(!g && !fk)return;
  const target=exerciseTarget(e), list=(a,c)=>a.map(m=>`<li><span class="dot ${c}"></span>${escapeHTML(MUSCLE_TR[m] || m)}</li>`).join('');
  const media=fk?`<div class="guide-anim flow"><video class="guide-video" src="data/flow/${fk}.mp4" poster="data/flow/${fk}.jpg" autoplay loop muted playsinline preload="auto"></video></div>`
    :g && ANIMS[g.anim]?`<div class="guide-anim">${exAnimSVG(g,'guide-svg')}</div>`
    :hv && HAREKET_FOTO.has(hv)?`<div class="guide-anim guide-photos"><img src="data/hareket/${hv}-0.jpg" alt=""><img src="data/hareket/${hv}-1.jpg" alt=""></div>`:'';
  openModal(e.name,`${media}
    <p class="guide-links">${hv?`<a class="hevy-link" href="https://hevy.com/exercise/${hv}" target="_blank" rel="noopener">Hevy'de gör ↗</a>`:''}<a class="hevy-link" href="${youtubeSearch(e.name)}" target="_blank" rel="noopener">YouTube'da izle ↗</a></p>
    ${target?`<p class="target-summary">Hedef: ${escapeHTML(parseTarget(target)?.summary || target)}</p>`:''}
    ${g?`<p>${escapeHTML(g.ozet)}</p>
    <div class="guide-muscles">${muscleMapSVG(g)}<p class="small harita-not"><span class="dot prim"></span>çok çalışır <span class="dot sec"></span>az çalışır, yardım eder (${HEVY_MUSCLES.has(g.id)?'Hevy':'genel bilgi'})</p></div>
    ${g.not?`<p class="small">Not: ${escapeHTML(g.not)}</p>`:''}
    <h3 class="kas-baslik">Kaslar yakından: nerede, neye bağlı, ne işe yarar</h3>
    <div class="kas-bolum">${g.ana.map(m=>kasKartHTML(m,'prim')).join('')}${g.yardimci.map(m=>kasKartHTML(m,'sec')).join('')}</div>
    <details class="guide-more"><summary>Bütün kasların adı ve yeri</summary>${muscleMapSVG(g,true)}</details>
    <details class="guide-more"><summary>Nasıl yapılır, sık hatalar</summary><ol>${g.adimlar.map(s=>`<li>${escapeHTML(s)}</li>`).join('')}</ol>
    <h3>Sık hatalar</h3><ul>${g.hatalar.map(s=>`<li>${escapeHTML(s)}</li>`).join('')}</ul>
    <p class="small">${escapeHTML(g.isinma)} ${escapeHTML(g.tempo || 'Tempo: 2-3 sn kontrollü in, altta zıplatma. Dizde ya da belde batma olursa bırak.')}</p></details>`:''}`);
}
// Kas kartı: anatomi görseli (kas kırmızı) + Türkçe ad, bilimsel ad, yeri, işi; altında görselin kaynağı ve lisansı.
function kasKartHTML(m,seviye) {
  const k=MUSCLE_INFO[m];if(!k)return '';
  const src=KAS_GORSEL[m], link=src?'https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(src[0].replace(/ /g,'_')):'';
  return `<div class="kas-kart ${seviye}" id="kas-${m}">${src?`<a class="kas-gorsel" href="${link}" target="_blank" rel="noopener" aria-label="${escapeHTML(k.tr)}: büyük görsel (Wikimedia Commons)">${kasFigurSVG(m,seviye)}</a>`:''}<div class="kas-metin">
    <p class="kas-ad"><span class="dot ${seviye}"></span><b>${escapeHTML(k.tr)}</b><span class="kas-seviye">${seviye==='prim'?'çok çalışır':'az çalışır'}</span></p>
    <p class="kas-sci">${escapeHTML(k.sci)}</p><p><b>Nerede:</b> ${escapeHTML(k.yer)}</p><p><b>Ne işe yarar:</b> ${escapeHTML(k.is)}</p>
    ${src?`<p class="kas-kaynak">Görsel: ${escapeHTML(src[1])} · ${escapeHTML(src[2])} · Wikimedia Commons</p>`:''}</div></div>`;
}
// Ders kitabı gibi etiketli görsel: solda/sağda anatomi resmi, öbür yanda üç etiket (kas, başladığı kemik, bağlandığı kemik),
// her biri Türkçe ve Latince aynı boyda; çizgi resimdeki noktaya gider. İşaret yoksa yalnız resim.
function kasFigurSVG(m,seviye) {
  const b=KAS_BAG[m], img=`data/kas/${m}.jpg`;
  if(!b)return `<svg class="kas-figur" viewBox="0 0 200 240" xmlns="http://www.w3.org/2000/svg"><image href="${img}" width="200" height="240"/></svg>`;
  const sag=(b.k[0]+b.b[0]+b.s[0])/3>=45, IX=sag?0:140, CX=sag?212:4, CW=124, LH=14.5;
  const P=([x,y])=>[IX+x*2,6+y*2.4];
  const col={k:seviye==='prim'?'#e0322a':'#e08600',b:'#1f6fd6',s:'#14936a'};
  const items=[
    {t:'k',p:P(b.k),bas:'KAS',tr:ANAT_LBL[m] || MUSCLE_INFO[m].tr,la:ANAT_LAT[m] || ''},
    {t:'b',p:P(b.b),bas:'BAŞLAR',tr:b.b[2],la:b.b[3]},
    {t:'s',p:P(b.s),bas:'BAĞLANIR',tr:b.s[2],la:b.s[3]}
  ].sort((a,c)=>a.p[1]-c.p[1]);
  let prev=-99;
  for(const it of items){it.lines=[...wrapWords(it.tr,17).map(x=>['tr',x]),...wrapWords(it.la,18).map(x=>['la',x])];it.h=12+it.lines.length*LH;it.y=Math.max(it.p[1]-10,prev+8);prev=it.y+it.h;}
  const over=prev-248;if(over>0){for(const it of items)it.y-=over;for(let i=items.length-2;i>=0;i--)items[i].y=Math.min(items[i].y,items[i+1].y-items[i].h-8);if(items[0].y<2){const d=2-items[0].y;for(const it of items)it.y+=d;}}
  const txt=items.map(it=>{const c=col[it.t],x=sag?CX:CX+CW,anc=sag?'start':'end',ex=sag?CX-3:CX+CW+3,ly=it.y+8;
    return `<path d="M${ex} ${ly}L${it.p[0]} ${it.p[1]}" stroke="${c}" stroke-width="1.1" fill="none"/><circle cx="${it.p[0]}" cy="${it.p[1]}" r="3.6" fill="${c}" stroke="#fff" stroke-width="1.3"/>`
      +`<text x="${x}" y="${it.y+10}" text-anchor="${anc}" font-size="10" font-weight="800" letter-spacing=".6" fill="${c}">${it.bas}</text>`
      +it.lines.map(([k,s],i)=>`<text x="${x}" y="${it.y+12+LH*(i+1)-2}" text-anchor="${anc}" font-size="13" ${k==='tr'?`font-weight="700" fill="${it.t==='k'?c:'#1d2128'}"`:'font-style="italic" fill="#3d4450"'}>${escapeHTML(s)}</text>`).join('');}).join('');
  return `<svg class="kas-figur" viewBox="0 0 340 252" role="img" font-family="system-ui,-apple-system,sans-serif" xmlns="http://www.w3.org/2000/svg"><rect width="340" height="252" rx="8" fill="#fff"/><image href="${img}" x="${IX}" y="6" width="200" height="240"/>${txt}</svg>`;
}
// YouTube araması (Programlayıcı'nın 4.0 rehberindeki gibi): hareketin adı + "nasıl yapılır"; "· 2. tur" gibi ekler atılır (29.11.2026).
function youtubeSearch(name) { return 'https://www.youtube.com/results?search_query='+encodeURIComponent(name.replace(/\s*·.*$/,'')+' nasıl yapılır'); }
init();

