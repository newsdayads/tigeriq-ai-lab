package ai.tigeriq.liveterminal;
public final class BatteryPolicyTest{
 static int n=0;static void ok(boolean x,String s){if(!x)throw new AssertionError(s);n++;}
 public static void main(String[] args){
 ok(BatteryPolicy.percent(1,3)==33,"percent");ok(BatteryPolicy.percent(101,100)==null,"invalid percent");
 ok(BatteryPolicy.calibratedWatts(Integer.MIN_VALUE,4000,1)==null,"unavailable");
 ok(BatteryPolicy.calibratedWatts(1000,4000,1000)==4.0,"mA calibration");
 ok(BatteryPolicy.calibratedWatts(-1000,4000,-1000)==4.0,"reverse sign");
 ok(BatteryPolicy.inferFactor(-1000,1000000)==-1000,"counter inference");
 ok(BatteryPolicy.inferFactor(1000,1)==null,"reject noise");
 ok(BatteryPolicy.counterCurrent(1000000,1010000,36000)==1000000.0,"counter current");
 ok(BatteryPolicy.label(null,false).equals("\u2014W"),"unavailable label");
 ok(BatteryPolicy.label(-4.05,true).startsWith("\u2248\u2212"),"approximate label");
 BatteryPolicy.Sampler s=new BatteryPolicy.Sampler();BatteryPolicy.Reading r=s.sample(1000,-1000,-1000,4000,1000000,true,0);
 ok(r.watts==null,"small vendor value unknown");
 for(int i=1;i<=61;i++)r=s.sample(1000L+i*1000,-1000,-1000,4000,1000000+(int)Math.round(i*1000000/3600.0),true,0);
 ok(s.learned==-1000,"two windows learned");ok(r.watts!=null&&r.watts==4.0&&!r.approximate,"calibrated");
 ok(BatteryPolicy.tone(10,-4.0,3,false)==0xfffb7185,"low");
 System.out.println("BatteryPolicyTest: "+n+"/"+n+" passed");
 }
}