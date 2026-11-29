// Cheap periodic health is already covered by refreshResources (/api/tags).
// Never mint functional success from metadata; explicit demand probes remain unchanged.
export const API_DOCTOR_SAME_STATE_WINDOW_MS=24*60*60*1000;
export function periodicLocalProbeMode(row={}){
  if(row.runtime_binding==='ollama_on_demand')return 'metadata_only';
  if(row.provider==='ollama'&&['NV08','NV10'].includes(row.employee_id))return 'metadata_only';
  return 'functional';
}
// The deterministic scan still executes probes, cooldowns, handoffs and recovery.
// An LLM is needed only for a causal investigation or unresolved unknown/source fault.
export function shouldAnalyzeApiDoctorItem(row={}){
  if(row.action==='investigate')return true;
  return row.action==='probe'&&row.probe==='failed'&&['unknown','source_contract'].includes(row.failureClass);
}
