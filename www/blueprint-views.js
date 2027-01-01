/* Open Earth - the front, side and back views of a building for the blueprint (blueprint.js), made from its 3D model.
   Every wall, roof and window of the model is looked at straight from one side, without perspective. Only what can be seen from there is drawn:
   each line is followed in small steps, and left out where something stands in front of it. The result is plain lines, so it can go to Xuan CAD too. */
(function () {
    'use strict';
    var B = window.Open_Earth_Build, near = window.Open_Earth_Project.near, RAD = Math.PI / 180;
    // where windows lie in one bay and one floor, as in real.js: from, to along the wall; from, to in height
    var PANE = { punched: [0.24, 0.76, 0.28, 0.78], ribbon: [0, 1, 0.34, 0.8], shop: [0.05, 0.95, 0.06, 0.82] };
    var cross = function (a, b, c) { var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
    var turn = function (p, a, c) { var s = Math.sin(a * RAD), k = Math.cos(a * RAD), x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * k - y * s, c[1] + x * s + y * k]; };

    // the faces of one part: { p: corners in metres, n: outwards, e: which sides to draw, w: window lines }. move: to the plan of the building
    var facesOf = function (s, move, out) {
        var r = B.outline(s).map(move), n = r.length, size = Math.abs(B.size(r)), z0 = s.base, z1 = z0 + s.height, top = s.roof === 'flat' && size > 30 && s.height > 2.2 ? z1 + 0.5 : z1, round = s.shape === 'cylinder', total = r.reduce(function (t, q, i) { return t + near(q, r[(i + 1) % n]); }, 0), run = 0, floors = Math.max(1, Math.round(s.height / (s.floor_height || 3.2)));
        var face = function (p, e) { out.push({ p: p, n: cross(p[0], p[1], p[2]), e: e, w: [] }); return out[out.length - 1]; };
        r.forEach(function (a, i) {
            var b = r[(i + 1) % n], L = near(a, b); if (L < 0.01) { return; } var f = face([a.concat(z0), b.concat(z0), b.concat(top), a.concat(top)], (round ? [[0, 1], [2, 3]] : [[0, 1], [1, 2], [2, 3], [3, 0]]).filter(function (e) { return e[0] !== 2 || !/gable|hip/.test(s.roof); })); /* a sloped roof covers the top of the wall */ if (round) { f.round = i; f.of = s; }
            if (!s.windows || s.windows === 'none' || !round && L < (s.bay || 3) * 0.45) { return; }
            var k = round ? Math.max(3, Math.round(total / s.bay)) / total : Math.max(1, Math.round(L / s.bay)) / L, u0 = round ? run * k : 0, u1 = u0 + L * k, h = s.height / floors, at = function (u, z) { var t = (u - u0) / (u1 - u0); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z]; }, j, v; run += L;
            if (s.windows === 'glass') { for (j = 0; j <= floors; j++) { f.w.push([at(u0, z0 + j * h), at(u1, z0 + j * h)]); } for (v = Math.ceil(u0 - 1e-6); v <= u1 + 1e-6; v++) { f.w.push([at(v, z0), at(v, z1)]); } return; }
            var w = PANE[s.windows]; for (j = 0; j < floors; j++) {
                var lo = z0 + (j + w[2]) * h, hi = z0 + (j + w[3]) * h; if (w[0] === 0) { f.w.push([at(u0, lo), at(u1, lo)], [at(u0, hi), at(u1, hi)]); }
                for (v = Math.floor(u0 + 1e-6); v < u1 - 1e-6; v++) { var x0 = Math.max(u0, v + w[0]), x1 = Math.min(u1, v + w[1]); if (x1 > x0 && w[0] !== 0) { f.w.push([at(x0, lo), at(x1, lo)], [at(x0, hi), at(x1, hi)]); if (s.windows === 'punched') { f.w.push([at(x0, (lo + hi) / 2), at(x1, (lo + hi) / 2)]); } } [v + w[0], v + w[1]].forEach(function (x, q) { if (x >= u0 - 1e-6 && x <= u1 + 1e-6 && !(w[0] === 0 && q && x < u1 - 1e-6)) { f.w.push([at(x, lo), at(x, hi)]); } }); }
            }
        });
        var rise = s.roof_height, all = [[0, 1], [1, 2], [2, 0]], four = [[0, 1], [1, 2], [2, 3], [3, 0]];
        if (s.roof === 'pyramid') { var m = r.reduce(function (t, q) { return [t[0] + q[0] / n, t[1] + q[1] / n]; }, [0, 0]).concat(z1 + rise); r.forEach(function (a, i) { var f = face([a.concat(z1), r[(i + 1) % n].concat(z1), m], round ? [[0, 1]] : all); if (round) { f.round = i; f.of = m; } }); }
        else if (s.roof === 'dome') { out.push({ dome: move(s.at), r: s.radius, z: z1, rise: rise }); }
        else if (/gable|hip/.test(s.roof)) { // as in build.js: the ridge runs along the longer side
            var w2 = s.size[0] / 2, d = s.size[1] / 2, flip = d > w2; if (flip) { var t = w2; w2 = d; d = t; } var put = function (x, y, z) { return move(turn([s.at[0] + (flip ? -y : x), s.at[1] + (flip ? x : y)], s.rotation, s.at)).concat(z); };
            var o = s.overhang || 0, low = z1 - o * rise / d, X = w2 + o, Y = d + o, R = s.roof === 'hip' ? w2 - d : X, peak = z1 + rise;
            face([put(-X, -Y, low), put(X, -Y, low), put(R, 0, peak), put(-R, 0, peak)], four); face([put(X, Y, low), put(-X, Y, low), put(-R, 0, peak), put(R, 0, peak)], four);
            if (s.roof === 'hip') { face([put(X, -Y, low), put(X, Y, low), put(R, 0, peak)], all); face([put(-X, Y, low), put(-X, -Y, low), put(-R, 0, peak)], all); }
            else { face([put(w2, -d, z1), put(w2, d, z1), put(w2, 0, peak)], []); face([put(-w2, d, z1), put(-w2, -d, z1), put(-w2, 0, peak)], []); [-1, 1].forEach(function (q) { out.push({ loose: [[put(q * X, -Y, low), put(q * X, 0, peak)], [put(q * X, Y, low), put(q * X, 0, peak)]], n: move([0, 0]) && (function () { var a = put(0, 0, 0), b = put(q, 0, 0); return [b[0] - a[0], b[1] - a[1], 0]; })() }); }); }
        }
    };
    // n: the way the view looks out of the wall, [x, y] on the plan. doors: [{ a, b, type }] on the outside walls of the ground floor
    var visible = function (faces, n) {
        var r = [-n[1], n[0]], flat = function (p) { return [p[0] * r[0] + p[1] * r[1], p[2], p[0] * n[0] + p[1] * n[1]]; }, seen = [], lines = [], done = {}, side = {};
        faces.forEach(function (f) {
            if (f.dome) { var c = flat(f.dome.concat(0)), p = []; for (var i = 0; i <= 24; i++) { var t = Math.PI * i / 24; p.push([c[0] + f.r * Math.cos(t), f.z + f.rise * Math.sin(t), c[2] + f.r * 0.3]); } seen.push({ p: p, d: function () { return c[2] + f.r * 0.3; } }); for (i = 0; i < 24; i++) { lines.push([p[i], p[i + 1], 0]); } return; }
            var v = f.n[0] * n[0] + f.n[1] * n[1]; if (f.loose) { if (v > 0.01) { f.loose.forEach(function (e) { lines.push([flat(e[0]), flat(e[1]), 0]); }); } return; }
            var front = v > 0.004; if (f.round !== undefined) { (side[f.round] = side[f.round] || []).push([f, front]); } if (!front) { return; }
            var q = f.p.map(flat), nr = f.n[0] * r[0] + f.n[1] * r[1], k = f.n[0] * f.p[0][0] + f.n[1] * f.p[0][1] + f.n[2] * f.p[0][2]; seen.push({ p: q, d: function (u, z) { return (k - nr * u - f.n[2] * z) / v; } });
            f.e.forEach(function (e) { lines.push([q[e[0]], q[e[1]], 0]); }); f.w.forEach(function (w) { lines.push([flat(w[0]), flat(w[1]), 1]); });
        });
        faces.forEach(function (f) { // a round wall ends where it turns away
            if (f.round === undefined) { return; } var last = faces.filter(function (x) { return x.of === f.of && near(x.p[1], f.p[0]) < 1e-6 && x !== f; })[0]; if (!last) { return; }
            var on = function (x) { return x.n[0] * n[0] + x.n[1] * n[1] > 0.004; }; if (on(last) !== on(f)) { lines.push([flat(f.p[0]), flat(f.p.length === 3 ? f.p[2] : f.p[3]), 0]); }
        });
        seen.forEach(function (f) { f.box = [1e9, 1e9, -1e9, -1e9, -1e9]; f.p.forEach(function (p) { f.box = [Math.min(f.box[0], p[0]), Math.min(f.box[1], p[1]), Math.max(f.box[2], p[0]), Math.max(f.box[3], p[1]), Math.max(f.box[4], p[2])]; }); });
        var out = []; lines.forEach(function (l) {
            var a = l[0], b = l[1], L = near(a, b); if (L < 0.02) { return; } var x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]), deep = Math.min(a[2], b[2]);
            var over = seen.filter(function (f) { return f.box[0] < x1 + 1e-6 && f.box[2] > x0 - 1e-6 && f.box[1] < y1 + 1e-6 && f.box[3] > y0 - 1e-6 && f.box[4] > deep + 0.03; }), at = function (t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; };
            var free = function (t) { var p = at(t); return !over.some(function (f) { return B.within(f.p, p) && f.d(p[0], p[1]) > p[2] + 0.03; }); };
            var add = function (s, e) { var p = at(s), q = at(e); if (near(p, q) < 0.03) { return; } var key = [p, q].map(function (v) { return Math.round(v[0] * 25) + ',' + Math.round(v[1] * 25); }).sort().join() + l[2]; if (!done[key]) { done[key] = 1; out.push({ a: [p[0], p[1]], b: [q[0], q[1]], window: !!l[2] }); } };
            if (!over.length) { add(0, 1); return; }
            var n2 = Math.max(2, Math.min(160, Math.ceil(L / 0.12))), edge = function (lo, hi, was) { for (var i = 0; i < 7; i++) { var m = (lo + hi) / 2; if (free(m) === was) { lo = m; } else { hi = m; } } return (lo + hi) / 2; }, from = null, was = false, t0 = 0;
            for (var i = 0; i < n2; i++) { var t = (i + 0.5) / n2, is = free(t); if (is && !was) { from = i ? edge(t0, t, false) : 0; } else if (!is && was) { add(from, edge(t0, t, true)); from = null; } was = is; t0 = t; } if (was) { add(from, 1); }
        });
        return out;
    };
    var make = function (s, others, doors) { // s: a building of blueprint.js. Gives { faces, top, front: [x, y] }
        var faces = [], put = function (o) { var f = B.relative(o, s.o.o), move = function (p) { return s.f.plan(f(p)); }; o.parts.forEach(function (p) { facesOf(p, move, faces); }); }; put(s.o); others.forEach(put);
        doors.forEach(function (d) { var L = near(d.a, d.b), n = [(d.b[1] - d.a[1]) / L * 0.07, -(d.b[0] - d.a[0]) / L * 0.07], h = d.type === 'garage' ? 2.6 : 2.15, a = [d.a[0] + n[0], d.a[1] + n[1]], b = [d.b[0] + n[0], d.b[1] + n[1]], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], f = { p: [a.concat(0), b.concat(0), b.concat(h), a.concat(h)], n: [n[0] / 0.07, n[1] / 0.07, 0], e: [[1, 2], [2, 3], [3, 0]], w: d.type === 'double' || d.type === 'sliding' ? [[m.concat(0), m.concat(h)]] : [] }; faces.push(f); }); // in front of the windows
        var top = 0; faces.forEach(function (f) { (f.p || []).forEach(function (p) { top = Math.max(top, p[2]); }); if (f.dome) { top = Math.max(top, f.z + f.rise); } });
        // the front is the side of the main entrance, or else the side with the most glass
        var ways = [[0, -1], [1, 0], [0, 1], [-1, 0]], score = ways.map(function (w) { var v = 0; faces.forEach(function (f) { if (f.w && f.p && f.w.length && f.n[0] * w[0] + f.n[1] * w[1] > 0.8) { v += near(f.p[0], f.p[1]) / 1000; } }); doors.forEach(function (d) { var L = near(d.a, d.b); if (d.type !== 'garage' && ((d.b[1] - d.a[1]) * w[0] - (d.b[0] - d.a[0]) * w[1]) / L > 0.8) { v = Math.max(v % 1 + (d.type === 'double' || d.type === 'sliding' ? 100 : 0) + L * 10, v); } }); return v; });
        return { faces: faces, top: top, front: ways[score.indexOf(Math.max.apply(null, score))] };
    };
    window.Open_Earth_Views = { make: make, visible: visible };
})();
