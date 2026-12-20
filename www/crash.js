/* Open Earth — crash report.
   Keeps a small note of what the app was doing (every few seconds) and of any errors. If Open Earth closed
   without going to the background first, the next start shows what was happening, so the cause can be fixed.
   The Android app also passes on its own crash details (window.__openEarthNativeReport). Nothing is sent anywhere. */
(function () {
    'use strict';
    var KEY = 'Open_Earth_Session', ERR = 'Open_Earth_Errors', NAT = 'Open_Earth_NativeReport';
    var get = function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
    var put = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or off */ } };
    var started = Date.now();
    var previous = get(KEY, null);

    // errors from the page
    var errors = [];
    var keep = function (text) {
        errors.push(new Date().toISOString().slice(11, 19) + ' ' + String(text).slice(0, 300));
        if (errors.length > 8) { errors.shift(); }
        put(ERR, errors);
    };
    window.addEventListener('error', function (e) { keep((e.message || 'error') + (e.filename ? ' @ ' + e.filename.split('/').pop() + ':' + e.lineno : '')); });
    window.addEventListener('unhandledrejection', function (e) { keep('promise: ' + (e.reason && (e.reason.message || e.reason) || 'rejected')); });
    var lastErrors = get(ERR, []);
    put(ERR, []);

    // what the app is doing, every 3 seconds
    var note = function (clean) {
        var A = window.Open_Earth_App, O = window.Sozin_Open_Earth, v = null;
        try { if (A && A.isReady()) { v = A.view(); } } catch (e) { /* not ready */ }
        var mem = performance && performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null;
        put(KEY, {
            clean: clean, at: Date.now(), ran: Math.round((Date.now() - started) / 1000),
            view: v ? [+v.lat.toFixed(4), +v.lon.toFixed(4), Math.round(v.h)] : null,
            cells: O ? O.cells.size : null, groves: O ? O.groves.size : null, mb: mem,
            graphics: A && A.graphics ? A.graphics() : '', google: A && A.isGoogle ? A.isGoogle() : false,
            version: window.Updater ? Updater.versionText() : '', screen: innerWidth + 'x' + innerHeight + ' @' + devicePixelRatio
        });
    };
    note(false);
    setInterval(function () { if (document.visibilityState === 'visible') { note(false); } }, 3000);
    document.addEventListener('visibilitychange', function () { note(document.visibilityState !== 'visible'); });
    window.addEventListener('pagehide', function () { note(true); });

    // ---------- the report window ----------
    var build = function (nativeText) {
        var p = previous || {};
        var lines = [];
        if (nativeText) { lines.push(nativeText); }
        if (previous && !previous.clean) {
            lines.push('Last note: ' + new Date(p.at).toLocaleString() + ', after ' + p.ran + ' s');
            lines.push('Place: ' + (p.view ? p.view[0] + ', ' + p.view[1] + ', camera ' + p.view[2] + ' m' : 'not loaded yet'));
            lines.push('Buildings: ' + p.cells + ' areas, trees: ' + p.groves + ' areas, memory: ' + (p.mb == null ? '?' : p.mb + ' MB'));
            lines.push('Graphics: ' + p.graphics + (p.google ? ', Google 3D on' : '') + ', screen ' + p.screen);
            lines.push('Version: ' + p.version);
        }
        if (lastErrors.length) { lines.push('Errors:'); lastErrors.forEach(function (e) { lines.push('  ' + e); }); }
        return lines.join('\n');
    };
    var shown = false;
    var show = function (text) {
        if (shown) { return; }
        shown = true;
        var wrap = document.createElement('div');
        wrap.className = 'Update';
        wrap.innerHTML = '<div class="Update_Box" role="dialog" aria-label="Crash report"><div class="Update_Head"><span class="Update_Title">Open Earth closed unexpectedly</span></div>'
            + '<p class="Update_Text">Here is what was happening. Take a screenshot of this window and send it to get it fixed.</p>'
            + '<pre class="Crash_Text"></pre><div class="Update_Row"><button class="Crash_Copy">Copy</button><button class="Update_Now Crash_Close">Close</button></div></div>';
        wrap.querySelector('.Crash_Text').textContent = text;
        wrap.querySelector('.Crash_Close').onclick = function () { wrap.remove(); put(NAT, null); };
        wrap.querySelector('.Crash_Copy').onclick = function () {
            var b = this;
            (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { b.textContent = 'Copied'; }, function () { b.textContent = 'Could not copy'; });
        };
        document.body.appendChild(wrap);
    };
    // called by the Android app with its own crash details; kept across a reload
    window.__openEarthNativeReport = function (text) { var full = build(text); put(NAT, full); show(full); };
    var saved = get(NAT, null);
    if (saved) { setTimeout(function () { show(saved); }, 1500); }
    else if (previous && !previous.clean) { setTimeout(function () { if (!shown) { put(NAT, null); } show(build('')); }, 1500); }
})();
