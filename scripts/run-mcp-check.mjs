#!/usr/bin/env node
// End-to-end verification of the GPU Lab MCP server using @tensorpass/aiconnect/mcp
// (the exact Streamable HTTP client used by AI Connect) plus TensorPass's tool-design
// and SEP-2127 discovery checks.

import { McpToolSource } from '@tensorpass/aiconnect/mcp';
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
  { tool: 'list_gpu_nodes', args: {}, expect: 'results' },
  { tool: 'list_gpu_nodes', args: { gpuModel: 'A100' }, expect: 'results' },
  { tool: 'search_runbooks', args: { topic: 'gpu-telemetry' }, expect: 'results' },
  { tool: 'search_runbooks', args: { query: 'nonexistent-keyword-xyz' }, expect: 'results' },
  { tool: 'diagnose_gpu_symptom', args: { symptom: 'oom' }, expect: 'results' },
  { tool: 'diagnose_gpu_symptom', args: { symptom: 'idle-vram' }, expect: 'results' },
  { tool: 'get_onboarding_checklist', args: { workload: 'medical-imaging-nnunet' }, expect: 'results' },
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

  try {
    const mcpUrl = await verifyDiscovery(baseUrl);
    const source = new McpToolSource(mcpUrl, 'gpu-lab-docs-verifier');
    const tools = await source.listTools();

    if (!tools.length) {
      throw new Error('No tools listed by /api/mcp');
    }

    console.log(`${tools.length} tools via @tensorpass/aiconnect/mcp: ${tools.map((t) => t.name).join(', ')}\n`);

    const findings = tools.flatMap(reviewTool);
    for (const finding of findings) {
      console.log(`FAIL  ${finding}`);
    }

    let passedCalls = 0;
    for (const scenario of CALL_SCENARIOS) {
      const started = Date.now();
      const result = await source.callTool(scenario.tool, scenario.args);
      const text = typeof result === 'string' ? result : JSON.stringify(result);
      const longMatches = text.match(LONG_INT) ?? [];
      const ok = text.length > 0 && text.length <= MAX_RESULT_BYTES && longMatches.length === 0;
      if (ok) passedCalls += 1;
      const preview = text.replace(/\s+/g, ' ').slice(0, 140);
      console.log(
        `${ok ? 'PASS' : 'FAIL'}  ${scenario.tool} ${JSON.stringify(scenario.args)}  ${text.length} bytes, ${Date.now() - started} ms\n      ${preview}`,
      );
    }

    console.log(`\n${findings.length} design findings, ${passedCalls}/${CALL_SCENARIOS.length} SDK tool calls passed`);
    if (findings.length > 0 || passedCalls !== CALL_SCENARIOS.length) {
      process.exitCode = 1;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
