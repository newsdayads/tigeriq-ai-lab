package ai.tigeriq.liveterminal;
import android.content.*;import android.content.pm.PackageManager;import android.os.*;import android.net.LinkAddress;
import java.lang.reflect.*;import java.util.*;import java.util.concurrent.*;
/** Shizuku ADB user service. No arbitrary shell, no root, no network access, no raw MAC IPC. */
public final class HotspotUserService extends Binder {
 public static final String DESC="ai.tigeriq.liveterminal.HotspotRead.v1";
 public static final int READ=IBinder.FIRST_CALL_TRANSACTION;
 private final Context context;private final int ownerUid;
 public HotspotUserService(Context c){context=c;ownerUid=c.getApplicationInfo().uid;attachInterface(null,DESC);}
 @Override protected boolean onTransact(int code,Parcel data,Parcel reply,int flags)throws RemoteException{
  if(code==INTERFACE_TRANSACTION){reply.writeString(DESC);return true;}
  int caller=Binder.getCallingUid();
  if(code==16777114){if(caller!=ownerUid&&caller!=2000)throw new SecurityException("caller");android.os.Process.killProcess(android.os.Process.myPid());return true;}
  if(code!=READ)return super.onTransact(code,data,reply,flags);
  if(caller!=ownerUid||android.os.Process.myUid()!=2000)throw new SecurityException("Only the owner app over authorized ADB");
  data.enforceInterface(DESC);
  long identity=Binder.clearCallingIdentity();HotspotPolicy.Snapshot out;
  try{out=read();}catch(Exception|LinkageError e){out=HotspotPolicy.unknown();}finally{Binder.restoreCallingIdentity(identity);}
  reply.writeNoException();reply.writeInt(out.count);reply.writeInt(out.enabled?1:0);reply.writeLong(out.at);
  reply.writeInt(out.rows.size());for(HotspotPolicy.Row row:out.rows){reply.writeString(row.name);reply.writeString(row.ip);}return true;
 }
 private static Object invoke(Object o,String name)throws Exception{return o.getClass().getMethod(name).invoke(o);}
 private static String mac(Object client)throws Exception{Object m=invoke(client,"getMacAddress");String s=m==null?"":m.toString().toLowerCase(Locale.ROOT);if(!s.matches("[0-9a-f]{2}(?::[0-9a-f]{2}){5}")||s.equals("00:00:00:00:00:00")||s.equals("02:00:00:00:00:00"))throw new IllegalArgumentException("No association identity");return s;}
 private static Object proxy(Class<?> type,InvocationHandler handler){return java.lang.reflect.Proxy.newProxyInstance(HotspotUserService.class.getClassLoader(),new Class<?>[]{type},(p,m,a)->{
  if(m.getDeclaringClass()==Object.class){if(m.getName().equals("hashCode"))return System.identityHashCode(p);if(m.getName().equals("equals"))return a!=null&&a.length==1&&p==a[0];return "TiG local monitor";}
  return handler.invoke(p,m,a);
 });}
 private HotspotPolicy.Snapshot read()throws Exception{
  if(context.checkPermission("android.permission.NETWORK_SETTINGS",android.os.Process.myPid(),android.os.Process.myUid())!=PackageManager.PERMISSION_GRANTED)return HotspotPolicy.unknown();
  Context shell=context.createPackageContext("com.android.shell",0);
  Object wifi=shell.getSystemService(Context.WIFI_SERVICE);if(wifi==null)return HotspotPolicy.unknown();
  Class<?> wifiCb=Class.forName("android.net.wifi.WifiManager$SoftApCallback");
  final CountDownLatch wifiReady=new CountDownLatch(2),tetherReady=new CountDownLatch(1);
  final Object lock=new Object();final int[] state={-1};final boolean[] gotState={false},gotClients={false},validClients={false};final LinkedHashSet<String> associated=new LinkedHashSet<>();
  final Map<String,HotspotPolicy.Row> addresses=new HashMap<>();
  Object wcb=proxy(wifiCb,(p,m,a)->{
   synchronized(lock){
    if(m.getName().equals("onStateChanged")&&a!=null&&a.length>=1&&a[0] instanceof Integer){state[0]=(Integer)a[0];if(!gotState[0]){gotState[0]=true;wifiReady.countDown();}}
    else if(m.getName().equals("onConnectedClientsChanged")&&a!=null&&a.length==1&&a[0] instanceof Collection){
     associated.clear();validClients[0]=true;
     try{for(Object item:(Collection<?>)a[0])associated.add(mac(item));if(associated.size()>128)validClients[0]=false;}catch(Exception e){associated.clear();validClients[0]=false;}
     if(!gotClients[0]){gotClients[0]=true;wifiReady.countDown();}
    }
   }return null;
  });
  Method register=wifi.getClass().getMethod("registerSoftApCallback",Executor.class,wifiCb),unregister=wifi.getClass().getMethod("unregisterSoftApCallback",wifiCb);
  Object tm=null,tcb=null;Method tUnregister=null;boolean wRegistered=false,tRegistered=false;
  try{
   register.invoke(wifi,(Executor)Runnable::run,wcb);wRegistered=true;
   // DHCP host/IP enriches an already-associated client; never counts leases as online.
   try{
    Class<?> tClass=Class.forName("android.net.TetheringManager");tm=shell.getSystemService(tClass);
    Class<?> cbClass=Class.forName("android.net.TetheringManager$TetheringEventCallback");
    if(tm!=null){
     tcb=proxy(cbClass,(p,m,a)->{if(m.getName().equals("onClientsChanged")&&a!=null&&a.length==1&&a[0] instanceof Collection){
      synchronized(lock){addresses.clear();for(Object client:(Collection<?>)a[0])try{
       if(((Number)invoke(client,"getTetheringType")).intValue()!=0)continue;
       String key=mac(client),name="",ip="";
       Object raw=invoke(client,"getAddresses");if(raw instanceof Collection)for(Object item:(Collection<?>)raw){
        Object host=invoke(item,"getHostname"),addr=invoke(item,"getAddress");
        if(host instanceof String&&name.isEmpty())name=HotspotPolicy.cleanName((String)host);
        if(addr instanceof LinkAddress&&ip.isEmpty())ip=HotspotPolicy.cleanIp(((LinkAddress)addr).getAddress().getHostAddress());
       }addresses.put(key,new HotspotPolicy.Row(name,ip));
      }catch(Exception ignored){} }tetherReady.countDown();}return null;});
     Method tr=tClass.getMethod("registerTetheringEventCallback",Executor.class,cbClass);tUnregister=tClass.getMethod("unregisterTetheringEventCallback",cbClass);
     tr.invoke(tm,(Executor)Runnable::run,tcb);tRegistered=true;
    }
   }catch(Exception|LinkageError ignored){tetherReady.countDown();}
   wifiReady.await(1800,TimeUnit.MILLISECONDS);
   if(tRegistered)tetherReady.await(450,TimeUnit.MILLISECONDS);
   synchronized(lock){
    long now=SystemClock.elapsedRealtime();
    if(gotState[0]&&state[0]==11)return HotspotPolicy.accept(0,false,now,Collections.emptyList());
    if(!gotState[0]||state[0]!=13||!gotClients[0]||!validClients[0])return HotspotPolicy.unknown();
    ArrayList<HotspotPolicy.Row> rows=new ArrayList<>();
    for(String key:associated){HotspotPolicy.Row row=addresses.get(key);rows.add(row==null?new HotspotPolicy.Row("",""):row);}
    return HotspotPolicy.accept(rows.size(),true,now,rows);
   }
  }finally{
   if(tRegistered)try{tUnregister.invoke(tm,tcb);}catch(Exception ignored){}
   if(wRegistered)try{unregister.invoke(wifi,wcb);}catch(Exception ignored){}
  }
 }
}