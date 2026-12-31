/* Open Earth - traces one field exactly, with an AI model that runs on the tablet itself (nothing is sent anywhere).
   Runs beside the app (a web worker), so the Earth keeps moving. The model is MobileSAM (Apache 2.0, see models/README.md).
   Two steps, because the first one is slow and the second one is quick:
   look:  { id, look: key, rgba }                  studies a square photo of SIDE x SIDE pixels and remembers it under this key
   trace: { id, trace: key, x, y, metres }         the outline of the field at pixel x, y   metres: size of one photo pixel
          -> { ring: [x, y, ...] or null, edges: how many sides of the photo the field runs off, area: square metres } */
var FieldTrace = (function () {
    'use strict';
    var SIDE = 1024, LOW = 256, Q = SIDE / LOW, MIN_AREA = 1500;

    // the photo as the model wants it: three layers, brightness evened out
    var prepare = function (rgba) {
        var n = SIDE * SIDE, out = new Float32Array(3 * n);
        for (var i = 0, j = 0; i < n; i++, j += 4) {
            out[i] = (rgba[j] - 123.675) / 58.395; out[i + n] = (rgba[j + 1] - 116.28) / 57.12; out[i + 2 * n] = (rgba[j + 2] - 103.53) / 57.375;
        }
        return out;
    };

    // the connected patch around one point, with its holes filled (a pond or a tree inside a field is part of it)
    var patch = function (is, w, h, x, y) {
        var m = new Uint8Array(w * h), stack = [y * w + x], size = 0, c, cx, i;
        if (!is(stack[0])) { return null; }
        m[stack[0]] = 1;
        var x0 = x, x1 = x, y0 = y, y1 = y;
        while (stack.length) {
            c = stack.pop(); cx = c % w; var cy = (c - cx) / w; size++;
            if (cx < x0) { x0 = cx; } if (cx > x1) { x1 = cx; } if (cy < y0) { y0 = cy; } if (cy > y1) { y1 = cy; }
            if (cx > 0 && !m[c - 1] && is(c - 1)) { m[c - 1] = 1; stack.push(c - 1); }
            if (cx < w - 1 && !m[c + 1] && is(c + 1)) { m[c + 1] = 1; stack.push(c + 1); }
            if (cy > 0 && !m[c - w] && is(c - w)) { m[c - w] = 1; stack.push(c - w); }
            if (cy < h - 1 && !m[c + w] && is(c + w)) { m[c + w] = 1; stack.push(c + w); }
        }
        // everything that can not be reached from the rim of the photo is inside
        var out = new Uint8Array(w * h), go = function (i) { if (!m[i] && !out[i]) { out[i] = 1; stack.push(i); } };
        for (i = 0; i < w; i++) { go(i); go((h - 1) * w + i); }
        for (i = 0; i < h; i++) { go(i * w); go(i * w + w - 1); }
        while (stack.length) { c = stack.pop(); cx = c % w; if (cx > 0) { go(c - 1); } if (cx < w - 1) { go(c + 1); } if (c >= w) { go(c - w); } if (c < w * (h - 1)) { go(c + w); } }
        for (i = 0; i < m.length; i++) { m[i] = out[i] ? 0 : 1; }
        return { m: m, size: size, edges: (x0 < 2 ? 1 : 0) + (y0 < 2 ? 1 : 0) + (x1 > w - 3 ? 1 : 0) + (y1 > h - 3 ? 1 : 0) };
    };

    // the model offers a few outlines (a part, the field, more than the field): take the clearest one
    var choose = function (masks, scores, x, y, metres) {
        var n = LOW * LOW, lx = Math.min(LOW - 1, x / Q | 0), ly = Math.min(LOW - 1, y / Q | 0), all = [];
        for (var k = 0; k < scores.length; k++) {
            var l = masks.subarray(k * n, (k + 1) * n), sure = 0, maybe = 0;
            var p = patch(function (i) { return l[i] > 0; }, LOW, LOW, lx, ly);
            if (!p || p.size * Q * Q * metres * metres < MIN_AREA) { continue; }
            for (var i = 0; i < n; i++) { if (l[i] > 1) { sure++; } if (l[i] > -1) { maybe++; } } // a clear edge hardly moves when the limit does
            all.push({ l: l, p: p, value: (scores[k] + sure / Math.max(1, maybe)) / 2 - 0.15 * p.edges });
        }
        if (!all.length) { return null; }
        var whole = all.filter(function (a) { return !a.p.edges; }); if (whole.length) { all = whole; }
        var best = Math.max.apply(null, all.map(function (a) { return a.value; }));
        // just as clear: the smaller one, two fields must not become one
        return all.filter(function (a) { return a.value >= best - 0.01; }).sort(function (a, b) { return a.p.size - b.p.size; })[0];
    };

    // walk round the shape where the model's answer crosses zero, between the pixels, so the line is finer than the mask itself
    var outline = function (l, m) {
        var W = LOW + 2, v = new Float32Array(W * W).fill(-8), x, y, i;
        for (y = 0; y < LOW; y++) { for (x = 0; x < LOW; x++) {
            i = y * LOW + x;
            // other patches and filled holes: only this shape counts
            v[(y + 1) * W + x + 1] = m[i] ? Math.max(l[i], 0.05) : Math.min(l[i], -0.05);
        } }
        var next = new Map(), key = function (x, y, down) { return (y * W + x) * 2 + (down ? 1 : 0); }; // a crossing on the side to the right of, or below, a pixel
        for (y = 0; y < W - 1; y++) { for (x = 0; x < W - 1; x++) {
            i = y * W + x;
            var a = v[i] > 0, b = v[i + 1] > 0, c = v[i + W + 1] > 0, d = v[i + W] > 0, code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
            if (code === 0 || code === 15) { continue; }
            var T = key(x, y, 0), R = key(x + 1, y, 1), B = key(x, y + 1, 0), L = key(x, y, 1);
            // the shape stays on the right-hand side of the walk
            var go = { 1: [[L, T]], 2: [[T, R]], 3: [[L, R]], 4: [[R, B]], 5: [[L, T], [R, B]], 6: [[T, B]], 7: [[L, B]], 8: [[B, L]], 9: [[B, T]], 10: [[T, R], [B, L]], 11: [[B, R]], 12: [[R, L]], 13: [[R, T]], 14: [[T, L]] }[code];
            go.forEach(function (g) { next.set(g[0], g[1]); });
        } }
        var best = [], bestArea = 0;
        while (next.size) {
            var start = next.keys().next().value, at = start, ring = [];
            do {
                i = at >> 1; x = i % W; y = (i - x) / W;
                var p = v[i], q = v[at & 1 ? i + W : i + 1], t = p / (p - q);
                ring.push(((at & 1 ? x : x + t) - 0.5) * Q, ((at & 1 ? y + t : y) - 0.5) * Q);
                var to = next.get(at); next.delete(at); at = to;
            } while (at !== start && next.has(at));
            var s = Math.abs(ringArea(ring)); if (s > bestArea) { bestArea = s; best = ring; }
        }
        for (i = 0; i < best.length; i++) { best[i] = Math.max(0, Math.min(SIDE, best[i])); }
        return best;
    };
    var ringArea = function (p) { var s = 0; for (var k = 0, j = p.length - 2; k < p.length; j = k, k += 2) { s += p[j] * p[k + 1] - p[k] * p[j + 1]; } return s / 2; };

    // the corners of the field: as few points as it takes, joined by straight lines. Trees and their shadows hide parts of an edge,
    // which leaves bites in the outline; a straight line from corner to corner runs right over them.
    // Every way round over the likely corners is weighed: field left outside a line counts fully, ground that a line adds
    // (mostly a bite) counts for less, and every corner has a price, so a corner stays only where the field really turns.
    var ADDED = 0.35, PRICE = 0.003, DEEP = 22; // DEEP: metres a tree or its shadow reaches into a field; what goes deeper is a yard or another field
    var corners = function (p, metres) {
        var c = simple(p, 1.6 / metres), m = c.length / 2, n = p.length / 2, at = [], from = 0, i, j, k;
        if (m < 5) { return c; }
        if (ringArea(p) < 0) { var turned = []; for (i = n - 1; i >= 0; i--) { turned.push(p[2 * i], p[2 * i + 1]); } return corners(turned, metres); }
        var area = ringArea(p), price = Math.max(60 / (metres * metres), Math.min(700 / (metres * metres), area * PRICE)), deep = DEEP / metres;
        for (i = 0; i < n && at.length < m; i++) { if (p[2 * i] === c[2 * at.length] && p[2 * i + 1] === c[2 * at.length + 1]) { at.push(i); } }
        if (at.length < m) { return c; }
        // begin at the point farthest from the middle: that one is a corner for certain
        var mx = 0, my = 0, far = -1, first = 0;
        for (i = 0; i < m; i++) { mx += c[2 * i] / m; my += c[2 * i + 1] / m; }
        for (i = 0; i < m; i++) { var r = Math.hypot(c[2 * i] - mx, c[2 * i + 1] - my); if (r > far) { far = r; first = i; } }
        var P = function (k) { k = at[(first + k) % m]; return k; };
        var weigh = function (a, b) { // the line from corner a to corner b against the outline between them
            var s = P(a), e = P(b), x = p[2 * s], y = p[2 * s + 1], dx = p[2 * e] - x, dy = p[2 * e + 1] - y, len = Math.hypot(dx, dy); if (e <= s) { e += n; }
            if (len < 1) { return Infinity; }
            var sum = 0, px = x, py = y, last = 0;
            for (var q = s + 1; q <= e; q++) {
                var qx = p[2 * (q % n)], qy = p[2 * (q % n) + 1], d = ((qx - x) * dy - (qy - y) * dx) / len, step = Math.hypot(qx - px, qy - py), mid = (d + last) / 2;
                sum += step * (mid > 0 ? mid : -mid * ADDED + 2 * Math.max(0, -mid - deep)); px = qx; py = qy; last = d;
            }
            return sum;
        };
        var cost = new Float64Array(m + 1).fill(Infinity), back = new Int32Array(m + 1); cost[0] = 0;
        for (j = 1; j <= m; j++) { for (i = 0; i < j; i++) {
            if (j - i === m || cost[i] + price >= cost[j]) { continue; }
            var v = cost[i] + price + weigh(i, j); if (v < cost[j]) { cost[j] = v; back[j] = i; }
        } }
        var out = []; for (k = back[m]; ; k = back[k]) { out.unshift(p[2 * P(k)], p[2 * P(k) + 1]); if (k === 0) { break; } }
        return out.length >= 6 ? meet(out, metres) : c;
    };
    // a corner that was rounded off or hidden comes out as two points close together: let the two long sides meet in one point
    var meet = function (c, metres) {
        for (var i = 0; i < c.length / 2 && c.length > 8; i++) {
            var n = c.length / 2, at = function (k) { k = (k % n + n) % n; return [c[2 * k], c[2 * k + 1]]; };
            var A = at(i - 1), B = at(i), C = at(i + 1), D = at(i + 2), ux = B[0] - A[0], uy = B[1] - A[1], vx = D[0] - C[0], vy = D[1] - C[1];
            var short = Math.hypot(C[0] - B[0], C[1] - B[1]), u = Math.hypot(ux, uy), w = Math.hypot(vx, vy), cr = ux * vy - uy * vx;
            if (short * metres > 45 || short > 0.6 * Math.min(u, w) || Math.abs(cr) < 0.45 * u * w) { continue; }
            var t = ((C[0] - A[0]) * vy - (C[1] - A[1]) * vx) / cr, X = A[0] + ux * t, Y = A[1] + uy * t;
            if (t < 1 || Math.max(Math.hypot(X - B[0], Y - B[1]), Math.hypot(X - C[0], Y - C[1])) * metres > 38) { continue; }
            var out = []; for (var j = 0; j < n; j++) { if (j === i) { out.push(X, Y); } else if (j !== (i + 1) % n) { out.push(c[2 * j], c[2 * j + 1]); } }
            c = out; i = -1;
        }
        return c;
    };
    var simple = function (p, tol) { // Douglas-Peucker on a closed line
        var n = p.length / 2; if (n < 5) { return p; }
        var keep = new Uint8Array(n), a = 0, b = 0, best = -1, i, d;
        for (i = 0; i < n; i++) { d = Math.hypot(p[2 * i] - p[0], p[2 * i + 1] - p[1]); if (d > best) { best = d; b = i; } }
        best = -1; for (i = 0; i < n; i++) { d = Math.hypot(p[2 * i] - p[2 * b], p[2 * i + 1] - p[2 * b + 1]); if (d > best) { best = d; a = i; } }
        if (a > b) { i = a; a = b; b = i; }
        keep[a] = keep[b] = 1;
        var jobs = [[a, b], [b, a + n]];
        while (jobs.length) {
            var j = jobs.pop(), s = j[0], e = j[1], sx = p[2 * (s % n)], sy = p[2 * (s % n) + 1], ex = p[2 * (e % n)] - sx, ey = p[2 * (e % n) + 1] - sy, len = Math.hypot(ex, ey) || 1, m = 0, at = -1;
            for (i = s + 1; i < e; i++) { d = Math.abs((p[2 * (i % n)] - sx) * ey - (p[2 * (i % n) + 1] - sy) * ex) / len; if (d > m) { m = d; at = i; } }
            if (m > tol) { keep[at % n] = 1; jobs.push([s, at], [at, e]); }
        }
        var o = []; for (i = 0; i < n; i++) { if (keep[i]) { o.push(p[2 * i], p[2 * i + 1]); } }
        return o;
    };

    // ort: the ONNX runtime, load(name): the bytes of a model file
    var start = function (ort, load) {
        var looks = new Map(), F = function (d, s) { return new ort.Tensor('float32', d, s); }, how = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
        // one model after the other, so the peak of the memory stays low
        var ready = load('field-look.onnx').then(function (b) { return ort.InferenceSession.create(b, how); }).then(function (look) {
            return load('field-trace.onnx').then(function (b) { return ort.InferenceSession.create(b, how); }).then(function (trace) { return { look: look, trace: trace }; });
        });
        ready.catch(function () { /* every job reports it */ });
        return {
            look: function (key, rgba) {
                return ready.then(function (s) { return s.look.run({ image: F(prepare(rgba), [1, 3, SIDE, SIDE]) }); }).then(function (r) {
                    looks.set(key, r.embed); if (looks.size > 6) { looks.delete(looks.keys().next().value); }
                });
            },
            trace: function (key, x, y, metres) {
                return ready.then(function (s) {
                    if (!looks.has(key)) { throw new Error('this photo was not studied'); }
                    return s.trace.run({ embed: looks.get(key), points: F(Float32Array.of(x, y, 0, 0), [1, 2, 2]), labels: F(Float32Array.of(1, -1), [1, 2]), mask: F(new Float32Array(LOW * LOW), [1, 1, LOW, LOW]), has_mask: F(new Float32Array(1), [1]) });
                }).then(function (r) {
                    var c = choose(r.masks.data, r.scores.data, x, y, metres); if (!c) { return { ring: null, edges: 0, area: 0 }; }
                    var ring = corners(outline(c.l, c.p.m), metres);
                    return { ring: ring.length >= 6 ? ring : null, edges: c.p.edges, area: Math.abs(ringArea(ring)) * metres * metres };
                });
            }
        };
    };
    return { start: start, SIDE: SIDE, corners: corners };
})();

if (typeof module !== 'undefined') { module.exports = FieldTrace; } else {
    // the runtime is built into the app (scripts/copy-cesium.js); on a computer with Live Server it comes from the internet
    var ORT = 'ort/';
    try { importScripts(ORT + 'ort.wasm.min.js'); } catch (x) { ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/'; importScripts(ORT + 'ort.wasm.min.js'); }
    self.ort.env.wasm.wasmPaths = new URL(ORT, self.location.href).href;
    self.ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    var tracer = FieldTrace.start(self.ort, function (name) {
        return fetch('models/' + name).then(function (r) { if (!r.ok) { throw new Error(name + ': ' + r.status); } return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); });
    });
    var line = Promise.resolve(); // one job at a time
    self.onmessage = function (e) {
        var d = e.data;
        line = line.then(function () { return d.look ? tracer.look(d.look, d.rgba) : tracer.trace(d.trace, d.x, d.y, d.metres); })
            .then(function (r) { self.postMessage({ id: d.id, result: r }); }, function (x) { self.postMessage({ id: d.id, error: String(x && x.message || x) }); });
    };
}
