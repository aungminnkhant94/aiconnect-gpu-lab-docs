// Unconditional entrypoint for `npm start` (local Node.js and StackBlitz WebContainers).

import { DEFAULT_PORT, createAppServer, sanitizeSiteKey } from './app.mjs';

const server = createAppServer({ port: DEFAULT_PORT });
server.listen(DEFAULT_PORT, () => {
  const keyStatus = sanitizeSiteKey(process.env.TENSORPASS_SITE_KEY)
    ? 'configured'
    : 'not set (set TENSORPASS_SITE_KEY=tpk_... for Free Answers & TensorPass sign-in)';
  console.log(`GPU Lab AI Connect Hub running at http://localhost:${DEFAULT_PORT}`);
  console.log(`  MCP endpoint:     http://localhost:${DEFAULT_PORT}/api/mcp`);
  console.log(`  Server Card:      http://localhost:${DEFAULT_PORT}/mcp/server-card`);
  console.log(`  AI Catalog:       http://localhost:${DEFAULT_PORT}/.well-known/ai-catalog.json`);
  console.log(`  Site key status:  ${keyStatus}`);
});
