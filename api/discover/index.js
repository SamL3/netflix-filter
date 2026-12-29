const auth = require('../shared/auth');
const allowed = ['watch_region', 'page', 'with_original_language', 'with_origin_country', 'with_keywords', 'vote_average.gte', 'vote_count.gte', 'sort_by', 'primary_release_date.lte', 'first_air_date.lte', 'with_genres', 'without_genres'];
const NETFLIX = 8, TITLE_PAGES = 3;

async function tmdb(path, params) {
  const key = (process.env.TMDB_KEY || '').trim();
  if (!key) throw auth.fail(500, 'The TMDB key is not set in Azure. Run setup.ps1.');
  const p = new URLSearchParams(params), token = key.length > 60;
  if (!token) p.set('api_key', key);
  const r = await fetch(`${process.env.TMDB_ENDPOINT || 'https://api.themoviedb.org'}/3/${path}?${p}`, token ? { headers: { Authorization: 'Bearer ' + key } } : {});
  if (r.status === 401) throw auth.fail(502, 'TMDB rejected the key stored in Azure. Run setup.ps1 -NewTmdbKey.');
  if (!r.ok) throw auth.fail(502, `TMDB returned error ${r.status}. Try again shortly.`);
  return r.json();
}
const discover = (kind, p) => tmdb(`discover/${kind}`, { ...p, with_watch_providers: NETFLIX, with_watch_monetization_types: 'flatrate', include_adult: 'false' });
const none = { total_pages: 0, results: [] };
const words = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// TMDB's title search has no filters, so the same filters are applied here.
async function byTitle(kind, p, q) {
  const page = Number(p.page) || 1;
  if (page > TITLE_PAGES) return none;
  const d = await tmdb(`search/${kind}`, { query: q, page, include_adult: 'false' });
  const ids = s => (s || '').split(/[|,]/).filter(Boolean).map(Number);
  const inc = ids(p.with_genres), exc = ids(p.without_genres), every = (p.with_genres || '').includes(',');
  const until = p['primary_release_date.lte'] || p['first_air_date.lte'];
  const fits = d.results.filter(x => {
    const g = x.genre_ids || [], date = x.release_date || x.first_air_date || '';
    return (!p.with_original_language || x.original_language === p.with_original_language)
      && (!inc.length || inc[every ? 'every' : 'some'](i => g.includes(i))) && !exc.some(i => g.includes(i))
      && (!p.with_keywords || g.includes(16)) // the only industry that uses a keyword is anime
      && x.vote_average >= Number(p['vote_average.gte'] || 0) && x.vote_count >= Number(p['vote_count.gte'] || 0)
      && (!until || (date && date <= until));
  });
  const onNetflix = await Promise.all(fits.map(async x => {
    const full = await tmdb(`${kind}/${x.id}`, { append_to_response: 'watch/providers' }).catch(() => null);
    const offers = full?.['watch/providers']?.results?.[p.watch_region]?.flatrate || [];
    return offers.some(o => o.provider_id === NETFLIX) && (!p.with_origin_country || (full.origin_country || []).includes(p.with_origin_country));
  }));
  return { total_pages: Math.min(d.total_pages, TITLE_PAGES), results: fits.filter((_, i) => onNetflix[i]) };
}

// Finds TMDB topics that contain the words, then titles tagged with any of them.
async function byTopic(kind, p, q) {
  const want = words(q);
  if (!want.length) return none;
  const found = (await tmdb('search/keyword', { query: q, page: 1 })).results
    .filter(k => { const have = words(k.name); return want.every(w => have.includes(w) || have.includes(w + 's') || have.includes(w.replace(/s$/, ''))); })
    .sort((a, b) => a.name.length - b.name.length);
  if (!found.length) return none;
  // TMDB can't mix "and" with "or", so with anime only the closest topic is used.
  const with_keywords = p.with_keywords ? `${p.with_keywords},${found[0].id}` : found.map(k => k.id).join('|');
  return discover(kind, { ...p, with_keywords });
}

module.exports = auth(async req => {
  const { kind } = req.query, q = String(req.query.q || '').trim().slice(0, 100);
  if (kind !== 'movie' && kind !== 'tv') throw auth.fail(400, 'Unknown type.');
  const p = {};
  for (const k of allowed) if (req.query[k]) p[k] = req.query[k];
  if (!q) return discover(kind, p);
  const [title, topic] = await Promise.all([byTitle(kind, p, q), byTopic(kind, p, q)]);
  const seen = new Set(title.results.map(x => x.id));
  return { total_pages: Math.max(title.total_pages, topic.total_pages), results: [...title.results, ...topic.results.filter(x => !seen.has(x.id))] };
});
