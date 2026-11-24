import { cloudEnabled, configured, firebaseGenerate, supportsDeviceSDK } from '../firebase';
import type { AiOptions, Provider } from '../types';

interface LanguageSession { prompt(text:string, options:{signal:AbortSignal}):Promise<string>; destroy():void }
interface TextModel {
  availability(options:object):Promise<string>;
  create(options:object):Promise<LanguageSession>;
}
interface NativeBridge {status():string; generate(id:string, prompt:string):void}
type ModelWindow = Window & {PulseNano?:NativeBridge; LanguageModel?:TextModel};
interface Reply {text:string; provider:Provider}
const textOptions = {expectedInputs:[{type:'text',languages:['en']}],expectedOutputs:[{type:'text',languages:['en']}]};

const active = new Set<AbortController>();
export function cancelInference() {
  for (const controller of active) controller.abort();
}
async function deadline<T>(ms:number, parent:AbortSignal, work:(signal:AbortSignal)=>Promise<T>):Promise<T> {
  parent.throwIfAborted();
  const controller = new AbortController();
  let interrupt!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    interrupt = () => { controller.abort(); reject(new Error('Inference interrupted')); };
  });
  const timer = setTimeout(interrupt, ms);
  parent.addEventListener('abort', interrupt, {once:true});
  try {
    return await Promise.race([cancelled, work(controller.signal)]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener('abort', interrupt);
  }
}
function nativeReply(bridge:NativeBridge, text:string, signal:AbortSignal):Promise<Reply> {
  const id = crypto.randomUUID();
  return new Promise((resolve,reject) => {
    const clear = () => {
      window.removeEventListener('pulse-nano-result', receive);
      signal.removeEventListener('abort', cancelled);
    };
    const cancelled = () => { clear(); reject(new Error('Device deadline')); };
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<{id?:string;text?:string;error?:string}>).detail;
      if (!detail || detail.id !== id) return;
      clear();
      if (typeof detail.text === 'string' && detail.text.trim() && !detail.error) resolve({text:detail.text,provider:'nano'});
      else reject(new Error('Device model unavailable'));
    };
    window.addEventListener('pulse-nano-result',receive);
    signal.addEventListener('abort',cancelled,{once:true});
    try {signal.throwIfAborted(); bridge.generate(id,text);} catch (e) {clear(); reject(e);}
  });
}
async function deviceReply(win: ModelWindow, prompt:string, signal:AbortSignal):Promise<Reply | undefined> {
  if (win.PulseNano?.status() === 'ready') return nativeReply(win.PulseNano,prompt,signal);
  const model = win.LanguageModel;
  if (!model || await model.availability(textOptions) !== 'available') return;
  signal.throwIfAborted();
  if (configured && supportsDeviceSDK()) return firebaseGenerate(prompt,'only_on_device',signal);
  const session = await model.create({...textOptions,signal});
  try {
    signal.throwIfAborted();
    return {text:await session.prompt(prompt,{signal}),provider:'browser-model'};
  } finally { session.destroy(); }
}
export async function infer(prompt:string, options:AiOptions, live:boolean):Promise<{reply?:Reply;reason:string;cloudAttempt:boolean}> {
  const controller = new AbortController();
  active.add(controller);
  try { return await route(prompt, options, live, controller.signal); }
  finally { active.delete(controller); }
}
async function route(prompt:string, options:AiOptions, live:boolean, signal:AbortSignal):Promise<{reply?:Reply;reason:string;cloudAttempt:boolean}> {
  const offline = options.airplane || globalThis.navigator?.onLine === false;
  if (options.mode !== 'only_in_cloud' && typeof window !== 'undefined') {
    try {
      const reply = await deadline(live ? 65 : 7000, signal, signal => deviceReply(window as ModelWindow,prompt,signal));
      if (reply) return {reply,reason:'',cloudAttempt:false};
    } catch {
      if (live || offline || options.mode === 'only_on_device') return {reason:'Device model did not return in time or was unavailable',cloudAttempt:false};
    }
  }
  if (signal.aborted) return {reason:'Request cancelled',cloudAttempt:false};
  if (offline) return {reason:options.airplane ? 'Airplane mode' : 'Offline',cloudAttempt:false};
  if (options.mode === 'only_on_device') return {reason:'Device model unavailable',cloudAttempt:false};
  if (live && options.mode === 'prefer_on_device') return {reason:'Live device model unavailable',cloudAttempt:false};
  if (!cloudEnabled) return {reason:'Cloud disabled or unconfigured',cloudAttempt:false};
  try {
    const reply = await deadline(16000, signal, signal => firebaseGenerate(prompt,options.mode,signal));
    return {reply,reason:'',cloudAttempt:reply.provider === 'cloud'};
  } catch { return {reason:'Cloud request failed or timed out',cloudAttempt:true}; }
}
