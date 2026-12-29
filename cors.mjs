// Strict CORS and Origin handling for the Streamable HTTP MCP endpoint.
// Allows same-origin browser calls automatically and cross-origin calls only
// when ALLOWED_ORIGIN lists the origin (comma-separated) or '*'. Rejects
// disallowed cross-origin requests with HTTP 403 per the MCP specification.

const PREFLIGHT_MAX_AGE_SECONDS = '600';
export const MCP_EXPOSE_HEADERS = 'mcp-session-id';

function allowList(allowed) {
  return (allowed ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function hostOf(origin) {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

function ownOrigin(request, origin) {
  const { host } = request.headers;
  return request.headers['sec-fetch-site'] === 'same-origin' || (typeof host === 'string' && hostOf(origin) === host);
}

export function originAllowed(origin, allowed) {
  const list = allowList(allowed);
  return list.includes('*') || list.includes(origin);
}

export function corsHeaders({ origin, allowed, requestedHeaders }) {
  if (!origin || !originAllowed(origin, allowed)) {
    return {};
  }
  const anyOrigin = allowList(allowed).includes('*');
  return {
    'Access-Control-Allow-Origin': anyOrigin ? '*' : origin,
    ...(anyOrigin ? {} : { Vary: 'Origin' }),
    'Access-Control-Allow-Methods': 'POST',
    ...(requestedHeaders ? { 'Access-Control-Allow-Headers': requestedHeaders } : {}),
    'Access-Control-Max-Age': PREFLIGHT_MAX_AGE_SECONDS,
    'Access-Control-Expose-Headers': MCP_EXPOSE_HEADERS,
  };
}

export function prepareMcp(request, response, allowed) {
  const origin = typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
  if (origin && !ownOrigin(request, origin) && !originAllowed(origin, allowed)) {
    response.writeHead(403, { 'content-type': 'application/json; charset=utf-8' }).end(
      JSON.stringify({ error: 'Origin not allowed by ALLOWED_ORIGIN' }),
    );
    return true;
  }
  const requestedHeaders = request.headers['access-control-request-headers'];
  const headers = corsHeaders({ origin, allowed, requestedHeaders });
  if (request.method === 'OPTIONS') {
    response.writeHead(204, headers).end();
    return true;
  }
  if (request.method !== 'POST') {
    response.writeHead(405, { Allow: 'POST, OPTIONS', ...headers }).end();
    return true;
  }
  for (const [name, value] of Object.entries(headers)) {
    response.setHeader(name, value);
  }
  return false;
}
