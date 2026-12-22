package in.mangalamagro.field;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Shares the phone's location with OMS while the field executive is logged in,
 * also with the screen off or the app closed. Same rules as the web app:
 * at most one ping a minute unless he moved 75 m, a fresh one every 2 minutes
 * when standing still; pings that fail (no signal) are queued and sent later.
 */
public class LocationService extends Service implements LocationListener {
    static final String CHANNEL = "app_running";
    static volatile boolean running = false;

    private static final long SEND_EVERY_MS = 60_000;
    private static final float SEND_IF_MOVED_M = 75f;
    private static final long HEARTBEAT_MS = 2 * 60_000;
    private static final float MAX_ACCURACY_M = 150f;

    private LocationManager lm;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newSingleThreadExecutor();
    private Location lastSentLoc;
    private long lastSentAt;
    private Location best;          // newest usable fix not yet sent

    static void start(Context c) {
        Intent i = new Intent(c, LocationService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
        } catch (Exception ignored) { /* not allowed right now; the app restarts it when opened */ }
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, LocationService.class));
    }

    static boolean hasFine(Context c) {
        return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!Store.active(this) || !hasFine(this)) { stopSelf(); return START_NOT_STICKY; }
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(1, notification());
            }
        } catch (Exception e) {      // e.g. started from the background without permission
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!running) {
            running = true;
            lm = (LocationManager) getSystemService(LOCATION_SERVICE);
            try {
                if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER))
                    lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 30_000, 0, this, Looper.getMainLooper());
                if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER))
                    lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 30_000, 0, this, Looper.getMainLooper());
            } catch (SecurityException ignored) { }
            lastSentAt = Store.lastSentAt(this);
            handler.postDelayed(heartbeat, HEARTBEAT_MS);
            net.execute(this::flush);
        }
        return START_STICKY;
    }

    private final Runnable heartbeat = new Runnable() {
        @Override public void run() {
            if (!running) return;
            Location l = best;
            if (l == null && lm != null) {
                try {
                    Location g = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                    Location n = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                    l = newer(g, n);
                } catch (SecurityException ignored) { }
            }
            if (l != null && System.currentTimeMillis() - lastSentAt >= HEARTBEAT_MS
                    && (lastSentLoc == null || l.getTime() > lastSentLoc.getTime())) {
                send(l);
            }
            handler.postDelayed(this, HEARTBEAT_MS);
        }
    };

    private static Location newer(Location a, Location b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.getTime() >= b.getTime() ? a : b;
    }

    @Override
    public void onLocationChanged(Location l) {
        if (l.hasAccuracy() && l.getAccuracy() > MAX_ACCURACY_M) {
            if (best == null) best = l;          // better than nothing for the heartbeat
            return;
        }
        best = l;
        long now = System.currentTimeMillis();
        float moved = lastSentLoc == null ? Float.MAX_VALUE : lastSentLoc.distanceTo(l);
        if (now - lastSentAt >= SEND_EVERY_MS || moved >= SEND_IF_MOVED_M) send(l);
    }

    @Override public void onStatusChanged(String p, int s, Bundle e) { }
    @Override public void onProviderEnabled(String p) { }
    @Override public void onProviderDisabled(String p) { }

    private void send(Location l) {
        lastSentLoc = l;
        lastSentAt = System.currentTimeMillis();
        best = null;
        final JSONObject ping = new JSONObject();
        try {
            ping.put("lat", l.getLatitude());
            ping.put("lng", l.getLongitude());
            if (l.hasAccuracy()) ping.put("accuracy", (double) l.getAccuracy());
            if (l.hasAltitude()) ping.put("altitude", l.getAltitude());
            if (l.hasSpeed()) ping.put("speed", (double) l.getSpeed());
            if (l.hasBearing()) ping.put("heading", (double) l.getBearing());
            int b = battery();
            if (b >= 0) ping.put("battery", b);
            ping.put("ts", iso(l.getTime()));
        } catch (Exception ignored) { }
        net.execute(() -> {
            int code = post("/location/ping", ping.toString());
            if (code >= 200 && code < 300) {
                Store.setLastSentAt(this, System.currentTimeMillis());
                flush();
            } else if (!handleAuth(code)) {
                Store.enqueue(this, ping);
            }
        });
    }

    /** Send queued pings in batches of 500. Runs on the network thread. */
    private void flush() {
        while (true) {
            JSONArray q = Store.queue(this);
            if (q.length() == 0) return;
            JSONArray part = new JSONArray();
            for (int i = 0; i < Math.min(500, q.length()); i++) part.put(q.opt(i));
            JSONObject body = new JSONObject();
            try { body.put("pings", part); } catch (Exception ignored) { }
            int code = post("/location/batch", body.toString());
            if (code >= 200 && code < 300) {
                Store.dropQueued(this, part.length());
            } else {
                if (code == 409) Store.dropQueued(this, q.length());
                handleAuth(code);
                return;
            }
        }
    }

    /** 401 = logged out / password changed, 409 = location notice not accepted: stop sharing. */
    private boolean handleAuth(int code) {
        if (code == 401 || code == 403) {
            Store.clearSession(this);
            handler.post(this::stopSelf);
            return true;
        }
        if (code == 409) {
            handler.post(this::stopSelf);
            return true;
        }
        return false;
    }

    private int post(String path, String json) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(Store.apiBase(this) + path).openConnection();
            c.setConnectTimeout(20_000);
            c.setReadTimeout(20_000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Authorization", "Bearer " + Store.token(this));
            try (OutputStream o = c.getOutputStream()) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
            return c.getResponseCode();
        } catch (Exception e) {
            return -1;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private int battery() {
        try {
            BatteryManager bm = (BatteryManager) getSystemService(BATTERY_SERVICE);
            return bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
        } catch (Exception e) { return -1; }
    }

    private static String iso(long t) {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date(t));
    }

    /**
     * Android requires a notification while an app uses location in the background
     * (without it the system stops the service). Kept as quiet as Android allows:
     * minimum importance = no status-bar icon, folded at the bottom of the shade,
     * hidden on the lock screen, no sound, no "location sharing" wording.
     */
    private Notification notification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            // Channel importance can't be lowered after creation, so v1.0-1.4's channel is replaced.
            if (nm.getNotificationChannel("tracking") != null) nm.deleteNotificationChannel("tracking");
            if (nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "App running", NotificationManager.IMPORTANCE_MIN);
                ch.setShowBadge(false);
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setLockscreenVisibility(Notification.VISIBILITY_SECRET);
                nm.createNotificationChannel(ch);
            }
        }
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat_pin)
                .setContentTitle("CitSpray OMS")
                .setOngoing(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_SECRET)
                .setPriority(Notification.PRIORITY_MIN)
                .setCategory(Notification.CATEGORY_SERVICE)
                .setContentIntent(open);
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_DEFERRED);
        return b.build();
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacksAndMessages(null);
        if (lm != null) {
            try { lm.removeUpdates(this); } catch (Exception ignored) { }
        }
        net.shutdown();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
