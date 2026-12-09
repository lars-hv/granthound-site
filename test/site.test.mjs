import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const home = read('../index.html');
const privacy = read('../privacy/index.html');
const copy = new Map(Array.from(read('./fixtures/copy.md').matchAll(/^## (.+)\n(.+)$/gm),
  ([, section, words]) => [section.toLowerCase(), words]));

function words(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/ *<svg\b[\s\S]*?<\/svg>/g, '')
    .replace(/<div class="status-bar"[\s\S]*?<\/div>/g, '')
    .replace(/<\/(?:p|li|h\d|dt|dd|div|figcaption|button|label|section)>/g, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ').trim();
}

test('homepage words match the approved copy', () => {
  const sections = [...home.matchAll(/<(?:section|div) [^>]*data-section="(\w+)"[^>]*>([\s\S]*?)(?=<(?:section|div|footer) [^>]*data-section=|<\/main>)/g)];
  assert.deepEqual(sections.map(([, section]) => section), ['hero', 'steps', 'coverage', 'proof', 'trust', 'cta']);
  for (const [, section, markup] of sections) assert.equal(words(markup), copy.get(section), section);
  assert.equal(home.match(/placeholder="([^"]+)"/)?.[1], copy.get('placeholder'));
  assert.equal(home.match(/class="skip-link"[^>]*>([^<]+)</)?.[1], copy.get('skip link'));
});

test('Privacy, Terms and Support are reachable and share the site footer', () => {
  const footer = home.match(/<footer[\s\S]*?<\/footer>/)?.[0];
  assert.equal(words(footer), `${copy.get('footer')} Privacy Terms Support`);
  for (const [slug, title] of [['privacy', 'Privacy'], ['terms', 'Terms'], ['support', 'Support']]) {
    const path = `/${slug}/`;
    const page = read(`..${path}index.html`);
    assert.ok(footer.includes(`<a href="${path}">${title}</a>`));
    assert.ok(page.includes(`<title>${title}</title>`));
    assert.equal(page.match(/<footer[\s\S]*?<\/footer>/)?.[0], footer);
    assert.match(page, /href="mailto:privacy@domainhound\.dev"/);
  }
  assert.equal(words(privacy.match(/<main\b[\s\S]*?<\/main>/)?.[0]), copy.get('privacy page'));
});

function element(properties = {}) {
  const handlers = {};
  const attributes = new Map();
  return {
    handlers, attributes, textContent: '', hidden: false,
    addEventListener(name, handler) { handlers[name] = handler; },
    setAttribute(name, value) { attributes.set(name, value); },
    removeAttribute(name) { attributes.delete(name); },
    focus() { this.focused = true; },
    ...properties,
  };
}

function setup(fetch, { address = 'reader@example.test', websiteValue = '', validity = { valid: true } } = {}) {
  const email = element({ value: address, validity, readOnly: false });
  const website = element({ value: websiteValue });
  const button = element({ textContent: 'Join the waitlist', disabled: false });
  const hint = element();
  const feedback = element();
  const cta = element();
  const fields = { '#email': email, '[name="website"]': website, button, '.small': hint };
  const form = element({ querySelector: selector => fields[selector] });
  const page = { '.watch-field': form, '.domain-status': feedback, '[data-section="cta"] a': cta };
  const timers = new Map();
  runInNewContext(read('../assets/waitlist.js'), {
    document: { querySelector: selector => page[selector] }, fetch, AbortController,
    window: {
      setTimeout(callback, ms) { timers.set(ms, callback); return ms; },
      clearTimeout(id) { timers.delete(id); },
    },
  });
  const submit = () => form.handlers.submit({ preventDefault() {} });
  return { submit, email, button, feedback, form, timers, cta, hint };
}

function assertFailed(state) {
  assert.equal(state.feedback.textContent, copy.get('failed'));
  assert.equal(state.button.textContent, copy.get('retry button'));
  assert.equal(state.email.value, 'reader@example.test');
  assert.equal(state.email.readOnly, false);
  assert.equal(state.button.disabled, false);
  assert.equal(state.form.hidden, false);
  assert.equal(state.timers.size, 0);
}

for (const [label, address] of [['empty submit', ''], ['invalid', 'bad-email']]) {
  test(`shows the approved ${label} message before sending`, async () => {
    let sent = false;
    const state = setup(() => { sent = true; }, { address, validity: { valid: false, valueMissing: !address } });
    await state.submit();
    assert.equal(sent, false);
    assert.equal(state.feedback.textContent, copy.get(label));
    assert.equal(state.email.attributes.get('aria-invalid'), 'true');
    assert.equal(state.email.focused, true);
  });
}

test('sends email and honeypot as JSON, shows Joining, then shows Joined on 2xx', async () => {
  const address = 'reader@example.test';
  let resolveFetch;
  let requests = 0;
  const state = setup((url, init) => {
    requests += 1;
    assert.equal(url, 'https://granthound-waitlist.domainhound.workers.dev/waitlist');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(init.body), { email: address, website: 'filled honeypot' });
    assert.equal(init.signal.aborted, false);
    return new Promise(resolve => { resolveFetch = resolve; });
  }, { address, websiteValue: 'filled honeypot' });

  const submission = state.submit();
  assert.equal(state.button.textContent, copy.get('sending'));
  assert.equal(state.email.readOnly, true);
  await state.submit();
  assert.equal(requests, 1);
  resolveFetch(new Response(null, { status: 204 }));
  await submission;
  assert.equal(state.form.hidden, true);
  assert.equal(state.feedback.textContent, copy.get('joined').replace('{email}', address));
  assert.equal(state.feedback.focused, true);
  assert.equal(state.cta.attributes.get('href'), '#waitlist-result');
  assert.equal(state.timers.size, 0);
});

test('a 4xx invalid response marks the email field and keeps it editable', async () => {
  const state = setup(async (_url, init) => {
    assert.deepEqual(JSON.parse(init.body), { email: 'reader@example.test', website: '' });
    return Response.json({ error: 'invalid' }, { status: 400 });
  });
  await state.submit();
  assert.equal(state.feedback.textContent, copy.get('invalid'));
  assert.equal(state.email.attributes.get('aria-invalid'), 'true');
  assert.equal(state.email.value, 'reader@example.test');
  assert.equal(state.email.readOnly, false);
  assert.equal(state.button.textContent, 'Join the waitlist');
  assert.equal(state.button.disabled, false);
  assert.equal(state.form.hidden, false);
  assert.equal(state.timers.size, 0);
});

for (const [name, fetch] of [
  ['HTTP 429', async () => Response.json({ error: 'rate_limited' }, { status: 429 })],
  ['HTTP 503', async () => Response.json({ error: 'invalid' }, { status: 503 })],
  ['malformed 4xx response', async () => new Response('Unavailable', { status: 400 })],
  ['network error', async () => { throw new TypeError('Network unavailable'); }],
]) {
  test(`${name} shows Failed and keeps the email`, async () => {
    const state = setup(fetch);
    await state.submit();
    assertFailed(state);
  });
}

test('aborts after eight seconds, keeps the email, and can retry', async () => {
  let attempts = 0;
  const state = setup((_url, { signal }) => {
    attempts += 1;
    if (attempts === 2) return Promise.resolve(Response.json({ ok: true }));
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  const submission = state.submit();
  assert.deepEqual([...state.timers.keys()], [8000]);
  state.timers.get(8000)();
  await submission;
  assertFailed(state);
  await state.submit();
  assert.equal(state.feedback.textContent, copy.get('joined').replace('{email}', 'reader@example.test'));
});
