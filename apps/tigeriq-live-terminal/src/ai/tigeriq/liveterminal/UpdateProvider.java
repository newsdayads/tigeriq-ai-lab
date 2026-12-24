package ai.tigeriq.liveterminal;
import android.content.*;import android.database.*;import android.net.Uri;import android.os.ParcelFileDescriptor;import android.provider.OpenableColumns;import java.io.*;
public final class UpdateProvider extends ContentProvider {
 public boolean onCreate(){return true;}
 private File file(Uri u){if(u==null||!"/verified.apk".equals(u.getPath()))throw new SecurityException("Invalid update path");return new File(getContext().getCacheDir(),"verified-update.apk");}
 public String getType(Uri u){file(u);return "application/vnd.android.package-archive";}
 public ParcelFileDescriptor openFile(Uri u,String mode)throws FileNotFoundException{if(!"r".equals(mode))throw new SecurityException("Read only");return ParcelFileDescriptor.open(file(u),ParcelFileDescriptor.MODE_READ_ONLY);}
 public Cursor query(Uri u,String[] columns,String sel,String[] args,String sort){File f=file(u);String[] cs=columns==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:columns;MatrixCursor m=new MatrixCursor(cs);Object[] row=new Object[cs.length];for(int i=0;i<cs.length;i++)row[i]=OpenableColumns.DISPLAY_NAME.equals(cs[i])?"TiG-update.apk":OpenableColumns.SIZE.equals(cs[i])?f.length():null;m.addRow(row);return m;}
 public Uri insert(Uri u,ContentValues v){throw new SecurityException("Read only");}public int update(Uri u,ContentValues v,String s,String[] a){throw new SecurityException("Read only");}public int delete(Uri u,String s,String[] a){throw new SecurityException("Read only");}
}