// Reads and writes one private JSON file in Azure Blob Storage (Shared Key signing, no packages needed).
const crypto = require('crypto');
async function call(method, { body, match, noneMatch, file = 'state.json' } = {}) {
  const account = process.env.DATA_ACCOUNT, path = `/nfs/${file}`;
  const base = process.env.DATA_ENDPOINT || `https://${account}.blob.core.windows.net`;
  const url = new URL(base + path);
  const x = { 'x-ms-date': new Date().toUTCString(), 'x-ms-version': '2021-08-06' };
  if (method === 'PUT') x['x-ms-blob-type'] = 'BlockBlob';
  const type = body === undefined ? '' : 'application/json';
  const length = body === undefined ? '' : String(Buffer.byteLength(body));
  const sign = [method, '', '', length, '', type, '', '', match || '', noneMatch || '', '', '',
    ...Object.keys(x).sort().map(k => `${k}:${x[k]}`), `/${account}${url.pathname}`].join('\n');
  const sig = crypto.createHmac('sha256', Buffer.from(process.env.DATA_KEY, 'base64')).update(sign, 'utf8').digest('base64');
  const headers = { ...x, Authorization: `SharedKey ${account}:${sig}` };
  if (type) headers['Content-Type'] = type;
  if (match) headers['If-Match'] = match;
  if (noneMatch) headers['If-None-Match'] = noneMatch;
  return fetch(url, { method, headers, body });
}
// Data saved before profiles existed moves into a profile called Main.
function shape(raw) {
  const { hidden = [], history = [], ...s } = { filters: {}, region: 'US', ...raw };
  if (!s.profiles) s.profiles = { Main: { hidden, history } };
  return s;
}

async function load() {
  const r = await call('GET');
  if (r.status === 404) return { state: shape({}), etag: null };
  if (!r.ok) throw Error(`Storage read failed: ${r.status} ${await r.text()}`);
  return { state: shape(await r.json()), etag: r.headers.get('etag') };
}
// Applies a change to the latest copy. If another device saved first, it reloads and tries again.
async function update(change) {
  for (let i = 0; i < 5; i++) {
    const { state, etag } = await load();
    change(state);
    const r = await call('PUT', { body: JSON.stringify(state), ...(etag ? { match: etag } : { noneMatch: '*' }) });
    if (r.ok) return state;
    if (r.status !== 412 && r.status !== 409) throw Error(`Storage write failed: ${r.status} ${await r.text()}`);
    await new Promise(r => setTimeout(r, 50 + Math.random() * 200));
  }
  throw Error('Storage was busy.');
}
// Plain read and write for files that can be rebuilt, such as the Leaving soon list.
async function read(file) {
  const r = await call('GET', { file });
  if (r.status === 404) return null;
  if (!r.ok) throw Error(`Storage read failed: ${r.status}`);
  return r.json();
}
async function write(file, data) {
  const r = await call('PUT', { file, body: JSON.stringify(data) });
  if (!r.ok) throw Error(`Storage write failed: ${r.status}`);
}
module.exports = { load, update, read, write };
