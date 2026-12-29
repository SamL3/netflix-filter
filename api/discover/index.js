const auth = require('../shared/auth'), tmdb = require('../shared/tmdb'), { leaving, known } = require('../shared/leaving');
const allowed = ['watch_region', 'page', 'with_original_language', 'with_origin_country', 'with_keywords', 'vote_average.gte', 'vote_count.gte', 'sort_by', 'primary_release_date.lte', 'first_air_date.lte', 'with_genres', 'without_genres'];
const NETFLIX = 8, TITLE_PAGES = 3;

const discover = (kind, p) => tmdb(`discover/${kind}`, { ...p, with_watch_providers: NETFLIX, with_watch_monetization_types: 'flatrate', include_adult: 'false' });
const none = { total_pages: 0, results: [] };
const words = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// The same filters TMDB applies in discover, for lists that don't come from there.
function filter(p) {
  const ids = s => (s || '').split(/[|,]/).filter(Boolean).map(Number);
  const inc = ids(p.with_genres), exc = ids(p.without_genres), every = (p.with_genres || '').includes(',');
  const until = p['primary_release_date.lte'] || p['first_air_date.lte'];
  return x => {
    const g = x.genre_ids || [], date = x.release_date || x.first_air_date || '';
    return (!p.with_original_language || x.original_language === p.with_original_language)
      && (!inc.length || inc[every ? 'every' : 'some'](i => g.includes(i))) && !exc.some(i => g.includes(i))
      && (!p.with_keywords || g.includes(16)) // the only industry that uses a keyword is anime
      && x.vote_average >= Number(p['vote_average.gte'] || 0) && x.vote_count >= Number(p['vote_count.gte'] || 0)
      && (!until || (date && date <= until));
  };
}

async function byTitle(kind, p, q) {
  const page = Number(p.page) || 1;
  if (page > TITLE_PAGES) return none;
  const d = await tmdb(`search/${kind}`, { query: q, page, include_adult: 'false' });
  const fits = d.results.filter(filter(p));
  const onNetflix = await Promise.all(fits.map(async x => {
    const full = await tmdb(`${kind}/${x.id}`, { append_to_response: 'watch/providers' }).catch(() => null);
    const offers = full?.['watch/providers']?.results?.[p.watch_region]?.flatrate || [];
    return offers.some(o => o.provider_id === NETFLIX) && (!p.with_origin_country || (full.origin_country || []).includes(p.with_origin_country));
  }));
  return { total_pages: Math.min(d.total_pages, TITLE_PAGES), results: fits.filter((_, i) => onNetflix[i]) };
}

const hasAll = (want, text) => { const have = words(text || ''); return want.every(w => have.includes(w) || have.includes(w + 's') || have.includes(w.replace(/s$/, ''))); };

async function byLeaving(kind, p, q) {
  const fits = filter(p), want = words(q);
  const results = (await leaving(p.watch_region)).filter(x => x.kind === kind && fits(x)
    && (!p.with_origin_country || x.origin_country.includes(p.with_origin_country))
    && (!want.length || [x.title, x.name, x.original_title, x.original_name, ...x.topics.map(t => t.name)].some(t => hasAll(want, t))));
  return { total_pages: 1, results: results.map(({ topics, ...x }) => x) };
}

// Finds TMDB topics that contain the words, then titles tagged with any of them.
async function byTopic(kind, p, q) {
  const want = words(q);
  if (!want.length) return none;
  const found = (await tmdb('search/keyword', { query: q, page: 1 })).results
    .filter(k => hasAll(want, k.name))
    .sort((a, b) => a.name.length - b.name.length);
  if (!found.length) return none;
  // TMDB can't mix "and" with "or", so with anime only the closest topic is used.
  const with_keywords = p.with_keywords ? `${p.with_keywords},${found[0].id}` : found.map(k => k.id).join('|');
  return discover(kind, { ...p, with_keywords });
}

async function byWord(kind, p, q) {
  const [title, topic] = await Promise.all([byTitle(kind, p, q), byTopic(kind, p, q)]);
  const seen = new Set(title.results.map(x => x.id));
  return { total_pages: Math.max(title.total_pages, topic.total_pages), results: [...title.results, ...topic.results.filter(x => !seen.has(x.id))] };
}

module.exports = auth(async req => {
  const { kind } = req.query, q = String(req.query.q || '').trim().slice(0, 100);
  if (kind !== 'movie' && kind !== 'tv') throw auth.fail(400, 'Unknown type.');
  const p = {};
  for (const k of allowed) if (req.query[k]) p[k] = req.query[k];
  p.watch_region = /^[A-Z]{2}$/.test(p.watch_region) ? p.watch_region : 'US';
  if (req.query.leaving === '1') return byLeaving(kind, p, q);
  const [found, soon] = await Promise.all([q ? byWord(kind, p, q) : discover(kind, p), known(p.watch_region)]);
  const dates = new Map(soon.filter(x => x.kind === kind).map(x => [x.id, x.leaves]));
  return { total_pages: found.total_pages, results: found.results.map(x => dates.has(x.id) ? { ...x, leaves: dates.get(x.id) } : x) };
});
