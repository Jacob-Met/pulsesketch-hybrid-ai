import { resolve, extname, sep } from 'node:path';
const root = resolve(import.meta.dir, '..', 'dist');
if (!await Bun.file(resolve(root, 'index.html')).exists()) await import('./build.ts');
const port = Number(process.env.PORT ?? 4173);
const bindHost = process.env.HOST ?? '127.0.0.1';
const server = Bun.serve({
  hostname: bindHost, port,
  async fetch(request) {
    const url = new URL(request.url);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', {status: 405});
    if (url.pathname === '/health') return Response.json({ok:true, instrument:'PulseSketch'});
    let pathname: string;
    try { pathname = decodeURIComponent(url.pathname); } catch { return new Response('Invalid path', {status:400}); }
    if (pathname === '/dev-config.js' && ['localhost','127.0.0.1','::1'].includes(bindHost) && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)) {
      const token = process.env.PULSE_APPCHECK_DEBUG_TOKEN;
      return new Response(token ? `globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN=${JSON.stringify(token === 'true' ? true : token)};` : '// App Check debug is disabled.\n', {headers:{'Content-Type':'text/javascript','Cache-Control':'no-store'}});
    }
    const filePath = resolve(root, '.' + (pathname.endsWith('/') ? pathname + 'index.html' : pathname));
    if (!filePath.startsWith(root + sep) || pathname.includes('\0')) return new Response('Not found', {status:404});
    const file = Bun.file(filePath);
    if (!await file.exists()) return new Response('Not found', {status:404});
    const types: Record<string,string> = {'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8','.webmanifest':'application/manifest+json','.wasm':'application/wasm','.svg':'image/svg+xml'};
    return new Response(request.method === 'HEAD' ? null : file, {headers:{'Content-Type':types[extname(filePath)] ?? file.type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options':'nosniff', 'Service-Worker-Allowed':'/'}});
  }
});
console.log(`PulseSketch → ${server.url}`);
