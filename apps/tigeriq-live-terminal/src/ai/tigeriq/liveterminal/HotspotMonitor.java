package ai.tigeriq.liveterminal;
import android.app.*;import android.widget.Toast;import android.content.*;import android.content.pm.PackageManager;import android.os.*;import java.util.*;import java.util.concurrent.*;
import rikka.shizuku.Shizuku;
/** Foreground-only optional, owner-approved Shizuku monitor. */
public final class HotspotMonitor {
 private final Activity activity;private final Handler h=new Handler(Looper.getMainLooper());
 private final ExecutorService io=Executors.newSingleThreadExecutor();private final Runnable changed;
 private final Shizuku.UserServiceArgs args;private ServiceConnection connection;private IBinder remote;
 private boolean active,busy,closed,enabled;private long next=0,generation=0;
 private HotspotPolicy.Snapshot snapshot=HotspotPolicy.unknown();private String message="Chưa cấp quyền Hotspot";
 private static final int REQUEST=6071;
 private final Shizuku.OnRequestPermissionResultListener permission=this::permissionResult;
 private void permissionResult(int code,int result){if(code!=REQUEST)return;h.post(()->{if(closed)return;enabled=result==PackageManager.PERMISSION_GRANTED;activity.getPreferences(0).edit().putBoolean("hotspot_read",enabled).apply();message=enabled?"Đang đọc Hotspot":"Quyền Hotspot chưa cấp";next=0;changed.run();});}
 public HotspotMonitor(Activity a,Runnable onChanged){
  activity=a;changed=onChanged;enabled=a.getPreferences(0).getBoolean("hotspot_read",false);
  args=new Shizuku.UserServiceArgs(new ComponentName(a,HotspotUserService.class)).daemon(false).tag("tig-hotspot-read").processNameSuffix("hotspot_read").version(1).debuggable(false);
  Shizuku.addRequestPermissionResultListener(permission);
 }
 public void resume(){active=true;next=0;}
 public void pause(){active=false;generation++;remote=null;snapshot=HotspotPolicy.unknown();disconnect();}
 public void close(){closed=true;pause();Shizuku.removeRequestPermissionResultListener(permission);io.shutdownNow();}
 public HotspotPolicy.Snapshot current(long now){return active&&snapshot.fresh(now)?snapshot:HotspotPolicy.unknown();}
 public String status(){return message;}
 private boolean authorized(){try{return Shizuku.pingBinder()&&Shizuku.getUid()==2000&&Shizuku.checkSelfPermission()==PackageManager.PERMISSION_GRANTED;}catch(Exception e){return false;}}
 public void ask(){
  if(closed||!active)return;
  if(enabled&&authorized()){showList();return;}
  new AlertDialog.Builder(activity).setTitle("Hotspot Monitor").setMessage("Chỉ đọc danh sách Wi-Fi Hotspot qua Shizuku (ADB, không root). Tên/IP chỉ hiển thị trên máy, không gửi lên PC01. Sau khi cấp quyền, tự cập nhật mỗi 5 giây.").setPositiveButton("Cấp quyền",(d,w)->{
   try{if(!Shizuku.pingBinder()){message="Hãy mở Shizuku và khởi động ADB";Toast.makeText(activity,message,Toast.LENGTH_LONG).show();return;}
    if(Shizuku.getUid()!=2000){message="Chỉ hỗ trợ Shizuku ADB không root";Toast.makeText(activity,message,Toast.LENGTH_LONG).show();return;}
    if(Shizuku.checkSelfPermission()!=PackageManager.PERMISSION_GRANTED)Shizuku.requestPermission(REQUEST);
    else{enabled=true;activity.getPreferences(0).edit().putBoolean("hotspot_read",true).apply();next=0;changed.run();}
   }catch(Exception e){message="Chưa kết nối Shizuku";changed.run();}
  }).setNeutralButton("Cài đặt Hotspot",(d,w)->settings()).setNegativeButton("Đóng",null).show();
 }
 public void showList(){HotspotPolicy.Snapshot s=current(SystemClock.elapsedRealtime());ArrayList<String> list=new ArrayList<>();if(s.count>=0){for(int i=0;i<s.rows.size();i++){HotspotPolicy.Row row=s.rows.get(i);list.add(HotspotPolicy.label(row,i)+(row.ip.isEmpty()?"":" · "+row.ip));}}
  AlertDialog.Builder d=new AlertDialog.Builder(activity).setTitle(s.count>=0?"Thiết bị Hotspot · "+s.count:"Hotspot chưa xác minh");
  if(list.isEmpty())d.setMessage(s.count==0?(s.enabled?"Chưa có thiết bị":"Hotspot đang tắt"):message);else d.setItems(list.toArray(new String[0]),null);
  d.setPositiveButton("Đóng",null).setNeutralButton("Tắt theo dõi",(a,b)->{enabled=false;activity.getPreferences(0).edit().putBoolean("hotspot_read",false).apply();pause();active=true;message="Đã tắt theo dõi";changed.run();}).setNegativeButton("Cài đặt",(a,b)->settings()).show();
 }
 private void settings(){try{activity.startActivity(new Intent("android.settings.TETHER_SETTINGS"));}catch(Exception e){try{activity.startActivity(new Intent(android.provider.Settings.ACTION_WIRELESS_SETTINGS));}catch(Exception ignored){}}}
 private void disconnect(){ServiceConnection c=connection;connection=null;remote=null;if(c!=null)try{Shizuku.unbindUserService(args,c,true);}catch(Exception ignored){}}
 public void tick(long now,boolean visible){
  if(!active||closed||!enabled||!visible||busy||now<next)return;
  next=now+5000;
  if(!authorized()){snapshot=HotspotPolicy.unknown();message="Shizuku ADB chưa sẵn sàng";disconnect();changed.run();return;}
  if(remote==null||!remote.isBinderAlive()){
   if(connection!=null)disconnect();
   final long gen=generation;
   ServiceConnection c=new ServiceConnection(){
    public void onServiceConnected(ComponentName n,IBinder b){if(active&&!closed&&connection==this&&generation==gen){remote=b;next=0;message="Đang đọc Hotspot";changed.run();}}
    public void onServiceDisconnected(ComponentName n){if(connection==this){remote=null;snapshot=HotspotPolicy.unknown();message="Mất kết nối Hotspot";changed.run();}}
   };connection=c;
   try{Shizuku.bindUserService(args,c);message="Đang kết nối Shizuku";}catch(Exception e){connection=null;message="Không mở được dịch vụ Hotspot";}
   changed.run();return;
  }
  final IBinder binder=remote;final long gen=generation;busy=true;
  io.execute(()->{HotspotPolicy.Snapshot s=HotspotPolicy.unknown();Parcel p=Parcel.obtain(),q=Parcel.obtain();
   try{p.writeInterfaceToken(HotspotUserService.DESC);if(!binder.transact(HotspotUserService.READ,p,q,0))throw new RemoteException();q.readException();int count=q.readInt();boolean on=q.readInt()!=0;long at=q.readLong();int len=q.readInt();if(len<0||len>128||count!=len)throw new IllegalArgumentException();
    ArrayList<HotspotPolicy.Row> rows=new ArrayList<>();for(int i=0;i<len;i++)rows.add(new HotspotPolicy.Row(q.readString(),q.readString()));s=HotspotPolicy.accept(count,on,at,rows);
   }catch(Exception e){}finally{p.recycle();q.recycle();}
   final HotspotPolicy.Snapshot result=s;h.post(()->{busy=false;if(closed||!active||generation!=gen||remote!=binder)return;
    snapshot=result.fresh(SystemClock.elapsedRealtime())?result:HotspotPolicy.unknown();message=snapshot.count>=0?"Nguồn SoftAP đã xác minh":"Máy chưa cung cấp danh sách SoftAP";changed.run();});
  });
 }
}