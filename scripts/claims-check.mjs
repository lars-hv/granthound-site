import { readFile } from 'node:fs/promises';

function counts(text, source) {
  const programCount = text?.match(/\b(\d[\d,]*) programs\b/i)?.[1];
  const countryCount = text?.match(/\b(\d[\d,]*) (?:country and territory codes|countries)\b/i)?.[1];
  if (!programCount || !countryCount) throw new Error(`Missing program or country count in ${source}.`);
  const programs = Number(programCount.replaceAll(',', ''));
  const countries = Number(countryCount.replaceAll(',', ''));
  console.log(`${source}: ${programs.toLocaleString('en-US')} programs, ${countries} countries`);
  return { programs, countries };
}

async function initialize(url) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: {
        protocolVersion: '2025-11-25', capabilities: {},
        clientInfo: { name: 'granthound-site-check', version: '1.0.0' },
      },
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`MCP returned HTTP ${response.status}.`);
  const body = await response.text();
  const message = response.headers.get('content-type')?.includes('text/event-stream')
    ? body.match(/^data: *(\{.*\})/m)?.[1] : body;
  const rpc = JSON.parse(message);
  if (rpc.error || rpc.id !== 1) throw new Error('MCP initialization failed.');
  return rpc.result?.instructions;
}

try {
  if (!process.argv[2]) throw new Error('Usage: node scripts/claims-check.mjs <MCP URL>');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const site = counts(html.match(/<h2 id="coverage-title">([^<]+)<\/h2>/)?.[1], 'Site');
  const mcp = counts(await initialize(process.argv[2]), 'MCP');
  const chip = html.match(/Grant Hound · checking ([\d,]+) programs/)?.[1];
  if (Number(chip?.replaceAll(',', '')) !== site.programs) {
    throw new Error(`Phone chip (${chip ?? 'missing'}) and site program counts differ.`);
  }
  if (site.programs !== mcp.programs || site.countries !== mcp.countries) {
    throw new Error('Site and MCP counts differ.');
  }
} catch (error) {
  console.error(error.cause?.message ?? error.message);
  process.exitCode = 1;
}
