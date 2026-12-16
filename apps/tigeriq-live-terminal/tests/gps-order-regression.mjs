import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=process.argv[2]||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const src=path.join(root,'src','ai','tigeriq','liveterminal');
const activity=fs.readFileSync(path.join(src,'MainActivity.java'),'utf8');
const listener=activity.split(/\r?\n/).find(line=>line.includes('final LocationListener motionListener='));
if(!listener)throw Error('motion listener not found');
const fixture=`package ai.tigeriq.liveterminal;
public class GpsOrderRegression {
 static class SystemClock {static long elapsedRealtimeNanos(){return 20000000000L;}static long elapsedRealtime(){return 20000L;}}
 static class Bundle {} interface LocationListener {void onLocationChanged(Location l);void onProviderDisabled(String p);void onProviderEnabled(String p);void onStatusChanged(String p,int s,Bundle b);}
 static class Location {long t;float speed,accuracy; Location(long t,float speed,float accuracy){this.t=t;this.speed=speed;this.accuracy=accuracy;}Location(Location l){this(l.t,l.speed,l.accuracy);}double getLatitude(){return 10.8;}double getLongitude(){return 106.7;}long getElapsedRealtimeNanos(){return t;}boolean hasAccuracy(){return true;}float getAccuracy(){return accuracy;}boolean hasSpeedAccuracy(){return false;}float getSpeedAccuracyMetersPerSecond(){return 0;}boolean hasSpeed(){return true;}float getSpeed(){return speed;}boolean hasBearing(){return false;}float getBearing(){return 0;}float distanceTo(Location l){return 0;}}
 static class Screen {void invalidate(){}} Screen screen=null; Location fix,previousFix;long fixAt,roadAt,lastStationary,lastMotion,previousStationaryNanos,lastStationaryNanos,movingNanos,lastObservedFixNanos; int stationaryCount;double course,tripMeters; boolean moving,roadEnabled,roadBusy;void resolveRoad(Location l,long now){}
 ${listener}
 static void check(boolean ok,String name){if(!ok)throw new AssertionError(name);System.out.println("PASS "+name);}
 public static void main(String[] args){
 GpsOrderRegression h=new GpsOrderRegression();
 h.motionListener.onLocationChanged(new Location(18000000000L,5,10));check(h.fix!=null,"initial fix");
 h.motionListener.onLocationChanged(new Location(19000000000L,5,100));check(h.fix==null&&h.previousFix==null,"invalid fix clears state");
 h.motionListener.onLocationChanged(new Location(18500000000L,0,10));check(h.fix==null&&h.stationaryCount==0,"older fix rejected after invalid");
 h.motionListener.onLocationChanged(new Location(19000000000L,0,10));check(h.fix==null,"duplicate timestamp rejected");
 h.motionListener.onLocationChanged(new Location(19500000000L,5,10));check(h.fix!=null&&h.fix.t==19500000000L,"newer fix recovers");
 h.motionListener.onLocationChanged(new Location(21000000000L,0,10));h.motionListener.onLocationChanged(new Location(19800000000L,5,10));check(h.fix!=null&&h.fix.t==19800000000L,"future fix does not poison order");
 h.motionListener.onProviderDisabled("gps");h.motionListener.onLocationChanged(new Location(19700000000L,0,10));check(h.fix==null,"older fix rejected after provider disabled");
 h.motionListener.onLocationChanged(new Location(19900000000L,5,10));check(h.fix!=null&&h.fix.t==19900000000L,"provider recovery");
 System.out.println("8/8 GPS ordering checks passed");}
}`;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tig-gps-order-'));
try{
 const file=path.join(dir,'GpsOrderRegression.java');fs.writeFileSync(file,fixture);
 execFileSync('javac',['-d',dir,path.join(src,'DisplayPolicy.java'),file],{stdio:'inherit'});
 execFileSync('java',['-cp',dir,'ai.tigeriq.liveterminal.GpsOrderRegression'],{stdio:'inherit'});
}finally{fs.rmSync(dir,{recursive:true,force:true});}
