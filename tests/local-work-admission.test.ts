import {describe,it,expect} from 'vitest';
import {periodicLocalProbeMode,shouldAnalyzeApiDoctorItem,API_DOCTOR_SAME_STATE_WINDOW_MS} from '../apps/tigeriq-core/local-work-admission.mjs';
describe('local resource waste admission',()=>{
 it('avoids periodic text inference for NV08/NV10 and the existing on-demand worker',()=>{
  for(const employee_id of ['NV08','NV10'])expect(periodicLocalProbeMode({provider:'ollama',employee_id})).toBe('metadata_only');
  expect(periodicLocalProbeMode({runtime_binding:'ollama_on_demand'})).toBe('metadata_only');
  expect(periodicLocalProbeMode({provider:'gemini',employee_id:'NV12'})).toBe('functional');
  expect(periodicLocalProbeMode({provider:'ollama',employee_id:'NV99'})).toBe('functional');
 });
 it('keeps actionable new causal investigations and unknown contract failures',()=>{
  expect(shouldAnalyzeApiDoctorItem({action:'investigate',failureClass:'timeout'})).toBe(true);
  expect(shouldAnalyzeApiDoctorItem({action:'probe',probe:'failed',failureClass:'unknown'})).toBe(true);
  expect(shouldAnalyzeApiDoctorItem({action:'probe',probe:'failed',failureClass:'source_contract'})).toBe(true);
 });
 it('does not pay for repeated analysis of deterministic actions',()=>{
  for(const action of ['wait','wait_repair','busy_skip','external_blocked','probe_then_handoff','idle'])expect(shouldAnalyzeApiDoctorItem({action,probe:'failed',failureClass:'source_contract'})).toBe(false);
  for(const failureClass of ['rate_limit','transient','auth','external_blocked'])expect(shouldAnalyzeApiDoctorItem({action:'probe',probe:'failed',failureClass})).toBe(false);
  expect(shouldAnalyzeApiDoctorItem({action:'probe',probe:'ok',failureClass:'unknown'})).toBe(false);
  expect(API_DOCTOR_SAME_STATE_WINDOW_MS).toBe(86400000);
 });
});
