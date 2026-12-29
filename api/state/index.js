const auth = require('../shared/auth'), { load, update } = require('../shared/blob');
const text = (v, n) => typeof v === 'string' && v.length > 0 && v.length <= n;
const bad = () => { throw auth.fail(400, 'That change was not understood.'); };
const put = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true });

const validIds = ids => Array.isArray(ids) && ids.every(i => /^(movie|tv)\d+$/.test(i));

const validName = n => text(n, 40) && n === n.trim() && !/\p{C}/u.test(n);
const who = (s, name) => {
  if (typeof name !== 'string' || !Object.hasOwn(s.profiles, name)) throw auth.fail(400, 'That profile no longer exists. Reload the page.');
  return s.profiles[name];
};
const free = (s, name) => { if (Object.keys(s.profiles).some(n => n.toLowerCase() === name.toLowerCase())) throw auth.fail(400, `There is already a profile called “${name}”.`); };

const ops = {
  saveFilter: ({ name, value: v }) => {
    if (!text(name, 80) || !v || typeof v !== 'object' || !Array.isArray(v.genres)) bad();
    const f = { q: String(v.q || '').slice(0, 100), type: String(v.type), style: String(v.style || ''), lang: String(v.lang), score: String(v.score), sort: String(v.sort), unseen: !!v.unseen, leaving: !!v.leaving, genres: v.genres.slice(0, 40).map(String),
      without: Array.isArray(v.without) ? v.without.slice(0, 40).map(String) : [], match: v.match === 'all' ? 'all' : 'any' };
    return s => put(s.filters, name, f);
  },
  deleteFilter: ({ name }) => text(name, 80) ? s => { delete s.filters[name]; } : bad(),
  hide: ({ profile, ids }) => validIds(ids) ? s => { const p = who(s, profile); p.hidden = [...new Set([...p.hidden, ...ids])]; } : bad(),
  unhide: ({ profile, ids }) => validIds(ids) ? s => { const p = who(s, profile); p.hidden = p.hidden.filter(i => !ids.includes(i)); } : bad(),
  // The hidden list. It keeps the title, year and poster so the list can be shown without asking TMDB.
  block: ({ profile, item: i }) => {
    if (!i || !validIds([i.id]) || !text(i.title, 300)) bad();
    const item = { id: i.id, title: i.title, year: /^\d{4}$/.test(i.year) ? i.year : '', poster: /^\/[\w.-]{1,100}$/.test(i.poster) ? i.poster : '' };
    return s => { const p = who(s, profile); p.blocked = [item, ...(p.blocked || []).filter(b => b.id !== item.id)]; };
  },
  unblock: ({ profile, id }) => validIds([id]) ? s => { const p = who(s, profile); p.blocked = (p.blocked || []).filter(b => b.id !== id); } : bad(),
  // Creates the profile if it is new, so the Edge extension can sync one that isn't here yet.
  history: ({ profile, titles }) => {
    if (!validName(profile) || !Array.isArray(titles) || titles.length > 100000 || !titles.every(t => text(t, 1000))) bad();
    return s => { if (!Object.hasOwn(s.profiles, profile)) put(s.profiles, profile, { hidden: [], history: [] }); s.profiles[profile].history = titles; };
  },
  addProfile: ({ name }) => validName(name) ? s => { free(s, name); put(s.profiles, name, { hidden: [], history: [] }); } : bad(),
  renameProfile: ({ name, to }) => validName(to) ? s => {
    const p = who(s, name);
    if (name.toLowerCase() !== to.toLowerCase()) free(s, to);
    delete s.profiles[name]; put(s.profiles, to, p);
  } : bad(),
  deleteProfile: ({ name }) => s => {
    who(s, name);
    if (Object.keys(s.profiles).length < 2) throw auth.fail(400, 'You need at least one profile.');
    delete s.profiles[name];
  },
  region: ({ region }) => /^[A-Z]{2}$/.test(region) ? s => { s.region = region; } : bad()
};
module.exports = auth(async req => {
  if (req.method === 'GET') return (await load()).state;
  const b = req.body;
  if (!b || !Object.hasOwn(ops, b.op)) bad();
  await update(ops[b.op](b));
  return { ok: true };
});
