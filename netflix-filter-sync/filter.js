// Runs on the filter page: shows sync status and hands the history to the page.
const EVERY = 12 * 3600e3;
const bar = document.createElement('section');
bar.className = 'panel row';
bar.id = 'syncbar';
bar.style.alignItems = 'center';
const text = document.createElement('span');
text.setAttribute('role', 'status');
bar.append(text);
document.querySelector('main').insertBefore(bar, document.getElementById('status'));

const start = mode => chrome.runtime.sendMessage({ type: 'start', mode });
const button = (label, fn) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; return b; };
const ago = t => { const m = Math.round((Date.now() - t) / 60e3);
  return m < 2 ? 'just now' : m < 90 ? m + ' minutes ago' : m < 2880 ? Math.round(m / 60) + ' hours ago' : Math.round(m / 1440) + ' days ago'; };

// Uses the page's own CSV loader, so the page itself needs no changes.
function deliver(data) {
  const titles = [...new Set(data.rows.map(r => r[1]))];
  if (!titles.length) return;
  const csv = 'Title,Date\n' + titles.map(t => '"' + t.replace(/"/g, '""') + '",""').join('\n') + '\n';
  const dt = new DataTransfer();
  dt.items.add(new File([csv], 'synced-from-netflix.csv', { type: 'text/csv' }));
  const input = document.getElementById('csv');
  input.dataset.profile = data.profile; // the page files it under this profile and skips it if nothing changed
  input.files = dt.files;
  input.dispatchEvent(new Event('change'));
}

async function useProfile(profile) {
  await chrome.storage.local.set({ data: { profile, rows: [], complete: false, at: 0 } });
  start('sync');
}

async function draw() {
  const { data, status } = await chrome.storage.local.get(['data', 'status']);
  const buttons = [];
  if (status?.state === 'working') {
    text.textContent = 'Reading your Netflix history…' + (status.count ? ' ' + status.count + ' entries so far.' : '');
  } else if (status?.state === 'confirm') {
    text.textContent = `Netflix is on the profile “${status.profile}”. Is that the one you watch on?`;
    buttons.push(button('Use ' + status.profile, () => useProfile(status.profile)), button('No, I switched profile. Check again', () => start('identify')));
  } else {
    const base = data?.at ? `Synced from “${data.profile}” ${ago(data.at)}, ${data.rows.length} entries.` : '';
    const note = status?.state === 'error' ? status.text : status?.added && data?.at ? `${status.added} new. Click Run search to refresh the list.` : '';
    text.textContent = [base, note].filter(Boolean).join(' ') || 'Connect Netflix to hide what you have already started.';
    if (data) buttons.push(button('Sync now', () => start('sync')), button('Change profile', () => start('identify')));
    else buttons.push(button('Connect Netflix', () => start('identify')));
  }
  bar.replaceChildren(text, ...buttons);
}

chrome.storage.onChanged.addListener((c, area) => {
  if (area !== 'local') return;
  if (c.data?.newValue?.at) deliver(c.data.newValue);
  draw();
});

(async () => {
  const { data, status } = await chrome.storage.local.get(['data', 'status']);
  if (data?.at) deliver(data);
  await draw();
  // Also resumes a "working" state left behind by a browser restart.
  if (data && (status?.state === 'working' || Date.now() - data.at > EVERY)) start('sync');
  else if (status?.state === 'working') start('identify');
})();
