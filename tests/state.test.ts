import {expect,test} from 'bun:test';
import {createDefaultGroove,validGroove,validArrangement} from '../src/state';
import {arrangeLocal,mutateLocal} from '../src/ai';
import {setCatalog} from '../src/audio/catalog';
import {STANDIN_CATALOG} from '../src/audio/standin';
setCatalog(STANDIN_CATALOG);
test('saved sessions require complete typed tracks before UI restoration',()=>{
 const g=createDefaultGroove();expect(validGroove(JSON.parse(JSON.stringify(g)))).toBe(true);
 for(const params of [null, {cutoff:'bad'}, {cutoff:Infinity}]){const bad=structuredClone(g);bad.tracks.lead.params=params as unknown as typeof g.tracks.lead.params;expect(validGroove(bad)).toBe(false);}
 const noInstrument=structuredClone(g);(noInstrument.tracks.bass as {instrument:unknown}).instrument='';expect(validGroove(noInstrument)).toBe(false);
 const bad=structuredClone(g);bad.tracks.bass.steps[0].notes=[NaN];expect(validGroove(bad)).toBe(false);
 const hit=structuredClone(g);hit.tracks.drums.steps[0].drums=['cowbell' as never];expect(validGroove(hit)).toBe(false);
});
test('local musical edits and bounded arrangements pass the session contract',()=>{
 const g=createDefaultGroove();for(const kind of ['bass','drums','chords','patch','variation'] as const)expect(validGroove(mutateLocal(g,kind,'G major ninth bright'))).toBe(true);
 const a=arrangeLocal(g,'F minor ninth mellow');expect(validArrangement(a)).toBe(true);
 expect(validArrangement({...a,sections:[]})).toBe(false);expect(validArrangement({...a,source:'unknown'})).toBe(false);expect(validArrangement({...a,sections:a.sections.map(s=>({...s,bars:64}))})).toBe(false);
});
