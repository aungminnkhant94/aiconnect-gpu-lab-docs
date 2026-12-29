import test from 'node:test';
import assert from 'node:assert/strict';
import {
  requestOrigin,
  serverCard,
  aiCatalog,
  MCP_PATH,
  SERVER_CARD_PATH,
  SERVER_CARD_TYPE,
} from '../discovery.mjs';

test('requestOrigin respects forwarded proto and rejects malformed Host headers', () => {
  assert.equal(
    requestOrigin({ headers: { host: 'lab.example.org', 'x-forwarded-proto': 'https' }, socket: {} }),
    'https://lab.example.org',
  );
  assert.equal(
    requestOrigin({ headers: { host: 'localhost:7108' }, socket: {} }),
    'http://localhost:7108',
  );
  assert.equal(
    requestOrigin({ headers: { host: 'evil.example.org/path@x' }, socket: {} }, 7108),
    'http://localhost:7108',
  );
});

test('serverCard conforms to SEP-2127 structure and streamable-http remote URL', () => {
  const card = serverCard('https://lab.example.org');
  assert.equal(card.$schema, 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json');
  assert.equal(card.name, 'gpu-lab-docs');
  assert.deepEqual(card.remotes, [
    { type: 'streamable-http', url: `https://lab.example.org${MCP_PATH}` },
  ]);
});

test('aiCatalog advertises the SEP-2127 server card entry', () => {
  const catalog = aiCatalog();
  assert.equal(catalog.specVersion, '1.0');
  assert.equal(catalog.entries.length, 1);
  assert.equal(catalog.entries[0].type, SERVER_CARD_TYPE);
  assert.equal(catalog.entries[0].url, SERVER_CARD_PATH);
});
