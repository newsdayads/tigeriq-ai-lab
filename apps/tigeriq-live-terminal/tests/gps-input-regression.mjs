import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=process.argv[2]||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const activity=fs.readFileSync(path.join(root,'src','ai','tigeriq','liveterminal','MainActivity.java'),'utf8');
const predicate=activity.match(/boolean accurate=.*?;if\(recent&&accurate.*?&&l\.hasSpeed\(\).*?\)(?=\{fix=new Location)/)?.[0];
if(!predicate)throw Error('GPS acceptance predicate not found');
const fixture='public class GpsInputRegression {\n'
+'static class Fix {double lat=10.8,lon=106.7; double getLatitude(){return lat;} double getLongitude(){return lon;} float accuracy=5,speedAccuracy=.2f,speed=3; boolean hasAccuracy(){return true;} boolean hasSpeedAccuracy(){return true;} boolean hasSpeed(){return true;} float getAccuracy(){return accuracy;} float getSpeedAccuracyMetersPerSecond(){return speedAccuracy;} float getSpeed(){return speed;}}\n'
+'static boolean accept(Fix l,boolean recent){'+predicate+'return true;return false;}\n'
+'static void check(boolean b,String s){if(!b)throw new AssertionError(s);System.out.println("PASS "+s);}\n'
+'public static void main(String[] args){Fix l=new Fix();check(accept(l,true),"valid speed");l.speed=Float.POSITIVE_INFINITY;check(!accept(l,true),"infinite speed rejected");l.speed=3;l.accuracy=-1;check(!accept(l,true),"negative accuracy rejected");l.accuracy=5;l.speedAccuracy=-1;check(!accept(l,true),"negative speed accuracy rejected");l.speedAccuracy=.2f;l.speed=0;check(accept(l,true),"stationary valid");check(!accept(l,false),"stale sample rejected");double[][] xy={{10.8,106.7},{0,0},{90,180},{-90,-180},{Double.NaN,106},{10,Double.NaN},{Double.POSITIVE_INFINITY,0},{0,Double.NEGATIVE_INFINITY},{90.01,0},{-90.01,0},{0,180.01},{0,-180.01}};for(int i=0;i<xy.length;i++){l.lat=xy[i][0];l.lon=xy[i][1];check(accept(l,true)==(i<4),"coordinate case "+i);}System.out.println("18/18 GPS input checks passed");}}\n';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tig-gps-input-'));
try{const file=path.join(dir,'GpsInputRegression.java');fs.writeFileSync(file,fixture);execFileSync('javac',['-d',dir,file],{stdio:'inherit'});execFileSync('java',['-cp',dir,'GpsInputRegression'],{stdio:'inherit'});}finally{fs.rmSync(dir,{recursive:true,force:true});}
