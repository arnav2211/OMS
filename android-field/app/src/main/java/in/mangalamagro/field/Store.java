package in.mangalamagro.field;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

/** Login token, API address and the offline ping queue, kept across restarts. */
final class Store {
    private static final String PREFS = "field";
    private static final int MAX_QUEUE = 2000;

    private Store() {}

    private static SharedPreferences p(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String token(Context c) { return p(c).getString("token", ""); }
    static String apiBase(Context c) { return p(c).getString("api", ""); }
    static boolean active(Context c) { return !token(c).isEmpty() && !apiBase(c).isEmpty(); }

    static void setSession(Context c, String token, String api) {
        p(c).edit().putString("token", token).putString("api", api).apply();
    }

    static void clearSession(Context c) {
        p(c).edit().remove("token").remove("queue").apply();
    }

    static long lastSentAt(Context c) { return p(c).getLong("last_sent", 0); }
    static void setLastSentAt(Context c, long t) { p(c).edit().putLong("last_sent", t).apply(); }

    static synchronized JSONArray queue(Context c) {
        try { return new JSONArray(p(c).getString("queue", "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    static synchronized void enqueue(Context c, JSONObject ping) {
        JSONArray q = queue(c);
        q.put(ping);
        JSONArray out = new JSONArray();
        for (int i = Math.max(0, q.length() - MAX_QUEUE); i < q.length(); i++) out.put(q.opt(i));
        p(c).edit().putString("queue", out.toString()).apply();
    }

    /** Drop the first n queued pings (they were sent). */
    static synchronized void dropQueued(Context c, int n) {
        JSONArray q = queue(c);
        JSONArray out = new JSONArray();
        for (int i = n; i < q.length(); i++) out.put(q.opt(i));
        p(c).edit().putString("queue", out.toString()).apply();
    }
}
