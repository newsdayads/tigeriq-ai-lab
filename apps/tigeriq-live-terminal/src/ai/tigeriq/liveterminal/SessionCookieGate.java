package ai.tigeriq.liveterminal;

/** Main-looper-only sequencing; no cookie mutation on I/O threads. */
final class SessionCookieGate {
    interface ClearMarker { boolean pending(); boolean save(boolean pending); }
    private final ClearMarker marker;
    // A failed logout cannot be distinguished from a valid saved cookie after process death.
    // Start closed; only verified removal can admit a new, explicitly paired session.
    SessionCookieGate(ClearMarker marker) { this.marker=marker; clearing=true; }
    private int generation;
    private boolean writing, clearing, removing;
    int generation() { return generation; }
    boolean blocksPoll() { return writing || clearing; }
    int beginPair() { return blocksPoll() ? -1 : ++generation; }
    boolean beginWrite(int token) {
        if (token != generation || blocksPoll()) return false;
        writing = true;
        return true;
    }
    void finishWrite() { writing = false; }
    boolean beginClear() { ++generation; clearing = true; return marker.save(true); }
    boolean beginRemove() {
        if (!clearing || writing || removing) return false;
        removing = true;
        return true;
    }
    void finishRemove(boolean viewerCookieAbsent) {
        removing = false;
        clearing = !viewerCookieAbsent || !marker.save(false);
    }
}
