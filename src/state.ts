import { HITS, TRACK_IDS, type AppState, type Groove } from './types';
import { loadSong } from './songs';
export const STORAGE_KEY = 'pulsesketch.session.v2';
export const DEFAULT_SONG = 'night-drive';
export function createDefaultGroove(seed = 2718): Groove {
  const g = loadSong(DEFAULT_SONG).groove;
  g.seed = seed; g.id = 'night-drive-pocket'; g.name = 'Night Drive';
  return g;
}
export function createInitialState():AppState{return {groove:createDefaultGroove(),playing:false,songPlaying:false,step:-1,focusedTrack:'lead',pen:'kick',mode:'prefer_on_device',airplane:false,ai:{provider:'local',latencyMs:0,summary:'Ready to shape your next idea.',offline:true,costLabel:'$0.00',busy:false},arrangement:null,activeSection:-1,view:'scope',message:'Press play. Make something move.',firebaseStatus:'Local session',exporting:false,canUndo:false,sound:{engine:'Hamon engine',ready:false,pending:0,cached:0}};}
const finite=(v:unknown,min:number,max:number):v is number => typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
const integer=(v:unknown,min:number,max:number):v is number => finite(v,min,max)&&Number.isInteger(v);
const text=(v:unknown,max:number):v is string => typeof v==='string'&&v.trim().length>0&&v.length<=max;
const record=(v:unknown):v is Record<string,unknown> => !!v&&typeof v==='object'&&!Array.isArray(v);
const hitNames:string[]=[...HITS];
export function validGroove(value:unknown):value is Groove{
 if(!record(value))return false;
 const g=value;
 if(!text(g.id,120)||!text(g.name,120)||!finite(g.bpm,60,180)||!finite(g.swing,0,.75)||!integer(g.seed,-2147483648,4294967295)||!['minor','major','dorian'].includes(String(g.scale))||!['C','C#','Db','D','D#','Eb','E','F','F#','Gb','G','G#','Ab','A','A#','Bb','B'].includes(String(g.key))||!record(g.tracks))return false;
 if(g.master!==undefined&&(!record(g.master)||!finite(g.master.tape,0,1)||!finite(g.master.width,0,2)))return false;
 const tracks=g.tracks;
 return TRACK_IDS.every(id=>{
  const t=tracks[id];if(!record(t)||t.id!==id||!text(t.name,80)||!text(t.instrument,60)||typeof t.muted!=='boolean'||typeof t.solo!=='boolean'||!finite(t.volume,0,1)||!finite(t.pan,-1,1)||!finite(t.reverb,0,1)||!finite(t.delay,0,1)||!finite(t.duck,0,1)||!integer(t.length,1,16)||!Array.isArray(t.steps)||t.steps.length!==16||!record(t.params))return false;
  if(!Object.entries(t.params).every(([k,v])=>k.length<=40&&finite(v,-100000,100000)))return false;
  return t.steps.every(s=>record(s)&&typeof s.active==='boolean'&&integer(s.note,0,127)&&finite(s.velocity,0,1)&&finite(s.probability,0,1)&&finite(s.gate,.01,64)&&(s.notes===undefined||(Array.isArray(s.notes)&&s.notes.length<=8&&s.notes.every(n=>integer(n,0,127))))&&(s.drums===undefined||(Array.isArray(s.drums)&&s.drums.length<=12&&s.drums.every(d=>typeof d==='string'&&hitNames.includes(d))))&&(s.vels===undefined||(Array.isArray(s.vels)&&s.vels.length<=12&&s.vels.every(v=>finite(v,0,1)))));
 });
}
export function validArrangement(value:unknown):value is import('./types').Arrangement{
 if(!record(value)||!text(value.title,120)||!['local','nano','browser-model','cloud'].includes(String(value.source))||!Array.isArray(value.notes)||value.notes.length>12||!value.notes.every(n=>text(n,500))||!Array.isArray(value.sections)||value.sections.length<1||value.sections.length>12)return false;
 let bars=0;
 return value.sections.every(s=>{
  if(!record(s)||!text(s.name,60)||!text(s.description,500)||!integer(s.bars,1,64)||!finite(s.energy,0,1)||!validGroove(s.groove))return false;
  if(s.pages!==undefined&&(!Array.isArray(s.pages)||s.pages.length<1||s.pages.length>64||!s.pages.every(validGroove)))return false;
  if(s.automation!==undefined&&(!Array.isArray(s.automation)||s.automation.length>12||!s.automation.every(a=>record(a)&&(TRACK_IDS as string[]).includes(String(a.track))&&text(a.param,40)&&finite(a.from,0,1)&&finite(a.to,0,1))))return false;
  if(s.fx!==undefined&&(!record(s.fx)||(s.fx.riser!==undefined&&!integer(s.fx.riser,1,8))))return false;
  bars+=s.bars;return bars<=128;});
}
