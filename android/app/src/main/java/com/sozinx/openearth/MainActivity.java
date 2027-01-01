package com.sozinx.openearth;

import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.KeyEvent;
import android.view.InputDevice;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    private static final String PREFS = "open_earth";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // crash report: if the app itself crashes, keep the error so the next start can show it
        final Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                java.io.StringWriter w = new java.io.StringWriter();
                error.printStackTrace(new java.io.PrintWriter(w));
                String text = w.toString();
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("crash", text.length() > 3000 ? text.substring(0, 3000) : text).commit();
            } catch (Throwable ignored) { }
            if (before != null) { before.uncaughtException(thread, error); }
        });
        // one update file in Downloads instead of a new copy every update (see ApkUpdatePlugin)
        registerPlugin(ApkUpdatePlugin.class);
        // pictures copied in another app, for the AI chat
        registerPlugin(ClipImagePlugin.class);
        // blueprints go to Xuan CAD
        registerPlugin(XuanCadPlugin.class);
        super.onCreate(savedInstanceState);
        fullScreen();

        WebView wv = bridge.getWebView();
        // Android's system font size would otherwise blow up the app's text
        wv.getSettings().setTextZoom(100);
        wv.getSettings().setSupportZoom(false);

        bridge.addWebViewListener(new WebViewListener() {
            // The 3D Earth uses a lot of graphics memory. If Android stops the web page because of it,
            // the default is to close the whole app ("keeps crashing"). Instead, note it and start the app again;
            // the page then switches to Lite graphics.
            @Override
            public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                Log.w("OpenEarth", "web page stopped (crash: " + detail.didCrash() + "), restarting");
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("restarted", true)
                    .putString("gone", "The map page was stopped by Android (" + (detail.didCrash() ? "it crashed" : "Android needed the memory") + ", priority " + detail.rendererPriorityAtExit() + ")").commit();
                recreate();
                return true;
            }

            @Override
            public void onPageLoaded(WebView webView) {
                // tell the update window where Open Earth was installed from (Google Play, or an APK from GitHub)
                webView.evaluateJavascript("window.__openEarthInstaller='" + installer() + "'", null);
                SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
                String report = (p.getString("gone", "") + "\n" + p.getString("crash", "")).trim();
                if (!report.isEmpty()) {
                    p.edit().remove("gone").remove("crash").apply();
                    webView.evaluateJavascript("window.__openEarthNativeReport && window.__openEarthNativeReport(" + org.json.JSONObject.quote(report) + ")", null);
                }
                if (p.getBoolean("restarted", false)) {
                    p.edit().putBoolean("restarted", false).apply();
                    webView.evaluateJavascript("window.__openEarthCrashed && window.__openEarthCrashed()", null);
                }
            }
        });
    }

    private String installer() {
        try {
            String who;
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                who = getPackageManager().getInstallSourceInfo(getPackageName()).getInstallingPackageName();
            } else {
                who = getPackageManager().getInstallerPackageName(getPackageName());
            }
            return who == null ? "" : who.replaceAll("[^A-Za-z0-9._]", "");
        } catch (Throwable e) {
            return "";
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) { fullScreen(); }
    }

    // the Earth fills the whole screen; swipe in from an edge to see the system bars for a moment
    private void fullScreen() {
        try {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            View root = getWindow().getDecorView();
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), root);
            bars.hide(WindowInsetsCompat.Type.systemBars());
            bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } catch (Throwable ignored) {
            // keep the system bars
        }
    }

    // ================= mouse middle button (wheel click) =================
    // Pressing the wheel on a mouse is used for navigation (pan / orbit). Android can also turn a wheel click
    // that the page did not "use up" into a system key (Back or Menu), which closed or hid the app, and a
    // bad input event must never take the whole app down. So: remember when the middle button is pressed,
    // swallow the system keys Android makes from it, and catch anything that goes wrong while handing
    // mouse events to the page.
    private long middleAt = 0;
    private boolean middleDown = false;

    private void noteMiddle(MotionEvent e) {
        if (e == null) return;
        try {
            boolean pressed = (e.getButtonState() & MotionEvent.BUTTON_TERTIARY) != 0;
            if (android.os.Build.VERSION.SDK_INT >= 23 && e.getActionButton() == MotionEvent.BUTTON_TERTIARY) pressed = true;
            if (pressed) middleAt = SystemClock.uptimeMillis();
            int a = e.getActionMasked();
            if (pressed && (a == MotionEvent.ACTION_DOWN || a == MotionEvent.ACTION_BUTTON_PRESS || a == MotionEvent.ACTION_MOVE)) middleDown = true;
            if (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL
                || (a == MotionEvent.ACTION_BUTTON_RELEASE && (e.getButtonState() & MotionEvent.BUTTON_TERTIARY) == 0)) {
                if (middleDown) middleAt = SystemClock.uptimeMillis();
                middleDown = false;
            }
        } catch (Throwable ignored) { }
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent e) {
        noteMiddle(e);
        try {
            return super.dispatchTouchEvent(e);
        } catch (Throwable t) {
            Log.w("MiddleMouse", "touch/mouse event failed", t);
            return true;
        }
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        noteMiddle(e);
        try {
            return super.dispatchGenericMotionEvent(e);
        } catch (Throwable t) {
            Log.w("MiddleMouse", "mouse event failed", t);
            return true;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        // Esc key: give it to the page (close a menu, cancel a command...) and stop there. Android otherwise
        // turns an Esc the page didn't use into Back, and Back hides the app.
        if (k == KeyEvent.KEYCODE_ESCAPE) {
            try { super.dispatchKeyEvent(e); } catch (Throwable ignored) { }
            return true;
        }
        // a Back that Android made up from another key (Esc on some keyboards) is not a real Back press
        if (k == KeyEvent.KEYCODE_BACK && (e.getFlags() & KeyEvent.FLAG_FALLBACK) != 0) return true;
        if (k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_MENU || k == KeyEvent.KEYCODE_APP_SWITCH) {
            boolean fromMouse = (e.getSource() & InputDevice.SOURCE_MOUSE) == InputDevice.SOURCE_MOUSE;
            boolean byWheel = middleDown || SystemClock.uptimeMillis() - middleAt < 600;
            // a wheel click is navigation, not Back / Menu (a real Back key or gesture still works)
            if (byWheel || (fromMouse && k != KeyEvent.KEYCODE_BACK)) return true;
        }
        return super.dispatchKeyEvent(e);
    }
}
