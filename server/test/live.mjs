// Checks a running admin tool against a real ejabberd. It turns mod_ping's
// send_pings on and off again, and adds and removes one account.
//   node server/test/live.mjs http://127.0.0.1:8080 admin@localhost <password>
import assert from 'node:assert/strict';

const [, , base, jid, password] = process.argv;
let cookie = '';
async function api(method, path, body) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: { 'x-exprsn': '1', cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  });
  cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  return { status: res.status, body: await res.json() };
}
const run = async (name, args = {}) => {
  const res = await api('POST', `/commands/${name}`, args);
  assert.equal(res.status, 200, `${name}: ${res.body.message}`);
  return res.body.result;
};

let session;
for (let i = 0; i < 40; i++) {
  session = await api('POST', '/login', { jid, password }).catch(() => undefined);
  if (session?.status === 200) break;
  await new Promise((r) => setTimeout(r, session?.status === 429 ? 10_000 : 3_000));
}
assert.equal(session?.status, 200, `Could not sign in: ${session?.body.message}`);
assert.ok(session.body.configEnabled && session.body.logsEnabled);

const catalog = (await api('GET', '/catalog')).body;
const known = new Set([...catalog.commands.map((c) => c.name), ...catalog.shellOnly]);
assert.deepEqual(session.body.allowed.filter((c) => !known.has(c)), [], 'Commands missing from the catalog');

const host = jid.split('@')[1];
await run('register', { user: 'live-check', host, password: 'x' });
assert.ok((await run('registered_users', { host })).includes('live-check'));
await run('unregister', { user: 'live-check', host });

let config = (await api('GET', '/config')).body;
const original = config.text;
const set = (value) => api('PUT', '/config/values', { etag: config.etag, changes: [{ path: ['modules', 'mod_ping'], value }] });
const bad = await set({ send_pings: 'perhaps' });
assert.equal(bad.status, 422);
assert.match(bad.body.message, /send_pings/);
assert.equal((await api('GET', '/config')).body.text, original, 'A refused change must leave the file alone');
const good = await set({ send_pings: true });
assert.equal(good.status, 200, good.body.message);
config = good.body;
assert.equal((await api('PUT', '/config', { etag: config.etag, text: original })).status, 200);
assert.ok((await api('GET', '/logs')).body.lines.length > 0);
console.log(`All checks passed against ejabberd: ${await run('status')}`);
