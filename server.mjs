// Stateless Streamable HTTP MCP server + documentation hub for TensorPass AI Connect.
// Serves index.html (injecting data-site-key on the <script> tag when TENSORPASS_SITE_KEY
// is configured), the /api/mcp Streamable HTTP endpoint, /health, and SEP-2127 discovery
// documents (/mcp/server-card, /.well-known/ai-catalog.json, /.well-known/tensorpass-site.txt).

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { LAB_TOOLS, callLabTool } from './tools.mjs';
import { prepareMcp } from './cors.mjs';
import { serveDiscovery } from './discovery.mjs';

const DEFAULT_PORT = Number(process.env.PORT ?? 7108);
const INDEX_URL = new URL('./index.html', import.meta.url);
const VALID_SITE_KEY = /^tpk_[A-Za-z0-9_-]+$/;

export function sanitizeSiteKey(raw) {
  const value = (raw ?? '').trim();
  return VALID_SITE_KEY.test(value) ? value : '';
}

export function renderPage(template, siteKey) {
  const cleanKey = sanitizeSiteKey(siteKey);
  const scriptAttr = cleanKey ? ` data-site-key="${cleanKey}"` : '';
  const bannerHidden = cleanKey ? ' hidden' : '';
  return template
    .replace('__SITE_KEY_ATTR__', scriptAttr)
    .replace('__NO_KEY_BANNER_ATTR__', bannerHidden);
}

export function createLabMcpServer() {
  const server = new Server(
    { name: 'gpu-lab-docs', version: '0.1.0' },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: LAB_TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const result = callLabTool(params.name, params.arguments ?? {});
    if ('error' in result) {
      return {
        isError: true,
        content: [{ type: 'text', text: result.error }],
      };
    }
    return {
      content: [{ type: 'text', text: JSON.stringify(result.data) }],
    };
  });
  return server;
}

export function createAppServer({
  port = DEFAULT_PORT,
  allowedOrigin = process.env.ALLOWED_ORIGIN ?? '',
  siteKey = process.env.TENSORPASS_SITE_KEY ?? '',
} = {}) {
  const cleanKey = sanitizeSiteKey(siteKey);

  async function handleMcp(request, response) {
    if (prepareMcp(request, response, allowedOrigin)) {
      return;
    }
    const server = createLabMcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    response.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response);
  }

  async function handlePage(request, response) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const template = await readFile(INDEX_URL, 'utf8');
    const html = renderPage(template, cleanKey);
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'x-content-type-options': 'nosniff',
    });
    if (request.method === 'HEAD') response.end();
    else response.end(html);
  }

  return createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');

    if (pathname === '/health') {
      response.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'x-content-type-options': 'nosniff',
      }).end(JSON.stringify({ ok: true, tools: LAB_TOOLS.length, siteKeyConfigured: Boolean(cleanKey) }));
      return;
    }

    if (serveDiscovery(request, response, pathname, { fallbackPort: port, siteKey: cleanKey })) {
      return;
    }

    const handled = pathname === '/api/mcp'
      ? handleMcp(request, response)
      : pathname === '/' || pathname === '/index.html'
        ? handlePage(request, response)
        : Promise.resolve(response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found\n'));

    handled.catch((error) => {
      console.error(error);
      if (!response.headersSent) {
        response.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('Internal server error\n');
      }
    });
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = createAppServer();
  server.listen(DEFAULT_PORT, () => {
    const keyStatus = sanitizeSiteKey(process.env.TENSORPASS_SITE_KEY) ? 'configured' : 'not set (set TENSORPASS_SITE_KEY=tpk_... for Free Answers & TensorPass sign-in)';
    console.log(`GPU Lab AI Connect Hub running at http://localhost:${DEFAULT_PORT}`);
    console.log(`  MCP endpoint:     http://localhost:${DEFAULT_PORT}/api/mcp`);
    console.log(`  Server Card:      http://localhost:${DEFAULT_PORT}/mcp/server-card`);
    console.log(`  AI Catalog:       http://localhost:${DEFAULT_PORT}/.well-known/ai-catalog.json`);
    console.log(`  Site key status:  ${keyStatus}`);
  });
}
