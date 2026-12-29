import test from 'node:test';
import assert from 'node:assert/strict';
import { originAllowed, corsHeaders, prepareMcp, MCP_EXPOSE_HEADERS } from '../cors.mjs';

function mockResponse() {
  const headers = new Map();
  let status = null;
  let body = '';
  let ended = false;
  return {
    setHeader(name, value) {
      headers.set(name.toLowerCase(), value);
    },
    writeHead(code, head = {}) {
      status = code;
      for (const [k, v] of Object.entries(head)) {
        headers.set(k.toLowerCase(), v);
      }
      return this;
    },
    end(chunk = '') {
      body += chunk;
      ended = true;
    },
    get status() {
      return status;
    },
    get body() {
      return body;
    },
    get ended() {
      return ended;
    },
    header(name) {
      return headers.get(name.toLowerCase());
    },
  };
}

test('originAllowed handles comma-separated lists and wildcard', () => {
  assert.equal(originAllowed('https://docs.example.org', 'https://docs.example.org, https://lab.example.org'), true);
  assert.equal(originAllowed('https://evil.example.org', 'https://docs.example.org'), false);
  assert.equal(originAllowed('https://any.example.org', '*'), true);
  assert.equal(originAllowed('https://any.example.org', ''), false);
});

test('corsHeaders sets Vary: Origin for explicit allowlist and omits it for wildcard', () => {
  const explicit = corsHeaders({
    origin: 'https://docs.example.org',
    allowed: 'https://docs.example.org',
    requestedHeaders: 'content-type, mcp-session-id',
  });
  assert.equal(explicit['Access-Control-Allow-Origin'], 'https://docs.example.org');
  assert.equal(explicit.Vary, 'Origin');
  assert.equal(explicit['Access-Control-Allow-Headers'], 'content-type, mcp-session-id');
  assert.equal(explicit['Access-Control-Expose-Headers'], MCP_EXPOSE_HEADERS);

  const wildcard = corsHeaders({ origin: 'https://docs.example.org', allowed: '*' });
  assert.equal(wildcard['Access-Control-Allow-Origin'], '*');
  assert.equal('Vary' in wildcard, false);
});

test('prepareMcp rejects disallowed cross-origin requests with HTTP 403', () => {
  const req = {
    method: 'POST',
    headers: { host: 'localhost:7108', origin: 'https://unlisted.example.org' },
  };
  const res = mockResponse();
  assert.equal(prepareMcp(req, res, 'https://allowed.example.org'), true);
  assert.equal(res.status, 403);
  assert.equal(res.ended, true);
});

test('prepareMcp allows same-origin POST and answers OPTIONS preflight with 204', () => {
  const postReq = {
    method: 'POST',
    headers: { host: 'localhost:7108', origin: 'http://localhost:7108' },
  };
  const postRes = mockResponse();
  assert.equal(prepareMcp(postReq, postRes, ''), false);
  assert.equal(postRes.ended, false);

  const optReq = {
    method: 'OPTIONS',
    headers: {
      host: 'localhost:7108',
      origin: 'https://docs.example.org',
      'access-control-request-headers': 'content-type',
    },
  };
  const optRes = mockResponse();
  assert.equal(prepareMcp(optReq, optRes, 'https://docs.example.org'), true);
  assert.equal(optRes.status, 204);
  assert.equal(optRes.header('access-control-allow-origin'), 'https://docs.example.org');
});

test('prepareMcp rejects non-POST methods with HTTP 405 and Allow header', () => {
  const req = { method: 'GET', headers: { host: 'localhost:7108' } };
  const res = mockResponse();
  assert.equal(prepareMcp(req, res, ''), true);
  assert.equal(res.status, 405);
  assert.equal(res.header('allow'), 'POST, OPTIONS');
});
