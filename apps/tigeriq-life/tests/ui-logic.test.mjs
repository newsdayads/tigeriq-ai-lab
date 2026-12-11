import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
const source=fs.readFileSync(new URL('../public/app.js',import.meta.url),'utf8');const m=source.match(/function money\(raw\)\s*\{[\s\S]*?\n\}/);assert.ok(m);const money=vm.runInNewContext(m[0]+'; money');
test('calculator VND exact addition/subtraction',()=>{assert.equal(money('35000+15000'),50000);assert.equal(money('90000−30000+1'),60001)});
test('reject invalid, zero, negative, decimal, overflowing amount',()=>{for(const x of ['','-10','0','10.5','1+','1e3','1−2','999999999999+1','1000000000000'])assert.equal(money(x),null,x)});
test('12-digit upper bound accepted',()=>assert.equal(money('999999999999'),999999999999));
