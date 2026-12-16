package ai.tigeriq.liveterminal;
import java.util.*;
public final class CodeStudioTest{
 static int n;static void ok(boolean v){if(!v)throw new AssertionError("CodeStudio case "+n);n++;}
 public static void main(String[] a){
  Set<String> files=new HashSet<>(),langs=new HashSet<>();int lines=0;
  ok(CodeStudio.LIBRARY.length==36);
  for(CodeStudio.Entry e:CodeStudio.LIBRARY){ok(files.add(e.path));langs.add(e.language);lines+=e.lines.length;ok(e.lines.length>=15);ok(e.length>100);ok(e.durationMs>1800);ok(e.typed(0)==0);ok(e.typed(e.durationMs)==e.length);ok(e.line(e.length)==e.lines.length-1);for(int i=1;i<e.timing.length;i++)if(e.timing[i]<=e.timing[i-1])throw new AssertionError("timeline");}
  ok(langs.size()==19);ok(lines==1180);
  CodeStudio.Session s=new CodeStudio.Session(22);CodeStudio.Frame first=s.frame(1000,true),f=s.frame(1250,true);ok(first.typed==0);ok(f.typed>0);s.pause();CodeStudio.Frame resumed=s.frame(900000,true);ok(resumed.entry==f.entry&&resumed.typed==f.typed);
  CodeStudio.Frame paused=s.frame(999999,false);ok(paused.typed==resumed.typed);
  Set<String> seen=new HashSet<>();seen.add(first.entry.path);String previous=first.entry.path;long now=1000000;int changes=0;
  for(int i=0;i<40000&&changes<36;i++){CodeStudio.Frame x=s.frame(now+=250,true);if(!x.entry.path.equals(previous)){changes++;if(changes<36)ok(seen.add(x.entry.path));previous=x.entry.path;}}
  ok(changes==36);ok(seen.size()==36);System.out.println("CodeStudioTest: "+n+"/"+n+" passed; files="+files.size()+" languages="+langs.size()+" lines="+lines);
 }
}