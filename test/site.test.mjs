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

const result = {
  link: 'https://example.test/mcp/example',
  setup: { claude: 'First', chatgpt: 'Second', claudeCode: 'Third', codex: 'Fourth\nwith a newline' },
};

function setup(fetch, { address = 'reader@example.test', consent = true, website = '' } = {}) {
  const form = element();
  const email = element({ value: address, validity: { valid: address.includes('@'), valueMissing: !address } });
  const agreement = element({ checked: consent });
  const button = element({ textContent: 'Get my link' });
  const feedback = element();
  const ready = element({ hidden: true });
  const link = element({
    setSelectionRange(start, end) { this.selection = [start, end]; },
    select() { this.selection = [0, this.value.length]; },
  });
  const copyButton = element({ textContent: 'Copy' });
  const rows = Object.keys(result.setup).map(key => element({ dataset: { setup: key } }));
  const page = {
    form, '#email': email, '#consent': agreement, '#news': element(), '#news-prompt': element(),
    '[name="website"]': element({ value: website }), 'button[type="submit"]': button,
    '#news-status': element(), '#feedback': feedback, '#ready': ready, '#link': link,
    '#copy': copyButton, '[data-section="cta"] a': element(),
  };
  const timers = new Map();
  const clipboard = { async writeText(value) { this.value = value; } };
  runInNewContext(read('../assets/register.js'), {
    document: {
      querySelector: selector => page[selector],
      querySelectorAll: selector => selector === '[data-setup]' ? rows : [],
    },
    fetch, AbortController, navigator: { clipboard },
    window: {
      setTimeout(callback, ms) { timers.set(ms, callback); return ms; },
      clearTimeout(id) { timers.delete(id); },
    },
  });
  const submit = () => form.handlers.submit({ preventDefault() {} });
  return { submit, email, agreement, button, feedback, form, timers, ready, link, rows, copyButton, clipboard,
    news: page['#news'], prompt: page['#news-prompt'], status: page['#news-status'] };
}

test('signup asks only for account consent and news follows setup', () => {
  const consent = home.match(/<input [^>]*id="consent"[^>]*>/)[0];
  const form = home.match(/<form[\s\S]*?<\/form>/)[0];
  assert.equal(form.match(/type="checkbox"/g).length, 1);
  assert.match(form, /<label class="visually-hidden" for="email">Email<\/label>/);
  assert.match(form, /href="\/privacy\/">Privacy<\/a>/);
  assert.doesNotMatch(form, /news|terms|email-hint/);
  assert.match(home, /id="ready" hidden[\s\S]*data-setup="codex"[\s\S]*<button [^>]*id="news"/);
  assert.match(consent, /required/);
  assert.doesNotMatch(consent, /checked/);
  assert.match(home, /href="#email">Get your link/);
  assert.match(home, /<input [^>]*id="link"[^>]*readonly/);
});

for (const [label, address] of [['empty submit', ''], ['invalid', 'bad-email'], ['consent missing', 'reader@example.test']]) {
  test(`shows the approved ${label} message before sending`, async () => {
    let sent = false;
    const state = setup(() => { sent = true; }, { address, consent: false });
    await state.submit();
    assert.equal(sent, false);
    assert.equal(state.feedback.textContent, copy.get(label));
    const field = label === 'consent missing' ? state.agreement : state.email;
    assert.equal(field.attributes.get('aria-invalid'), 'true');
    assert.equal(field.focused, true);
  });
}

test('a filled honeypot prevents registration', async () => {
  let sent = false;
  const state = setup(() => { sent = true; }, { website: 'filled' });
  await state.submit();
  assert.equal(sent, false);
});

test('sends one signup without news, shows the setup and copies the link', async () => {
  let finish;
  const requests = [];
  const state = setup((url, init) => {
    requests.push({ url, init });
    return new Promise(resolve => { finish = resolve; });
  });
  const submission = state.submit();
  assert.equal(state.button.textContent, copy.get('sending'));
  assert.equal(state.email.readOnly, true);
  await state.submit();
  assert.equal(requests.length, 1);
  const [{ url, init }] = requests;
  assert.equal(url, 'https://granthound-mcp.domainhound.workers.dev/signup');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body), { email: state.email.value, consent: true });
  assert.equal(init.signal.aborted, false);
  finish(Response.json(result));
  await submission;
  assert.equal(requests.length, 1);
  assert.equal(state.form.hidden, true);
  assert.equal(state.ready.hidden, false);
  assert.equal(state.link.value, result.link);
  assert.deepEqual(state.link.selection, [0, 0]);
  assert.deepEqual(state.rows.map(row => row.textContent), Object.values(result.setup));
  assert.equal(state.timers.size, 0);
  await state.copyButton.handlers.click();
  assert.equal(state.clipboard.value, result.link);
  assert.equal(state.copyButton.textContent, 'Copied');
});

test('only an explicit news request sends the personal link and repeated clicks do not resubmit', async () => {
  const requests = [];
  let finish;
  const state = setup((url, init) => {
    if (url.endsWith('/signup')) return Response.json(result);
    requests.push({ url, init });
    return new Promise(resolve => { finish = resolve; });
  });
  await state.submit();
  assert.equal(requests.length, 0);
  const pending = state.news.handlers.click();
  assert.equal(state.news.disabled, true);
  await state.news.handlers.click();
  assert.equal(requests.length, 1);
  const [{ url, init }] = requests;
  assert.equal(url, 'https://granthound-mcp.domainhound.workers.dev/news');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body), { link: result.link });
  finish(new Response(null, { status: 200 }));
  await pending;
  assert.equal(state.prompt.hidden, true);
  assert.equal(state.status.textContent, copy.get('news saved'));
  assert.equal(state.timers.size, 0);
});

for (const status of [202, 204]) {
  test(`deadline email requests succeed on HTTP ${status} without a body`, async () => {
    const state = setup(async url => url.endsWith('/signup')
      ? Response.json(result)
      : new Response(null, { status }));
    await state.submit();
    await state.news.handlers.click();
    assert.equal(state.prompt.hidden, true);
    assert.equal(state.status.textContent, copy.get('news saved'));
    assert.equal(state.timers.size, 0);
  });
}

test('failed news requests keep the link and allow retry without another signup', async () => {
  let attempts = 0;
  const state = setup(async () => {
    attempts++;
    if (attempts === 1) return Response.json(result);
    if (attempts === 2) return new Response(null, { status: 503 });
    if (attempts === 3) throw new TypeError('Network unavailable');
    return new Response(null, { status: 200 });
  });
  await state.submit();
  for (let i = 0; i < 2; i++) {
    await state.news.handlers.click();
    assert.equal(state.status.textContent, copy.get('news failed'));
    assert.equal(state.prompt.hidden, false);
    assert.equal(state.news.disabled, false);
    assert.equal(state.link.value, result.link);
    assert.equal(state.ready.hidden, false);
  }
  await state.news.handlers.click();
  assert.equal(state.status.textContent, copy.get('news saved'));
  assert.equal(attempts, 4);
});

test('when clipboard access is blocked, selects the link for manual copying', async () => {
  const state = setup(async () => Response.json(result));
  await state.submit();
  state.clipboard.writeText = async () => { throw new Error('Permission denied'); };
  await state.copyButton.handlers.click();
  assert.deepEqual(state.link.selection, [0, result.link.length]);
  assert.equal(state.copyButton.textContent, 'Copy');
});

function assertFailed(state, message) {
  assert.equal(state.feedback.textContent, copy.get(message));
  assert.equal(state.button.textContent, 'Get my link');
  assert.equal(state.email.value, 'reader@example.test');
  assert.equal(state.email.readOnly, false);
  assert.equal(state.agreement.checked, true);
  assert.equal(state.agreement.disabled, false);
  assert.equal(state.button.disabled, false);
  assert.equal(state.form.hidden, false);
  assert.equal(state.ready.hidden, true);
  assert.equal(state.timers.size, 0);
}

for (const [name, fetch, message] of [
  ['HTTP 400', async () => new Response(null, { status: 400 }), 'bad request'],
  ['HTTP 429', async () => new Response(null, { status: 429 }), 'rate limited'],
  ['HTTP 503', async () => new Response(null, { status: 503 }), 'failed'],
  ['incomplete setup', async () => Response.json({ link: result.link, setup: {} }), 'failed'],
  ['network error', async () => { throw new TypeError('Network unavailable'); }, 'failed'],
]) {
  test(`${name} shows the approved error and keeps the form editable`, async () => {
    const state = setup(fetch);
    await state.submit();
    assertFailed(state, message);
  });
}

test('aborts after eight seconds, keeps the email, and can retry', async () => {
  let attempts = 0;
  const state = setup((_url, { signal }) => {
    attempts += 1;
    if (attempts === 2) return Promise.resolve(Response.json(result));
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  const submission = state.submit();
  assert.deepEqual([...state.timers.keys()], [8000]);
  state.timers.get(8000)();
  await submission;
  assertFailed(state, 'failed');
  await state.submit();
  assert.equal(state.link.value, result.link);
});
