// TokenEconomizer-inspired offline shadow canary; no runtime imports, hooks, settings writes, credentials, network, or tool suppression.
// Reuses existing skill architecture; input is pre-verified aggregate metadata only, not prompts or raw transcripts.
// Reference: https://github.com/microsoft/TokenEconomizer ; not an installation or copy of upstream code.
// Live proof requires same workload/model/acceptance/catalog, complete token accounting (including overhead), real paired receipts and existing release gates.
// A synthetic pass proves logic only, not actual savings. No automatic promotion or permission changes.
function comparePairs(pairs, minPairs=20) {
  if (!Array.isArray(pairs)||!Number.isSafeInteger(minPairs)||minPairs<20) return {status:'INVALID'};
  const ids=new Set(), receipts=new Set();
  let baseline=0,candidate=0,baseAccepted=0,candidateAccepted=0,regressions=0;
  for(const p of pairs){
    if(!p||typeof p.id!=='string'||!p.id.trim()||ids.has(p.id)||!p.workload||!p.model||!p.catalogRevision||!p.acceptanceRevision) return {status:'INVALID'};
    ids.add(p.id);
    const a=p.baseline,b=p.candidate;
    for(const x of [a,b]) if(!x||x.verified!==true||typeof x.evidenceRef!=='string'||!x.evidenceRef.trim()||!Number.isSafeInteger(x.totalTokens)||x.totalTokens<0||x.includesOverhead!==true||typeof x.accepted!=='boolean'||x.scopeViolation!==false||x.paidCost!==false) return {status:'INVALID'};
    for(const x of [a,b]){
      if(receipts.has(x.evidenceRef)||x.workload!==p.workload||x.model!==p.model||x.catalogRevision!==p.catalogRevision||x.acceptanceRevision!==p.acceptanceRevision) return {status:'INVALID'};
      receipts.add(x.evidenceRef);
    }
    baseline+=a.totalTokens;candidate+=b.totalTokens;
    if(!Number.isSafeInteger(baseline)||!Number.isSafeInteger(candidate)) return {status:'INVALID'};
    baseAccepted+=Number(a.accepted);candidateAccepted+=Number(b.accepted);
    regressions+=Number(a.accepted&&!b.accepted);
  }
  if(pairs.length<minPairs||!baseAccepted||!candidateAccepted||!baseline) return {status:'INSUFFICIENT'};
  const baselinePerAccepted=baseline/baseAccepted,candidatePerAccepted=candidate/candidateAccepted;
  const saving=1-candidatePerAccepted/baselinePerAccepted;
  return {status:regressions===0&&candidateAccepted>=baseAccepted&&saving>=0.15?'SHADOW_TARGET_MET':'SHADOW_TARGET_NOT_MET',pairs:pairs.length,baseAccepted,candidateAccepted,regressions,baselinePerAccepted,candidatePerAccepted,saving};
}
function adviseToolCandidates(catalog, sessions, scope, catalogRevision) {
  if(!scope||!catalogRevision||!Array.isArray(catalog)||!Array.isArray(sessions)||catalog.some(t=>!t||typeof t.id!=='string'||!t.id||typeof t.required!=='boolean'||typeof t.optional!=='boolean')||new Set(catalog.map(t=>t.id)).size!==catalog.length) return [];
  const ids=new Set(catalog.map(t=>t.id)), seen=new Set(), used=new Set(), receipts=new Set();
  for(const s of sessions){
    if(!s||s.scope!==scope||s.catalogRevision!==catalogRevision||s.verified!==true||s.accepted!==true||s.completeTrace!==true||typeof s.id!=='string'||!s.id||seen.has(s.id)||typeof s.evidenceRef!=='string'||!s.evidenceRef||receipts.has(s.evidenceRef)||!Array.isArray(s.used)||s.used.some(id=>!ids.has(id))) return [];
    seen.add(s.id);receipts.add(s.evidenceRef);s.used.forEach(id=>used.add(id));
  }
  if(seen.size<5)return [];
  return catalog.filter(t=>t.optional&&!t.required&&!used.has(t.id)).map(t=>t.id).sort();
}
function selfTest(){
  const event=(ref,tokens=100,accepted=true)=>({verified:true,evidenceRef:ref,totalTokens:tokens,workload:'synthetic',model:'fixture',catalogRevision:'fixture-v1',acceptanceRevision:'fixture-v1',includesOverhead:true,accepted,scopeViolation:false,paidCost:false});
  const sample=Array.from({length:20},(_,i)=>({id:`fixture-${i}`,workload:'synthetic',model:'fixture',catalogRevision:'fixture-v1',acceptanceRevision:'fixture-v1',baseline:event(`a-${i}`),candidate:event(`b-${i}`,80)}));
  const cat=[{id:'read',required:true,optional:false},{id:'unused',required:false,optional:true},{id:'used',required:false,optional:true},{id:'review',required:true,optional:true}];
  const sessions=Array.from({length:5},(_,i)=>({id:`s-${i}`,scope:'fixture',catalogRevision:'fixture-v1',verified:true,accepted:true,completeTrace:true,evidenceRef:`e-${i}`,used:['used']}));
  const cases=[
    ['paired target',comparePairs(sample).status==='SHADOW_TARGET_MET'],
    ['synthetic saving',Math.abs(comparePairs(sample).saving-0.2)<1e-9],
    ['small cohort',comparePairs(sample.slice(0,19)).status==='INSUFFICIENT'],
    ['duplicate pair',comparePairs([...sample,sample[0]]).status==='INVALID'],
    ['quality regression',comparePairs(sample.map((p,i)=>i?p:{...p,candidate:{...p.candidate,accepted:false}})).status==='SHADOW_TARGET_NOT_MET'],
    ['unknown overhead',comparePairs(sample.map((p,i)=>i?p:{...p,candidate:{...p.candidate,includesOverhead:false}})).status==='INVALID'],
    ['scope violation',comparePairs(sample.map((p,i)=>i?p:{...p,candidate:{...p.candidate,scopeViolation:true}})).status==='INVALID'],
    ['paid cost',comparePairs(sample.map((p,i)=>i?p:{...p,candidate:{...p.candidate,paidCost:true}})).status==='INVALID'],
    ['required and used protected',JSON.stringify(adviseToolCandidates(cat,sessions,'fixture','fixture-v1'))==='["unused"]'],
    ['insufficient sessions',adviseToolCandidates(cat,sessions.slice(0,4),'fixture','fixture-v1').length===0],
    ['scope mismatch',adviseToolCandidates(cat,sessions,'other','fixture-v1').length===0],
    ['duplicate session',adviseToolCandidates(cat,[...sessions,sessions[0]],'fixture','fixture-v1').length===0],
    ['incomplete trace',adviseToolCandidates(cat,sessions.map((s,i)=>i?s:{...s,completeTrace:false}),'fixture','fixture-v1').length===0],
    ['reused receipt',comparePairs(sample.map((p,i)=>i?p:{...p,candidate:{...p.candidate,evidenceRef:'b-1'}})).status==='INVALID'],
    ['mismatched model',comparePairs(sample.map((p,i)=>i?p:{...p,candidate:{...p.candidate,model:'different'}})).status==='INVALID'],
    ['catalog changed',adviseToolCandidates(cat,sessions,'fixture','fixture-v2').length===0],
    ['reused session receipt',adviseToolCandidates(cat,sessions.map((s,i)=>i?s:{...s,evidenceRef:'e-1'}),'fixture','fixture-v1').length===0],
    ['unknown tool',adviseToolCandidates(cat,sessions.map((s,i)=>i?s:{...s,used:['unknown']}),'fixture','fixture-v1').length===0],
  ];
  if(cases.some(([,pass])=>!pass))throw Error(JSON.stringify(cases));
  return {syntheticOnly:true,passed:cases.length,total:cases.length,cases:cases.map(([name])=>name)};
}
export {comparePairs,adviseToolCandidates,selfTest};
// Run: node --input-type=module -e "import {selfTest} from './docs/skills/context-budget-compaction/canary/token-economizer-shadow.mjs'; console.log(selfTest())"
