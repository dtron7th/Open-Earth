/* Open Earth - the Fields button and the Properties window.
   Fields button: turns field picking on. A tap on a field traces it exactly in the satellite photo, with an AI model that runs on the
   tablet itself (fields-ai.js). If that model can not run, the fields are found by their colours instead (fields-worker.js).
   Tap a field and that one field is highlighted; tapping another moves the highlight. Shift + click adds fields to the selection and
   takes them out again. Selected fields that lie next to each other merge into one field, and stay merged: a tap on it picks it whole,
   Shift + click takes one piece out. The properties (the first one: Color) are in the Properties window on the right.
   Every selected area gets its own pin with a name (a random ID-12345678 until it is renamed in Properties). Areas that are coloured,
   merged, named or shaped by hand are kept, and their pins stay on the map while the Fields button is on; a click on a pin picks its area.
   A highlighted field shows a point on every corner, and the points make its shape: drag one to move that corner, double-click a side (or
   drag the small dot in its middle) to add a corner there, drop a corner on another one to merge the two, right-click a corner (or double-tap it
   with a finger) to take it away. A shape changed by hand is never traced over again.
   Right-click on a highlighted area (or on a pin) opens a small menu: Delete area.
   Colours are kept on this tablet, so a coloured field is still that colour the next time.
   It works at every zoom: from far away the same model studies a bigger piece of ground, so a tap picks an island, a forest or a lake instead of a field.
   In Google 3D it works the same way: the fields are still found in the satellite photo, never in Google's own picture,
   and the highlight is laid over Google's 3D ground. */
(function () {
    'use strict';
    var $ = function (s) { return document.querySelector(s); };
    var button = $('.Open_Earth_Fields_Button'), empty = $('.Properties_Empty'), body = $('.Properties_Body'), title = $('.Properties_Name'), note = $('.Properties_Note'), rows = $('.Pin_Rows'), pinLabel = $('.Pin_Label');
    var chip = $('.Color_Chip'), hex = $('.Color_Hex'), swatches = $('.Color_Swatches'), hue = $('.Color_Hue');
    var PLAIN = '#ffd21f', COLORS = ['#ffd21f', '#ff8a1f', '#f0433a', '#ff5fa8', '#a05cff', '#4a7dff', '#1fc8ff', '#16c79a', '#4cc94a', '#b4e61d', '#ffffff', '#8a5a34'];
    var NAME = 'Open_Earth_Fields', MOST = 2000, KEEP = 1000;
    var O = null, C = null;                 // the engine's helpers, and Cesium
    var on = false, busy = false, run = 0, fields = [], picks = [], nextGroup = 1, nextId = 1, scanned = [], layer = null, oldLayers = [], drawTimer = null, failedAt = 0;
    var asked = [];                         // taps that are waiting for the fields to be found
    var FARTHEST = 3e6;                     // metres: from farther away the whole globe is on screen
    var NEAR = 38;                          // fields closer than this (metres) are neighbours: a road with its ditches fits between

    // how big the areas are that someone picks from here: 1 up to 6 km high, where fields are picked, then 2, 4, 8... Areas keep the scale they were picked at
    var scaleNow = function () { return Math.pow(2, Math.max(0, Math.floor(Math.log2(Math.max(1, O.above()) / 3000)))); };
    var scaleOf = function (f) { return f.scale || 1; };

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

    // ---- pins: one for each area; the fields of a merged area share the same pin ----
    var pinIds = {};
    var newPin = function () {
        var id; do { id = String(10000000 + Math.floor(Math.random() * 90000000)); } while (pinIds[id]);
        return pinIds[id] = { id: id, name: '', x: 0, y: 0 };
    };
    var pinName = function (pin) { return pin.name || 'ID-' + pin.id; };
    // the best place for a pin: the point inside the area that is farthest from its edges
    var middleOf = function (f) {
        var b = f.box, best = -1, at = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        for (var i = 1; i < 20; i++) { for (var j = 1; j < 20; j++) {
            var x = b[0] + (b[2] - b[0]) * i / 20, y = b[1] + (b[3] - b[1]) * j / 20, near = Infinity;
            if (!inside(f, x, y)) { continue; }
            f.rings.forEach(function (p) { for (var m = p.length - 2, n = 0; n < p.length; m = n, n += 2) {
                var dx = p[n] - p[m], dy = p[n + 1] - p[m + 1], t = Math.max(0, Math.min(1, ((x - p[m]) * dx + (y - p[m + 1]) * dy) / (dx * dx + dy * dy || 1e-30)));
                near = Math.min(near, Math.hypot(p[m] + dx * t - x, p[m + 1] + dy * t - y));
            } });
            if (near > best) { best = near; at = [x, y]; }
        } }
        return at;
    };
    var putPin = function (pin, shape) { var at = middleOf(shape); pin.x = at[0]; pin.y = at[1]; };

    // ---- coloured, merged, named and bought fields, and those shaped by hand, are remembered ----
    var isKept = function (f) { return !!(f.color || f.group || f.hand || (f.pin && (f.pin.name || window.Open_Earth_Buy && window.Open_Earth_Buy.has(f.pin.id)))); };
    // edit: the name of what the person just did, for undo; empty for selecting and for what the app does by itself
    var save = function (edit, group) {
        window.Open_Earth_History.note('fields', edit, group);
        try {
            var list = fields.filter(function (f) { return isKept(f); }).slice(-KEEP).map(function (f) { return { n: f.id, c: f.color, g: f.group || 0, p: f.pin ? [f.pin.id, f.pin.name, f.pin.x, f.pin.y] : 0, v: 2, s: f.scale > 1 ? f.scale : undefined, cut: f.cut ? 1 : 0, e: f.hand ? 2 : f.exact ? 1 : 0, r: f.rings.map(function (p) { return p.map(function (v) { return Math.round(v * 1e9) / 1e9; }); }) }; });
            localStorage.setItem(NAME, JSON.stringify(list));
        } catch (e) { /* storage is full or off */ }
    };
    try {
        (JSON.parse(localStorage.getItem(NAME) || '[]') || []).forEach(function (s) { fields.push(measure({ id: s.n, color: s.c, group: s.g || 0, scale: s.s || 1, cut: !!s.cut || s.v !== 2, exact: !!s.e, hand: s.e === 2, rings: s.r })); nextId = Math.max(nextId, s.n + 1); nextGroup = Math.max(nextGroup, (s.g || 0) + 1);
            if (s.p) { fields[fields.length - 1].pin = pinIds[s.p[0]] = pinIds[s.p[0]] || { id: String(s.p[0]), name: String(s.p[1] || ''), x: +s.p[2], y: +s.p[3] }; }
        });
        fields.forEach(function (f) { // areas from before there were pins
            if (f.pin) { return; }
            var area = f.group ? fields.filter(function (o) { return o.group === f.group; }) : [f], pin = newPin();
            putPin(pin, area.reduce(function (a, b) { return b.size > a.size ? b : a; }));
            area.forEach(function (o) { o.pin = pin; });
        });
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
        var g = c.getContext('2d');
        g.lineJoin = 'round';
        this.list.forEach(function (f) {
            if (Math.max(f.box[2] - f.box[0], f.box[3] - f.box[1]) * k < 3) { return; } // too small to see from this far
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
    // ---- the same highlight in Google 3D, where there is no photo to lay tiles over: colour draped over the 3D ground ----
    // from far away Google's ground is rough, so the colour reaches deeper and the lines are drawn on top
    var drape = null, nextDrape = null, drapeRun = 0, drapeFar = 0; // what shows now, and what is still being made
    var dropDrape = function (d) { if (d) { d.forEach(function (p) { O.scene.primitives.remove(p); }); } };
    var points = function (p) { var out = []; for (var i = 0; i < p.length; i += 2) { out.push(C.Cartesian3.fromRadians((p[i] - 0.5) * 2 * Math.PI, toLat(p[i + 1]))); } return out; };
    var drawGoogle = function () {
        var mine = ++drapeRun;
        dropDrape(nextDrape); nextDrape = null;
        if (!on || !picks.length || !O.isGoogle()) { dropDrape(drape); drape = null; O.scene.requestRender(); return; }
        var fills = [], lines = [], far = drapeFar = O.above() > 12000 ? O.above() : 0;
        shapes().forEach(function (f) {
            var color = C.Color.fromCssColorString(f.color || PLAIN), areas = [];
            f.rings.forEach(function (p) { // a ring inside another one is a hole in it
                if (p.length < 6) { return; }
                var pts = points(p), home = areas.filter(function (a) { return inside({ box: f.box, rings: [a.ring] }, p[0], p[1]); })[0];
                if (home) { home.holes.push(new C.PolygonHierarchy(pts)); } else { areas.push({ ring: p, pts: pts, holes: [] }); }
                if (far) { pts = pts.map(function (q) { var g = C.Cartographic.fromCartesian(q); return C.Cartesian3.fromRadians(g.longitude, g.latitude, (O.groundHeight(g.longitude, g.latitude) || 0) + 2); }); pts.push(pts[0]); }
                lines.push(new C.GeometryInstance({ geometry: far ? new C.PolylineGeometry({ positions: pts, width: 4, vertexFormat: C.PolylineColorAppearance.VERTEX_FORMAT }) : new C.GroundPolylineGeometry({ positions: pts, loop: true, width: 4 }), attributes: far ? { color: C.ColorGeometryInstanceAttribute.fromColor(color), depthFailColor: C.ColorGeometryInstanceAttribute.fromColor(color) } : { color: C.ColorGeometryInstanceAttribute.fromColor(color) } }));
            });
            areas.forEach(function (a) {
                fills.push(new C.GeometryInstance({ geometry: new C.PolygonGeometry({ polygonHierarchy: new C.PolygonHierarchy(a.pts, a.holes) }), attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(color.withAlpha(0.4)) } }));
            });
        });
        if (!fills.length) { return; }
        var look = function (o) { o.classificationType = C.ClassificationType.CESIUM_3D_TILE; o.allowPicking = false; return o; };
        nextDrape = [O.scene.primitives.add(new C.GroundPrimitive(look({ geometryInstances: fills, appearance: new C.PerInstanceColorAppearance({ flat: true, translucent: true }) })))];
        if (far) { nextDrape.push(O.scene.primitives.add(new C.Primitive({ geometryInstances: lines, allowPicking: false, appearance: new C.PolylineColorAppearance(), depthFailAppearance: new C.PolylineColorAppearance() }))); }
        else if (C.GroundPolylinePrimitive.isSupported(O.scene)) { nextDrape.push(O.scene.primitives.add(new C.GroundPolylinePrimitive(look({ geometryInstances: lines, appearance: new C.PolylineColorAppearance() })))); }
        // the old highlight stays until the new one is ready, so nothing blinks
        var wait = function () {
            if (mine !== drapeRun) { return; }
            O.scene.requestRender();
            if (!nextDrape.every(function (p) { return p.ready; })) { setTimeout(wait, 50); return; }
            dropDrape(drape); drape = nextDrape; nextDrape = null;
        };
        wait();
    };
    var draw = function () {
        clearTimeout(drawTimer); drawTimer = null;
        if (!O) { return; }
        drawGoogle();
        if (O.isGoogle()) { if (layer) { oldLayers.push(layer); layer = null; } drawn = []; clearOld(); return; }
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
        if (above > FARTHEST) { return null; }
        for (var i = 0; i <= 4; i++) { for (var j = 0; j <= 4; j++) {
            var c = O.groundUnder(w * (0.02 + 0.24 * i), h * (0.02 + 0.24 * j));
            if (!c) { continue; }
            pts.push({ x: toX(c.longitude), y: toY(c.latitude), d: C.Cartesian3.distance(C.Cartesian3.fromRadians(c.longitude, c.latitude, c.height || 0), cam) });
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

    // =====================================================================
    //  TRACING ONE FIELD EXACTLY (fields-ai.js)
    // =====================================================================
    // a "look" is one square photo the model has studied. That takes some seconds, so the ground in the middle of the screen is
    // studied as soon as the camera stops; after that the outline of any field in it takes a moment.
    var ai = null, aiBroken = false, looks = [], lookId = 0, aiRest = null, tracing = 0;
    var SIDE = 1024, NEARBY = 1400;         // photo pixels, and how much ground (metres) the first look covers
    var askAi = function (job, give) {
        if (!ai) {
            ai = { worker: new Worker('fields-ai.js'), waiting: {}, count: 0 };
            var me = ai, stop = function (why) { Object.keys(me.waiting).forEach(function (k) { me.waiting[k].failed(new Error(why)); }); me.waiting = {}; me.worker.terminate(); if (ai === me) { ai = null; looks = []; } };
            me.stop = stop;
            me.worker.onmessage = function (e) { var w = me.waiting[e.data.id]; delete me.waiting[e.data.id]; if (w) { if (e.data.error) { w.failed(new Error(e.data.error)); } else { w.done(e.data.result); } } };
            me.worker.onerror = function (e) { if (e.preventDefault) { e.preventDefault(); } stop('worker: ' + (e.message || 'stopped')); };
        }
        var a = ai;
        return new Promise(function (done, failed) { job.id = ++a.count; a.waiting[job.id] = { done: done, failed: failed }; a.worker.postMessage(job, give || []); });
    };
    // the model takes some memory: give it back a minute after the Fields button is turned off
    var restAi = function () { clearTimeout(aiRest); aiRest = setTimeout(function () { if (!on && ai) { ai.stop('resting'); } }, 60000); };
    var photoError = function () { var e = new Error('photo'); e.photo = true; return e; };
    // study the ground around a place: side in metres
    var lookAt = function (x, y, side) {
        var world = 40075016.686 * Math.cos(toLat(y)), size = side / world, look = { key: 'look' + (++lookId), x: x - size / 2, y: y - size / 2, size: size, side: side, done: false };
        var z = 17; while (z > 1 && world / 256 / Math.pow(2, z - 1) <= side / SIDE * 1.15) { z--; }
        var paint = function (z) {
            var c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }), n = Math.pow(2, z), s = SIDE / (size * n), jobs = [], missing = 0;
            c.width = c.height = SIDE; g.fillStyle = '#7c7468'; g.fillRect(0, 0, SIDE, SIDE); g.imageSmoothingQuality = 'high';
            for (var X = Math.floor(look.x * n); X < (look.x + size) * n; X++) { for (var Y = Math.floor(look.y * n); Y < (look.y + size) * n; Y++) {
                (function (X, Y) { jobs.push(O.photoTile(z, (X % n + n) % n, Y).then(function (image) { // whole pixels, so no seams show between the tiles
                    var x0 = Math.round((X - look.x * n) * s), y0 = Math.round((Y - look.y * n) * s);
                    g.drawImage(image, x0, y0, Math.round((X + 1 - look.x * n) * s) - x0, Math.round((Y + 1 - look.y * n) * s) - y0); image.close();
                }, function () { missing++; })); })(X, Y);
            } }
            return Promise.all(jobs).then(function () {
                if (missing > jobs.length / 5) { if (z > 14) { return paint(z - 1); } throw photoError(); } // no sharp photo here: the next one
                return g.getImageData(0, 0, SIDE, SIDE).data;
            });
        };
        look.ready = paint(z).then(function (rgba) { return askAi({ look: look.key, rgba: rgba }, [rgba.buffer]); }).then(function () { look.done = true; return look; });
        look.ready.catch(function () { looks = looks.filter(function (l) { return l !== look; }); });
        looks.push(look); if (looks.length > 6) { looks.shift(); } // as many as fields-ai.js remembers
        return look;
    };
    var lookWith = function (x, y, side, rim) { // the look that has this place well inside it
        var best = null, far = Infinity;
        looks.forEach(function (l) {
            var d = Math.max(Math.abs((x - l.x) / l.size - 0.5), Math.abs((y - l.y) / l.size - 0.5));
            if (l.side === side && d < 0.5 - rim && d < far) { best = l; far = d; }
        });
        return best;
    };
    var traceIn = function (look, x, y, scale) { // the model's rules are about fields: on a bigger scale everything in them is that much bigger
        return look.ready.then(function () { return askAi({ trace: look.key, x: (x - look.x) / look.size * SIDE, y: (y - look.y) / look.size * SIDE, metres: look.side / SIDE / scale }); }).then(function (r) {
            var f = r.ring && measure({ exact: true, scale: scale, rings: [r.ring.map(function (v, i) { return (i % 2 ? look.y : look.x) + v / SIDE * look.size; })] });
            if (f) { f.edges = r.edges; }
            return f;
        });
    };
    // first the quick outline from the look that is there, then a closer look at just this field
    var trace = function (at, show) {
        var scale = at.scale, step = function (side) {
            var look = lookWith(at.x, at.y, side, 0.08) || lookAt(at.x, at.y, side);
            return traceIn(look, at.x, at.y, scale).then(function (f) {
                if (f && f.edges && side < 5000 * scale) { return step(side * 2); } // the field is bigger than the photo
                return f;
            });
        };
        return step(NEARBY * scale).then(function (first) {
            if (!first) { return null; }
            show(first);
            var b = first.box, k = metresAt(first), side = Math.max(600 * scale, Math.min(5600 * scale, Math.max(b[2] - b[0], b[3] - b[1]) * k * 2.2));
            return traceIn(lookAt((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, side), at.x, at.y, scale).then(function (f) {
                if (f && !(f.edges > first.edges) && shared(f, first) > 0.7 && shared(first, f) > 0.7) { show(f); }
                return true;
            }, function () { return true; }); // the first outline is good too
        });
    };
    // put a traced outline on the map; own: the field it belongs to when that is already there
    var place = function (shape, own) {
        var f = own || fields.filter(function (o) { return shared(o, shape) > 0.7 && shared(shape, o) > 0.7; })[0];
        if (!f) { f = { id: nextId++ }; fields.push(f); }
        if (f.hand) { return f; } // its corners were put there by hand
        f.rings = shape.rings; f.scale = shape.scale; f.exact = true; f.cut = false; measure(f);
        // what the colour search made of the same ground goes; areas with a colour or a name of their own stay
        fields = fields.filter(function (o) {
            if (o === f || o.exact || (isKept(o) && !(f.group && o.group === f.group)) || shared(o, f) < 0.6) { return true; }
            picks = picks.filter(function (p) { return p !== o; }); return false;
        });
        return f;
    };
    var traceTap = function (at, own) {
        var mine = run, f = own || null;
        tracing++; button.classList.add('Busy'); if (!own) { O.say(at.scale > 1 ? 'Tracing the area...' : 'Tracing the field...'); }
        trace(at, function (shape) {
            if (mine !== run || !on) { return; }
            if (f && (f.hand || fields.indexOf(f) < 0)) { return; } // changed by hand or deleted in the meantime
            var before = f; f = place(shape, f);
            if (before) { if (picks.indexOf(f) >= 0) { regroup(); } else { save(); } return; }
            O.hush();
            if (at.shift) { if (picks.indexOf(f) < 0) { addOrRemove(f); } } else if (at.turn === taps) { choose(f); } else { save(); }
        }).then(function (found) {
            if (!found && !own && mine === run && on) { O.say(at.scale > 1 ? 'No clear area found there' : 'No field found there', 2500); }
        }).catch(function (error) {
            console.warn('Open Earth: tracing a field', error);
            if (mine !== run || !on || own) { return; }
            if (error.photo) { O.say('The photo could not be loaded - check the internet connection', 5000); return; }
            aiBroken = true; asked.push(at); O.say('Finding the field...'); if (!busy) { scan(); } // the old way still works
        }).then(function () { tracing--; if (!tracing && !busy) { button.classList.remove('Busy'); } });
    };
    // the ground in the middle of the screen, ready for the first tap
    var lookAhead = function () {
        if (tracing) { return; }
        var c = O.groundUnder(O.box.clientWidth / 2, O.box.clientHeight / 2), h = O.above(); if (!c || h > FARTHEST) { return; }
        var x = toX(c.longitude), y = toY(c.latitude), side = NEARBY * scaleNow();
        if (looks.some(function (l) { return !l.done; }) || lookWith(x, y, side, 0.25)) { return; }
        lookAt(x, y, side).ready.catch(function (error) { if (!error.photo && on) { console.warn('Open Earth: field model', error); aiBroken = true; if (!tracing && !busy) { scan(); } } }); // a waiting tap starts the search itself
    };

    var scan = function () {
        if (!aiBroken) { lookAhead(); return; }
        var area = ground();
        if (!area) { asked = []; O.say('Zoom in a little to pick an area', 4000); return; }
        var scale = scaleNow(), mine = ++run, side = Math.max(area[2] - area[0], area[3] - area[1]), z = 17;
        while (z > 1 && side * 256 * Math.pow(2, z) > 1500) { z--; }
        var all = 256 * Math.pow(2, z), px = Math.floor(area[0] * all), py = Math.floor(area[1] * all), w = Math.ceil((area[2] - area[0]) * all), h = Math.ceil((area[3] - area[1]) * all);
        var metres = 40075016.686 * Math.cos(toLat((area[1] + area[3]) / 2)) / all;
        busy = true; button.classList.add('Busy');
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var g = c.getContext('2d', { willReadFrequently: true }), jobs = [], missing = 0;
        for (var x = Math.floor(px / 256); x * 256 < px + w; x++) { for (var y = Math.floor(py / 256); y * 256 < py + h; y++) {
            (function (x, y) { jobs.push(O.photoTile(z, (x % (all / 256) + all / 256) % (all / 256), y).then(function (image) { g.drawImage(image, x * 256 - px, y * 256 - py); image.close(); }, function () { missing++; })); })(x, y);
        } }
        Promise.all([scale > 1 ? new Uint8Array(w * h) : mapMask(z, px, py, w, h, metres), Promise.all(jobs)]).then(function (got) {
            if (missing > jobs.length / 3) { throw new Error('photo'); }
            var rgba = g.getImageData(0, 0, w, h).data, mask = got[0];
            for (var i = 0; i < mask.length; i++) { if (!rgba[i * 4 + 3]) { mask[i] = 1; } } // a photo that did not load
            return find({ w: w, h: h, rgba: rgba, mask: mask, metres: metres / scale }, [rgba.buffer, mask.buffer]);
        }).then(function (list) {
            busy = false; button.classList.remove('Busy');
            if (mine !== run || !on) { O.hush(); return; }
            list = list || []; var fresh = list.map(function (f) { return measure({ cut: f.cut, scale: scale, rings: f.rings.map(function (p) { return p.map(function (v, i) { return (v + (i % 2 ? py : px)) / all; }); }) }); });
            var changed = join(fresh);
            scanned.push({ area: area, z: z, scale: scale }); if (scanned.length > 40) { scanned.shift(); }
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
                f.color = same.color; f.id = same.id; f.group = same.group; f.pin = same.pin; f.before = same.before;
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
            fields = fields.filter(function (f) { if (extra > 0 && !isKept(f) && picks.indexOf(f) < 0) { extra--; return false; } return true; });
            scanned = scanned.slice(-3);
        }
        save();
        return changed;
    };
    // after moving to new ground the fields there are highlighted as well
    var still = '', stillAt = 0;
    var follow = function () {
        if (!on || busy || !O || document.hidden || performance.now() - failedAt < 15000) { return; }
        var p = O.pose, key = [p.lon.toFixed(7), p.lat.toFixed(7), Math.round(p.h), p.pitch.toFixed(3), p.heading.toFixed(3), O.box.clientWidth, O.box.clientHeight].join();
        if (key !== still) { still = key; stillAt = performance.now(); return; }
        if (!stillAt || performance.now() - stillAt < 700) { return; }
        stillAt = 0; // look once for each place the camera stops
        var a = ground(); if (!a) { return; }
        if (!aiBroken) { lookAhead(); return; }
        var x0 = a[0] + (a[2] - a[0]) * 0.14, x1 = a[2] - (a[2] - a[0]) * 0.14, y0 = a[1] + (a[3] - a[1]) * 0.14, y1 = a[3] - (a[3] - a[1]) * 0.14;
        var scale = scaleNow(), known = [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [(x0 + x1) / 2, (y0 + y1) / 2]].every(function (q) { return scanned.some(function (s) { return s.scale === scale && q[0] > s.area[0] && q[0] < s.area[2] && q[1] > s.area[1] && q[1] < s.area[3]; }); });
        if (!known) { scan(); }
    };
    setInterval(follow, 400);
    setInterval(function () { // Google 3D: another height needs another highlight
        if (!on || !O || !picks.length || !O.isGoogle() || (held && held.moved) || nextDrape || performance.now() - stillAt < 300) { return; }
        var h = O.above(), far = h > 12000 ? h : 0; if (!far !== !drapeFar || (far && (far > drapeFar * 1.5 || far < drapeFar / 3))) { draw(); }
    }, 600);

    // =====================================================================
    //  SELECTING SEVERAL, AND MERGING NEIGHBOURS
    // =====================================================================
    var metresAt = function (f) { return 40075016.686 * Math.cos(toLat(f.box[1])); };
    // metres between the edges of two fields; Infinity when they are no neighbours
    var apart = function (a, b) {
        var k = metresAt(a), most = NEAR * Math.min(scaleOf(a), scaleOf(b)), far = most / k, best = Infinity;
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
        return best <= most ? best : Infinity;
    };
    var sets = [], merged = {}; // the selection as sets of neighbours, and the merged shape of each set
    var regroup = function (edit) {
        var left = picks.slice(), gap = new Map();
        var between = function (a, b) { var m = gap.get(a); if (!m) { gap.set(a, m = new Map()); } if (!m.has(b)) { m.set(b, apart(a, b)); } return m.get(b); };
        sets = [];
        while (left.length) {
            var set = [left.shift()];
            for (var i = 0; i < set.length; i++) { left = left.filter(function (f) { if (between(set[i], f) === Infinity) { return true; } set.push(f); return false; }); }
            sets.push(set);
        }
        var kept = {}, used = {};
        sets.forEach(function (set) {
            var one = set.length < 2, group = one ? 0 : nextGroup++, color = set[0].color;
            // a merged area has one colour and one pin: those of the field picked first (a pin that has a name goes before one without)
            var pins = set.map(function (f) { return f.pin; }).filter(function (p) { return p && !used[p.id]; });
            var pin = set.pin = pins.filter(function (p) { return p.name; })[0] || pins[0] || newPin();
            used[pin.id] = 1;
            set.forEach(function (f) {
                f.group = group;
                if (one) { delete f.before; } else if (!f.before) { f.before = { color: f.color, pin: f.pin }; } // for when it is taken out again
                f.color = color; f.pin = pin;
            });
            if (one) { putPin(pin, set[0]); return; }
            set.key = set.map(function (f) { return f.id + ':' + f.size; }).sort().join();
            kept[set.key] = merged[set.key];
            if (kept[set.key]) { putPin(pin, kept[set.key]); return; }
            putPin(pin, set.reduce(function (a, b) { return b.size > a.size ? b : a; })); // until the merged shape is ready
            var k = metresAt(set[0]), b = [1, 1, 0, 0];
            set.forEach(function (f) { b = [Math.min(b[0], f.box[0]), Math.min(b[1], f.box[1]), Math.max(b[2], f.box[2]), Math.max(b[3], f.box[3])]; });
            var scale = Math.min.apply(null, set.map(scaleOf)), m = Math.max(1.2 * scale, Math.max(b[2] - b[0], b[3] - b[1]) * k / 1500), s = k / m, edge = 6, key = set.key;
            var gaps = set.map(function (f) { return set.map(function (o) { var d = f === o ? Infinity : Math.min(between(f, o), between(o, f)); return d === Infinity ? 0 : Math.min((NEAR + 8) * scale, d * 1.8 + 14 * scale) / m; }); });
            merge({ w: Math.ceil((b[2] - b[0]) * s) + 2 * edge, h: Math.ceil((b[3] - b[1]) * s) + 2 * edge, metres: m / scale, merge: { gaps: gaps, parts: set.map(function (f) { return f.rings[0].map(function (v, i) { return (v - b[i % 2]) * s + edge; }); }) } }).then(function (rings) {
                if (!(key in merged) || !rings.length) { return; } // the selection changed in the meantime
                merged[key] = measure({ rings: rings.map(function (p) { return p.map(function (v, i) { return (v - edge) / s + b[i % 2]; }); }) });
                putPin(pin, merged[key]); save(); draw(); pinsOnMap();
            }, function (error) { console.warn('Open Earth: merging fields', error); });
        });
        merged = kept;
        save(edit); draw(); show(); pinsOnMap();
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
        document.dispatchEvent(new CustomEvent('Open_Earth_Picked')); // clear.js and price.js look at what is selected
        empty.hidden = !!picks.length; body.hidden = !picks.length;
        empty.querySelector('p').textContent = on ? 'Tap a field on the map to trace it. Shift + click selects more fields.' : 'Press the Fields button on the map, then tap a field.';
        if (!picks.length) { return; }
        var color = picks[0].color || PLAIN, mixed = picks.some(function (f) { return (f.color || PLAIN) !== color; });
        var word = picks.some(function (f) { return scaleOf(f) > 1; }) ? 'area' : 'field';
        title.textContent = picks.length === 1 ? (word === 'area' ? 'Area ' : 'Field ') + picks[0].id : sets.length === 1 ? 'Merged ' + word : picks.length + ' ' + word + 's selected';
        note.textContent = picks.length === 1 ? '' : sets.length === 1 ? picks.length + ' ' + word + 's merged into one' : sets.some(function (s) { return s.length > 1; }) ? 'Neighbors are merged: ' + sets.length + ' separate areas' : '';
        chip.style.background = mixed ? 'conic-gradient(' + picks.slice(0, 6).map(function (f) { return f.color || PLAIN; }).concat(color).join() + ')' : color;
        pinRows();
        if (document.activeElement !== hex) { hex.value = mixed ? 'Mixed' : color.toUpperCase(); }
        Array.prototype.forEach.call(swatches.children, function (b) { b.classList.toggle('On', !mixed && b.dataset.color === color); });
    };
    // ---- the names of the pins, one line for each selected area ----
    var pinSvg = '<svg viewBox="0 0 24 30"><path d="M12 1C6 1 1.5 5.5 1.5 11.3 1.5 18.5 12 29 12 29s10.5-10.5 10.5-17.7C22.5 5.5 18 1 12 1z"/><circle cx="12" cy="11.3" r="4"/></svg>';
    var pinRows = function () {
        if (rows.contains(document.activeElement)) { return; } // do not pull the box away while a name is typed
        rows.innerHTML = '';
        sets.forEach(function (set) {
            var pin = set.pin, row = document.createElement('div'), b = document.createElement('button'), input = document.createElement('input');
            row.className = 'Pin_Row';
            b.className = 'Pin_Pick'; b.innerHTML = pinSvg; b.style.color = set[0].color || PLAIN; b.title = 'Pick only this area'; b.setAttribute('aria-label', 'Pick only this area');
            b.addEventListener('click', function () { choose(set[0]); });
            input.className = 'Pin_Name'; input.type = 'text'; input.maxLength = 60; input.value = pinName(pin); input.placeholder = 'ID-' + pin.id; input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('aria-label', 'Pin name');
            input.addEventListener('focus', function () { input.select(); });
            input.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { input.blur(); } });
            input.addEventListener('input', function () { var t = input.value.trim(); pin.name = t === 'ID-' + pin.id ? '' : t; pin.forAll = set.length > 1; pinsOnMap(); });
            input.addEventListener('blur', function () { input.value = pinName(pin); save('Pin name'); }); // an empty box goes back to the ID
            row.appendChild(b); row.appendChild(input); rows.appendChild(row);
        });
        pinLabel.textContent = sets.length > 1 ? 'Pins' : 'Pin';
    };

    // ---- the pins on the map: page elements that follow the ground, so their names stay sharp ----
    var layerBox = $('.Open_Earth_Pins'), pinEls = {}, spot = null;
    var pinsOnMap = function () {
        var want = {};
        if (on) {
            sets.forEach(function (set) { want[set.pin.id] = { pin: set.pin, field: set[0], color: set[0].color || PLAIN, picked: true }; });
            fields.forEach(function (f) { if (f.pin && !want[f.pin.id] && isKept(f)) { want[f.pin.id] = { pin: f.pin, field: f, color: f.color || PLAIN, picked: false }; } });
        }
        Object.keys(pinEls).forEach(function (id) { if (!want[id]) { pinEls[id].el.remove(); delete pinEls[id]; } });
        Object.keys(want).forEach(function (id) {
            var w = want[id], p = pinEls[id];
            if (!p) {
                p = pinEls[id] = { el: document.createElement('button'), heightAt: 0, height: 0 };
                p.el.className = 'Map_Pin'; p.el.innerHTML = '<span></span>' + pinSvg; p.el.style.display = 'none';
                p.el.addEventListener('click', function (e) { this.blur(); if (e.shiftKey || shift) { togglePin(p.field); } else { choose(p.field); } });
                p.el.addEventListener('contextmenu', function (e) { // right-click on a pin: its area's menu
                    e.preventDefault(); e.stopPropagation();
                    if (picks.indexOf(p.field) < 0) { choose(p.field); }
                    var r = layerBox.getBoundingClientRect(), k = layerBox.clientWidth / r.width;
                    openMenu(sets.filter(function (set) { return set.indexOf(p.field) >= 0; })[0], (e.clientX - r.left) * k, (e.clientY - r.top) * k);
                });
                p.el.addEventListener('wheel', function (e) { e.preventDefault(); O.box.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false });
                layerBox.appendChild(p.el);
            }
            p.pin = w.pin; p.field = w.field; p.picked = w.picked;
            p.el.firstChild.textContent = pinName(w.pin);
            p.el.style.color = w.color;
            p.el.classList.toggle('On', w.picked);
            if (p.x !== w.pin.x || p.y !== w.pin.y) { p.x = w.pin.x; p.y = w.pin.y; p.heightAt = 0; }
        });
        cornersOnMap();
        if (O) { O.scene.requestRender(); }
    };

    // ---- the corners of the highlighted fields (a merged area keeps the shape it was merged into) ----
    var cornerBox = $('.Field_Corners'), cornerLine = cornerBox.querySelector('polyline'), corners = [], cornerKey = '', held = null;
    var cornersOnMap = function () {
        var mine = on ? sets.filter(function (s) { return s.length === 1 && s[0].exact && s[0].rings[0].length <= 240; }).map(function (s) { return s[0]; }) : [];
        if (mine.length > 6) { mine = []; } // many fields at once: that is about colours, not corners
        var key = mine.map(function (f) { return f.id + ':' + f.rings[0].join(); }).join('|');
        if (held || key === cornerKey) { return; }
        cornerKey = key;
        corners.forEach(function (c) { c.el.remove(); }); corners = [];
        mine.forEach(function (f) {
            var n = f.rings[0].length / 2;
            for (var i = 0; i < n; i++) { corners.push(corner(f, i, false)); corners.push(corner(f, i, true)); }
        });
    };
    var reshape = function (f, ring) { f.hand = true; f.rings = [ring].concat(f.rings.slice(1)); measure(f); regroup('Change shape'); };
    var dropCorner = function (f, i) {
        if (f.rings[0].length <= 6) { O.say('A field needs at least 3 points', 2500); return; }
        reshape(f, f.rings[0].filter(function (v, k) { return k >> 1 !== i; }));
    };
    var addCorner = function (f, i, x, y) { var ring = f.rings[0].slice(); ring.splice(2 * i + 2, 0, x, y); reshape(f, ring); }; // after corner i
    // the side of a highlighted field under a click: which field, after which corner, and the exact place on it
    var sideAt = function (d, reach) {
        var best = null, x = toX(d.lon), y = toY(d.lat), done = [];
        corners.forEach(function (c) {
            if (done.indexOf(c.f) >= 0) { return; } done.push(c.f);
            for (var p = c.f.rings[0], a = 0; a < p.length; a += 2) {
                var z = (a + 2) % p.length, dx = p[z] - p[a], dy = p[z + 1] - p[a + 1], t = Math.max(0, Math.min(1, ((x - p[a]) * dx + (y - p[a + 1]) * dy) / (dx * dx + dy * dy || 1))), X = p[a] + dx * t, Y = p[a + 1] + dy * t;
                var lon = (X - 0.5) * 2 * Math.PI, lat = toLat(Y), at = C.SceneTransforms.worldToWindowCoordinates(O.scene, C.Cartesian3.fromRadians(lon, lat, O.groundHeight(lon, lat) || 0));
                var far = at ? Math.hypot(at.x - d.x, at.y - d.y) : Infinity;
                if (far <= reach && (!best || far < best.far)) { best = { f: c.f, i: a / 2, x: X, y: Y, far: far }; }
            }
        });
        return best;
    };
    document.addEventListener('Open_Earth_Double_Tap', function (e) {
        var side = on && corners.length ? sideAt(e.detail, 14) : null; if (!side) { return; }
        e.preventDefault(); // no zoom
        addCorner(side.f, side.i, side.x, side.y);
    });
    var corner = function (f, i, middle) { // middle: the dot halfway to the next corner
        var c = { f: f, i: i, middle: middle, el: document.createElement('button'), heightAt: 0, height: 0 }, lastTap = 0;
        c.el.className = 'Field_Corner' + (middle ? ' Middle' : ''); c.el.style.display = 'none'; c.el.tabIndex = -1;
        c.el.setAttribute('aria-label', middle ? 'Drag to add a corner' : 'Corner: drag to move');
        c.el.addEventListener('pointerdown', function (e) {
            if (held || (e.button && e.button !== 2)) { return; }
            e.preventDefault(); e.stopPropagation(); c.el.setPointerCapture(e.pointerId);
            held = { c: c, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, right: e.button === 2 };
        });
        c.el.addEventListener('pointermove', function (e) {
            if (!held || held.c !== c || held.id !== e.pointerId) { return; }
            e.stopPropagation(); if (held.right) { return; }
            if (!held.moved && Math.hypot(e.clientX - held.x, e.clientY - held.y) < (e.pointerType === 'mouse' ? 3 : 8)) { return; }
            var r = O.box.getBoundingClientRect(), g = O.groundUnder((e.clientX - r.left) * O.box.clientWidth / r.width, (e.clientY - r.top) * O.box.clientHeight / r.height);
            if (!g) { return; }
            var ring = f.rings[0];
            if (!held.moved) {
                held.moved = true; f.hand = true; c.el.classList.add('Held');
                f.rings = [ring = ring.slice()].concat(f.rings.slice(1));
                if (c.middle) { c.middle = false; c.i++; ring.splice(2 * c.i, 0, 0, 0); corners.forEach(function (o) { if (o !== c && o.f === f && o.i >= c.i) { o.i++; } }); }
            }
            var b = layerBox.getBoundingClientRect(), k = layerBox.clientWidth / b.width, near = 16, onto = null;
            corners.forEach(function (o) { // over another corner of this field: it sticks to it, and letting go makes them one
                if (o === c || o.middle || o.f !== f || !o.at || ring.length <= 6) { return; }
                var d = Math.hypot((e.clientX - b.left) * k - o.at[0], (e.clientY - b.top) * k - o.at[1]); if (d < near) { near = d; onto = o; }
            });
            if (held.onto !== onto) { if (held.onto) { held.onto.el.classList.remove('Merge'); } if (onto) { onto.el.classList.add('Merge'); } held.onto = onto; }
            ring[2 * c.i] = onto ? ring[2 * onto.i] : toX(g.longitude); ring[2 * c.i + 1] = onto ? ring[2 * onto.i + 1] : toY(g.latitude); c.heightAt = 0;
            O.scene.requestRender();
        });
        var drop = function (e) {
            if (!held || held.c !== c || held.id !== e.pointerId) { return; }
            var moved = held.moved, right = held.right, onto = held.onto; held = null; if (onto) { onto.el.classList.remove('Merge'); } c.el.classList.remove('Held'); cornerLine.setAttribute('points', '');
            if (moved) { if (onto) { dropCorner(f, c.i); } else { measure(f); regroup('Move corner'); } return; }
            if (e.type !== 'pointerup') { return; }
            if (right) { if (!c.middle) { dropCorner(f, c.i); } return; }
            var twice = performance.now() - lastTap < 400; lastTap = performance.now();
            if (!twice) { return; }
            if (c.middle) { var p = f.rings[0], a = 2 * c.i, z = (a + 2) % p.length; addCorner(f, c.i, (p[a] + p[z]) / 2, (p[a + 1] + p[z + 1]) / 2); }
            else if (e.pointerType === 'touch') { dropCorner(f, c.i); } // a finger has no right-click
        };
        c.el.addEventListener('pointerup', drop); c.el.addEventListener('pointercancel', drop);
        c.el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
        c.el.addEventListener('wheel', function (e) { e.preventDefault(); O.box.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false });
        cornerBox.appendChild(c.el);
        return c;
    };
    var cornerSpot = null;
    var moveCorners = function () { // after every picture of the Earth
        if (!corners.length) { return; }
        var now = performance.now(), hide = O.above() > FARTHEST, k = layerBox.clientWidth / O.box.clientWidth, w = O.box.clientWidth, h = O.box.clientHeight, seen = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, O.scene.camera.positionWC);
        corners.forEach(function (c) {
            var p = c.f.rings[0], n = p.length, a = 2 * c.i % n, b = (a + 2) % n, x = c.middle ? (p[a] + p[b]) / 2 : p[a], y = c.middle ? (p[a + 1] + p[b + 1]) / 2 : p[a + 1];
            c.at = null;
            if (hide) { return; }
            if (!c.heightAt || now - c.heightAt > 1500 || c.x !== x || c.y !== y) {
                var lon = (x - 0.5) * 2 * Math.PI, lat = toLat(y), g = O.groundHeight(lon, lat); if (g !== undefined) { c.height = g; }
                c.x = x; c.y = y; c.heightAt = now + Math.random() * 500; c.world = C.Cartesian3.fromRadians(lon, lat, c.height);
            }
            if (!seen.isPointVisible(c.world)) { return; }
            var at = cornerSpot = C.SceneTransforms.worldToWindowCoordinates(O.scene, c.world, cornerSpot || undefined);
            if (at && at.x > -20 && at.y > -20 && at.x < w + 20 && at.y < h + 20) { c.at = [at.x * k, at.y * k]; }
        });
        var spots = {}; corners.forEach(function (c) { if (!c.middle) { spots[c.f.id + ':' + c.i] = c.at; } });
        var crowded = {}; if (O.above() > 12000) { corners.forEach(function (c) { // no dots on an area that is only a speck from here
            if (c.middle || crowded[c.f.id] !== undefined) { return; }
            var l = [], n = c.f.rings[0].length / 2; for (var i = 0; i < n; i++) { if (spots[c.f.id + ':' + i]) { l.push(spots[c.f.id + ':' + i]); } }
            crowded[c.f.id] = l.length === n && [0, 1].every(function (d) { var v = l.map(function (p) { return p[d]; }); return Math.max.apply(null, v) - Math.min.apply(null, v) < 50; });
        }); }
        corners.forEach(function (c) {
            var show = !!c.at && !crowded[c.f.id];
            if (show && c.middle) { // only where there is room for it, and not while a corner is moving
                var n = c.f.rings[0].length / 2, a = spots[c.f.id + ':' + c.i], b = spots[c.f.id + ':' + (c.i + 1) % n];
                show = !(held && held.moved) && !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1]) > 70;
            }
            c.el.style.display = show ? '' : 'none';
            if (show) { c.el.style.transform = 'translate(' + c.at[0].toFixed(1) + 'px,' + c.at[1].toFixed(1) + 'px) translate(-50%,-50%)'; }
        });
        if (held && held.moved) { // the new sides, until the highlight is drawn again
            var f = held.c.f, m = f.rings[0].length / 2, line = [-1, 0, 1].map(function (d) { return spots[f.id + ':' + (held.c.i + d + m) % m]; }).filter(Boolean);
            cornerLine.style.stroke = f.color || PLAIN; cornerLine.setAttribute('points', line.join(' '));
        }
    };
    var togglePin = function (f) { // Shift + click on a pin: the whole area in or out
        var area = whole(f);
        picks = picks.indexOf(f) >= 0 ? picks.filter(function (o) { return area.indexOf(o) < 0; }) : picks.concat(area);
        regroup('Merge fields');
        if (picks.length && window.Open_Earth_Shell) { window.Open_Earth_Shell.showRight(); }
    };
    var movePins = function () { // after every picture of the Earth
        var ids = Object.keys(pinEls); if (!ids.length) { return; }
        var now = performance.now(), above = O.above(), k = layerBox.clientWidth / O.box.clientWidth, seen = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, O.scene.camera.positionWC);
        ids.forEach(function (id) {
            var p = pinEls[id], at = null;
            if (above < 60000 || (above < FARTHEST && (p.picked || above < 60000 * scaleOf(p.field)))) {
                if (!p.heightAt || now - p.heightAt > 1000) { // the ground gets finer while it loads
                    var g = new C.Cartographic((p.x - 0.5) * 2 * Math.PI, toLat(p.y)), h = O.groundHeight(g.longitude, g.latitude);
                    if (h !== undefined) { p.height = h; }
                    p.heightAt = now; p.world = C.Cartesian3.fromRadians(g.longitude, g.latitude, p.height);
                }
                if (seen.isPointVisible(p.world)) { at = spot = C.SceneTransforms.worldToWindowCoordinates(O.scene, p.world, spot || undefined); }
            }
            if (!at || at.x < -100 || at.y < -20 || at.x > O.box.clientWidth + 100 || at.y > O.box.clientHeight + 80) { p.el.style.display = 'none'; return; }
            p.el.style.display = '';
            p.el.style.transform = 'translate(' + (at.x * k).toFixed(1) + 'px,' + (at.y * k).toFixed(1) + 'px) translate(-50%,-100%)';
        });
    };
    var paint = function (color, group) {
        if (!picks.length) { return; }
        picks.forEach(function (f) { f.color = color; if (f.before) { f.before.color = color; } });
        show(); drawSoon(); save('Color', group); pinsOnMap();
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
            var old = f.before || {}, shared = f.group ? f.pin : null;
            if (f.before) { f.color = f.before.color; } // it gets its own colour and pin back
            f.group = 0; delete f.before;
            if (shared && shared.name && !shared.forAll && old.pin === shared) { // it brought its name along: the name leaves with it
                picks.forEach(function (o) { if (o.pin === shared) { o.pin = o.before && o.before.pin !== shared ? o.before.pin : null; } });
            } else if (shared) { f.pin = old.pin && old.pin.id !== shared.id ? old.pin : newPin(); putPin(f.pin, f); }
        } else { picks = picks.concat(whole(f)); }
        regroup('Merge fields');
        if (picks.length && window.Open_Earth_Shell) { window.Open_Earth_Shell.showRight(); }
    };
    // the field under a tap; if that ground was not looked at yet, look first
    var taps = 0; // the last tap decides what is highlighted, also when an earlier one takes longer
    var pickAt = function (at, looked) {
        var hit = null; if (!at.scale) { at.scale = scaleNow(); }
        var fits = function (f) { // a speck from here, or so big that this place is only a bit of it: that is not what was meant
            var wide = Math.max(f.box[2] - f.box[0], f.box[3] - f.box[1]) * metresAt(f), least = at.scale > 1 ? NEARBY * at.scale / 40 : 0;
            return wide >= least && (scaleOf(f) <= at.scale || wide < NEARBY * at.scale * 4.5);
        };
        fields.forEach(function (f) { // an exact outline goes before one from the colour search
            if (inside(f, at.x, at.y) && fits(f) && (!hit || (f.exact ? 1 : 0) > (hit.exact ? 1 : 0) || (!f.exact === !hit.exact && f.size < hit.size))) { hit = f; }
        });
        if (hit && !hit.exact && !aiBroken && !isKept(hit) && picks.indexOf(hit) < 0) { hit = null; } // trace it properly
        if (!looked) { at.turn = ++taps; }
        if (!at.shift) { asked = []; }
        if (hit) {
            if (at.shift) { addOrRemove(hit); } else { choose(hit); }
            if (!hit.exact && !aiBroken && picks.indexOf(hit) >= 0) { traceTap(at, hit); } // from before the exact tracing: it gets its exact outline now
            return;
        }
        var seen = scanned.some(function (s) { return s.scale === at.scale && at.x > s.area[0] && at.x < s.area[2] && at.y > s.area[1] && at.y < s.area[3]; });
        if (!at.shift) { choose(null); } // a Shift + click beside a field keeps the selection
        if (!aiBroken && !looked) { traceTap(at); return; }
        if (looked || (seen && !busy)) { O.say(at.scale > 1 ? 'No clear area found there' : 'No field found there', 2500); return; }
        asked.push(at); O.say(at.scale > 1 ? 'Finding the area...' : 'Finding the field...');
        if (!busy) { scan(); }
    };
    // ---- the right-click menu ----
    var menu = $('.Area_Menu'), menuSet = null;
    var closeMenu = function () { menu.hidden = true; menuSet = null; };
    var openMenu = function (set, x, y) {
        if (!set) { return; }
        menuSet = set; menu.hidden = false;
        menu.style.left = Math.max(4, Math.min(x, layerBox.clientWidth - menu.offsetWidth - 4)) + 'px';
        menu.style.top = Math.max(4, Math.min(y, layerBox.clientHeight - menu.offsetHeight - 4)) + 'px';
    };
    // the whole area goes: highlight, colour, merge, name and pin. The land itself can be picked again as plain fields
    var deleteArea = function (set) {
        set.forEach(function (f) { if (f.hand) { f.hand = f.exact = false; } f.color = undefined; f.group = 0; f.pin = null; delete f.before; });
        picks = picks.filter(function (f) { return set.indexOf(f) < 0; });
        regroup('Delete area');
        O.say('Area deleted', 2500);
    };
    $('.Area_Delete').addEventListener('click', function () {
        var set = menuSet; closeMenu();
        // the selection may have been put together again (better shapes) while the menu was open
        if (set) { set = sets.filter(function (s) { return s === set || s.pin === set.pin; })[0]; }
        if (set) { deleteArea(set); }
    });
    menu.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('Open_Earth_Right_Click', function (e) {
        if (!on) { return; }
        var x = toX(e.detail.lon), y = toY(e.detail.lat), k = layerBox.clientWidth / O.box.clientWidth;
        openMenu(sets.filter(function (set) {
            return (merged[set.key] && inside(merged[set.key], x, y)) || set.some(function (f) { return inside(f, x, y); });
        })[0], e.detail.x * k, e.detail.y * k);
    });
    // anything else puts the menu away
    document.addEventListener('pointerdown', function (e) { if (!menu.hidden && !menu.contains(e.target)) { closeMenu(); } }, true);
    document.addEventListener('wheel', function () { if (!menu.hidden) { closeMenu(); } }, { capture: true, passive: true });
    document.addEventListener('keydown', function (e) {
        if (menu.hidden || menu.contains(e.target) && e.key !== 'Escape') { return; }
        closeMenu();
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); }
    }, true);
    window.addEventListener('blur', closeMenu);

    var toggle = function () {
        if (!O) { return; }
        if (!on && !ground()) { O.say('Zoom in a little to pick an area', 4000); return; }
        on = !on; closeMenu();
        button.classList.toggle('On', on); button.setAttribute('aria-pressed', on);
        if (on) { clearTimeout(aiRest); failedAt = 0; O.say(scaleNow() > 1 ? 'Tap an area to trace it, like an island or a forest. Zoom in for single fields' : 'Tap a field to trace it. Shift + click selects more', 4000); scan(); stillAt = 0; } else { restAi(); run++; busy = false; button.classList.remove('Busy'); picks = []; sets = []; asked = []; O.hush(); draw(); }
        show(); pinsOnMap();
    };
    button.addEventListener('click', function () { toggle(); this.blur(); });
    // Shift on the keyboard together with a finger on the screen counts too
    var shift = false;
    window.addEventListener('keydown', function (e) { if (e.key === 'Shift') { shift = true; } }, true);
    window.addEventListener('keyup', function (e) { if (e.key === 'Shift') { shift = false; } }, true);
    window.addEventListener('blur', function () { shift = false; });
    document.addEventListener('Open_Earth_Tap', function (e) {
        if (on && corners.length && e.detail.x !== undefined && sideAt(e.detail, e.detail.finger ? 14 : 9)) { return; } // on a side: maybe the first half of a double-click, the selection stays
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
        paint('#' + f(0) + f(8) + f(4), 'hue');
    });
    hex.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Enter') { hex.blur(); } });
    hex.addEventListener('input', function () { var m = hex.value.trim().match(/^#?([0-9a-f]{6})$/i); if (m) { paint('#' + m[1].toLowerCase(), 'hex'); } });
    hex.addEventListener('blur', show);

    document.addEventListener('Open_Earth_Ready', function () { O = window.Sozin_Open_Earth.tools; C = window.Cesium; O.scene.postRender.addEventListener(movePins); O.scene.postRender.addEventListener(moveCorners); });
    // switching between the scan city and Google 3D takes the highlights along
    document.addEventListener('Open_Earth_View', function () { if (!O) { return; } Object.keys(pinEls).forEach(function (id) { pinEls[id].heightAt = 0; }); corners.forEach(function (c) { c.heightAt = 0; }); draw(); });
    window.Open_Earth_Fields = { toggle: toggle, isOn: function () { return on; }, closeMenu: function () { var was = !menu.hidden; closeMenu(); return was; }, picked: function () { return picks; }, shapes: shapes, list: function () { return fields; }, inside: inside, shared: shared, measure: measure, choose: choose,
        areas: function () { // the selected areas, each with its pin, name and shape
            return sets.map(function (set) { var m = set.length > 1 && merged[set.key]; return { id: set.pin.id, name: pinName(set.pin), x: set.pin.x, y: set.pin.y, shapes: m ? [m] : set }; });
        },
        find: function (text) { // one area by its ID (12345678 or ID-12345678) or its name, also when it is not selected
            var t = text.trim().toLowerCase(), id = t.replace(/^id[\s-]*/, '');
            var by = function (ok) { return sets.map(function (s) { return s[0]; }).concat(fields).filter(function (f) { return f.pin && ok(f.pin); })[0]; };
            var f = by(function (p) { return p.id === id; }) || by(function (p) { return p.name.trim().toLowerCase() === t; }); if (!f) { return null; }
            var set = sets.filter(function (s) { return s.indexOf(f) >= 0; })[0], all = set ? set.slice() : whole(f), m = set && set.length > 1 && merged[set.key];
            return { id: f.pin.id, name: pinName(f.pin), x: f.pin.x, y: f.pin.y, shapes: m ? [m] : all, fields: all };
        },
        keep: function () { save(); pinsOnMap(); } }; // after buying: a bought area is remembered
    // ---- undo and redo (history.js): a copy of every field, its pin and the selection. Outlines are never changed in place, so they are shared ----
    window.Open_Earth_History.add('fields', {
        busy: function () { return !!(held && held.moved); },
        copy: function () {
            return { picks: picks.slice(), list: fields.map(function (f) { var p = f.pin; return { f: f, id: f.id, color: f.color, group: f.group, hand: f.hand, exact: f.exact, cut: f.cut, rings: f.rings, before: f.before, pin: p, name: p && p.name, x: p && p.x, y: p && p.y, all: p && p.forAll }; }) };
        },
        same: function (a, b) { // only what is kept counts, and group numbers change all the time
            var key = function (s) {
                var groups = {}, n = 0;
                return s.list.filter(function (o) { return o.color || o.group || o.hand || o.name; }).map(function (o) { if (o.group && !groups[o.group]) { groups[o.group] = ++n; } return [o.id, o.color, groups[o.group] || 0, !!o.hand, o.hand ? o.rings[0].join() : '', o.pin && o.pin.id, o.name].join('|'); }).join('\n');
            };
            return key(a) === key(b);
        },
        put: function (s) {
            closeMenu(); run++; busy = false; asked = []; if (!tracing) { button.classList.remove('Busy'); } // a tracing that is still running belongs to the old state
            fields = s.list.map(function (o) {
                var f = o.f; f.id = o.id; f.color = o.color; f.group = o.group; f.hand = o.hand; f.exact = o.exact; f.cut = o.cut; f.rings = o.rings; f.pin = o.pin;
                if (o.before) { f.before = o.before; } else { delete f.before; }
                if (o.pin) { o.pin.name = o.name; o.pin.x = o.x; o.pin.y = o.y; o.pin.forAll = o.all; }
                return measure(f);
            });
            picks = on ? s.picks.slice() : [];
            regroup();
        }
    });
    show();
})();
