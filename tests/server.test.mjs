import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createAppServer, renderPage, sanitizeSiteKey } from '../server.mjs';
import { SERVER_CARD_PATH, AI_CATALOG_PATH, TENSORPASS_SITE_PATH, SERVER_CARD_TYPE, AI_CATALOG_TYPE } from '../discovery.mjs';

async function startServer(options = {}) {
  const server = createAppServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function parseMcpResponse(response) {
  const contentType = response.headers.get('content-type') ?? '';
  const text = await response.text();
  if (contentType.includes('text/event-stream')) {
    const dataLines = text
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);
    assert.ok(dataLines.length > 0, `Expected SSE data line in response:\n${text}`);
    return JSON.parse(dataLines[dataLines.length - 1]);
  }
  return JSON.parse(text);
}

test('sanitizeSiteKey only accepts tpk_ keys and renderPage injects data-site-key cleanly', () => {
  assert.equal(sanitizeSiteKey('tpk_demo_key_123'), 'tpk_demo_key_123');
  assert.equal(sanitizeSiteKey('invalid" onclick="alert(1)'), '');
  assert.equal(sanitizeSiteKey(''), '');

  const tpl = '<script src="x"__SITE_KEY_ATTR__ defer></script><div__NO_KEY_BANNER_ATTR__></div>';
  assert.equal(
    renderPage(tpl, 'tpk_demo_key_123'),
    '<script src="x" data-site-key="tpk_demo_key_123" defer></script><div hidden></div>',
  );
  assert.equal(renderPage(tpl, ''), '<script src="x" defer></script><div></div>');
});

test('HTTP server serves HTML, health, SEP-2127 Server Card, AI Catalog, and tensorpass-site.txt', async (t) => {
  const srv = await startServer({ siteKey: 'tpk_test_example_key_01' });
  t.after(() => srv.close());

  const home = await fetch(`${srv.url}/`);
  assert.equal(home.status, 200);
  const html = await home.text();
  assert.match(html, /<link rel="mcp" href="\/mcp\/server-card" \/>/);
  assert.match(html, /data-site-key="tpk_test_example_key_01"/);
  assert.match(html, /<aiconnect-search[\s\S]*mcp="\/api\/mcp"/);
  assert.match(html, /<aiconnect-chat[\s\S]*mcp="\/api\/mcp"/);

  const health = await fetch(`${srv.url}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, tools: 4, siteKeyConfigured: true });

  const cardRes = await fetch(`${srv.url}${SERVER_CARD_PATH}`);
  assert.equal(cardRes.status, 200);
  assert.ok(cardRes.headers.get('content-type')?.startsWith(SERVER_CARD_TYPE));
  const card = await cardRes.json();
  assert.equal(card.remotes[0].url, `${srv.url}/api/mcp`);

  const catRes = await fetch(`${srv.url}${AI_CATALOG_PATH}`);
  assert.equal(catRes.status, 200);
  assert.ok(catRes.headers.get('content-type')?.startsWith(AI_CATALOG_TYPE));

  const siteRes = await fetch(`${srv.url}${TENSORPASS_SITE_PATH}`);
  assert.equal(siteRes.status, 200);
  assert.equal(await siteRes.text(), 'tensorpass-key=tpk_test_example_key_01\n');
});

test('Streamable HTTP /api/mcp handles initialize, tools/list, tools/call, validation errors, and CORS 403', async (t) => {
  const srv = await startServer({ allowedOrigin: 'https://docs.example.org' });
  t.after(() => srv.close());

  const mcpHeaders = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  };

  // 1. initialize
  const initRes = await fetch(`${srv.url}/api/mcp`, {
    method: 'POST',
    headers: mcpHeaders,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'test-client', version: '0.1.0' },
      },
    }),
  });
  assert.equal(initRes.status, 200);
  const initPayload = await parseMcpResponse(initRes);
  assert.equal(initPayload.result.serverInfo.name, 'gpu-lab-docs');

  // 2. tools/list
  const listRes = await fetch(`${srv.url}/api/mcp`, {
    method: 'POST',
    headers: mcpHeaders,
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  });
  assert.equal(listRes.status, 200);
  const listPayload = await parseMcpResponse(listRes);
  assert.equal(listPayload.result.tools.length, 4);
  assert.ok(listPayload.result.tools.every((tool) => tool.annotations?.readOnlyHint === true));

  // 3. tools/call valid
  const callRes = await fetch(`${srv.url}/api/mcp`, {
    method: 'POST',
    headers: mcpHeaders,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'diagnose_gpu_symptom', arguments: { symptom: 'oom' } },
    }),
  });
  assert.equal(callRes.status, 200);
  const callPayload = await parseMcpResponse(callRes);
  assert.equal(callPayload.result.isError, undefined);
  const parsedToolOutput = JSON.parse(callPayload.result.content[0].text);
  assert.equal(parsedToolOutput.symptom, 'oom');

  // 4. tools/call invalid argument returns model-readable isError
  const errRes = await fetch(`${srv.url}/api/mcp`, {
    method: 'POST',
    headers: mcpHeaders,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'diagnose_gpu_symptom', arguments: { symptom: 'not-real' } },
    }),
  });
  assert.equal(errRes.status, 200);
  const errPayload = await parseMcpResponse(errRes);
  assert.equal(errPayload.result.isError, true);

  // 5. Disallowed cross-origin returns 403
  const forbidden = await fetch(`${srv.url}/api/mcp`, {
    method: 'POST',
    headers: { ...mcpHeaders, origin: 'https://disallowed.example.org' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/list' }),
  });
  assert.equal(forbidden.status, 403);
});

test('MCP StreamableHTTPClientTransport lists and invokes all four read-only tools', async (t) => {
  const srv = await startServer();
  const client = new Client({ name: 'gpu-lab-docs-test', version: '0.1.0' });
  t.after(async () => {
    await client.close();
    await srv.close();
  });

  await client.connect(new StreamableHTTPClientTransport(new URL(`${srv.url}/api/mcp`)));
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ['list_gpu_nodes', 'search_runbooks', 'diagnose_gpu_symptom', 'get_onboarding_checklist'],
  );

  const res = await client.callTool({ name: 'get_onboarding_checklist', arguments: { workload: 'pytorch-training' } });
  const parsed = JSON.parse(res.content[0].text);
  assert.equal(parsed.workload, 'pytorch-training');
  assert.ok(parsed.firstRunChecks.length > 0);
});
