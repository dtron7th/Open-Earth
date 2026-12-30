/* Open Earth - finds the individual farm fields in a satellite photo. Runs beside the app (a web worker), so the Earth keeps moving.
   In:  { w, h, rgba, mask, metres }   mask: 1 = road, water, building, 2 = woods, town (from the map)   metres: size of one pixel
   Out: [{ rings: [[x, y, ...], ...], cut }]   in photo pixels; the first ring is the outside, the others are holes
   1. smooth the photo without blurring its edges   2. measure the edges   3. every calm patch between edges is a start
   4. grow the starts until they meet   5. join neighbours that look the same   6. keep what looks like a field, draw round it */
var findFields = function (job) {
    'use strict';
    var w = job.w, h = job.h, n = w * h, src = job.rgba, mask = job.mask, mpp = job.metres, i, x, y, c;
    var MIN_AREA = 3000 / (mpp * mpp);          // 0.3 hectare (0.75 acre)
    var EDGE = 3.2, JOIN = 6.5;

    // ---- colours as lightness, red-green, blue-yellow (close to how eyes compare them) ----
    var cube = new Float32Array(1200), lin = new Float32Array(256);
    for (i = 0; i < 256; i++) { c = i / 255; lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    for (i = 0; i < 1200; i++) { c = i / 1000; cube[i] = c > 0.008856 ? Math.cbrt(c) : 7.787 * c + 16 / 116; }
    var ch = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (i = 0; i < n; i++) {
        var r = lin[src[i * 4]], g = lin[src[i * 4 + 1]], b = lin[src[i * 4 + 2]];
        var X = cube[(0.4339 * r + 0.3762 * g + 0.1899 * b) * 1000 | 0], Y = cube[(0.2126 * r + 0.7152 * g + 0.0722 * b) * 1000 | 0], Z = cube[(0.0178 * r + 0.1095 * g + 0.8727 * b) * 1000 | 0];
        ch[0][i] = 116 * Y - 16; ch[1][i] = 500 * (X - Y); ch[2][i] = 200 * (Y - Z);
    }

    // ---- roughness: trees and towns are rough, fields are calm ----
    var blur = function (a, rad) { // box blur
        var t = new Float32Array(n), o = new Float32Array(n), s, k = 1 / (2 * rad + 1);
        for (var y = 0; y < h; y++) {
            s = 0; var q = y * w;
            for (var j = -rad; j <= rad; j++) { s += a[q + Math.min(w - 1, Math.max(0, j))]; }
            for (var x = 0; x < w; x++) { t[q + x] = s * k; s += a[q + Math.min(w - 1, x + rad + 1)] - a[q + Math.max(0, x - rad)]; }
        }
        for (x = 0; x < w; x++) {
            s = 0;
            for (j = -rad; j <= rad; j++) { s += t[Math.min(h - 1, Math.max(0, j)) * w + x]; }
            for (y = 0; y < h; y++) { o[y * w + x] = s * k; s += t[Math.min(h - 1, y + rad + 1) * w + x] - t[Math.max(0, y - rad) * w + x]; }
        }
        return o;
    };
    var L = ch[0], sq = new Float32Array(n);
    for (i = 0; i < n; i++) { sq[i] = L[i] * L[i]; }
    var mean = blur(L, 3), rough = blur(sq, 3);
    for (i = 0; i < n; i++) { rough[i] = Math.sqrt(Math.max(0, rough[i] - mean[i] * mean[i])); }
    sq = mean = null;

    // ---- 1. smooth inside the fields, not across their edges ----
    var K2 = 1 / (7 * 7), a0 = blur(ch[0], 1), a1 = blur(ch[1], 1), a2 = blur(ch[2], 1), b0 = new Float32Array(a0), b1 = new Float32Array(a1), b2 = new Float32Array(a2);
    for (var pass = 0; pass < 14; pass++) {
        for (y = 1; y < h - 1; y++) {
            for (x = 1, i = y * w + 1; x < w - 1; x++, i++) {
                var p0 = a0[i], p1 = a1[i], p2 = a2[i], s0 = 0, s1 = 0, s2 = 0;
                for (var d = 0; d < 4; d++) {
                    var j = d === 0 ? i - 1 : d === 1 ? i + 1 : d === 2 ? i - w : i + w;
                    var d0 = a0[j] - p0, d1 = a1[j] - p1, d2 = a2[j] - p2, k = 0.22 / (1 + (d0 * d0 + d1 * d1 + d2 * d2) * K2 * 4);
                    s0 += d0 * k; s1 += d1 * k; s2 += d2 * k;
                }
                b0[i] = p0 + s0; b1[i] = p1 + s1; b2[i] = p2 + s2;
            }
        }
        var t0 = a0, t1 = a1, t2 = a2; a0 = b0; a1 = b1; a2 = b2; b0 = t0; b1 = t1; b2 = t2;
    }

    // ---- 2. edges: how much the colour changes over a few pixels ----
    var edge = new Float32Array(n), S = 2;
    for (y = S; y < h - S; y++) {
        for (x = S, i = y * w + S; x < w - S; x++, i++) {
            var gx = 0, gy = 0, u, v;
            for (d = -1; d <= 1; d++) {
                u = i + d * w; v = i + d;
                gx += Math.abs(a0[u + S] - a0[u - S]) + Math.abs(a1[u + S] - a1[u - S]) + Math.abs(a2[u + S] - a2[u - S]);
                gy += Math.abs(a0[v + S * w] - a0[v - S * w]) + Math.abs(a1[v + S * w] - a1[v - S * w]) + Math.abs(a2[v + S * w] - a2[v - S * w]);
            }
            // a thin line (hedge, track) has the same colour on both sides: compare the middle with its sides too
            var lx = Math.abs(2 * a0[i] - a0[i - 3 > 0 ? i - 3 : i] - a0[i + 3 < n ? i + 3 : i]), ly = y > 2 && y < h - 3 ? Math.abs(2 * a0[i] - a0[i - 3 * w] - a0[i + 3 * w]) : 0;
            edge[i] = Math.max(Math.sqrt(gx * gx + gy * gy) / 3, Math.max(lx, ly) * 0.6);
        }
    }

    // ---- 3. starts: calm places at least a few pixels away from any edge ----
    var far = new Uint8Array(n);
    for (i = 0; i < n; i++) { far[i] = mask[i] || edge[i] > EDGE ? 0 : 255; }
    for (y = 1; y < h; y++) { for (x = 1, i = y * w + 1; x < w - 1; x++, i++) { if (far[i]) { far[i] = Math.min(far[i], far[i - 1] + 1, far[i - w] + 1, far[i - w - 1] + 1, far[i - w + 1] + 1); } } }
    for (y = h - 2; y >= 0; y--) { for (x = w - 2, i = y * w + w - 2; x > 0; x--, i--) { if (far[i]) { far[i] = Math.min(far[i], far[i + 1] + 1, far[i + w] + 1, far[i + w + 1] + 1, far[i + w - 1] + 1); } } }
    var label = new Int32Array(n), stack = new Int32Array(n), count = 0, top, CORE = 3;
    for (i = 0; i < n; i++) {
        if (label[i] || far[i] < CORE) { continue; }
        count++; top = 0; stack[top++] = i; label[i] = count;
        while (top) {
            c = stack[--top]; x = c % w;
            if (x > 0 && !label[c - 1] && far[c - 1] >= CORE) { label[c - 1] = count; stack[top++] = c - 1; }
            if (x < w - 1 && !label[c + 1] && far[c + 1] >= CORE) { label[c + 1] = count; stack[top++] = c + 1; }
            if (c >= w && !label[c - w] && far[c - w] >= CORE) { label[c - w] = count; stack[top++] = c - w; }
            if (c < n - w && !label[c + w] && far[c + w] >= CORE) { label[c + w] = count; stack[top++] = c + w; }
        }
    }

    // ---- 4. grow the starts over the rest, calmest pixels first (a flood filling valleys) ----
    var next = new Int32Array(n).fill(-1), head = new Int32Array(256).fill(-1), tail = new Int32Array(256).fill(-1), seen = new Uint8Array(n), low = 0;
    var levelOf = function (q) { return Math.min(255, edge[q] * 5 | 0); };
    var push = function (q, at) { var l = Math.max(at, levelOf(q)); seen[q] = 1; next[q] = -1; if (head[l] < 0) { head[l] = q; } else { next[tail[l]] = q; } tail[l] = q; if (l < low) { low = l; } };
    for (i = 0; i < n; i++) { if (label[i]) { seen[i] = 1; } else if (mask[i]) { seen[i] = 1; label[i] = 0; } }
    var around = function (q, at) {
        var x = q % w;
        if (x > 0 && !seen[q - 1]) { label[q - 1] = label[q]; push(q - 1, at); }
        if (x < w - 1 && !seen[q + 1]) { label[q + 1] = label[q]; push(q + 1, at); }
        if (q >= w && !seen[q - w]) { label[q - w] = label[q]; push(q - w, at); }
        if (q < n - w && !seen[q + w]) { label[q + w] = label[q]; push(q + w, at); }
    };
    low = 255;
    var starts = []; for (i = 0; i < n; i++) { if (label[i]) { starts.push(i); } }
    starts.forEach(function (q) { around(q, 0); }); starts = null;
    while (low < 256) {
        if (head[low] < 0) { low++; continue; }
        c = head[low]; head[low] = next[c]; var l0 = low;
        around(c, l0);
    }

    // ---- 5. join neighbours: same colour and no real edge between them ----
    var parent = new Int32Array(count + 1), size = new Float64Array(count + 1), m0 = new Float64Array(count + 1), m1 = new Float64Array(count + 1), m2 = new Float64Array(count + 1);
    for (i = 0; i <= count; i++) { parent[i] = i; }
    for (i = 0; i < n; i++) { c = label[i]; if (c && far[i]) { size[c]++; m0[c] += a0[i]; m1[c] += a1[i]; m2[c] += a2[i]; } }
    var root = function (q) { while (parent[q] !== q) { parent[q] = parent[parent[q]]; q = parent[q]; } return q; };
    var walls = new Array(count + 1); for (i = 0; i <= count; i++) { walls[i] = new Map(); }
    var touch = function (p, q, x, y) {
        var a = label[p], b = label[q];
        if (!a || !b || a === b) { return; }
        var e = Math.max(edge[p], edge[q]), wall = walls[a].get(b);
        if (!wall) { wall = { n: 0, e: 0, x0: x, x1: x, y0: y, y1: y }; walls[a].set(b, wall); walls[b].set(a, wall); }
        wall.n++; wall.e += Math.min(e, 25);
        if (x < wall.x0) { wall.x0 = x; } if (x > wall.x1) { wall.x1 = x; } if (y > wall.y1) { wall.y1 = y; }
    };
    for (y = 0; y < h; y++) { for (x = 0, i = y * w; x < w; x++, i++) { if (x < w - 1) { touch(i, i + 1, x, y); } if (y < h - 1) { touch(i, i + w, x, y); } } }
    var cost = function (a, b, wall) {
        var e0 = m0[a] / size[a] - m0[b] / size[b], e1 = m1[a] / size[a] - m1[b] / size[b], e2 = m2[a] / size[a] - m2[b] / size[b];
        var colour = Math.sqrt(e0 * e0 * 0.8 + (e1 * e1 + e2 * e2) * 1.6), small = Math.min(size[a], size[b]);
        var v = Math.max(colour, wall.e / wall.n * 0.95);
        // people make straight field edges; a wandering line is only a wet patch or a change of soil inside one field
        if (wall.n > 12) { v *= Math.max(0.5, Math.min(1, 1.25 * (wall.x1 - wall.x0 + wall.y1 - wall.y0 + 2) / wall.n)); }
        return small < MIN_AREA ? v * (0.55 + 0.45 * small / MIN_AREA) : v; // little patches join more easily
    };
    var heap = [];
    var put = function (it) { var k = heap.length; heap.push(it); while (k) { var p = (k - 1) >> 1; if (heap[p].v <= heap[k].v) { break; } var t = heap[p]; heap[p] = heap[k]; heap[k] = t; k = p; } };
    var take = function () {
        var first = heap[0], last = heap.pop(), k = 0;
        if (heap.length) { heap[0] = last; for (;;) { var a = 2 * k + 1, m = k; if (a < heap.length && heap[a].v < heap[m].v) { m = a; } if (a + 1 < heap.length && heap[a + 1].v < heap[m].v) { m = a + 1; } if (m === k) { break; } var t = heap[m]; heap[m] = heap[k]; heap[k] = t; k = m; } }
        return first;
    };
    var stamp = new Int32Array(count + 1);
    var offer = function (a, b, wall) { var v = cost(a, b, wall); if (v < JOIN) { put({ v: v, a: a, b: b, sa: stamp[a], sb: stamp[b] }); } };
    for (i = 1; i <= count; i++) { walls[i].forEach(function (wall, o) { if (o > i) { offer(i, o, wall); } }); }
    while (heap.length) {
        var it = take(), A = it.a, B = it.b;
        if (parent[A] !== A || parent[B] !== B || stamp[A] !== it.sa || stamp[B] !== it.sb) { continue; }
        if (walls[A].size < walls[B].size) { var sw = A; A = B; B = sw; }
        parent[B] = A; stamp[A]++;
        size[A] += size[B]; m0[A] += m0[B]; m1[A] += m1[B]; m2[A] += m2[B];
        walls[A].delete(B);
        walls[B].forEach(function (wall, o) {
            if (o === A) { return; }
            walls[o].delete(B);
            var mine = walls[A].get(o);
            if (mine) {
                mine.n += wall.n; mine.e += wall.e;
                mine.x0 = Math.min(mine.x0, wall.x0); mine.x1 = Math.max(mine.x1, wall.x1); mine.y0 = Math.min(mine.y0, wall.y0); mine.y1 = Math.max(mine.y1, wall.y1);
            } else { walls[A].set(o, wall); walls[o].set(A, wall); }
        });
        walls[B] = null;
        walls[A].forEach(function (wall, o) { offer(A, o, wall); });
    }

    // ---- 6. what is left: is it a field? ----
    var box = new Map();
    for (i = 0; i < n; i++) {
        if (!label[i]) { continue; }
        c = label[i] = root(label[i]);
        var q = box.get(c); x = i % w; y = i / w | 0;
        if (!q) { box.set(c, q = { x0: x, x1: x, y0: y, y1: y, n: 0, rough: 0 }); }
        if (x < q.x0) { q.x0 = x; } if (x > q.x1) { q.x1 = x; } if (y > q.y1) { q.y1 = y; }
        q.n++; q.rough += rough[i];
    }
    var fields = [];
    box.forEach(function (q, id) {
        if (q.n < MIN_AREA || !size[id]) { return; }
        var l = m0[id] / size[id], a = m1[id] / size[id], b = m2[id] / size[id], r = q.rough / q.n;
        if (l < 14) { return; }                                 // deep shade and dark water
        if (r > 9 || (l < 36 && r > 4.5)) { return; }           // town; woods are dark and rough
        if (b < -6) { return; }                                 // blue: water, roofs
        if (l > 78 && Math.abs(a) < 3 && Math.abs(b) < 4) { return; } // concrete, snow, big roofs
        // this field alone, with a clear edge around it
        var W = q.x1 - q.x0 + 7, H = q.y1 - q.y0 + 7, m = new Uint8Array(W * H), x, y, i, k;
        for (y = q.y0; y <= q.y1; y++) {
            for (x = q.x0; x <= q.x1; x++) {
                i = y * w + x;
                if (label[i] !== id) { continue; }
                // the hedge or track the flood ran over is not part of the field
                var off = Math.abs(a0[i] - l) + Math.abs(a1[i] - a) + Math.abs(a2[i] - b);
                if (edge[i] > EDGE * 1.5 && off > 11) { continue; }
                m[(y - q.y0 + 3) * W + x - q.x0 + 3] = 1;
            }
        }
        shape(m, W, H, 2, MIN_AREA).forEach(function (m) { // same colour on both sides of a road: each piece is its own field
        var rings = outline(m, W, H, MIN_AREA * 0.35);
        if (!rings.length) { return; }
        var area = Math.abs(ringArea(rings[0])), around = 0, R = rings[0];
        for (k = 0; k < R.length; k += 2) { var e = (k + 2) % R.length; around += Math.hypot(R[e] - R[k], R[e + 1] - R[k + 1]); }
        if (area < MIN_AREA || 4 * Math.PI * area / (around * around) < 0.09) { return; } // thin strips and spiders
        var cut = false;
        for (k = 0; k < R.length; k += 2) { var ex = R[k] + q.x0 - 3, ey = R[k + 1] + q.y0 - 3; if (ex <= 4 || ey <= 4 || ex >= w - 5 || ey >= h - 5) { cut = true; } }
        fields.push({ cut: cut, rings: rings.map(function (g) { return g.map(function (v, k) { return v + (k % 2 ? q.y0 : q.x0) - 3; }); }) });
        });
    });
    return fields;

    function ringArea(p) { var s = 0; for (var k = 0, j = p.length - 2; k < p.length; j = k, k += 2) { s += p[j] * p[k + 1] - p[k] * p[j + 1]; } return s / 2; }

    // shave off whiskers (shrink, keep the pieces that are big enough, grow back) and close small dents
    function shape(m, W, H, r, least) {
        var grow = function (a, rad, val) { // val 1: grow the 1s, val 0: grow the 0s (= shrink)
            for (var t = 0; t < rad; t++) {
                var o = a.slice();
                for (var y = 1; y < H - 1; y++) { for (var x = 1, i = y * W + 1; x < W - 1; x++, i++) { if (a[i] !== val && (a[i - 1] === val || a[i + 1] === val || a[i - W] === val || a[i + W] === val)) { o[i] = val; } } }
                a = o;
            }
            return a;
        };
        var full = grow(grow(m, 1, 1), 1, 0), core = grow(full, r, 0), id = new Int32Array(W * H), good = [], cnt = 0, st = [];
        for (var i = 0; i < core.length; i++) {
            if (!core[i] || id[i]) { continue; }
            cnt++; var k = 0; st.push(i); id[i] = cnt;
            while (st.length) { var c = st.pop(); k++; [c - 1, c + 1, c - W, c + W].forEach(function (j) { if (core[j] && !id[j]) { id[j] = cnt; st.push(j); } }); }
            if (k > least * 0.5) { good.push(cnt); }
        }
        return good.map(function (one) {
            var o = new Uint8Array(W * H);
            for (var i = 0; i < o.length; i++) { o[i] = id[i] === one ? 1 : 0; }
            o = grow(o, r + 1, 1);
            for (i = 0; i < o.length; i++) { if (!full[i]) { o[i] = 0; } }
            return o;
        });
    }

    // walk along the pixel edges around the shape, then keep only the corners that matter
    function outline(m, W, H, hole) {
        var from = new Map(), add = function (a, b) { var l = from.get(a); if (l) { l.push(b); } else { from.set(a, [b]); } }, V = W + 1;
        for (var y = 1; y < H - 1; y++) {
            for (var x = 1; x < W - 1; x++) {
                var i = y * W + x; if (!m[i]) { continue; }
                var p = y * V + x;
                if (!m[i - W]) { add(p, p + 1); } if (!m[i + 1]) { add(p + 1, p + 1 + V); }
                if (!m[i + W]) { add(p + 1 + V, p + V); } if (!m[i - 1]) { add(p + V, p); }
            }
        }
        var rings = [];
        while (from.size) {
            var start = from.keys().next().value, at = start, last = 0, ring = [];
            do {
                var l = from.get(at), k = 0;
                if (l.length > 1) { for (var j = 0; j < l.length; j++) { var dir = l[j] - at; if ((last === 1 && dir === V) || (last === V && dir === -1) || (last === -1 && dir === -V) || (last === -V && dir === 1)) { k = j; } } }
                ring.push(at % V, at / V | 0);
                var to = l.splice(k, 1)[0]; if (!l.length) { from.delete(at); }
                last = to - at; at = to;
            } while (at !== start && from.has(at));
            rings.push(ring);
        }
        return rings.map(function (g) { return { g: g, a: ringArea(g) }; }).sort(function (a, b) { return Math.abs(b.a) - Math.abs(a.a); })
            .filter(function (q, k) { return k === 0 || Math.abs(q.a) > hole; })
            .map(function (q) { return simple(q.g, 1.5); }).filter(function (g) { return g.length >= 6; });
    }
    function simple(p, tol) {
        var n = p.length / 2; if (n < 5) { return p; }
        var keep = new Uint8Array(n), a = 0, b = 0, best = -1, i, d;
        for (i = 0; i < n; i++) { d = Math.hypot(p[2 * i] - p[0], p[2 * i + 1] - p[1]); if (d > best) { best = d; b = i; } }
        best = -1; for (i = 0; i < n; i++) { d = Math.hypot(p[2 * i] - p[2 * b], p[2 * i + 1] - p[2 * b + 1]); if (d > best) { best = d; a = i; } } // two real corners to begin with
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
    }
};
if (typeof module !== 'undefined') { module.exports = findFields; }
else { self.onmessage = function (e) { var out; try { out = { id: e.data.id, fields: findFields(e.data) }; } catch (x) { out = { id: e.data.id, error: String(x && x.message || x) }; } self.postMessage(out); }; }
