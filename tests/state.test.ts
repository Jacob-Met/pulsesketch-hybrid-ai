import {expect,test} from 'bun:test';
import {createDefaultGroove,validGroove,validArrangement} from '../src/state';
import {arrangeLocal,mutateLocal} from '../src/ai';
test('saved sessions require complete typed patches before UI restoration',()=>{
 const g=createDefaultGroove();expect(validGroove(JSON.parse(JSON.stringify(g)))).toBe(true);
 for(const patch of [{}, {...g.tracks.synth.patch,resonance:'bad'}, {...g.tracks.synth.patch,cutoff:Infinity}]){const bad=structuredClone(g);bad.tracks.synth.patch=patch as typeof g.tracks.synth.patch;expect(validGroove(bad)).toBe(false);}
 const bad=structuredClone(g);bad.tracks.bass.steps[0].notes=[NaN];expect(validGroove(bad)).toBe(false);
});
test('local musical edits and bounded arrangements pass the session contract',()=>{
 const g=createDefaultGroove();for(const kind of ['bass','drums','chords','patch','variation'] as const)expect(validGroove(mutateLocal(g,kind,'G major ninth bright'))).toBe(true);
 const a=arrangeLocal(g,'F minor ninth mellow');expect(validArrangement(a)).toBe(true);
 expect(validArrangement({...a,sections:[]})).toBe(false);expect(validArrangement({...a,source:'unknown'})).toBe(false);expect(validArrangement({...a,sections:a.sections.map(s=>({...s,bars:64}))})).toBe(false);
});
