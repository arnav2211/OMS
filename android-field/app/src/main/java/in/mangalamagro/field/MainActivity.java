package in.mangalamagro.field;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * The OMS field sales app in a WebView, plus the native location service.
 * The web app calls window.MangalamNative.startTracking(token, apiBase) after
 * the location notice is accepted and stopTracking() on sign-out.
 */
public class MainActivity extends Activity {
    static final String HOME = "https://oms.mangalamagro.in/";
    static final String HOST = "oms.mangalamagro.in";

    private static final int REQ_FINE = 1, REQ_BG = 2, REQ_NOTIF = 3, REQ_FILE = 10, REQ_CAM = 11;
    private PermissionRequest pendingCam;      // page camera (packing QuickCamera) waiting for Android permission
    private Runnable afterCam;                 // file chooser waiting for Android permission

    private WebView web;
    private volatile String currentHost = HOST;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private boolean gated;            // blocked until the app is updated
    private Button updateBtn;
    private TextView updateStatus;
    private JSONObject updateInfo;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        setContentView(web);
        fitSystemBars();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString() + " MangalamField/1.0");
        CookieManager.getInstance().setAcceptCookie(true);

        web.addJavascriptInterface(new Bridge(), "MangalamNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, ua, cd, mime, len) -> openOutside(Uri.parse(url)));

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(HOME);

        // Already logged in from before: make sure sharing is running.
        if (Store.active(this) && LocationService.hasFine(this)) LocationService.start(this);
        JSONObject known = Updater.known(this);
        if (known != null) showUpdateGate(known);
        else ensureSetup();            // first open: ask for everything right away
    }

    /**
     * Android 15+ draws apps under the status bar and keyboard (edge-to-edge).
     * Pad the content so the OMS header sits below the status bar and the
     * keyboard doesn't cover the field being typed in. White bars, dark icons.
     */
    private void fitSystemBars() {
        View root = findViewById(android.R.id.content);
        getWindow().getDecorView().setBackgroundColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                c.setSystemBarsAppearance(light, light);
            }
        } else if (Build.VERSION.SDK_INT >= 23) {
            getWindow().setStatusBarColor(Color.WHITE);
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }
        if (Build.VERSION.SDK_INT < 35) return;          // older Android keeps content out of the bars itself
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsets.CONSUMED;
        });
        root.requestApplyInsets();
    }

    // ---------- forced update ----------
    private void checkForUpdate() {
        new Thread(() -> {
            JSONObject need = Updater.check(this);
            if (need != null) runOnUiThread(() -> showUpdateGate(need));
        }).start();
    }

    private void showUpdateGate(JSONObject info) {
        updateInfo = info;
        if (gated) return;
        gated = true;
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(pad, pad, pad, pad);
        box.setBackgroundColor(Color.WHITE);
        TextView title = new TextView(this);
        title.setText("Update required");
        title.setTextSize(24);
        title.setTextColor(Color.parseColor("#065F46"));
        title.setGravity(Gravity.CENTER);
        TextView body = new TextView(this);
        String notes = info.optString("notes", "");
        body.setText("A new version of CitSpray OMS (" + info.optString("versionName", "") + ") is ready. "
                + "Update to keep using the app." + (notes.isEmpty() ? "" : "\n\nWhat's new: " + notes)
                + "\n\nThis phone has version " + Updater.installedName(this) + "."
                + "\nLocation sharing keeps running during the update.");
        body.setTextSize(16);
        body.setTextColor(Color.DKGRAY);
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, pad / 2, 0, pad);
        updateBtn = new Button(this);
        updateBtn.setText("Update now");
        updateBtn.setOnClickListener(v -> startUpdate());
        updateStatus = new TextView(this);
        updateStatus.setGravity(Gravity.CENTER);
        updateStatus.setPadding(0, pad / 2, 0, 0);
        updateStatus.setTextColor(Color.GRAY);
        box.addView(title);
        box.addView(body);
        box.addView(updateBtn);
        box.addView(updateStatus);
        setContentView(box);           // the WebView stays alive behind it; tracking keeps running
    }

    private void startUpdate() {
        if (updateInfo == null) return;
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            new AlertDialog.Builder(this).setTitle("Allow updates")
                    .setMessage("On the next screen turn ON \"Allow from this source\", then come back and tap Update now.")
                    .setPositiveButton("Open settings", (d, w) -> startSafe(new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))))
                    .show();
            return;
        }
        updateBtn.setEnabled(false);
        updateStatus.setText("Downloading…");
        final JSONObject info = updateInfo;
        new Thread(() -> {
            try {
                Updater.downloadAndInstall(this, info, pct -> runOnUiThread(() ->
                        updateStatus.setText(pct >= 0 ? "Downloading… " + pct + "%" : "Downloading…")));
                runOnUiThread(() -> updateStatus.setText("Installing… tap Update when Android asks."));
                // If the install screen is dismissed, let him try again.
                updateBtn.postDelayed(() -> updateBtn.setEnabled(true), 8000);
            } catch (Exception e) {
                runOnUiThread(() -> {
                    updateStatus.setText("Could not download the update: " + e.getMessage() + ". Check internet and try again.");
                    updateBtn.setEnabled(true);
                });
            }
        }).start();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.getBooleanExtra("update_failed", false) && updateBtn != null) {
            updateBtn.setEnabled(true);
            updateStatus.setText("Update did not finish. Tap Update now to try again.");
        }
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }

    @Override
    public void onBackPressed() {
        if (gated || !web.canGoBack()) moveTaskToBack(true); else web.goBack();   // keep running, don't close
    }

    // ---------- the bridge the web app talks to ----------
    private class Bridge {
        private boolean ours() { return HOST.equals(currentHost); }

        @JavascriptInterface
        public void startTracking(String token, String apiBase) {
            if (!ours() || token == null || token.isEmpty() || apiBase == null || !apiBase.startsWith("https://")) return;
            Store.setSession(MainActivity.this, token, apiBase);
            runOnUiThread(MainActivity.this::ensureSetup);
        }

        @JavascriptInterface
        public void stopTracking() {
            if (!ours()) return;
            Store.clearSession(MainActivity.this);
            LocationService.stop(MainActivity.this);
        }

        @JavascriptInterface
        public void fixPermissions() {
            if (!ours()) return;
            runOnUiThread(MainActivity.this::fixLocation);
        }

        @JavascriptInterface
        public String status() {
            JSONObject o = new JSONObject();
            try {
                o.put("running", LocationService.running);
                o.put("permission", permissionState());
                long t = Store.lastSentAt(MainActivity.this);
                if (t > 0) o.put("lastSentAt", t);
                o.put("queued", Store.queue(MainActivity.this).length());
                o.put("version", Updater.installedName(MainActivity.this));
            } catch (Exception ignored) { }
            return o.toString();
        }

        /** A file the web app built in the page (blob:), e.g. an invoice PDF. */
        @JavascriptInterface
        public void saveFile(String base64, String name, String mime) {
            if (!ours()) return;
            runOnUiThread(() -> saveDownload(base64, name, mime));
        }
    }

    private String permissionState() {
        if (!LocationService.hasFine(this)) return "denied";
        LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        boolean on = lm != null && (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
        if (!on) return "gps_off";
        if (Build.VERSION.SDK_INT >= 29 && checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                != PackageManager.PERMISSION_GRANTED) return "foreground";
        return "ok";
    }

    // ---------- one-time setup: every permission from one button ----------
    // Shown at first open (before login) and whenever a required permission is
    // missing. "Allow all" walks through each system screen back to back; Android
    // itself does not allow granting them all in a single popup.
    private boolean setupShown, chaining, pendingStep;
    private final java.util.Set<String> triedThisRound = new java.util.HashSet<>();
    private LinearLayout setupRows;
    private TextView setupStatus;

    private boolean locOk() { return LocationService.hasFine(this); }
    private boolean bgOk() {
        return Build.VERSION.SDK_INT < 29 || checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }
    private boolean notifOk() {
        return Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }
    private boolean installOk() { return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls(); }
    private boolean batteryOk() {
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        return pm == null || pm.isIgnoringBatteryOptimizations(getPackageName());
    }
    /** Required to use the app. Notifications and battery are asked too but don't block. */
    private boolean setupDone() { return locOk() && bgOk() && installOk(); }

    private void ensureSetup() {
        if (gated) return;
        if (setupDone()) {
            if (setupShown) {
                setupShown = false;
                chaining = false;
                setContentView(web);
            }
            if (Store.active(this)) LocationService.start(this);
            return;
        }
        if (!setupShown) showSetup(); else renderSetup();
    }

    private void showSetup() {
        setupShown = true;
        float dp = getResources().getDisplayMetrics().density;
        int pad = (int) (24 * dp);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setPadding(pad, pad, pad, pad);
        box.setBackgroundColor(Color.WHITE);
        TextView title = new TextView(this);
        title.setText("Set up CitSpray OMS");
        title.setTextSize(24);
        title.setTextColor(Color.parseColor("#065F46"));
        TextView body = new TextView(this);
        body.setText("This is a company phone. Allow these once and the app will share location "
                + "and update itself without asking again.");
        body.setTextSize(15);
        body.setTextColor(Color.DKGRAY);
        body.setPadding(0, pad / 3, 0, pad / 2);
        setupRows = new LinearLayout(this);
        setupRows.setOrientation(LinearLayout.VERTICAL);
        Button all = new Button(this);
        all.setText("Allow all");
        all.setOnClickListener(v -> {
            triedThisRound.clear();
            chaining = true;
            nextSetupStep();
        });
        setupStatus = new TextView(this);
        setupStatus.setTextColor(Color.GRAY);
        setupStatus.setPadding(0, pad / 3, 0, 0);
        box.addView(title);
        box.addView(body);
        box.addView(setupRows);
        box.addView(all);
        box.addView(setupStatus);
        setContentView(box);
        renderSetup();
    }

    private void renderSetup() {
        if (setupRows == null) return;
        setupRows.removeAllViews();
        addSetupRow("Location: Allow all the time", locOk() && bgOk(), "loc");
        addSetupRow("Install app updates", installOk(), "install");
        addSetupRow("Notifications", notifOk(), "notif");
        addSetupRow("Battery: no restrictions", batteryOk(), "battery");
    }

    private void addSetupRow(String label, boolean ok, String key) {
        float dp = getResources().getDisplayMetrics().density;
        TextView t = new TextView(this);
        t.setText((ok ? "\u2713  " : "\u25CB  ") + label + (ok ? "" : "   (tap to allow)"));
        t.setTextSize(16);
        t.setTextColor(ok ? Color.parseColor("#059669") : Color.parseColor("#B45309"));
        t.setPadding(0, (int) (10 * dp), 0, (int) (10 * dp));
        if (!ok) t.setOnClickListener(v -> openSetupItem(key));
        setupRows.addView(t);
    }

    /** One item by hand (after it was refused): its own settings screen. */
    private void openSetupItem(String key) {
        chaining = false;
        pendingStep = true;
        switch (key) {
            case "install":
                Toast.makeText(this, "Turn ON \"Allow from this source\", then go back.", Toast.LENGTH_LONG).show();
                startSafe(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
                break;
            case "battery":
                startSafe(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
                break;
            default:   // location / notifications
                openAppSettings(key.equals("loc")
                        ? "Permissions > Location > \"Allow all the time\", then go back."
                        : "Notifications > turn on, then go back.");
        }
    }

    private void nextSetupStep() {
        if (!setupShown) return;
        renderSetup();
        String step = (!locOk() || !notifOk()) && !triedThisRound.contains("basic") ? "basic"
                : !bgOk() && locOk() ? "bg"
                : !batteryOk() ? "battery"
                : !installOk() ? "install" : null;
        if (step == null || triedThisRound.contains(step)) {
            chaining = false;
            if (!setupDone()) setupStatus.setText("Some are still off. Tap each one above to allow it.");
            ensureSetup();
            return;
        }
        triedThisRound.add(step);
        pendingStep = true;
        switch (step) {
            case "basic": {
                List<String> p = new ArrayList<>();
                if (!locOk()) { p.add(Manifest.permission.ACCESS_FINE_LOCATION); p.add(Manifest.permission.ACCESS_COARSE_LOCATION); }
                if (!notifOk()) p.add(Manifest.permission.POST_NOTIFICATIONS);
                requestPermissions(p.toArray(new String[0]), REQ_FINE);
                break;
            }
            case "bg":
                Toast.makeText(this, "Choose \"Allow all the time\", then go back.", Toast.LENGTH_LONG).show();
                requestPermissions(new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, REQ_BG);
                break;
            case "battery":
                startSafe(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
                break;
            default:
                Toast.makeText(this, "Turn ON \"Allow from this source\", then go back.", Toast.LENGTH_LONG).show();
                startSafe(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
        }
    }

    /** A permission popup or settings screen closed: show the result, go on to the next one. */
    private void setupStepReturned() {
        if (!pendingStep) return;
        pendingStep = false;
        web.post(() -> {
            renderSetup();
            if (chaining) nextSetupStep(); else ensureSetup();
        });
    }

    /** From the web app's "Fix now" button. */
    private void fixLocation() {
        if (!setupDone()) {
            if (!setupShown) showSetup();
            triedThisRound.clear();
            chaining = true;
            nextSetupStep();
        } else if ("gps_off".equals(permissionState())) {
            startSafe(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
        } else {
            LocationService.start(this);
        }
    }

    private void openAppSettings(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_LONG).show();
        startSafe(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code == REQ_CAM) {
            if (pendingCam != null) {
                if (hasCam()) pendingCam.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else { pendingCam.deny(); Toast.makeText(this, "Camera permission is needed to take photos", Toast.LENGTH_LONG).show(); }
                pendingCam = null;
            }
            if (afterCam != null) { Runnable r = afterCam; afterCam = null; r.run(); }
            return;
        }
        setupStepReturned();
    }

    @Override
    protected void onResume() {
        super.onResume();
        checkForUpdate();
        if (pendingStep) setupStepReturned(); else ensureSetup();
    }

    // ---------- WebView plumbing ----------
    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if ("https".equals(u.getScheme()) && HOST.equals(u.getHost())) return false;
            openOutside(u);
            return true;
        }

        @Override
        public void doUpdateVisitedHistory(WebView v, String url, boolean reload) {
            currentHost = Uri.parse(url).getHost();
        }

        @Override
        public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
            currentHost = Uri.parse(url).getHost();
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            // Files the page builds itself (blob: links with download=...) go to Downloads.
            v.evaluateJavascript("(function(){if(window.__mfDl)return;window.__mfDl=1;"
                    + "var rv=URL.revokeObjectURL;URL.revokeObjectURL=function(u){setTimeout(function(){rv.call(URL,u)},60000)};"
                    + "document.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('a'):null;"
                    + "if(!a||!a.href||a.href.indexOf('blob:')!==0)return;e.preventDefault();"
                    + "var name=a.getAttribute('download')||'file';fetch(a.href).then(function(r){return r.blob()}).then(function(b){"
                    + "var fr=new FileReader();fr.onload=function(){var s=String(fr.result);"
                    + "MangalamNative.saveFile(s.substring(s.indexOf(',')+1),name,b.type||'application/octet-stream')};fr.readAsDataURL(b)})},true);"
                    + "})();", null);
        }
    }

    private boolean hasCam() {
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private String[] camPerms() {
        List<String> p = new ArrayList<>();
        if (!hasCam()) p.add(Manifest.permission.CAMERA);
        if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED)
            p.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        return p.toArray(new String[0]);
    }

    private class Chrome extends WebChromeClient {
        /** getUserMedia: the packing in-page camera (QuickCamera). Without this the WebView refuses the
         *  camera and the page falls back to the file picker (packing team, 24 Dec 2026). */
        @Override
        public void onPermissionRequest(PermissionRequest req) {
            boolean video = false;
            for (String r : req.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) video = true;
            if (!video || !HOST.equals(req.getOrigin().getHost())) { req.deny(); return; }
            if (hasCam()) { req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}); return; }
            if (pendingCam != null) pendingCam.deny();
            pendingCam = req;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest req) {
            if (pendingCam == req) pendingCam = null;
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
            cb.invoke(origin, HOST.equals(Uri.parse(origin).getHost()) && LocationService.hasFine(MainActivity.this), false);
        }

        /** window.open(...): PDFs, WhatsApp links etc. open in the right app. */
        @Override
        public boolean onCreateWindow(WebView v, boolean dialog, boolean gesture, Message msg) {
            WebView tmp = new WebView(MainActivity.this);
            tmp.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView t, WebResourceRequest r) {
                    openOutside(r.getUrl());
                    t.destroy();
                    return true;
                }
            });
            ((WebView.WebViewTransport) msg.obj).setWebView(tmp);
            msg.sendToTarget();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = cb;
            boolean wantsImg = false;
            for (String t : params.getAcceptTypes()) if (t == null || t.isEmpty() || t.startsWith("image")) wantsImg = true;
            String[] need = wantsImg ? camPerms() : new String[0];
            if (need.length > 0) {
                afterCam = () -> { if (!openChooser(params) && fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; } };
                requestPermissions(need, REQ_CAM);
                return true;
            }
            return openChooser(params);
        }
    }

    private boolean openChooser(WebChromeClient.FileChooserParams params) {
        {
            Intent pick = params.createIntent();
            if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            List<Intent> extra = new ArrayList<>();
            cameraUri = null;
            boolean images = false;
            for (String t : params.getAcceptTypes()) if (t == null || t.isEmpty() || t.startsWith("image")) images = true;
            if (images && hasCam()) {
                try {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Images.Media.DISPLAY_NAME, "photo_" + System.currentTimeMillis() + ".jpg");
                    cv.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv);
                    Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                    cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                    cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    extra.add(cam);
                } catch (Exception ignored) { cameraUri = null; }
            }
            // capture="environment" on the page = the Camera button: open the camera straight away
            // (packing team, 24 Dec 2026: the camera button was opening the file manager)
            if (images && params.isCaptureEnabled() && !extra.isEmpty()) {
                try {
                    startActivityForResult(extra.get(0), REQ_FILE);
                    return true;
                } catch (ActivityNotFoundException ignored) { /* no camera app: fall back to the chooser */ }
            }
            Intent chooser = Intent.createChooser(pick, "Add photo");
            if (!extra.isEmpty()) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, extra.toArray(new Intent[0]));
            try {
                startActivityForResult(chooser, REQ_FILE);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQ_FILE || fileCallback == null) return;
        Uri[] out = null;
        if (result == RESULT_OK) {
            if (data != null && data.getClipData() != null) {
                out = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < out.length; i++) out[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data != null && data.getData() != null) {
                out = new Uri[]{data.getData()};
            } else if (cameraUri != null) {
                out = new Uri[]{cameraUri};
            }
        } else if (cameraUri != null) {
            try { getContentResolver().delete(cameraUri, null, null); } catch (Exception ignored) { }
        }
        fileCallback.onReceiveValue(out);
        fileCallback = null;
    }

    private void saveDownload(String base64, String name, String mime) {
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT < 29) {
                Toast.makeText(this, "Downloads need Android 10 or newer on this app.", Toast.LENGTH_LONG).show();
                return;
            }
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
            cv.put(MediaStore.Downloads.MIME_TYPE, mime);
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) throw new IllegalStateException("no uri");
            try (OutputStream o = getContentResolver().openOutputStream(uri)) { o.write(bytes); }
            Toast.makeText(this, "Saved to Downloads: " + name, Toast.LENGTH_SHORT).show();
            Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startSafe(view);
        } catch (Exception e) {
            Toast.makeText(this, "Could not save the file", Toast.LENGTH_SHORT).show();
        }
    }

    private void openOutside(Uri u) {
        startSafe(new Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    private void startSafe(Intent i) {
        try { startActivity(i); } catch (Exception e) {
            Toast.makeText(this, "No app found to open this", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) { web.removeJavascriptInterface("MangalamNative"); web.destroy(); }
        super.onDestroy();
    }
}
