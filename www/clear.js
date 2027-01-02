/* Open Earth - Clear selected area, and Clear building in selected area (the buttons under "AI Builder").
   Clearing hides what stands on the ground and shows bare soil there: the area with everything on it, or only its mapped buildings.
   In Google 3D the piece is cut out of Google's city and a sheet of ground is laid into the hole, at the height of the ground around it.
   In Scan city the buildings and trees are left out, and the soil is painted over the photo.
   Nothing is lost: what was cleared is kept on this tablet as a list, and pressing the same button again puts it back. The clearing itself
   uses no AI; the price of the work does (costs.js). */
(function () {
    'use strict';
    var NAME = 'Open_Earth_Cleared', MOST = 60, EARTH = 40075016.686, F = window.Open_Earth_Fields, O = null, C = null;
    var buttons = { area: document.querySelector('[data-action="clear"]'), building: document.querySelector('[data-action="building"]') };
    var words = { area: ['Clear selected area', 'Put selected area back'], building: ['Clear building in selected area', 'Put building back'] };
    var list = [], paint = null, busy = false; // list: { kind, ring, x, y, box, h } - h: ground heights around it in Google 3D
    var toLon = function (x) { return (x - 0.5) * 2 * Math.PI; }, toLat = function (y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y))); };
    var scale = function (y) { return EARTH * Math.cos(toLat(y)); }; // metres in one map number
    var shape = function (ring) { return F.measure({ rings: [ring] }); };
    var save = function () { try { localStorage.setItem(NAME, JSON.stringify(list.map(function (c) { return { k: c.kind, r: c.ring.map(function (v) { return Math.round(v * 1e10) / 1e10; }), x: c.x, y: c.y, h: c.h || 0 }; }))); } catch (e) { /* storage is full or off */ } };
    var item = function (kind, ring, x, y, h) { var s = shape(ring); return { kind: kind, ring: ring, x: x, y: y, h: h || null, rings: s.rings, box: s.box, size: s.size }; };
    try { (JSON.parse(localStorage.getItem(NAME) || '[]') || []).forEach(function (s) { if (s.r && s.r.length >= 6) { list.push(item(s.k, s.r, s.x, s.y, s.h)); } }); } catch (e) { list = []; }

    // ================= outlines =================
    // an outline in metres moved outwards by d
    var wider = function (p, d) {
        var a = 0, out = [], n = p.length, i, q;
        for (i = 0; i < n; i++) { q = p[(i + 1) % n]; a += p[i][0] * q[1] - p[i][1] * q[0]; }
        var s = a > 0 ? 1 : -1;
        for (i = 0; i < n; i++) {
            var u = p[(i + n - 1) % n], v = p[i], w = p[(i + 1) % n], ax = v[0] - u[0], ay = v[1] - u[1], bx = w[0] - v[0], by = w[1] - v[1], la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
            var nx = ay / la + by / lb, ny = -ax / la - bx / lb, k = Math.max(0.5, 1 + (ax * bx + ay * by) / (la * lb));
            out.push([v[0] + nx * d * s / k, v[1] + ny * d * s / k]);
        }
        return out;
    };
    var tidy = function (p) { // without the closing point, double points and points on a straight side
        var changed = true;
        while (changed && p.length > 4) {
            changed = false;
            for (var i = 0; i < p.length && p.length > 4; i++) {
                var u = p[(i + p.length - 1) % p.length], v = p[i], w = p[(i + 1) % p.length], ax = v[0] - u[0], ay = v[1] - u[1], bx = w[0] - v[0], by = w[1] - v[1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
                if (la < 0.8 || Math.abs(ax * by - ay * bx) < 0.1 * la * lb) { p.splice(i--, 1); changed = true; }
            }
        }
        return p;
    };
    var metres = function (ring, x, y) { var k = scale(y), out = []; for (var i = 0; i < ring.length; i += 2) { out.push([(ring[i] - x) * k, (y - ring[i + 1]) * k]); } return out; };
    var numbers = function (p, x, y) { var k = scale(y), out = []; p.forEach(function (q) { out.push(x + q[0] / k, y - q[1] / k); }); return out; };

    // ================= the soil =================
    var soils = {};
    var soil = function (size) { // a picture of bare ground that fits against itself on every side
        if (soils[size]) { return soils[size]; }
        var c = document.createElement('canvas'), g, seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        c.width = c.height = size; g = c.getContext('2d'); g.fillStyle = '#8d7c63'; g.fillRect(0, 0, size, size);
        var blob = function (r, color) {
            var x = rnd() * size, y = rnd() * size;
            [-size, 0, size].forEach(function (dx) { [-size, 0, size].forEach(function (dy) {
                if (x + dx < -r || y + dy < -r || x + dx > size + r || y + dy > size + r) { return; }
                var f = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r); f.addColorStop(0, color); f.addColorStop(1, color.replace(/[\d.]+\)$/, '0)')); g.fillStyle = f; g.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r);
            }); });
        };
        for (var i = 0; i < 70; i++) { blob(size * (0.05 + 0.16 * rnd()), ['rgba(110,94,72,0.30)', 'rgba(164,147,120,0.28)', 'rgba(122,118,82,0.22)'][(rnd() * 3) | 0]); }
        for (i = 0; i < size * 5; i++) { g.fillStyle = rnd() < 0.5 ? 'rgba(70,58,42,0.16)' : 'rgba(200,184,156,0.16)'; var s = 1 + rnd() * 1.6; g.fillRect(rnd() * size, rnd() * size, s, s); }
        return soils[size] = c;
    };
    // Scan city: painted over the satellite photo
    var Soil = function () {
        this.tilingScheme = new C.WebMercatorTilingScheme(); this.rectangle = this.tilingScheme.rectangle;
        this.tileWidth = this.tileHeight = 256; this.minimumLevel = 0; this.maximumLevel = 20; this.hasAlphaChannel = true;
        this.errorEvent = new C.Event(); this.credit = undefined; this.proxy = undefined; this.tileDiscardPolicy = undefined;
        this.list = list.slice();
        var b = [1, 1, 0, 0]; this.list.forEach(function (c) { b = [Math.min(b[0], c.box[0]), Math.min(b[1], c.box[1]), Math.max(b[2], c.box[2]), Math.max(b[3], c.box[3])]; });
        this.rectangle = new C.Rectangle(toLon(b[0] - 1e-7), toLat(b[3] + 1e-7), toLon(b[2] + 1e-7), toLat(b[1] - 1e-7));
    };
    Soil.prototype.getTileCredits = function () { return undefined; };
    Soil.prototype.pickFeatures = function () { return undefined; };
    Soil.prototype.requestImage = function (x, y, level) {
        var c = document.createElement('canvas'), n = Math.pow(2, level), k = 256 * n, x0 = x / n, y0 = y / n; c.width = c.height = 256;
        if (level < 12) { return Promise.resolve(c); }
        var g = c.getContext('2d'); g.fillStyle = g.createPattern(soil(256), 'repeat');
        this.list.forEach(function (s) {
            if (s.box[2] < x0 || s.box[0] > x0 + 1 / n || s.box[3] < y0 || s.box[1] > y0 + 1 / n) { return; }
            g.beginPath(); for (var i = 0; i < s.ring.length; i += 2) { g[i ? 'lineTo' : 'moveTo']((s.ring[i] - x0) * k, (s.ring[i + 1] - y0) * k); } g.closePath(); g.fill();
        });
        return Promise.resolve(c);
    };
    var paintSoil = function () {
        if (paint) { O.scene.imageryLayers.remove(paint, true); paint = null; }
        if (list.length) { paint = O.scene.imageryLayers.addImageryProvider(new Soil(), O.scene.imageryLayers.indexOf(O.photo) + 1); }
    };

    // ================= the sheet of ground in Google 3D =================
    var along = function (c) { // places around the outline, in metres from the middle, where the ground is measured
        var p = metres(c.ring, c.x, c.y), out = [], total = 0, i, q;
        for (i = 0; i < p.length; i++) { q = p[(i + 1) % p.length]; total += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]); }
        var step = Math.max(3, total / 64);
        for (i = 0; i < p.length; i++) { q = p[(i + 1) % p.length]; var n = Math.max(1, Math.round(Math.hypot(q[0] - p[i][0], q[1] - p[i][1]) / step)); for (var j = 0; j < n; j++) { out.push([p[i][0] + (q[0] - p[i][0]) * j / n, p[i][1] + (q[1] - p[i][1]) * j / n]); } }
        return { at: out, step: step };
    };
    var sheet = function (pts, hs) { // the plane z = a + b x + c y that fits the low ground best; cars and trees stand above it and do not count
        var use = pts.map(function (p, i) { return i; }), a = 0, b = 0, c = 0;
        for (var turn = 0; turn < 8; turn++) {
            var n = use.length, sx = 0, sy = 0, sz = 0, xx = 0, xy = 0, yy = 0, xz = 0, yz = 0;
            use.forEach(function (i) { sx += pts[i][0]; sy += pts[i][1]; sz += hs[i]; }); sx /= n; sy /= n; sz /= n;
            use.forEach(function (i) { var x = pts[i][0] - sx, y = pts[i][1] - sy, z = hs[i] - sz; xx += x * x; xy += x * y; yy += y * y; xz += x * z; yz += y * z; });
            var det = xx * yy - xy * xy;
            if (n < 6 || det < 1e-6 * (xx + yy) * (xx + yy)) { b = c = 0; } else { b = (xz * yy - yz * xy) / det; c = (yz * xx - xz * xy) / det; }
            a = sz - b * sx - c * sy;
            var rest = pts.map(function (p, i) { return hs[i] - a - b * p[0] - c * p[1]; }), mid = rest.slice().sort(function (u, v) { return u - v; })[rest.length >> 1];
            var next = pts.map(function (p, i) { return i; }).filter(function (i) { return rest[i] < Math.max(0, mid) + 0.4; });
            if (next.length < Math.max(4, pts.length * 0.2)) { break; }
            use = next;
        }
        return [a, b, c];
    };
    var asked = false;
    var measureGround = function () { // fills in the heights of what was cleared, near the camera and a few places at a time
        asked = false;
        if (!O || !O.isGoogle()) { return; }
        var p = O.pose, px = p.lon / (2 * Math.PI) + 0.5, start = performance.now(), wait = false, done = false;
        list.forEach(function (c) {
            if (c.h || Math.hypot(c.x - px, c.y - (1 - Math.log(Math.tan(p.lat) + 1 / Math.cos(p.lat)) / Math.PI) / 2) * scale(c.y) > 4000 || O.above() > 4000) { return; }
            var m = c.m = c.m || { a: along(c), h: [], tries: 0 };
            while (m.h.length < m.a.at.length && performance.now() - start < 25) {
                var q = numbers([m.a.at[m.h.length]], c.x, c.y); m.h.push(O.cityHeight(toLon(q[0]), toLat(q[1])));
            }
            if (m.h.length < m.a.at.length) { wait = true; return; }
            var good = m.h.filter(function (h) { return h !== undefined && h > -600; });
            if (good.length < m.h.length * 0.6 && ++m.tries < 40) { m.h = []; wait = true; return; } // Google's city is still loading there
            var soft = m.a.at.map(function (at) { var q = numbers([at], c.x, c.y); return O.groundHeight(toLon(q[0]), toLat(q[1])); });
            if (good.length < 4 && soft.some(function (h) { return h === undefined; })) { m.h = []; wait = true; return; }
            var hs = m.h.map(function (h, i) { return h !== undefined && h > -600 ? h : good.length ? null : soft[i]; });
            var ids = hs.map(function (h, i) { return i; }).filter(function (i) { return hs[i] !== null; }), flat = sheet(ids.map(function (i) { return m.a.at[i]; }), ids.map(function (i) { return hs[i]; }));
            var rest = hs.map(function (h, i) { return h === null ? 0 : h - flat[0] - flat[1] * m.a.at[i][0] - flat[2] * m.a.at[i][1]; }), n = rest.length, reach = Math.min(n >> 2, Math.ceil(7 / m.a.step));
            var low = rest.map(function (r, i) { for (var j = -reach; j <= reach; j++) { r = Math.min(r, rest[(i + j + n) % n]); } return Math.max(-4, Math.min(4, r)); });
            c.h = low.map(function (r, i) { return +((r + low[(i + 1) % n] + low[(i + n - 1) % n]) / 3 + flat[0] + flat[1] * m.a.at[i][0] + flat[2] * m.a.at[i][1]).toFixed(2); });
            c.flat = flat; delete c.m; done = true;
        });
        if (done) { save(); cut(); }
        if (wait) { measureSoon(); }
    };
    var measureSoon = function () { if (!asked) { asked = true; setTimeout(measureGround, 60); } };
    var lay = function (c) { // the sheet itself
        var a = along(c).at, h = c.h; if (h.length !== a.length) { c.h = null; return null; }
        var flat = c.flat || (c.flat = sheet(a, h)), rest = h.map(function (v, i) { return v - flat[0] - flat[1] * a[i][0] - flat[2] * a[i][1]; });
        var height = function (x, y) { // between the measured places
            var s = 0, w = 0; for (var i = 0; i < a.length; i++) { var d = (a[i][0] - x) * (a[i][0] - x) + (a[i][1] - y) * (a[i][1] - y) + 0.05; d = 1 / (d * Math.sqrt(d)); s += rest[i] * d; w += d; }
            return flat[0] + flat[1] * x + flat[2] * y + s / w;
        };
        c.at = height; // build.js stands its buildings and roads on this sheet
        var rim = wider(metres(c.ring, c.x, c.y), 0.1), b = [1e9, 1e9, -1e9, -1e9]; rim.forEach(function (p) { b = [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]; });
        var wide = Math.max(b[2] - b[0], b[3] - b[1]), step = Math.max(4, wide / 24), pts = rim.slice(), known = {}, tri = [], skirt = [];
        var half = function (i, j) { var k = i < j ? i + ',' + j : j + ',' + i; if (known[k] === undefined) { known[k] = pts.push([(pts[i][0] + pts[j][0]) / 2, (pts[i][1] + pts[j][1]) / 2]) - 1; } return known[k]; };
        var far = function (i, j) { return Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) > step; };
        var split = function (i, j, k, deep) { // sides that are too long get a point in the middle, the same one in both triangles beside it
            var p = deep < 12 && far(i, j), q = deep < 12 && far(j, k), r = deep < 12 && far(k, i), n = p + q + r, d = deep + 1;
            if (!n) { tri.push(i, j, k); return; }
            if (n === 3) { var x = half(i, j), y = half(j, k), z = half(k, i); split(i, x, z, d); split(x, j, y, d); split(z, y, k, d); split(x, y, z, d); return; }
            if (n === 1) { if (q) { split(j, k, i, deep); } else if (r) { split(k, i, j, deep); } else { x = half(i, j); split(i, x, k, d); split(x, j, k, d); } return; }
            if (!p) { split(j, k, i, deep); return; } if (!q) { split(k, i, j, deep); return; } // now i-j and j-k are the long ones
            x = half(i, j); y = half(j, k); split(x, j, y, d); split(i, x, y, d); split(i, y, k, d);
        };
        var first = C.PolygonPipeline.triangulate(rim.map(function (p) { return new C.Cartesian2(p[0], p[1]); }), []);
        for (var t = 0; t < first.length; t += 3) { split(first[t], first[t + 1], first[t + 2], 0); }
        var walk = function (i, j) { if (known[i < j ? i + ',' + j : j + ',' + i] !== undefined) { var m = half(i, j); walk(i, m); walk(m, j); } else { skirt.push([i, j]); } };
        for (t = 0; t < rim.length; t++) { walk(t, (t + 1) % rim.length); }
        var pos = [], st = [], put = function (p, z) { var q = numbers([p], c.x, c.y), w = C.Cartesian3.fromRadians(toLon(q[0]), toLat(q[1]), z); pos.push(w.x, w.y, w.z); st.push((p[0] - b[0]) / wide, (p[1] - b[1]) / wide); return pos.length / 3 - 1; };
        pts.forEach(function (p) { put(p, p.z = height(p[0], p[1])); });
        skirt.forEach(function (s) { var u = put(pts[s[0]], pts[s[0]].z - 4), v = put(pts[s[1]], pts[s[1]].z - 4); tri.push(s[0], s[1], v, s[0], v, u); }); // a rim down into the ground, so no gap shows
        var g = new C.Geometry({
            attributes: { position: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: new Float64Array(pos) }), st: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array(st) }),
                normal: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: new Float32Array(pos.length).map(function (v, i) { return pos[i] / 6378137; }) }) },
            indices: C.IndexDatatype.createTypedArray(pos.length / 3, tri), primitiveType: C.PrimitiveType.TRIANGLES, boundingSphere: C.BoundingSphere.fromVertices(pos)
        });
        return O.scene.primitives.add(new C.Primitive({
            geometryInstances: new C.GeometryInstance({ geometry: g }), asynchronous: false, allowPicking: false,
            appearance: new C.MaterialAppearance({ flat: true, translucent: false, closed: false, faceForward: true, material: C.Material.fromType('Image', { image: soil(wide > 60 ? 1024 : 512) }) })
        }));
    };
    var cut = function () { // the hole and the sheet in it go together: no hole before the ground around it is measured
        var google = O.isGoogle(), now = google ? list.filter(function (c) { return c.h; }) : list;
        list.concat(old).forEach(function (c) { if (c.sheet && now.indexOf(c) < 0) { O.scene.primitives.remove(c.sheet); c.sheet = null; } }); old = [];
        now.forEach(function (c) { if (google && !c.sheet) { c.sheet = lay(c); } if (c.sheet) { c.sheet.show = google; } });
        if (google) { now = now.filter(function (c) { return c.sheet; }); }
        O.clip(now.map(function (c) { var out = []; for (var i = 0; i < c.ring.length; i += 2) { out.push(toLon(c.ring[i]), toLat(c.ring[i + 1])); } return out; }));
        O.scene.requestRender();
    };
    var old = [];
    var refresh = function (items, edit) { // after a change: items were added or taken away
        window.Open_Earth_History.note('clear', edit); save(); paintSoil(); cut(); measureGround();
        items.forEach(function (c) { O.redraw(c.box); }); state(); document.dispatchEvent(new CustomEvent('Open_Earth_Cleared'));
    };

    // ================= the buttons =================
    var mine = function (kind) { // what was cleared of this kind inside the selected areas
        var shapes = []; F.areas().forEach(function (a) { shapes = shapes.concat(a.shapes); });
        return list.filter(function (c) { return c.kind === kind && shapes.some(function (s) { return F.shared(c, s) > 0.5; }); });
    };
    var owned = function () { return window.Open_Earth_Buy.owns(F.picked()); }; // only land that was bought can be cleared (buy.js)
    var state = function () {
        var any = F.areas().length > 0, mayUse = any && owned();
        Object.keys(buttons).forEach(function (k) {
            var back = any && mine(k).length > 0;
            buttons[k].lastElementChild.textContent = words[k][back ? 1 : 0]; buttons[k].classList.toggle('Back', back); buttons[k].classList.toggle('Dim', !mayUse); buttons[k].disabled = !mayUse; buttons[k].title = mayUse ? '' : any ? 'Buy this area first' : 'Select an area you bought';
        });
    };
    var take = function (items) { list = list.filter(function (c) { return items.indexOf(c) < 0; }); old = old.concat(items); };
    var ready = function () {
        if (!O) { return false; }
        if (!F.areas().length) { O.say('Select an area first: press the Fields button on the map, then tap a field', 4500); return false; }
        if (F.areas().some(function (a) { return a.shapes.some(function (s) { return Math.max(s.box[2] - s.box[0], s.box[3] - s.box[1]) * scale((s.box[1] + s.box[3]) / 2) > 8000; }); })) { O.say('This area is too big to clear. Zoom in and pick a smaller one', 5000); return false; }
        if (!owned()) { O.say('Buy this area first: press the Buy button on the map', 4500); return false; }
        return true;
    };
    var full = function (n) { if (list.length + n <= MOST) { return false; } O.say('Up to ' + MOST + ' places can be cleared. Put one back first', 5000); return true; };
    var putBack = function (kind) { var was = mine(kind); if (!was.length) { return false; } take(was); refresh(was, words[kind][1]); O.say(kind === 'area' ? 'The area is back' : was.length > 1 ? was.length + ' buildings are back' : 'The building is back', 2500); return true; };
    var area = function () {
        if (busy || !ready() || putBack('area')) { return; }
        var add = [], gone = mine('building'); // the buildings are part of the area
        F.areas().forEach(function (a) { a.shapes.forEach(function (s) {
            s.rings.forEach(function (r) { // a ring inside another one is a hole in it: cleared too
                if (r.length < 6 || s.rings.some(function (o) { return o !== r && F.inside(shape(o), r[0], r[1]); })) { return; }
                var one = shape(r), at = F.inside(one, a.x, a.y) ? [a.x, a.y] : [(one.box[0] + one.box[2]) / 2, (one.box[1] + one.box[3]) / 2];
                var p = tidy(metres(r, at[0], at[1])); if (p.length > 2) { add.push(item('area', numbers(p, at[0], at[1]), at[0], at[1])); }
            });
        }); });
        if (!add.length || full(add.length - gone.length)) { return; }
        take(gone); list = list.concat(add); refresh(add, words.area[0]);
        O.say('Area cleared. Press the button again to put it back', 4000); window.Open_Earth_Costs.start(add); // what the work costs (costs.js)
    };
    var inAreas = function (areas) { // the mapped buildings that stand in these areas, or in the selected ones
        var shapes = [], b = [1, 1, 0, 0]; (areas || F.areas()).forEach(function (a) { shapes = shapes.concat(a.shapes); });
        shapes.forEach(function (s) { b = [Math.min(b[0], s.box[0]), Math.min(b[1], s.box[1]), Math.max(b[2], s.box[2]), Math.max(b[3], s.box[3])]; });
        if ((b[2] - b[0]) * (b[3] - b[1]) * 268435456 > 60) { return Promise.resolve([]); } // an area picked from far away: too many buildings to load
        return O.footprints(b).then(function (all) {
            return all.filter(function (f) { var s = shape(f.ring); f.size = s.size * Math.pow(scale(f.y), 2); return f.size > 6 && shapes.some(function (a) { return F.shared(s, a) > 0.5; }); });
        });
    };
    var building = function () {
        if (busy || !ready() || putBack('building')) { return; }
        if (mine('area').length) { O.say('This area is already cleared', 3000); return; }
        busy = true; buttons.building.classList.add('Busy');
        return inAreas().then(function (found) {
            if (!found.length) { O.say('The map knows no building here. Use Clear selected area', 5000); return; }
            if (full(found.length)) { return; }
            var add = found.map(function (f) { return item('building', numbers(wider(tidy(metres(f.ring, f.x, f.y)), 2.5), f.x, f.y), f.x, f.y); }); // a little wider: Google's walls and roof edges stick out
            list = list.concat(add); refresh(add, words.building[0]);
            O.say((add.length > 1 ? add.length + ' buildings' : 'Building') + ' cleared. Press the button again to put ' + (add.length > 1 ? 'them' : 'it') + ' back', 4000); window.Open_Earth_Costs.start(add);
        }).catch(function (error) { console.warn('Open Earth: clear building', error); O.say('The building map could not be loaded. Check the internet connection', 5000); })
            .then(function () { busy = false; buttons.building.classList.remove('Busy'); });
    };
    buttons.area.addEventListener('click', function () { this.blur(); area(); });
    buttons.building.addEventListener('click', function () { this.blur(); building(); });
    document.addEventListener('Open_Earth_Picked', state); document.addEventListener('Open_Earth_Bought', state);

    document.addEventListener('Open_Earth_Ready', function () {
        O = window.Sozin_Open_Earth.tools; C = window.Cesium;
        O.gone.building = function (x, y) { return list.some(function (c) { return x > c.box[0] && x < c.box[2] && y > c.box[1] && y < c.box[3] && F.inside(c, x, y) || c.kind === 'building' && Math.hypot(x - c.x, y - c.y) * scale(y) < 1; }); };
        O.gone.tree = function (x, y) { return list.some(function (c) { return c.kind === 'area' && F.inside(c, x, y); }); };
        if (list.length) { paintSoil(); cut(); }
        setInterval(function () { if (!document.hidden && O.isGoogle() && list.some(function (c) { return !c.h; })) { measureSoon(); } }, 1500);
    });
    document.addEventListener('Open_Earth_View', function () { if (O && (list.length || old.length)) { cut(); measureGround(); } }); // Scan city or Google 3D
    window.Open_Earth_History.add('clear', {
        copy: function () { return list; }, // the list is always replaced, never changed in place
        put: function (was) {
            var changed = list.filter(function (c) { return was.indexOf(c) < 0; }), back = was.filter(function (c) { return list.indexOf(c) < 0; });
            old = old.concat(changed); list = was; refresh(changed.concat(back));
        }
    });
    window.Open_Earth_Clear = {
        area: area, building: building, buildings: inAreas, list: function () { return list; },
        // for the AI (ai-tools.js) and build.js
        cleared: function (kind) { return mine(kind).length; }, putBack: putBack,
        restore: function (items, edit) { take(items); refresh(items, edit); }, // puts exactly these places back (costs.js)
        outline: function (ring) { // clears inside any outline, in map numbers; false when there is no room in the list
            var one = shape(ring), x = (one.box[0] + one.box[2]) / 2, y = (one.box[1] + one.box[3]) / 2, p = tidy(metres(ring, x, y));
            if (p.length < 3 || full(1)) { return false; }
            var add = [item('area', numbers(p, x, y), x, y)]; list = list.concat(add); refresh(add, 'Clear land'); return true;
        },
        // the height of the sheet of ground laid in Google 3D: undefined when this place was not cleared, null while it is being measured
        height: function (x, y) {
            if (!O || !O.isGoogle()) { return undefined; }
            var c = list.filter(function (c) { return x > c.box[0] && x < c.box[2] && y > c.box[1] && y < c.box[3] && F.inside(c, x, y); })[0];
            return !c ? undefined : c.sheet && c.at ? c.at((x - c.x) * scale(c.y), (c.y - y) * scale(c.y)) : null;
        }
    };
    state();
})();
