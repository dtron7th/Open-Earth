/* Open Earth — updates, like Barn IDE and the Snippet Tool.
   GitHub builds every push. In the app from Google Play, the update window asks Google Play for the
   newer version and installs it in the app. A copy installed another way (an APK from GitHub)
   checks this repo's latest GitHub release instead and downloads that APK. In a web browser there
   is nothing to update (reload the page). Checks run every start. */
var Updater = (function () {
    'use strict';
    var REPO = 'dtron7th/Open-Earth';
    var Cap = window.Capacitor;
    var native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
    var plugin = function (name) {
        try { return native ? (Cap.registerPlugin ? Cap.registerPlugin(name) : (Cap.Plugins && Cap.Plugins[name]) || null) : null; } catch (e) { return null; }
    };
    var Play = plugin('AppUpdate');
    var AppInfo = plugin('App');
    var current = { version: 'web', build: 0 };
    var offer = null;
    var $ = function (s) { return document.querySelector(s); };
    var win = $('.Update'), text = $('.Update_Text'), bar = $('.Update_Bar'), notes = $('.Update_Notes'), now = $('.Update_Now'), later = $('.Update_Later');
    var note = function (t) { var n = $('[data-note="update"]'); if (n) { n.textContent = t; } };

    var info = function () {
        if (!native || !AppInfo) { return Promise.resolve(current); }
        return Promise.resolve().then(function () { return AppInfo.getInfo(); }).then(function (i) {
            if (i && +i.build) { current = { version: i.version || current.version, build: +i.build }; }
            return current;
        }).catch(function () { return current; });
    };
    var versionText = function () { return native ? current.version + (current.build ? ' (build ' + current.build + ')' : '') + ' \u00b7 Android app' : 'web copy'; };
    var showVersion = function () { var v = $('[data-version]'); if (v) { v.textContent = versionText(); } };

    /* ---------- the update window ---------- */
    var badge = function (on) {
        var g = $('.Activity_Button[data-panel="Settings"]');
        if (!g) { return; }
        var b = g.querySelector('.Badge');
        if (on && offer) { if (!b) { b = document.createElement('b'); b.className = 'Badge'; b.textContent = '1'; g.appendChild(b); } g.title = 'Update available \u2014 Settings'; }
        else if (b) { b.remove(); g.title = 'Settings'; }
    };
    var open = function (o) {
        offer = o;
        $('.Update_Title').textContent = o.title || 'Update available';
        text.textContent = o.text;
        notes.hidden = !o.notes;
        if (o.notes) { notes.querySelector('div').textContent = o.notes; }
        bar.hidden = true; now.disabled = false; later.disabled = false; later.textContent = 'Later';
        now.textContent = o.action || 'Update now';
        win.hidden = false;
        badge(false);
    };
    var say = function (t) { text.textContent = t; };
    var progress = function (pct) { bar.hidden = false; bar.firstElementChild.style.width = Math.max(0, Math.min(100, pct)) + '%'; };

    /* ---------- one update file ----------
       The APK is downloaded by the app itself (ApkUpdate plugin) into Downloads as ONE file, OpenEarth-update.apk.
       Each update deletes the last one first, so there are no more "(1)", "(2)", "(3)" copies. */
    var ApkUpdate = native && Cap.registerPlugin ? Cap.registerPlugin('ApkUpdate') : null;
    var UPDATE_FILE = 'OpenEarth-update.apk';
    var fromBrowser = function (o) { // older way, only if the app's own download can't start
        say('Downloading Open Earth ' + o.version + ' from GitHub. When it finishes, tap the download to install it \u2014 your saved views stay.');
        later.disabled = false; later.textContent = 'Close';
        location.href = o.url;
    };
    var oneFile = function (o) {
        if (o.browser) { fromBrowser(o); return; }
        if (o.ready) { // already downloaded: open Downloads, where the one file sits
            ApkUpdate.openDownloads().catch(function () {});
            say('Tap ' + UPDATE_FILE + ' in Downloads to install Open Earth ' + o.version + ' \u2014 your saved views stay.');
            now.disabled = false; later.disabled = false; later.textContent = 'Close';
            return;
        }
        
        if (!ApkUpdate) { fromBrowser(o); return; }
        ApkUpdate.download({ url: o.url, fileName: UPDATE_FILE, title: 'Open Earth ' + o.version }).then(function () {
            say('Downloading Open Earth ' + o.version + '\u2026'); progress(0);
            later.disabled = false; later.textContent = 'Hide';
            var t = setInterval(function () {
                ApkUpdate.status().then(function (s) {
                    if (s.total > 0) { progress(100 * s.bytes / s.total); }
                    if (s.state === 'done') {
                        clearInterval(t); progress(100); o.ready = true;
                        say('Open Earth ' + o.version + ' is downloaded as ' + UPDATE_FILE + ' (it replaces the last update file). Tap Install, then tap that file \u2014 your saved views stay.');
                        now.textContent = 'Install'; now.disabled = false; later.textContent = 'Close';
                    } else if (s.state === 'failed' || s.state === 'none') {
                        clearInterval(t);
                        say('The download did not finish. Check the internet connection and try again.');
                        now.textContent = 'Try again'; now.disabled = false; later.disabled = false;
                    }
                }).catch(function () { clearInterval(t); });
            }, 700);
        }).catch(function (e) {
            // show why, instead of quietly making another browser copy
            say('The app could not download the update itself (' + (e && (e.message || e.code) || e) + '). Tap "Download in browser" to get it the old way.');
            o.browser = true; now.textContent = 'Download in browser'; now.disabled = false; later.disabled = false;
        });
    };
    later.addEventListener('click', function () { win.hidden = true; badge(true); });
    now.addEventListener('click', function () {
        var o = offer;
        if (!o) { return; }
        now.disabled = later.disabled = true;
        var failed = function (e) { say('The update could not start: ' + (e && e.message || e) + '. Try again later.'); later.disabled = false; };
        if (o.source === 'play') {
            if (o.info.immediateUpdateAllowed) {
                win.hidden = true; // Google Play shows its own install screen, then restarts Open Earth
                Play.performImmediateUpdate().then(function (r) { if (r && r.code !== 0) { open(o); } }).catch(function () { open(o); });
            } else if (o.info.flexibleUpdateAllowed) {
                say('Downloading the update\u2026'); progress(0);
                Play.addListener('onFlexibleUpdateStateChange', function (st) {
                    if (st.totalBytesToDownload) { progress(100 * st.bytesDownloaded / st.totalBytesToDownload); }
                    if (st.installStatus === 11) { say('Installing\u2026 Open Earth will restart.'); Play.completeFlexibleUpdate(); }
                    if (st.installStatus === 5 || st.installStatus === 6) { say('The update did not finish. Try again later.'); later.disabled = false; }
                });
                Play.startFlexibleUpdate().catch(failed);
            } else { Play.openAppStore(); win.hidden = true; }
        } else if (o.source === 'github') {
            oneFile(o);
        }
    });

    /* ---------- checks ---------- */
    var fromGitHub = function (byHand) {
        return fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' }).then(function (r) {
            if (r.status === 404) { if (byHand) { note('No Open Earth release on GitHub yet.'); } return false; }
            if (!r.ok) { throw new Error('GitHub ' + r.status); }
            return r.json().then(function (rel) {
                // the release name has the form "Open Earth <version> (<versionCode>)"
                var code = +((/\((\d+)\)/.exec(rel.name || '') || [])[1] || 0);
                var apk = (rel.assets || []).filter(function (a) { return /\.apk$/i.test(a.name); })[0];
                if (!apk || code <= current.build) { if (byHand) { note('Open Earth is up to date (' + current.version + ').'); } return false; }
                var version = (/(\d+\.\d+\.\d+)/.exec(rel.name || '') || [])[1] || rel.tag_name;
                note('Open Earth ' + version + ' is ready.');
                open({ source: 'github', version: version, url: apk.browser_download_url, notes: (rel.body || '').trim().slice(0, 1200),
                    text: 'Open Earth ' + version + ' is ready. You have ' + current.version + '. Update now?' });
                return true;
            });
        });
    };
    var check = function (byHand) {
        if (byHand) { note('Checking for updates\u2026'); }
        if (!native) { if (byHand) { note('This is the web copy: reload the page for the newest version. The tablet app updates itself.'); } return Promise.resolve(false); }
        return info().then(function () {
            showVersion();
            // Google Play only updates copies it installed itself. A copy installed from an APK (GitHub)
            // gets "no update" from Google Play, so it checks this repo's GitHub releases instead.
            if (window.__openEarthInstaller !== 'com.android.vending' || !Play) { return fromGitHub(byHand); }
            return Promise.resolve().then(function () { return Play.getAppUpdateInfo(); }).then(function (i) {
                if (i.currentVersionName) { current.version = i.currentVersionName; }
                if (i.updateAvailability === 2) {
                    note('A new version is ready.');
                    open({ source: 'play', info: i, text: 'Open Earth ' + (i.availableVersionName || 'build ' + i.availableVersionCode) + ' is ready. You have ' + current.version + '. Update now?' });
                    return true;
                }
                if (byHand) { note('Open Earth is up to date (' + current.version + ').'); }
                return false;
            }, function () {
                return fromGitHub(byHand);
            });
        }).catch(function (e) { if (byHand) { note('Could not check for updates: ' + (e && e.message || e)); } return false; });
    };

    var init = function () {
        var c = $('[data-do="check-update"]');
        if (c) { c.addEventListener('click', function () { if (offer && win.hidden) { open(offer); } else { check(true); } }); }
        info().then(showVersion);
        if (native && AppInfo) {
            // Android back button: close the open window or panel first, otherwise send Open Earth to the background
            try { AppInfo.addListener('backButton', function () {
                if (!win.hidden) { win.hidden = true; return; }
                if (window.__openEarthBack && window.__openEarthBack()) { return; }
                AppInfo.minimizeApp();
            }); } catch (e) { /* back button stays Android's own */ }
        }
        setTimeout(function () { check(false); }, 4000); // every start, like the Snippet Tool
    };
    return { init: init, check: check, versionText: versionText, native: native, REPO: REPO };
})();
Updater.init();
