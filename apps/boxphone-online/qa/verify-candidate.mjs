// Read-only QA integrity checker; never launches or authorizes a candidate.
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,readdirSync,realpathSync,openSync,readSync,closeSync,fstatSync} from 'node:fs';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

function deny(code){throw Error(code);}
function pathKey(p){
  if(typeof p!=='string'||!p||p.length>240||p.split('/').some(x=>!x||x==='.'||x==='..'||!/^[-A-Za-z0-9_.]+$/.test(x)||x.endsWith('.')))
    deny('MANIFEST_PATH_DENIED');
  return p.toLowerCase();
}
function checkEntry(p){
  const s=lstatSync(p);
  if(s.isSymbolicLink())deny('LINK_DENIED');
  return s;
}
function digest(p,expectedBytes){
  const fd=openSync(p,'r');
  try{
    const before=fstatSync(fd);
    if(!before.isFile()||before.size!==expectedBytes)deny('SIZE_MISMATCH');
    const hash=createHash('sha256'),buf=Buffer.alloc(1024*1024);
    let total=0,n;
    while((n=readSync(fd,buf,0,buf.length,null))>0){total+=n;if(total>expectedBytes)deny('SIZE_MISMATCH');hash.update(buf.subarray(0,n));}
    const after=fstatSync(fd);
    if(total!==expectedBytes||after.size!==before.size||after.mtimeMs!==before.mtimeMs)deny('FILE_CHANGED');
    return hash.digest('hex');
  }finally{closeSync(fd);}
}
export function verifyGroup(root,files){
  if(!isAbsolute(root)||!Array.isArray(files)||!files.length||files.length>1000)deny('MANIFEST_GROUP_DENIED');
  root=resolve(root);
  if(!checkEntry(root).isDirectory()||realpathSync.native(root).toLowerCase()!==root.toLowerCase())deny('ROOT_DENIED');
  const expected=new Map(),dirs=new Set();
  for(const f of files){
    const key=pathKey(f.path);
    if(expected.has(key)||!Number.isSafeInteger(f.bytes)||f.bytes<0||!/^[0-9a-f]{64}$/.test(f.sha256))deny('MANIFEST_ENTRY_DENIED');
    expected.set(key,f);
    const parts=key.split('/');
    for(let i=1;i<parts.length;i++)dirs.add(parts.slice(0,i).join('/'));
  }
  let verified=0,bytes=0;
  function visit(dir){
    for(const name of readdirSync(dir)){
      const full=join(dir,name),rel=relative(root,full).split(sep).join('/'),key=pathKey(rel),s=checkEntry(full);
      if(s.isDirectory()){
        if(!dirs.has(key))deny('UNEXPECTED_DIRECTORY');
        visit(full);continue;
      }
      const f=expected.get(key);
      if(!s.isFile()||!f||f.path!==rel)deny('UNEXPECTED_FILE');
      if(digest(full,f.bytes)!==f.sha256)deny('HASH_MISMATCH');
      expected.delete(key);verified++;bytes+=f.bytes;
    }
  }
  visit(root);
  if(expected.size)deny('MISSING_FILE');
  return {verified,bytes};
}
export function verifyCandidate(manifest,nativeRoot,webRoot){
  if(manifest?.schema!=='boxphone-qa-byte-manifest-v1'||manifest.classification!=='QA_ONLY_NOT_RELEASE_AUTHORIZATION'||
    manifest.workOrder!=='GH-5833'||!/^[a-f0-9]{40}$/.test(manifest.sourceHead)||!Array.isArray(manifest.groups)||
    manifest.groups.length!==2||manifest.groups.filter(g=>g.kind==='native').length!==1||
    manifest.groups.filter(g=>g.kind==='web').length!==1)deny('MANIFEST_DENIED');
  return {classification:manifest.classification,sourceHead:manifest.sourceHead,
    native:verifyGroup(nativeRoot,manifest.groups.find(g=>g.kind==='native').files),
    web:verifyGroup(webRoot,manifest.groups.find(g=>g.kind==='web').files)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv.length!==5)deny('USAGE: manifest native-root web-root');
    const m=JSON.parse(readFileSync(process.argv[2],'utf8'));
    console.log(JSON.stringify({ok:true,...verifyCandidate(m,process.argv[3],process.argv[4])}));
  }catch(e){console.error(JSON.stringify({ok:false,error:e.message}));process.exitCode=1;}
}
