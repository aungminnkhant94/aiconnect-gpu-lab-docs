# GPU Lab Docs & Diagnostics Hub — TensorPass AI Connect Reference Integration

A production-style Solutions Engineering reference integration for **[TensorPass AI Connect](https://github.com/tensorpass/aiconnect)**: a zero-API-key operations and troubleshooting hub for a shared multi-GPU Linux research lab (NVIDIA A100 80GB and dual RTX A6000), powered by `@tensorpass/aiconnect-elements@0.1` and a stateless Streamable HTTP MCP server.

[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/aungminnkhant94/aiconnect-gpu-lab-docs)

## Why This Architecture

Traditional "Ask AI" documentation widgets require the site owner to proxy LLM requests through a backend API key and pay per token. With **TensorPass AI Connect**:

- **Zero server-side LLM API keys:** Visitors answer questions on their own ChatGPT, Claude, Gemini, OpenRouter, or TensorPass account (plus 3 Free Answers/24h when `TENSORPASS_SITE_KEY` is configured).
- **One shared client across multiple elements:** Both the header `<aiconnect-search>` bar and the inline `<aiconnect-chat>` assistant share a single `AiConnect` client configured cleanly via `<script data-site-key="...">`.
- **Stateless, read-only Streamable HTTP MCP (`/api/mcp`):** Four tightly bounded read-only tools (`readOnlyHint: true`, strict JSON Schema `enum` / `maxLength` / `additionalProperties: false`, model-readable error messages).
- **Zero-touch discovery (SEP-2127):** Publishes `<link rel="mcp" href="/mcp/server-card" />`, `GET /mcp/server-card` (`application/mcp-server-card+json`), `GET /.well-known/ai-catalog.json` (`application/ai-catalog+json`), and `GET /.well-known/tensorpass-site.txt`.
- **Explicit CORS allowlist:** Allows same-origin browser calls automatically and returns `HTTP 403` for unlisted cross-origin callers unless listed in `ALLOWED_ORIGIN`.

## Endpoints

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/` | `GET`, `HEAD` | Documentation hub with header `<aiconnect-search>` and inline `<aiconnect-chat>` |
| `/api/mcp` | `POST`, `OPTIONS` | Stateless Streamable HTTP MCP endpoint (`@modelcontextprotocol/sdk`) |
| `/mcp/server-card` | `GET`, `HEAD` | SEP-2127 MCP Server Card (`application/mcp-server-card+json`) |
| `/.well-known/ai-catalog.json` | `GET`, `HEAD` | AI Catalog pointing to `/mcp/server-card` (`application/ai-catalog+json`) |
| `/.well-known/tensorpass-site.txt` | `GET`, `HEAD` | TensorPass domain verification (`tensorpass-key=tpk_...` when `TENSORPASS_SITE_KEY` is set) |
| `/health` | `GET` | Health and configuration summary (`{ ok, tools, siteKeyConfigured }`) |

## MCP Tools (Read-Only)

| Tool | Purpose | Parameters |
| --- | --- | --- |
| `list_gpu_nodes` | Lists shared GPU servers, VRAM, CUDA driver, and Docker policy | Optional `gpuModel` (`A100` \| `RTX A6000`) |
| `search_runbooks` | Searches lab operational runbooks by topic and/or keyword | Optional `topic`, optional `query` (`maxLength: 200`) |
| `diagnose_gpu_symptom` | Returns fail-closed diagnostic commands, resolution steps, and escalation rules | Required `symptom` (`oom` \| `idle-vram` \| `cuda-mismatch` \| `disk-quota` \| `port-conflict`) |
| `get_onboarding_checklist` | Returns prerequisites and first-run checks for a workload | Required `workload` (`pytorch-training` \| `medical-imaging-nnunet` \| `inference-benchmark`) |

## Quick Start

Requires **Node.js >= 20** (tested on Node 22 and Node 24 in CI).

### 1. Install and start locally

**macOS / Linux (bash/zsh):**

```bash
npm install
npm start
```

**Windows (PowerShell):**

```powershell
npm install
npm start
```

Open `http://localhost:7108`. Without `TENSORPASS_SITE_KEY`, visitors can still connect their own AI Wallet extension or OpenRouter account.

### 2. Enable Free Answers, TensorPass Sign-In, and Explore Discovery

Create a site key for your deployed domain:

```bash
npx @tensorpass/aiconnect site-key docs.yourlab.org
```

Then start the server with `TENSORPASS_SITE_KEY` (and `ALLOWED_ORIGIN` if hosting `/api/mcp` on a separate origin):

**macOS / Linux (bash/zsh):**

```bash
TENSORPASS_SITE_KEY=tpk_your_key_here ALLOWED_ORIGIN=https://docs.yourlab.org npm start
```

**Windows (PowerShell):**

```powershell
$env:TENSORPASS_SITE_KEY = "tpk_your_key_here"
$env:ALLOWED_ORIGIN = "https://docs.yourlab.org"
npm start
```

When `TENSORPASS_SITE_KEY` is set, the server automatically:
1. Injects `data-site-key="tpk_..."` onto the single `<script>` tag loading `@tensorpass/aiconnect-elements` so both `<aiconnect-search>` and `<aiconnect-chat>` inherit the same key regardless of custom-element upgrade order.
2. Serves `tensorpass-key=tpk_...` at `/.well-known/tensorpass-site.txt` for domain verification.
3. Hides the local demo-mode banner.

## Verification & Tests

Run the unit + HTTP + Streamable HTTP MCP client test suite (18 tests):

```bash
npm test
```

Run the end-to-end SEP-2127 discovery and MCP tool design check:

```bash
npm run mcp:check
```

Sample verified output from `npm run mcp:check`:

```text
PASS  SEP-2127 discovery -> http://127.0.0.1:54503/api/mcp
4 tools via Streamable HTTP MCP: list_gpu_nodes, search_runbooks, diagnose_gpu_symptom, get_onboarding_checklist

PASS  list_gpu_nodes {}  results, 650 bytes, 9 ms
PASS  list_gpu_nodes {"gpuModel":"A100"}  results, 325 bytes, 5 ms
PASS  search_runbooks {"topic":"gpu-telemetry"}  results, 700 bytes, 7 ms
PASS  search_runbooks {"query":"nonexistent-keyword-xyz"}  results, 25 bytes, 5 ms
PASS  diagnose_gpu_symptom {"symptom":"oom"}  results, 887 bytes, 4 ms
PASS  diagnose_gpu_symptom {"symptom":"idle-vram"}  results, 807 bytes, 6 ms
PASS  get_onboarding_checklist {"workload":"medical-imaging-nnunet"}  results, 691 bytes, 5 ms
PASS  diagnose_gpu_symptom {"symptom":"invalid-symptom"}  error, 81 bytes, 5 ms

0 design findings, 8/8 MCP tool calls passed
```

GitHub Actions CI (Node 22 & 24) also verifies live interoperability against `@tensorpass/aiconnect/mcp` (`McpToolSource`) via `scripts/verify-aiconnect-sdk.mjs` without adding `pdfjs-dist` to the StackBlitz install footprint.

## Project Layout

```text
.
├── index.html                 # Hub UI with <link rel="mcp">, <aiconnect-search>, and <aiconnect-chat>
├── app.mjs                    # Stateless Streamable HTTP MCP server + HTML/site-key injection + /health
├── server.mjs                 # Unconditional HTTP entrypoint for local Node.js and StackBlitz WebContainers
├── tools.mjs                  # 4 read-only MCP tool schemas and deterministic handlers
├── cors.mjs                   # Same-origin + ALLOWED_ORIGIN CORS enforcement (403/405/204)
├── discovery.mjs              # SEP-2127 /mcp/server-card, /.well-known/ai-catalog.json, tensorpass-site.txt
├── scripts/run-mcp-check.mjs         # Automated SEP-2127 + MCP tool design verifier
├── scripts/verify-aiconnect-sdk.mjs  # CI-only live @tensorpass/aiconnect/mcp McpToolSource check
├── tests/                     # node:test suites for tools, CORS, discovery, HTTP, and McpToolSource
├── .github/workflows/ci.yml   # GitHub Actions CI across Node 22 & 24
└── .stackblitzrc              # One-click StackBlitz WebContainers startup
```

## License

Apache-2.0 — see [LICENSE](./LICENSE).
