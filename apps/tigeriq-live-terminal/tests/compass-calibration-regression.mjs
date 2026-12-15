import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=process.argv[2]||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const src=path.join(root,'src','ai','tigeriq','liveterminal');
const activity=fs.readFileSync(path.join(src,'MainActivity.java'),'utf8');
const calibration=activity.match(/if\(fix!=null&&gpsFresh\(\)&&fix\.hasSpeed\(\)&&fix\.getSpeed\(\)>=2.*?lastCourseAt=fixAt;\}/)?.[0];
if(!calibration)throw Error('calibration not found');
const fixture=`package ai.tigeriq.liveterminal;
public class CompassRegression {
static class Fix {float bearing,speed=3; boolean hasSpeed(){return true;} boolean hasBearing(){return true;} float getSpeed(){return speed;} float getBearing(){return bearing;}}
Fix fix=new Fix(); long lastCourseAt=1,fixAt=2; double compassOffset=20; boolean gpsFresh(){return true;}
void calibrate(double a){${calibration}}
static void check(boolean b,String s){if(!b)throw new AssertionError(s);System.out.println("PASS "+s);}
public static void main(String[] args){CompassRegression h=new CompassRegression();h.fix.bearing=Float.POSITIVE_INFINITY;h.calibrate(10);check(h.compassOffset==20&&h.lastCourseAt==1,"invalid bearing preserves calibration");h.fix.bearing=90;h.calibrate(Double.NaN);check(h.compassOffset==20&&h.lastCourseAt==1,"invalid orientation preserves calibration");h.calibrate(10);check(h.compassOffset==35&&h.lastCourseAt==2,"valid bearing updates calibration");h.calibrate(20);check(h.compassOffset==35,"same sample not applied twice");h.fixAt=3;h.fix.speed=1;h.calibrate(10);check(h.compassOffset==35&&h.lastCourseAt==2,"low speed rejected");System.out.println("5/5 compass calibration checks passed");}}
`;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tig-compass-'));
try{const file=path.join(dir,'CompassRegression.java');fs.writeFileSync(file,fixture);execFileSync('javac',['-d',dir,path.join(src,'DisplayPolicy.java'),file],{stdio:'inherit'});execFileSync('java',['-cp',dir,'ai.tigeriq.liveterminal.CompassRegression'],{stdio:'inherit'});}finally{fs.rmSync(dir,{recursive:true,force:true});}
