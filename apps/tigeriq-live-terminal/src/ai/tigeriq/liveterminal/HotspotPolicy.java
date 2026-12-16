package ai.tigeriq.liveterminal;
import java.util.*;
/** Local-only projection of an authorized, current SoftAP association snapshot. */
public final class HotspotPolicy {
 public static final long TTL_MS=12000;
 public static final int UNKNOWN=-1;
 public static final class Row {
  public final String name,ip;
  public Row(String name,String ip){this.name=cleanName(name);this.ip=cleanIp(ip);}
 }
 public static final class Snapshot {
  public final int count; public final boolean enabled;public final long at;public final List<Row> rows;
  private Snapshot(int count,boolean enabled,long at,List<Row> rows){this.count=count;this.enabled=enabled;this.at=at;this.rows=Collections.unmodifiableList(new ArrayList<>(rows));}
  public boolean fresh(long now){return count>=0&&at>=0&&now>=at&&now-at<=TTL_MS;}
 }
 public static Snapshot unknown(){return new Snapshot(UNKNOWN,false,-1,Collections.emptyList());}
 public static Snapshot accept(int count,boolean enabled,long at,List<Row> rows){
  if(count<0||count>128||at<0||rows==null||rows.size()!=count||(!enabled&&count!=0))return unknown();
  for(Row row:rows)if(row==null)return unknown();
  return new Snapshot(count,enabled,at,rows);
 }
 public static String cleanName(String s){
  if(s==null)return "";s=s.replaceAll("[\\p{Cntrl}\\p{Cf}]","").replaceAll("(?i)[0-9a-f]{2}(?::[0-9a-f]{2}){5}","").trim();
  if(s.isEmpty()||s.length()>48||s.matches("(?i)[0-9a-f]{2}(?::[0-9a-f]{2}){5}")||s.matches("(?i)[0-9a-f]{12}"))return "";
  return s;
 }
 public static String cleanIp(String s){
  if(s==null||s.length()>15||!s.matches("[0-9]{1,3}(?:\\.[0-9]{1,3}){3}"))return "";
  for(String p:s.split("\\."))if(Integer.parseInt(p)>255)return "";
  if(s.equals("0.0.0.0")||s.equals("255.255.255.255")||s.startsWith("127."))return "";
  return s;
 }
 public static Snapshot project(int state,boolean valid,long now,Set<String> associated,Map<String,Row> details){
  if(state==11)return accept(0,false,now,Collections.emptyList());
  if(state!=13||!valid||associated==null||details==null)return unknown();
  ArrayList<Row> rows=new ArrayList<>();
  for(String key:new TreeSet<>(associated)){Row row=details.get(key);rows.add(row==null?new Row("",""):row);}
  return accept(rows.size(),true,now,rows);
 }
 public static String label(Row row,int index){return row.name.isEmpty()?String.format(Locale.US,"Thiết bị %02d",index+1):row.name;}
}