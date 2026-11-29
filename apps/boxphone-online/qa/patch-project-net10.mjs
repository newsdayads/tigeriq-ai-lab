import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
// Reproducible, candidate-only migration of upstream v2.2.5 WPF to .NET 10 LTS.
export function patchProject(bytes){
  if(!Buffer.isBuffer(bytes)||createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')!=='a836385149a0997523c279031b114921d7b5b9d0')
    throw Error('UPSTREAM_PROJECT_BLOB_MISMATCH');
  const source=bytes.toString('utf8'),old='<TargetFramework>net9.0-windows</TargetFramework>';
  if(source.split(old).length!==2)throw Error('TARGET_FRAMEWORK_ANCHOR_MISMATCH');
  return source.replace(old,'<TargetFramework>net10.0-windows</TargetFramework>');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==4||process.argv[2]===process.argv[3])throw Error('USE_DISTINCT_INPUT_OUTPUT');
  writeFileSync(process.argv[3],patchProject(readFileSync(process.argv[2])),{flag:'wx'});
}
