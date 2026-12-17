package ai.tigeriq.liveterminal;
// Port of DeX Shot Code88 DexBatteryBadgePolicy / DexBatteryLiveReader.
// Verified source SHA256 policy 5e1968f376c808089dc4d2912cc6d198e87a00f5b7b138309984b55e3b167243
// Reader 593cdba06ca344b513c80d79d8b5b23fd40783194710c26618e81bcf88f4a31b
public final class BatteryPolicy {
 public static final int[] FACTORS={1,1000,-1,-1000};
 public static final class Reading {public final Double watts;public final boolean approximate;Reading(Double w,boolean a){watts=w;approximate=a;}}
 public static Integer percent(int l,int s){return s>0&&l>=0&&l<=s?(int)Math.round(100.0*l/s):null;}
 public static boolean factorValid(int f){for(int i:FACTORS)if(i==f)return true;return false;}
 public static Double calibratedWatts(int raw,int v,int f){long ua=(long)raw*f;if(raw==Integer.MIN_VALUE||!factorValid(f)||v<1||v>10000||Math.abs(ua)>20000000)return null;double w=ua*v/1e9;return Math.abs(w)<=200?w:null;}
 public static Integer inferFactor(double raw,double measured){if(!Double.isFinite(raw)||!Double.isFinite(measured)||Math.abs(raw)<1||Math.abs(measured)<15000||Math.abs(measured)>20000000)return null;Integer match=null;for(int f:FACTORS){double c=raw*f,r=Math.abs(c/measured);if(c*measured>0&&r>=.5&&r<=2){if(match!=null)return null;match=f;}}return match;}
 public static Double counterCurrent(int s,int e,long dt){long d=(long)e-s;if(s<=0||e<=0||dt<30000||dt>65000||Math.abs(d)<125)return null;double i=d*3600000.0/dt;return Math.abs(i)>=15000&&Math.abs(i)<=20000000?i:null;}
 public static String label(Double w,boolean avg){if(w==null||!Double.isFinite(w)||Math.abs(w)>200)return "\u2014W";int n=(int)Math.round(Math.abs(w)*10);return(avg?"\u2248":"")+(n==0?"":w<0?"\u2212":"+")+(n/10)+","+(n%10)+"W";}
 public static int tone(Integer p,Double w,int status,boolean plugged){boolean nz=w!=null&&Math.round(Math.abs(w)*10)>0;if(nz&&w>0)return 0xff34d399;if(p!=null&&p<=15)return 0xfffb7185;if(nz)return 0xfffbbf24;if(w==null&&status==2&&plugged)return 0xff34d399;if(plugged&&(w!=null||status==5||status==4))return 0xff38bdf8;if(!plugged&&status==3)return 0xfffbbf24;return 0xffb5c5c2;}
 public static final class Sampler{
  long at=-1,startAt=-1,rawDuration,counterAt=-1;int startCounter,lastRaw=Integer.MIN_VALUE,candidate,votes,learned;boolean lastPlugged;double rawIntegral;Double counterUa;
  Reading last=new Reading(null,false);
  void begin(long t,int c,int raw,boolean plugged){startAt=t;startCounter=c;rawIntegral=0;rawDuration=0;lastRaw=raw;lastPlugged=plugged;}
  public Reading sample(long t,int raw,int avg,int voltage,int counter,boolean plugged,int manual){
   if(at>=0&&t-at<900)return last;long dt=at<0?0:t-at;
   if(startAt<0||dt<1||dt>2500||plugged!=lastPlugged){begin(t,counter,raw,plugged);counterUa=null;counterAt=-1;if(dt>2500){candidate=0;votes=0;}}
   else{if(lastRaw!=Integer.MIN_VALUE&&Math.abs((long)lastRaw)<=20000000){rawIntegral+=lastRaw*(double)dt;rawDuration+=dt;}
    if(t-startAt>=30000){counterUa=counterCurrent(startCounter,counter,t-startAt);counterAt=t;Integer f=counterUa!=null&&rawDuration>=(t-startAt)*.8?inferFactor(rawIntegral/rawDuration,counterUa):null;if(f!=null){if(candidate==f)votes++;else{candidate=f;votes=1;}if(votes>=2)learned=f;}else{candidate=0;votes=0;}begin(t,counter,raw,plugged);}else lastRaw=raw;}
   int f=factorValid(manual)?manual:learned;int active=f!=0?f:(raw!=Integer.MIN_VALUE&&Math.abs((long)raw)>=20000?1:0);
   Double instant=calibratedWatts(raw,voltage,active),average=calibratedWatts(avg,voltage,active),counterW=counterUa!=null&&counterAt>=0&&t-counterAt<=35000&&voltage>=1&&voltage<=10000?counterUa*voltage/1e9:null;
   if(instant!=null&&(Math.abs(instant)>=.05||average==null||Math.abs(average)<.05))last=new Reading(instant,f==0);
   else if(average!=null&&Math.abs(average)>=.05)last=new Reading(average,true);
   else if(counterW!=null)last=new Reading(counterW,true);
   else if(raw==0&&avg==0&&f!=0)last=new Reading(0.0,false);
   else last=new Reading(null,false);at=t;return last;
  }
 }
}