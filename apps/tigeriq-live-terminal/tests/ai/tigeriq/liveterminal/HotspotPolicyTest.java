package ai.tigeriq.liveterminal;
import java.util.*;
public final class HotspotPolicyTest{
 static int n;static void ok(boolean v){if(!v)throw new AssertionError("Hotspot case "+n);n++;}
 public static void main(String[] a){
  HotspotPolicy.Row r=new HotspotPolicy.Row("Surface","192.168.43.2");
  ok(r.name.equals("Surface"));ok(r.ip.equals("192.168.43.2"));ok(new HotspotPolicy.Row("aa:bb:cc:dd:ee:ff","10.0.0.1").name.isEmpty());ok(HotspotPolicy.cleanIp("999.1.1.1").isEmpty());ok(HotspotPolicy.cleanIp("127.0.0.1").isEmpty());ok(HotspotPolicy.cleanIp("fe80::1").isEmpty());ok(HotspotPolicy.cleanName("X\u202EY").equals("XY"));
  HotspotPolicy.Snapshot s=HotspotPolicy.accept(1,true,1000,Arrays.asList(r));ok(s.count==1);ok(s.fresh(1000));ok(s.fresh(13000));ok(!s.fresh(13001));ok(!s.fresh(999));ok(!HotspotPolicy.unknown().fresh(1000));ok(HotspotPolicy.accept(0,false,1000,Collections.emptyList()).count==0);ok(HotspotPolicy.accept(0,true,1000,Collections.emptyList()).enabled);
  ok(HotspotPolicy.accept(2,true,1000,Arrays.asList(r)).count==-1);ok(HotspotPolicy.accept(1,false,1000,Arrays.asList(r)).count==-1);ok(HotspotPolicy.accept(129,true,1000,Collections.emptyList()).count==-1);ok(HotspotPolicy.accept(1,true,-1,Arrays.asList(r)).count==-1);ok(HotspotPolicy.accept(1,true,1,Arrays.asList((HotspotPolicy.Row)null)).count==-1);ok(HotspotPolicy.label(new HotspotPolicy.Row(null,null),0).equals("Thiết bị 01"));ok(HotspotPolicy.cleanName("  ").isEmpty());ok(HotspotPolicy.cleanIp("0.0.0.0").isEmpty());
  System.out.println("HotspotPolicyTest: "+n+"/"+n+" passed");
 }
}