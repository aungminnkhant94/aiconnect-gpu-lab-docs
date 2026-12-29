#!/usr/bin/env node
// Optional CI interoperability check against @tensorpass/aiconnect/mcp (McpToolSource).
// Kept out of package.json dependencies so StackBlitz WebContainers (Node 20) boots
// quickly without downloading pdfjs-dist / optional native bindings.

import assert from 'node:assert/strict';
import { McpToolSource } from '@tensorpass/aiconnect/mcp';
import { createAppServer } from '../server.mjs';

async function main() {
  const server = createAppServer({ port: 0, siteKey: 'tpk_ci_verification_placeholder' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const mcpUrl = `http://127.0.0.1:${port}/api/mcp`;

  try {
    const source = new McpToolSource(mcpUrl, 'gpu-lab-docs-aiconnect-ci');
    const tools = await source.listTools();
    assert.deepEqual(
      tools.map((tool) => tool.name),
      ['list_gpu_nodes', 'search_runbooks', 'diagnose_gpu_symptom', 'get_onboarding_checklist'],
    );
    const raw = await source.callTool('diagnose_gpu_symptom', { symptom: 'oom' });
    const parsed = JSON.parse(typeof raw === 'string' ? raw : JSON.stringify(raw));
    assert.equal(parsed.symptom, 'oom');
    console.log('PASS  @tensorpass/aiconnect/mcp McpToolSource verified (4 tools + live tool call)');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
