package ai.tigeriq.liveterminal;
public final class DisplayPolicy {
 public static boolean stationary(boolean resumed,boolean thermal,boolean enabled,int count,long age,boolean moving){return resumed&&!thermal&&enabled&&count>=2&&age>=0&&age<=12000&&!moving;}
 public static boolean freshFix(long nowNanos,long fixNanos){return fixNanos>0&&nowNanos>=fixNanos&&nowNanos-fixNanos<=12000000000L;}
 public static boolean twoFreshFixes(long nowNanos,long firstNanos,long secondNanos){return firstNanos<secondNanos&&freshFix(nowNanos,firstNanos)&&freshFix(nowNanos,secondNanos);}
 public static int stationarySamples(int count,long previousMs,long currentMs){if(currentMs<=0)return 0;if(currentMs<=previousMs)return count;return previousMs<=0||currentMs-previousMs>12000?1:Math.min(2,count+1);}
 public static long movingIntervalNanos(long previous,long current,double distance,double speed){if(previous<=0||current<=previous||!Double.isFinite(distance)||distance<0||!Double.isFinite(speed)||speed<0.5)return 0;long dt=current-previous;double seconds=dt/1e9;return dt<=12000000000L&&distance<=Math.max(30,speed*seconds*2+15)&&distance<=(speed*2+15)*seconds?dt:0;}
 public static int next(int mode,int count){return (mode+1)%count;}
 public static int shuffledNext(int mode,int count,int draw){if(count<2)return mode;return (mode+1+Math.floorMod(draw,count-1))%count;}
 public static int countdown(long elapsed,int seconds){return Math.max(0,seconds-(int)Math.max(0,elapsed/1000));}
 public static int speed(double mps,boolean verifiedMoving){return !Double.isFinite(mps)||mps<0?-1:(int)Math.round(mps*3.6)+(verifiedMoving?1:0);}
 public static double norm(double a){return ((a%360)+360)%360;}
 public static double delta(double a,double b){return ((norm(b-a)+540)%360)-180;}
 public static int speedColor(int speed){int[] tones={0xff56e8a6,0xff36efaa,0xff28e6a9,0xff25dccc,0xff31d7ec,0xff69cfff,0xffb6db43,0xfff0d64b,0xffffba46,0xffff953f,0xffff6a35,0xffff4737};return speed<0?0xff70858a:speed>=120?0xffff3429:tones[speed/10];}
}