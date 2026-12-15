package ai.tigeriq.liveterminal;

public final class SessionCookieGateTest {
    static final class Store implements SessionCookieGate.ClearMarker {
        boolean value, fail;
        public boolean pending(){return value;}
        public boolean save(boolean pending){if(fail)return false;value=pending;return true;}
    }
    static int passed;
    static void check(boolean ok, String name) {
        if (!ok) throw new AssertionError(name);
        ++passed; System.out.println("PASS " + name);
    }
    public static void main(String[] args) {
        SessionCookieGate a = new SessionCookieGate(new Store());
        check(a.blocksPoll() && a.beginPair()==-1 && a.beginRemove(), "cold start blocks polling and pairing until cleanup");
        a.finishRemove(true);
        int stale = a.beginPair(); a.beginClear();
        check(a.beginRemove(), "logout starts removal while HTTP pending");
        check(!a.beginWrite(stale), "late HTTP response during removal rejected");
        check(a.beginPair() == -1 && a.blocksPoll(), "pair/poll blocked during removal");
        a.finishRemove(true);
        check(!a.beginWrite(stale), "late HTTP response after removal rejected");
        int fresh = a.beginPair();
        check(a.beginWrite(fresh), "new authorized pairing accepted");
        check(a.blocksPoll(), "poll blocked during async cookie write");
        a.beginClear();
        check(!a.beginRemove(), "logout waits for already-started cookie write");
        a.finishWrite();
        check(a.beginRemove(), "removal starts after write callback");
        a.beginClear();
        check(!a.beginRemove(), "duplicate remove not launched");
        a.finishRemove(false);
        check(a.blocksPoll() && a.beginPair() == -1, "failed clear stays fail-closed");
        a.beginClear();
        check(a.beginRemove(), "explicit logout retries failed removal");
        a.finishRemove(true);
        check(!a.blocksPoll(), "successful removal unblocks clean session");
        int old = a.beginPair(), newer = a.beginPair();
        check(!a.beginWrite(old) && a.beginWrite(newer), "new pair invalidates previous response");
        a.finishWrite();
        check(!a.blocksPoll(), "normal write completes");
        Store store=new Store();
        SessionCookieGate first=new SessionCookieGate(store);
        check(first.blocksPoll()&&first.beginRemove(),"fresh process requires verified cleanup");
        first.finishRemove(true);
        check(first.beginClear()&&store.value&&first.beginRemove(),"clear persisted before removal");
        SessionCookieGate restarted=new SessionCookieGate(store);
        check(restarted.blocksPoll()&&restarted.beginPair()==-1,"restart during clear rejects pair and poll");
        first.finishRemove(false);
        restarted=new SessionCookieGate(store);
        check(restarted.blocksPoll()&&restarted.beginRemove(),"restart after failed clear retries");
        store.fail=true;restarted.finishRemove(true);
        check(restarted.blocksPoll()&&store.value,"marker release failure stays closed");
        store.fail=false;check(restarted.beginRemove(),"retry marker release");
        restarted.finishRemove(true);
        check(!restarted.blocksPoll()&&!store.value,"verified clear releases marker within process");
        check(new SessionCookieGate(store).blocksPoll(),"cold restart never restores saved cookie");
        store.fail=true;
        check(!restarted.beginClear()&&restarted.blocksPoll(),"initial marker failure reported and blocks current process");
        check(restarted.beginRemove(),"cookie removal still attempted after marker failure");
        restarted.finishRemove(false);
        check(restarted.blocksPoll(),"failed cookie removal remains blocked");
        SessionCookieGate afterDoubleFailure=new SessionCookieGate(store);
        check(afterDoubleFailure.blocksPoll()&&afterDoubleFailure.beginPair()==-1,"double failure and process death cannot restore old session");
        check(afterDoubleFailure.beginRemove(),"restart retries cleanup");
        afterDoubleFailure.finishRemove(false);
        check(afterDoubleFailure.blocksPoll(),"failed startup cleanup stays closed");
        store.fail=false;
        check(afterDoubleFailure.beginRemove(),"startup cleanup can retry");
        afterDoubleFailure.finishRemove(true);
        check(!afterDoubleFailure.blocksPoll()&&afterDoubleFailure.beginPair()>0,"verified cleanup admits fresh pairing only");
        System.out.println("SessionCookieGateTest: " + passed + "/31 passed");
    }
}
