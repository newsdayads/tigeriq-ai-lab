package ai.tigeriq.liveterminal;
import java.util.*;
public final class UpdatePolicy{
 public static boolean validVersion(String name){return name!=null&&name.matches("[0-9]+\\.[0-9]+\\.[0-9]+");}
 public static boolean accept(String installedPackage,String candidatePackage,long installedCode,long candidateCode,String name,String[] installedCerts,String[] candidateCerts){if(installedPackage==null||!installedPackage.equals(candidatePackage)||candidateCode<=installedCode||!validVersion(name)||installedCerts==null||candidateCerts==null||installedCerts.length==0||candidateCerts.length==0)return false;return new TreeSet<>(Arrays.asList(installedCerts)).equals(new TreeSet<>(Arrays.asList(candidateCerts)));}
 public static float ease(long elapsed,long duration){float t=Math.max(0,Math.min(1,elapsed/(float)Math.max(1,duration)));return 1-(1-t)*(1-t)*(1-t);}
}