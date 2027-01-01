/* Open Earth - the Buy button on the map, and the buy history in the Estimated price tab.
   The Buy button opens a small window: type the ID of an area, the AI estimates what it costs (price.js), then Buy area or Close.
   Buying unlocks Clear selected area and Clear building in selected area (clear.js) for that land. It is a purchase inside Open Earth only:
   no money is charged. What was bought is kept on this tablet with its outline, so land added to an area later still has to be bought. */
(function () {
    'use strict';
    var NAME = 'Open_Earth_Bought', F = window.Open_Earth_Fields, AI = window.Open_Earth_AI, el = AI.el;
    var button = document.querySelector('.Open_Earth_Buy_Button'), back = document.querySelector('.Buy');
    var list = [], ctl = null, O = null, C = null; // list: newest first, always replaced, never changed in place; ctl: the price search that is running
    var price = function () { return window.Open_Earth_Price; };
    var shape = function (rings) { return F.measure({ rings: rings }); };
    try { (JSON.parse(localStorage.getItem(NAME) || '[]') || []).forEach(function (b) { if (b && b.price && b.land) { b.shapes = b.land.map(shape); list.push(b); } }); } catch (e) { list = []; }
    var changed = function (edit) {
        window.Open_Earth_History.note('buy', edit);
        try { localStorage.setItem(NAME, JSON.stringify(list.map(function (b) { var o = Object.assign({}, b); delete o.shapes; return o; }))); } catch (e) { /* storage is full or off */ }
        F.keep(); document.dispatchEvent(new CustomEvent('Open_Earth_Bought')); // clear.js and price.js look again
    };

    // ================= what is bought =================
    var bought = function (f) { // at least 90% of this field lies in land that was bought
        var all = 0, mine = 0, b = f.box, near = [];
        list.forEach(function (o) { o.shapes.forEach(function (s) { if (s.box[0] < b[2] && s.box[2] > b[0] && s.box[1] < b[3] && s.box[3] > b[1]) { near.push(s); } }); });
        if (!near.length) { return false; }
        for (var i = 0; i < 20; i++) { for (var j = 0; j < 20; j++) {
            var x = b[0] + (b[2] - b[0]) * (i + 0.5) / 20, y = b[1] + (b[3] - b[1]) * (j + 0.5) / 20;
            if (F.inside(f, x, y)) { all++; if (near.some(function (s) { return F.inside(s, x, y); })) { mine++; } }
        } }
        return all > 0 && mine / all >= 0.9;
    };
    var owns = function (fields) { return fields.length > 0 && fields.every(bought); };

    // ================= the money sound: a cash register, made here so no sound file is needed =================
    var sound = null;
    var ring = function () {
        try {
            sound = sound || new (window.AudioContext || window.webkitAudioContext)(); sound.resume();
            var t = sound.currentTime + 0.02, out = sound.createGain(); out.gain.value = 0.35; out.connect(sound.destination);
            var tone = function (at, hz, loud, long) {
                var o = sound.createOscillator(), g = sound.createGain(); o.frequency.value = hz; o.connect(g); g.connect(out);
                g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(loud, at + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, at + long); o.start(at); o.stop(at + long + 0.02);
            };
            var click = function (at, long, hz, loud) { // the keys and the drawer
                var n = Math.ceil(sound.sampleRate * long), b = sound.createBuffer(1, n, sound.sampleRate), d = b.getChannelData(0), s = sound.createBufferSource(), q = sound.createBiquadFilter(), g = sound.createGain();
                for (var i = 0; i < n; i++) { d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
                q.type = 'bandpass'; q.frequency.value = hz; g.gain.value = loud; s.buffer = b; s.connect(q); q.connect(g); g.connect(out); s.start(at);
            };
            click(t, 0.05, 2400, 0.9); click(t + 0.07, 0.09, 1300, 1);
            [[0.13, 1], [0.24, 0.8]].forEach(function (hit) { [[2093, 0.5, 0.9], [2637, 0.4, 0.8], [4186, 0.22, 0.5], [5588, 0.12, 0.35]].forEach(function (p) { tone(t + hit[0], p[0], p[1] * hit[1], p[2]); }); });
        } catch (e) { /* no sound on this device */ }
    };

    // ================= the green price that rises from the middle of the area =================
    var rise = function (b) {
        if (!O) { return; }
        var box = document.querySelector('.Open_Earth_Pins'), e = null, lon = (b.x - 0.5) * 2 * Math.PI, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * b.y))), start = performance.now();
        var where = function () {
            var p = C.Cartesian3.fromRadians(lon, lat, O.groundHeight(lon, lat) || 0), w = O.box.clientWidth, h = O.box.clientHeight, k = box.clientWidth / w;
            if (!new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, O.scene.camera.positionWC).isPointVisible(p)) { return null; }
            var at = C.SceneTransforms.worldToWindowCoordinates(O.scene, p); return at && at.x > 0 && at.y > 0 && at.x < w && at.y < h ? [at.x * k, at.y * k] : null;
        };
        var move = function () { var at = where(); e.style.visibility = at ? '' : 'hidden'; if (at) { e.style.transform = 'translate(' + at[0].toFixed(1) + 'px,' + at[1].toFixed(1) + 'px)'; } };
        var show = function () {
            e = el('div', 'Buy_Rise'); var t = el('span', '', price().money(b.price, b.currency)); e.appendChild(t); box.appendChild(e); move();
            O.scene.postRender.addEventListener(move); O.scene.requestRender();
            setTimeout(function () { O.scene.postRender.removeEventListener(move); e.remove(); }, 2600);
        };
        if (where()) { show(); return; }
        window.Open_Earth_App.flyToPoint(b.lon, b.lat, Math.max(250, Math.sqrt(b.m2) * 3)); // bought by its ID from somewhere else: go there first
        var seen = null, wait = setInterval(function () { // until the camera stands still
            var at = where(), still = at && seen && Math.hypot(at[0] - seen[0], at[1] - seen[1]) < 1; seen = at;
            if (still || performance.now() - start > 15000) { clearInterval(wait); if (at) { show(); } }
        }, 250);
    };

    // ================= the window =================
    var act = function (t, cls, fn) { var b = el('button', cls, t); b.type = 'button'; b.addEventListener('click', fn); return b; };
    var stop = function () { if (ctl) { ctl.abort(); ctl = null; } };
    var close = function () { var was = !back.hidden; stop(); back.hidden = true; back.innerHTML = ''; return was; };
    var page = function (name, parts, buttons) {
        var box = el('div', 'Update_Box Buy_Box'), row = el('div', 'Update_Row'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Buy area');
        box.appendChild(el('div', 'Update_Title', name)); parts.forEach(function (p) { if (p) { box.appendChild(p); } }); buttons.forEach(function (b) { row.appendChild(b); }); box.appendChild(row);
        back.innerHTML = ''; back.appendChild(box); back.hidden = false; return box;
    };
    var ask = function (typed, wrong) { // first: which area
        var form = el('form', 'Buy_Form'), input = el('input', 'Buy_ID'), picks = F.areas(), bad = el('p', 'Price_Error', wrong || ''), chips = el('div', 'Price_Row');
        input.type = 'text'; input.maxLength = 60; input.placeholder = 'ID-12345678'; input.autocomplete = 'off'; input.spellcheck = false; input.value = typed || ''; input.setAttribute('aria-label', 'ID of the area');
        input.addEventListener('keydown', function (e) { e.stopPropagation(); }); bad.setAttribute('role', 'alert');
        form.appendChild(input); form.addEventListener('submit', function (e) { e.preventDefault(); next(); });
        picks.slice(0, 4).forEach(function (a) { chips.appendChild(act('Selected: ' + a.name, 'Small_Button', function () { input.value = 'ID-' + a.id; input.focus(); })); });
        var next = function () {
            var t = input.value.trim(), a = t && F.find(t);
            if (!t) { bad.textContent = 'Type the ID of the area first.'; input.focus(); return; }
            if (!a) { bad.textContent = 'No area has that ID. It is on the pin of the area: press the Fields button on the map, then tap the area.'; input.focus(); return; }
            if (owns(a.fields)) { bad.textContent = 'You already bought this area.'; return; }
            search(a);
        };
        page('Buy area', [el('p', 'Update_Text', 'Enter the ID of the area. The AI then estimates what it costs.'), form, picks.length ? chips : null, bad], [act('Close', '', close), act('Get price', 'Update_Now', next)]);
        input.focus();
    };
    var search = async function (a) { // then: what it costs
        var known = price().known(a); if (known) { offer(a, known); return; }
        if (!AI.hasKey()) {
            page('Buy area', [AI.keyForm('The price comes from the AI and needs your Pro key. It is the same key as in Xuan CAD: you find it on our website, on the Xuan CAD page. The place, its size and its buildings are sent to Claude (made by Anthropic).', function () { if (!back.hidden) { search(a); } })], [act('Close', '', close)]);
            return;
        }
        var mine = ctl = new AbortController(), say = el('p', 'Price_Busy', 'Reading the map\u2026'); say.setAttribute('role', 'status');
        page(a.name, [say], [act('Close', '', close)]);
        try { var p = await price().estimate(price().facts(a), mine.signal, function (t) { say.textContent = t; }); if (ctl === mine) { ctl = null; offer(a, p); } }
        catch (e) { if (ctl === mine) { ctl = null; if (AI.hasKey()) { ask('ID-' + a.id, e.message); } else { search(a); } } }
    };
    var offer = function (a, p) { // last: the price, big
        var P = price(), cost = P.round(p.usd[0]), yes = act('Buy area', 'Update_Now', function () { yes.disabled = true; buy(a, p, cost); });
        page(a.name, [
            el('div', 'Buy_Sum', P.money(cost, p.currency)),
            el('p', 'Buy_Text', [p.property, p.address || p.map, P.acres(p.m2)].filter(Boolean).join(' \u00b7 ')),
            el('p', 'Buy_Note', 'AI estimate from ' + new Date(p.at).toLocaleDateString() + '. This buys the area inside Open Earth only: no real money is charged and it is not the real land.')
        ], [act('Close', '', close), yes]);
    };
    var buy = function (a, p, cost) {
        var now = F.find('ID-' + a.id) || a, close2 = now.shapes.length === a.shapes.length && now.shapes.every(function (s, i) { return F.shared(s, a.shapes[i]) > 0.7 && F.shared(a.shapes[i], s) > 0.7; });
        if (!close2) { now = a; } // a finer outline may have come in meanwhile; any other land was not in the price
        var land = now.shapes.map(function (s) { return s.rings.map(function (r) { return r.map(function (v) { return Math.round(v * 1e10) / 1e10; }); }); });
        var b = { id: a.id, name: a.name, price: cost, currency: p.currency, at: Date.now(), lon: p.lon, lat: p.lat, x: a.x, y: a.y, m2: p.m2, address: p.address || p.map || '', land: land, shapes: land.map(shape) };
        list = [b].concat(list); close(); ring(); changed('Buy area');
        if (F.isOn() && !owns(F.picked())) { F.choose(now.fields[0]); } // bought by its ID: pick it, so the AI actions are for it
        if (window.innerWidth > 1000) { window.Open_Earth_Shell.showPanel('Price'); } // on a narrow screen the tab would cover the map
        rise(b);
    };

    // ================= the buy history, at the top of the Estimated price tab =================
    var panel = function () {
        if (!list.length) { return null; }
        var box = el('div', 'Price_Card Buy_History'); box.appendChild(el('h3', '', 'Buy history'));
        list.forEach(function (b) {
            var r = el('div', 'Buy_Row'), t = el('div'), now = F.list().filter(function (f) { return f.pin && String(f.pin.id) === String(b.id); })[0];
            t.appendChild(el('b', '', now && now.pin.name || b.name)); t.appendChild(el('small', '', [b.address, new Date(b.at).toLocaleDateString()].filter(Boolean).join(' \u00b7 ')));
            r.appendChild(t); r.appendChild(el('span', 'Buy_Cost', price().money(b.price, b.currency)));
            r.appendChild(act('Go there', 'Small_Button', function () { window.Open_Earth_App.flyToPoint(b.lon, b.lat, Math.max(250, Math.sqrt(b.m2) * 3)); })); box.appendChild(r);
        });
        return box;
    };

    button.addEventListener('click', function () { this.blur(); ask(); });
    window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !back.hidden) { e.preventDefault(); e.stopImmediatePropagation(); close(); } }, true);
    document.addEventListener('Open_Earth_Ready', function () { O = window.Sozin_Open_Earth.tools; C = window.Cesium; });
    window.Open_Earth_History.add('buy', { copy: function () { return list; }, put: function (was) { list = was; changed(); } });
    window.Open_Earth_Buy = { open: function () { ask(); }, close: close, owns: owns, has: function (id) { return list.some(function (b) { return String(b.id) === String(id); }); }, panel: panel };
})();
