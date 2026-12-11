import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');const m=source.match(/function money\(raw\)\s*\{[\s\S]*?\n\}/);assert.ok(m);const money=vm.runInNewContext(m[0]+'; money');
test('calculator VND exact addition/subtraction',()=>{assert.equal(money('35000+15000'),50000);assert.equal(money('90000−30000+1'),60001)});
test('reject invalid, zero, negative, decimal, overflowing amount',()=>{for(const x of ['','-10','0','10.5','1+','1e3','1−2','999999999999+1','1000000000000'])assert.equal(money(x),null,x)});
test('12-digit upper bound accepted',()=>assert.equal(money('999999999999'),999999999999));

const rankSource=source.match(/function rankedCategories\(catalog, rows, type, ledger, wallet\)\s*\{[\s\S]*?\n\}/);
assert.ok(rankSource);
const rank=vm.runInNewContext(rankSource[0]+'; rankedCategories');
const cats=[{id:'a',label:'Ăn uống',type:'expense'},{id:'b',label:'Xe',type:'expense'},{id:'c',label:'Lương',type:'income'}];
test('category suggestions respect type, wallet, ledger and active status',()=>{
  const row={categoryId:'b',status:'active',txType:'expense',ledgerId:'personal',walletId:'cash'};
  const rows=[row,{...row,categoryId:'a',walletId:'bank'},{...row,categoryId:'a',ledgerId:'business'},{...row,categoryId:'a',status:'cancelled'}];
  assert.deepEqual(Array.from(rank(cats,rows,'expense','personal','cash'),x=>x.id),['b','a']);
  assert.deepEqual(Array.from(rank(cats,rows,'income','personal','cash'),x=>x.id),['c']);
});
test('category suggestions do not mutate input catalog or source rows',()=>{
  const rows=Object.freeze([]);const catalog=Object.freeze(cats.slice());
  rank(catalog,rows,'expense','personal','cash');
  assert.equal(catalog[0].id,'a');
});
