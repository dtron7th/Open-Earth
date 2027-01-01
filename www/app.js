/* Open Earth for tablets: the app shell (panels, command bar, status bar).
   The Earth itself is open-earth.js; this file only talks to it through window.Open_Earth_App. */
(function () {
    'use strict';
    // mouse wheel button anywhere in the app: no browser autoscroll, middle-click paste or "open in new window".
    // Navigation code still gets the pointer events (they come before these).
    document.addEventListener('mousedown', function (e) { if (e.button === 1) { e.preventDefault(); } }, true);
    document.addEventListener('auxclick', function (e) { if (e.button === 1) { e.preventDefault(); } }, true);
    var $ = function (s, root) { return (root || document).querySelector(s); };
    var $$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };
    var E = function () { return window.Open_Earth_App; };
    var store = {
        get: function (k, d) { try { var v = localStorage.getItem('Open_Earth_App_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
        set: function (k, v) { try { localStorage.setItem('Open_Earth_App_' + k, JSON.stringify(v)); } catch (e) { /* storage is off */ } }
    };
    var icon = {
        pin: '<svg viewBox="0 0 24 24"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>',
        clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>',
        search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.5" y2="16.5"/></svg>',
        run: '<svg viewBox="0 0 24 24"><polyline points="9 6 15 12 9 18"/></svg>',
        scan: '<svg viewBox="0 0 24 24"><rect x="8" y="9" width="3" height="7"/><rect x="13" y="6" width="3" height="10"/><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/></svg>',
        x: '<svg viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>'
    };
    var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

    // ================= panels and pages =================
    var side = $('.Side'), agent = $('.Agent');
    var narrow = function () { return window.innerWidth <= 1000; };
    var openPanel = function (name) {
        var already = !side.hidden && store.get('panel') === name;
        $$('.Activity_Button[data-panel]').forEach(function (b) { b.classList.toggle('On', b.dataset.panel === name && !already); });
        $$('.Panel').forEach(function (p) { p.classList.toggle('On', p.dataset.panel === name); });
        side.hidden = already; // pressing the open panel's button again closes it, like VS Code
        if (!side.hidden && narrow()) { toggleAgent(false); } // on a narrow screen only one panel floats at a time
        store.set('panel', name); store.set('side', !side.hidden);
        if (!side.hidden && name === 'Scans') { fillScans(); fillTiles(); }
        if (!side.hidden && name === 'Settings') { keyNote(); }
        $('[data-toggle="side"]').classList.toggle('On', !side.hidden);
    };
    var showSide = function (name) { side.hidden = true; openPanel(name); };
    var toggleAgent = function (on) {
        agent.hidden = on === undefined ? !agent.hidden : !on;
        if (!agent.hidden && narrow() && !side.hidden) { side.hidden = true; store.set('side', false); $$('.Activity_Button[data-panel]').forEach(function (b) { b.classList.remove('On'); }); $('[data-toggle="side"]').classList.remove('On'); }
        store.set('agent', !agent.hidden);
        $('.Bar_Title [data-toggle="agent"]').classList.toggle('On', !agent.hidden);
    };
    window.Open_Earth_Shell = { showPanel: function (name) { showSide(name); }, showRight: function () { if (agent.hidden) { toggleAgent(true); } } }; // fields.js opens Properties when a field is picked
    var showPage = function (name) {
        $$('.Activity_Button[data-page]').forEach(function (b) { b.classList.toggle('On', b.dataset.page === name); });
        $('.Open_Earth_Tab_World').classList.toggle('Open_Earth_Tab_Active', name === 'World');
        $$('.Page').forEach(function (p) { p.classList.toggle('Open_Earth_Tab_Active', p.dataset.page === name); });
    };
    $$('.Activity_Button[data-panel]').forEach(function (b) { b.addEventListener('click', function () { openPanel(b.dataset.panel); }); });
    $$('.Activity_Button[data-page]').forEach(function (b) { b.addEventListener('click', function () { showPage(b.dataset.page); }); });
    $$('[data-toggle="agent"]').forEach(function (b) { b.addEventListener('click', function () { toggleAgent(); }); });
    $('[data-toggle="side"]').addEventListener('click', function () {
        if (side.hidden) { showSide(store.get('panel', 'Places')); } else { side.hidden = true; store.set('side', false); $$('.Activity_Button[data-panel]').forEach(function (b) { b.classList.remove('On'); }); this.classList.remove('On'); }
    });
    // on a narrow screen a floating panel closes when the map is touched
    $('.Open_Earth_Globe').addEventListener('pointerdown', function () {
        if (window.innerWidth <= 1000 && !side.hidden) { side.hidden = true; store.set('side', false); $$('.Activity_Button[data-panel]').forEach(function (b) { b.classList.remove('On'); }); $('[data-toggle="side"]').classList.remove('On'); }
    });

    // ================= layers =================
    var layers = store.get('layers', { buildings: true, trees: true, labels: true, borders: true });
    $$('[data-layer]').forEach(function (box) {
        var name = box.dataset.layer;
        box.checked = name === 'heights' ? layers.heights === true : layers[name] !== false; // the height map starts switched off
        box.addEventListener('change', function () { layers[name] = box.checked; store.set('layers', layers); if (E()) { E().layer(name, box.checked); } });
    });
    var setLayer = function (name, on) { var box = $('[data-layer="' + name + '"]'); box.checked = on; box.dispatchEvent(new Event('change')); };
    // ---- height map: its legend shows while it is on, with the heights that black and white stand for ----
    var heightsBox = $('.Heights'), strength = $('[data-heights-strength]');
    var heightsShown = function () { heightsBox.hidden = !$('[data-layer="heights"]').checked; };
    var setStrength = function (v) { strength.value = v; $('[data-heights="strength"]').textContent = v + '%'; if (E()) { E().heightsStrength(v / 100); } };
    $('[data-layer="heights"]').addEventListener('change', heightsShown);
    strength.addEventListener('input', function () { setStrength(+strength.value); store.set('heights', +strength.value); });
    document.addEventListener('Open_Earth_Heights', function (e) { ['low', 'high'].forEach(function (k) { $('[data-heights="' + k + '"]').textContent = e.detail[k].toLocaleString('en-US') + ' m'; }); });
    heightsShown();
    setStrength(store.get('heights', 85));
    var cityButtons = function () {
        var e = E(), has = !!(e && (e.canGoogle ? e.canGoogle() : e.hasGoogle())), google = !!(e && (e.isGoogle() || e.googleComing()));
        if (!e || !e.isReady()) { // still starting: show what is about to open
            var keys = window.OPEN_EARTH_KEYS || {}, last = null;
            try { last = localStorage.getItem('Open_Earth_City'); } catch (x) { /* storage is off */ }
            has = !!(keys.google || keys.ion); google = has && last !== 'scan';
        }
        $('[data-city="scan"]').classList.toggle('On', !google);
        $('[data-city="google"]').classList.toggle('On', google);
        $('[data-city="google"]').disabled = !has;
        $('[data-note="google"]').hidden = has;
        modeSoon();
    };
    $('[data-city="scan"]').addEventListener('click', function () { if (E()) { E().google(false); } });
    $('[data-city="google"]').addEventListener('click', function () { if (E()) { E().google(true); } });
    document.addEventListener('Open_Earth_View', cityButtons);

    // ================= places =================
    var saved = store.get('saved', []), recent = store.get('recent', []);
    var FAMOUS = [
        { name: 'Williamsport scan city', sub: 'Downtown, rebuilt from laser scan', view: { lon: -77.0045, lat: 41.2405, h: 900, heading: 0, pitch: -90 } },
        { name: 'New York City', search: 'New York City' },
        { name: 'San Francisco', search: 'San Francisco' },
        { name: 'London', search: 'London' },
        { name: 'Paris', search: 'Paris' },
        { name: 'Tokyo', search: 'Tokyo' },
        { name: 'Grand Canyon', search: 'Grand Canyon' },
        { name: 'Mount Everest', search: '27.9881, 86.9250' }
    ];
    var go = function (item) {
        showPage('World');
        if (!E()) { return; }
        if (item.view) { E().goToView(item.view); } else if (item.box) { E().flyToBox.apply(null, item.box); } else { E().search(item.search); }
        if (window.innerWidth <= 1000) { side.hidden = true; $$('.Activity_Button[data-panel]').forEach(function (b) { b.classList.remove('On'); }); }
    };
    var row = function (item, sym, remove) {
        var b = document.createElement('div');
        b.className = 'Row'; b.setAttribute('role', 'button');
        b.innerHTML = sym + '<span class="Row_Text"><span class="Row_Name">' + esc(item.name) + '</span>' + (item.sub ? '<span class="Row_Sub">' + esc(item.sub) + '</span>' : '') + '</span>' + (remove ? '<span class="Row_X" role="button" aria-label="Remove">' + icon.x + '</span>' : '');
        b.addEventListener('click', function (e) {
            if (remove && e.target.closest('.Row_X')) { remove(); return; }
            go(item);
        });
        return b;
    };
    var fillList = function (name, items, sym, removeFrom, empty) {
        var list = $('[data-list="' + name + '"]');
        list.innerHTML = '';
        if (!items.length) { list.innerHTML = '<p class="Empty_Line">' + empty + '</p>'; return; }
        items.forEach(function (item, i) {
            list.appendChild(row(item, sym, removeFrom ? function () { removeFrom.splice(i, 1); store.set(name, removeFrom); fillPlaces(); } : null));
        });
    };
    var fillPlaces = function () {
        fillList('saved', saved, icon.pin, saved, 'No saved views yet');
        fillList('recent', recent.map(function (t) { return { name: t, search: t }; }), icon.clock, recent, 'Nothing searched yet');
        fillList('famous', FAMOUS, icon.pin, null, '');
    };
    var saveView = function () {
        if (!E() || !E().isReady()) { return; }
        var v = E().view(), name = (window.prompt('Name for this view', 'View ' + (saved.length + 1)) || '').trim();
        if (!name) { return; }
        saved.unshift({ name: name, sub: v.lat.toFixed(4) + '\u00b0, ' + v.lon.toFixed(4) + '\u00b0', view: v });
        store.set('saved', saved); fillPlaces();
    };
    var addRecent = function (text) {
        recent = [text].concat(recent.filter(function (t) { return t.toLowerCase() !== text.toLowerCase(); })).slice(0, 8);
        store.set('recent', recent); fillPlaces();
    };
    $('[data-do="save-view"]').addEventListener('click', saveView);
    fillPlaces();

    // ================= scan cities =================
    var scanList = null;
    var fillScans = function () {
        var list = $('[data-list="scans"]');
        var draw = function () {
            list.innerHTML = '';
            if (!scanList.length) { list.innerHTML = '<p class="Empty_Line">No scan cities in this app yet</p>'; return; }
            scanList.forEach(function (s) {
                var b = s.box, km = function (d, lat) { return (d * 111.32 * (lat ? 1 : Math.cos((b[1] + b[3]) / 2 * Math.PI / 180))).toFixed(1); };
                list.appendChild(row({ name: s.place, sub: km(b[2] - b[0]) + ' \u00d7 ' + km(b[3] - b[1], 1) + ' km', box: b }, icon.scan));
            });
        };
        if (scanList) { draw(); return; }
        fetch('open-earth-scans/index.json').then(function (r) { return r.json(); }).then(function (j) { scanList = j.scans || []; draw(); })
            .catch(function () { list.innerHTML = '<p class="Empty_Line">The scan list could not be read</p>'; });
    };
    // ================= your own 3D Tiles scans =================
    var fillTiles = function () {
        var list = $('[data-list="tiles"]'), e = E();
        list.innerHTML = '';
        var items = e && e.tilesList ? e.tilesList() : [];
        if (!items.length) { list.innerHTML = '<p class="Empty_Line">No 3D Tiles scans yet</p>'; return; }
        items.forEach(function (t) {
            var r = row({ name: t.name, sub: t.failed ? 'Did not load - check the link' : t.ready ? '3D Tiles' : 'Loading...' }, icon.scan, function () { E().removeTiles(t.i); fillTiles(); });
            r.addEventListener('click', function (ev) { if (ev.target.closest('.Row_X')) { return; } ev.stopImmediatePropagation(); showPage('World'); E().flyToTiles(t.i); }, true);
            list.appendChild(r);
        });
    };
    $('[data-do="add-tiles"]').addEventListener('click', function () {
        var input = $('.Tiles_Input'), url = input.value.trim(), b = this;
        if (!url || !E()) { return; }
        b.disabled = true; b.textContent = 'Loading...';
        E().addTiles(url).then(function () { input.value = ''; fillTiles(); }, function () { alert('That 3D Tiles link did not load. It must be a tileset.json the tablet can reach, or a Cesium ion asset number your token can open.'); })
            .then(function () { b.disabled = false; b.textContent = 'Add scan'; });
    });
    document.addEventListener('Open_Earth_Ready', function () { setTimeout(fillTiles, 4000); });
    var inScan = function (v) {
        return (scanList || []).some(function (s) { var b = s.box; return v.lon >= b[0] && v.lon <= b[2] && v.lat >= b[1] && v.lat <= b[3] && v.h < 6000; });
    };

    // ================= settings =================
    var keyNote = function () {
        var e = E();
        if (!$('[data-note="key"]')) { return; }
        $('[data-note="key"]').textContent = e && e.hasKey() ? 'A token is saved on this tablet.' : 'No token saved: the Earth uses free open data.';
    };
    $$('.Open_Earth_Key_Use, .Open_Earth_Key_Clear').forEach(function (b) { b.addEventListener('click', function () { setTimeout(keyNote, 50); setTimeout(cityButtons, 50); }); });
    $('[data-do="reset-layout"]').addEventListener('click', function () {
        ['panel', 'side', 'agent', 'layers', 'heights'].forEach(function (k) { try { localStorage.removeItem('Open_Earth_App_' + k); } catch (e) { /* storage is off */ } });
        ['Open_Earth_City', 'Open_Earth_Buildings'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) { /* storage is off */ } }); // back to Google 3D and Detailed
        location.reload();
    });

    // ================= UI scale (like Barn IDE and Edge CAD) =================
    // The whole interface is zoomed in percent with CSS zoom. The 3D Earth gets the opposite zoom so it keeps
    // drawing at the screen's full sharpness and its mouse / touch positions stay exact.
    var scaleRange = $('[data-scale-range]'), scaleInput = $('[data-scale-input]');
    var uiScale = function () { var v = parseInt(store.get('uiScale', 100), 10); return v >= 50 && v <= 200 ? v : 100; };
    var applyScale = function () {
        var p = uiScale(), z = p / 100, root = document.documentElement.style, globe = $('.Open_Earth_Globe');
        root.zoom = z === 1 ? '' : String(z);
        root.setProperty('--z', String(z));
        if (globe) { globe.style.zoom = z === 1 ? '' : String(1 / z); }
        if (scaleRange) { scaleRange.value = p; }
        if (scaleInput && document.activeElement !== scaleInput) { scaleInput.value = p; }
        try { window.dispatchEvent(new Event('resize')); } catch (e) { /* old browser */ }
        var e = E(); if (e && e.isReady && e.isReady() && window.Sozin_Open_Earth && window.Sozin_Open_Earth.scene) { window.Sozin_Open_Earth.scene.requestRender(); }
    };
    var setScale = function (v) {
        v = Math.max(50, Math.min(200, Math.round((+v || 100) / 5) * 5));
        store.set('uiScale', v); applyScale();
    };
    applyScale();
    if (scaleRange) {
        scaleRange.addEventListener('input', function () { scaleInput.value = scaleRange.value; });
        scaleRange.addEventListener('change', function () { setScale(scaleRange.value); });
    }
    if (scaleInput) {
        scaleInput.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { scaleInput.blur(); } });
        scaleInput.addEventListener('change', function () { var v = parseInt(scaleInput.value, 10); if (v >= 50 && v <= 200) { setScale(v); } else { scaleInput.value = uiScale(); } });
        scaleInput.addEventListener('blur', function () { scaleInput.value = uiScale(); });
    }
    $$('[data-scale-step]').forEach(function (b) { b.addEventListener('click', function () { setScale(uiScale() + parseInt(b.dataset.scaleStep, 10)); }); });
    $$('[data-scale-reset]').forEach(function (b) { b.addEventListener('click', function () { setScale(100); }); });
    // Ctrl + / Ctrl - / Ctrl 0, like Barn IDE and Edge CAD (before the Earth's own + / - zoom keys)
    window.addEventListener('keydown', function (e) {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) { return; }
        var step = e.key === '=' || e.key === '+' ? 10 : e.key === '-' || e.key === '_' ? -10 : e.key === '0' ? 0 : null;
        if (step === null) { return; }
        e.preventDefault(); e.stopImmediatePropagation();
        setScale(step ? uiScale() + step : 100);
    }, true);

    // ================= command bar =================
    var input = $('.Command input'), listBox = $('.Command_List'), items = [], picked = 0;
    var commands = function () {
        var e = E(), list = [
            { name: 'Go to space', run: function () { e.space(); } },
            { name: 'North up', hint: 'N', run: function () { e.north(); } },
            { name: 'Switch 2D / 3D', hint: 'O', run: function () { e.flat3d(); } },
            { name: 'Look straight down (2D)', hint: 'U', run: function () { e.down(); } },
            { name: window.Open_Earth_Fields.isOn() ? 'Stop picking fields' : 'Pick a field', run: function () { window.Open_Earth_Fields.toggle(); } },
            { name: 'My location', hint: 'Ctrl I', run: function () { e.locate(); } },
            { name: 'Save this view', run: saveView },
            { name: (layers.buildings ? 'Hide' : 'Show') + ' 3D buildings', run: function () { setLayer('buildings', !layers.buildings); } },
            { name: (layers.trees ? 'Hide' : 'Show') + ' 3D trees', run: function () { setLayer('trees', !layers.trees); } },
            { name: (layers.labels ? 'Hide' : 'Show') + ' place names', run: function () { setLayer('labels', !layers.labels); } },
            { name: (layers.borders ? 'Hide' : 'Show') + ' borders', run: function () { setLayer('borders', !layers.borders); } },
            { name: (layers.heights ? 'Hide' : 'Show') + ' height map', run: function () { setLayer('heights', !layers.heights); } },
            { name: 'Open places', run: function () { showSide('Places'); } },
            { name: 'Open layers', run: function () { showSide('Layers'); } },
            { name: 'Open scan cities', run: function () { showSide('Scans'); } },
            { name: 'Undo', hint: 'Ctrl Z', run: function () { window.Open_Earth_History.undo(); } },
            { name: 'Redo', hint: 'Ctrl Y', run: function () { window.Open_Earth_History.redo(); } },
            { name: 'Clear selected area', run: function () { window.Open_Earth_Clear.area(); } },
            { name: 'Clear building in selected area', run: function () { window.Open_Earth_Clear.building(); } },
            { name: 'Get estimated price for property', run: function () { window.Open_Earth_Price.get(); } },
            { name: 'Buy area', run: function () { window.Open_Earth_Buy.open(); } },
            { name: 'Project report', run: function () { window.Open_Earth_Costs.report(); } },
            { name: 'Open estimated price', run: function () { showSide('Price'); } },
            { name: 'Ask AI, or build with AI', run: function () { window.Open_Earth_Chat.focus(); } },
            { name: 'AI usage', run: function () { window.Open_Earth_AI.open(); } },
            { name: 'Open controls', run: function () { showSide('Controls'); } },
            { name: 'Open settings', run: function () { showSide('Settings'); } },
            { name: 'Increase UI scale (' + uiScale() + '%)', hint: 'Ctrl +', run: function () { setScale(uiScale() + 10); } },
            { name: 'Decrease UI scale (' + uiScale() + '%)', hint: 'Ctrl -', run: function () { setScale(uiScale() - 10); } },
            { name: 'Reset UI scale to 100%', hint: 'Ctrl 0', run: function () { setScale(100); } },
            { name: (agent.hidden ? 'Show' : 'Hide') + ' Properties and AI panel', run: function () { toggleAgent(); } }
        ];
        if (e && e.hasGoogle()) { list.unshift({ name: e.isGoogle() ? 'Show scan city' : 'Show Google 3D', run: function () { e.google(!e.isGoogle()); } }); }
        return list;
    };
    var draw = function () {
        var q = input.value.trim(), cmd = q.charAt(0) === '>', word = (cmd ? q.slice(1) : q).trim().toLowerCase();
        var match = function (t) { return !word || t.toLowerCase().indexOf(word) >= 0; };
        items = [];
        if (q && !cmd) { items.push({ name: 'Search for "' + q + '"', sym: icon.search, search: q }); }
        saved.forEach(function (s) { if (!cmd && q && match(s.name)) { items.push({ name: s.name, sym: icon.pin, hint: 'Saved', place: s }); } });
        if (!cmd && !q) { recent.slice(0, 4).forEach(function (t) { items.push({ name: t, sym: icon.clock, hint: 'Recent', search: t }); }); }
        if (E()) { commands().forEach(function (c) { if (match(c.name) && (cmd || !q || word.length > 1)) { items.push({ name: c.name, sym: icon.run, hint: c.hint, run: c.run }); } }); }
        items = items.slice(0, 12);
        picked = 0;
        listBox.innerHTML = '';
        items.forEach(function (it, i) {
            var b = document.createElement('button');
            b.className = 'Command_Item' + (i === 0 ? ' Picked' : '');
            b.innerHTML = it.sym + '<span>' + esc(it.name) + '</span>' + (it.hint ? '<span class="Command_Hint">' + esc(it.hint) + '</span>' : '');
            b.addEventListener('pointerdown', function (e) { e.preventDefault(); }); // keep the input focused
            b.addEventListener('click', function () { runItem(it); });
            listBox.appendChild(b);
        });
        listBox.hidden = !items.length;
    };
    var closeList = function () { listBox.hidden = true; };
    var runItem = function (it) {
        closeList(); input.blur();
        if (it.search) { addRecent(it.search); input.value = it.search; go({ search: it.search }); return; }
        input.value = '';
        if (it.place) { go(it.place); return; }
        if (it.run) { showPage('World'); it.run(); }
    };
    var pick = function (i) {
        picked = (i + items.length) % items.length;
        $$('.Command_Item', listBox).forEach(function (b, k) { b.classList.toggle('Picked', k === picked); if (k === picked) { b.scrollIntoView({ block: 'nearest' }); } });
    };
    input.addEventListener('focus', draw);
    input.addEventListener('input', draw);
    input.addEventListener('blur', function () { setTimeout(closeList, 120); });
    // this listener runs before the engine's own: Enter on a plain search is left to the engine
    input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (items.length) { e.preventDefault(); pick(picked + (e.key === 'ArrowDown' ? 1 : -1)); } return; }
        if (e.key === 'Escape') { closeList(); input.blur(); return; }
        if (e.key !== 'Enter') { return; }
        var it = items[picked];
        if (!it) { return; }
        if (it.search && it.search === input.value.trim()) { addRecent(it.search); closeList(); showPage('World'); return; } // the engine flies there
        e.stopImmediatePropagation(); e.preventDefault();
        runItem(it);
    });
    document.addEventListener('keydown', function (e) {
        var typing = /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName);
        if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'k')) { e.preventDefault(); input.focus(); input.select(); return; }
        if (!typing && e.key === '?') { showSide('Controls'); }
    }, true);

    // ================= status bar =================
    var modeBox = $('[data-status="mode"]'), fpsBox = $('[data-status="fps"]'), netBox = $('[data-status="net"]');
    var modeTimer = null;
    var mode = function () {
        var e = E();
        if (!e || !e.isReady()) { modeBox.textContent = 'Loading'; return; }
        modeBox.textContent = e.isGoogle() ? 'Google 3D' : e.tiles3d && e.tiles3d() ? '3D Tiles' : lookMode() === 'detailed' && inScan(e.view()) ? 'Scan city' : 'Open data';
    };
    var modeSoon = function () { clearTimeout(modeTimer); modeTimer = setTimeout(mode, 150); };
    // green dot = the internet answers, red dot = it does not. Being on Wi-Fi is not enough, so a tiny test page is asked every 30 seconds
    var netTimer = null, netRun = 0;
    var netShow = function (on) {
        netBox.lastElementChild.textContent = on ? 'Online' : 'Offline'; netBox.classList.toggle('Off', !on);
        netBox.title = on ? 'Open Earth is connected to the internet' : 'No internet connection. Tap to check again';
    };
    var net = function () {
        clearTimeout(netTimer); netTimer = setTimeout(net, 30000);
        if (!navigator.onLine) { netRun++; netShow(false); return; }
        if (document.hidden) { return; }
        var mine = ++netRun, stop = new AbortController(), late = setTimeout(function () { stop.abort(); }, 8000);
        fetch('https://www.gstatic.com/generate_204', { mode: 'no-cors', cache: 'no-store', signal: stop.signal }).then(function () { return true; }, function () { return false; })
            .then(function (on) { clearTimeout(late); if (mine === netRun) { netShow(on); if (!on) { clearTimeout(netTimer); netTimer = setTimeout(net, 5000); } } });
    };
    window.addEventListener('online', net); window.addEventListener('offline', net); netShow(navigator.onLine); net();
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { net(); } });
    netBox.addEventListener('click', function () { net(); this.blur(); });
    document.addEventListener('Open_Earth_Ready', function () {
        var e = E();
        Object.keys(layers).forEach(function (k) { if (layers[k] === false) { e.layer(k, false); } });
        setStrength(+strength.value);
        if (layers.heights === true) { e.layer('heights', true); }
        setInterval(function () { var f = e.fps(); fpsBox.textContent = f ? f + ' fps' : 'idle'; mode(); }, 1000);
        if (!scanList) { fetch('open-earth-scans/index.json').then(function (r) { return r.json(); }).then(function (j) { scanList = j.scans || []; }).catch(function () { scanList = []; }); }
        cityButtons(); mode();
    });

    // ================= Android back button (used by updater.js) =================
    window.__openEarthBack = function () {
        if (window.Open_Earth_AI.close() || window.Open_Earth_Buy.close()) { return true; }
        if (window.Open_Earth_Blueprint.close() || window.Open_Earth_Project.close()) { return true; }
        if (window.Open_Earth_Fields.closeMenu()) { return true; }
        if (!listBox.hidden) { closeList(); input.blur(); return true; }
        if (!agent.hidden) { toggleAgent(false); return true; }
        if (!side.hidden) { side.hidden = true; store.set('side', false); $$('.Activity_Button[data-panel]').forEach(function (b) { b.classList.remove('On'); }); $('[data-toggle="side"]').classList.remove('On'); return true; }
        if (!$('.Open_Earth_Tab_World').classList.contains('Open_Earth_Tab_Active')) { showPage('World'); return true; }
        return false;
    };

    // ================= building look (Layers) =================
    var lookMode = function () { try { return localStorage.getItem('Open_Earth_Buildings') === 'gray' ? 'gray' : 'detailed'; } catch (e) { return 'detailed'; } };
    $$('[data-look]').forEach(function (b) {
        b.classList.toggle('On', b.dataset.look === lookMode());
        b.addEventListener('click', function () { if (b.dataset.look !== lookMode() && E()) { E().buildings(b.dataset.look); } });
    });

    // ================= graphics and crash recovery =================
    var graphicsMode = function () { try { return localStorage.getItem('Open_Earth_Graphics') || 'full'; } catch (e) { return 'full'; } };
    $$('[data-graphics]').forEach(function (b) {
        b.classList.toggle('On', b.dataset.graphics === graphicsMode());
        b.addEventListener('click', function () { if (b.dataset.graphics !== graphicsMode() && E()) { E().graphics(b.dataset.graphics); } });
    });
    // called by the Android app after the page had to be restarted (the graphics ran out of memory)
    window.__openEarthCrashed = function () {
        try { sessionStorage.setItem('Open_Earth_Restarted', '1'); } catch (e) { /* storage is off */ }
        if (graphicsMode() !== 'lite') { try { localStorage.setItem('Open_Earth_Graphics', 'lite'); } catch (e) { /* storage is off */ } location.reload(); return; }
        restartNote();
    };
    var restartNote = function () {
        var flag = false;
        try { flag = sessionStorage.getItem('Open_Earth_Restarted') === '1'; sessionStorage.removeItem('Open_Earth_Restarted'); } catch (e) { /* storage is off */ }
        if (!flag) { return; }
        var m = $('.Open_Earth_Message');
        setTimeout(function () {
            m.textContent = 'Open Earth restarted after running out of graphics memory. It now uses Lite graphics (Settings).';
            m.classList.add('Open_Earth_Message_Shown');
            setTimeout(function () { m.classList.remove('Open_Earth_Message_Shown'); }, 9000);
        }, 4000);
    };
    restartNote();

    // ================= start =================
    showPage('World');
    if (store.get('side', !narrow())) { showSide(store.get('panel', 'Places')); }
    if (store.get('agent', false) && !(narrow() && !side.hidden)) { toggleAgent(true); }
    cityButtons();
})();
