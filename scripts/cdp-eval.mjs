const expr = process.argv[2] ?? 'document.body.innerText.slice(0,4000)';
const port = process.env.CDP_PORT ?? '9222';
const res = await fetch(`http://127.0.0.1:${port}/json/list`);
const list = await res.json();
const page = list.find((t) => t.type === 'page' && t.url.includes('5173')) ?? list.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 1;
const pending = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
function send(method, params={}) { const mid=id++; ws.send(JSON.stringify({id:mid,method,params})); return new Promise(r=>pending.set(mid,r)); }
await send('Runtime.enable');
const out = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 300000 });
console.log(JSON.stringify(out.result, null, 2));
ws.close(); process.exit(0);
