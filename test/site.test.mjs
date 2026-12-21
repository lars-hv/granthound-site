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

test('the raw HTML includes both Claude links, the address and both complete commands', () => {
  const address = copy.get('connector address');
  const url = copy.get('add to claude');
  assert.equal(new URL(url).searchParams.get('connectorUrl'), address);
  const links = [...home.matchAll(/<a\b([^>]*)>Add to Claude<\/a>/g)];
  assert.equal(links.length, 2);
  for (const [, attrs] of links) {
    assert.equal(attrs.match(/\shref="([^"]+)"/)?.[1].replaceAll('&amp;', '&'), url);
  }

  const fields = home.match(/<input\b[^>]*>/g);
  assert.equal(fields.length, 1);
  assert.match(fields[0], /\sid="link"/);
  assert.match(fields[0], /\sreadonly\b/);
  assert.equal(fields[0].match(/\svalue="([^"]+)"/)?.[1], address);

  const commands = [...home.matchAll(/<code>(.*?)<\/code>/g)];
  assert.deepEqual(commands.map(([, markup]) => markup.replace(/<[^>]*>/g, '')), [
    `claude mcp add --transport http granthound ${address}`,
    `codex mcp add granthound --url ${address}`,
  ]);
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

function setupCopy() {
  const input = home.match(/<input [^>]*id="link"[^>]*>/)?.[0];
  const link = {
    value: input.match(/value="([^"]+)"/)?.[1],
    focus() { this.focused = true; },
    select() { this.selected = this.value; },
  };
  const button = { addEventListener(type, handler) { this[type] = handler; } };
  const clipboard = { async writeText(value) { this.value = value; } };
  const window = {
    setTimeout(callback) { this.reset = callback; },
    clearTimeout() { delete this.reset; },
  };
  runInNewContext(read('../assets/connector.js'), {
    document: {
      querySelector: selector => ({ '#link': link, '#copy': button })[selector],
    },
    navigator: { clipboard }, window,
  });
  return { link, button, clipboard, window };
}

test('only the three other clients have setup rows and each command keeps the address together', () => {
  const instructions = home.match(/<dl class="instructions">([\s\S]*?)<\/dl>/)[1];
  const clients = [...instructions.matchAll(/<dt>(.*?)<\/dt>/g)].map(match => match[1]);
  assert.deepEqual(clients, ['ChatGPT', 'Claude Code', 'Codex']);
  for (const flag of ['--transport', '--url']) {
    assert.ok(instructions.includes(`<span class="keep-word">${flag}</span>`));
  }
  const address = copy.get('connector address');
  const spans = [...instructions.matchAll(/<span class="address">([^<]+)<\/span>/g)];
  assert.deepEqual(spans.map(match => match[1]), [address, address]);
  assert.ok(read('../assets/grant-hound.css').includes(`--address-width: ${address.length}ch;`));
});

test('setup is public on arrival and Support lists the same address', () => {
  assert.doesNotMatch(home, /<form|type="(?:email|checkbox)"|signup|register\.js|#email|follows up/i);
  assert.match(home, /<script defer src="assets\/connector\.js"><\/script>/);
  assert.match(home, /data-focal="installer">[\s\S]*?<label for="link">Connector address<\/label>/);
  assert.match(home, /<button [^>]*id="copy"[^>]*>Copy<\/button>/);
  assert.equal(home.match(/<button\b/g).length, 1);
  assert.equal(home.match(/<li>/g).length, 3);
  const script = read('../assets/connector.js');
  assert.doesNotMatch(script, /fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/);
  const support = read('../support/index.html');
  assert.ok(support.includes(`<code>${copy.get('connector address')}</code>`));
  assert.doesNotMatch(support, /workers\.dev/);
});

test('Copy writes the public address and briefly confirms success', async () => {
  const { button, clipboard, window } = setupCopy();
  await button.click();
  assert.equal(clipboard.value, copy.get('connector address'));
  assert.equal(button.textContent, 'Copied');
  window.reset();
  assert.equal(button.textContent, 'Copy');
});

test('blocked clipboard access leaves the address selected for manual copying', async () => {
  const { link, button, clipboard } = setupCopy();
  clipboard.writeText = async () => { throw new Error('Permission denied'); };
  await button.click();
  assert.equal(link.focused, true);
  assert.equal(link.selected, copy.get('connector address'));
  assert.equal(button.textContent, 'Copy');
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
  instructions = 'The catalog has 1230 programs, listing 67 country and territory codes and 12 region labels.';
  const { stdout } = await run();
  assert.match(stdout, /Site.*1,230 programs.*67 countries/);
  assert.match(stdout, /MCP.*1,230 programs.*67 countries/);
  for (const counts of ['1,231 programs in 67 countries', '1230 programs in 68 countries']) {
    instructions = counts;
    await assert.rejects(run(), { code: 1, stderr: /counts differ/ });
  }
  instructions = 'Counts unavailable';
  await assert.rejects(run(), { code: 1, stderr: /Missing.*MCP/ });
});
