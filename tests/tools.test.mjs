import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LAB_TOOLS,
  GPU_MODELS,
  RUNBOOK_TOPICS,
  SYMPTOM_KEYS,
  WORKLOAD_KEYS,
  callLabTool,
} from '../tools.mjs';

test('every declared tool sets readOnlyHint: true and additionalProperties: false', () => {
  assert.equal(LAB_TOOLS.length, 4);
  for (const tool of LAB_TOOLS) {
    assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} must declare readOnlyHint: true`);
    assert.equal(tool.inputSchema?.additionalProperties, false, `${tool.name} must disallow extra properties`);
    assert.ok(tool.description.length > 20, `${tool.name} needs a clear model-facing description`);
  }
});

test('list_gpu_nodes returns all nodes or filters by valid GPU model', () => {
  const all = callLabTool('list_gpu_nodes', {});
  assert.ok(!('error' in all));
  assert.equal(all.data.nodes.length, 2);

  for (const model of GPU_MODELS) {
    const filtered = callLabTool('list_gpu_nodes', { gpuModel: model });
    assert.ok(!('error' in filtered));
    assert.ok(filtered.data.nodes.length >= 1);
    assert.ok(filtered.data.nodes.every((n) => n.gpuModel === model));
  }

  const bad = callLabTool('list_gpu_nodes', { gpuModel: 'H100' });
  assert.ok('error' in bad);
  assert.match(bad.error, /gpuModel must be one of/);
});

test('search_runbooks filters by topic and keyword and bounds query length', () => {
  const all = callLabTool('search_runbooks', {});
  assert.ok(!('error' in all));
  assert.equal(all.data.count, all.data.runbooks.length);
  assert.ok(all.data.count >= 5);

  for (const topic of RUNBOOK_TOPICS) {
    const byTopic = callLabTool('search_runbooks', { topic });
    assert.ok(!('error' in byTopic));
    assert.ok(byTopic.data.count >= 1);
    assert.ok(byTopic.data.runbooks.every((rb) => rb.topic === topic));
  }

  const keyword = callLabTool('search_runbooks', { query: 'nvidia-smi' });
  assert.ok(!('error' in keyword));
  assert.ok(keyword.data.count >= 1);

  const tooLong = callLabTool('search_runbooks', { query: 'x'.repeat(201) });
  assert.ok('error' in tooLong);

  const badTopic = callLabTool('search_runbooks', { topic: 'billing' });
  assert.ok('error' in badTopic);
});

test('diagnose_gpu_symptom returns structured guidance for every known symptom', () => {
  for (const symptom of SYMPTOM_KEYS) {
    const res = callLabTool('diagnose_gpu_symptom', { symptom });
    assert.ok(!('error' in res));
    assert.equal(res.data.symptom, symptom);
    assert.ok(res.data.diagnosticCommands.length > 0);
    assert.ok(res.data.resolutionSteps.length > 0);
  }

  const bad = callLabTool('diagnose_gpu_symptom', { symptom: 'unknown-fault' });
  assert.ok('error' in bad);
  assert.match(bad.error, /symptom must be one of/);
});

test('get_onboarding_checklist covers all defined workloads and rejects unknown values', () => {
  for (const workload of WORKLOAD_KEYS) {
    const res = callLabTool('get_onboarding_checklist', { workload });
    assert.ok(!('error' in res));
    assert.equal(res.data.workload, workload);
    assert.ok(res.data.prerequisites.length > 0);
    assert.ok(res.data.firstRunChecks.length > 0);
  }

  const bad = callLabTool('get_onboarding_checklist', { workload: 'unknown' });
  assert.ok('error' in bad);
});

test('unknown tool name returns clean error object', () => {
  const res = callLabTool('delete_all_data', {});
  assert.deepEqual(res, { error: 'Unknown tool: delete_all_data' });
});
