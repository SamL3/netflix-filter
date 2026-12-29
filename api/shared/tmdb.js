const auth = require('./auth');
module.exports = async function tmdb(path, params, tries = 3) {
  const key = (process.env.TMDB_KEY || '').trim();
  if (!key) throw auth.fail(500, 'The TMDB key is not set in Azure. Run setup.ps1.');
  const p = new URLSearchParams(params), token = key.length > 60;
  if (!token) p.set('api_key', key);
  const r = await fetch(`${process.env.TMDB_ENDPOINT || 'https://api.themoviedb.org'}/3/${path}?${p}`, token ? { headers: { Authorization: 'Bearer ' + key } } : {});
  if (r.status === 429 && tries > 1) { await new Promise(ok => setTimeout(ok, 1000)); return tmdb(path, params, tries - 1); }
  if (r.status === 401) throw auth.fail(502, 'TMDB rejected the key stored in Azure. Run setup.ps1 -NewTmdbKey.');
  if (!r.ok) throw auth.fail(502, `TMDB returned error ${r.status}. Try again shortly.`);
  return r.json();
};
