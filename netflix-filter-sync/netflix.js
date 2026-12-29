// Runs on Netflix's watch history page. Does nothing unless the extension opened the tab.
// It only ever presses "Show More". It never touches the hide or clear buttons.
const P = 'viewing-activity-page+';
const el = s => document.querySelector(`[data-uia="${P}${s}"]`);
const links = () => document.querySelectorAll(`[data-uia="${P}list-item+description+title-link"]`);
const more = () => { const b = el('show-more-btn'); return b && !b.disabled ? b : null; };
const send = m => chrome.runtime.sendMessage(m);
const OVERLAP = 12;

// Watches for page changes rather than polling, because timers are slowed in background tabs.
function until(test, ms) {
  return new Promise(done => {
    if (test()) return done(true);
    const end = v => { o.disconnect(); clearTimeout(t); done(v); };
    const o = new MutationObserver(() => test() && end(true));
    const t = setTimeout(() => end(test()), ms);
    o.observe(document.documentElement, { childList: true, subtree: true });
  });
}

(async () => {
  const mode = await send({ type: 'job' });
  if (!mode) return;
  const sub = () => el('header+nested-page-nav+title+TitleBlock+Subtitle')
    || [...document.querySelectorAll('p,span,div')].find(e => !e.children.length && /^For \S/.test(e.textContent.trim()));
  if (!await until(() => sub()?.textContent.trim() && links().length, 30000))
    return send({ type: 'finish', status: { state: 'error', text: 'Could not find any watch history on the Netflix page.' } });
  const profile = sub().textContent.trim().replace(/^For\s+/i, '');

  if (mode === 'identify') return send({ type: 'finish', status: { state: 'confirm', profile } });

  const saved = (await chrome.storage.local.get('data')).data;
  if (!saved || saved.profile !== profile)
    return send({ type: 'finish', status: { state: 'error', text: `Netflix is on the profile “${profile}”, not “${saved?.profile}”. Switch profile on netflix.com, then sync again.` } });

  const key = r => r[0] + '|' + r[1];
  const known = new Set(saved.rows.map(key));
  const fresh = [];
  let read = 0, run = 0, complete = false;
  for (;;) {
    const list = links();
    for (; read < list.length; read++) {
      const a = list[read], row = [(a.parentElement.querySelector('span')?.textContent || '').trim(), a.textContent.trim()];
      if (known.has(key(row))) run++; else { run = 0; fresh.push(row); }
    }
    if (saved.complete && run >= OVERLAP) { complete = true; break; }
    const b = more();
    if (!b) { complete = true; break; }
    const n = list.length;
    b.click();
    const grew = () => links().length > n || !more();
    if (!await until(grew, 10000)) { more()?.click(); if (!await until(grew, 10000)) break; }
    if (read % 60 === 0) send({ type: 'progress', count: read });
  }
  await chrome.storage.local.set({ data: { profile, rows: [...fresh, ...saved.rows], complete, at: Date.now() } });
  send({ type: 'finish', status: complete ? { state: 'ok', added: fresh.length }
    : { state: 'error', text: 'Netflix stopped responding partway. What was read is saved. Sync again to get the rest.' } });
})();
