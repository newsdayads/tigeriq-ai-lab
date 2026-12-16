import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=process.argv[2]||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const activity=fs.readFileSync(path.join(root,'src','ai','tigeriq','liveterminal','MainActivity.java'),'utf8');
const predicate=activity.match(/boolean accurate=.*?;if\(recent&&accurate&&l\.hasSpeed\(\).*?\)(?=\{fix=new Location)/)?.[0];
if(!predicate)throw Error('GPS acceptance predicate not found');
const fixture='public class GpsInputRegression {\n'
+'static class Fix {float accuracy=5,speedAccuracy=.2f,speed=3; boolean hasAccuracy(){return true;} boolean hasSpeedAccuracy(){return true;} boolean hasSpeed(){return true;} float getAccuracy(){return accuracy;} float getSpeedAccuracyMetersPerSecond(){return speedAccuracy;} float getSpeed(){return speed;}}\n'
+'static boolean accept(Fix l,boolean recent){'+predicate+'return true;return false;}\n'
+'static void check(boolean b,String s){if(!b)throw new AssertionError(s);System.out.println("PASS "+s);}\n'
+'public static void main(String[] args){Fix l=new Fix();check(accept(l,true),"valid speed");l.speed=Float.POSITIVE_INFINITY;check(!accept(l,true),"infinite speed rejected");l.speed=3;l.accuracy=-1;check(!accept(l,true),"negative accuracy rejected");l.accuracy=5;l.speedAccuracy=-1;check(!accept(l,true),"negative speed accuracy rejected");l.speedAccuracy=.2f;l.speed=0;check(accept(l,true),"stationary valid");check(!accept(l,false),"stale sample rejected");System.out.println("6/6 GPS input checks passed");}}\n';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tig-gps-input-'));
try{const file=path.join(dir,'GpsInputRegression.java');fs.writeFileSync(file,fixture);execFileSync('javac',['-d',dir,file],{stdio:'inherit'});execFileSync('java',['-cp',dir,'GpsInputRegression'],{stdio:'inherit'});}finally{fs.rmSync(dir,{recursive:true,force:true});}
