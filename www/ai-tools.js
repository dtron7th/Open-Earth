/* Open Earth - Claude's hands: the tools it calls from the AI chat (chat.js), run here on the map.
   Their descriptions are on the server: server/functions/earth.js in the Edge-CAD repo. A new tool needs both.
   Claude gets map data (OpenStreetMap), outlines and what was built. It never gets the satellite photo or Google's 3D city. */
(function () {
    'use strict';
    var F = window.Open_Earth_Fields, B = window.Open_Earth_Build, L = window.Open_Earth_Clear, RAD = Math.PI / 180, T = window.Open_Earth_Tools = { edited: false };
    var E = function () { return window.Open_Earth_App; }, O = function () { return window.Sozin_Open_Earth && window.Sozin_Open_Earth.tools; };
    var fail = function (t) { throw new Error(t); }, r1 = function (v) { return Math.round(v * 10) / 10; }, r6 = function (v) { return +v.toFixed(6); };
    var wait = function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };
    var toLon = function (x) { return (x - 0.5) * 360; }, toLat = function (y) { return Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD; };
    var originOf = function (a) { return [r6(toLat(a.y)), r6(toLon(a.x))]; }; // of a selected area: its pin
    var sizeOf = function (a) { var k = 40075016.686 * Math.cos(toLat(a.y) * RAD); return a.shapes.reduce(function (t, s) { return t + s.rings.reduce(function (u, r, i) { var m = F.measure({ rings: [r] }).size * k * k; return u + (i && s.rings.some(function (q) { return q !== r && F.inside(F.measure({ rings: [q] }), r[0], r[1]); }) ? -m : m); }, 0); }, 0); };
    var lines = function (o, ring) { // an outline in metres, without points that change less than 30 cm
        var p = []; for (var i = 0; i < ring.length; i += 2) { p.push(B.metresAt(o, [ring[i], ring[i + 1]])); }
        for (var tolerance = 0.3; ; tolerance *= 1.6) {
            var q = p.slice(), more = true;
            while (more && q.length > 4) { more = false; for (i = 0; i < q.length && q.length > 4; i++) { var u = q[(i + q.length - 1) % q.length], v = q[i], w = q[(i + 1) % q.length], l = Math.hypot(w[0] - u[0], w[1] - u[1]) || 1e-9; if (Math.abs((w[0] - u[0]) * (u[1] - v[1]) - (u[0] - v[0]) * (w[1] - u[1])) / l < tolerance) { q.splice(i, 1); more = true; } } }
            if (q.length <= 60 || tolerance > 50) { return q.map(function (v) { return v.map(r1); }); }
        }
    };
    var camera = function () {
        var v = E().view(), o = O(), g = null; try { g = o.groundUnder(o.box.clientWidth / 2, o.box.clientHeight / 2); } catch (e) { /* the sky */ }
        return { middle_of_screen: g ? [r6(g.latitude / RAD), r6(g.longitude / RAD)] : null, metres_above_ground: Math.round(o.above()), heading: Math.round(v.heading) % 360, tilt: Math.round(-v.pitch) };
    };
    T.context = function () { // sent with each message
        if (!E() || !E().isReady() || !O()) { return { map: 'still loading' }; }
        var all = B.list();
        return { camera: camera(), city: E().isGoogle() ? 'Google 3D' : 'Scan city',
            selected_areas: F.areas().map(function (a) { var m = sizeOf(a); return { name: a.name, origin: originOf(a), m2: Math.round(m), acres: +(m / 4046.856).toFixed(2), cleared: L.cleared('area') > 0 }; }),
            fields_button: F.isOn() ? 'on' : 'off', built_objects: all.length, last_built_ids: all.length ? all.filter(function (o) { return o.batch === all[all.length - 1].batch; }).map(function (o) { return o.id; }).slice(0, 40) : [] };
    };

    var getMap = function (q) {
        var areas = F.areas(), c = camera(), from = areas.length ? originOf(areas[0]) : c.middle_of_screen, out = { camera: c, city: E().isGoogle() ? 'Google 3D' : 'Scan city', origin: from };
        out.selected_areas = areas.map(function (a) { var m = sizeOf(a); return { name: a.name, pin: B.metresAt(from, [a.x, a.y]).map(r1), m2: Math.round(m), acres: +(m / 4046.856).toFixed(2), outlines: a.shapes.reduce(function (l, s) { return l.concat(s.rings.map(function (r) { return lines(from, r); })); }, []) }; });
        var near = from ? B.list().filter(function (o) { return Math.hypot((o.o[0] - from[0]) * 111320, (o.o[1] - from[1]) * 111320 * Math.cos(from[0] * RAD)) < 20000; }) : [];
        out.built = near.slice(-200).map(function (o) { var b = B.bounds(o), f = B.relative(o, from), m = f([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]); return { id: o.id, kind: o.kind, name: o.name, at: m.map(r1), size: [r1(b[2] - b[0]), r1(b[3] - b[1])], height: r1(B.tall(o)) }; });
        if (B.list().length > out.built.length) { out.built_note = (B.list().length - out.built.length) + ' more are far away or older and not listed'; }
        if (q.built_ids && q.built_ids.length) { out.built_details = B.find(q.built_ids.slice(0, 20)).map(function (o) { var c = Object.assign({}, o, { origin: o.o }); delete c.o; delete c.batch; return c; }); }
        out.land_cleared_in_selection = L.cleared('area') > 0 ? 'all of it' : L.cleared('building') > 0 ? 'its mapped buildings' : 'no';
        if (!areas.length) { out.note = 'No area is selected.'; return out; }
        return L.buildings().then(function (l) { out.real_buildings = l.sort(function (a, b) { return b.size - a.size; }).slice(0, 40).map(function (b) { return { use: b.kind || undefined, name: b.name || undefined, footprint_m2: Math.round(b.size), height_m: b.h || undefined, outline: lines(from, b.ring) }; }); return out; }, function () { out.real_buildings = 'The building map could not be loaded'; return out; });
    };
    var arrived = async function (signal) { await wait(300); for (var i = 0; i < 80 && E().flying() && !signal.aborted; i++) { await wait(100); }
        await wait(200); var g = O().scene.globe; for (i = 0; i < 30 && !O().isGoogle() && !g.tilesLoaded && !signal.aborted; i++) { await wait(100); } // rough ground puts the middle of the screen in the wrong place
    };
    var goTo = async function (q, signal) {
        var n = function (v, low, high, other) { v = +v; return isFinite(v) ? Math.max(low, Math.min(high, v)) : other; }, place = true, lon, lat;
        if (q.built_ids && q.built_ids.length) {
            var c = B.center(B.find(q.built_ids)); lon = c.lon; lat = c.lat; E().lookAt(lon, lat, n(q.distance, 15, 2e6, Math.max(50, c.size * 1.35, c.tall * 3.2)), n(q.heading, -360, 360, 25), n(q.tilt, 8, 90, 32));
        } else if (q.latitude !== undefined && q.longitude !== undefined) {
            lat = n(q.latitude, -85, 85); lon = n(q.longitude, -180, 180); if (lat === undefined || lon === undefined) { fail('latitude and longitude must be numbers'); }
            E().lookAt(lon, lat, n(q.distance, 15, 2e7, 900), n(q.heading, -360, 360, 0), n(q.tilt, 8, 90, 60));
        } else if (q.place) {
            place = await E().find(String(q.place).slice(0, 200)); if (!place) { fail('The map search did not find "' + q.place + '". Try a fuller name or address, or look up its coordinates'); }
            await arrived(signal); var m = camera().middle_of_screen; if (m) { lat = m[0]; lon = m[1]; }
            if (m && (q.distance !== undefined || q.tilt !== undefined || q.heading !== undefined)) { E().lookAt(m[1], m[0], n(q.distance, 15, 2e7, 900), n(q.heading, -360, 360, 0), n(q.tilt, 8, 90, 60)); }
        } else { fail('Give place, or latitude and longitude, or built_ids'); }
        await arrived(signal); var out = { camera: camera() }; if (lon !== undefined) { out.looking_at = [r6(lat), r6(lon)]; } return out;
    };
    var build = async function (q) {
        var fresh = B.add(q), notes = B.overlaps(fresh), areas = F.areas(), out = { ids: fresh.map(function (o) { return o.id; }) }, outside = [];
        T.edited = true;
        if (areas.length) { fresh.forEach(function (o) { var far = B.footprint(o).some(function (r) { return r.some(function (p) { var m = B.mapAt(o.o, [p[0] * 0.999, p[1] * 0.999]); return !areas.some(function (a) { return a.shapes.some(function (s) { return F.inside(s, m[0], m[1]); }); }); }); }); if (far) { outside.push(o.id); } }); }
        if (outside.length) { out.outside_selected_area = outside; }
        // real buildings in the way, from the map
        try {
            var b = [1, 1, 0, 0], solid = fresh.filter(function (o) { return o.kind === 'building'; }), rings = [];
            solid.forEach(function (o) { B.footprint(o).forEach(function (r) { var l = []; r.forEach(function (p) { var m = B.mapAt(o.o, p); l.push(m[0], m[1]); b = [Math.min(b[0], m[0]), Math.min(b[1], m[1]), Math.max(b[2], m[0]), Math.max(b[3], m[1])]; }); rings.push(F.measure({ rings: [l] })); }); });
            if (solid.length && b[2] - b[0] < 0.0005 && b[3] - b[1] < 0.0005) {
                var gone = O().gone.building, stand = (await Promise.race([O().footprints(b), wait(6000).then(function () { return []; })])).filter(function (f) { var s = F.measure({ rings: [f.ring] }); return !(gone && gone(f.x, f.y)) && rings.some(function (r) { return F.shared(s, r) > 0.04 || F.shared(r, s) > 0.04; }); });
                if (stand.length) { out.real_buildings_in_the_way = stand.length; notes.push('Real buildings stand where you built. Clear that land with clear_land'); }
            }
        } catch (e) { /* the building map is not there: no warning */ }
        if (notes.length) { out.warnings = notes; } return out;
    };
    var clear = async function (q) {
        var locked = F.areas().length && !window.Open_Earth_Buy.owns(F.picked()), buyFirst = 'The person has not bought the selected area yet, and only bought land can be cleared. Ask them to press the Buy button on the map. Do not clear it another way'; // the same rule as the buttons (buy.js)
        if (q.what === 'outline') {
            if (!Array.isArray(q.origin) || q.origin.length !== 2 || !Array.isArray(q.points) || q.points.length < 3 || q.points.length > 200 || q.points.some(function (p) { return !Array.isArray(p) || !isFinite(p[0]) || !isFinite(p[1]); })) { fail('outline needs origin and 3 to 200 points'); }
            var ring = [], w = 0; q.points.forEach(function (p) { var m = B.mapAt(q.origin, p); ring.push(m[0], m[1]); w = Math.max(w, Math.abs(p[0] - q.points[0][0]), Math.abs(p[1] - q.points[0][1])); });
            if (w > 3000) { fail('That outline is more than 3 km wide. Clear less land at a time'); }
            if (locked) { var one = F.measure({ rings: [ring] }); if (F.areas().some(function (a) { return a.shapes.some(function (s) { return F.shared(one, s) > 0.02 || F.shared(s, one) > 0.02; }); })) { fail(buyFirst); } }
            if (!L.outline(ring)) { fail('It could not be cleared: the outline has no area, or 60 places are cleared already'); } T.edited = true; return { done: 'The land inside the outline is bare soil now' };
        }
        if (!F.areas().length) { fail('No area is selected. Use outline, or ask the person to press the Fields button and tap the land'); }
        if (q.what === 'put_back') { var a = L.putBack('area'), b = L.putBack('building'); if (!a && !b) { fail('Nothing is cleared on the selected area'); } T.edited = true; return { done: 'It is back' }; }
        if (L.cleared('area')) { return { done: 'The selected area was cleared already' }; }
        if (locked && /^selected_/.test(q.what)) { fail(buyFirst); }
        if (q.what === 'selected_area') { L.area(); if (!L.cleared('area')) { fail('It could not be cleared'); } T.edited = true; return { done: 'The selected area is bare soil now' }; }
        if (q.what !== 'selected_buildings') { fail('what must be selected_area, selected_buildings, outline or put_back'); }
        if (L.cleared('building')) { return { done: 'Its buildings were cleared already' }; }
        await L.building(); if (!L.cleared('building')) { fail('The map knows no building on the selected area. Use selected_area if something has to go'); } T.edited = true; return { done: L.cleared('building') + ' buildings cleared' };
    };
    var setMap = function (q) {
        var names = { buildings: 'buildings', trees: 'trees', place_names: 'labels', borders: 'borders', height_map: 'heights' }, did = [];
        Object.keys(names).forEach(function (k) { if (typeof q[k] !== 'boolean') { return; } var c = document.querySelector('[data-layer="' + names[k] + '"]'); if (c.checked !== q[k]) { c.checked = q[k]; c.dispatchEvent(new Event('change')); } did.push(k); });
        if (!did.length) { fail('Name a layer to show or hide'); } return { done: did };
    };
    var price = async function (q, signal) {
        if (F.areas().length !== 1) { fail('Exactly one area must be selected. Ask the person to press the Fields button and tap the land'); }
        var p = await window.Open_Earth_Price.ask(signal); T.edited = true;
        return { typical: p.usd[0], low: p.usd[1], high: p.usd[2], currency: p.currency, land: p.land, building: p.building, confidence: p.confidence, property: p.property, address: p.address || p.map, method: p.method, similar: p.comps, sources: p.sources, note: 'The person sees the full result in the Properties tab on the left. Keep your answer short.' };
    };
    var RUN = { get_map: getMap, go_to: goTo, build: build, change_built: function (q) { var m = B.edit(q), o = B.overlaps(m), out = { ids: m.map(function (x) { return x.id; }) }; T.edited = true; if (o.length) { out.warnings = o; } return out; },
        view_built: function (q) { return { picture: B.picture(q.ids, F.areas()) }; }, clear_land: clear, estimate_price: price, set_map: setMap };
    T.names = Object.keys(RUN);
    T.run = async function (name, input, signal) { // gives back what goes into the tool_result
        try {
            if (!E() || !E().isReady() || !O()) { fail('The map is still loading. Try again in a moment'); }
            if (!RUN[name]) { fail('This copy of Open Earth does not know ' + name); }
            var r = await RUN[name](input || {}, signal); await wait(0);
            return { content: r.picture ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: r.picture } }] : JSON.stringify(r) };
        } catch (e) { return { content: e.message || String(e), is_error: true }; }
    };
    T.label = function (name, q) { // what the chat shows: while it runs, and after
        q = q || {}; var n = Array.isArray(q.objects) ? q.objects.length : 0, one = n && ((q.objects.filter(function (o) { return o && o.name; })[0] || {}).name), what = one ? one + (n > 1 ? ' and ' + (n - 1) + ' more' : '') : n ? n + ' object' + (n > 1 ? 's' : '') : '';
        switch (name) {
            case 'get_map': return ['Reading the map…', 'Read the map'];
            case 'go_to': return q.place ? ['Flying to ' + q.place + '…', 'Flew to ' + q.place] : ['Moving the camera…', 'Moved the camera'];
            case 'build': return ['Building' + (what ? ' ' + what : '') + '…', 'Built ' + (what || 'it')];
            case 'change_built': return ['Changing what was built…', { move: 'Moved', rotate: 'Turned', copy: 'Copied', 'delete': 'Deleted' }[q.action] + ' ' + ((q.ids || []).length || '') + ' object' + ((q.ids || []).length === 1 ? '' : 's')];
            case 'view_built': return ['Checking its work…', 'Checked its work'];
            case 'clear_land': return q.what === 'put_back' ? ['Putting the land back…', 'Put the land back'] : ['Clearing land…', 'Cleared land'];
            case 'estimate_price': return ['Looking up property prices…', 'Looked up property prices'];
            case 'set_map': return ['Changing the layers…', 'Changed the layers'];
            case 'web_search': return ['Searching the web' + (q.query ? ': ' + q.query : '') + '…', 'Searched' + (q.query ? ': ' + q.query : ' the web')];
            case 'web_fetch': return ['Reading a page…', 'Read a page'];
            case 'code_execution': case 'bash_code_execution': case 'text_editor_code_execution': return ['Calculating…', 'Calculated'];
        }
        return ['Working…', 'Done'];
    };
})();
