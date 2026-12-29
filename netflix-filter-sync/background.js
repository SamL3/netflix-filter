// Opens the watch history in a background tab, stores what netflix.js reads, closes the tab.
const HISTORY = 'https://www.netflix.com/settings/viewed';
const getJob = async () => (await chrome.storage.session.get('job')).job;
const setStatus = status => chrome.storage.local.set({ status });

async function start(mode) {
  const old = await getJob();
  if (old) {
    const alive = await chrome.tabs.get(old.tabId).catch(() => null);
    if (alive && Date.now() - old.at < 15 * 60e3) return;
    if (alive) await chrome.tabs.remove(old.tabId).catch(() => {});
  }
  await setStatus({ state: 'working', count: 0 });
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  await chrome.storage.session.set({ job: { tabId: tab.id, mode, at: Date.now() } });
  await chrome.tabs.update(tab.id, { url: HISTORY });
}

async function finish(status) {
  const job = await getJob();
  await chrome.storage.session.remove('job');
  await setStatus(status);
  if (job) await chrome.tabs.remove(job.tabId).catch(() => {});
}

async function handle(msg, sender) {
  const job = await getJob();
  const fromJob = job && sender.tab && sender.tab.id === job.tabId;
  if (msg.type === 'start') return start(msg.mode);
  if (msg.type === 'job') return fromJob ? job.mode : null;
  if (!fromJob) return;
  if (msg.type === 'progress') return setStatus({ state: 'working', count: msg.count });
  if (msg.type === 'finish') return finish(msg.status);
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  handle(msg, sender).then(r => reply(r ?? null), e => finish({ state: 'error', text: String(e.message || e) }).then(() => reply(null)));
  return true;
});

chrome.tabs.onUpdated.addListener(async (id, info, tab) => {
  if (info.status !== 'complete' || !tab.url || !tab.url.startsWith('http')) return;
  const job = await getJob();
  if (job && job.tabId === id && !tab.url.startsWith(HISTORY))
    finish({ state: 'error', text: 'Netflix needs you to sign in or pick a profile. Open netflix.com, do that, then sync again.' });
});
chrome.tabs.onRemoved.addListener(async id => {
  const job = await getJob();
  if (job && job.tabId === id) finish({ state: 'error', text: 'The Netflix tab was closed before the sync finished.' });
});
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: 'https://nfs.saml3.com/' }));
