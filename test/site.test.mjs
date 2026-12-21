import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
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

test('the hero and closing each have both setup links without JavaScript', () => {
  const claude = copy.get('add to claude');
  assert.equal(new URL(claude).searchParams.get('connectorUrl'), copy.get('connector address'));
  for (const section of ['hero', 'cta']) {
    const markup = home.split(`data-section="${section}"`)[1].split('</section>')[0];
    const links = [...markup.matchAll(/<a class="action" href="([^"]+)">([^<]+)<\/a>/g)];
    assert.deepEqual(links.map(([, href, label]) => [label, href.replaceAll('&amp;', '&')]), [
      ['Add to Claude', claude],
      ['Add to Codex', copy.get('add to codex')],
    ]);
    assert.match(markup, /Add to Codex<\/a>\s*<p role="status"><\/p>/);
    assert.doesNotMatch(markup, /<dl\b/);
  }
  const ids = [...home.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test('homepage words match the approved copy', () => {
  const sections = [...home.matchAll(/<(?:section|div) [^>]*data-section="(\w+)"[^>]*>([\s\S]*?)(?=<(?:section|div|footer) [^>]*data-section=|<\/main>)/g)];
  assert.deepEqual(sections.map(([, section]) => section), ['hero', 'steps', 'coverage', 'proof', 'trust', 'cta']);
  for (const [, section, markup] of sections) assert.equal(words(markup), copy.get(section), section);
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

test('the homepage has no setup rows, address field or sign-up', () => {
  assert.doesNotMatch(home, /Connector address|watch-field|instructions|<input|<button|<code|<form|signup|register\.js|#email|follows up/i);
  assert.match(home, /<script defer src="assets\/connector\.js"><\/script>/);
  assert.equal(home.match(/<li>/g).length, 3);
  assert.doesNotMatch(read('../assets/connector.js'), /fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/);
});

test('Support includes the three setup lines, Codex target and account note', () => {
  const support = read('../support/index.html');
  const setup = support.split('Connect Grant Hound</h2>')[1].split('</section>')[0];
  const lines = [...setup.matchAll(/<p\b[^>]*>(.*?)<\/p>/g)];
  assert.deepEqual(lines.map(([, line]) => words(line)),
    ['claude', 'codex', 'chatgpt', 'closing'].map(key => copy.get(`support ${key}`)));
  assert.match(lines[1][0], /^<p id="codex">/);
  assert.equal(copy.get('connector address'), 'https://granthound-mcp.domainhound.workers.dev/mcp');
  assert.deepEqual([...lines[1][1].matchAll(/<code>(.*?)<\/code>/g)].map(match => match[1]),
    [copy.get('codex command'), copy.get('connector address')]);
});

function setupCopy(clipboard) {
  const links = [0, 1].map(() => ({
    href: copy.get('add to codex'),
    nextElementSibling: { textContent: '' },
    addEventListener(type, handler) { this[type] = handler; },
  }));
  const location = { href: '/' };
  runInNewContext(read('../assets/connector.js'), {
    document: {
      querySelectorAll(selector) {
        assert.equal(selector, `a[href="${copy.get('add to codex')}"]`);
        return links;
      },
    },
    navigator: { clipboard }, window: { location },
  });
  return { links, location };
}

test('either Codex link copies the command and confirms only beside that link', async () => {
  for (const index of [0, 1]) {
    const writes = [];
    const { links, location } = setupCopy({ async writeText(value) { writes.push(value); } });
    const event = new Event('click', { cancelable: true });
    await links[index].click(event);
    assert.ok(event.defaultPrevented);
    assert.deepEqual(writes, [copy.get('codex command')]);
    assert.equal(links[index].nextElementSibling.textContent, copy.get('codex status'));
    assert.equal(links[1 - index].nextElementSibling.textContent, '');
    assert.equal(location.href, '/');
  }
});

test('blocked or unavailable clipboard opens the Codex instructions without a success message', async () => {
  for (const clipboard of [undefined, { async writeText() { throw new Error('Permission denied'); } }]) {
    const { links, location } = setupCopy(clipboard);
    await links[0].click(new Event('click', { cancelable: true }));
    assert.equal(location.href, copy.get('add to codex'));
    assert.equal(links[0].nextElementSibling.textContent, '');
  }
});

test('claims check compares both catalog totals and fails on missing or changed counts', async t => {
  let instructions;
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { id, method } = JSON.parse(body);
    assert.equal(method, 'initialize');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id, result: { instructions } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const run = () => promisify(execFile)(process.execPath, [
    fileURLToPath(new URL('../scripts/claims-check.mjs', import.meta.url)),
    `http://127.0.0.1:${server.address().port}/mcp`,
  ]);
  await t.test('accepts the site and MCP wording and rejects a missing count', async () => {
    for (const wording of [
      '1,230 programs in 67 countries.',
      'The catalog has 1230 programs for grants, tax relief, cloud and compute credits. It lists 67 country and territory codes and 12 region filters.',
      'The catalog has 1230 programs, listing 67 country and territory codes and 12 region labels.',
    ]) {
      instructions = wording;
      const { stdout } = await run();
      assert.match(stdout, /Site.*1,230 programs.*67 countries/);
      assert.match(stdout, /MCP.*1,230 programs.*67 countries/);
    }
    for (const wording of [
      'The catalog has 1230 programs and 12 region filters.',
      'It lists 67 country and territory codes and 12 region filters.',
    ]) {
      instructions = wording;
      await assert.rejects(run(), { code: 1, stderr: /Missing program or country count in MCP/ });
    }
  });
  for (const counts of ['1,231 programs in 67 countries', '1230 programs in 68 countries', '1230 programs in 1,068 countries']) {
    instructions = counts;
    await assert.rejects(run(), { code: 1, stderr: /counts differ/ });
  }
  instructions = 'Counts unavailable';
  await assert.rejects(run(), { code: 1, stderr: /Missing.*MCP/ });
});
