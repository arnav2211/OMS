package in.mangalamagro.field;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Forced updates. https://track.mangalamagro.in/field-version.json says which
 * version is current: {"versionCode": 2, "versionName": "1.1", "url": ".../field.apk",
 * "sha256": "...", "notes": "..."}. When it is newer than this app, the app is
 * blocked until it is updated; the new APK is downloaded and handed to Android's
 * installer here (no browser, no Downloads folder).
 */
final class Updater {
    static final String VERSION_URL = "https://track.mangalamagro.in/field-version.json";
    private static final String PREFS = "update";

    private Updater() {}

    static long installedCode(Context c) {
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) { return 0; }
    }

    static String installedName(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName; }
        catch (Exception e) { return "?"; }
    }

    private static SharedPreferences p(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Last known "latest" info (so the block also holds without signal), or null. */
    static JSONObject known(Context c) {
        try {
            JSONObject o = new JSONObject(p(c).getString("latest", "{}"));
            return o.optLong("versionCode", 0) > installedCode(c) ? o : null;
        } catch (Exception e) { return null; }
    }

    /** Network call: fetch the version file and remember it. Returns the update needed, or null. */
    static JSONObject check(Context c) {
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(VERSION_URL + "?t=" + System.currentTimeMillis()).openConnection();
            h.setConnectTimeout(15_000);
            h.setReadTimeout(15_000);
            h.setUseCaches(false);
            if (h.getResponseCode() != 200) return known(c);
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) {
                byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
            }
            JSONObject o = new JSONObject(b.toString("UTF-8"));
            p(c).edit().putString("latest", o.toString()).apply();
            return o.optLong("versionCode", 0) > installedCode(c) ? o : null;
        } catch (Exception e) {
            return known(c);            // offline: keep whatever we knew
        } finally {
            if (h != null) h.disconnect();
        }
    }

    interface Progress { void on(int percent); }

    /** Network call: download the APK into an installer session and commit it. Throws on failure. */
    static void downloadAndInstall(Activity a, JSONObject info, Progress progress) throws Exception {
        String url = info.optString("url", "");
        if (!url.startsWith("https://")) throw new IllegalStateException("bad url");
        String want = info.optString("sha256", "").toLowerCase();
        PackageInstaller pi = a.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        sp.setAppPackageName(a.getPackageName());
        int id = pi.createSession(sp);
        boolean ok = false;
        try (PackageInstaller.Session s = pi.openSession(id)) {
            HttpURLConnection h = (HttpURLConnection) new URL(url + "?v=" + info.optLong("versionCode")).openConnection();
            h.setConnectTimeout(20_000);
            h.setReadTimeout(60_000);
            if (h.getResponseCode() != 200) throw new IllegalStateException("HTTP " + h.getResponseCode());
            long total = h.getContentLengthLong();
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            try (InputStream in = h.getInputStream(); OutputStream out = s.openWrite("app.apk", 0, total > 0 ? total : -1)) {
                byte[] buf = new byte[64 * 1024]; int n; long done = 0; int last = -1;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    md.update(buf, 0, n);
                    done += n;
                    int pct = total > 0 ? (int) (done * 100 / total) : -1;
                    if (pct != last) { last = pct; progress.on(pct); }
                }
                s.fsync(out);
            } finally {
                h.disconnect();
            }
            if (!want.isEmpty()) {
                StringBuilder hex = new StringBuilder();
                for (byte x : md.digest()) hex.append(String.format("%02x", x));
                if (!hex.toString().equals(want)) throw new IllegalStateException("download damaged, try again");
            }
            Intent done = new Intent(a, InstallReceiver.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent cb = PendingIntent.getBroadcast(a, id, done, flags);
            s.commit(cb.getIntentSender());
            ok = true;
        } finally {
            if (!ok) { try { pi.abandonSession(id); } catch (Exception ignored) { } }
        }
    }
}
