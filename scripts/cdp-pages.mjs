const port = process.env.CDP_PORT ?? '9222';
const res = await fetch(`http://127.0.0.1:${port}/json/list`);
const list = await res.json();
const page = list.find((t) => t.type === 'page' && t.url.includes('5173')) ?? list.find((t) => t.type === 'page');
if (!page) throw new Error('No app page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 1;
const pending = new Map();
const errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
};
function send(method, params = {}) { const mid = id++; ws.send(JSON.stringify({ id: mid, method, params })); return new Promise((r) => pending.set(mid, r)); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Page.reload', { ignoreCache: true });
await sleep(4000);
const pages = ['实验档案', '流场与片光', '合成图像', '互相关处理', '矢量后处理', '参数规划', '设置'];
const seen = [];
for (const name of pages) {
  await evalJs(`[...document.querySelectorAll('.nav-btn')].find(b=>b.innerText.includes(${JSON.stringify(name)}))?.click()`);
  await sleep(500);
  seen.push(await evalJs(`({h:document.querySelector('.topbar h1')?.innerText, cards:document.querySelectorAll('.card').length})`));
}
console.log(JSON.stringify({ seen, errors }, null, 2));
ws.close();
process.exit(errors.length ? 1 : 0);
