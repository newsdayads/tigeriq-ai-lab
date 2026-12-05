import { readFileSync } from 'node:fs';
import { describe,expect,it } from 'vitest';
const coreSource=readFileSync(new URL('../apps/tigeriq-core/core.mjs',import.meta.url),'utf8');
describe('#775/#777 Core Ollama identity',()=>{
  it('retains NV10 canonical identity for history but enforces Owner stop and preserves isolated NV09 coder',()=>{
    expect(coreSource).toContain("const OLLAMA_EMPLOYEE_ID = 'NV10';");
    expect(coreSource).toContain("R(OLLAMA_EMPLOYEE_ID,'Core API Doctor · Ollama Qwen3 4B','ollama'");
    expect(coreSource).toContain("nv10Resource.capabilities = [];");
    expect(coreSource).toContain("nv10Resource.enabled = false;");
    expect(coreSource).toContain("OWNER_STOPPED_EMPLOYEE_IDS = new Set(['NV10'])");
    expect(coreSource).toContain("nv09Resource.capabilities = ['coding_local','review']");
    expect(coreSource).not.toContain("R('NV02','Ollama','ollama'");
  });
  it('does not write new Ollama/SurfSense runtime records as NV02',()=>{expect(coreSource).not.toContain("employeeId:'NV02',provider:'ollama'");expect(coreSource).not.toContain("employee_id='NV02',provider='ollama'");expect(coreSource).toContain('employeeId:OLLAMA_EMPLOYEE_ID');expect(coreSource).toContain('resourceId:ollama?.resourceId||null');});
  it('preserves NV09 and NV10 while failing closed on any other busy stale Ollama identity',()=>{expect(coreSource).toContain("where provider='ollama' and employee_id not in ($1,$2,$3)");expect(coreSource).toContain("[CORE_MANAGER_EMPLOYEE_ID,NV09_EMPLOYEE_ID,OLLAMA_EMPLOYEE_ID]");expect(coreSource).toContain('STALE_OLLAMA_IDENTITY_BUSY');expect(coreSource).toContain("event('RESOURCE_IDENTITY_MIGRATED'");});
});
