/* Open Earth - the Fields button and the Properties window.
   Fields button: turns field picking on and quietly finds the individual fields on screen in the satellite photo (fields-worker.js).
   Tap a field and that one field is highlighted; tapping another moves the highlight. Shift + click adds fields to the selection and
   takes them out again. Selected fields that lie next to each other merge into one field, and stay merged: a tap on it picks it whole,
   Shift + click takes one piece out. The properties (the first one: Color) are in the Properties window on the right.
   Colours are kept on this tablet, so a coloured field is still that colour the next time. */
(function () {
    'use strict';
    var $ = function (s) { return document.querySelector(s); };
    var button = $('.Open_Earth_Fields_Button'), empty = $('.Properties_Empty'), body = $('.Properties_Body'), title = $('.Properties_Name'), note = $('.Properties_Note');
    var chip = $('.Color_Chip'), hex = $('.Color_Hex'), swatches = $('.Color_Swatches'), hue = $('.Color_Hue');
    var PLAIN = '#ffd21f', COLORS = ['#ffd21f', '#ff8a1f', '#f0433a', '#ff5fa8', '#a05cff', '#4a7dff', '#1fc8ff', '#16c79a', '#4cc94a', '#b4e61d', '#ffffff', '#8a5a34'];
    var NAME = 'Open_Earth_Fields', MOST = 1200, KEEP = 300;
    var O = null, C = null;                 // the engine's helpers, and Cesium
    var on = false, busy = false, run = 0, fields = [], picks = [], nextGroup = 1, nextId = 1, scanned = [], layer = null, oldLayers = [], drawTimer = null, failedAt = 0;
    var asked = [];                         // taps that are waiting for the fields to be found
    var NEAR = 38;                          // fields closer than this (metres) are neighbours: a road with its ditches fits between

    // ---- places are kept as map numbers from 0 to 1 (web mercator), like the photo tiles ----
    var RAD = Math.PI / 180;
    var toX = function (lon) { return lon / (2 * Math.PI) + 0.5; };
    var toY = function (lat) { return (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2; };
    var toLat = function (y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y))); };

    var measure = function (f) {
        var p = f.rings[0], b = [1, 1, 0, 0], a = 0;
        for (var i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
            b[0] = Math.min(b[0], p[i]); b[1] = Math.min(b[1], p[i + 1]); b[2] = Math.max(b[2], p[i]); b[3] = Math.max(b[3], p[i + 1]);
            a += (p[j] - p[0]) * (p[i + 1] - p[1]) - (p[i] - p[0]) * (p[j + 1] - p[1]);
        }
        f.box = b; f.size = Math.abs(a) / 2;
        return f;
    };
    var inside = function (f, x, y) {
        var b = f.box; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) { return false; }
        var is = false;
        f.rings.forEach(function (p) {
            for (var i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) { is = !is; } }
        });
        return is;
    };
    // how much of field a lies in field b, from a grid of test points
    var shared = function (a, b) {
        if (a.box[0] > b.box[2] || a.box[2] < b.box[0] || a.box[1] > b.box[3] || a.box[3] < b.box[1]) { return 0; }
        var all = 0, both = 0;
        for (var i = 0; i < 9; i++) { for (var j = 0; j < 9; j++) {
            var x = a.box[0] + (a.box[2] - a.box[0]) * (i + 0.5) / 9, y = a.box[1] + (a.box[3] - a.box[1]) * (j + 0.5) / 9;
            if (inside(a, x, y)) { all++; if (inside(b, x, y)) { both++; } }
        } }
        return all ? both / all : 0;
    };

    // ---- coloured fields are remembered ----
    var save = function () {
        try {
            var list = fields.filter(function (f) { return f.color || f.group; }).slice(-KEEP).map(function (f) { return { n: f.id, c: f.color, g: f.group || 0, v: 2, cut: f.cut ? 1 : 0, r: f.rings.map(function (p) { return p.map(function (v) { return Math.round(v * 1e9) / 1e9; }); }) }; });
            localStorage.setItem(NAME, JSON.stringify(list));
        } catch (e) { /* storage is full or off */ }
    };
    try {
        (JSON.parse(localStorage.getItem(NAME) || '[]') || []).forEach(function (s) { fields.push(measure({ id: s.n, color: s.c, group: s.g || 0, cut: !!s.cut || s.v !== 2, rings: s.r })); nextId = Math.max(nextId, s.n + 1); nextGroup = Math.max(nextGroup, (s.g || 0) + 1); });
    } catch (e) { fields = []; }

    // =====================================================================
    //  DRAWING: clear tiles laid over the photo, so the colours follow the hills and cost next to nothing per frame
    // =====================================================================
    var Paint = function (list, rect) {
        this.list = list;
        this.tilingScheme = new C.WebMercatorTilingScheme(); this.rectangle = rect;
        this.tileWidth = this.tileHeight = 256; this.minimumLevel = 0; this.maximumLevel = 19; this.hasAlphaChannel = true;
        this.errorEvent = new C.Event(); this.credit = undefined; this.proxy = undefined; this.tileDiscardPolicy = undefined;
    };
    Paint.prototype.getTileCredits = function () { return undefined; };
    Paint.prototype.pickFeatures = function () { return undefined; };
    Paint.prototype.requestImage = function (x, y, level) {
        var c = document.createElement('canvas'), n = Math.pow(2, level), k = 256 * n, x0 = x / n, y0 = y / n, pad = 4 / k;
        c.width = c.height = 256;
        if (level < 11) { return Promise.resolve(c); }
        var g = c.getContext('2d');
        g.lineJoin = 'round';
        this.list.forEach(function (f) {
            if (f.box[2] < x0 - pad || f.box[0] > x0 + 1 / n + pad || f.box[3] < y0 - pad || f.box[1] > y0 + 1 / n + pad) { return; }
            g.beginPath();
            f.rings.forEach(function (p) { for (var i = 0; i < p.length; i += 2) { g[i ? 'lineTo' : 'moveTo']((p[i] - x0) * k, (p[i + 1] - y0) * k); } g.closePath(); });
            g.globalAlpha = 0.4; g.fillStyle = f.color; g.fill('evenodd');
            g.globalAlpha = 1;
            g.strokeStyle = f.color; g.lineWidth = 4; g.stroke();
        });
        return Promise.resolve(c);
    };
    var drawn = [];
    var clearOld = function () { oldLayers.splice(0).forEach(function (l) { O.scene.imageryLayers.remove(l, true); }); O.scene.requestRender(); };
    var draw = function () {
        clearTimeout(drawTimer); drawTimer = null;
        if (!O) { return; }
        if (layer) { oldLayers.push(layer); layer = null; }
        if (!on || !picks.length) { drawn = []; clearOld(); return; }
        var b = [1, 1, 0, 0];
        var list = shapes().map(function (f) {
            b[0] = Math.min(b[0], f.box[0]); b[1] = Math.min(b[1], f.box[1]); b[2] = Math.max(b[2], f.box[2]); b[3] = Math.max(b[3], f.box[3]);
            return { rings: f.rings, box: f.box, color: f.color || PLAIN };
        });
        var pad = 2e-7, rect = new C.Rectangle((b[0] - pad - 0.5) * 2 * Math.PI, toLat(b[3] + pad), (b[2] + pad - 0.5) * 2 * Math.PI, toLat(b[1] - pad));
        // the new picture goes on first and the old one comes off when it has loaded, so nothing blinks
        layer = O.scene.imageryLayers.addImageryProvider(new Paint(list, rect));
        O.scene.requestRender();
        var mine = layer, tries = 0;
        var wait = function () {
            if (mine !== layer) { return; }
            if (++tries < 3 || (!O.scene.globe.tilesLoaded && tries < 20)) { O.scene.requestRender(); setTimeout(wait, 120); return; }
            clearOld();
        };
        while (oldLayers.length > 1) { O.scene.imageryLayers.remove(oldLayers.shift(), true); }
        if (oldLayers.length) { if (!picks.some(function (f) { return drawn.indexOf(f) >= 0; })) { clearOld(); } else { wait(); } } // another field: the old highlight goes at once
        drawn = picks.slice();
    };
    var drawSoon = function () { if (!drawTimer) { drawTimer = setTimeout(draw, 90); } };

    // =====================================================================
    //  FINDING
    // =====================================================================
    // the piece of ground on screen: [x0, y0, x1, y1], or null when it is too far away
    var ground = function () {
        var w = O.box.clientWidth, h = O.box.clientHeight, above = O.above(), pts = [], cam = O.scene.camera.positionWC;
        if (above > 12000) { return null; }
        for (var i = 0; i <= 4; i++) { for (var j = 0; j <= 4; j++) {
            var hit = O.scene.globe.pick(O.scene.camera.getPickRay(new C.Cartesian2(w * (0.02 + 0.24 * i), h * (0.02 + 0.24 * j))), O.scene);
            if (!hit) { continue; }
            var c = C.Cartographic.fromCartesian(hit);
            pts.push({ x: toX(c.longitude), y: toY(c.latitude), d: C.Cartesian3.distance(hit, cam) });
        } }
        if (pts.length < 4) { return null; }
        pts.sort(function (a, b) { return a.d - b.d; });
        var most = Math.max(5200, above * 1.7) / (40075016.686 * Math.cos(toLat(pts[0].y))), b = [1, 1, 0, 0];
        pts.forEach(function (p) { // nearest ground first; ground far off towards the horizon is left out
            var t = [Math.min(b[0], p.x), Math.min(b[1], p.y), Math.max(b[2], p.x), Math.max(b[3], p.y)];
            if (b[2] === 0 || Math.max(t[2] - t[0], t[3] - t[1]) <= most) { b = t; }
        });
        var least = 900 / (40075016.686 * Math.cos(toLat(b[1]))), gx = Math.max(least - b[2] + b[0], (b[2] - b[0]) * 0.3) / 2, gy = Math.max(least - b[3] + b[1], (b[3] - b[1]) * 0.3) / 2;
        return [b[0] - gx, b[1] - gy, b[2] + gx, b[3] + gy];
    };
    // one helper finds fields, another one merges them, so merging never waits for a long search
    var helper = function () {
        var worker = null, waiting = {}, count = 0;
        return function (job, give) {
            return new Promise(function (done, failed) {
                if (!worker) {
                    worker = new Worker('fields-worker.js');
                    worker.onmessage = function (e) { var w = waiting[e.data.id]; delete waiting[e.data.id]; if (w) { if (e.data.error) { w.failed(new Error(e.data.error)); } else { w.done(e.data.fields); } } };
                    worker.onerror = function () { Object.keys(waiting).forEach(function (k) { waiting[k].failed(new Error('worker')); delete waiting[k]; }); worker = null; };
                }
                job.id = ++count;
                waiting[job.id] = { done: done, failed: failed };
                worker.postMessage(job, give || []);
            });
        };
    };
    var find = helper(), merge = helper();
    var ROADS = { motorway: 22, trunk: 18, primary: 14, secondary: 11, tertiary: 10, minor: 8, service: 5, track: 4, rail: 8 };
    var TOWN = { residential: 1, commercial: 1, industrial: 1, retail: 1, school: 1, university: 1, hospital: 1, cemetery: 1, stadium: 1, pitch: 1, military: 0 };
    // what the map knows is not a field: roads, water, buildings, woods and towns
    var mapMask = function (z, px, py, w, h, metres) {
        var c = document.createElement('canvas'), Z = Math.min(z, 14), k = Math.pow(2, z - Z) * 256, jobs = [];
        c.width = w; c.height = h;
        var g = c.getContext('2d', { willReadFrequently: true });
        g.fillStyle = g.strokeStyle = '#fff'; g.lineCap = g.lineJoin = 'round';
        var paint = function (d, ox, oy) {
            Object.keys(d).forEach(function (name) {
                var s = k / d[name].extent;
                d[name].features.forEach(function (f) {
                    var cls = f.props.class, line = name === 'transportation' || name === 'waterway';
                    if (line ? f.type !== 2 : f.type !== 3) { return; }
                    if (name === 'landcover' && cls !== 'wood') { return; }
                    if (name === 'landuse' && !TOWN[cls]) { return; }
                    if (name === 'transportation' && (!ROADS[cls] || f.props.brunnel === 'tunnel')) { return; }
                    g.beginPath();
                    f.lines.forEach(function (l) { for (var i = 0; i < l.length; i += 2) { g[i ? 'lineTo' : 'moveTo'](ox + l[i] * s, oy + l[i + 1] * s); } });
                    if (line) { g.lineWidth = Math.max(1.5, (name === 'waterway' ? 4 : ROADS[cls]) / metres); g.stroke(); } else { g.fill(); }
                });
            });
        };
        var at = function (ox, oy) { return function (d) { paint(d, ox, oy); }; };
        for (var x = Math.floor(px / k); x * k < px + w; x++) { for (var y = Math.floor(py / k); y * k < py + h; y++) {
            jobs.push(O.mapTile(Z, x, y).then(at(x * k - px, y * k - py), function () { /* no map here: the photo alone has to do */ }));
        } }
        return Promise.all(jobs).then(function () {
            var d = g.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h);
            for (var i = 0; i < m.length; i++) { m[i] = d[i * 4 + 3] > 100 ? 1 : 0; }
            return m;
        });
    };

    var scan = function () {
        var area = ground();
        if (!area) { asked = []; O.say('Zoom in closer to pick a field', 4000); return; }
        var mine = ++run, side = Math.max(area[2] - area[0], area[3] - area[1]), z = 17;
        while (z > 13 && side * 256 * Math.pow(2, z) > 1500) { z--; }
        var all = 256 * Math.pow(2, z), px = Math.floor(area[0] * all), py = Math.floor(area[1] * all), w = Math.ceil((area[2] - area[0]) * all), h = Math.ceil((area[3] - area[1]) * all);
        var metres = 40075016.686 * Math.cos(toLat((area[1] + area[3]) / 2)) / all;
        busy = true; button.classList.add('Busy');
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var g = c.getContext('2d', { willReadFrequently: true }), jobs = [], missing = 0;
        for (var x = Math.floor(px / 256); x * 256 < px + w; x++) { for (var y = Math.floor(py / 256); y * 256 < py + h; y++) {
            (function (x, y) { jobs.push(O.photoTile(z, x, y).then(function (image) { g.drawImage(image, x * 256 - px, y * 256 - py); image.close(); }, function () { missing++; })); })(x, y);
        } }
        Promise.all([mapMask(z, px, py, w, h, metres), Promise.all(jobs)]).then(function (got) {
            if (missing > jobs.length / 3) { throw new Error('photo'); }
            var rgba = g.getImageData(0, 0, w, h).data, mask = got[0];
            for (var i = 0; i < mask.length; i++) { if (!rgba[i * 4 + 3]) { mask[i] = 1; } } // a photo that did not load
            return find({ w: w, h: h, rgba: rgba, mask: mask, metres: metres }, [rgba.buffer, mask.buffer]);
        }).then(function (list) {
            busy = false; button.classList.remove('Busy');
            if (mine !== run || !on) { O.hush(); return; }
            list = list || []; var fresh = list.map(function (f) { return measure({ cut: f.cut, rings: f.rings.map(function (p) { return p.map(function (v, i) { return (v + (i % 2 ? py : px)) / all; }); }) }); });
            var changed = join(fresh);
            scanned.push({ area: area, z: z }); if (scanned.length > 40) { scanned.shift(); }
            if (changed) { regroup(); }
            if (asked.length) { O.hush(); asked.splice(0).forEach(function (tap) { pickAt(tap, true); }); }
        }).catch(function (error) {
            console.warn('Open Earth: fields', error);
            busy = false; button.classList.remove('Busy'); failedAt = performance.now();
            asked = [];
            if (on) { O.say('The fields could not be read - check the internet connection', 5000); }
        });
    };
    // put newly found fields with the ones already there, without doubles
    var join = function (fresh) { // true when a selected field got a better shape
        var changed = false;
        fresh.forEach(function (f) {
            var same = null;
            var clash = fields.filter(function (o) { var a = shared(f, o), b = shared(o, f); if (a > 0.5 && b > 0.5) { same = same || o; } return a > 0.3 || b > 0.3; });
            // the edge of the photo cut this field off the last time: now there is more of it
            var better = clash.length && clash.every(function (o) { return o.cut && (!f.cut || f.size > o.size * 1.05); });
            if (clash.length && !better) { return; }
            if (better) {
                same = clash.filter(function (o) { return picks.indexOf(o) >= 0; })[0] || clash.filter(function (o) { return o.color; })[0] || same || clash[0];
                f.color = same.color; f.id = same.id; f.group = same.group;
                if (clash.some(function (o) { return picks.indexOf(o) >= 0; })) {
                    picks = picks.map(function (o) { return o === same ? f : o; }).filter(function (o) { return clash.indexOf(o) < 0; });
                    changed = true;
                }
                fields = fields.filter(function (o) { return clash.indexOf(o) < 0; });
            } else { f.id = nextId++; }
            fields.push(f);
        });
        if (fields.length > MOST) { // forget the oldest plain ones, and look at their areas again on the way back
            var extra = fields.length - MOST;
            fields = fields.filter(function (f) { if (extra > 0 && !f.color && !f.group && picks.indexOf(f) < 0) { extra--; return false; } return true; });
            scanned = scanned.slice(-3);
        }
        save();
        return changed;
    };
    // after moving to new ground the fields there are highlighted as well
    var still = '', stillAt = 0;
    var follow = function () {
        if (!on || busy || !O || O.isGoogle() || document.hidden || performance.now() - failedAt < 15000) { return; }
        var p = O.pose, key = [p.lon.toFixed(7), p.lat.toFixed(7), Math.round(p.h), p.pitch.toFixed(3), p.heading.toFixed(3), O.box.clientWidth, O.box.clientHeight].join();
        if (key !== still) { still = key; stillAt = performance.now(); return; }
        if (!stillAt || performance.now() - stillAt < 700) { return; }
        stillAt = 0; // look once for each place the camera stops
        var a = ground(); if (!a) { return; }
        var x0 = a[0] + (a[2] - a[0]) * 0.14, x1 = a[2] - (a[2] - a[0]) * 0.14, y0 = a[1] + (a[3] - a[1]) * 0.14, y1 = a[3] - (a[3] - a[1]) * 0.14;
        var known = [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, (y0 + y1) / 2]].every(function (q) { return scanned.some(function (s) { return q[0] > s.area[0] && q[0] < s.area[2] && q[1] > s.area[1] && q[1] < s.area[3]; }); });
        if (!known) { scan(); }
    };
    setInterval(follow, 400);

    // =====================================================================
    //  SELECTING SEVERAL, AND MERGING NEIGHBOURS
    // =====================================================================
    var metresAt = function (f) { return 40075016.686 * Math.cos(toLat(f.box[1])); };
    // metres between the edges of two fields; Infinity when they are no neighbours
    var apart = function (a, b) {
        var k = metresAt(a), far = NEAR / k, best = Infinity;
        if (a.box[0] > b.box[2] + far || a.box[2] < b.box[0] - far || a.box[1] > b.box[3] + far || a.box[3] < b.box[1] - far) { return best; }
        [[a, b], [b, a]].forEach(function (ab) { // the shortest way between two outlines starts at a corner of one of them
            var p = ab[0].rings[0], q = ab[1].rings[0];
            for (var i = 0; i < p.length; i += 2) {
                if (inside(ab[1], p[i], p[i + 1])) { best = 0; return; }
                for (var j = q.length - 2, n = 0; n < q.length; j = n, n += 2) {
                    var dx = q[n] - q[j], dy = q[n + 1] - q[j + 1], t = Math.max(0, Math.min(1, ((p[i] - q[j]) * dx + (p[i + 1] - q[j + 1]) * dy) / (dx * dx + dy * dy || 1)));
                    best = Math.min(best, Math.hypot(q[j] + dx * t - p[i], q[j + 1] + dy * t - p[i + 1]) * k);
                }
            }
        });
        return best <= NEAR ? best : Infinity;
    };
    var sets = [], merged = {}; // the selection as sets of neighbours, and the merged shape of each set
    var regroup = function () {
        var left = picks.slice(), gap = new Map();
        var between = function (a, b) { var m = gap.get(a); if (!m) { gap.set(a, m = new Map()); } if (!m.has(b)) { m.set(b, apart(a, b)); } return m.get(b); };
        sets = [];
        while (left.length) {
            var set = [left.shift()];
            for (var i = 0; i < set.length; i++) { left = left.filter(function (f) { if (between(set[i], f) === Infinity) { return true; } set.push(f); return false; }); }
            sets.push(set);
        }
        var kept = {};
        sets.forEach(function (set) {
            var one = set.length < 2, group = one ? 0 : nextGroup++, color = set[0].color;
            set.forEach(function (f) {
                f.group = group;
                if (!one && f.color !== color) { if (!f.before) { f.before = { color: f.color }; } f.color = color; } // a merged field has one colour: that of the field picked first
            });
            if (one) { return; }
            set.key = set.map(function (f) { return f.id + ':' + f.size; }).sort().join();
            kept[set.key] = merged[set.key];
            if (kept[set.key]) { return; }
            var k = metresAt(set[0]), b = [1, 1, 0, 0];
            set.forEach(function (f) { b = [Math.min(b[0], f.box[0]), Math.min(b[1], f.box[1]), Math.max(b[2], f.box[2]), Math.max(b[3], f.box[3])]; });
            var m = Math.max(1.2, Math.max(b[2] - b[0], b[3] - b[1]) * k / 1500), s = k / m, edge = 6, key = set.key;
            var gaps = set.map(function (f) { return set.map(function (o) { var d = f === o ? Infinity : Math.min(between(f, o), between(o, f)); return d === Infinity ? 0 : Math.min(NEAR + 8, d * 1.8 + 14) / m; }); });
            merge({ w: Math.ceil((b[2] - b[0]) * s) + 2 * edge, h: Math.ceil((b[3] - b[1]) * s) + 2 * edge, metres: m, merge: { gaps: gaps, parts: set.map(function (f) { return f.rings[0].map(function (v, i) { return (v - b[i % 2]) * s + edge; }); }) } }).then(function (rings) {
                if (!(key in merged) || !rings.length) { return; } // the selection changed in the meantime
                merged[key] = measure({ rings: rings.map(function (p) { return p.map(function (v, i) { return (v - edge) / s + b[i % 2]; }); }) });
                draw();
            }, function (error) { console.warn('Open Earth: merging fields', error); });
        });
        merged = kept;
        save(); draw(); show();
    };
    // what to paint: one shape for each merged set, the fields themselves until it is ready
    var shapes = function () {
        var out = [];
        sets.forEach(function (set) { var m = merged[set.key]; if (set.length > 1 && m) { out.push({ rings: m.rings, box: m.box, color: set[0].color }); } else { out = out.concat(set); } });
        return out;
    };

    // =====================================================================
    //  THE BUTTON AND THE PROPERTIES WINDOW
    // =====================================================================
    var show = function () {
        empty.hidden = !!picks.length; body.hidden = !picks.length;
        empty.querySelector('p').textContent = on ? 'Tap a field on the map to highlight it. Shift + click selects more fields.' : 'Press the Fields button on the map, then tap a field.';
        if (!picks.length) { return; }
        var color = picks[0].color || PLAIN, mixed = picks.some(function (f) { return (f.color || PLAIN) !== color; });
        title.textContent = picks.length === 1 ? 'Field ' + picks[0].id : sets.length === 1 ? 'Merged field' : picks.length + ' fields selected';
        note.textContent = picks.length === 1 ? '' : sets.length === 1 ? picks.length + ' fields merged into one' : sets.some(function (s) { return s.length > 1; }) ? 'Neighbors are merged: ' + sets.length + ' separate areas' : '';
        chip.style.background = mixed ? 'conic-gradient(' + picks.slice(0, 6).map(function (f) { return f.color || PLAIN; }).concat(color).join() + ')' : color;
        if (document.activeElement !== hex) { hex.value = mixed ? 'Mixed' : color.toUpperCase(); }
        Array.prototype.forEach.call(swatches.children, function (b) { b.classList.toggle('On', !mixed && b.dataset.color === color); });
    };
    var paint = function (color) {
        if (!picks.length) { return; }
        picks.forEach(function (f) { f.color = color; delete f.before; });
        show(); drawSoon(); save();
    };
    // a merged field is picked as a whole
    var whole = function (f) { return f.group ? [f].concat(fields.filter(function (o) { return o !== f && o.group === f.group; })) : [f]; };
    var choose = function (f) { // just this one
        var next = f ? whole(f) : [];
        if (next.length === picks.length && next.every(function (o) { return picks.indexOf(o) >= 0; })) { return; }
        picks = next; regroup();
        if (f && window.Open_Earth_Shell) { window.Open_Earth_Shell.showRight(); }
    };
    var addOrRemove = function (f) { // Shift + click
        if (picks.indexOf(f) >= 0) {
            picks = picks.filter(function (o) { return o !== f; });
            f.group = 0;
            if (f.before) { f.color = f.before.color; delete f.before; } // it gets its own colour back
        } else { picks = picks.concat(whole(f)); }
        regroup();
        if (picks.length && window.Open_Earth_Shell) { window.Open_Earth_Shell.showRight(); }
    };
    // the field under a tap; if that ground was not looked at yet, look first
    var pickAt = function (at, looked) {
        var hit = null;
        fields.forEach(function (f) { if (inside(f, at.x, at.y) && (!hit || f.size < hit.size)) { hit = f; } });
        if (!at.shift) { asked = []; }
        if (hit) { if (at.shift) { addOrRemove(hit); } else { choose(hit); } return; }
        var seen = scanned.some(function (s) { return at.x > s.area[0] && at.x < s.area[2] && at.y > s.area[1] && at.y < s.area[3]; });
        if (!at.shift) { choose(null); } // a Shift + click beside a field keeps the selection
        if (looked || (seen && !busy)) { O.say('No field found there', 2500); return; }
        asked.push(at); O.say('Finding the field...');
        if (!busy) { scan(); }
    };
    var toggle = function () {
        if (!O) { return; }
        if (!on && O.isGoogle()) { O.say('Fields work on the satellite photo - switch to Scan city in Layers first', 5000); return; }
        if (!on && !ground()) { O.say('Zoom in closer to pick a field', 4000); return; }
        on = !on;
        button.classList.toggle('On', on); button.setAttribute('aria-pressed', on);
        if (on) { failedAt = 0; O.say('Tap a field to highlight it. Shift + click selects more', 4000); scan(); stillAt = 0; } else { run++; busy = false; button.classList.remove('Busy'); picks = []; sets = []; asked = []; O.hush(); draw(); }
        show();
    };
    button.addEventListener('click', function () { toggle(); this.blur(); });
    // Shift on the keyboard together with a finger on the screen counts too
    var shift = false;
    window.addEventListener('keydown', function (e) { if (e.key === 'Shift') { shift = true; } }, true);
    window.addEventListener('keyup', function (e) { if (e.key === 'Shift') { shift = false; } }, true);
    window.addEventListener('blur', function () { shift = false; });
    document.addEventListener('Open_Earth_Tap', function (e) {
        if (on) { pickAt({ x: toX(e.detail.lon), y: toY(e.detail.lat), shift: e.detail.shift || shift }, false); }
    });
    COLORS.forEach(function (color) {
        var b = document.createElement('button');
        b.className = 'Color_Swatch'; b.dataset.color = color; b.style.background = color; b.title = color; b.setAttribute('aria-label', 'Color ' + color);
        b.addEventListener('click', function () { paint(color); });
        swatches.appendChild(b);
    });
    hue.addEventListener('input', function () { // full, bright colour of this hue
        var f = function (n) { var k = (n + hue.value / 30) % 12; return Math.round(255 * (0.55 - 0.45 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
        paint('#' + f(0) + f(8) + f(4));
    });
    hex.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { hex.blur(); } });
    hex.addEventListener('input', function () { var m = hex.value.trim().match(/^#?([0-9a-f]{6})$/i); if (m) { paint('#' + m[1].toLowerCase()); } });
    hex.addEventListener('blur', show);

    document.addEventListener('Open_Earth_Ready', function () { O = window.Sozin_Open_Earth.tools; C = window.Cesium; });
    window.Open_Earth_Fields = { toggle: toggle, isOn: function () { return on; }, picked: function () { return picks; }, shapes: shapes, list: function () { return fields; } };
    show();
})();
