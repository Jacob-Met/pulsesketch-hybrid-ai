import { expect, test } from 'bun:test';
import type { Groove, MutationKind, Track } from '../src/types';
import { TRACK_IDS } from '../src/types';
import { arrangeGroove, critiqueMix, mutateGroove, mutateLocal } from '../src/ai';
import { setCatalog } from '../src/audio/catalog';
import { STANDIN_CATALOG } from '../src/audio/standin';
setCatalog(STANDIN_CATALOG);

function groove():Groove {
  const tracks = {} as Groove['tracks'];
  for (const id of TRACK_IDS) {
    const instrument={drums:'kit_808',bass:'acid_bass',keys:'tine_piano',lead:'glide_lead',pad:'warm_pad',perc:'kit_perc'}[id];
    const track:Track = {id,name:id,instrument,params:{},reverb:.2,delay:0,duck:0,volume:.8,pan:0,length:id==='bass'?11:16,muted:false,solo:false,
      steps:Array.from({length:16},(_,i)=>({active:i%4===0,note:53,velocity:.8,gate:.7,probability:1,...(id==='drums'||id==='perc' ? {drums:['kick' as const]} : {})}))};
    tracks[id]=track;
  }
  return {id:'test',name:'Orbit',bpm:128,swing:.22,key:'F',scale:'minor',seed:928,tracks};
}
test('all five local mutations remain deterministic, bounded, independent of live state and under 120 ms', async ()=>{
  const g = groove(), original = structuredClone(g);
  for (const kind of ['bass','drums','chords','patch','variation'] as MutationKind[]) {
    const r = await mutateGroove(g,kind,{mode:'only_on_device',airplane:true,prompt:'D minor'});
    expect(r.provider).toBe('local');
    expect(r.groove).toEqual(mutateLocal(g,kind,'D minor'));
    expect(r.latencyMs).toBeLessThan(120);
    expect(r.groove.key).toBe('D');
    for (const track of Object.values(r.groove.tracks)) for (const step of track.steps) {
      for (const value of [step.velocity,step.probability,step.gate]) expect(value>=0 && value<=64).toBeTrue();
      for (const note of [step.note,...step.notes ?? []]) expect(Number.isInteger(note) && note>=0 && note<=127).toBeTrue();
    }
  }
  expect(g).toEqual(original);
});
test('airplane overrides all routes and offline arrangement has five playable sections',async()=>{
  const g = groove();
  const fetch = globalThis.fetch;
  let network=0;
  globalThis.fetch = Object.assign(async()=>{network++;throw Error('unexpected network')},fetch);
  try {
    for (const mode of ['only_in_cloud','prefer_on_device','only_on_device'] as const) {
      const opts = {mode,airplane:true};
      const r = await arrangeGroove(g,opts);
      expect(r.arrangement.sections.map(s=>s.name)).toEqual(['Intro','Verse','Drop','Bridge','Outro']);
      expect(r.arrangement.source).toBe('local');
      expect(r.arrangement.sections[0].groove.tracks.bass.muted).toBeTrue();
      expect((await critiqueMix(g,opts)).observations[0]).toContain('kick steps');
    }
    expect(network).toBe(0);
  } finally {globalThis.fetch=fetch;}
});
test('native callbacks correlate by request ID and browser model sessions are released',async()=>{
  const win = new EventTarget() as EventTarget & {PulseNano?:unknown;LanguageModel?:unknown};
  const previous = Object.getOwnPropertyDescriptor(globalThis,'window');
  Object.defineProperty(globalThis,'window',{configurable:true,value:win});
  const opts = {mode:'only_on_device' as const,airplane:true};
  const plan = JSON.stringify({density:5,rotation:2,degrees:[1,4,0],brightness:.2});
  try {
    win.PulseNano = {status:()=> 'ready',generate:(id:string)=>{
      win.dispatchEvent(new CustomEvent('pulse-nano-result',{detail:{id:'wrong',text:'wrong'}}));
      win.dispatchEvent(new CustomEvent('pulse-nano-result',{detail:{id,text:plan}}));
    }};
    expect((await mutateGroove(groove(),'bass',opts)).provider).toBe('nano');
    delete win.PulseNano;
    let destroys=0;
    win.LanguageModel = {availability:async()=> 'available',create:async()=>({prompt:async()=>plan,destroy:()=>{destroys++}})};
    expect((await mutateGroove(groove(),'bass',opts)).provider).toBe('browser-model');
    expect(destroys).toBe(1);
    win.LanguageModel = {availability:async()=> 'downloadable',create:()=>{throw Error('download not allowed')}};
    expect((await mutateGroove(groove(),'bass',opts)).provider).toBe('local');
  } finally {if (previous) Object.defineProperty(globalThis,'window',previous); else Reflect.deleteProperty(globalThis,'window');}
});
test('actual Firebase SDK handles intercepted cloud response and rejects malformed plan without live calls',()=>{
  const program = `
    globalThis.__PULSE_CONFIG__={PULSE_FIREBASE_API_KEY:'integration-fixture',PULSE_FIREBASE_APP_ID:'1:123:web:test',PULSE_FIREBASE_PROJECT_ID:'demo-pulse',PULSE_ENABLE_CLOUD:'true'};
    const requests=[];
    let invalid=false;
    let entered; const started=new Promise(resolve=>{entered=resolve});
    let pending=false, aborted=false;
    globalThis.fetch=async (url,init)=>{
      requests.push(String(url));
      if (!String(url).includes(':generateContent')) throw Error('unexpected transport');
      if (pending) return new Promise((_,reject)=>{entered();init.signal.addEventListener('abort',()=>{aborted=true;reject(new DOMException('Cancelled','AbortError'))},{once:true})});
      const prompt=JSON.parse(init.body).contents[0].parts[0].text;
      if (!prompt.includes('Current groove:')) throw Error('context missing');
      const section=name=>({name,bars:4,energy:.5,tracks:['lead','drums'],degrees:[3,2,0],description:'Answer with falling thirds'});
      const reply=invalid?'{}':JSON.stringify(prompt.includes('mix engineer')?{observations:['Fixture assertion from intercepted transport']}:{title:'Fixture arrangement',sections:['Intro','Verse','Drop','Bridge','Outro'].map(section),notes:['Thin the last bar']});
      return Response.json({candidates:[{index:0,content:{role:'model',parts:[{text:reply}]},finishReason:'STOP'}]});
    };
    const {arrangeGroove,critiqueMix,mutateGroove,cancelInference}=await import('./src/ai/index.ts');
    const g=${JSON.stringify(groove())};
    const options={mode:'only_in_cloud',airplane:false};
    const a=await arrangeGroove(g,options),c=await critiqueMix(g,options);
    invalid=true;
    const bad=await arrangeGroove(g,options);
    const airplane=await arrangeGroove(g,{...options,airplane:true});
    const device=await critiqueMix(g,{mode:'only_on_device',airplane:false});
    const live=await mutateGroove(g,'variation',{mode:'prefer_on_device',airplane:false});
    pending=true;
    const flight=critiqueMix(g,options);
    await started; cancelInference(); const cancelled=await flight;
    console.log(JSON.stringify({live:live.provider,aborted,cancelled:cancelled.provider,requests:requests.length,cloud:a.arrangement.source,title:a.arrangement.title,observation:c.observations[0],bad:bad.provider,offline:airplane.provider,device:device.provider}));
  `;
  const child=Bun.spawnSync([process.execPath,'-e',program],{stdout:'pipe',stderr:'pipe',cwd:process.cwd()});
  if (child.exitCode) throw Error(child.stderr.toString());
  expect(JSON.parse(child.stdout.toString().trim().split('\n').at(-1)!)).toEqual({live:'local',aborted:true,cancelled:'local',requests:4,cloud:'cloud',title:'Fixture arrangement',observation:'Fixture assertion from intercepted transport',bad:'local',offline:'local',device:'local'});
});
test('local direction controls change actual density, articulation and brightness',()=>{
  const g = groove(), track = (prompt:string) => mutateLocal(g,'bass',prompt).tracks.bass;
  const sparse=track('sparse dark staccato'), dense=track('dense bright legato');
  const pulseCount=(t:Track)=>t.steps.slice(0,t.length).filter(s=>s.active).length;
  expect(pulseCount(sparse)).toBeLessThan(pulseCount(dense));
  expect(sparse.params.cutoff).toBeLessThan(dense.params.cutoff);
  expect(sparse.steps[0].gate).toBeLessThan(dense.steps[0].gate);
});
test('retuning changes scale degrees across melodic tracks and excludes drum pitches',()=>{
  const g=groove();
  // Fifth octave scale in F minor, including the minor third, sixth and seventh.
  const before=[65,67,68,70,72,73,75];
  for (const id of ['lead','bass','keys','pad'] as const) before.forEach((n,i)=>{g.tracks[id].steps[i].note=n});
  g.tracks.pad.steps[0].notes=[65,68,72,75];
  const result=mutateLocal(g,'patch','transpose to G major');
  for (const id of ['lead','bass','keys','pad'] as const) {
    expect(result.tracks[id].steps.slice(0,7).map(s=>s.note)).toEqual([67,69,71,72,74,76,78]);
  }
  expect(result.tracks.pad.steps[0].notes).toEqual([67,71,74,78]);
  expect(result.tracks.drums).toEqual(g.tracks.drums);
  expect(result.tracks.perc).toEqual(g.tracks.perc);
});
test('chord voicings preserve requested quality while reducing harmonic jumps',async()=>{
  const g=groove();
  const plan={degrees:[0,4,3,0],density:7,rotation:2,brightness:.4};
  const voiced=mutateLocal(g,'chords','use minor ninth chords',plan);
  const chords=voiced.tracks.keys.steps.filter(s=>s.active).map(s=>s.notes!);
  expect(chords[0]).toEqual([53,56,60,63,67]);
  for (const [i,chord] of chords.entries()) {
    expect(chord).toHaveLength(5);
    expect([...new Set(chord.map(n=>n%12))]).toHaveLength(5);
    if (i) expect(Math.max(...chord.map((n,j)=>Math.abs(n-chords[i-1][j])))).toBeLessThanOrEqual(5);
  }
  const arrangement=(await arrangeGroove(g,{mode:'only_on_device',airplane:true,prompt:'in Bb dorian with major seventh chords'})).arrangement;
  for (const section of arrangement.sections) {
    expect(section.groove.key).toBe('Bb');
    expect(section.groove.scale).toBe('dorian');
    expect(section.groove.tracks.pad.steps[0].notes).toHaveLength(4);
  }
});
test('an arrangement direction changes playable counterline and channel dynamics',async()=>{
  const g=groove();
  const arrange=async (prompt:string)=>(await arrangeGroove(g,{mode:'only_on_device',airplane:true,prompt})).arrangement;
  const sparse=(await arrange('less intense')).sections[1], dense=(await arrange('energetic')).sections[1];
  expect(sparse.energy).toBeLessThan(dense.energy);
  expect(sparse.groove.tracks.bass.volume).toBeLessThan(dense.groove.tracks.bass.volume);
  const attacks=(track:Track)=>track.steps.filter(s=>s.active).length;
  expect(attacks(sparse.groove.tracks.lead)).toBeLessThan(attacks(dense.groove.tracks.lead));
});
test('Firestore serializes a project’s writes, skips cancelled snapshots, and recovers after failures',()=>{
  const program = `
    import {mock} from 'bun:test';
    globalThis.__PULSE_CONFIG__={PULSE_FIREBASE_API_KEY:'fixture',PULSE_FIREBASE_APP_ID:'demo',PULSE_FIREBASE_PROJECT_ID:'demo',PULSE_ENABLE_CLOUD:'true'};
    const first=Promise.withResolvers(), entered=Promise.withResolvers(), events=[];
    mock.module('firebase/app',()=>({initializeApp:()=>({})}));
    mock.module('firebase/auth',()=>({getAuth:()=>({currentUser:{uid:'owner'},authStateReady:async()=>{}}),signInAnonymously:async()=>{throw Error('unexpected sign-in')}}));
    mock.module('firebase/firestore/lite',()=>({
      getFirestore:()=>({}),doc:(_, ...path)=>path.join('/'),serverTimestamp:()=>0,
      setDoc:async(path,doc)=>{
        events.push(doc.name+' @ '+path);
        if (doc.name==='old') {entered.resolve();await first.promise;}
        if (doc.name==='failure') throw Error('simulated write failure');
      }
    }));
    const {saveProject}=await import('./src/firebase/index.ts');
    const g=${JSON.stringify(groove())};
    const old=saveProject({...g,name:'old'});
    await entered.promise;
    const abort=new AbortController();
    const skip=saveProject({...g,name:'skip'},null,abort.signal);
    const failed=saveProject({...g,name:'failure'});
    const newest={...g,name:'newest'};
    const last=saveProject(newest);
    newest.name='edited after save';
    abort.abort();
    await saveProject({...g,id:'another',name:'independent'});
    const before=[...events];
    first.resolve();
    const results=await Promise.all([old,skip,failed,last]);
    console.log(JSON.stringify({before,events,results:results.map(r=>r.ok)}));
  `;
  const child=Bun.spawnSync([process.execPath,'-e',program],{stdout:'pipe',stderr:'pipe',cwd:process.cwd()});
  if (child.exitCode) throw Error(child.stderr.toString());
  const earlier=['old @ users/owner/projects/test','independent @ users/owner/projects/another'];
  expect(JSON.parse(child.stdout.toString())).toEqual({before:earlier,events:[...earlier,'failure @ users/owner/projects/test','newest @ users/owner/projects/test'],results:[true,false,false,true]});
});

test('a direction that names a part changes that part and leaves the others alone',()=>{
  const g=groove();
  const changed=(prompt:string,kind:MutationKind='variation')=>{
    const r=mutateLocal(g,kind,prompt);
    return TRACK_IDS.filter(id=>JSON.stringify(r.tracks[id])!==JSON.stringify(g.tracks[id]));
  };
  expect(changed('make the bassline busier')).toEqual(['bass']);
  expect(changed('sparser drums')).toEqual(['drums']);
  expect(changed('a brighter lead')).toEqual(['lead']);
  expect(changed('softer pad','patch')).toEqual(['pad']);
  expect(changed('shaker groove')).toEqual(['perc']);
  expect(changed('use jazz chords','chords')).toEqual(['keys']);
  expect(changed('anything','bass')).toEqual(['bass']);
});
test('a patch mutation moves the instrument parameters of the target track',()=>{
  const g=groove();
  const r=mutateLocal(g,'patch','darker bassline');
  expect(r.tracks.bass.params).not.toEqual(g.tracks.bass.params);
  const resonance=STANDIN_CATALOG.find(i=>i.id==='acid_bass')!.params.find(p=>p.id==='cutoff')!;
  expect(r.tracks.bass.params.cutoff).toBeGreaterThanOrEqual(resonance.min);
  expect(r.tracks.bass.params.cutoff).toBeLessThanOrEqual(resonance.max);
});
