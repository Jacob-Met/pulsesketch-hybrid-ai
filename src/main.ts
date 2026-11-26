import { createAudioEngine, renderWav, renderMidi } from './audio';
import { mutateGroove, arrangeGroove, critiqueMix, cancelInference } from './ai';
import { getFirebaseStatus, saveProject } from './firebase';
import { mountUI } from './ui';
import { createInitialState, createDefaultGroove, validGroove, validArrangement, STORAGE_KEY } from './state';
import type { Arrangement, Groove, MutationKind, Patch, UIActions } from './types';
const state=createInitialState();
try{const raw=localStorage.getItem(STORAGE_KEY);if(raw){const saved=JSON.parse(raw);if(saved.version===1&&validGroove(saved.groove)){state.groove=saved.groove;if(validArrangement(saved.arrangement))state.arrangement=saved.arrangement;state.message='Your last idea, right where you left it.';}}}catch{}
const history:{groove:Groove;arrangement:Arrangement|null}[]=[];
let revision=0,operation=0,lastKnobAt=0,lastKnob='';
let transportOperation=0;
let pendingSave:AbortController|undefined;
let persistTimer:ReturnType<typeof setTimeout>|undefined;
let ui:ReturnType<typeof mountUI>|undefined;
const engine=createAudioEngine((absoluteStep:number)=>{state.step=absoluteStep;if(state.songPlaying&&state.arrangement){state.activeSection=engine.getMetrics().activeSection;const sections=state.arrangement.sections,section=sections[state.activeSection];if(section){const total=sections.reduce((n,s)=>n+s.bars*16,0),offset=sections.slice(0,state.activeSection).reduce((n,s)=>n+s.bars*16,0);state.step=absoluteStep%total-offset;state.groove=section.groove;}}ui?.update(state);});
engine.updateGroove(state.groove);
function refresh(){state.firebaseStatus=getFirebaseStatus();ui?.update(state);}
function cancelPending(){operation++;cancelInference();pendingSave?.abort();pendingSave=undefined;state.ai.busy=false;}
function persist(){clearTimeout(persistTimer);persistTimer=setTimeout(()=>{try{localStorage.setItem(STORAGE_KEY,JSON.stringify({version:1,groove:state.groove,arrangement:state.arrangement}));}catch{state.message='Local storage is full. Export your patch to keep this idea.';ui?.update(state);}},240);}
function checkpoint(){history.push({groove:structuredClone(state.groove),arrangement:structuredClone(state.arrangement)});if(history.length>40)history.shift();state.canUndo=true;}
function changed(message?:string){revision++;if(state.songPlaying){state.songPlaying=false;engine.setArrangement(null);}engine.updateGroove(state.groove);if(message)state.message=message;persist();refresh();}
function edit(fn:(g:Groove)=>void,message?:string,remember=true){if(remember)checkpoint();state.groove=structuredClone(state.groove);fn(state.groove);changed(message);}
function announceError(error:unknown){state.message=error instanceof Error?error.message:'That operation could not finish. Your groove is safe.';refresh();}
async function download(blob:Blob,name:string){const native=(window as Window & {PulseFiles?:{save(blob:Blob,name:string):Promise<void>}}).PulseFiles;if(native){await native.save(blob,name);return;}const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
const safeName=()=>state.groove.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'pulsesketch';
async function mutate(kind:MutationKind,prompt?:string){
 if(state.ai.busy)return;const startRevision=revision,id=++operation;state.ai.busy=true;state.message='Shaping the next variation…';refresh();
 try{const result=await mutateGroove(structuredClone(state.groove),kind,{mode:state.mode,airplane:state.airplane,prompt});if(id!==operation)return;if(startRevision!==revision){state.message='Your newer edits are kept. Try the mutation again when ready.';return;}if(!validGroove(result.groove))throw new Error('The variation was outside the instrument’s limits. Your groove is unchanged.');checkpoint();state.groove=result.groove;state.ai={...result,busy:false};changed(result.summary);}catch(error){if(id===operation)announceError(error);}finally{if(id===operation){state.ai.busy=false;refresh();}}
}
async function arrange(prompt?:string){
 if(state.ai.busy)return;const id=++operation,startRevision=revision;state.ai.busy=true;state.message='Building a song around your groove…';refresh();
 try{const result=await arrangeGroove(structuredClone(state.groove),{mode:state.mode,airplane:state.airplane,prompt});if(id!==operation)return;if(startRevision!==revision){state.message='Your newer edits are kept. Arrange the current groove again.';return;}if(!validArrangement(result.arrangement))throw new Error('The arrangement could not be loaded safely. Your groove is unchanged.');checkpoint();state.arrangement=result.arrangement;state.songPlaying=false;engine.setArrangement(null);state.activeSection=-1;state.ai={...result,busy:false};state.message=result.summary;revision++;persist();}catch(error){if(id===operation)announceError(error);}finally{if(id===operation){state.ai.busy=false;refresh();}}
}
async function critique(){
 if(state.ai.busy)return;const id=++operation,startRevision=revision;state.ai.busy=true;state.message='Listening to the balance…';refresh();
 try{const result=await critiqueMix(structuredClone(state.groove),{mode:state.mode,airplane:state.airplane});if(id!==operation)return;if(startRevision!==revision){state.message='The groove changed during critique. Run it again for the current mix.';return;}state.ai={...result,busy:false};state.message=result.observations.join(' · ');}catch(error){if(id===operation)announceError(error);}finally{if(id===operation){state.ai.busy=false;refresh();}}
}
async function exportFile(format:'wav'|'mid'|'json'){
 if(state.exporting)return;state.exporting=true;state.message=format==='wav'?'Rendering real audio. Your live groove keeps playing…':'Preparing your export…';refresh();
 const groove=structuredClone(state.groove),arrangement=state.arrangement?structuredClone(state.arrangement):undefined;
 try{if(format==='json')await download(new Blob([JSON.stringify({version:1,groove,arrangement},null,2)],{type:'application/json'}),`${safeName()}.pulsesketch.json`);else if(format==='mid')await download(renderMidi(groove,{bars:4,arrangement}),`${safeName()}.mid`);else await download(await renderWav(groove,{bars:4,arrangement}),`${safeName()}.wav`);state.message=format==='json'?'Patch exported. Keep the idea moving.':`${format.toUpperCase()} exported${arrangement?' · full arrangement':' · four-bar groove'}.`;}catch(error){announceError(error);}finally{state.exporting=false;refresh();}
}
const limits:Partial<Record<keyof Patch,[number,number]>>={cutoff:[80,18000],resonance:[.1,18],attack:[.001,2],decay:[.02,2],sustain:[0,1],release:[.02,3],drive:[0,1],detune:[0,40],chorus:[0,1],fmAmount:[0,1]};
const actions:UIActions={
 togglePlay(){const token=++transportOperation;if(state.playing||state.songPlaying){engine.stop();state.playing=false;state.songPlaying=false;engine.setArrangement(null);state.step=-1;state.message='Transport stopped. Your idea is saved here.';refresh();}else{void engine.start(state.groove).then(()=>{if(token!==transportOperation)return;state.playing=true;state.message='You’re live. Twist a knob or mutate the groove.';refresh();}).catch(error=>{if(token!==transportOperation)return;state.playing=false;state.songPlaying=false;engine.setArrangement(null);announceError(error);});}},
 playSong(){if(state.songPlaying){actions.togglePlay();return;}if(!state.arrangement)return;const token=++transportOperation;engine.stop();engine.setArrangement(state.arrangement);state.songPlaying=true;state.activeSection=0;void engine.start(state.groove).then(()=>{if(token!==transportOperation)return;state.playing=true;state.message='Playing your complete arrangement. Select a section to audition it.';refresh();}).catch(error=>{if(token!==transportOperation)return;state.playing=false;state.songPlaying=false;engine.setArrangement(null);announceError(error);});},
 setBpm(value){if(Number.isFinite(value))edit(g=>{g.bpm=Math.round(Math.max(60,Math.min(180,value)));});},
 setSwing(value){if(Number.isFinite(value))edit(g=>{g.swing=Math.max(0,Math.min(.75,value));});},
 focusTrack(id){state.focusedTrack=id;refresh();},
 toggleStep(id,index,velocity){if(index>=0&&index<16)edit(g=>{const s=g.tracks[id].steps[index];s.active=!s.active;if(s.active && velocity!==undefined)s.velocity=Math.max(.12,Math.min(1,velocity));if(id==='drums'&&s.active&&!s.drums?.length)s.drums=[index%4===0?'kick':'closedHat'];});},
 setKnob(key,value){const limit=limits[key];if(!limit||!Number.isFinite(value))return;const now=performance.now(),remember=lastKnob!==key||now-lastKnobAt>500;lastKnob=key;lastKnobAt=now;edit(g=>{(g.tracks[state.focusedTrack].patch as unknown as Record<string,unknown>)[key]=Math.max(limit[0],Math.min(limit[1],value));},undefined,remember);},
 toggleMute(id){edit(g=>{g.tracks[id].muted=!g.tracks[id].muted;});},toggleSolo(id){edit(g=>{g.tracks[id].solo=!g.tracks[id].solo;});},
 setVolume(id,value){if(Number.isFinite(value))edit(g=>{g.tracks[id].volume=Math.max(0,Math.min(1,value));});},
 setLength(id,value){if(Number.isFinite(value))edit(g=>{g.tracks[id].length=Math.max(1,Math.min(16,Math.round(value)));},'Independent track length set. Let the cycles overlap.');},
 noteOn(note){if(Number.isFinite(note))engine.noteOn(state.focusedTrack,Math.round(Math.max(0,Math.min(127,note))),.8);},noteOff(note){engine.noteOff(note);},
 mutate(kind,prompt){void mutate(kind,prompt);},arrange(prompt){void arrange(prompt);},critique(){void critique();},
 setMode(mode){cancelPending();state.mode=mode;state.message=mode==='only_in_cloud'&&state.airplane?'Airplane mode keeps this request local.':mode==='only_on_device'?'Device only. No cloud inference.':mode==='only_in_cloud'?'Cloud arrangement selected. Local fallback remains available.':'Device preferred. Your groove stays responsive.';refresh();},
 setAirplane(value){cancelPending();state.airplane=value;state.message=value?'Airplane mode. Music stays here.':'Online routes available when configured.';refresh();},
 exportFile(format){void exportFile(format);},
 save(){persist();if(state.airplane||state.mode==='only_on_device'){state.message='Saved on this device.';refresh();return;}pendingSave?.abort();const controller=pendingSave=new AbortController();void saveProject(state.groove,state.arrangement??undefined,controller.signal).then(result=>{if(controller.signal.aborted)return;state.message=result.message;refresh();}).catch(error=>{if(!controller.signal.aborted)announceError(error);}).finally(()=>{if(pendingSave===controller)pendingSave=undefined;});},
 reset(){checkpoint();cancelPending();state.groove=createDefaultGroove();state.arrangement=null;state.activeSection=-1;changed('Pocket signal restored. A fresh starting point.');},
 undo(){const previous=history.pop();if(!previous)return;cancelPending();state.groove=previous.groove;state.arrangement=previous.arrangement;state.canUndo=history.length>0;state.activeSection=-1;changed('Previous idea restored.');},
 setView(view){state.view=view;refresh();},
 selectSection(index){const section=state.arrangement?.sections[index];if(!section)return;checkpoint();state.groove=structuredClone(section.groove);state.activeSection=index;changed(`${section.name} · ${section.bars} bars · ${section.description}`);},
 getStereo(){return engine.getStereo();},
 getAnalyser(){return engine.getAnalyser();}
};
const root=document.getElementById('app');if(!root)throw new Error('PulseSketch mount element is missing.');
ui=mountUI(root,state,actions);refresh();
if('serviceWorker'in navigator&&!new URLSearchParams(location.search).has('qa'))void navigator.serviceWorker.register('/sw.js').catch(()=>{});
window.addEventListener('pagehide',event=>{transportOperation++;cancelPending();clearTimeout(persistTimer);try{localStorage.setItem(STORAGE_KEY,JSON.stringify({version:1,groove:state.groove,arrangement:state.arrangement}));}catch{}engine.dispose();state.playing=false;state.songPlaying=false;state.step=-1;if(event.persisted)ui?.update(state);else ui?.destroy();});
window.addEventListener('pageshow',event=>{if(event.persisted){engine.updateGroove(state.groove);refresh();}});
window.addEventListener('offline',()=>{state.message='Connection lost. The local engine keeps playing.';refresh();});
if(['localhost','127.0.0.1','[::1]'].includes(location.hostname))Object.assign(window,{__pulse:{getState:()=>structuredClone(state),actions,renderWav:(groove:Groove=state.groove,options?:Parameters<typeof renderWav>[1])=>renderWav(groove,options),renderMidi:(groove:Groove=state.groove,options?:Parameters<typeof renderMidi>[1])=>renderMidi(groove,options),mutateGroove,arrangeGroove,critiqueMix,getMetrics:()=>engine.getMetrics()}});
