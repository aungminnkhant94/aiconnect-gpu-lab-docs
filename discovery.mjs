// Publishes SEP-2127 MCP Server Card, AI Catalog, and optional TensorPass
// domain verification (/.well-known/tensorpass-site.txt) endpoints so AI Wallet,
// TensorPass Explore, and MCP clients discover /api/mcp automatically.

export const MCP_PATH = '/api/mcp';
export const SERVER_CARD_PATH = '/mcp/server-card';
export const AI_CATALOG_PATH = '/.well-known/ai-catalog.json';
export const TENSORPASS_SITE_PATH = '/.well-known/tensorpass-site.txt';
export const SERVER_CARD_TYPE = 'application/mcp-server-card+json';
export const AI_CATALOG_TYPE = 'application/ai-catalog+json';

const SERVER_CARD_SCHEMA = 'https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json';

function forwardedProto(request) {
  const header = request.headers?.['x-forwarded-proto'];
  if (typeof header !== 'string') return null;
  const first = header.split(',')[0].trim().toLowerCase();
  return first === 'https' || first === 'http' ? first : null;
}

export function requestOrigin(request, fallbackPort = 7108) {
  const scheme = request.socket?.encrypted || forwardedProto(request) === 'https' ? 'https' : 'http';
  const host = typeof request.headers?.host === 'string' ? request.headers.host.trim() : '';
  if (host && !/[\s/@?#\\]/.test(host)) {
    try {
      const parsed = new URL(`${scheme}://${host}`);
      if (
        parsed.origin !== 'null' &&
        parsed.hostname &&
        !parsed.username &&
        !parsed.password &&
        parsed.pathname === '/' &&
        !parsed.search &&
        !parsed.hash
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall back to localhost when Host is malformed.
    }
  }
  return `http://localhost:${fallbackPort}`;
}

export function serverCard(origin) {
  return {
    $schema: SERVER_CARD_SCHEMA,
    name: 'gpu-lab-docs',
    title: 'Shared Multi-GPU Lab Docs & Diagnostics',
    version: '0.1.0',
    description: 'Read-only MCP tools for GPU cluster inventory, operational runbooks, fail-closed symptom triage, and researcher onboarding.',
    remotes: [{ type: 'streamable-http', url: new URL(MCP_PATH, origin).href }],
  };
}

export function aiCatalog() {
  return {
    specVersion: '1.0',
    entries: [
      {
        identifier: 'urn:air:gpu-lab-docs:mcp:support',
        type: SERVER_CARD_TYPE,
        url: SERVER_CARD_PATH,
      },
    ],
  };
}

export function serveDiscovery(request, response, pathname, { fallbackPort = 7108, siteKey = '' } = {}) {
  if (pathname === TENSORPASS_SITE_PATH) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return true;
    }
    const cleanKey = (siteKey ?? '').trim();
    if (!cleanKey) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(
        'TENSORPASS_SITE_KEY is not configured. Run `npx @tensorpass/aiconnect site-key <domain>` and set TENSORPASS_SITE_KEY.\n',
      );
      return true;
    }
    const body = `tensorpass-key=${cleanKey}\n`;
    response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
    if (request.method === 'HEAD') response.end();
    else response.end(body);
    return true;
  }

  let contentType;
  let document;
  if (pathname === SERVER_CARD_PATH) {
    contentType = SERVER_CARD_TYPE;
    document = serverCard(requestOrigin(request, fallbackPort));
  } else if (pathname === AI_CATALOG_PATH) {
    contentType = AI_CATALOG_TYPE;
    document = aiCatalog();
  } else {
    return false;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return true;
  }

  const body = `${JSON.stringify(document, null, 2)}\n`;
  response.writeHead(200, {
    'content-type': `${contentType}; charset=utf-8`,
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') response.end();
  else response.end(body);
  return true;
}
