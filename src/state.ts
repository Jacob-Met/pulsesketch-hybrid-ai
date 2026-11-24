import type { AppState, DrumVoice, Groove, Patch, Step, Track, TrackId } from './types';
export const STORAGE_KEY = 'pulsesketch.session.v1';
export function createDefaultGroove(seed = 2718): Groove {
  const patch: Patch = {oscillator:'sawtooth',cutoff:2800,resonance:1.8,attack:.012,decay:.24,sustain:.32,release:.26,drive:.12,detune:8,chorus:.12,fmAmount:.25};
  const step = (note = 60, active = false): Step => ({active,note,velocity:.72,probability:1,gate:.65});
  const track = (id:TrackId,name:string,volume:number):Track => ({id,name,muted:false,solo:false,volume,pan:0,length:16,steps:Array.from({length:16},()=>step()),patch:{...patch}});
  const synth=track('synth','POLY',.49);synth.pan=.12;
  [0,3,6,8,10,14].forEach((i,j)=>{synth.steps[i]={...step([65,72,75,68,72,79][j],true),velocity:[.8,.5,.65,.76,.53,.58][j],gate:.55}});
  const bass=track('bass','BASS',.68);bass.patch={...patch,oscillator:'sawtooth',cutoff:720,resonance:5.1,attack:.003,decay:.2,sustain:.23,release:.12,drive:.25,detune:0,chorus:0};
  [0,3,6,8,11,14].forEach((i,j)=>{bass.steps[i]={...step([29,29,36,32,29,39][j],true),velocity:i%4===0?.95:.66,gate:.68}});
  const drums=track('drums','RHYTHM',.72);drums.patch={...patch,cutoff:12000,drive:.08,chorus:0};
  for(let i=0;i<16;i++){const voices:DrumVoice[]=[];if(i%4===0)voices.push('kick');if(i===4||i===12)voices.push('snare','clap');if(i%2===0)voices.push(i===6||i===14?'openHat':'closedHat');if(i===7||i===15)voices.push('closedHat');if(i===11)voices.push('rim');drums.steps[i]={...step(36,voices.length>0),drums:voices,velocity:i%4===0?.88:.58,gate:.3};}
  const pad=track('pad','ATMOS',.28);pad.pan=-.18;pad.patch={...patch,oscillator:'triangle',cutoff:1800,resonance:.7,attack:.38,decay:.45,sustain:.65,release:.85,chorus:.55,drive:0,detune:12};
  pad.steps[0]={...step(53,true),notes:[53,56,60,67],gate:3.8,velocity:.52};pad.steps[8]={...step(49,true),notes:[49,53,56,63],gate:3.8,velocity:.48};
  return {id:'pocket-signal',name:'Pocket signal',bpm:128,swing:.12,key:'F',scale:'minor',seed,tracks:{synth,bass,drums,pad}};
}
export function createInitialState():AppState{return {groove:createDefaultGroove(),playing:false,songPlaying:false,step:-1,focusedTrack:'synth',mode:'prefer_on_device',airplane:false,ai:{provider:'local',latencyMs:0,summary:'Ready to shape your next idea.',offline:true,costLabel:'$0.00',busy:false},arrangement:null,activeSection:-1,view:'scope',message:'Press play. Make something move.',firebaseStatus:'Local session',exporting:false,canUndo:false};}
const finite=(v:unknown,min:number,max:number):v is number => typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const integer=(v:unknown,min:number,max:number):v is number => finite(v,min,max)&&Number.isInteger(v);
const text=(v:unknown,max:number):v is string => typeof v==='string'&&v.trim().length>0&&v.length<=max;
const record=(v:unknown):v is Record<string,unknown> => !!v&&typeof v==='object'&&!Array.isArray(v);
const patchLimits:Record<string,[number,number]>={cutoff:[40,24000],resonance:[.1,20],attack:[.001,4],decay:[.01,4],sustain:[0,1],release:[.01,4],drive:[0,1],detune:[-100,100],chorus:[0,1],fmAmount:[0,1]};
const drums=['kick','snare','clap','closedHat','openHat','rim'];
export function validGroove(value:unknown):value is Groove{
 if(!record(value))return false;
 const g=value;
 if(!text(g.id,120)||!text(g.name,120)||!finite(g.bpm,60,180)||!finite(g.swing,0,.75)||!integer(g.seed,-2147483648,4294967295)||!['minor','major','dorian'].includes(String(g.scale))||!['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B'].includes(String(g.key))||!record(g.tracks))return false;
 const tracks=g.tracks;
 return ['synth','bass','drums','pad'].every(id=>{
  const t=tracks[id];if(!record(t)||t.id!==id||!text(t.name,80)||typeof t.muted!=='boolean'||typeof t.solo!=='boolean'||!finite(t.volume,0,1)||!finite(t.pan,-1,1)||!integer(t.length,1,16)||!Array.isArray(t.steps)||t.steps.length!==16||!record(t.patch))return false;
  const p=t.patch;if(!['sine','square','sawtooth','triangle','custom','fm'].includes(String(p.oscillator))||!Object.entries(patchLimits).every(([key,[min,max]])=>finite(p[key],min,max)))return false;
  return t.steps.every(s=>record(s)&&typeof s.active==='boolean'&&integer(s.note,0,127)&&finite(s.velocity,0,1)&&finite(s.probability,0,1)&&finite(s.gate,.01,16)&&(s.notes===undefined||(Array.isArray(s.notes)&&s.notes.length<=8&&s.notes.every(n=>integer(n,0,127))))&&(s.drums===undefined||(Array.isArray(s.drums)&&s.drums.length<=6&&s.drums.every(d=>typeof d==='string'&&drums.includes(d)))));
 });
}
export function validArrangement(value:unknown):value is import('./types').Arrangement{
 if(!record(value)||!text(value.title,120)||!['local','nano','browser-model','cloud'].includes(String(value.source))||!Array.isArray(value.notes)||value.notes.length>12||!value.notes.every(n=>text(n,500))||!Array.isArray(value.sections)||value.sections.length<1||value.sections.length>12)return false;
 let bars=0;
 return value.sections.every(s=>{if(!record(s)||!text(s.name,60)||!text(s.description,500)||!integer(s.bars,1,64)||!finite(s.energy,0,1)||!validGroove(s.groove))return false;bars+=s.bars;return bars<=128;});
}
