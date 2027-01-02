/* Open Earth - what is built with AI: buildings, roads, ground, trees and walls that Claude designs in the AI chat (ai-tools.js).
   Every object is kept as a short description in metres east and north of its origin, and its 3D model is made from that.
   Models stand on the terrain in Scan city, and on Google's city or on cleared land (clear.js) in Google 3D. Roads and ground are painted
   onto what is below them. Photo materials, trees, models and shadows are in real.js. Everything is kept on this tablet; History undoes it. */
(function () {
    'use strict';
    var NAME = 'Open_Earth_Built', MOST = 1000, EARTH = 40075016.686, RAD = Math.PI / 180, FAR = 25000;
    var R = window.Open_Earth_Real, O = null, C = null, list = [], live = new Map(), box = document.querySelector('[data-list="built"]');
    // object: { id, batch, title, o: [lat, lon], kind, ... }. Objects are never changed in place, so undo can share them
    try { list = JSON.parse(localStorage.getItem(NAME) || '[]') || []; } catch (e) { list = []; }
    var saved = true;
    var save = function () { try { localStorage.setItem(NAME, JSON.stringify(list)); saved = true; } catch (e) { saved = false; } return saved; };
    var fail = function (t) { throw new Error(t); };
    var r2 = function (v) { return Math.round(v * 100) / 100; };

    // ================= places =================
    var toX = function (lon) { return lon / 360 + 0.5; }, toY = function (lat) { return (1 - Math.log(Math.tan(lat * RAD) + 1 / Math.cos(lat * RAD)) / Math.PI) / 2; };
    var toLon = function (x) { return (x - 0.5) * 360; }, toLat = function (y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD; };
    var unit = function (o) { return EARTH * Math.cos(o[0] * RAD); }; // metres in one map number
    var mapAt = function (o, p) { var k = unit(o); return [toX(o[1]) + p[0] / k, toY(o[0]) - p[1] / k]; };
    var metresAt = function (o, m) { var k = unit(o); return [(m[0] - toX(o[1])) * k, (toY(o[0]) - m[1]) * k]; };
    var spot = function (o, p) { var m = mapAt(o, p); return [toLon(m[0]), toLat(m[1])]; };
    var turn = function (p, a, c) { var s = Math.sin(a * RAD), k = Math.cos(a * RAD), x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * k - y * s, c[1] + x * s + y * k]; };

    // ================= reading a description =================
    var ROOFS = ['flat', 'gable', 'hip', 'pyramid', 'dome', 'none'], WINDOWS = ['none', 'punched', 'ribbon', 'glass', 'shop'];
    var MAT = R.materials, WALLS = Object.keys(MAT).filter(function (k) { return MAT[k].use !== 'ground'; }), TREES = ['mixed'].concat(Object.keys(R.trees)), MODELS = Object.keys(R.models).concat('car');
    // the photo each kind of ground gets when no other is asked for. Names on the left are from before there were photos
    var GROUND = { asphalt: 'asphalt', concrete: 'sidewalk', sidewalk: 'sidewalk', pavers: 'pavers', gravel: 'gravel', brick: 'brick_pavers', dirt: 'soil', grass: 'grass', water: 'water', sand: 'sand', soil: 'soil', wood: 'deck', paint: 'plain' };
    var SURFACE = { asphalt: '#45474b', concrete: '#a9a8a3', gravel: '#9b9285', brick: '#9a5f4c', dirt: '#86704f', grass: '#5f8746', water: '#3c6f8f', sand: '#cdb98a', soil: '#7a6248', wood: '#9c7a55', sidewalk: '#a9a8a3', pavers: '#6a6157', paint: '#e4e2d8' };
    var number = function (v, what, low, high, other) { if (v === undefined || v === null) { if (other === undefined) { fail(what + ' is missing'); } return other; } v = +v; if (!isFinite(v) || v < low || v > high) { fail(what + ' must be a number from ' + low + ' to ' + high); } return r2(v); };
    var point = function (p, what) { if (!Array.isArray(p) || p.length !== 2) { fail(what + ' must be [east, north]'); } return [number(p[0], what, -20000, 20000), number(p[1], what, -20000, 20000)]; };
    var color = function (v, what, other) { if (v === undefined || v === null || v === '') { return other; } if (!/^#[0-9a-f]{6}$/i.test(v)) { fail(what + ' must look like "#aabbcc"'); } return v.toLowerCase(); };
    var oneOf = function (v, all, what, other) { if (v === undefined || v === null) { return other; } if (all.indexOf(v) < 0) { fail(what + ' must be one of ' + all.join(', ')); } return v; };
    var area = function (p) { var a = 0; for (var i = 0, j = p.length - 1; i < p.length; j = i++) { a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; } return a / 2; };
    var crosses = function (a, b, c, d) { var s = function (p, q, r) { return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); }; return s(a, b, c) * s(a, b, d) < -1e-9 && s(c, d, a) * s(c, d, b) < -1e-9; };
    var points = function (v, what, least, most, closed) {
        if (!Array.isArray(v) || v.length < least) { fail(what + ' needs at least ' + least + ' points'); }
        if (v.length > most + 1) { fail(what + ' has more than ' + most + ' points'); }
        var p = v.map(function (q, i) { return point(q, what + '[' + i + ']'); }).filter(function (q, i, l) { return !i || Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) > 0.02; });
        if (closed) {
            if (p.length > 1 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 0.02) { p.pop(); }
            if (p.length < 3 || Math.abs(area(p)) < 0.05) { fail(what + ' has no area'); }
            for (var i = 0; i < p.length; i++) { for (var j = i + 2; j < p.length; j++) { if (crosses(p[i], p[i + 1], p[j], p[(j + 1) % p.length])) { fail(what + ' crosses itself between points ' + i + ' and ' + j); } } }
            if (area(p) < 0) { p.reverse(); }
        }
        if (p.length < least) { fail(what + ' has points on top of each other'); }
        return p;
    };
    var readPart = function (q, at) {
        if (!q || typeof q !== 'object') { fail(at + ' is not a part'); }
        var s = { shape: oneOf(q.shape, ['box', 'polygon', 'cylinder'], at + '.shape', 'box') }, tell = function (k, v) { if (v !== undefined) { s[k] = v; } };
        if (s.shape === 'polygon') { s.points = points(q.points, at + '.points', 3, 200, true); }
        else { s.at = point(q.at || [0, 0], at + '.at'); if (s.shape === 'cylinder') { s.radius = number(q.radius, at + '.radius', 0.05, 500); } else { var z = Array.isArray(q.size) ? q.size : []; s.size = [number(z[0], at + '.size[0]', 0.05, 2000), number(z[1], at + '.size[1]', 0.05, 2000)]; s.rotation = number(q.rotation, at + '.rotation', -3600, 3600, 0); } }
        s.base = number(q.base, at + '.base', 0, 1000, 0); s.height = number(q.height, at + '.height', 0.05, 1000); tell('material', oneOf(q.material, WALLS, at + '.material')); tell('color', color(q.color, at + '.color', s.material ? undefined : '#cfc8bc'));
        s.roof = oneOf(q.roof, ROOFS, at + '.roof', 'flat');
        if (/gable|hip/.test(s.roof) && s.shape !== 'box') { fail(at + ': a ' + s.roof + ' roof needs shape box. Split the building into boxes, or use pyramid or flat'); }
        if (s.roof === 'dome' && s.shape !== 'cylinder') { fail(at + ': a dome needs shape cylinder'); }
        var small = s.shape === 'box' ? Math.min(s.size[0], s.size[1]) : s.shape === 'cylinder' ? 2 * s.radius : Math.sqrt(area(s.points));
        if (!/flat|none/.test(s.roof)) { s.roof_height = number(q.roof_height, at + '.roof_height', 0.05, 500, r2(s.roof === 'dome' ? s.radius : 0.38 * small)); }
        if (/gable|hip/.test(s.roof)) { s.overhang = number(q.overhang, at + '.overhang', 0, 5, 0.4); }
        tell('roof_material', oneOf(q.roof_material, WALLS, at + '.roof_material')); tell('roof_color', color(q.roof_color, at + '.roof_color', s.roof_material ? undefined : /flat|none/.test(s.roof) ? '#8e8d8a' : '#5b5450'));
        s.windows = oneOf(q.windows, WINDOWS, at + '.windows', 'none');
        if (s.windows !== 'none') { s.floor_height = number(q.floor_height, at + '.floor_height', 1.5, 20, 3.2); s.bay = number(q.bay, at + '.bay', 0.5, 30, 3); s.glass_color = color(q.glass_color, at + '.glass_color', s.windows === 'glass' ? '#5c7f95' : '#3e5161'); }
        return s;
    };
    var readObject = function (q, at) {
        if (!q || typeof q !== 'object') { fail(at + ' is not an object'); }
        var s = { kind: oneOf(q.kind, ['building', 'road', 'ground', 'trees', 'wall', 'model'], at + '.kind') }; if (!s.kind) { fail(at + '.kind is missing'); }
        if (q.name) { s.name = String(q.name).replace(/\s+/g, ' ').trim().slice(0, 80); }
        if (s.kind === 'building') { if (!Array.isArray(q.parts) || !q.parts.length || q.parts.length > 80) { fail(at + '.parts needs 1 to 80 parts'); } s.parts = q.parts.map(function (p, i) { return readPart(p, at + '.parts[' + i + ']'); }); }
        else if (s.kind === 'road') { s.points = points(q.points, at + '.points', 2, 300); s.width = number(q.width, at + '.width', 0.3, 100, 7); s.surface = oneOf(q.surface, Object.keys(SURFACE), at + '.surface', 'asphalt'); if (q.color) { s.color = color(q.color, at + '.color'); } s.markings = q.markings === undefined ? s.surface === 'asphalt' && s.width >= 5.5 : !!q.markings; }
        else if (s.kind === 'ground') { s.points = points(q.points, at + '.points', 3, 300, true); s.surface = oneOf(q.surface, Object.keys(SURFACE), at + '.surface', 'grass'); if (q.color) { s.color = color(q.color, at + '.color'); } }
        else if (s.kind === 'trees') { s.points = points(q.points, at + '.points', 1, 400); s.height = number(q.height, at + '.height', 0.5, 60, 8); s.type = oneOf(q.type, TREES, at + '.type', 'mixed'); }
        else if (s.kind === 'model') {
            s.points = points(q.points, at + '.points', 1, 200); s.model = oneOf(q.model, MODELS, at + '.model'); if (!s.model) { fail(at + '.model is missing'); } s.rotation = number(q.rotation, at + '.rotation', -3600, 3600, 0); s.scale = number(q.scale, at + '.scale', 0.2, 5, 1);
        }
        else { s.points = points(q.points, at + '.points', 2, 300); s.height = number(q.height, at + '.height', 0.1, 50, 1.8); s.thickness = number(q.thickness, at + '.thickness', 0.03, 20, 0.25); if (q.material) { s.material = oneOf(q.material, WALLS, at + '.material'); } if (q.color || !s.material) { s.color = color(q.color, at + '.color', '#b9b2a6'); } s.closed = !!q.closed; }
        return s;
    };

    // ================= shapes =================
    var outline = function (p) { // a part seen from above, counter-clockwise
        if (p.shape === 'polygon') { return p.points; }
        if (p.shape === 'cylinder') { var n = Math.max(16, Math.min(48, Math.round(p.radius * 3))), out = []; for (var i = 0; i < n; i++) { out.push([p.at[0] + p.radius * Math.cos(2 * Math.PI * i / n), p.at[1] + p.radius * Math.sin(2 * Math.PI * i / n)]); } return out; }
        var w = p.size[0] / 2, d = p.size[1] / 2; return [[-w, -d], [w, -d], [w, d], [-w, d]].map(function (q) { return turn([p.at[0] + q[0], p.at[1] + q[1]], p.rotation, p.at); });
    };
    var inwards = function (p, d) { return p.map(function (v, i) { // an outline moved inwards by d
        var u = p[(i + p.length - 1) % p.length], w = p[(i + 1) % p.length], ax = v[0] - u[0], ay = v[1] - u[1], bx = w[0] - v[0], by = w[1] - v[1], la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1;
        var k = Math.max(0.4, 1 + (ax * bx + ay * by) / (la * lb)); return [v[0] - (ay / la + by / lb) * d / k, v[1] + (ax / la + bx / lb) * d / k];
    }); };
    var strip = function (p, w, closed) { // the outline of a line with a width: its left and right side
        var L = [], R = [], n = p.length;
        for (var i = 0; i < n; i++) {
            var u = p[i - 1] || (closed ? p[n - 1] : null), v = p[i], q = p[i + 1] || (closed ? p[0] : null), a = u ? [v[0] - u[0], v[1] - u[1]] : [q[0] - v[0], q[1] - v[1]], b = q ? [q[0] - v[0], q[1] - v[1]] : a, la = Math.hypot(a[0], a[1]) || 1, lb = Math.hypot(b[0], b[1]) || 1;
            var x = -a[1] / la - b[1] / lb, y = a[0] / la + b[0] / lb, k = Math.max(0.35, 1 + (a[0] * b[0] + a[1] * b[1]) / (la * lb)); if (Math.hypot(x, y) < 0.05) { x = -b[1] / lb; y = b[0] / lb; k = 1; }
            L.push([v[0] + x * w / 2 / k, v[1] + y * w / 2 / k]); R.push([v[0] - x * w / 2 / k, v[1] - y * w / 2 / k]);
        }
        return { left: L, right: R };
    };
    var quads = function (p, w, closed) { var s = strip(p, w, closed), out = []; for (var i = 0; i < p.length - (closed ? 0 : 1); i++) { var j = (i + 1) % p.length; out.push([s.right[i], s.right[j], s.left[j], s.left[i]]); } return out; };
    var footprint = function (o) { // outlines on the ground: for overlaps, heights and the check drawing
        if (o.kind === 'building') { return o.parts.map(outline); }
        if (o.kind === 'ground') { return [o.points]; }
        if (o.kind === 'trees') { return o.points.map(function (p) { var r = o.height * 0.3; return [[p[0] - r, p[1]], [p[0], p[1] - r], [p[0] + r, p[1]], [p[0], p[1] + r]]; }); }
        if (o.kind === 'model') { var z = R.models[o.model === 'car' ? 'car_red' : o.model]; return o.points.map(function (p) { return [[-z[1], -z[0]], [z[1], -z[0]], [z[1], z[0]], [-z[1], z[0]]].map(function (q) { return turn([p[0] + q[0] * o.scale / 2, p[1] + q[1] * o.scale / 2], o.rotation, p); }); }); }
        return quads(o.points, o.kind === 'road' ? o.width : o.thickness, o.closed);
    };
    var bounds = function (o) { var b = [1e9, 1e9, -1e9, -1e9]; footprint(o).forEach(function (r) { r.forEach(function (p) { b = [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]; }); }); return b; };
    var tall = function (o) { return o.kind === 'building' ? Math.max.apply(null, o.parts.map(function (p) { return p.base + p.height + (p.roof_height || 0); })) : o.kind === 'trees' || o.kind === 'wall' ? o.height : o.kind === 'model' ? R.models[o.model === 'car' ? 'car_red' : o.model][2] * o.scale : 0; };
    var within = function (r, p) { var is = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++) { if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) { is = !is; } } return is; };
    var middle = function (p) { var x = 0, y = 0; p.forEach(function (q) { x += q[0]; y += q[1]; }); return [x / p.length, y / p.length]; };
    var meet = function (a, b) { // do two outlines overlap? Touching sides do not count
        a = inwards(area(a) < 0 ? a.slice().reverse() : a, 0.05); b = inwards(area(b) < 0 ? b.slice().reverse() : b, 0.05);
        for (var i = 0; i < a.length; i++) { for (var j = 0; j < b.length; j++) { if (crosses(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) { return true; } } }
        return within(b, a[0]) || within(a, b[0]) || within(b, middle(a)) && within(a, middle(a));
    };

    // ================= 3D models: triangles in metres, with a color and a window pattern =================
    var rgb = function (c) { return [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255]; };
    // the photo and the color of something. Without a material the old plain colors become plaster, shingles or a flat roof
    var skin = function (material, c, other) {
        var m = material || other, avg = R.of(m).avg; if (!c) { return { m: m, c: !R.of(m).paint ? avg : R.of(m).use === 'roof' ? [0.6, 0.6, 0.59] : R.of(m).use === 'metal' ? [0.62, 0.63, 0.64] : [0.74, 0.72, 0.68] }; }
        c = rgb(c); return { m: m, c: R.of(m).paint || !material ? c : c.map(function (v, i) { return (v + avg[i]) / 2; }) }; // a brick stays a brick: a color only shifts it
    };
    var shade = function (s, k) { return { m: s.m, c: s.c.map(function (v) { return v * k; }) }; };
    // triangles, sorted by material. turned: how flat surfaces lie, so paving and roofs line up with the building
    var Mesh = function () { this.by = {}; this.turned = 0; };
    Mesh.prototype.tri = function (a, b, c, col, look, glass, normals, along) {
        var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]); if (l < 1e-9) { return; }
        n = [n[0] / l, n[1] / l, n[2] / l]; var k = Math.hypot(n[0], n[1]), T = k < 0.03 ? [Math.cos(this.turned * RAD), Math.sin(this.turned * RAD), 0] : [-n[1] / k, n[0] / k, 0], B = k < 0.03 ? [-T[1], T[0], 0] : [n[1] * T[2] - n[2] * T[1], n[2] * T[0] - n[0] * T[2], n[0] * T[1] - n[1] * T[0]];
        var avg = R.of(col.m).avg, q = this.by[col.m] = this.by[col.m] || { pos: [], nor: [], tint: [], look: [], glass: [], st: [] };
        [a, b, c].forEach(function (p, i) {
            var m = normals ? normals[i] : n, w = look ? look[i] : [0, 0, 0]; q.pos.push(p[0], p[1], p[2]); q.nor.push(m[0], m[1], m[2]); q.tint.push(col.c[0] / avg[0], col.c[1] / avg[1], col.c[2] / avg[2]); q.look.push(w[0], w[1], w[2]); q.glass.push(glass ? glass[0] : 0, glass ? glass[1] : 0, glass ? glass[2] : 0);
            if (along) { q.st.push(along[i], p[2]); } else { q.st.push(p[0] * T[0] + p[1] * T[1], p[0] * B[0] + p[1] * B[1] + p[2] * B[2]); }
        });
    };
    Mesh.prototype.flat = function (a, b, c, h, col, look, up) { // ground: the photo lies flat, whatever the slope
        this.turned = 0; this.tri(a.concat(h[0]), b.concat(h[1]), c.concat(h[2]), col, look, null, up); var q = this.by[col.m], n = q.st.length; if (q.pos.length / 3 * 2 !== n) { return; }
        [a, b, c].forEach(function (p, i) { q.st[n - 6 + i * 2] = p[0]; q.st[n - 5 + i * 2] = p[1]; });
    };
    Mesh.prototype.each = function (f) { var by = this.by; Object.keys(by).forEach(function (k) { f(by[k], k); }); };
    Mesh.prototype.quad = function (a, b, c, d, col, look, glass, normals, along) { var t = function (l, i, j, k) { return l && [l[i], l[j], l[k]]; }; this.tri(a, b, c, col, t(look, 0, 1, 2), glass, t(normals, 0, 1, 2), t(along, 0, 1, 2)); this.tri(a, c, d, col, t(look, 0, 2, 3), glass, t(normals, 0, 2, 3), t(along, 0, 2, 3)); };
    Mesh.prototype.walls = function (p, z0, z1, col, s, round) { // round: the middle of a cylinder, for a smooth shine
        var style = s ? WINDOWS.indexOf(s.windows) : 0, floors = style > 0 ? Math.max(1, Math.round((z1 - z0) / s.floor_height)) : 0, run = 0, total = 0, i, q;
        if (round) { for (i = 0; i < p.length; i++) { q = p[(i + 1) % p.length]; total += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]); } }
        for (i = 0; i < p.length; i++) {
            q = p[(i + 1) % p.length]; var len = Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), u0 = 0, u1 = style > 0 ? Math.round(len / s.bay) : 0, w = style, normals = null, along = null;
            if (round) { var k = style > 0 ? Math.max(3, Math.round(total / s.bay)) / total : 0; u0 = run * k; along = [run, run + len, run + len, run]; run += len; u1 = run * k; normals = [p[i], q, q, p[i]].map(function (v) { var x = v[0] - round[0], y = v[1] - round[1], l = Math.hypot(x, y) || 1; return [x / l, y / l, 0]; }); }
            else if (style > 0 && u1 < 1) { if (len < s.bay * 0.45) { w = 0; } u1 = 1; }
            this.quad([p[i][0], p[i][1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[i][0], p[i][1], z1], col, [[u0, 0, w], [u1, 0, w], [u1, floors, w], [u0, floors, w]], s && s.glass_color ? rgb(s.glass_color) : null, normals, along);
        }
    };
    Mesh.prototype.cap = function (p, z, col) { var t = C.PolygonPipeline.triangulate(p.map(function (q) { return new C.Cartesian2(q[0], q[1]); }), []); for (var i = 0; i < t.length; i += 3) { var v = [p[t[i]], p[t[i + 1]], p[t[i + 2]]]; if (area(v) < 0) { v.reverse(); } this.tri(v[0].concat(z), v[1].concat(z), v[2].concat(z), col); } };
    Mesh.prototype.part = function (s, deep) { // deep: how far the foundation goes into the ground
        this.turned = s.rotation || 0; var p = outline(s), flat = /flat|none/.test(s.roof), col = skin(s.material, s.color, 'stucco'), top = skin(s.roof_material, s.roof_color, flat ? 'membrane' : 'shingles'), z0 = s.base, z1 = z0 + s.height, round = s.shape === 'cylinder' ? s.at : null, self = this, c = middle(p), rise = s.roof_height;
        if (!z0 && deep > 0) { this.walls(p, -deep, 0, { m: 'concrete', c: [0.5, 0.49, 0.47] }, null, round); }
        this.walls(p, z0, z1, col, s, round);
        if (z0) { this.cap(p, z0, shade(col, 0.8)); }
        if (s.roof === 'flat' && Math.abs(area(p)) > 30 && s.height > 2.2) { // with a low parapet around it
            var a = inwards(p, 0.3), h = z1 + 0.5; this.walls(p, z1, h, col, null, round); this.cap(a, z1 + 0.02, top);
            for (var i = 0; i < p.length; i++) { var j = (i + 1) % p.length; this.quad(p[i].concat(h), p[j].concat(h), a[j].concat(h), a[i].concat(h), { m: 'metal', c: shade(col, 0.55).c }); this.quad(a[j].concat(z1), a[i].concat(z1), a[i].concat(h), a[j].concat(h), col); }
        } else if (s.roof === 'flat' || s.roof === 'none') { this.cap(p, z1, s.roof === 'none' ? col : top); }
        else if (s.roof === 'pyramid') { p.forEach(function (q, i) { self.tri(q.concat(z1), p[(i + 1) % p.length].concat(z1), c.concat(z1 + rise), top); }); }
        else if (s.roof === 'dome') {
            var rings = 7, n = p.length, at = function (i, r) { var t = r / rings * Math.PI / 2, k = Math.cos(t); return [c[0] + (p[i][0] - c[0]) * k, c[1] + (p[i][1] - c[1]) * k, z1 + rise * Math.sin(t)]; }, nor = function (v) { var x = (v[0] - c[0]) / s.radius / s.radius, y = (v[1] - c[1]) / s.radius / s.radius, z = (v[2] - z1) / rise / rise, l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
            for (var r = 0; r < rings; r++) { for (i = 0; i < n; i++) { var q = [at(i, r), at((i + 1) % n, r), at((i + 1) % n, r + 1), at(i, r + 1)]; this.quad(q[0], q[1], q[2], q[3], top, null, null, q.map(nor)); } }
        } else { // gable and hip: the ridge runs along the longer side
            var w = s.size[0] / 2, d = s.size[1] / 2, flip = d > w; if (flip) { var t = w; w = d; d = t; }
            var put = function (x, y, z) { var v = turn([s.at[0] + (flip ? -y : x), s.at[1] + (flip ? x : y)], s.rotation, s.at); return [v[0], v[1], z]; };
            var o = s.overhang, slope = rise / d, low = z1 - o * slope, X = w + o, Y = d + o, R = s.roof === 'hip' ? w - d : X, peak = z1 + rise, side = { m: 'boards', c: shade(top, 0.7).c };
            this.quad(put(-X, -Y, low), put(X, -Y, low), put(R, 0, peak), put(-R, 0, peak), top); this.quad(put(X, Y, low), put(-X, Y, low), put(-R, 0, peak), put(R, 0, peak), top);
            if (s.roof === 'hip') { this.tri(put(X, -Y, low), put(X, Y, low), put(R, 0, peak), top); this.tri(put(-X, Y, low), put(-X, -Y, low), put(-R, 0, peak), top); }
            else { this.tri(put(w, -d, z1), put(w, d, z1), put(w, 0, peak), col); this.tri(put(-w, d, z1), put(-w, -d, z1), put(-w, 0, peak), col); }
            [[-X, -Y, X, -Y], [X, -Y, X, Y], [X, Y, -X, Y], [-X, Y, -X, -Y]].forEach(function (e, i) { if (s.roof === 'hip' || !(i % 2)) { self.quad(put(e[0], e[1], low - 0.18), put(e[2], e[3], low - 0.18), put(e[2], e[3], low), put(e[0], e[1], low), side); } }); // the edge of the roof
        }
    };
    var noise = function (x, y) { var v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v); };
    // one tree of every list: which kind it is, how tall, how bright. The same every time
    var KIND = { mixed: ['broad', 'round', 'broad', 'slim'], round: ['broad', 'round'] };
    var treeAt = function (o, p) { var a = noise(p[0], p[1]), b = noise(p[1], p[0]), k = o.type === 'round' ? KIND.round : KIND[o.type]; return { kind: k ? k[Math.floor(a * k.length * 0.9999)] : o.type, h: o.height * (0.85 + 0.3 * b), shade: 0.9 + 0.25 * noise(a, b) }; };
    Mesh.prototype.tree = function (p, t) { // a simple one, for the check drawing only
        var self = this, h = t.h, c = { m: 'plain', c: t.kind === 'pine' ? [0.17, 0.31, 0.2] : [0.29, 0.42, 0.2] }, ring = function (r0, r1, a, b, col) { for (var i = 0; i < 8; i++) { var u = 2 * Math.PI * i / 8, v = 2 * Math.PI * (i + 1) / 8; self.quad([p[0] + r0 * Math.cos(u), p[1] + r0 * Math.sin(u), a], [p[0] + r0 * Math.cos(v), p[1] + r0 * Math.sin(v), a], [p[0] + r1 * Math.cos(v), p[1] + r1 * Math.sin(v), b], [p[0] + r1 * Math.cos(u), p[1] + r1 * Math.sin(u), b], col); } };
        ring(h * 0.03, h * 0.02, 0, h * 0.4, { m: 'plain', c: [0.36, 0.27, 0.2] }); if (t.kind === 'pine') { ring(h * 0.2, 0, h * 0.25, h, c); } else { ring(h * 0.1, h * 0.36, h * 0.3, h * 0.6, c); ring(h * 0.36, h * 0.08, h * 0.6, h, c); }
    };
    var dashes = function (o) { // the lines on a road, as thin outlines
        var out = [], w = o.width, side = strip(o.points, w - 0.5), thin = function (p) { out = out.concat(quads(p, 0.13)); };
        if (w >= 5.5) { thin(side.left); thin(side.right); }
        var on = true, left = 3, dash = [o.points[0]], i = 0, p = o.points[0];
        while (i < o.points.length - 1 && out.length < 1500) {
            var q = o.points[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (l > left) { p = [p[0] + (q[0] - p[0]) * left / l, p[1] + (q[1] - p[1]) * left / l]; if (on) { dash.push(p); out = out.concat(quads(dash, 0.14)); } on = !on; left = on ? 3 : 6; dash = [p]; }
            else { left -= l; p = q; i++; if (on) { dash.push(p); } }
        }
        return out;
    };
    var standing = function (o, ground) { // the model of an object that stands up. ground(p): its height there, relative to the object's own height
        var m = new Mesh();
        if (o.kind === 'building') { var low = 0; o.parts.forEach(function (p) { if (!p.base) { outline(p).forEach(function (q) { low = Math.min(low, ground(q)); }); } }); o.parts.forEach(function (p) { m.part(p, ground.flat ? 0 : 1.5 - low); }); }
        else if (o.kind === 'trees') { o.points.forEach(function (p) { m.tree(p, treeAt(o, p)); }); }
        else if (o.kind === 'model') { footprint(o).forEach(function (r) { var c = { m: 'plain', c: [0.5, 0.5, 0.52] }; m.walls(r, 0, tall(o), c); m.cap(r, tall(o), c); }); } // boxes, for the check drawing only
        else {
            var line = [], n = o.points.length, col = skin(o.material, o.color, 'stucco'); // short pieces, so a wall follows the ground
            for (var i = 0; i < n - (o.closed ? 0 : 1); i++) { var a = o.points[i], b = o.points[(i + 1) % n], k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12)); for (var j = 0; j < k; j++) { line.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]); } }
            if (!o.closed) { line.push(o.points[n - 1]); }
            quads(line, o.thickness, o.closed).forEach(function (q) { var z = ground(middle(q)); m.walls(q, z - 1, z + o.height, col); m.cap(q, z + o.height, col); });
        }
        return m;
    };

    // ================= on the map =================
    var primitives = function (m, o, h) { var out = []; m.each(function (q, name) { out.push(primitive(q, name, o, h)); }); return out; };
    var primitive = function (m, name, o, h) { // the triangles of one material at their place on Earth
        ticks++;
        var c = C.Cartesian3.fromDegrees(o.o[1], o.o[0], h), f = C.Transforms.eastNorthUpToFixedFrame(c), n = m.pos.length, pos = new Float64Array(n), nor = new Float32Array(n), k = unit(o.o), x0 = toX(o.o[1]), y0 = toY(o.o[0]), v = new C.Cartesian3(), near = bounds(o).every(function (b) { return Math.abs(b) < 1500; });
        for (var i = 0; i < n; i += 3) {
            if (near) { v.x = m.pos[i]; v.y = m.pos[i + 1]; v.z = m.pos[i + 2] - (v.x * v.x + v.y * v.y) / 12756274; C.Matrix4.multiplyByPoint(f, v, v); } // the Earth curves away a little
            else { C.Cartesian3.fromDegrees(toLon(x0 + m.pos[i] / k), toLat(y0 - m.pos[i + 1] / k), h + m.pos[i + 2], undefined, v); }
            pos[i] = v.x; pos[i + 1] = v.y; pos[i + 2] = v.z; v.x = m.nor[i]; v.y = m.nor[i + 1]; v.z = m.nor[i + 2]; C.Matrix4.multiplyByPointAsVector(f, v, v); nor[i] = v.x; nor[i + 1] = v.y; nor[i + 2] = v.z;
        }
        var attr = function (a, k) { return new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.FLOAT, componentsPerAttribute: k, values: a instanceof Float32Array ? a : new Float32Array(a) }); };
        return R.add({ position: new C.GeometryAttribute({ componentDatatype: C.ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: pos }), normal: attr(nor, 3), tint: attr(m.tint, 3), look: attr(m.look, 3), glass: attr(m.glass, 3), st: attr(m.st, 2) }, n / 3, R.appearance(name));
    };
    var heightAt = function (o, p) { // of the ground under a point, or undefined while that is not known
        var m = mapAt(o.o, p), cleared = window.Open_Earth_Clear.height(m[0], m[1]), lon = toLon(m[0]) * RAD, lat = toLat(m[1]) * RAD;
        if (typeof cleared === 'number') { return cleared; }
        if (O.isGoogle() && cleared === undefined && O.above() < 2500) { var h = O.cityHeight(lon, lat); if (h !== undefined && h > -600) { return h; } }
        h = O.groundHeight(lon, lat); return h !== undefined && h > -600 ? h : undefined;
    };
    var samples = function (o) { // where the ground under an object is measured
        if (o.kind === 'trees' || o.kind === 'model') { return o.points; }
        var out = []; if (o.kind === 'building') { o.parts.forEach(function (p) { if (!p.base) { var l = outline(p), s = Math.max(1, Math.floor(l.length / 8)); out.push(middle(l)); l.forEach(function (q, i) { if (!(i % s)) { out.push(q); } }); } }); if (!out.length) { out = outline(o.parts[0]); } return out.slice(0, 60); }
        return footprint(o).map(middle).slice(0, 80);
    };
    var groundSkin = function (o) { var m = GROUND[o.surface], c = R.of(m).paint && !o.color && m !== 'sidewalk' ? SURFACE[o.surface] : o.color; if (m === 'water') { return { m: m, c: o.color && o.color !== SURFACE.water ? rgb(c) : [1, 1, 1] }; } return !c && R.of(m).paint ? { m: m, c: [0.66, 0.64, 0.6] } : skin(m, c); };
    var flats = function (o) { // what is painted on the ground: [outlines, photo and color, road lines?]
        if (o.kind === 'ground') { return [[[o.points], groundSkin(o)]]; }
        var side = strip(o.points, o.width), whole = side.right.concat(side.left.slice().reverse()), ok = area(whole) > 0; for (var i = 0; ok && i < whole.length; i++) { for (var j = i + 2; j < whole.length; j++) { if (crosses(whole[i], whole[i + 1], whole[j], whole[(j + 1) % whole.length])) { ok = false; break; } } }
        return [[ok ? [whole] : quads(o.points, o.width), groundSkin(o)]].concat(o.markings ? [[dashes(o), { m: 'plain', c: [0.86, 0.85, 0.8] }, true]] : []);
    };
    // ground that lies on other ground is above it: how many layers are below this one
    var layers = function (o) {
        var k = { at: list, of: new Map() }; if (layers.known && layers.known.at === list) { return layers.known.of.get(o) || 1; } var flat = list.filter(function (x) { return x.kind === 'ground' || x.kind === 'road'; }), box = [];
        flat.forEach(function (a, i) { var q = bounds(a), u = mapAt(a.o, [q[0], q[1]]), v = mapAt(a.o, [q[2], q[3]]), n = 1; box.push([u[0], v[1], v[0], u[1]]); for (var j = 0; j < i; j++) { var b = box[j], c = box[i]; if (b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1]) { n = Math.max(n, k.of.get(flat[j]) + 1); } } k.of.set(a, Math.min(n, 12)); });
        layers.known = k; return k.of.get(o) || 1;
    };
    var painted = function (o) { // onto the terrain or Google's city, whatever its shape
        ticks++;
        return flats(o).map(function (f) {
            var one = f[0].length === 1 && f[1].m !== 'plain' && f[1].m !== 'water' && C.GroundPrimitive.supportsMaterials(O.scene), b = bounds(o), avg = R.of(f[1].m).avg, c = f[1].m === 'water' ? [0.2, 0.34, 0.4] : f[1].c;
            return O.scene.primitives.add(new C.GroundPrimitive({ allowPicking: false, classificationType: O.isGoogle() ? C.ClassificationType.CESIUM_3D_TILE : C.ClassificationType.TERRAIN,
                appearance: one ? R.onGround(f[1].m, c.map(function (v, i) { return v / avg[i]; }), b[2] - b[0], b[3] - b[1]) : new C.PerInstanceColorAppearance({ flat: true, translucent: false }),
                geometryInstances: f[0].map(function (r) { return new C.GeometryInstance({ geometry: new C.PolygonGeometry({ vertexFormat: one ? C.MaterialAppearance.MaterialSupport.TEXTURED.vertexFormat : C.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT, polygonHierarchy: new C.PolygonHierarchy(C.Cartesian3.fromDegreesArray([].concat.apply([], r.map(function (p) { return spot(o.o, p); })))) }), attributes: one ? undefined : { color: C.ColorGeometryInstanceAttribute.fromColor(new C.Color(c[0], c[1], c[2], 1)) } }); }) }));
        });
    };
    var laid = function (o) { // on the sheet of cleared land in Google 3D, which is a model of its own and cannot be painted on
        var m = new Mesh(), wait = false, level = layers(o);
        flats(o).forEach(function (f) {
            var pull = 0.25 + 0.2 * level + (f[2] ? 0.1 : 0), look = [[pull, 0, -1], [pull, 0, -1], [pull, 0, -1]], up = [[0, 0, 1], [0, 0, 1], [0, 0, 1]], add = function (a, b, c, deep) {
                if (deep < 6 && Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1])) > 5) { var x = middle([a, b]), y = middle([b, c]), z = middle([c, a]); add(a, x, z, deep + 1); add(x, b, y, deep + 1); add(z, y, c, deep + 1); add(x, y, z, deep + 1); return; }
                var h = [a, b, c].map(function (p) { var q = mapAt(o.o, p); return window.Open_Earth_Clear.height(q[0], q[1]); }), known = h.filter(function (v) { return typeof v === 'number'; });
                if (!known.length) { if (h.indexOf(null) >= 0) { wait = true; } return; }
                h = h.map(function (v) { return (typeof v === 'number' ? v : known[0]) + 0.03; }); m.flat(a, b, c, h, f[1], look, up);
            };
            f[0].forEach(function (r) { var t = C.PolygonPipeline.triangulate(r.map(function (q) { return new C.Cartesian2(q[0], q[1]); }), []); for (var i = 0; i < t.length; i += 3) { var v = [r[t[i]], r[t[i + 1]], r[t[i + 2]]]; if (area(v) < 0) { v.reverse(); } add(v[0], v[1], v[2], 0); } });
        });
        return { mesh: m, wait: wait };
    };
    var shapes = function (o) { // what throws a shadow
        if (o.kind === 'building') { return o.parts.map(function (p) { var s = { ring: outline(p), from: p.base, to: p.base + p.height }; if (p.roof_height) { s.to += p.roof_height * 0.45; } return s; }); }
        if (o.kind === 'wall') { return footprint(o).map(function (r) { return { ring: r, from: 0, to: o.height }; }); }
        var disc = function (p, r, a, b) { var ring = []; for (var i = 0; i < 12; i++) { var k = r * (0.8 + 0.4 * noise(i + p[0], p[1])); ring.push([p[0] + k * Math.cos(i * Math.PI / 6), p[1] + k * Math.sin(i * Math.PI / 6)]); } return { ring: ring, from: a, to: b }; };
        if (o.kind === 'trees') { return [].concat.apply([], o.points.map(function (p) { var t = treeAt(o, p), T = R.trees[t.kind], w = T.w / T.h * t.h; return [disc(p, t.h * 0.025, 0, t.h * 0.5), disc(p, w * 0.36, t.h * (t.kind === 'bush' ? 0.1 : 0.45), t.h * 0.85)]; })); }
        return footprint(o).map(function (r) { return { ring: inwards(r, Math.min(0.15, 0.1 * o.scale)), from: 0, to: tall(o) * (o.model === 'street_lamp' ? 0.1 : 0.8) }; });
    };
    var CARS = ['car_white', 'car_silver', 'car_black', 'car_blue', 'car_red', 'car_white', 'car_silver'];
    var drop = function (o) { var l = live.get(o); if (l) { ticks++; l.models.forEach(function (p) { O.scene.primitives.remove(p); }); live.delete(o); } };
    var away = function (o) { var p = O.pose; return Math.hypot((p.lon / RAD - o.o[1]) * 111320 * Math.cos(o.o[0] * RAD), (p.lat / RAD - o.o[0]) * 111320); };
    var model = function (o) { // makes, or makes again, the model of one object. false: the ground there is not known yet
        var l = live.get(o), google = O.isGoogle();
        if (o.kind === 'road' || o.kind === 'ground') {
            var key = (google ? 'g' + layers(o) : 's') + (google ? window.Open_Earth_Clear.list().map(function (c) { return c.sheet ? c.x + ',' + c.y : ''; }).join() : ''); if (l && l.key === key) { return true; }
            var on = google ? laid(o) : null; drop(o); l = { key: on && on.wait ? '' : key, models: painted(o) }; if (on) { l.models = l.models.concat(primitives(on.mesh, o, 0)); } live.set(o, l); return !(on && on.wait);
        }
        if (l && l.google === google && l.sure) { return true; } // measured from close by: it stays
        var at = samples(o), h = at.map(function (p) { return heightAt(o, p); }), known = h.filter(function (v) { return v !== undefined; }); if (!known.length) { return false; }
        var sorted = known.slice().sort(function (a, b) { return a - b; }), base = o.kind === 'building' && !google ? known.reduce(function (a, b) { return a + b; }, 0) / known.length : sorted[Math.floor(sorted.length * 0.3)]; // trees and cars in Google's city stand above the ground
        h = h.map(function (v) { return v === undefined || google && v > base + 4 ? base : v; });
        var sure = known.length === at.length && google && O.above() < 1500 && !at.some(function (p) { var m = mapAt(o.o, p); return window.Open_Earth_Clear.height(m[0], m[1]) === null; });
        if (l && l.google === google && Math.abs(l.base - base) < 0.15 && !h.some(function (v, i) { return Math.abs(v - l.h[i]) > 0.4; })) { l.sure = sure; return true; }
        var ground = function (p) { var best = 0, d = 1e18; at.forEach(function (q, i) { var e = (q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]); if (e < d) { d = e; best = h[i]; } }); return best - base; };
        var made; ticks++;
        if (o.kind === 'trees') { var by = {}; o.points.forEach(function (p) { var t = treeAt(o, p), q = spot(o.o, p); t.lon = q[0]; t.lat = q[1]; t.z = base + ground(p); (by[t.kind] = by[t.kind] || []).push(t); }); made = Object.keys(by).map(function (k) { return R.putTrees(k, by[k]); }); }
        else if (o.kind === 'model') { made = o.points.map(function (p) { var q = spot(o.o, p), n = o.model === 'car' ? CARS[Math.floor(noise(p[0], p[1]) * CARS.length)] : o.model; return R.putModel(n, q[0], q[1], base + ground(p), o.rotation, o.scale); }); }
        else { made = primitives(standing(o, ground), o, base); }
        var dark = R.putShadow(shapes(o), function (x, y) { var q = spot(o.o, [x, y]), h = heightAt(o, [x, y]); return [q[0], q[1], (h === undefined || Math.abs(h - base) > 2.5 ? base : h) + 0.04]; }); if (dark) { made.push(dark); }
        drop(o); live.set(o, { google: google, base: base, h: h, sure: sure, models: made }); return true;
    };
    var asked = false, turnAt = 0, quiet = 0, ticks = 0;
    var sync = function () { // a few models at a time, so the map keeps moving
        asked = false; if (!O) { return; }
        var gone = ticks; Array.from(live.keys()).forEach(function (o) { if (list.indexOf(o) < 0) { drop(o); } }); if (ticks !== gone) { O.scene.requestRender(); }
        var start = performance.now(), n = list.length, left = n, order = 0, was = ticks;
        while (left-- > 0 && performance.now() - start < 14) {
            var o = list[turnAt++ % n]; order++;
            if (away(o) > FAR) { drop(o); continue; }
            try { model(o); } catch (e) { console.warn('Open Earth: built object ' + o.id, e); live.set(o, { key: 'bad', google: O.isGoogle(), sure: true, models: [] }); }
        }
        if (ticks !== was || quiet > 0) { O.scene.requestRender(); } if (order < n) { soon(30); } else if (quiet > 0) { quiet--; soon(250); } // painted ground is made in the background: keep drawing until it shows
    };
    var soon = function (ms) { if (!asked && O) { asked = true; setTimeout(sync, ms || 0); } };
    var change = function (next, name) { // every edit comes through here
        var was = list; list = next; if (!save()) { list = was; save(); fail('This tablet has no room left to keep more. Delete something that was built first'); }
        window.Open_Earth_History.note('build', name); quiet = 12; asked = false; soon(); draw(); document.dispatchEvent(new CustomEvent('Open_Earth_Built')); // project.js looks again
    };

    // ================= for the AI =================
    var find = function (ids) { if (!Array.isArray(ids) || !ids.length) { fail('ids is empty'); } return ids.map(function (i) { return list.filter(function (o) { return o.id === i; })[0] || fail('There is no built object with id ' + i + '. Call get_map for the ids'); }); };
    var nextId = function () { return list.reduce(function (m, o) { return Math.max(m, o.id); }, 0) + 1; }, nextBatch = function () { return list.reduce(function (m, o) { return Math.max(m, o.batch); }, 0) + 1; };
    var moved = function (o, fn, a) { // a copy with every place in it moved by fn and every box turned by a
        var c = JSON.parse(JSON.stringify(o)); if (c.kind === 'model') { c.rotation = r2((c.rotation + a) % 360); } var p2 = function (p) { return fn(p).map(r2); }; if (c.points) { c.points = c.points.map(p2); }
        if (c.parts) { c.parts.forEach(function (p) { if (p.points) { p.points = p.points.map(p2); } else { p.at = p2(p.at); if (p.shape === 'box') { p.rotation = r2((p.rotation + a) % 360); } } }); } return c;
    };
    var relative = function (o, from) { return function (p) { return metresAt(from, mapAt(o.o, p)); }; }; // the places of an object, measured from another origin
    var center = function (items) { var o = items[0].o, b = [1e9, 1e9, -1e9, -1e9]; items.forEach(function (i) { var q = bounds(i), f = relative(i, o), u = f([q[0], q[1]]), v = f([q[2], q[3]]); b = [Math.min(b[0], u[0]), Math.min(b[1], u[1]), Math.max(b[2], v[0]), Math.max(b[3], v[1])]; }); var s = spot(o, [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]); return { lon: s[0], lat: s[1], size: Math.hypot(b[2] - b[0], b[3] - b[1]), tall: Math.max.apply(null, items.map(tall)) }; };
    var title = function (items) { var b = items.filter(function (o) { return o.kind === 'building'; }), one = b.filter(function (o) { return o.name; })[0] || items.filter(function (o) { return o.name; })[0]; return one ? one.name : b.length ? 'Building' : { road: 'Road', ground: 'Ground', trees: 'Trees', wall: 'Wall', model: 'Models' }[items[0].kind]; };
    var add = function (q) {
        var o = q.origin; if (!Array.isArray(o) || o.length !== 2 || !(Math.abs(o[0]) <= 84) || !(Math.abs(o[1]) <= 180)) { fail('origin must be [latitude, longitude]'); }
        if (!Array.isArray(q.objects) || !q.objects.length || q.objects.length > 150) { fail('objects needs 1 to 150 objects'); }
        if (list.length + q.objects.length > MOST) { fail('There is room for ' + (MOST - list.length) + ' more objects on this tablet'); }
        var id = nextId(), batch = nextBatch(), fresh = q.objects.map(function (x, i) { return Object.assign({ id: id + i, batch: batch, o: [+(+o[0]).toFixed(7), +(+o[1]).toFixed(7)] }, readObject(x, 'objects[' + i + ']')); });
        change(list.concat(fresh), fresh.length > 1 ? 'Build ' + title(fresh) + ' and ' + (fresh.length - 1) + ' more' : 'Build ' + title(fresh)); return fresh;
    };
    var overlaps = function (fresh) { // buildings that stand in each other, or on a road
        var out = [], solid = function (o) { return o.kind === 'building'; }; if (!fresh.length) { return out; }
        fresh.forEach(function (a) { list.forEach(function (b) {
            if (a === b || out.length > 7 || !(solid(a) && (solid(b) || b.kind === 'road') || solid(b) && a.kind === 'road') || (fresh.indexOf(b) >= 0 && b.id < a.id)) { return; }
            var f = relative(b, a.o), p = bounds(a), q = bounds(b), u = f([q[0], q[1]]), v = f([q[2], q[3]]); if (u[0] > p[2] || v[0] < p[0] || u[1] > p[3] || v[1] < p[1]) { return; }
            var low = function (o) { return solid(o) ? o.parts.filter(function (x) { return x.base < 4; }).map(outline) : footprint(o); }, B = low(b).map(function (r) { return r.map(f); });
            if (low(a).some(function (r) { return B.some(function (s) { return meet(r, s); }); })) { out.push((a.name || a.kind) + ' (id ' + a.id + ') overlaps ' + (b.name || b.kind) + ' (id ' + b.id + ')'); }
        }); });
        return out;
    };
    var edit = function (q) {
        var items = find(q.ids), c, next, made = items, name = { move: 'Move', rotate: 'Turn', copy: 'Copy', 'delete': 'Delete' }[q.action] || fail('action must be move, rotate, copy or delete');
        if (q.action === 'delete') { next = list.filter(function (o) { return items.indexOf(o) < 0; }); made = []; }
        else if (q.action === 'copy') {
            var by = point(q.by, 'by'), n = Math.round(number(q.count, 'count', 1, 50, 1)), id = nextId(), batch = nextBatch(); made = [];
            if (list.length + n * items.length > MOST) { fail('There is room for ' + (MOST - list.length) + ' more objects on this tablet'); }
            for (var i = 1; i <= n; i++) { items.forEach(function (o) { var k = moved(o, function (p) { return [p[0] + by[0] * i, p[1] + by[1] * i]; }, 0); k.id = id++; k.batch = batch; made.push(k); }); } next = list.concat(made);
        } else {
            var fn, a = 0; if (q.action === 'move') { by = point(q.by, 'by'); fn = function () { return function (p) { return [p[0] + by[0], p[1] + by[1]]; }; }; }
            else { a = number(q.angle, 'angle', -3600, 3600); c = center(items); fn = function (o) { var m = metresAt(o.o, [toX(c.lon), toY(c.lat)]); return function (p) { return turn(p, a, m); }; }; }
            made = items.map(function (o) { return moved(o, fn(o), a); }); next = list.map(function (o) { var k = items.indexOf(o); return k < 0 ? o : made[k]; });
        }
        change(next, name + ' ' + (items.length > 1 ? items.length + ' objects' : title(items))); return made;
    };

    // ================= the check drawing: a plan and a view from the south-west, made only from what was built =================
    var picture = function (ids, areas) {
        var items = ids && ids.length ? find(ids) : null; if (!items) { if (!list.length) { fail('Nothing is built yet'); } var at = center(list.filter(function (o) { return o.batch === list[list.length - 1].batch; })), reach = Math.max(150, at.size); items = list.filter(function (o) { var d = center([o]); return Math.hypot((d.lon - at.lon) * 111320 * Math.cos(at.lat * RAD), (d.lat - at.lat) * 111320) < reach; }); }
        var o0 = items[0].o, S = 760, c = document.createElement('canvas'), g = c.getContext('2d'), b = [1e9, 1e9, -1e9, -1e9]; c.width = 2 * S; c.height = S; g.fillStyle = '#f4f3ef'; g.fillRect(0, 0, 2 * S, S);
        items.forEach(function (o) { var f = relative(o, o0); footprint(o).forEach(function (r) { r.forEach(function (p) { p = f(p); b = [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]; }); }); });
        var w = Math.max(b[2] - b[0], b[3] - b[1], 5), k = (S - 90) / w, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, X = function (p) { return S / 2 + (p[0] - cx) * k; }, Y = function (p) { return S / 2 - (p[1] - cy) * k; }, path = function (r) { g.beginPath(); r.forEach(function (p, i) { g[i ? 'lineTo' : 'moveTo'](X(p), Y(p)); }); g.closePath(); };
        g.save(); g.beginPath(); g.rect(0, 0, S, S); g.clip();
        var css = function (k) { return 'rgb(' + k.c.map(function (v) { return Math.round(Math.min(1, v) * 255); }).join() + ')'; };
        ['ground', 'road', 'wall', 'building', 'model', 'trees'].forEach(function (kind) { items.forEach(function (o) {
            if (o.kind !== kind) { return; } var f = relative(o, o0);
            if (kind === 'trees') { o.points.forEach(function (p) { p = f(p); g.beginPath(); g.arc(X(p), Y(p), Math.max(2, o.height * 0.3 * k), 0, 7); g.fillStyle = 'rgba(70,110,55,.65)'; g.fill(); }); return; }
            (kind === 'building' ? o.parts.slice().sort(function (p, q) { return p.base + p.height - q.base - q.height; }).map(function (p) { return [outline(p), css(skin(p.roof_material, p.roof_color, 'membrane'))]; }) : footprint(o).map(function (r) { return [r, kind === 'model' ? '#3a5f8a' : kind === 'wall' ? css(skin(o.material, o.color, 'stucco')) : o.surface === 'water' ? '#3c6f8f' : css(groundSkin(o))]; })).forEach(function (r) { path(r[0].map(f)); g.fillStyle = r[1]; g.fill(); if (kind === 'building') { g.strokeStyle = '#222'; g.lineWidth = 1; g.stroke(); } });
        }); });
        g.setLineDash([9, 6]); g.strokeStyle = '#d02020'; g.lineWidth = 2; (areas || []).forEach(function (a) { a.shapes.forEach(function (s) { s.rings.forEach(function (r) { var p = []; for (var i = 0; i < r.length; i += 2) { p.push(metresAt(o0, [r[i], r[i + 1]])); } path(p); g.stroke(); }); }); }); g.setLineDash([]);
        g.font = '600 13px sans-serif'; g.textAlign = 'center'; if (items.length < 60) { items.forEach(function (o) { if (o.kind !== 'building') { return; } var d = bounds(o), p = relative(o, o0)([(d[0] + d[2]) / 2, (d[1] + d[3]) / 2]), t = o.id + ' · ' + r2(tall(o)) + ' m'; g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(t, X(p), Y(p)); g.fillStyle = '#111'; g.fillText(t, X(p), Y(p)); }); }
        var bar = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].filter(function (m) { return m * k < 190; }).pop() || 1; g.fillStyle = '#111'; g.fillRect(18, S - 22, bar * k, 4); g.textAlign = 'left'; g.fillText(bar + ' m', 18, S - 29); g.fillText('PLAN, north is up. Red: selected land', 18, 24); g.restore();
        // the 3D half, with a depth for every dot so nothing shows through
        var tris = []; items.forEach(function (o) { var f = relative(o, o0), flat = function () { return 0; }; flat.flat = true;
            if (o.kind === 'ground' || o.kind === 'road') { flats(o).slice(0, 1).forEach(function (q) { var col = o.surface === 'water' ? [0.24, 0.43, 0.56] : q[1].c; q[0].forEach(function (r) { var t = C.PolygonPipeline.triangulate(r.map(function (p) { return new C.Cartesian2(p[0], p[1]); }), []); for (var i = 0; i < t.length; i += 3) { tris.push([[0, 1, 2].map(function (j) { return f(r[t[i + j]]).concat(0.05 * layers(o)); }), col, 1]); } }); }); return; }
            standing(o, flat).each(function (m, name) { var avg = R.of(name).avg; for (var i = 0; i < m.pos.length; i += 9) { var n = [m.nor[i], m.nor[i + 1], m.nor[i + 2]], l = 0.55 + 0.2 * n[2] + 0.3 * Math.max(0, -0.25 * n[0] - 0.75 * n[1] + 0.3 * n[2]); tris.push([[0, 3, 6].map(function (j) { return f([m.pos[i + j], m.pos[i + j + 1]]).concat(m.pos[i + j + 2]); }), [m.tint[i] * avg[0], m.tint[i + 1] * avg[1], m.tint[i + 2] * avg[2]], l]); } }); });
        var q2 = Math.SQRT1_2, see = function (p) { var x = p[0] - cx, y = p[1] - cy, far = (x + y) * q2; return [(x - y) * q2, p[2] * 0.82 + far * 0.57, far * 0.82 - p[2] * 0.57]; }, e = [1e9, 1e9, -1e9, -1e9];
        tris.forEach(function (t) { t[0] = t[0].map(see); t[0].forEach(function (p) { e = [Math.min(e[0], p[0]), Math.min(e[1], p[1]), Math.max(e[2], p[0]), Math.max(e[3], p[1])]; }); });
        var z = (S - 70) / Math.max(e[2] - e[0], e[3] - e[1], 1), im = g.getImageData(S, 0, S, S), D = new Float32Array(S * S).fill(1e9);
        tris.forEach(function (t) {
            var p = t[0].map(function (v) { return [S / 2 + (v[0] - (e[0] + e[2]) / 2) * z, S / 2 - (v[1] - (e[1] + e[3]) / 2) * z, v[2]]; }), A = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]); if (Math.abs(A) < 1e-6) { return; }
            var x0 = Math.max(0, Math.floor(Math.min(p[0][0], p[1][0], p[2][0]))), x1 = Math.min(S - 1, Math.ceil(Math.max(p[0][0], p[1][0], p[2][0]))), y0 = Math.max(0, Math.floor(Math.min(p[0][1], p[1][1], p[2][1]))), y1 = Math.min(S - 1, Math.ceil(Math.max(p[0][1], p[1][1], p[2][1])));
            for (var y = y0; y <= y1; y++) { for (var x = x0; x <= x1; x++) {
                var u = ((p[1][0] - x) * (p[2][1] - y) - (p[2][0] - x) * (p[1][1] - y)) / A, v = ((p[2][0] - x) * (p[0][1] - y) - (p[0][0] - x) * (p[2][1] - y)) / A, s = 1 - u - v; if (u < -0.001 || v < -0.001 || s < -0.001) { continue; }
                var d = u * p[0][2] + v * p[1][2] + s * p[2][2], i = y * S + x; if (d < D[i]) { D[i] = d; im.data[4 * i] = t[1][0] * t[2] * 255; im.data[4 * i + 1] = t[1][1] * t[2] * 255; im.data[4 * i + 2] = t[1][2] * t[2] * 255; im.data[4 * i + 3] = 255; }
            } }
        });
        g.putImageData(im, S, 0); g.fillStyle = '#111'; g.fillText('3D, looking north-east. Windows, photo materials and real trees are not drawn here', S + 18, 24); g.fillRect(S, 0, 1, S);
        return c.toDataURL('image/jpeg', 0.85).split(',')[1];
    };

    // ================= "Built with AI" in the Places panel =================
    var draw = function () {
        if (!box) { return; } box.innerHTML = ''; var groups = {}, keys = []; list.forEach(function (o) { if (!groups[o.batch]) { groups[o.batch] = []; keys.unshift(o.batch); } groups[o.batch].push(o); });
        if (!keys.length) { box.innerHTML = '<p class="Empty_Line">Nothing built yet. Ask in the AI chat</p>'; return; }
        keys.forEach(function (k) {
            var items = groups[k], r = document.createElement('div'), t = document.createElement('span'), n = document.createElement('span'), s = document.createElement('span'), x = document.createElement('span');
            r.className = 'Row'; r.setAttribute('role', 'button'); t.className = 'Row_Text'; n.className = 'Row_Name'; s.className = 'Row_Sub'; x.className = 'Row_X'; x.setAttribute('role', 'button'); x.setAttribute('aria-label', 'Delete');
            n.textContent = title(items); s.textContent = items.length > 1 ? items.length + ' objects' : '1 object'; x.innerHTML = '<svg viewBox="0 0 24 24"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>'; r.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 21V9l7-5 7 5v12zM9 21v-6h4v6"/></svg>';
            t.appendChild(n); t.appendChild(s); r.appendChild(t); r.appendChild(x);
            r.addEventListener('click', function (e) { if (e.target.closest('.Row_X')) { change(list.filter(function (o) { return o.batch !== k; }), 'Delete ' + title(items)); O && O.say('Deleted. Undo brings it back', 3000); } else { fly(items); } }); box.appendChild(r);
        });
    };
    var fly = function (items) { var c = center(items); window.Open_Earth_App.lookAt(c.lon, c.lat, Math.max(50, c.size * 1.35, c.tall * 3.2), 25, 32); };

    window.Open_Earth_History.add('build', { copy: function () { return list; }, put: function (was) { list = was; save(); quiet = 12; asked = false; soon(); draw(); document.dispatchEvent(new CustomEvent('Open_Earth_Built')); } });
    document.addEventListener('Open_Earth_Ready', function () {
        O = window.Sozin_Open_Earth.tools; C = window.Cesium;
        // painted ground looks for the terrain between two heights. Scan city counts from the sea, the library's table from the ellipsoid: make room for the difference.
        // From far away Google's ground is rough: more room
        var T = C.ApproximateTerrainHeights, was = T && T.getMinimumMaximumHeights; if (was) { T.getMinimumMaximumHeights = function () { var r = was.apply(T, arguments), h = O.isGoogle() ? O.above() : 0, more = h > 12000 ? Math.min(30000, h * 0.04) : 150; return { minimumTerrainHeight: r.minimumTerrainHeight - more, maximumTerrainHeight: r.maximumTerrainHeight + more }; }; }
        quiet = 12; soon(); O.scene.globe.tileLoadProgressEvent.addEventListener(function (left) { if (!left && list.length) { soon(100); } });
        setInterval(function () { if (!document.hidden && list.length) { soon(); } }, 2000);
    });
    document.addEventListener('Open_Earth_View', function () { quiet = 12; soon(); });
    window.Open_Earth_Build = { add: add, edit: edit, list: function () { return list; }, find: find, overlaps: overlaps, picture: picture, center: center, fly: fly, bounds: bounds, tall: tall, footprint: footprint, outline: outline, size: area, within: within, metresAt: metresAt, mapAt: mapAt, relative: relative, meet: meet, models: function () { return live; } };
    draw();
})();
