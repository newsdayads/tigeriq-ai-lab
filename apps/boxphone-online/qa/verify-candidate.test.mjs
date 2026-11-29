import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,mkdirSync,rmSync,symlinkSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {verifyGroup} from './verify-candidate.mjs';
function fixture(t){
  const root=mkdtempSync(join(realpathSync.native(tmpdir()),'boxphone-verifier-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const body='original',file=join(root,'a.mjs');
  writeFileSync(file,body);
  const files=[{path:'a.mjs',bytes:body.length,sha256:createHash('sha256').update(body).digest('hex')}];
  return {root,file,files};
}
test('exact bytes accepted',t=>{const {root,files}=fixture(t);assert.deepEqual(verifyGroup(root,files),{verified:1,bytes:8});});
test('same-size tampering denied',t=>{const {root,file,files}=fixture(t);writeFileSync(file,'modified');assert.throws(()=>verifyGroup(root,files),/HASH_MISMATCH/);});
test('extra code denied',t=>{const {root,files}=fixture(t);writeFileSync(join(root,'extra.mjs'),'x');assert.throws(()=>verifyGroup(root,files),/UNEXPECTED_FILE/);});
test('missing code denied',t=>{const {root,file,files}=fixture(t);rmSync(file);assert.throws(()=>verifyGroup(root,files),/MISSING_FILE/);});
test('extra directory denied',t=>{const {root,files}=fixture(t);mkdirSync(join(root,'node_modules'));assert.throws(()=>verifyGroup(root,files),/UNEXPECTED_DIRECTORY/);});
test('path traversal denied',t=>{const {root,files}=fixture(t);assert.throws(()=>verifyGroup(root,[{...files[0],path:'../a.mjs'}]),/MANIFEST_PATH_DENIED/);});
test('case-insensitive duplicate denied',t=>{const {root,files}=fixture(t);assert.throws(()=>verifyGroup(root,[...files,{...files[0],path:'A.mjs'}]),/MANIFEST_ENTRY_DENIED/);});
test('directory junction denied',t=>{const {root,files}=fixture(t);const d=join(root,'real');mkdirSync(d);symlinkSync(d,join(root,'link'),'junction');assert.throws(()=>verifyGroup(root,[...files,{...files[0],path:'link/a.mjs'},{...files[0],path:'real/a.mjs'}]),/LINK_DENIED/);});
