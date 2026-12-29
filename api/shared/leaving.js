// Titles leaving Netflix in the next 31 days, from the Streaming Availability API.
// The free plan has a monthly limit, so the list is fetched at most once a day and only when someone asks for it.
const crypto = require('crypto');
const auth = require('./auth'), tmdb = require('./tmdb'), { read, write } = require('./blob');
const DAY = 24 * 3600e3, HOUR = 3600e3, MAX_PAGES = 12;
const file = region => `leaving-${region.toLowerCase()}.json`;
const key = () => { const k = (process.env.LEAVING_KEY || '').trim(); return k === 'none' ? '' : k; };
const keyId = () => crypto.createHash('sha256').update(key()).digest('hex').slice(0, 12);
const current = items => items.filter(x => !x.leaves || x.leaves * 1000 > Date.now());

async function changes(region) {
  const rapid = /msh.+jsn/.test(key()); // keys from RapidAPI use a different address and header
  const base = process.env.LEAVING_ENDPOINT || (rapid ? 'https://streaming-availability.p.rapidapi.com' : 'https://api.movieofthenight.com/v4');
  const found = new Map();
  let cursor = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const p = new URLSearchParams({ country: region.toLowerCase(), change_type: 'expiring', item_type: 'show', catalogs: 'netflix', include_unknown_dates: 'true' });
    if (cursor) p.set('cursor', cursor);
    const r = await fetch(`${base}/changes?${p}`, { headers: { [rapid ? 'X-RapidAPI-Key' : 'X-API-Key']: key() } });
    if (r.status === 401 || r.status === 403) throw auth.fail(502, 'The Leaving soon key was rejected. Run setup.ps1 -NewLeavingKey.');
    if (r.status === 429) throw auth.fail(502, 'The Leaving soon service has reached its request limit. Try again later.');
    if (r.status === 400 || r.status === 404) throw auth.fail(502, 'Leaving soon is not available for this country.');
    if (!r.ok) throw auth.fail(502, `The Leaving soon service returned error ${r.status}. Try again later.`);
    const d = await r.json();
    for (const c of d.changes || []) {
      const id = d.shows?.[c.showId]?.tmdbId;
      if (/^(movie|tv)\/\d+$/.test(id || '') && !found.get(id)) found.set(id, c.timestamp || 0);
    }
    if (!d.hasMore || !d.nextCursor) break;
    cursor = d.nextCursor;
  }
  return found;
}

// Adds what the filters need, so later searches don't have to ask TMDB again.
async function details(found) {
  const queue = [...found], out = [];
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let next; (next = queue.shift());) {
      const [path, leaves] = next, [kind, id] = path.split('/');
      const x = await tmdb(path, { append_to_response: 'keywords' }).catch(() => null);
      if (!x) continue;
      const words = x.keywords?.keywords || x.keywords?.results || [];
      out.push({ kind, id: Number(id), leaves, title: x.title, name: x.name, original_title: x.original_title, original_name: x.original_name,
        original_language: x.original_language, vote_average: x.vote_average || 0, vote_count: x.vote_count || 0, popularity: x.popularity || 0,
        release_date: x.release_date, first_air_date: x.first_air_date, poster_path: x.poster_path,
        genre_ids: (x.genres || []).map(g => g.id), origin_country: x.origin_country || [], topics: words.map(w => ({ id: w.id, name: w.name })) });
    }
  }));
  if (found.size && !out.length) throw auth.fail(502, 'TMDB did not return any details. Try again shortly.');
  return out;
}

const busy = new Map();
async function refresh(region, old) {
  try {
    const items = await details(await changes(region));
    await write(file(region), { at: Date.now(), items });
    return items;
  } catch (e) {
    // Wait an hour before trying again, so a problem can't use up the monthly limit.
    await write(file(region), { ...old, retry: Date.now() + HOUR, keyId: keyId(), problem: e.status ? e.message : 'The Leaving soon list could not be loaded. Try again later.' }).catch(() => {});
    if (old?.items) return old.items;
    throw e;
  }
}
async function leaving(region) {
  if (!key()) throw auth.fail(400, 'Leaving soon needs its own free key. Run setup.ps1 -NewLeavingKey.');
  const old = await read(file(region));
  if (old?.items && Date.now() - old.at < DAY) return current(old.items);
  if (old?.retry > Date.now() && old.keyId === keyId()) { // a new key clears the wait
    if (old.items) return current(old.items);
    throw auth.fail(502, old.problem);
  }
  if (!busy.has(region)) busy.set(region, refresh(region, old).finally(() => busy.delete(region)));
  return current(await busy.get(region));
}
// For labels on ordinary searches: uses the stored list and never fetches a new one.
async function known(region) {
  if (!key() || !region) return [];
  const old = await read(file(region)).catch(() => null);
  return old?.items && Date.now() - old.at < 7 * DAY ? current(old.items) : [];
}
module.exports = { leaving, known };
