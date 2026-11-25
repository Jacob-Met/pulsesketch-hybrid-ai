import type { AiOptions, AiMetadata, Groove, MutationKind, MutationResult, ArrangementResult, CritiqueResult, Provider, TrackId } from '../types';
import { TRACK_IDS } from '../types';
import { mutateLocal, arrangeLocal, critiqueLocal, buildArrangement, namedPart } from './music';
import type { MutationPlan, SectionPlan } from './music';
import { infer } from './route';
import { prepareArrangement } from './harmony';
export { mutateLocal, arrangeLocal, critiqueLocal };
export { cancelInference } from './route';

const names:Record<Provider,string> = {local:'Local engine',nano:'Gemini Nano', 'browser-model':'Browser model',cloud:'Cloud Gemini'};
function metadata(start:number,provider:Provider,summary:string,cloudAttempt:boolean):AiMetadata {
  return {provider,latencyMs:Math.round((performance.now()-start)*10)/10,summary,
    offline: !cloudAttempt && provider !== 'cloud',
    costLabel: cloudAttempt || provider === 'cloud' ? 'Cloud metered' : '$0.00'};
}
function summary(g:Groove) {
  return {key:g.key,scale:g.scale,bpm:g.bpm,swing:g.swing,tracks:TRACK_IDS.map(id=>{
    const t = g.tracks[id];
    return {id,volume:t.volume,pan:t.pan,muted:t.muted,solo:t.solo,instrument:t.instrument,params:t.params,
      pattern:t.steps.slice(0,t.length).map(s=>s.active ? (id==='drums' ? s.drums : s.notes ?? s.note) : null)};
  })};
}
function object(value:unknown):Record<string,unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected object');
  return value as Record<string,unknown>;
}
function json(text:string) {
  if (text.length > 32000) throw Error('Oversized response');
  return object(JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*/i,'').replace(/\s*\x60\x60\x60$/,'')));
}
function string(value:unknown,limit:number) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Missing text');
  return value.trim().slice(0,limit);
}
function number(value:unknown,min:number,max:number,integer=false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value<min || value>max || (integer && !Number.isInteger(value))) throw Error('Invalid number');
  return value;
}
function degrees(value:unknown):number[] {
  if (!Array.isArray(value) || !value.length || value.length>16) throw Error('Invalid phrase');
  return value.map(v=>number(v,0,13,true));
}
function mutationPlan(v:Record<string,unknown>):MutationPlan {
  return {density:number(v.density,1,16,true), rotation:number(v.rotation,0,15,true), degrees:degrees(v.degrees), brightness:number(v.brightness,0,1), ...(TRACK_IDS.includes(v.part as never) ? {part:v.part as TrackId} : {})};
}
function sectionPlan(value:unknown):SectionPlan {
  const v = object(value);
  if (!Array.isArray(v.tracks) || !v.tracks.length || v.tracks.length>6 || !v.tracks.every(t=>TRACK_IDS.includes(t))) throw Error('Invalid tracks');
  return {name:string(v.name,40),bars:number(v.bars,1,16,true),energy:number(v.energy,0,1),description:string(v.description,200),
    tracks:[...new Set(v.tracks)],degrees:degrees(v.degrees),...sectionFx(string(v.name,40))};
}
function sectionFx(name:string):Pick<SectionPlan,'fx'|'strip'> {
  if (/drop|chorus|hook/i.test(name)) return {fx:{impact:true,crash:true}};
  if (/verse|build/i.test(name)) return {fx:{riser:1,fill:true}};
  if (/bridge|break/i.test(name)) return {fx:{riser:1},strip:true};
  if (/intro/i.test(name)) return {fx:{fill:true},strip:true};
  return {fx:{crash:true}};
}
function textList(value:unknown) {
  if (!Array.isArray(value) || value.length<1 || value.length>6) throw Error('Invalid response list');
  return value.map(v=>string(v,280));
}
function request(g:Groove,options:AiOptions,task:string) {
  return task + '\nReturn only JSON. Current groove: ' + JSON.stringify(summary(g)) +
    '\nMusician direction: ' + (options.prompt || 'Use musical judgment').slice(0,280);
}
async function generate<T>(prompt:string,options:AiOptions,live:boolean,parse:(v:Record<string,unknown>,provider:Provider)=>T,local:()=>T) {
  const {reply,reason,cloudAttempt} = await infer(prompt,options,live);
  if (reply) {
    try { return {value:parse(json(reply.text),reply.provider), provider:reply.provider, detail:names[reply.provider],cloudAttempt}; }
    catch { return {value:local(),provider:'local' as const,detail:'Local engine · invalid model response',cloudAttempt}; }
  }
  return {value:local(),provider:'local' as const,detail:'Local engine · ' + reason,cloudAttempt};
}
export async function mutateGroove(g:Groove,kind:MutationKind,options:AiOptions):Promise<MutationResult> {
  const start = performance.now();
  const task = 'Design a '+kind+' mutation for this groove. Return {part:one of drums,bass,keys,lead,pad,perc,density:1–16 integer,rotation:0–15 integer,degrees:[0–13 scale degree integers starting at tonic=0],brightness:0–1}. If the musician names a part, use it as part.';
  const result = await generate(request(g,options,task),options,true,v=>mutateLocal(g,kind,options.prompt,mutationPlan(v)),()=>mutateLocal(g,kind,options.prompt));
  return {...metadata(start,result.provider,result.detail+' · '+(namedPart(options.prompt ?? '') ?? kind),result.cloudAttempt),groove:result.value};
}
export async function arrangeGroove(g:Groove,options:AiOptions):Promise<ArrangementResult> {
  const start = performance.now();
  const task = 'Compose an intro, verse, drop, bridge and outro. Return {title,sections:[{name,bars:1–16 integer,energy:0–1,description,tracks:[one or more of drums,bass,keys,lead,pad,perc],degrees:[countermelody scale degree integers 0–13 starting at tonic=0]}],notes:[short musical directions]}.';
  const r = await generate(request(g,options,task),options,false,(v,provider)=>{
    if (!Array.isArray(v.sections) || v.sections.length<5 || v.sections.length>8) throw Error('Incomplete arrangement');
    return buildArrangement(prepareArrangement(g,options.prompt ?? ''),string(v.title,100),v.sections.map(sectionPlan),textList(v.notes),provider);
  },()=>arrangeLocal(g,options.prompt));
  return {...metadata(start,r.provider,r.detail+' · '+r.value.sections.length+' sections',r.cloudAttempt),arrangement:r.value};
}
export async function critiqueMix(g:Groove,options:AiOptions):Promise<CritiqueResult> {
  const start = performance.now();
  const task = 'As a mix engineer, review the supplied sequence, note ranges, levels, pan, filter cutoffs and releases for potential frequency masking. No measured audio is supplied. Return {observations:[three concise specific, actionable observations]}.';
  const r = await generate(request(g,options,task),options,false,v=>textList(v.observations),()=>critiqueLocal(g));
  return {...metadata(start,r.provider,r.detail+' · mix critique',r.cloudAttempt),observations:r.value};
}
