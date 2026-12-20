package com.sozinx.openearth;

import android.content.SharedPreferences;
import android.os.Bundle;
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
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("restarted", true).apply();
                recreate();
                return true;
            }

            @Override
            public void onPageLoaded(WebView webView) {
                // tell the update window where Open Earth was installed from (Google Play, or an APK from GitHub)
                webView.evaluateJavascript("window.__openEarthInstaller='" + installer() + "'", null);
                SharedPreferences p = getSharedPreferences(PREFS, MODE_PRIVATE);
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
}
