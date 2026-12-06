import test from 'node:test';
import assert from 'node:assert/strict';
import { PC01_OLLAMA_MODELS, selectPc01OllamaModel } from '../apps/tigeriq-core/ollama-fleet-catalog.mjs';

test('PC01 Ollama fleet catalog covers all 5 existing local models', () => {
  assert.equal(PC01_OLLAMA_MODELS.length, 5);
  const names = PC01_OLLAMA_MODELS.map((m) => m.model).sort();
  assert.deepEqual(names, ['gemma3:4b', 'qwen3.5:9b', 'qwen3:4b', 'qwen3:4b-tigeriq', 'qwen3:8b']);
  assert.equal(selectPc01OllamaModel({ capability: 'manager' }).model, 'qwen3:8b');
  assert.equal(selectPc01OllamaModel({ capability: 'coding_local' }).model, 'qwen3.5:9b');
  assert.equal(selectPc01OllamaModel({ capability: 'compact_json' }).model, 'qwen3:4b-tigeriq');
  assert.equal(selectPc01OllamaModel({ capability: 'surfsense_summary' }).model, 'gemma3:4b');
});
