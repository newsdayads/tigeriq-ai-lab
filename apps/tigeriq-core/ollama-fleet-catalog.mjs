/**
 * Catalog of the 5 existing Ollama models on PC01 (http://127.0.0.1:11434)
 * for zero-cost local routing without installing extra models.
 */
export const PC01_OLLAMA_MODELS = Object.freeze([
  { model: 'qwen3:8b', role: 'NV08_MANAGER', capabilities: ['manager', 'tools', 'thinking'], sizeGb: 5.2 },
  { model: 'qwen3.5:9b', role: 'NV09_CODING_REVIEW', capabilities: ['coding_local', 'review', 'vision', 'tools', 'thinking'], sizeGb: 6.5 },
  { model: 'qwen3:4b-tigeriq', role: 'NV10_FAST_ROUTER', capabilities: ['api_doctor', 'compact_json', 'tools', 'thinking'], sizeGb: 2.5 },
  { model: 'qwen3:4b', role: 'NV10_API_DOCTOR', capabilities: ['api_doctor', 'tools', 'thinking'], sizeGb: 2.5 },
  { model: 'gemma3:4b', role: 'LOCAL_VISION_STRUCTURED', capabilities: ['vision', 'structured_json', 'surfsense_summary'], sizeGb: 3.3 },
]);

export function selectPc01OllamaModel({ capability = 'api_doctor', installedModels = null } = {}) {
  const cap = String(capability || '').trim().toLowerCase();
  const available = Array.isArray(installedModels) ? new Set(installedModels) : null;
  const candidates = PC01_OLLAMA_MODELS.filter((m) => (!available || available.has(m.model)) && m.capabilities.includes(cap));
  return candidates[0] || PC01_OLLAMA_MODELS.find((m) => !available || available.has(m.model)) || null;
}
