const crypto = require('crypto');
const clean = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const digest = s => crypto.createHash('sha256').update(s).digest();
const reply = (status, body) => ({ status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });

// Wraps a function so it runs only with the right access key.
module.exports = run => async (context, req) => {
  try {
    const want = clean(process.env.ACCESS_KEY);
    if (want.length < 16) { context.res = reply(500, { error: 'ACCESS_KEY is not set in Azure. Run setup.ps1.' }); return; }
    if (!crypto.timingSafeEqual(digest(clean(req.headers['x-access-key'])), digest(want))) {
      await new Promise(r => setTimeout(r, 1000)); // slows guessing
      context.res = reply(401, { error: 'That access key is not right.' }); return;
    }
    context.res = reply(200, await run(req));
  } catch (e) {
    context.log.error(e);
    context.res = reply(e.status || 500, { error: e.status ? e.message : 'The server had a problem. Try again.' });
  }
};
module.exports.fail = (status, message) => Object.assign(new Error(message), { status });
