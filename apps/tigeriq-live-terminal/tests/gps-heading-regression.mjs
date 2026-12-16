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
const heading=activity.match(/double heading\(\)\{.*?\}(?= final SensorEventListener)/)?.[0];
if(!heading)throw Error('heading not found');
const fixture=`package ai.tigeriq.liveterminal;
public class GpsHeadingRegression {
 static class SystemClock {static long elapsedRealtimeNanos(){return 20000000000L;}static long elapsedRealtime(){return 20000L;}}
 static class Bundle {} interface LocationListener {void onLocationChanged(Location l);void onProviderDisabled(String p);void onProviderEnabled(String p);void onStatusChanged(String p,int s,Bundle b);}
 static class Location {long t;float speed,accuracy,bearing=Float.NaN; Location(long t,float speed,float accuracy){this.t=t;this.speed=speed;this.accuracy=accuracy;}Location(Location l){this(l.t,l.speed,l.accuracy);bearing=l.bearing;}double getLatitude(){return 10.8;}double getLongitude(){return 106.7;}long getElapsedRealtimeNanos(){return t;}boolean hasAccuracy(){return true;}float getAccuracy(){return accuracy;}boolean hasSpeedAccuracy(){return false;}float getSpeedAccuracyMetersPerSecond(){return 0;}boolean hasSpeed(){return true;}float getSpeed(){return speed;}boolean hasBearing(){return !Float.isNaN(bearing);}float getBearing(){return bearing;}float distanceTo(Location l){return 0;}}
 static class Screen {void invalidate(){}} Screen screen=null; Location fix,previousFix;long fixAt,roadAt,lastStationary,lastMotion,previousStationaryNanos,lastStationaryNanos,movingNanos,lastObservedFixNanos; int stationaryCount;double course=Double.NaN,rawCompass=Double.NaN,compassOffset=Double.NaN,tripMeters;long compassAt; boolean gpsFresh(){return fix!=null&&DisplayPolicy.freshFix(SystemClock.elapsedRealtimeNanos(),fix.getElapsedRealtimeNanos());}boolean driving(){return moving&&gpsFresh();} ${heading} boolean moving,roadEnabled,roadBusy;void resolveRoad(Location l,long now){}
 ${listener}
 static void check(boolean ok,String name){if(!ok)throw new AssertionError(name);System.out.println("PASS "+name);}
 public static void main(String[] args){
 GpsHeadingRegression h=new GpsHeadingRegression();
 Location first=new Location(18000000000L,5,10);first.bearing=90;h.motionListener.onLocationChanged(first);check(h.heading()==90,"initial GPS bearing");
 h.motionListener.onLocationChanged(new Location(18500000000L,5,10));check(Double.isNaN(h.heading()),"no stale bearing on moving fix without bearing");
 h.rawCompass=40;h.compassOffset=10;h.compassAt=20000;check(h.heading()==50,"fresh calibrated compass fallback");
 h.rawCompass=Double.NaN;
 Location next=new Location(19000000000L,5,10);next.bearing=270;h.motionListener.onLocationChanged(next);check(h.heading()==270,"new GPS bearing");
 h.motionListener.onLocationChanged(new Location(19500000000L,5,100));check(Double.isNaN(h.heading()),"invalid GPS hides heading");
 h.motionListener.onLocationChanged(new Location(19800000000L,5,10));check(Double.isNaN(h.heading()),"no stale bearing after GPS loss");
 Location bad=new Location(19900000000L,5,10);bad.bearing=Float.POSITIVE_INFINITY;h.motionListener.onLocationChanged(bad);check(Double.isNaN(h.heading()),"nonfinite bearing rejected");
 System.out.println("7/7 GPS heading checks passed");}
}`;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tig-gps-order-'));
try{
 const file=path.join(dir,'GpsHeadingRegression.java');fs.writeFileSync(file,fixture);
 execFileSync('javac',['-d',dir,path.join(src,'DisplayPolicy.java'),file],{stdio:'inherit'});
 execFileSync('java',['-cp',dir,'ai.tigeriq.liveterminal.GpsHeadingRegression'],{stdio:'inherit'});
}finally{fs.rmSync(dir,{recursive:true,force:true});}
