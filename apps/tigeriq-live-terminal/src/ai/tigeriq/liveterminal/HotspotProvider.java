package ai.tigeriq.liveterminal;
public final class HotspotProvider extends rikka.shizuku.ShizukuProvider {
 @Override public boolean onCreate(){rikka.shizuku.ShizukuProvider.disableAutomaticSuiInitialization();return super.onCreate();}
}