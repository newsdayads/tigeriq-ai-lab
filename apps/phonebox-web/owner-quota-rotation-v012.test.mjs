import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import fs from 'node:fs';import {applyOwnerQuotaRotation} from './owner-quota-rotation.mjs';
const fixture = [
 'W.quotaring = {',
 '  create(box, { o, at }) {',
 "    const prov = o.provider || 'claude';",
 "    const layoutOpt = ['single','dual','bars','auto'].includes(o.layout) ? o.layout : 'single';",
 "    const indices = [parseQuotaLimit(o.limit) ?? 0];",
 "    let last = 0, lastAuto = '', resolvedCount = indices.length;",
 "    const displayPct=(l)=>o.showRemaining===true?100-l.percent:l.percent;",
 "    const renderSingle=(p,l)=>{ const dial=dialEl(), label=h('div','g-label'), sub=h('div','g-sub'); const st={logo:'x'}; const shown=displayPct(l);dial.set(shown,Math.round(shown));",
 '        label.textContent = `${st.logo} ${p.name} · ${quotaText(l.label)}`;',
 '        sub.textContent = fmtReset(l.resetsAt);box.replaceChildren(dial,label,sub);};',
 '    const render=()=>{const p=quotaProviders().find(x=>x.id===prov);',
 '      const limits = indices.map((i) => p?.limits?.[i]).filter(Boolean).slice(0, 3);',
 '      renderSingle(p,limits[0]);};',
 "    return { update(kind) { if (kind === 'tick' && Date.now() - last < 30_000) return; last = Date.now(); render(); } };",
 '  },',
 '};',
 'W.volume = {};'
].join('\n');


test('0.12 source transforms and preserves single/dual/remaining modes',()=>{
 const source=process.env.TIQ_PHONEBOX_VENDOR_PC_JS ? fs.readFileSync(process.env.TIQ_PHONEBOX_VENDOR_PC_JS,'utf8') : fixture;
 const patched=applyOwnerQuotaRotation(source);assert.ok(patched);assert.ok(patched.includes('TigerIQ owner rotation: 5000ms'));assert.equal(applyOwnerQuotaRotation(source.replace('create(box, { o, at }) {','create(box, { o, at, unknown }) {')),null);
 const block=patched.slice(patched.indexOf('W.quotaring = {'),patched.indexOf('\nW.volume = {'));
 const make=(o,page='home')=>{let now=100000, rendered, label,sub,rot=false;const W={};
 const limits=[{label:'5-hour',percent:15,resetsAt:200000},{label:'Weekly',percent:70,resetsAt:300000},{label:'Weekly invalid',percent:null}];
 const cls=new Set();const box={clientWidth:100,clientHeight:100,isConnected:true,style:{setProperty(){}},dataset:{},classList:{add(...v){v.forEach(x=>cls.add(x));if(v.includes('tiq-rotating-quota'))rot=true},remove(...v){v.forEach(x=>cls.delete(x))},contains(v){return cls.has(v)}},replaceChildren(d,l,s){label=l;sub=s},querySelectorAll(){return []}};
 const h=()=>({style:{setProperty(){}},appendChild(){},append(){},classList:{},dataset:{}});
 vm.runInNewContext(block,{W,Date:{now:()=>now},document:{body:{dataset:{theme:'dark'}}},Q_STYLE:{},innerTone:x=>x,parseQuotaLimit:x=>x==null?null:Number(x),quotaProviders:()=>[{id:'codex',name:'Codex',limits}],quotaText:x=>x,fmtReset:x=>'Clock '+x,paceInfo:()=>null,quotaLimitColor:()=> 'green',tp:x=>x,D:{quotas:true},dialEl:()=>({style:{setProperty(){}},set:(_,v)=>{rendered=v}}),h});
 const inst=W.quotaring.create(box,{o,page:{id:page},at:{w:1,h:1}});
 return {rot,at(ms,kind='tick'){now=100000+ms;inst.update(kind);return [rendered,label?.textContent,sub?.textContent]}};};
 const home=make({provider:'codex',layout:'single',showRemaining:true});assert.equal(home.rot,true);assert.deepEqual(home.at(0,'quotas'),[85,'Codex\n5-hour','Clock 200000']);assert.equal(home.at(4999)[0],85);assert.deepEqual(home.at(5000),[30,'Codex\nWeekly','Clock 300000']);assert.equal(home.at(10000)[0],85);
 const other=make({provider:'codex',layout:'single',limit:'1'},'status');assert.equal(other.rot,false);assert.equal(other.at(0,'quotas')[0],70);assert.equal(other.at(5000)[0],70);
 const dual=make({provider:'codex',layout:'dual',limit:'0'});assert.equal(dual.rot,false);
});

