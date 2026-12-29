#!/usr/bin/env node
// End-to-end verification of the GPU Lab MCP server using the official MCP
// Streamable HTTP client plus TensorPass's tool-design and SEP-2127 discovery checks.

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createAppServer } from '../server.mjs';
import { SERVER_CARD_PATH, AI_CATALOG_PATH, SERVER_CARD_TYPE, AI_CATALOG_TYPE } from '../discovery.mjs';

const TOOL_NAME = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;
const URL_LIKE = /(?:url|uri|link|href|endpoint|webhook|callback)s?$/i;
const LONG_INT = /\b\d{16,}\b/g;
const MAX_RESULT_BYTES = 20_000;

function reviewTool(tool) {
  const findings = [];
  if (!TOOL_NAME.test(tool.name)) {
    findings.push(`${tool.name}: name must be verb_noun in snake_case`);
  }
  const description = tool.description ?? '';
  if (description.length < 40) {
    findings.push(`${tool.name}: description is shorter than 40 characters`);
  }
  if (tool.annotations?.readOnlyHint === undefined) {
    findings.push(`${tool.name}: missing annotations.readOnlyHint`);
  }
  const schema = tool.inputSchema ?? {};
  for (const [key, property] of Object.entries(schema.properties ?? {})) {
    const label = `${tool.name}.${key}`;
    if (!property.description) findings.push(`${label}: missing description`);
    if (property.type === 'string' && !property.enum && !Number.isFinite(property.maxLength)) {
      findings.push(`${label}: string without enum must declare maxLength`);
    }
    if (property.type === 'array' && !Number.isFinite(property.maxItems)) {
      findings.push(`${label}: array must declare maxItems`);
    }
    if ((property.type === 'integer' || property.type === 'number') && !Number.isFinite(property.maximum)) {
      findings.push(`${label}: number must declare maximum`);
    }
    if (URL_LIKE.test(key) || property.format === 'uri') {
      findings.push(`${label}: URL-like parameter is disallowed for read-only site tools`);
    }
  }
  return findings;
}

const CALL_SCENARIOS = [
  { tool: 'list_gpu_nodes', args: {}, expectError: false },
  { tool: 'list_gpu_nodes', args: { gpuModel: 'A100' }, expectError: false },
  { tool: 'search_runbooks', args: { topic: 'gpu-telemetry' }, expectError: false },
  { tool: 'search_runbooks', args: { query: 'nonexistent-keyword-xyz' }, expectError: false },
  { tool: 'diagnose_gpu_symptom', args: { symptom: 'oom' }, expectError: false },
  { tool: 'diagnose_gpu_symptom', args: { symptom: 'idle-vram' }, expectError: false },
  { tool: 'get_onboarding_checklist', args: { workload: 'medical-imaging-nnunet' }, expectError: false },
  { tool: 'diagnose_gpu_symptom', args: { symptom: 'invalid-symptom' }, expectError: true },
];

async function verifyDiscovery(baseUrl) {
  const catalogRes = await fetch(`${baseUrl}${AI_CATALOG_PATH}`);
  if (catalogRes.status !== 200 || !catalogRes.headers.get('content-type')?.startsWith(AI_CATALOG_TYPE)) {
    throw new Error(`AI Catalog check failed (${catalogRes.status})`);
  }
  const catalog = await catalogRes.json();
  const cardEntry = catalog.entries?.find((e) => e.type === SERVER_CARD_TYPE);
  if (!cardEntry || cardEntry.url !== SERVER_CARD_PATH) {
    throw new Error('AI Catalog missing SEP-2127 server-card entry');
  }

  const cardRes = await fetch(`${baseUrl}${cardEntry.url}`);
  if (cardRes.status !== 200 || !cardRes.headers.get('content-type')?.startsWith(SERVER_CARD_TYPE)) {
    throw new Error(`Server Card check failed (${cardRes.status})`);
  }
  const card = await cardRes.json();
  const mcpUrl = card.remotes?.find((r) => r.type === 'streamable-http')?.url;
  if (!mcpUrl) {
    throw new Error('Server Card missing streamable-http remote URL');
  }
  console.log(`PASS  SEP-2127 discovery -> ${mcpUrl}`);
  return mcpUrl;
}

async function main() {
  const server = createAppServer({ port: 0, siteKey: 'tpk_ci_verification_placeholder' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let client;

  try {
    const mcpUrl = await verifyDiscovery(baseUrl);
    client = new Client({ name: 'gpu-lab-docs-verifier', version: '0.1.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl)));
    const { tools } = await client.listTools();

    if (!tools.length) {
      throw new Error('No tools listed by /api/mcp');
    }

    console.log(`${tools.length} tools via Streamable HTTP MCP: ${tools.map((t) => t.name).join(', ')}\n`);

    const findings = tools.flatMap(reviewTool);
    for (const finding of findings) {
      console.log(`FAIL  ${finding}`);
    }

    let passedCalls = 0;
    for (const scenario of CALL_SCENARIOS) {
      const started = Date.now();
      const result = await client.callTool({ name: scenario.tool, arguments: scenario.args });
      const text = result.content.map((part) => (part.type === 'text' ? part.text : JSON.stringify(part))).join('\n');
      const longMatches = text.match(LONG_INT) ?? [];
      const isError = Boolean(result.isError);
      const ok = isError === scenario.expectError && text.length > 0 && text.length <= MAX_RESULT_BYTES && longMatches.length === 0;
      if (ok) passedCalls += 1;
      const preview = text.replace(/\s+/g, ' ').slice(0, 140);
      console.log(
        `${ok ? 'PASS' : 'FAIL'}  ${scenario.tool} ${JSON.stringify(scenario.args)}  ${isError ? 'error' : 'results'}, ${text.length} bytes, ${Date.now() - started} ms\n      ${preview}`,
      );
    }

    console.log(`\n${findings.length} design findings, ${passedCalls}/${CALL_SCENARIOS.length} MCP tool calls passed`);
    if (findings.length > 0 || passedCalls !== CALL_SCENARIOS.length) {
      process.exitCode = 1;
    }
  } finally {
    if (client) await client.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
