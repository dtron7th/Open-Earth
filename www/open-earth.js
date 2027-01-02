/* ============================================================================
   Open Earth - the 3D Earth (tablet app; the same engine that ran on sozin-x.com)
   Engine: CesiumJS (free, open source), loaded the first time the World tab is shown.

   PHOTOREAL 3D (the same textured 3D cities Google Earth uses)
   Fill in ONE of these two keys. With both empty, Open Earth uses free open data:
   satellite photos, real ground height, real building footprints and heights,
   with photo roofs and drawn walls.

   GOOGLE_MAPS_KEY   Google Cloud key with "Map Tiles API" and "Geocoding API" turned on.
                     This page is public, so restrict the key to your own website
                     addresses and set a daily quota in the Google Cloud console.
   CESIUM_ION_TOKEN  Token from a Cesium ion account (the free plan is non-commercial only).
   ============================================================================ */
(function () {
    'use strict';

    // the tablet app's build puts the key from the GitHub secret OPEN_EARTH_GOOGLE_MAPS_KEY (or OPEN_EARTH_CESIUM_TOKEN)
    // into cesium-local.js, so Google's scanned 3D cities show by default. Never type a key into this file.
    var BUILT_IN = window.OPEN_EARTH_KEYS || {};
    var GOOGLE_MAPS_KEY = BUILT_IN.google || '';
    var CESIUM_ION_TOKEN = BUILT_IN.ion || ''; // ion: Cesium OSM Buildings (3D Tiles); Google key: Google 3D

    // a key pasted into the app's own "Google 3D" box is kept in this browser only
    // the token box was taken out of the app: only the key built in by GitHub is used
    var KEY_NAME = 'Open_Earth_3D_Key', savedKey = '';
    try { localStorage.removeItem(KEY_NAME); } catch (e) { /* storage is switched off */ }
    if (savedKey) {
        if (/^AIza/.test(savedKey)) { GOOGLE_MAPS_KEY = GOOGLE_MAPS_KEY || savedKey; } else { CESIUM_ION_TOKEN = CESIUM_ION_TOKEN || savedKey; }
    }

    // the app build copies Cesium next to this file and sets OPEN_EARTH_CESIUM; otherwise it comes from the internet
    var CESIUM_URL = window.OPEN_EARTH_CESIUM || 'https://cdn.jsdelivr.net/npm/cesium@1.148.1/Build/Cesium/';
    var PMTILES_URL = 'https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm';
    var PHOTO_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?blankTile=false';
    var HEIGHT_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
    var OSM_URL = 'https://tiles.openfreemap.org/planet';
    var OVERTURE_LIST = 'https://stac.overturemaps.org/catalog.json';
    var GEOTIFF_URL = 'https://cdn.jsdelivr.net/npm/geotiff@2.1.3/+esm';
    var CANOPY_URL = 'https://data.source.coop/tge-labs/meta-chm-v2/chm/{q}.tif';
    var SCAN_FOLDER = 'open-earth-scans/';
    var OVERTURE_URL = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/{release}/buildings.pmtiles';

    var win = document.querySelector('.Open_Earth');
    var box = win.querySelector('.Open_Earth_Globe');
    var message = win.querySelector('.Open_Earth_Message');
    var statusText = win.querySelector('.Open_Earth_Status');
    var credits = win.querySelector('.Open_Earth_Credits');
    var help = win.querySelector('.Open_Earth_Help');
    var compassNeedle = win.querySelector('.Open_Earth_Compass_Needle');
    var searchInput = win.querySelector('.Open_Earth_Search input');

    // tablets and phones have far less graphics memory than a PC; "lite" graphics (Settings) uses even less
    var MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    var LITE = false;
    try { LITE = localStorage.getItem('Open_Earth_Graphics') === 'lite'; } catch (e) { /* storage is switched off */ }
    var MSAA = MOBILE || LITE ? 1 : 2;
    // building look (Layers): 'gray' = plain gray 3D buildings from map data, no scans or roof photos;
    // 'detailed' (default) = photo roofs, drawn walls and the laser-scan cities
    var GRAY = false;
    try { GRAY = localStorage.getItem('Open_Earth_Buildings') === 'gray'; } catch (e) { /* storage is switched off */ }

    var C = null;            // the Cesium library
    var widget = null, scene = null, camera = null;
    var photoreal = null;    // Google's textured 3D tiles while they are showing
    // Google 3D is the city the app opens with, until Scan city is chosen in Layers (the last choice is kept)
    var CITY_NAME = 'Open_Earth_City', wantGoogle = true, googleLoading = false;
    try { wantGoogle = localStorage.getItem(CITY_NAME) !== 'scan'; } catch (e) { /* storage is switched off */ }
    var chooseCity = function (google) { wantGoogle = google; try { localStorage.setItem(CITY_NAME, google ? 'google' : 'scan'); } catch (e) { /* storage is off */ } };
    var googleTiles = null;  // ...and while they are loaded, showing or not
    var starting = false, ready = false, whenReady = [];
    var PI = Math.PI, RAD = PI / 180, EARTH = 40075016.686, R = 6378137;

    var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
    var fill = function (url, z, x, y) { return url.replace('{z}', z).replace('{x}', x).replace('{y}', y); };
    var lonToX = function (lon, z) { return (lon + PI) / (2 * PI) * Math.pow(2, z); };
    var latToY = function (lat, z) {
        lat = clamp(lat, -1.4844, 1.4844);
        return (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / PI) / 2 * Math.pow(2, z);
    };
    var xToLon = function (x, z) { return x / Math.pow(2, z) * 2 * PI - PI; };
    var yToLat = function (y, z) { return Math.atan(Math.sinh(PI * (1 - 2 * y / Math.pow(2, z)))); };
    var hash = function (x, y) {
        var h = Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    };

    // keeps the newest answers of a loader, forgets failed ones so they can be tried again
    var remember = function (limit, load) {
        var map = new Map();
        return function (z, x, y) {
            var key = z + '/' + x + '/' + y, hit = map.get(key);
            if (hit) { map.delete(key); map.set(key, hit); return hit; }
            hit = load(z, x, y);
            map.set(key, hit);
            hit.catch(function () { map.delete(key); });
            if (map.size > limit) { map.delete(map.keys().next().value); }
            return hit;
        };
    };

    // ---- messages ----
    var messageTimer = null;
    var hideMessage = function () { clearTimeout(messageTimer); message.classList.remove('Open_Earth_Message_Shown'); };
    var showMessage = function (text, ms) {
        clearTimeout(messageTimer);
        message.textContent = text;
        message.classList.add('Open_Earth_Message_Shown');
        if (ms) { messageTimer = setTimeout(hideMessage, ms); }
    };

    // =====================================================================
    //  DATA
    // =====================================================================

    // ---- vector tile reader: returns { layer: { extent, features: [{ type, props, lines }] } } ----
    var readVectorTile = function (buffer, wanted) {
        var b = new Uint8Array(buffer), view = new DataView(b.buffer, b.byteOffset, b.byteLength), p = 0, out = {};
        var text = new TextDecoder();
        var varint = function () {
            var r = 0, m = 1, c;
            do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c > 127);
            return r;
        };
        var skip = function (wire) {
            if (wire === 0) { varint(); } else if (wire === 1) { p += 8; } else if (wire === 2) { var n = varint(); p += n; } else { p += 4; }
        };
        var string = function () { var n = varint(), s = text.decode(b.subarray(p, p + n)); p += n; return s; };
        var value = function (end) {
            var v = null;
            while (p < end) {
                var t = varint(), f = t >> 3;
                if (f === 1) { v = string(); }
                else if (f === 2) { v = view.getFloat32(p, true); p += 4; }
                else if (f === 3) { v = view.getFloat64(p, true); p += 8; }
                else if (f === 4 || f === 5) { v = varint(); }
                else if (f === 6) { v = varint(); v = v % 2 ? -(v + 1) / 2 : v / 2; }
                else if (f === 7) { v = !!varint(); }
                else { skip(t & 7); }
            }
            return v;
        };
        var readLayer = function (end) {
            var name = '', extent = 4096, keys = [], values = [], raw = [], n, e;
            while (p < end) {
                var t = varint(), f = t >> 3;
                if (f === 1) { name = string(); }
                else if (f === 2) { n = varint(); raw.push(p, p + n); p += n; }
                else if (f === 3) { keys.push(string()); }
                else if (f === 4) { n = varint(); e = p + n; values.push(value(e)); p = e; }
                else if (f === 5) { extent = varint(); }
                else { skip(t & 7); }
            }
            if (wanted.indexOf(name) < 0) { return; }
            var features = [];
            for (var i = 0; i < raw.length; i += 2) {
                p = raw[i];
                var feature = { type: 0, props: {}, lines: [] };
                while (p < raw[i + 1]) {
                    var ft = varint(), ff = ft >> 3;
                    if (ff === 2) {
                        n = varint(); e = p + n;
                        while (p < e) { var k = keys[varint()]; feature.props[k] = values[varint()]; }
                    } else if (ff === 3) { feature.type = varint(); }
                    else if (ff === 4) {
                        n = varint(); e = p + n;
                        var x = 0, y = 0, line = null;
                        while (p < e) {
                            var c = varint(), cmd = c & 7, count = c >> 3;
                            if (cmd === 7) { continue; }
                            while (count--) {
                                var dx = varint(), dy = varint();
                                x += (dx >> 1) ^ -(dx & 1); y += (dy >> 1) ^ -(dy & 1);
                                if (cmd === 1) { line = []; feature.lines.push(line); }
                                line.push(x, y);
                            }
                        }
                    } else { skip(ft & 7); }
                }
                features.push(feature);
            }
            out[name] = { extent: extent, features: features };
        };
        while (p < b.length) {
            var tag = varint();
            if (tag >> 3 === 3) { var n = varint(), end = p + n; readLayer(end); p = end; } else { skip(tag & 7); }
        }
        return out;
    };

    // ---- ground height ----
    // places where dry land really is below sea level; everywhere else the sea floor is drawn at sea level
    var LOW_LAND = [[35, 30.5, 36, 33.2], [-117.4, 35.6, -116.2, 37], [-116.4, 32.7, -115.2, 33.8], [46, 36, 55, 48], [88, 42, 90, 43.5], [40, 11.5, 42, 14.8], [26, 28.8, 29, 30.6], [3.3, 51.2, 7.2, 53.6]];
    var loadHeights = remember(140, function (z, x, y) {
        return fetch(fill(HEIGHT_URL, z, x, y)).then(function (r) {
            if (!r.ok) { throw new Error('no heights'); }
            return r.blob();
        }).then(function (blob) {
            return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        }).then(function (image) {
            var canvas = document.createElement('canvas');
            canvas.width = canvas.height = 256;
            var ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(image, 0, 0);
            image.close();
            var d = ctx.getImageData(0, 0, 256, 256).data, out = new Float32Array(65536);
            var lon = xToLon(x + 0.5, z) / RAD, lat = yToLat(y + 0.5, z) / RAD;
            var low = z > 5 && LOW_LAND.some(function (a) { return lon > a[0] && lon < a[2] && lat > a[1] && lat < a[3]; });
            for (var i = 0, j = 0; i < 65536; i++, j += 4) {
                var h = d[j] * 256 + d[j + 1] + d[j + 2] / 256 - 32768;
                out[i] = h < 0 && !low ? 0 : h;
            }
            return out;
        });
    });
    var readHeight = function (grid, px, py) {
        px = clamp(px - 0.5, 0, 254.999); py = clamp(py - 0.5, 0, 254.999);
        var x = px | 0, y = py | 0, fx = px - x, fy = py - y, i = y * 256 + x;
        return (grid[i] * (1 - fx) + grid[i + 1] * fx) * (1 - fy) + (grid[i + 256] * (1 - fx) + grid[i + 257] * fx) * fy;
    };
    var GRID = 33;
    // Cesium asks for latitude / longitude squares (so the poles are covered); the height pictures are web-map squares
    var terrainTile = function (x, y, level) {
        var z = Math.min(level + 1, 14), s = Math.pow(2, level + 1 - z), X = Math.floor(x / s), count = Math.pow(2, z), span = PI / Math.pow(2, level), north = PI / 2 - y * span;
        var rows = [], need = {}, j;
        for (j = 0; j < GRID; j++) {
            var lat = north - span * j / (GRID - 1), my = Math.abs(lat) > 1.4844 ? -1 : clamp(latToY(lat, z), 0, count - 1e-6);
            rows.push(my);
            if (my >= 0) { need[Math.floor(my)] = null; }
        }
        return Promise.all(Object.keys(need).map(function (Y) {
            return loadHeights(z, X, +Y).then(function (grid) { need[Y] = grid; }, function () { /* no heights here: flat */ });
        })).then(function () {
            var out = new Float32Array(GRID * GRID), ox = (x / s - X) * 256, step = 256 / s / (GRID - 1);
            for (j = 0; j < GRID; j++) {
                var my = rows[j], grid = my >= 0 ? need[Math.floor(my)] : null;
                if (grid) { for (var i = 0; i < GRID; i++) { out[j * GRID + i] = readHeight(grid, ox + i * step, (my % 1) * 256); } }
            }
            return out;
        });
    };
    var groundAt = function (lon, lat) {
        var x = lonToX(lon, 14), y = latToY(lat, 14);
        return loadHeights(14, Math.floor(x), Math.floor(y)).then(function (g) {
            return readHeight(g, (x % 1) * 256, (y % 1) * 256);
        }, function () { return 0; });
    };

    // ---- OpenStreetMap: names, borders, woods, parks ----
    var osmTemplate = null;
    var loadOsm = remember(160, function (z, x, y) {
        osmTemplate = osmTemplate || fetch(OSM_URL).then(function (r) { return r.json(); }).then(function (j) { return j.tiles[0]; });
        osmTemplate.catch(function () { osmTemplate = null; });
        return osmTemplate.then(function (t) { return fetch(fill(t, z, x, y)); }).then(function (r) {
            if (r.status === 404 || r.status === 204) { return {}; }
            if (!r.ok) { throw new Error('no map'); }
            return r.arrayBuffer().then(function (a) {
                return readVectorTile(a, ['place', 'water_name', 'transportation_name', 'boundary', 'landcover', 'water', 'building', 'poi', 'housenumber']);
            });
        });
    });

    // roads, water, woods and towns, for the Fields button (fields.js)
    var mapTile = remember(24, function (z, x, y) {
        return loadOsm(0, 0, 0).then(function () { return osmTemplate; }).then(function (t) { return fetch(fill(t, z, x, y)); }).then(function (r) {
            if (r.status === 404 || r.status === 204) { return {}; }
            if (!r.ok) { throw new Error('no map'); }
            return r.arrayBuffer().then(function (a) { return readVectorTile(a, ['transportation', 'water', 'waterway', 'building', 'landcover', 'landuse']); });
        });
    });

    // ---- buildings: Overture Maps (OpenStreetMap + Microsoft + Google + Esri footprints), newest release first ----
    var overture = null;
    var openOverture = function () {
        overture = overture || Promise.all([import(PMTILES_URL), fetch(OVERTURE_LIST).then(function (r) { return r.json(); })]).then(function (got) {
            var releases = got[1].links.map(function (l) { return (l.href.match(/(\d{4}-\d\d-\d\d\.\d+)\/catalog/) || [])[1]; }).filter(Boolean).sort().reverse();
            var tryNext = function () {
                if (!releases.length) { throw new Error('no building archive'); }
                var archive = new got[0].PMTiles(OVERTURE_URL.replace('{release}', releases.shift()));
                return archive.getHeader().then(function () { return archive; }, tryNext);
            };
            return tryNext();
        });
        overture.catch(function (error) { console.warn('Open Earth: building archive', error); setTimeout(function () { overture = null; }, 15000); });
        return overture;
    };
    var loadBuildings = function (x, y) {
        return openOverture().then(function (archive) { return archive.getZxy(14, x, y); }).then(function (tile) {
            return tile ? readVectorTile(tile.data, ['building', 'building_part']) : {};
        }).catch(function () {
            return loadOsm(14, x, y).then(function (t) { return { building: t.building }; });
        });
    };

    // =====================================================================
    //  CAMERA  -  the pose below is the truth, Cesium's camera just follows it
    // =====================================================================
    var pose = { lon: -40 * RAD, lat: 25 * RAD, h: 2.6e7, heading: 0, pitch: -PI / 2 };
    var FLOOR = 2.5, CEILING = 6e7;

    var frame = function (lon, lat) {
        var sl = Math.sin(lon), cl = Math.cos(lon), sp = Math.sin(lat), cp = Math.cos(lat);
        return { e: new C.Cartesian3(-sl, cl, 0), n: new C.Cartesian3(-sp * cl, -sp * sl, cp), u: new C.Cartesian3(cp * cl, cp * sl, sp) };
    };
    var mix = function (a, x, b, y, c, z) {
        return new C.Cartesian3(a.x * x + b.x * y + (c ? c.x * z : 0), a.y * x + b.y * y + (c ? c.y * z : 0), a.z * x + b.z * y + (c ? c.z * z : 0));
    };
    var sub = function (a, b) { return new C.Cartesian3(a.x - b.x, a.y - b.y, a.z - b.z); };
    var dot = function (a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; };
    var cross = function (a, b) { return new C.Cartesian3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); };
    var length = function (a) { return Math.sqrt(dot(a, a)); };
    var unit = function (a) { var l = length(a) || 1; return new C.Cartesian3(a.x / l, a.y / l, a.z / l); };
    var spin = function (v, axis, angle) { // turn v around a unit axis
        var c = Math.cos(angle), s = Math.sin(angle), k = dot(axis, v) * (1 - c), x = cross(axis, v);
        return new C.Cartesian3(v.x * c + x.x * s + axis.x * k, v.y * c + x.y * s + axis.y * k, v.z * c + x.z * s + axis.z * k);
    };

    var view = function (p) {
        var f = frame(p.lon, p.lat), sh = Math.sin(p.heading), ch = Math.cos(p.heading), sp = Math.sin(p.pitch), cp = Math.cos(p.pitch);
        var right = mix(f.e, ch, f.n, -sh), dir = mix(f.e, cp * sh, f.n, cp * ch, f.u, sp);
        return { pos: C.Cartesian3.fromRadians(p.lon, p.lat, p.h), dir: dir, right: right, up: cross(right, dir), f: f };
    };
    var poseFrom = function (p, pos, dir, right) {
        var g = C.Cartographic.fromCartesian(pos);
        if (!g) { return; }
        p.lon = g.longitude; p.lat = g.latitude; p.h = g.height;
        if (dir) {
            var f = frame(p.lon, p.lat);
            p.heading = Math.atan2(-dot(right, f.n), dot(right, f.e));
            p.pitch = Math.asin(clamp(dot(dir, f.u), -1, 1));
        }
    };
    var ray = function (v, x, y) {
        var ty = Math.tan(camera.frustum.fovy / 2), tx = ty * box.clientWidth / box.clientHeight;
        return unit(mix(v.dir, 1, v.right, (x / box.clientWidth * 2 - 1) * tx, v.up, (1 - y / box.clientHeight * 2) * ty));
    };
    // Ground under Google's 3D city, from the height pictures (sea-level height + geoid, a few metres exact).
    // Asking the 3D city itself means testing every triangle in it, far too slow to do for each name and each frame.
    var softGrids = new Map();
    var softGround = function (lon, lat) { // undefined while its height picture is on its way
        var z = pose.h < 4000 ? 12 : pose.h < 12000 ? 10 : pose.h < 200000 ? 8 : 5, n = Math.pow(2, z), x = lonToX(lon, z), y = latToY(lat, z), X = Math.floor(x), Y = Math.floor(y), key = z + '/' + X + '/' + Y, t = softGrids.get(key);
        if (!t) {
            t = { grid: null }; softGrids.set(key, t);
            if (softGrids.size > 60) { softGrids.delete(softGrids.keys().next().value); }
            loadHeights(z, (X % n + n) % n, clamp(Y, 0, n - 1)).then(function (grid) { t.grid = grid; labelsFor = -1; }, function () { setTimeout(function () { softGrids.delete(key); }, 5000); });
        }
        return t.grid ? readHeight(t.grid, (x - X) * 256, (y - Y) * 256) + geoidAt(lon, lat) : undefined;
    };
    var exact = { t: -1e9, lon: 9, lat: 9, h: undefined };
    var surfaceHeight = function (lon, lat) {
        var g = new C.Cartographic(lon, lat), h;
        if (photoreal) {
            var soft = softGround(lon, lat);
            if (pose.h - (soft === undefined ? 1500 : soft) > 600) { return soft; }
            // close to the ground the roofs matter too: ask the 3D city, at most a few times a second
            var now = performance.now();
            if (now - exact.t < 200 && Math.hypot(lon - exact.lon, lat - exact.lat) * R < 40) { return exact.h; }
            try { h = photoreal.getHeight(g, scene); } catch (e) { h = undefined; }
            if (h === undefined || h < -600) { h = soft; }
            exact = { t: now, lon: lon, lat: lat, h: h };
            return h;
        }
        try { h = scene.globe.getHeight(g); } catch (e) { h = undefined; }
        return h < -600 ? undefined : h; // while the ground is still loading, its first rough shape cuts far below the surface
    };
    // where the line of sight through a pixel meets that ground: { longitude, latitude, height above the sea }
    var softHit = function (x, y) {
        var line = new C.Ray(camera.positionWC, camera.getPickRay(new C.Cartesian2(x, y)).direction), h = 0, at = null;
        for (var i = 0; i < 4; i++) {
            var hit = C.IntersectionTests.rayEllipsoid(line, new C.Ellipsoid(R + h, R + h, 6356752.3142 + h));
            if (!hit || hit.start < 0) { return null; }
            at = C.Cartographic.fromCartesian(C.Ray.getPoint(line, hit.start));
            var next = softGround(at.longitude, at.latitude);
            if (next === undefined) { return { longitude: at.longitude, latitude: at.latitude }; }
            h = next;
        }
        return { longitude: at.longitude, latitude: at.latitude, height: h - geoidAt(at.longitude, at.latitude) };
    };
    // the ground under a pixel as { longitude, latitude }, in the scan city and in Google 3D (null = sky)
    var groundUnder = function (x, y) {
        if (photoreal) { return softHit(x, y); }
        var hit = scene.globe.pick(camera.getPickRay(new C.Cartesian2(x, y)), scene);
        return hit ? C.Cartographic.fromCartesian(hit) : null;
    };
    var pixelSize = function (distance) { return distance * 2 * Math.tan(camera.frustum.fovy / 2) / box.clientHeight; };

    // the last camera pose that was all real numbers: a turn that goes wrong (for example around a point
    // in space with the wheel button) puts the camera back here instead of stopping the 3D Earth
    var goodPose = null;
    var poseOk = function (p) { return isFinite(p.lon) && isFinite(p.lat) && isFinite(p.h) && isFinite(p.heading) && isFinite(p.pitch); };
    var apply = function () {
        if (!poseOk(pose)) {
            if (!goodPose) { return; }
            pose.lon = goodPose.lon; pose.lat = goodPose.lat; pose.h = goodPose.h; pose.heading = goodPose.heading; pose.pitch = goodPose.pitch;
        }
        pose.lat = clamp(pose.lat, -89.5 * RAD, 89.5 * RAD);
        pose.lon = C.Math.negativePiToPi(pose.lon);
        pose.heading = C.Math.zeroToTwoPi(pose.heading);
        pose.pitch = clamp(pose.pitch, -PI / 2, 85 * RAD);
        if (pose.h < 12000) {
            var ground = surfaceHeight(pose.lon, pose.lat);
            if (ground !== undefined && pose.h < ground + FLOOR) { pose.h = ground + FLOOR; }
        }
        pose.h = clamp(pose.h, -450, CEILING);
        camera.setView({ destination: C.Cartesian3.fromRadians(pose.lon, pose.lat, pose.h), orientation: { heading: pose.heading, pitch: pose.pitch, roll: 0 } });
        goodPose = { lon: pose.lon, lat: pose.lat, h: pose.h, heading: pose.heading, pitch: pose.pitch };
        scene.requestRender();
        viewChanged();
    };
    var readCamera = function () {
        poseFrom(pose, camera.positionWC);
        pose.heading = camera.heading; pose.pitch = camera.pitch;
    };

    // the point of the world under a pixel (undefined = sky)
    var pick = function (x, y) {
        var at = new C.Cartesian2(x, y), hit;
        if (pose.h < 60000 && scene.pickPositionSupported) {
            try { hit = scene.pickPosition(at); } catch (e) { hit = undefined; }
            if (hit) {
                var g = C.Cartographic.fromCartesian(hit);
                if (!g || g.height < -600 || g.height > 9500 || C.Cartesian3.distance(hit, camera.positionWC) < 0.5) { hit = undefined; }
            }
        }
        if (!hit && !photoreal) { hit = scene.globe.pick(camera.getPickRay(at), scene); }
        return hit || camera.pickEllipsoid(at, C.Ellipsoid.WGS84);
    };
    // the point to turn around: what is under the cursor, or the ground ahead when that is the sky or very far away
    var pivotAt = function (x, y) {
        var hit = pick(x, y), above = Math.max(20, pose.h - (surfaceHeight(pose.lon, pose.lat) || 0));
        if (hit && C.Cartesian3.distance(hit, camera.positionWC) < above * 12) { return hit; }
        var v = view(pose), flat = mix(v.f.n, Math.cos(pose.heading), v.f.e, Math.sin(pose.heading));
        return mix(v.pos, 1, flat, above * 3, v.f.u, -above);
    };

    // move the camera over the globe until world point T sits under pixel x, y (heading, tilt and height stay the same)
    var slide = function (p, T, x, y) {
        var r = length(T), q = { lon: p.lon, lat: p.lat, h: p.h, heading: p.heading, pitch: p.pitch };
        for (var i = 0; i < 20; i++) {
            var v = view(q), d = ray(v, x, y), b = dot(v.pos, d), disc = b * b - dot(v.pos, v.pos) + r * r;
            if (disc < 0 || dot(v.pos, v.pos) <= r * r) { return false; }
            var t = -b - Math.sqrt(disc);
            if (t <= 0 || t > 4 * C.Cartesian3.distance(v.pos, T) + 10) { return false; }
            var Q = mix(v.pos, 1, d, t), axis = cross(Q, T), s = length(axis) / (r * r);
            if (s * r < pixelSize(t) * 0.02) { break; }
            var g = C.Cartographic.fromCartesian(spin(v.pos, unit(axis), Math.asin(clamp(s, 0, 1))));
            if (Math.abs(g.latitude) > 89 * RAD) { return false; }
            q.lon = g.longitude; q.lat = g.latitude;
        }
        p.lon = q.lon; p.lat = q.lat;
        return true;
    };
    // move along the ground, in metres, seen from the camera (right, forward)
    var stroll = function (right, forward) {
        var sh = Math.sin(pose.heading), ch = Math.cos(pose.heading), k = 1 / (R + Math.max(0, pose.h) * 0);
        pose.lat += (forward * ch - right * sh) * k;
        pose.lon += (forward * sh + right * ch) * k / Math.max(0.05, Math.cos(pose.lat));
    };
    // zoom towards world point T, keeping it under pixel x, y. factor < 1 goes closer
    var dolly = function (factor, T, x, y) {
        var v = view(pose), away = sub(v.pos, T), d = length(away);
        if (factor < 1 && d * factor < 5) { return false; }
        if (factor > 1 && pose.h * factor > CEILING) { return false; }
        poseFrom(pose, mix(T, 1, away, factor));
        if (factor > 1 && pose.h > 1.5e6) { // the globe swings back to the middle on the way out to space
            pose.pitch += (-PI / 2 - pose.pitch) * Math.min(1, (factor - 1) * 3);
        }
        if (factor < 1 || pose.h < 4e6) { slide(pose, T, x, y); }
        return true;
    };
    // turn and tilt around world point T
    var MAX_TILT = -1.5 * RAD;
    var steep = function () { return -PI / 2; };
    var orbit = function (turn, tilt, T) {
        if (!T || !isFinite(T.x) || !isFinite(T.y) || !isFinite(T.z) || length(T) < 1000) { return; }
        var v = view(pose), up = C.Ellipsoid.WGS84.geodeticSurfaceNormal(T), away = sub(v.pos, T);
        tilt = clamp(tilt, -PI / 2 - pose.pitch, Math.max(0, MAX_TILT - pose.pitch));
        var pos = spin(away, v.right, tilt), dir = spin(v.dir, v.right, tilt), right = v.right;
        if (tilt > 0) { // stop before the camera goes into the ground
            var g = C.Cartographic.fromCartesian(mix(T, 1, pos, 1)), low = g ? surfaceHeight(g.longitude, g.latitude) : undefined;
            if (!g || (low !== undefined && g.height < low + FLOOR + 1)) { pos = away; dir = v.dir; }
        }
        poseFrom(pose, mix(T, 1, spin(pos, up, -turn), 1), spin(dir, up, -turn), spin(right, up, -turn));
    };

    // =====================================================================
    //  NAVIGATION  -  same mouse and keys as Google Earth
    // =====================================================================
    var keys = {}, keyTurn = 0, keyTilt = 0, keyX = 0, keyY = 0, keyZoom = 0, keyRise = 0;
    var zoomLeft = 0, zoomSpot = null;      // zoom still to be played out
    var drag = null;                        // mouse drag. There is no glide after letting go: on a slow tablet a short drag could spin the whole Earth
    var turnTo = null;                      // smooth turn to a heading and tilt
    var flying = false, flyEnd = null;      // flyEnd: where the flight will stop
    var fingers = new Map(), pinch = null;
    var cursor = null, lastRight = null;
    var repeating = null;                   // the held key that repeats: when that stops without a key-up, the key-up got lost
    var trip = 0;                           // goes up with every new move: a flight still waiting for its place or ground height is then dropped

    var stopAll = function () {
        trip++;
        zoomLeft = 0; turnTo = null; keyTurn = keyTilt = keyX = keyY = keyZoom = keyRise = 0;
        if (flying) { flying = false; camera.cancelFlight(); readCamera(); }
    };
    var addZoom = function (amount, x, y) { // amount > 0 goes closer
        trip++; turnTo = null;
        if (flying) { stopAll(); }
        if (!zoomSpot || Math.abs(zoomSpot.x - x) > 3 || Math.abs(zoomSpot.y - y) > 3 || Math.abs(zoomLeft) < 0.002) {
            zoomSpot = { x: x, y: y, T: pivotOrSpace(x, y) };
        }
        zoomLeft = clamp(zoomLeft + amount, -4, 4);
    };
    var pivotOrSpace = function (x, y) {
        if (pose.h > 1e6) { // cursor beside the globe: zoom to the middle
            return pick(x, y) || pick(box.clientWidth / 2, box.clientHeight / 2) || C.Cartesian3.fromRadians(pose.lon, pose.lat, 0);
        }
        var hit = pick(x, y);
        return hit || pivotAt(x, y);
    };
    var middle = function () { return { x: box.clientWidth / 2, y: box.clientHeight / 2 }; };
    var turnSmoothly = function (heading, pitch, ms) {
        stopAll();
        var m = middle(), T = pick(m.x, m.y);
        if (!T || (pose.pitch > -8 * RAD)) { T = pivotAt(m.x, m.y); }
        turnTo = { heading: heading === null ? pose.heading : heading, pitch: pitch === null ? pose.pitch : pitch, T: T, t: 0, ms: ms || 700, h0: pose.heading, p0: pose.pitch, dh: 0, dp: 0 };
        turnTo.dh = C.Math.negativePiToPi(turnTo.heading - pose.heading);
        turnTo.dp = turnTo.pitch - pose.pitch;
    };
    var flyTo = function (lon, lat, range, heading, pitch, seconds, ground) {
        stopAll();
        var T = C.Cartesian3.fromRadians(lon, lat, ground || 0), f = frame(lon, lat), flat = mix(f.n, Math.cos(heading), f.e, Math.sin(heading));
        var pos = mix(T, 1, flat, -range * Math.cos(pitch), f.u, -range * Math.sin(pitch));
        flying = true;
        flyEnd = { heading: heading, pitch: pitch }; poseFrom(flyEnd, pos); viewChanged();
        camera.flyTo({
            destination: pos, orientation: { heading: heading, pitch: pitch, roll: 0 }, duration: seconds,
            complete: function () { flying = false; readCamera(); apply(); }
        });
    };
    // fly as soon as the height of the ground there is known, unless you started moving the Earth yourself in the meantime
    var flyOver = function (lon, lat, range, seconds) {
        var mine = ++trip;
        groundAt(lon, lat).then(function (g) { if (mine === trip) { flyTo(lon, lat, range, 0, -PI / 2, seconds, g); } });
    };
    // "Go there": the place comes to the middle of the screen while you keep the direction and tilt you were looking with.
    // (It used to end straight down and facing north, so the Earth handled differently from before.) Close by it is a short hop.
    var goThere = function (lon, lat, range) {
        var mine = ++trip;
        groundAt(lon, lat).then(function (g) {
            if (mine !== trip) { return; }
            if (photoreal) { g += geoidAt(lon, lat); } // Google's city stands on the ellipsoid, not on sea level
            var from = flying && flyEnd ? flyEnd : pose, far = pose.h > 50000; // pressed again on the way: keep the view it was going to
            var heading = far ? 0 : from.heading, pitch = far ? -PI / 2 : clamp(from.pitch, -PI / 2, -30 * RAD); // not so flat that hills and roofs hide the place
            var way = C.Cartesian3.distance(camera.positionWC, C.Cartesian3.fromRadians(lon, lat, g));
            flyTo(lon, lat, range, heading, pitch, way < 5000 ? 1.5 : way < 100000 ? 3 : 4.5, g);
        });
    };
    var spaceRange = function () { return R / Math.sin(Math.min(camera.frustum.fovy, camera.frustum.fovy * box.clientWidth / box.clientHeight) / 2) * 1.12; };

    var place = function (e) { var r = box.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

    var startPinch = function () {
        var f = Array.from(fingers.values());
        var mx = (f[0].x + f[1].x) / 2, my = (f[0].y + f[1].y) / 2;
        pinch = { d: Math.hypot(f[1].x - f[0].x, f[1].y - f[0].y), a: Math.atan2(f[1].y - f[0].y, f[1].x - f[0].x), x: mx, y: my, T: pivotOrSpace(mx, my), mode: null, sx: mx, sy: my };
        pinch.sd = pinch.d; pinch.sa = pinch.a;
    };
    var movePinch = function () {
        var f = Array.from(fingers.values());
        var mx = (f[0].x + f[1].x) / 2, my = (f[0].y + f[1].y) / 2, d = Math.max(10, Math.hypot(f[1].x - f[0].x, f[1].y - f[0].y)), a = Math.atan2(f[1].y - f[0].y, f[1].x - f[0].x);
        if (!pinch.mode) {
            var slid = Math.abs(my - pinch.sy), spread = Math.abs(d - pinch.sd), turned = Math.abs(C.Math.negativePiToPi(a - pinch.sa)) * d / 2;
            if (Math.max(slid, spread, turned) < 10) { return; }
            pinch.mode = slid > spread * 1.5 && slid > turned * 1.5 && Math.abs(Math.sin(a)) < 0.6 ? 'tilt' : 'zoom';
            if (pinch.mode === 'tilt') { var m = middle(); pinch.T = pivotAt(m.x, m.y); }
        }
        if (pinch.mode === 'tilt') { orbit(0, -(my - pinch.y) * 0.005, pinch.T); }
        else {
            orbit(-C.Math.negativePiToPi(a - pinch.a), 0, pinch.T);
            dolly(pinch.d / d, pinch.T, mx, my);
            slide(pose, pinch.T, mx, my);
        }
        pinch.d = d; pinch.a = a; pinch.x = mx; pinch.y = my;
        apply();
    };

    var startDrag = function (e, at) {
        // left = move. Shift or wheel button = turn and tilt. Ctrl = look around. Right = zoom (up / down) or turn (left / right)
        var kind = e.button === 1 || (e.button === 0 && e.shiftKey) ? 'orbit' : e.button === 2 ? 'right' : e.ctrlKey || e.metaKey ? 'look' : 'pan';
        drag = { kind: kind, id: e.pointerId, button: e.button, x: at.x, y: at.y, sx: at.x, sy: at.y, moved: false, t: performance.now() };
        if (kind === 'pan') {
            drag.T = pick(at.x, at.y);
            drag.d = drag.T ? C.Cartesian3.distance(drag.T, camera.positionWC) : Math.max(50, pose.h);
        }
        // out in space there is no ground under an empty patch of sky: turn around the globe instead
        else if (kind === 'orbit') { drag.T = pose.h > 1e6 ? pivotOrSpace(at.x, at.y) : pivotAt(at.x, at.y); }
        else if (kind === 'right') { drag.T = pivotOrSpace(at.x, at.y); }
    };
    var panTo = function (x, y) {
        if (drag.T && slide(pose, drag.T, x, y)) { return; }
        // near the horizon or beside the globe there is nothing to hold on to: move by the same number of pixels instead
        var size = Math.min(pixelSize(Math.min(drag.d, Math.max(60, pose.h * 6))), PI * R / box.clientHeight * 0.8);
        stroll(-(x - drag.x) * size, (y - drag.y) * size);
        drag.T = null;
    };
    var moveDrag = function (at) {
        var dx = at.x - drag.x, dy = at.y - drag.y;
        if (!drag.moved && Math.hypot(at.x - drag.sx, at.y - drag.sy) < 3) { return; }
        if (!drag.moved) { drag.moved = true; box.classList.add('Open_Earth_Grabbing'); }
        if (drag.kind === 'pan') {
            panTo(at.x, at.y);
        } else if (drag.kind === 'orbit') { orbit(dx * 0.006, dy * 0.005, drag.T); }
        else if (drag.kind === 'look') {
            var k = camera.frustum.fovy / box.clientHeight;
            pose.heading -= dx * k; pose.pitch = clamp(pose.pitch + dy * k, steep(), 85 * RAD);
        } else if (drag.kind === 'right') {
            if (!drag.axis) { drag.axis = Math.abs(at.x - drag.sx) > Math.abs(at.y - drag.sy) * 1.5 ? 'turn' : 'zoom'; }
            if (drag.axis === 'turn') { orbit(dx * 0.006, 0, drag.T); }
            else { dolly(Math.exp(-dy * 0.008), drag.T, drag.sx, drag.sy); } // pull down = closer, push up = away
        }
        drag.x = at.x; drag.y = at.y;
        apply();
    };
    var endDrag = function () {
        box.classList.remove('Open_Earth_Grabbing');
        drag = null;
    };
    // the button or finger is gone but its "up" never arrived (another window, a screenshot tool or a system gesture took it):
    // let go of the Earth
    var letGo = function () {
        if (!drag && !pinch && !fingers.size) { return; }
        fingers.clear(); pinch = null; drag = null;
        box.classList.remove('Open_Earth_Grabbing');
    };

    var listen = function () {
        box.addEventListener('contextmenu', function (e) { e.preventDefault(); });
        box.addEventListener('auxclick', function (e) { e.preventDefault(); });
        box.addEventListener('mousedown', function (e) { if (e.button === 1) { e.preventDefault(); } });
        box.addEventListener('pointerdown', function (e) {
            if (!ready || (e.target.closest && e.target.closest('a'))) { return; }
            if (document.activeElement && document.activeElement !== document.body) { document.activeElement.blur(); }
            stopAll();
            if (e.isPrimary) { letGo(); } // the first finger down: any older one still on the list is long gone
            var at = place(e);
            try { box.setPointerCapture(e.pointerId); } catch (x) { /* the pointer is already gone */ }
            if (e.pointerType === 'touch') {
                fingers.set(e.pointerId, at);
                if (fingers.size === 2) { endDrag(); startPinch(); return; }
                if (fingers.size > 2) { return; }
            }
            if (e.button === 1) { e.preventDefault(); }
            if (!drag) {
                try { startDrag(e, at); } catch (x) { drag = null; box.classList.remove('Open_Earth_Grabbing'); }
            }
        });
        box.addEventListener('pointermove', function (e) {
            if (!ready) { return; }
            var at = place(e);
            cursor = e.pointerType === 'touch' ? null : at;
            if (drag && drag.id === e.pointerId && e.pointerType !== 'touch' && !e.buttons) { letGo(); } // moving with no button held
            if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, at); if (pinch && fingers.size >= 2) { movePinch(); return; } }
            if (drag && drag.id === e.pointerId) {
                try { moveDrag(at); } catch (x) { endDrag(); apply(); } // a bad step ends the drag, the Earth keeps going
            } else { statusSoon(); }
        });
        var up = function (e) {
            if (!ready) { return; }
            var at = place(e);
            if (fingers.delete(e.pointerId) && pinch) {
                pinch = null;
                if (fingers.size === 1) { // one finger left: carry on moving with it
                    var rest = Array.from(fingers.entries())[0];
                    startDrag({ button: 0, pointerId: rest[0] }, rest[1]);
                }
                return;
            }
            if (!drag || drag.id !== e.pointerId) { return; }
            var was = drag, still = !drag.moved, button = drag.button;
            endDrag(); // first of all, so that nothing below can leave the Earth stuck to the mouse
            // a tap on the ground: fields.js picks the field there (a finger may wobble a little)
            if (e.type === 'pointerup' && button === 0 && (was.kind === 'pan' || was.kind === 'orbit') && Math.hypot(at.x - was.sx, at.y - was.sy) < (e.pointerType === 'mouse' ? 4 : 12) && performance.now() - was.t < 600) {
                var spot = groundUnder(at.x, at.y);
                if (spot) { document.dispatchEvent(new CustomEvent('Open_Earth_Tap', { detail: { lon: spot.longitude, lat: spot.latitude, shift: e.shiftKey, x: at.x, y: at.y, finger: e.pointerType === 'touch' } })); }
            }
            // a right-click on the ground: fields.js opens the menu of the area there
            if (e.type === 'pointerup' && button === 2 && still) {
                var under = groundUnder(at.x, at.y);
                if (under) { document.dispatchEvent(new CustomEvent('Open_Earth_Right_Click', { detail: { lon: under.longitude, lat: under.latitude, x: at.x, y: at.y } })); }
            }
            if (still && button === 2) { // double right-click = zoom away
                var now = performance.now();
                if (lastRight && now - lastRight.t < 400 && Math.hypot(at.x - lastRight.x, at.y - lastRight.y) < 8) { addZoom(-1.1, at.x, at.y); lastRight = null; }
                else { lastRight = { t: now, x: at.x, y: at.y }; }
            }
        };
        box.addEventListener('pointerup', up);
        box.addEventListener('pointercancel', up);
        box.addEventListener('lostpointercapture', function (e) { if ((drag && drag.id === e.pointerId) || fingers.has(e.pointerId)) { letGo(); } });
        box.addEventListener('pointerleave', function () { cursor = null; if (ready) { statusSoon(); } });
        box.addEventListener('dblclick', function (e) { 
            if (!ready || e.button !== 0) { return; }
            var at = place(e), spot = groundUnder(at.x, at.y);
            // on the side of a highlighted field it makes a corner (fields.js), anywhere else it zooms in
            if (spot && !document.dispatchEvent(new CustomEvent('Open_Earth_Double_Tap', { cancelable: true, detail: { lon: spot.longitude, lat: spot.latitude, x: at.x, y: at.y } }))) { return; }
            addZoom(1.1, at.x, at.y);
        });
        box.addEventListener('wheel', function (e) {
            e.preventDefault();
            if (!ready) { return; }
            var at = place(e), d = e.deltaY || e.deltaX;
            d *= e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1;
            d = clamp(d, -300, 300);
            if (e.shiftKey) { var m = middle(); stopAll(); orbit(0, d * 0.0012, pivotAt(m.x, m.y)); apply(); return; }
            addZoom(-d * (e.ctrlKey ? 0.01 : 0.003) * (e.altKey ? 0.3 : 1), at.x, at.y);
        }, { passive: false });

        // the map is on screen and no window (Buy, AI usage, update) lies over it
        var showing = function () { return win.querySelector('.Open_Earth_Tab_World').classList.contains('Open_Earth_Tab_Active') && !document.querySelector('.Update:not([hidden]), .Usage:not([hidden]), .Buy:not([hidden])'); };
        var dropKeys = function () { keys = {}; repeating = null; };
        // keys work whenever the World tab is showing, but not while typing in the search bar
        document.addEventListener('keydown', function (e) {
            repeating = null;
            if (!ready || !showing()) { return; }
            var tag = e.target && e.target.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) { return; }
            if (e.key === ' ' && (tag === 'BUTTON' || tag === 'A')) { return; } // the space bar presses the button that has the focus
            if (e.key === 'Escape' && win.contains(keyBox) && !keyBox.hidden) { keyBox.hidden = true; e.stopPropagation(); e.preventDefault(); return; }
            var key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
            if (e.ctrlKey || e.metaKey) {
                if (key === 'i') { locate(); } else if (key === 'x') { goToSpace(); } else { return; }
                e.preventDefault(); return;
            }
            var held = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, PageUp: 1, PageDown: 1, '+': 1, '=': 1, '-': 1, '_': 1 };
            if (held[key]) {
                var name = key === '=' ? '+' : key === '_' ? '-' : key;
                if (!e.repeat) { trip++; zoomLeft = 0; turnTo = null; if (flying) { stopAll(); } keys[name] = e.code || name; }
                else if (keys[name]) { repeating = { name: name, at: performance.now() }; }
                keys.shift = e.shiftKey; keys.slow = e.altKey;
            }
            else if (key === 'n') { turnSmoothly(0, null); }
            else if (key === 'u') { turnSmoothly(null, -PI / 2); }
            else if (key === 'r') { turnSmoothly(0, -PI / 2); }
            else if (key === 'o') { flat3d(); }
            else if (key === ' ') { stopAll(); }
            else if (key === '/') { searchInput.focus(); searchInput.select(); }
            else { return; }
            e.preventDefault();
        }, true);
        document.addEventListener('keyup', function (e) {
            if (e.key === 'Shift') { keys.shift = false; return; }
            if (e.key === 'Alt') { keys.slow = false; return; }
            repeating = null;
            delete keys[e.key === '=' ? '+' : e.key === '_' ? '-' : e.key];
            // the same key can have another name on the way up (Shift + a number pad arrow)
            if (e.code) { Object.keys(keys).forEach(function (k) { if (keys[k] === e.code) { delete keys[k]; } }); }
        });
        window.addEventListener('blur', function () { dropKeys(); letGo(); });
        document.addEventListener('visibilitychange', function () { if (document.hidden) { dropKeys(); letGo(); } });
        document.addEventListener('focusin', function (e) { if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { dropKeys(); } });
        document.addEventListener('pointerdown', dropKeys, true); // a click or touch anywhere lets go of every key
    };

    var ease = function (from, to, dt, speed) { var v = from + (to - from) * (1 - Math.exp(-dt * speed)); return Math.abs(v) < 0.005 && !to ? 0 : v; };
    var lastTick = 0;
    var step = function (dt, real) { // real: the true time since the last frame, so zooms and glides don't last longer on a slow tablet
        var changed = false;
        if (flying) { readCamera(); viewChanged(); return; }

        // held keys speed up and slow down smoothly
        if (repeating && performance.now() - repeating.at > 1500) { keys = {}; repeating = null; }
        var on = function (k) { return keys[k] ? 1 : 0; }, slow = keys.slow ? 0.25 : 1, shift = keys.shift;
        var ax = (on('ArrowRight') - on('ArrowLeft')) * slow, ay = (on('ArrowUp') - on('ArrowDown')) * slow, pg = (on('PageUp') - on('PageDown')) * slow;
        keyX = ease(keyX, shift ? 0 : ax, dt, 7); keyY = ease(keyY, shift ? 0 : ay, dt, 7);
        keyTurn = ease(keyTurn, shift ? ax : 0, dt, 7); keyTilt = ease(keyTilt, shift ? -ay : 0, dt, 7); // Shift + Down = towards the horizon
        keyZoom = ease(keyZoom, (on('+') - on('-')) * slow + (shift ? 0 : pg), dt, 7);
        keyRise = ease(keyRise, shift ? pg : 0, dt, 7);
        var m = middle();
        if (keyX || keyY) {
            var ground = surfaceHeight(pose.lon, pose.lat) || 0, size = pixelSize(Math.max(25, pose.h - ground) * Math.min(3, 1 / Math.max(0.33, Math.sin(-pose.pitch))));
            var speed = Math.min(size * box.clientHeight * 0.75, 4e6) * dt;
            stroll(keyX * speed, keyY * speed); changed = true;
        }
        if (keyTurn || keyTilt) {
            keys.T = keys.T || pivotAt(m.x, m.y);
            orbit(keyTurn * 1.1 * dt, keyTilt * 0.8 * dt, keys.T); changed = true;
        } else { keys.T = null; }
        if (keyZoom) {
            keys.Z = keys.Z || pivotOrSpace(m.x, m.y);
            dolly(Math.exp(-keyZoom * 1.5 * dt), keys.Z, m.x, m.y); changed = true;
        } else { keys.Z = null; }
        if (keyRise) { pose.h = Math.max(pose.h, 5) * Math.exp(keyRise * 1.2 * dt); changed = true; }

        if (zoomLeft) {
            var part = zoomLeft * (1 - Math.exp(-real * 9));
            if (Math.abs(zoomLeft) < 0.002) { part = zoomLeft; }
            zoomLeft -= part;
            if (!dolly(Math.exp(-part), zoomSpot.T, zoomSpot.x, zoomSpot.y)) { zoomLeft = 0; }
            changed = true;
        }
        if (turnTo) {
            turnTo.t = Math.min(1, turnTo.t + real * 1000 / turnTo.ms);
            var s = turnTo.t * turnTo.t * (3 - 2 * turnTo.t);
            orbit(C.Math.negativePiToPi(turnTo.h0 + turnTo.dh * s - pose.heading), turnTo.p0 + turnTo.dp * s - pose.pitch, turnTo.T);
            if (turnTo.t === 1) { pose.heading = turnTo.heading; pose.pitch = turnTo.pitch; turnTo = null; }
            changed = true;
        }
        if (changed) { apply(); }
    };
    // on slower graphics cards the picture gets a little coarser while the Earth moves, and sharp again when it stops
    // and Google's 3D city gets a little less detail on tablets that can't keep up
    var SIZES = LITE ? [0.75, 0.62, 0.5, 0.4] : [1, 0.8, 0.62, 0.5], sizeStep = MOBILE ? 1 : 0, slowness = 16, frames = 0, slowFor = 0;
    var rate = { ms: 0, frames: 0, fps: 0 }; // the real frame rate while the Earth moves (status bar)
    var cityDetail = function () { return (LITE ? 28 : MOBILE ? 20 : 16) * [1, 1.25, 1.6, 2][sizeStep]; };
    var setStep = function (n) { sizeStep = n; frames = 0; slowFor = 0; slowness = 20; if (googleTiles) { googleTiles.maximumScreenSpaceError = cityDetail(); } };
    var wasMoving = false;
    var keepSmooth = function (now, ms) {
        var moving = now - movedAt < 350;
        if (moving && wasMoving) {
            ms = Math.min(ms, 1000);
            rate.ms += ms; rate.frames++;
            if (rate.ms > 500) { rate.fps = Math.round(rate.frames * 1000 / rate.ms); rate.ms = rate.frames = 0; }
            slowness += (Math.min(ms, 120) - slowness) * 0.15; frames++;
            slowFor = slowness > 27 ? slowFor + ms : 0;
            if (slowFor > 500 && frames > 3 && sizeStep < SIZES.length - 1) { setStep(sizeStep + 1); }
            else if (frames > 300 && slowness < 17.5 && sizeStep > 0) { setStep(sizeStep - 1); }
        } else if (!moving) { rate.ms = rate.frames = rate.fps = 0; }
        wasMoving = moving;
        var size = moving ? SIZES[sizeStep] : SIZES[0];
        if (widget.resolutionScale !== size) { widget.resolutionScale = size; scene.msaaSamples = size < 1 ? 1 : MSAA; scene.requestRender(); }
    };
    var tick = function (now) {
        if (!box.clientWidth || !box.clientHeight) { lastTick = 0; return; } // the window was closed: stop until it is shown again
        requestAnimationFrame(tick);
        keepSmooth(now, now - lastTick);
        var real = Math.min(0.25, (now - lastTick) / 1000);
        lastTick = now;
        step(Math.min(0.05, real), real);
        work(now);
    };
    var run = function () { if (ready && !lastTick) { lastTick = performance.now(); requestAnimationFrame(tick); } };

    // ---- read-out, compass, 2D / 3D button ----
    var movedAt = 0, statusAt = 0, statusWanted = false;
    var viewChanged = function () { movedAt = performance.now(); statusWanted = true; if (!keepTimer) { keepTimer = setTimeout(keepView, 500); } };

    // ---- the last view: Open Earth opens again where it was closed ----
    // It is saved while you move (at most twice a second) and when the app goes to the background, because Android
    // can close an app without telling it.
    var VIEW_NAME = 'Open_Earth_Last_View', TRY_NAME = 'Open_Earth_Last_View_Try', keepTimer = 0, graphicsLost = false;
    var keepView = function () {
        clearTimeout(keepTimer); keepTimer = 0;
        var p = flying && flyEnd ? flyEnd : pose; // closed during a flight: open where it was going
        if (!ready || !poseOk(p)) { return; }
        try { localStorage.setItem(VIEW_NAME, JSON.stringify({ lon: p.lon / RAD, lat: p.lat / RAD, h: p.h, heading: p.heading / RAD, pitch: p.pitch / RAD })); } catch (e) { /* storage is off */ }
    };
    var viewWorks = function () { if (!graphicsLost) { try { localStorage.removeItem(TRY_NAME); } catch (e) { /* storage is off */ } } };
    var restoreView = function () {
        var v = null, tries = 0;
        try { v = JSON.parse(localStorage.getItem(VIEW_NAME)); tries = +localStorage.getItem(TRY_NAME) || 0; localStorage.removeItem(TRY_NAME); } catch (e) { /* nothing saved */ }
        if (!v || ![v.lon, v.lat, v.h, v.heading, v.pitch].every(function (n) { return typeof n === 'number' && isFinite(n); })) { return; }
        pose.lon = v.lon * RAD; pose.lat = v.lat * RAD;
        if (tries > 1) { return; } // the last two starts stopped while loading this view: open above the same place, from space
        pose.h = v.h; pose.heading = v.heading * RAD; pose.pitch = v.pitch * RAD;
        try { localStorage.setItem(TRY_NAME, tries + 1); } catch (e) { /* storage is off */ }
        setTimeout(viewWorks, 20000);
    };
    var leaving = function () { if (ready) { keepView(); viewWorks(); } };
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { leaving(); } });
    window.addEventListener('pagehide', leaving);
    var statusSoon = function () { statusWanted = true; };
    var degrees = function (v, a, b) { return Math.abs(v / RAD).toFixed(4) + '\u00b0 ' + (v >= 0 ? a : b); };
    var metres = function (m) {
        return Math.abs(m) >= 10000 ? Math.round(m / 1000).toLocaleString('en-US') + ' km' : Math.round(m).toLocaleString('en-US') + ' m';
    };
    var updateStatus = function () {
        if (tiltButton) { tiltButton.textContent = pose.pitch > -80 * RAD ? '2D' : '3D'; }
        statusWanted = false;
        var at = { longitude: pose.lon, latitude: pose.lat }, elevation;
        if (cursor && !drag) {
            var hit = photoreal ? softHit(cursor.x, cursor.y) : scene.globe.pick(camera.getPickRay(new C.Cartesian2(cursor.x, cursor.y)), scene);
            if (hit) { at = photoreal ? hit : C.Cartographic.fromCartesian(hit); elevation = at.height; }
        }
        statusText.textContent = degrees(at.latitude, 'N', 'S') + '  ' + degrees(at.longitude, 'E', 'W') +
            (elevation !== undefined && pose.h < 2e6 ? '  \u00b7  Elevation: ' + metres(elevation) : '') + '  \u00b7  Camera: ' + metres(pose.h);
        compassNeedle.style.transform = 'rotate(' + (-pose.heading / RAD) + 'deg)';
    };

    // =====================================================================
    //  BUILDINGS  (open data; switched off when Google's photoreal 3D is on)
    // =====================================================================
    var NOISE = [
        'float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }',
        'float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
        '    return mix(mix(rnd(i), rnd(i + vec2(1, 0)), f.x), mix(rnd(i + vec2(0, 1)), rnd(i + vec2(1, 1)), f.x), f.y); }',
        // distance haze, the same blue veil for buildings and trees
        'vec3 haze(vec3 c, float d) { return mix(c, vec3(0.62, 0.73, 0.86), 0.55 * (1.0 - exp(-max(0.0, d - 500.0) * 0.00016))); }'
    ].join('\n');
    var VS = [
        'in vec3 position; in vec3 normal; in vec2 st; in vec4 info;',
        'out vec2 v_st; flat out vec4 v_info; out vec3 v_ec; out vec3 v_n; out vec3 v_p; flat out vec3 v_up;',
        'void main() {',
        '    v_st = st; v_info = info; v_p = position; v_n = normal;',
        '    v_ec = (czm_modelView * vec4(position, 1.0)).xyz;',
        '    v_up = czm_normal * vec3(0.0, 0.0, 1.0);',
        '    gl_Position = czm_modelViewProjection * vec4(position, 1.0);',
        '}'
    ].join('\n');
    // info = wall length, wall height, style + seed, colour
    // styles: 0 roof with photo, 1 house, 2 brick or stone, 3 glass, 4 warehouse, 6 plain (trim, machines), 7 siding, 8 parking deck, 9 concrete piers, 10 painted or metal roof
    var FS = [
        'uniform sampler2D u_photo; uniform float u_hasPhoto; uniform float u_gray;',
        'in vec2 v_st; flat in vec4 v_info; in vec3 v_ec; in vec3 v_n; in vec3 v_p; flat in vec3 v_up;',
        NOISE,
        // soft-edged bar between a and b; when it gets smaller than a pixel it blends to its average, so far walls do not flicker
        'float bar(float x, float a, float b, float w) { w = max(w, 0.0001);',
        '    float s = clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0); return mix(s, b - a, clamp(w * 2.0 - 0.6, 0.0, 1.0)); }',
        'void main() {',
        '    float style = floor(v_info.z + 0.001), seed = fract(v_info.z), s2 = fract(seed * 17.31), s3 = fract(seed * 53.77);',
        '    float c = v_info.w; vec3 base = vec3(floor(c / 65536.0), floor(mod(c, 65536.0) / 256.0), mod(c, 256.0)) / 255.0;',
        '    vec3 n = normalize(v_n); float d = length(v_ec);',
        '    float sun = max(0.0, dot(n, normalize(vec3(-0.45, -0.70, 0.72))));',
        '    vec3 light = vec3(0.60, 0.635, 0.70) + vec3(0.54, 0.50, 0.42) * sun;', // blue shade, warm sun
        '    vec3 col = base; float u = v_st.x, v = v_st.y, len = v_info.x, H = v_info.y, wu = fwidth(u), wv = fwidth(v);',
        // plain gray buildings: one soft gray, lit by the sun, roofs a little lighter than walls
        '    if (u_gray > 0.5) {',
        '        float up = dot(n, vec3(0.0, 0.0, 1.0));',
        '        col = vec3(0.80, 0.81, 0.83) * (up > 0.7 ? 1.06 : 0.96);',
        '        col *= 0.72 + 0.28 * smoothstep(-0.5, min(9.0, 3.0 + H * 0.2), v) + (up > 0.7 ? 0.28 : 0.0);',
        '        out_FragColor = vec4(haze(col * (vec3(0.62, 0.64, 0.68) + vec3(0.46, 0.45, 0.42) * sun), d), 1.0);',
        '        return;',
        '    }',
        '    if (style < 0.5) {',
        '        vec2 uv = (v_st + 0.25) / 1.5;',
        '        vec3 photo = pow(texture(u_photo, clamp(uv, 0.002, 0.998)).rgb, vec3(0.87)) * 1.08;',
        '        photo = photo / (1.0 + 0.16 * dot(photo, vec3(0.333)));', // white roofs keep their detail
        '        col = mix(base, photo, u_hasPhoto);',
        '        float near = 1.0 - smoothstep(150.0, 500.0, d); col *= 1.0 + near * 0.10 * (noise(v_p.xy * 3.0) + noise(v_p.xy * 9.0) - 1.0);',
        '        light = vec3(0.76, 0.78, 0.82) + vec3(0.31, 0.29, 0.25) * sun;',
        '    } else if (style > 9.5) {',
        '        col *= 0.88 + 0.14 * noise(v_p.xy * 0.25 + v_p.z) + 0.10 * noise(v_p.xy * 1.6) * (1.0 - smoothstep(200.0, 700.0, d));',
        '        light = vec3(0.60, 0.63, 0.68) + vec3(0.50, 0.47, 0.41) * sun;',
        '    } else if (style > 5.5 && style < 6.5) {',
        '        col *= 0.90 + 0.18 * noise(vec2(u, v) * 1.7 + seed * 30.0);',
        '    } else {',
        '        float floorH = style > 7.5 && style < 8.5 ? 3.0 : style > 3.5 && style < 4.5 ? 6.0 : style > 2.5 && style < 3.5 ? 3.8 : 3.3;',
        '        float floors = max(1.0, floor(H / floorH + 0.35)), fh = H / floors;',
        '        float gap = style < 1.5 ? 2.9 : style < 2.5 ? mix(2.0, 3.1, seed) : style < 3.5 ? mix(1.5, 2.6, seed) : style < 4.5 ? 7.5 : style < 7.5 ? 1e6 : style < 8.5 ? 8.0 : mix(1.7, 3.0, seed);',
        '        float bays = floor(len / gap), cw = len / max(1.0, bays), ax = wu / cw, ay = wv / fh;',
        '        float level = floor(v / fh), bay = floor(u / cw), cx = fract(u / cw), cy = fract(v / fh);',
        '        bool brick = style > 1.5 && style < 2.5 ? base.r > base.b * 1.25 : style < 1.5 && base.r > base.b * 1.35;',
        '        bool wood = (style < 1.5 || (style > 6.5 && style < 7.5)) && !brick;',
        // glass: sky above, street and other buildings below, every pane a little different
        '        vec3 nec = normalize(czm_normal * n), r = reflect(normalize(v_ec), nec);',
        '        float skyward = dot(r, normalize(v_up)), facing = abs(dot(normalize(v_ec), nec));',
        '        float pane = rnd(vec2(bay + seed * 91.0, level + floor(len * 10.0)));',
        '        vec3 sky = mix(vec3(0.34, 0.37, 0.40), vec3(0.50, 0.66, 0.86), smoothstep(-0.25 + 0.2 * pane, 0.55, skyward + 0.25 * noise(vec2(u * 0.13 + seed * 9.0, v * 0.06))));',
        '        vec3 tint = style > 2.5 && style < 3.5 ? mix(vec3(0.09, 0.12, 0.16), base * 0.75, 0.45) : vec3(0.09, 0.105, 0.125);',
        '        vec3 glass = mix(tint + 0.07 * pane, sky, mix(0.62, style > 2.5 && style < 3.5 ? 0.34 : 0.16, facing));',
        '        bool tower = style > 2.5 && style < 3.5; if (pane > (tower ? 0.93 : 0.84)) { glass = mix(glass, vec3(0.60, 0.58, 0.53), tower ? 0.16 : 0.40); }', // blinds down
        '        if (max(ax, ay) > 1.1) {', // far away a window is smaller than a pixel: use the average colour
        '            float share = bays < 0.5 ? 0.0 : style > 3.5 && style < 4.5 ? 0.04 : style > 2.5 && style < 3.5 ? 0.72 : style < 1.5 ? 0.13 : 0.30;',
        '            col = mix(col * 0.96, vec3(0.24, 0.28, 0.34), share);',
        '        } else {',
        '            float near = 1.0 - smoothstep(0.03, 0.12, max(wu, wv));',
        '            if (wood) { float lap = fract(v / 0.18); col *= 1.0 - 0.16 * near * smoothstep(0.72, 1.0, lap); }',
        '            if (brick && near > 0.0) { float row = floor(v / 0.09), off = 0.5 * mod(row, 2.0); vec2 bk = vec2(fract(u / 0.24 + off), fract(v / 0.09));',
        '                col *= mix(1.0, 0.82 + 0.32 * rnd(vec2(floor(u / 0.24 + off), row)), near);',
        '                col = mix(col, vec3(0.66, 0.63, 0.58), 0.40 * near * max(step(0.93, bk.x), step(0.82, bk.y))); }',
        '            if (style > 3.5 && style < 4.5) { col *= 1.0 - 0.12 * bar(fract(u / 1.2), 0.44, 0.56, wu / 1.2); }',
        '            col *= 0.86 + 0.26 * noise(vec2(u * 0.35 + seed * 40.0, v * 0.18)) * (0.6 + 0.8 * noise(vec2(u * 1.9 + seed * 11.0, v * 0.35)));', // weather stains
        '            float win = 0.0, rim = 0.0, shade = 0.0; vec3 rimCol = vec3(0.80, 0.78, 0.73);',
        '            if (bays > 0.5 && v > 0.0 && v < H) {',
        '                bool street = level < 0.5 && floors > 1.5 && len > 6.0 && (style > 8.5 || (style > 1.5 && style < 3.5)) && s2 > 0.2;',
        '                if (style > 7.5 && style < 8.5) {', // parking deck: open dark floors between concrete bands
        '                    win = bar(cy, 0.36, 0.92, ay) * (1.0 - bar(cx, 0.0, 0.07, ax)); glass = vec3(0.07, 0.07, 0.08) + 0.05 * step(0.6, pane) * step(cy, 0.55); col *= 1.0 - 0.12 * bar(cy, 0.30, 0.36, ay);',
        '                } else if (style > 3.5 && style < 4.5) {',
        '                    win = bar(cx, 0.25, 0.75, ax) * bar(cy, 0.62, 0.80, ay) * step(0.45, rnd(vec2(bay, seed * 77.0)));',
        '                    float door = bar(cx, 0.22, 0.78, ax) * step(v, 3.6) * step(0.72, rnd(vec2(bay, seed * 31.0)));',
        '                    col = mix(col, vec3(0.46, 0.48, 0.50) * (0.88 + 0.12 * step(0.5, fract(v / 0.6))), door); win *= 1.0 - door;',
        '                } else if (street) {', // shop fronts with a sign band
        '                    win = bar(cx, 0.07, 0.93, ax) * bar(cy, 0.14, 0.70, ay); rim = bar(cx, 0.03, 0.97, ax) * bar(cy, 0.10, 0.73, ay) - win; rimCol = vec3(0.20, 0.19, 0.18);',
        '                    float shop = rnd(vec2(floor(bay / 2.0), seed)); vec3 sign = 0.22 + 0.5 * vec3(rnd(vec2(shop, 1.0)), rnd(vec2(shop, 2.0)) * 0.8, rnd(vec2(shop, 3.0)) * 0.8);',
        '                    col = mix(col, sign, 0.75 * bar(cy, 0.76, 0.92, ay) * step(0.35, shop) * step(style, 2.5));',
        '                } else if (style > 8.5) {', // concrete piers running up the building, dark glass between
        '                    float pier = 0.16 + 0.16 * s2, sill = s3 > 0.5 ? 0.30 : 0.12; float slot = bar(cx, pier, 1.0 - pier, ax);',
        '                    win = slot * bar(cy, sill, 0.97, ay); col *= 1.0 - 0.30 * (slot - win); shade = slot * (1.0 - smoothstep(0.0, 0.16, cx - pier)) * 0.5;',
        '                } else if (style > 2.5) {', // curtain wall
        '                    win = bar(cx, 0.035, 0.965, ax) * bar(cy, 0.05, 0.97, ay); float span = bar(cy, 0.05, 0.26, ay) * step(0.4, s2);',
        '                    glass = mix(glass, glass * 0.72 + base * 0.12, span); col = mix(col, vec3(0.40, 0.43, 0.46), 0.45);',
        '                } else {', // separate windows
        '                    float a = style < 1.5 ? 0.32 : 0.22 + 0.10 * s3, hi = style < 1.5 ? 0.80 : 0.84, lo = style < 1.5 ? 0.34 : 0.26; bool arch = brick && style > 1.5 && s2 > 0.55 && s2 < 0.8;',
        '                    float skipIt = style < 1.5 ? step(0.18, rnd(vec2(bay, level + seed * 53.0))) : 1.0, mx = abs(cx - 0.5) / max(0.01, 0.5 - a);',
        '                    float top = arch ? hi - 0.16 * mx * mx : hi;',
        '                    win = bar(cx, a, 1.0 - a, ax) * bar(cy, lo, top, ay) * skipIt;',
        '                    float full = bar(cx, a - 0.04, 1.04 - a, ax) * bar(cy, lo - 0.05, top + 0.045, ay) * skipIt; rim = full - win; if (!wood && !brick) { rimCol = base * 1.12; }',
        '                    shade = win * max(1.0 - smoothstep(0.0, 0.10, top - cy), 1.0 - smoothstep(0.0, 0.10, cx - a)) * 0.65;', // the wall throws a shadow into the opening
        '                    float sash = (1.0 - smoothstep(0.02, 0.08, ay)); win *= 1.0 - 0.8 * bar(cy, (lo + hi) * 0.5 - 0.014, (lo + hi) * 0.5 + 0.014, ay) * sash;',
        '                    if (wood && s3 > 0.55) { float sh = (bar(cx, a - 0.17, a - 0.05, ax) + bar(cx, 1.05 - a, 1.17 - a, ax)) * bar(cy, lo, hi, ay) * skipIt; col = mix(col, vec3(0.16, 0.20, 0.22) + 0.10 * s2, sh); }', // shutters
        '                    col *= 1.0 - 0.20 * bar(cx, a, 1.0 - a, ax) * bar(cy, lo - 0.16, lo - 0.05, ay) * skipIt;', // stain under the sill
        '                }',
        '                if (style < 2.5 && level > 0.5 && floors > 2.5) { col = mix(col, rimCol, 0.5 * bar(cy, 0.0, 0.05, ay) * step(level, 1.5)); }',
        '            }',
        '            col = mix(col, rimCol, clamp(rim, 0.0, 1.0) * 0.85);',
        '            col = mix(col, glass / light, clamp(win, 0.0, 1.0));',
        '            col *= 1.0 - shade;',
        '        }',
        '        col *= 0.66 + 0.34 * smoothstep(-0.5, min(9.0, 3.0 + H * 0.2), v);', // less sky light near the street
        '        col *= 1.0 - 0.22 * smoothstep(H - 1.6, H, v) * step(v, H) * step(1.5, style);', // shadow under the cornice
        '    }',
        '    col = haze(col * light, d);',
        '    out_FragColor = vec4(col, 1.0);',
        '}'
    ].join('\n');

    var shader = null, renderState = null, blankTexture = null;
    var SPOTS = { position: 0, normal: 1, st: 2, info: 3 };

    // one block of buildings on the graphics card
    var Block = function (mesh, matrix) {
        this.mesh = mesh; this.matrix = matrix; this.command = null; this.photo = null; this.pendingPhoto = null; this.show = true;
        this.sphere = C.BoundingSphere.transform(new C.BoundingSphere(new C.Cartesian3(0, 0, (mesh.low + mesh.high) / 2), 420 + (mesh.high - mesh.low) / 2), matrix);
    };
    Block.prototype.update = function (frameState) {
        var context = frameState.context, me = this;
        if (!shader) {
            shader = C.ShaderProgram.fromCache({ context: context, vertexShaderSource: VS, fragmentShaderSource: FS, attributeLocations: SPOTS });
            renderState = C.RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } });
            blankTexture = new C.Texture({ context: context, source: { width: 1, height: 1, arrayBufferView: new Uint8Array([200, 200, 200, 255]) } });
        }
        if (this.pendingPhoto) {
            var old = this.photo;
            this.photo = new C.Texture({
                context: context, source: this.pendingPhoto,
                sampler: new C.Sampler({ minificationFilter: C.TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: C.TextureMagnificationFilter.LINEAR, maximumAnisotropy: 4 })
            });
            this.photo.generateMipmap();
            this.pendingPhoto = null;
            if (old) { old.destroy(); }
        }
        if (!this.command) {
            var float = C.ComponentDatatype.FLOAT, vb = C.Buffer.createVertexBuffer({ context: context, typedArray: this.mesh.v, usage: C.BufferUsage.STATIC_DRAW });
            var part = function (index, size, offset) { return { index: index, vertexBuffer: vb, componentsPerAttribute: size, componentDatatype: float, offsetInBytes: offset * 4, strideInBytes: 48 }; };
            var ib = C.Buffer.createIndexBuffer({ context: context, typedArray: this.mesh.i, usage: C.BufferUsage.STATIC_DRAW, indexDatatype: C.IndexDatatype.UNSIGNED_INT });
            this.va = new C.VertexArray({ context: context, attributes: [part(0, 3, 0), part(1, 3, 3), part(2, 2, 6), part(3, 4, 8)], indexBuffer: ib });
            this.command = new C.DrawCommand({
                owner: this, primitiveType: C.PrimitiveType.TRIANGLES, vertexArray: this.va, shaderProgram: shader, renderState: renderState,
                modelMatrix: this.matrix, boundingVolume: this.sphere, pass: C.Pass.OPAQUE,
                uniformMap: { u_photo: function () { return me.photo || blankTexture; }, u_hasPhoto: function () { return me.photo ? 1 : 0; }, u_gray: function () { return GRAY ? 1 : 0; } }
            });
            this.mesh = null;
        }
        if (this.show && frameState.passes.render) { frameState.commandList.push(this.command); }
    };
    Block.prototype.isDestroyed = function () { return false; };
    Block.prototype.destroy = function () {
        if (this.va) { this.va.destroy(); }
        if (this.photo) { this.photo.destroy(); }
        return C.destroyObject(this);
    };

    // all blocks together, drawn nearest first so walls hidden behind others cost nothing
    var City = function () { this.blocks = []; this.show = true; this.trees = true; this.buildings = true; };
    City.prototype.add = function (block) { this.blocks.push(block); return block; };
    City.prototype.remove = function (block) { var i = this.blocks.indexOf(block); if (i >= 0) { this.blocks.splice(i, 1); block.destroy(); } };
    City.prototype.update = function (frameState) {
        if (!this.show) { return; }
        var eye = frameState.camera.positionWC, i;
        for (i = 0; i < this.blocks.length; i++) { this.blocks[i].away = C.Cartesian3.distanceSquared(this.blocks[i].sphere.center, eye); }
        this.blocks.sort(function (a, b) { return a.away - b.away; });
        for (i = 0; i < this.blocks.length; i++) {
            if (this.blocks[i] instanceof Grove ? !this.trees : !this.buildings) { continue; }
            this.blocks[i].update(frameState);
        }
    };
    City.prototype.isDestroyed = function () { return false; };
    City.prototype.destroy = function () { return C.destroyObject(this); };
    var city = null, bordersLayer = null;

    // collects triangles
    var Mesh = function () { this.v = []; this.i = []; this.n = 0; this.low = 1e9; this.high = -1e9; };
    Mesh.prototype.point = function (x, y, z, nx, ny, nz, s, t, a, b, c, d) {
        this.v.push(x, y, z, nx, ny, nz, s, t, a, b, c, d);
        if (z < this.low) { this.low = z; } if (z > this.high) { this.high = z; }
        return this.n++;
    };
    // flat piece with 3 or 4 corners [x, y, z]; the normal is worked out and turned towards "out"
    Mesh.prototype.face = function (p, out, look, color, uv) {
        var ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2], bx = p[2][0] - p[0][0], by = p[2][1] - p[0][1], bz = p[2][2] - p[0][2];
        var nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = Math.hypot(nx, ny, nz);
        if (l < 1e-6) { return; }
        if (nx * out[0] + ny * out[1] + nz * out[2] < 0) { l = -l; }
        nx /= l; ny /= l; nz /= l;
        var ids = p.map(function (q) { var t = uv ? uv(q) : [Math.abs(nx) > Math.abs(ny) ? q[1] : q[0], q[2]]; return this.point(q[0], q[1], q[2], nx, ny, nz, t[0], t[1], 1, 3, look, color); }, this);
        this.i.push(ids[0], ids[1], ids[2]); if (ids[3] !== undefined) { this.i.push(ids[0], ids[2], ids[3]); }
    };
    // box with any heading: centre, half sizes, along-direction, bottom, top
    Mesh.prototype.box = function (x, y, hw, hl, ux, uy, z0, z1, look, color) {
        var c = [[-hw, -hl], [hw, -hl], [hw, hl], [-hw, hl]].map(function (k) { return [x + ux * k[0] - uy * k[1], y + uy * k[0] + ux * k[1]]; });
        for (var i = 0; i < 4; i++) { var a = c[i], b = c[(i + 1) % 4]; this.face([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], [(a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y, 0], look, color); }
        this.face(c.map(function (k) { return [k[0], k[1], z1]; }), [0, 0, 1], look, color);
    };
    Mesh.prototype.done = function () { return this.n ? { v: new Float32Array(this.v), i: new Uint32Array(this.i), low: this.low, high: this.high } : null; };

    var rgb = function (hex) { return parseInt(hex, 16); };
    var shadeOf = function (c, k) { return (clamp((c >> 16) * k, 0, 255) << 16) | (clamp((c >> 8 & 255) * k, 0, 255) << 8) | clamp((c & 255) * k, 0, 255); };
    var HOUSE = ['e4e0d6', 'd9d2c1', 'cdd0cf', 'b4bec3', 'd2c2a2', 'bcc2ae', 'ebe8e1', 'a3aeb5', 'c4b294', 'dedbd3', 'e9e4d4', '8c5a4b', '955f4d', '7d5043'].map(rgb);
    var BRICK = ['7c4a3e', '8a5646', '6d4238', '94614e', '85503f', 'a07a60', 'b5a58d', 'b0a696', 'c2b8a6', '90816f', '9c8f80', 'd0c6b4'].map(rgb);
    var OFFICE = ['b9b6ae', 'a9aaa8', 'c6bfb1', '989a9b', 'cfc8ba', '9d958b', 'b7a793'].map(rgb);
    var GLASSY = ['3d5166', '4a6076', '35434f', '55707f', '2f3a46', '5d7486'].map(rgb);
    var STORE = ['c3c1ba', 'aeb1b1', 'd1cbbd', 'a09c92', 'b4bbbf', 'c5b69d'].map(rgb);
    var MATERIAL = { brick: [2, '85503f'], glass: [3, '4a6076'], concrete: [9, 'b4afa5'], cement_block: [2, 'a9a59c'], stone: [2, 'c2b8a4'], metal: [3, '8b9499'], plaster: [2, 'd6cdbb'], wood: [1, 'b59a78'], plastic: [4, 'd0d2d2'] };
    var ROOFING = { copper: '6f9c8c', metal: '8e979b', concrete: 'a8a59c', tar_paper: '4c4c4e', roof_tiles: '9a5c45', slate: '5b6068', glass: '6e8a9b', eternit: '8c8c88', gravel: 'a39d92', grass: '6d8048', thatch: 'a08a5c' };
    // colours from the map are often plain "red" or "yellow": soften them to look like real paint and stone
    var colorOf = function (text) {
        if (!/^#[0-9a-f]{6}$/i.test(text || '') || text === '#000000') { return 0; }
        var c = rgb(text.slice(1)), r = c >> 16, g = c >> 8 & 255, b = c & 255, grey = (r + g + b) / 3, wild = Math.max(r, g, b) - Math.min(r, g, b), k = wild > 120 ? 0.5 : wild > 70 ? 0.75 : 0.95;
        return (clamp(grey + (r - grey) * k, 24, 232) << 16) | (clamp(grey + (g - grey) * k, 24, 232) << 8) | clamp(grey + (b - grey) * k, 24, 232);
    };

    var area = function (ring) {
        var a = 0;
        for (var i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) { a += ring[j] * ring[i + 1] - ring[i] * ring[j + 1]; }
        return a / 2;
    };
    // drop corners that are not really corners (metres)
    var tidy = function (r) {
        if (r.length > 4 && r[0] === r[r.length - 2] && r[1] === r[r.length - 1]) { r = r.slice(0, -2); }
        var changed = true;
        while (changed && r.length > 8) {
            changed = false;
            for (var i = 0; i < r.length && r.length > 8; i += 2) {
                var n = r.length, p = (i + n - 2) % n, q = (i + 2) % n;
                var ax = r[i] - r[p], ay = r[i + 1] - r[p + 1], bx = r[q] - r[i], by = r[q + 1] - r[i + 1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
                if (la < 0.6 || Math.abs(ax * by - ay * bx) < 0.12 * la * lb) { r.splice(i, 2); changed = true; i -= 2; }
            }
        }
        return r;
    };
    var within = function (x, y, r) {
        var hit = false;
        for (var i = 0, j = r.length - 2; i < r.length; j = i, i += 2) { if ((r[i + 1] > y) !== (r[j + 1] > y) && x < (r[j] - r[i]) * (y - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) { hit = !hit; } }
        return hit;
    };
    // outline moved outwards (or inwards) by d metres; null when the shape is too fiddly for that
    var grow = function (r, d) {
        var out = [], n = r.length, s = area(r) > 0 ? 1 : -1;
        for (var i = 0; i < n; i += 2) {
            var p = (i + n - 2) % n, q = (i + 2) % n, ax = r[i] - r[p], ay = r[i + 1] - r[p + 1], bx = r[q] - r[i], by = r[q + 1] - r[i + 1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
            if (la < Math.abs(d) * 2.5 || lb < Math.abs(d) * 2.5) { return null; }
            var nx = ay / la + by / lb, ny = -ax / la - bx / lb, k = 1 + (ax * bx + ay * by) / (la * lb);
            if (k < 0.25) { return null; }
            out.push(r[i] + nx * d * s / k, r[i + 1] + ny * d * s / k);
        }
        for (i = 0; i < n; i += 2) { // a side that turned around means the new outline crosses itself
            q = (i + 2) % n;
            if ((out[q] - out[i]) * (r[q] - r[i]) + (out[q + 1] - out[i + 1]) * (r[q + 1] - r[i + 1]) <= 0) { return null; }
        }
        return Math.abs(area(out)) > Math.abs(area(r)) * 0.6 ? out : null;
    };
    // splits a right-angled footprint (I, L, T, U shapes) into the rectangles its roof is made of
    var rectangles = function (r) {
        var n = r.length, best = 0, ux = 1, uy = 0, i, total = 0, odd = 0;
        for (i = 0; i < n; i += 2) { var q = (i + 2) % n, dx = r[q] - r[i], dy = r[q + 1] - r[i + 1], l = Math.hypot(dx, dy); if (l > best) { best = l; ux = dx / l; uy = dy / l; } }
        for (i = 0; i < n; i += 2) { q = (i + 2) % n; dx = r[q] - r[i]; dy = r[q + 1] - r[i + 1]; l = Math.hypot(dx, dy); total += l; if (Math.min(Math.abs(dx * ux + dy * uy), Math.abs(dy * ux - dx * uy)) > 0.22 * l) { odd += l; } }
        if (odd > total * 0.1 || n > 28) { return null; }
        var t = []; for (i = 0; i < n; i += 2) { t.push(r[i] * ux + r[i + 1] * uy, -r[i] * uy + r[i + 1] * ux); }
        var lines = function (k) {
            var v = []; for (var i = k; i < n; i += 2) { v.push(t[i]); }
            v.sort(function (a, b) { return a - b; });
            var out = [v[0]]; v.forEach(function (x) { if (x - out[out.length - 1] > 1.1) { out.push(x); } });
            if (out.length > 1) { out[out.length - 1] = v[v.length - 1]; }
            return out;
        };
        var xs = lines(0), ys = lines(1), w = xs.length - 1, h = ys.length - 1;
        if (w < 1 || h < 1 || w * h > 40) { return null; }
        var full = [], used = [], x, y, size = 0;
        for (y = 0; y < h; y++) { for (x = 0; x < w; x++) { var f = within((xs[x] + xs[x + 1]) / 2, (ys[y] + ys[y + 1]) / 2, t); full.push(f); used.push(false); if (f) { size += (xs[x + 1] - xs[x]) * (ys[y + 1] - ys[y]); } } }
        var out = [], covered = 0;
        while (out.length < 4 && covered < size * 0.96) {
            var top = null;
            for (var x0 = 0; x0 < w; x0++) { for (var x1 = x0; x1 < w; x1++) { for (var y0 = 0; y0 < h; y0++) { for (var y1 = y0; y1 < h; y1++) {
                var ok = true, fresh = 0;
                for (y = y0; y <= y1 && ok; y++) { for (x = x0; x <= x1; x++) { if (!full[y * w + x]) { ok = false; break; } if (!used[y * w + x]) { fresh += (xs[x + 1] - xs[x]) * (ys[y + 1] - ys[y]); } } }
                if (!ok || fresh < size * 0.06) { continue; }
                var score = fresh + 0.3 * (xs[x1 + 1] - xs[x0]) * (ys[y1 + 1] - ys[y0]);
                if (!top || score > top.score) { top = { score: score, x0: x0, x1: x1, y0: y0, y1: y1, fresh: fresh }; }
            } } } }
            if (!top) { break; }
            covered += top.fresh;
            for (y = top.y0; y <= top.y1; y++) { for (x = top.x0; x <= top.x1; x++) { used[y * w + x] = true; } }
            var cx = (xs[top.x0] + xs[top.x1 + 1]) / 2, cy = (ys[top.y0] + ys[top.y1 + 1]) / 2, hw = (xs[top.x1 + 1] - xs[top.x0]) / 2, hh = (ys[top.y1 + 1] - ys[top.y0]) / 2;
            var rect = { x: cx * ux - cy * uy, y: cx * uy + cy * ux, ux: ux, uy: uy, l: hw, w: hh };
            if (hh > hw) { rect.ux = -uy; rect.uy = ux; rect.l = hh; rect.w = hw; } // ux, uy runs along the ridge
            out.push(rect);
        }
        return covered > size * 0.9 && Math.abs(size - Math.abs(area(r))) < size * 0.15 ? out : null;
    };

    // what a building is made of: from the map where it says so, otherwise a likely choice for its use, size and height
    var dress = function (p, A, h, s) {
        var s2 = (s * 37.7) % 1;
        var kind = (p['class'] || '') + ' ' + (p.subtype || '');
        var shed = A < 48 || /garage|shed|carport/.test(kind), homely = /house|detached|bungalow|cabin|terrace|duplex|farm/.test(kind);
        var house = !shed && h < 12.5 && (homely || (A < 420 && h < 11 && !/commercial|retail|industrial|civic|education|office|religious/.test(kind)));
        var store = /industrial|warehouse|supermarket|hangar|manufacture|factory/.test(kind) || (A > 2200 && h < 12);
        var given = MATERIAL[p.facade_material], style, set;
        if (/parking/.test(kind) && h > 5) { style = 8; set = OFFICE; }
        else if (given && !house && !shed) { style = given[0]; set = [rgb(given[1])]; }
        else if (shed) { style = 7; set = HOUSE; }
        else if (house) { style = 1; set = HOUSE; }
        else if (store) { style = 4; set = STORE; }
        else if (h > 60) { style = s < 0.34 ? 3 : s < 0.62 ? 9 : 2; set = style === 3 ? GLASSY : style === 9 ? OFFICE : BRICK.slice(5); }
        else if (h > 26) { style = s < 0.2 ? 3 : s < 0.5 ? 9 : 2; set = style === 3 ? GLASSY : style === 9 ? OFFICE : BRICK; }
        else { style = s < 0.18 ? 9 : 2; set = style === 9 ? OFFICE : BRICK; }
        var color = colorOf(p.facade_color) || set[(s2 * set.length) | 0], look = style + Math.min(0.98, s * 0.97 + 0.01);
        if (style === 3 && colorOf(p.facade_color)) { color = colorOf(p.facade_color); }
        return { kind: kind, shed: shed, house: house, store: store, style: style, color: color, look: look };
    };

    // ---- a building rebuilt from a laser scan: real roof planes, real heights, real roof machines (see open-earth-scans) ----
    var addScanned = function (m, b, half) {
        var scan = b.scan, unitSize = b.unit, P = scan.p, size = half * 2, s = b.seed, ground = scan.g, fine = b.level > 1, n = P.length / 3, V = [], i, A = 0;
        for (i = 0; i < n; i++) { V.push([b.x + P[i * 3] * unitSize, b.y + P[i * 3 + 1] * unitSize, P[i * 3 + 2] * unitSize]); }
        var normal = function (ids) {
            var x = 0, y = 0, z = 0;
            ids.forEach(function (id, k) { var a = V[id], c = V[ids[(k + 1) % ids.length]]; x += (a[1] - c[1]) * (a[2] + c[2]); y += (a[2] - c[2]) * (a[0] + c[0]); z += (a[0] - c[0]) * (a[1] + c[1]); });
            var l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l, l / 2];
        };
        scan.r.forEach(function (r) { var q = normal(Array.isArray(r[0]) ? r[0] : r); A += Math.abs(q[2]) * q[3]; });
        var dressed = dress(b.p, A, scan.h, s), look = dressed.look, color = dressed.color, part = look % 1, trim = shadeOf(color, 1.15);
        // roof planes, coloured by the photo (high roofs lean over in a photo from above, so those get a plain roof colour)
        scan.r.forEach(function (r) {
            var rings = Array.isArray(r[0]) ? r : [r], q = normal(rings[0]), flat = [], holes = [], ids = [];
            if (q[2] < 0) { q = [-q[0], -q[1], -q[2]]; }
            rings.forEach(function (ring, k) { if (k) { holes.push(flat.length); } ring.forEach(function (id) { flat.push(new C.Cartesian2(V[id][0], V[id][1])); ids.push(id); }); });
            var high = V[ids[0]][2] > 24, start = m.n, tri;
            try { tri = C.PolygonPipeline.triangulate(flat, holes); } catch (e) { return; }
            ids.forEach(function (id) { var v = V[id]; m.point(v[0], v[1], ground + v[2], q[0], q[1], q[2], high ? v[0] : v[0] / size + 0.5, high ? v[1] : v[1] / size + 0.5, 0, 0, high ? 10 + part : 0.5, high ? 0x7d7b78 : 0x8d8a83); });
            for (var t = 0; t < tri.length; t++) { m.i.push(start + tri[t]); }
        });
        // walls, from the street or from the lower roof they stand on
        scan.w.forEach(function (ids) {
            var q = normal(ids), low = 1e9, high = -1e9, u0 = 1e9, u1 = -1e9, dx = -q[1], dy = q[0], l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
            ids.forEach(function (id) { var v = V[id], u = v[0] * dx + v[1] * dy; low = Math.min(low, v[2]); high = Math.max(high, v[2]); u0 = Math.min(u0, u); u1 = Math.max(u1, u); });
            var len = u1 - u0, H = high - low, street = low < 0.1; if (len < 0.05 || H < 0.05) { return; }
            var wall = H < 2.3 ? 6 + part : look, start = m.n, flat = [], tri;
            ids.forEach(function (id) {
                var v = V[id], u = v[0] * dx + v[1] * dy - u0, z = street && v[2] < 0.1 ? -12 : v[2] - low;
                flat.push(new C.Cartesian2(u, z)); m.point(v[0], v[1], ground + low + z, q[0], q[1], 0, u, z, len, H, wall, color);
            });
            try { tri = C.PolygonPipeline.triangulate(flat, []); } catch (e) { return; }
            for (var t = 0; t < tri.length; t++) { m.i.push(start + tri[t]); }
            if (!fine || H < 2.3 || len < 1) { return; }
            // edge of the roof: gutter board on houses, stone cap on larger buildings
            var tops = ids.filter(function (id, k) { var v = V[id]; return v[2] > low + H * 0.35 && v[2] > 0.1; }), tall = dressed.house || dressed.shed ? 0.22 : 0.5, out = dressed.house || dressed.shed ? 0.10 : 0.22;
            for (var k = 0; k < ids.length; k++) {
                var a = V[ids[k]], c = V[ids[(k + 1) % ids.length]];
                if (tops.indexOf(ids[k]) < 0 || tops.indexOf(ids[(k + 1) % ids.length]) < 0 || Math.hypot(a[0] - c[0], a[1] - c[1]) < 0.6) { continue; }
                var ox = q[0] * out, oy = q[1] * out, za = ground + a[2] + 0.06, zc = ground + c[2] + 0.06, tone = dressed.house || dressed.shed ? 0xe2dfd8 : trim;
                m.face([[a[0] + ox, a[1] + oy, za - tall], [c[0] + ox, c[1] + oy, zc - tall], [c[0] + ox, c[1] + oy, zc], [a[0] + ox, a[1] + oy, za]], [q[0], q[1], 0], 6 + part, tone);
                m.face([[a[0] + ox, a[1] + oy, za], [c[0] + ox, c[1] + oy, zc], [c[0] - ox, c[1] - oy, zc], [a[0] - ox, a[1] - oy, za]], [0, 0, 1], 6 + part, tone);
            }
        });
        if (b.level > 0 && scan.m) {
            scan.m.forEach(function (g, k) { var r = hash((s * 1e6) | 0, k); m.box(b.x + g[0], b.y + g[1], g[2], g[3], Math.cos(g[4]), Math.sin(g[4]), ground + g[5] - 0.1, ground + g[6], 6 + r * 0.9, g[2] * g[3] > 9 ? shadeOf(color, 0.92) : [0xa9acad, 0x8f9191, 0xbcbdba, 0x7f8183][(r * 4) | 0]); });
        }
    };

    // the scans that exist, and the one for a place, loaded when the camera gets there
    var scans = { list: null, byId: new Map() };
    var findScan = function (lon, lat) {
        if (!scans.list) {
            scans.list = [];
            fetch(SCAN_FOLDER + 'index.json').then(function (r) { if (!r.ok) { throw new Error('no scans'); } return r.json(); }).then(function (j) { scans.list = j.scans; cityWanted = true; }).catch(function () { /* no scans on this site */ });
        }
        lon /= RAD; lat /= RAD;
        scans.list.forEach(function (s) {
            if (s.started || lon < s.box[0] - 0.04 || lon > s.box[2] + 0.04 || lat < s.box[1] - 0.03 || lat > s.box[3] + 0.03) { return; }
            s.started = true;
            fetch(SCAN_FOLDER + s.file).then(function (r) { if (!r.ok) { throw new Error(r.status); } return r.json(); }).then(function (j) {
                j.buildings.forEach(function (b) { b.unit = j.unit; scans.byId.set(b.i, b); });
                credit('Laser scan: ' + j.source);
                Array.from(cells.entries()).forEach(function (c) { dropCell(c[0], c[1]); }); // draw this area again with the scan
                cityWanted = true;
            }).catch(function (error) { console.warn('Open Earth: scan', s.file, error); });
        });
    };

    var addBuilding = function (m, b, half) {
        var outer = b.rings[0], A = Math.abs(area(outer)), h = b.h, s = b.seed, p = b.p, size = half * 2, s2 = (s * 37.7) % 1, s3 = (s * 91.3) % 1, fine = b.level > 1;
        var dressed = dress(p, A, h, s), kind = dressed.kind, shed = dressed.shed, house = dressed.house, store = dressed.store, style = dressed.style, color = dressed.color, look = dressed.look;
        var base = b.ground + b.min, foot = b.min ? base : base - 12, top = base + h;
        var roofColor = colorOf(p.roof_color) || (ROOFING[p.roof_material] ? rgb(ROOFING[p.roof_material]) : 0), shape = p.roof_shape || '';
        var painted = roofColor && (shape && shape !== 'flat' || /copper|roof_tiles|slate/.test(p.roof_material || '')) || (h > 45 && !b.part) || (b.min > 20 || h > 45);
        var roofLook = painted ? 10 + look % 1 : 0.5, roofTone = roofColor || (painted ? [0x8f8c86, 0x77767a, 0xa39f96, 0x66676b][(s3 * 4) | 0] : 0x8d8a83);
        var photoUV = function (q) { return [q[0] / size + 0.5, q[1] / size + 0.5]; }, roofUV = painted ? null : photoUV;

        // ---- roof shape ----
        var rects = null, rise = 0, apex = null, round = false;
        if (b.level > 0 && b.rings.length === 1) {
            if (/pyramidal/.test(shape) || (/hipped/.test(shape) && outer.length !== 8)) { rise = p.roof_height || Math.sqrt(A) * 0.4; apex = true; }
            else if (/dome|onion|round|cone/.test(shape) && outer.length >= 8) { rise = p.roof_height || Math.sqrt(A / PI) * 0.9; round = true; }
            else if (!shape || /gabled|hipped|gambrel|mansard|half/.test(shape)) {
                var church = /church|chapel|religious|barn/.test(kind);
                if ((house && A > 48) || (shed && A > 14) || church || (shape && shape !== 'mansard')) { rects = rectangles(outer); }
                if (rects) { rise = p.roof_height || clamp(rects[0].w * 2 * (church ? 0.55 : shed ? 0.24 : 0.28 + 0.14 * s3), 0.7, church ? 12 : 4.6); }
            }
        }
        if (rise) { // the given height goes to the top of the roof
            rise = Math.min(rise, b.part || p.roof_height ? h * 0.9 : 99);
            h = Math.max(b.part ? 0.3 : shed ? 2.3 : 2.9, h - rise * (p.roof_height || b.part ? 1 : 0.5)); top = base + h;
        }
        var flat = !rise, big = flat && A > 110 && !shed && !b.min && b.level > 0;
        var inner = big && outer.length <= 40 && b.rings.length === 1 ? grow(outer, -0.4) : null, parapet = inner ? (style === 4 ? 0.5 : 0.9) : 0;

        // ---- walls ----
        b.rings.forEach(function (ring, index) {
            var ccw = area(ring) > 0 ? 1 : -1; if (index) { ccw = -ccw; }
            for (var i = 0, n = ring.length; i < n; i += 2) {
                var j = (i + 2) % n, x0 = ring[i], y0 = ring[i + 1], x1 = ring[j], y1 = ring[j + 1], len = Math.hypot(x1 - x0, y1 - y0);
                if (len < 0.05) { continue; }
                var nx = (y1 - y0) / len * ccw, ny = -(x1 - x0) / len * ccw;
                var a = m.point(x0, y0, foot, nx, ny, 0, 0, foot - base, len, h, look, color), c = m.point(x1, y1, foot, nx, ny, 0, len, foot - base, len, h, look, color);
                var d = m.point(x1, y1, top, nx, ny, 0, len, h, len, h, look, color), e = m.point(x0, y0, top, nx, ny, 0, 0, h, len, h, look, color);
                m.i.push(a, c, d, a, d, e);
            }
        });
        // a closed band between two outlines (parapet cap, cornice)
        var band = function (r0, z0, r1, z1, out, tone) {
            var sg = area(r0) > 0 ? 1 : -1;
            for (var i = 0, n = r0.length; i < n; i += 2) {
                var j = (i + 2) % n, ox = (r0[j + 1] - r0[i + 1]) * sg, oy = -(r0[j] - r0[i]) * sg;
                m.face([[r0[i], r0[i + 1], z0], [r0[j], r0[j + 1], z0], [r1[j], r1[j + 1], z1], [r1[i], r1[i + 1], z1]], out ? [ox * out, oy * out, 0.001] : [0, 0, 1], 6 + look % 1, tone);
            }
        };
        var trim = shadeOf(color, style === 2 ? 1.22 : 1.08);

        // ---- pitched roofs ----
        if (rects) {
            var chimney = false, hip = /hipped/.test(shape) || (house && !shape && s2 > 0.74 && rects.length === 1);
            rects.forEach(function (r, k) {
                var up = rise * clamp(r.w / rects[0].w, 0.45, 1.15), over = shed ? 0.25 : 0.5, drop = up / r.w * over, zr = top + up - k * 0.03, cut = hip ? Math.min(r.l * 0.9, r.w * 0.95) : 0;
                var at = function (l, w, z) { return [r.x + r.ux * l - r.uy * w, r.y + r.uy * l + r.ux * w, z]; }, L = r.l + (hip ? over : 0.35);
                [1, -1].forEach(function (d) {
                    var side = [-r.uy * d, r.ux * d, 0.5], W = (r.w + over) * d, low = top - drop + 0.04;
                    m.face([at(-L, W, low), at(L, W, low), at(r.l - cut + (hip ? 0 : 0.35), 0, zr), at(-r.l + cut - (hip ? 0 : 0.35), 0, zr)], side, roofLook, roofTone, roofUV);
                    if (fine && !hip) { m.face([at(-L, W, low), at(L, W, low), at(L, W, low - 0.22), at(-L, W, low - 0.22)], side, 6.5, 0xe6e3dc); } // gutter board
                    if (hip) { m.face([at(L * d, r.w + over, low), at(L * d, -r.w - over, low), at((r.l - cut) * d, 0, zr)], [r.ux * d, r.uy * d, 0.5], roofLook, roofTone, roofUV); }
                    else { // gable wall, and the white board along its edge
                        var e = r.l * d, face = [r.ux * d, r.uy * d, 0];
                        m.face([at(e, -r.w, top), at(e, r.w, top), at(e, 0, zr - 0.05)], face, (style === 1 || style === 7 ? 7 : 6) + look % 1, color, function (q) { return [(q[0] - r.x) * -r.uy + (q[1] - r.y) * r.ux, q[2] - base]; });
                        if (fine) { var x = L * d; m.face([at(x, -r.w - over, low), at(x, 0, zr), at(x, 0, zr - 0.25), at(x, -r.w - over, low - 0.25)], face, 6.5, 0xe6e3dc); m.face([at(x, r.w + over, low), at(x, 0, zr), at(x, 0, zr - 0.25), at(x, r.w + over, low - 0.25)], face, 6.5, 0xe6e3dc); }
                    }
                });
                if (fine && house && !chimney && s3 > 0.45) { chimney = true; var c = at(r.l * (s3 - 0.5), r.w * 0.3, 0); m.box(c[0], c[1], 0.35, 0.5, r.ux, r.uy, top, zr + 0.9, 6.3, 0x7d5043); }
            });
            return;
        }
        if (apex || round) {
            var gx = 0, gy = 0, n = outer.length, steps = round ? 5 : 1, i, k;
            for (i = 0; i < n; i += 2) { gx += outer[i]; gy += outer[i + 1]; } gx /= n / 2; gy /= n / 2;
            for (k = 0; k < steps; k++) {
                var a0 = k / steps, a1 = (k + 1) / steps, w0 = round ? Math.cos(a0 * PI / 2) : 1 - a0, w1 = round ? Math.cos(a1 * PI / 2) : 1 - a1, z0 = top + rise * (round ? Math.sin(a0 * PI / 2) : a0), z1 = top + rise * (round ? Math.sin(a1 * PI / 2) : a1);
                for (i = 0; i < n; i += 2) {
                    var j = (i + 2) % n, P = function (q, w, z) { return [gx + (outer[q] - gx) * w, gy + (outer[q + 1] - gy) * w, z]; };
                    var quad = [P(i, w0, z0), P(j, w0, z0)]; if (w1 > 0.01) { quad.push(P(j, w1, z1), P(i, w1, z1)); } else { quad.push([gx, gy, z1]); }
                    m.face(quad, [(outer[i] + outer[j]) / 2 - gx, (outer[i + 1] + outer[j + 1]) / 2 - gy, 0.5], 10 + look % 1, roofColor || 0x7f8588);
                }
            }
            return;
        }

        // ---- flat roofs ----
        var points = [], holes = [], deck = top - parapet;
        b.rings.forEach(function (ring, index) {
            if (index) { holes.push(points.length); }
            ring = !index && inner ? inner : ring;
            for (var i = 0; i < ring.length; i += 2) { points.push(new C.Cartesian2(ring[i], ring[i + 1])); }
        });
        var tri = C.PolygonPipeline.triangulate(points, holes), start = m.n;
        points.forEach(function (q) { var t = photoUV([q.x, q.y]); m.point(q.x, q.y, deck, 0, 0, 1, painted ? q.x : t[0], painted ? q.y : t[1], 0, 0, roofLook, roofTone); });
        for (var t = 0; t < tri.length; t++) { m.i.push(start + tri[t]); }
        if (inner) { band(inner, deck, inner, top, -1, shadeOf(color, 0.85)); band(outer, top, inner, top, 0, trim); }
        if (!fine) { return; }
        if (inner && style === 2 && h > 5 && h < 45) { // cornice
            var lip = grow(outer, 0.45);
            if (lip) { band(outer, top - 1.0, lip, top - 0.55, 1, shadeOf(trim, 0.8)); band(lip, top - 0.55, lip, top + 0.05, 1, trim); band(lip, top + 0.05, outer, top + 0.05, 0, trim); }
        }
        // machines, stair heads, skylights and water tanks on the roof
        if (A > 130 && !shed && !(b.min && A < 300)) {
            var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, best = 0, ux = 1, uy = 0;
            for (var e = 0; e < outer.length; e += 2) {
                x0 = Math.min(x0, outer[e]); x1 = Math.max(x1, outer[e]); y0 = Math.min(y0, outer[e + 1]); y1 = Math.max(y1, outer[e + 1]);
                var f = (e + 2) % outer.length, l = Math.hypot(outer[f] - outer[e], outer[f + 1] - outer[e + 1]); if (l > best) { best = l; ux = (outer[f] - outer[e]) / l; uy = (outer[f + 1] - outer[e + 1]) / l; }
            }
            var want = Math.min(9, 1 + Math.floor(A / (style === 4 ? 420 : 210))), id = (s * 1e6) | 0, placed = [];
            for (var g = 0; g < want * 4 && placed.length < want; g++) {
                var r1 = hash(id + g, 3), r2 = hash(id + g, 7), r3 = hash(id + g, 13), first = !placed.length && A > 260 && style !== 4;
                var hw = first ? 2 + 2.2 * r3 : 0.7 + 1.2 * r3, hl = first ? 2.5 + 3 * r1 : 0.8 + 1.6 * r2, tall = first ? 2.8 + (h > 30 ? 2.5 : 0) : 0.8 + 1.2 * r1, x = x0 + (x1 - x0) * r1, y = y0 + (y1 - y0) * r2, reach = Math.max(hw, hl) + 1;
                var clear = [[reach, 0], [-reach, 0], [0, reach], [0, -reach], [reach, reach], [-reach, reach], [reach, -reach], [-reach, -reach]].every(function (o) { return within(x + o[0], y + o[1], outer); });
                if (!clear || placed.some(function (q) { return Math.hypot(q[0] - x, q[1] - y) < q[2] + reach; })) { continue; }
                placed.push([x, y, reach]);
                if (!first && style === 2 && h > 22 && r3 > 0.55) { // wooden water tank on legs
                    var N = 8, rad = 1.7, zb = deck + 3, zt = zb + 3.6;
                    for (var w = 0; w < N; w++) {
                        var t0 = w / N * 2 * PI, t1 = (w + 1) / N * 2 * PI, p0 = [x + Math.cos(t0) * rad, y + Math.sin(t0) * rad], p1 = [x + Math.cos(t1) * rad, y + Math.sin(t1) * rad], o = [p0[0] + p1[0] - 2 * x, p0[1] + p1[1] - 2 * y, 0.2];
                        m.face([[p0[0], p0[1], zb], [p1[0], p1[1], zb], [p1[0], p1[1], zt], [p0[0], p0[1], zt]], o, 6.4, 0x6f5a45); m.face([[p0[0], p0[1], zt], [p1[0], p1[1], zt], [x, y, zt + 1.3]], o, 6.4, 0x57493c);
                        if (w % 2) { m.box(p0[0] * 0.85 + x * 0.15, p0[1] * 0.85 + y * 0.15, 0.12, 0.12, 1, 0, deck, zb, 6.2, 0x4a4643); }
                    }
                } else { m.box(x, y, hw, hl, ux, uy, deck, deck + tall, 6 + r3 * 0.9, first ? shadeOf(color, 0.95) : [0xb9bcbd, 0x9a9c9c, 0xd2d3d0, 0x7f8183][(r2 * 4) | 0]); }
            }
        }
    };

    // =====================================================================
    //  TREES  -  every tree on the world-wide 1 metre canopy map (Meta and WRI), at its real place, height and width
    // =====================================================================
    var TREE_VS = [
        'in vec4 position; in vec3 normal; in vec4 spot; in vec4 kind;', // spot = x, y, ground, height.  kind = crown radius, turn, colour, seed
        'uniform float u_wide;',
        'out vec3 v_n; out vec3 v_p; out vec3 v_ec; out float v_high; flat out vec4 v_kind; flat out float v_bark;',
        'void main() {',
        '    float c = cos(kind.y), s = sin(kind.y); mat2 turn = mat2(c, s, -s, c);',
        '    vec2 r = vec2(kind.x * (0.88 + 0.24 * fract(kind.w * 7.1)), kind.x * (0.88 + 0.24 * fract(kind.w * 13.7))) * u_wide;',
        '    vec3 p = vec3(turn * (position.xy * (position.w > 0.5 ? vec2(spot.w * 0.022) : r)), position.z * spot.w);',
        '    v_p = p + vec3(kind.w * 61.0, kind.w * 23.0, 0.0); v_high = position.z; v_bark = position.w; v_kind = kind;',
        '    v_n = normalize(vec3(turn * (normal.xy / max(r, vec2(0.1))), normal.z / max(1.0, spot.w * 0.5)));',
        '    vec4 at = vec4(p + spot.xyz, 1.0); v_ec = (czm_modelView * at).xyz; gl_Position = czm_modelViewProjection * at;',
        '}'
    ].join('\n');
    var TREE_FS = [
        'in vec3 v_n; in vec3 v_p; in vec3 v_ec; in float v_high; flat in vec4 v_kind; flat in float v_bark;',
        NOISE,
        'float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }',
        'float n3(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);',
        '    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),',
        '        mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }',
        'void main() {',
        '    float c = v_kind.z, d = length(v_ec); vec3 base = vec3(floor(c / 65536.0), floor(mod(c, 65536.0) / 256.0), mod(c, 256.0)) / 255.0;',
        '    vec3 n = normalize(v_n), sunDir = normalize(vec3(-0.45, -0.70, 0.72)); vec3 col;',
        '    if (v_bark > 0.5) { col = vec3(0.25, 0.21, 0.17) * (0.5 + 0.6 * max(0.0, dot(n, sunDir))); }',
        '    else {',
        '        float clump = n3(v_p * 0.75), leaf = 0.5, fine = 0.5;',
        '        if (d < 900.0) { leaf = n3(v_p * 2.6 + 7.0); }',
        '        if (d < 340.0) { fine = n3(v_p * 7.5); if (d < 170.0) { fine = fine * 0.6 + n3(v_p * 15.0) * 0.4; } }',
        '        float edge = dot(normalize(czm_normal * n), -normalize(v_ec));',
        '        if (d < 300.0 && edge < 0.42 && leaf * 0.5 + fine * 0.5 > 0.34 + edge * 0.70) { discard; }', // ragged leaf edge
        '        vec3 bump = normalize(n + vec3(clump - 0.5, leaf - 0.5, 0.5 - clump * 0.5 - fine * 0.4) * 1.5);',
        '        float sun = max(0.0, dot(bump, sunDir) * 0.8 + 0.2), hollow = smoothstep(0.18, 0.72, clump * 0.55 + leaf * 0.45);',
        '        col = base * mix(0.50, 1.12, hollow) * (0.62 + 0.76 * fine);',
        '        col = mix(col, col * vec3(1.12, 1.08, 0.86), 0.5 * sun * hollow);', // sun through the leaves
        '        col *= (vec3(0.46, 0.52, 0.58) + vec3(0.78, 0.74, 0.62) * sun) * mix(0.45, 1.0, smoothstep(0.0, 0.65, v_high));',
        '    }',
        '    out_FragColor = vec4(haze(col, d), 1.0);',
        '}'
    ].join('\n');

    // ---- crown shapes: a ball grown from several smaller balls, like real foliage ----
    var ball = function (splits) {
        var g = (1 + Math.sqrt(5)) / 2, v = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]];
        var f = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
        var norm = function (p) { var l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; };
        v = v.map(norm);
        while (splits--) {
            var seen = {}, next = [], half = function (a, b) { var k = a < b ? a + '_' + b : b + '_' + a; if (seen[k] === undefined) { seen[k] = v.push(norm([v[a][0] + v[b][0], v[a][1] + v[b][1], v[a][2] + v[b][2]])) - 1; } return seen[k]; };
            for (var i = 0; i < f.length; i += 3) { var a = f[i], b = f[i + 1], c = f[i + 2], x = half(a, b), y = half(b, c), z = half(c, a); next.push(a, x, z, b, y, x, c, z, y, x, y, z); }
            f = next;
        }
        return { v: v, f: f };
    };
    var finish = function (p, f, trunk) { // smooth normals, then one array: x y z part nx ny nz
        var n = p.map(function () { return [0, 0, 0]; }), out = [], i;
        for (i = 0; i < f.length; i += 3) {
            var a = p[f[i]], b = p[f[i + 1]], c = p[f[i + 2]], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2], q = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
            [0, 1, 2].forEach(function (k) { var t = n[f[i + k]]; t[0] += q[0]; t[1] += q[1]; t[2] += q[2]; });
        }
        p.forEach(function (a, k) { var l = Math.hypot(n[k][0], n[k][1], n[k][2]) || 1; out.push(a[0], a[1], a[2], 0, n[k][0] / l, n[k][1] / l, n[k][2] / l); });
        f = f.slice();
        if (trunk) {
            var s = p.length;
            for (i = 0; i < 5; i++) { var t = i / 5 * 2 * PI; out.push(Math.cos(t), Math.sin(t), -0.08, 1, Math.cos(t), Math.sin(t), 0, Math.cos(t) * 0.7, Math.sin(t) * 0.7, 0.45, 1, Math.cos(t), Math.sin(t), 0); }
            for (i = 0; i < 5; i++) { var j = (i + 1) % 5; f.push(s + i * 2, s + j * 2, s + j * 2 + 1, s + i * 2, s + j * 2 + 1, s + i * 2 + 1); }
        }
        return { v: new Float32Array(out), f: new Uint16Array(f) };
    };
    var leafy = function (splits, seed, trunk) {
        var b = ball(splits), lobes = [[0, 0, 0, 0.66]], i;
        for (i = 0; i < 11; i++) { var t = i * 2.4 + hash(seed, i), z = -0.75 + 1.6 * (i + 0.5) / 11, r = Math.sqrt(Math.max(0, 1 - z * z)), k = 0.48 + 0.16 * hash(i, seed); lobes.push([Math.cos(t) * r * k, Math.sin(t) * r * k, z * k, 0.36 + 0.14 * hash(seed + 5, i)]); }
        var p = b.v.map(function (n) {
            var far = 0;
            lobes.forEach(function (l) { var k = l[0] * n[0] + l[1] * n[1] + l[2] * n[2], q = k * k - (l[0] * l[0] + l[1] * l[1] + l[2] * l[2]) + l[3] * l[3]; if (q > 0) { far = Math.max(far, k + Math.sqrt(q)); } });
            return [n[0] * far * 1.08, n[1] * far * 1.08, 0.55 + n[2] * far * (n[2] > 0 ? 0.47 : 0.44)];
        });
        return finish(p, b.f, trunk);
    };
    var pine = function (sides, tiers, trunk) {
        var p = [], f = [], i, t;
        for (t = 0; t < tiers; t++) {
            var z = 0.10 + 0.82 * t / tiers, r = Math.pow(1 - t / tiers, 0.85), s = p.length;
            for (i = 0; i < sides; i++) { var a = (i + t * 0.5) / sides * 2 * PI, j = 0.78 + 0.34 * hash(i, t + 3); p.push([Math.cos(a) * r * j, Math.sin(a) * r * j, z - 0.05 * j]); }
            p.push([0, 0, Math.min(1, z + 1.75 * 0.82 / tiers + 0.06)]);
            for (i = 0; i < sides; i++) { f.push(s + i, s + (i + 1) % sides, s + sides); }
        }
        return finish(p, f, trunk);
    };
    var treeShapes = null, treeShader = null, treeState = null, TREE_SPOTS = { position: 0, normal: 1, spot: 2, kind: 3 };
    var readyTrees = function (context) {
        // [shape][detail]: two leafy shapes and a pine, each in three levels of detail
        treeShapes = [[leafy(2, 1, true), leafy(1, 1, true), leafy(0, 1)], [leafy(2, 8, true), leafy(1, 8, true), leafy(0, 8)], [pine(10, 7, true), pine(7, 5, true), pine(5, 2)]].map(function (set) {
            return set.map(function (s) {
                return {
                    vb: C.Buffer.createVertexBuffer({ context: context, typedArray: s.v, usage: C.BufferUsage.STATIC_DRAW }),
                    ib: C.Buffer.createIndexBuffer({ context: context, typedArray: s.f, usage: C.BufferUsage.STATIC_DRAW, indexDatatype: C.IndexDatatype.UNSIGNED_SHORT })
                };
            });
        });
        treeShapes.forEach(function (set) { set.forEach(function (s) { s.vb.vertexArrayDestroyable = false; s.ib.vertexArrayDestroyable = false; }); });
        treeShader = C.ShaderProgram.fromCache({ context: context, vertexShaderSource: TREE_VS, fragmentShaderSource: TREE_FS, attributeLocations: TREE_SPOTS });
        treeState = C.RenderState.fromCache({ depthTest: { enabled: true }, depthMask: true, cull: { enabled: true } });
    };
    // the trees of one square of land (about 230 m)
    var Grove = function (groups, matrix, low, high) {
        this.groups = groups; this.matrix = matrix; this.show = true; this.vas = []; this.commands = {}; this.buffers = null; this.wide = 1;
        this.sphere = C.BoundingSphere.transform(new C.BoundingSphere(new C.Cartesian3(0, 0, (low + high) / 2), 190 + (high - low) / 2), matrix);
    };
    Grove.prototype.update = function (frameState) {
        if (!this.show || !frameState.passes.render) { return; }
        var context = frameState.context, me = this;
        if (!treeShapes) { readyTrees(context); }
        if (!this.buffers) { this.buffers = this.groups.map(function (g) { if (!g.length) { return null; } var b = C.Buffer.createVertexBuffer({ context: context, typedArray: g, usage: C.BufferUsage.STATIC_DRAW }); b.vertexArrayDestroyable = false; return b; }); }
        var away = Math.sqrt(this.away) - 110, detail = away < 120 ? 0 : away < 420 ? 1 : 2, share = away > 800 ? 0.6 : 1;
        this.wide = away > 800 ? 1.25 : 1;
        this.groups.forEach(function (g, k) {
            if (!g.length) { return; }
            var key = k * 3 + detail, command = me.commands[key];
            if (!command) {
                var s = treeShapes[k][detail], float = C.ComponentDatatype.FLOAT, b = me.buffers[k];
                var va = new C.VertexArray({
                    context: context, indexBuffer: s.ib, attributes: [
                        { index: 0, vertexBuffer: s.vb, componentsPerAttribute: 4, componentDatatype: float, offsetInBytes: 0, strideInBytes: 28 },
                        { index: 1, vertexBuffer: s.vb, componentsPerAttribute: 3, componentDatatype: float, offsetInBytes: 16, strideInBytes: 28 },
                        { index: 2, vertexBuffer: b, componentsPerAttribute: 4, componentDatatype: float, offsetInBytes: 0, strideInBytes: 32, instanceDivisor: 1 },
                        { index: 3, vertexBuffer: b, componentsPerAttribute: 4, componentDatatype: float, offsetInBytes: 16, strideInBytes: 32, instanceDivisor: 1 }]
                });
                me.vas.push(va);
                command = me.commands[key] = new C.DrawCommand({
                    owner: me, primitiveType: C.PrimitiveType.TRIANGLES, vertexArray: va, shaderProgram: treeShader, renderState: treeState, modelMatrix: me.matrix,
                    boundingVolume: me.sphere, pass: C.Pass.OPAQUE, instanceCount: g.length / 8, uniformMap: { u_wide: function () { return me.wide; } }
                });
            }
            command.instanceCount = Math.max(1, Math.floor(g.length / 8 * share));
            frameState.commandList.push(command);
        });
    };
    Grove.prototype.destroy = function () {
        this.vas.forEach(function (v) { v.destroy(); });
        if (this.buffers) { this.buffers.forEach(function (b) { if (b) { b.destroy(); } }); }
        return C.destroyObject(this);
    };

    // ---- canopy map ----
    var geotiff = null;
    var openCanopy = remember(6, function (z, x, y) {
        geotiff = geotiff || import(GEOTIFF_URL);
        var q = '';
        for (var i = z; i > 0; i--) { var m = 1 << (i - 1); q += (x & m ? 1 : 0) + (y & m ? 2 : 0); }
        return geotiff.then(function (g) { return g.fromUrl(CANOPY_URL.replace('{q}', q)); }).then(function (t) { return t.getImage(); });
    });
    var canopyFails = new Map();
    // canopy heights of one z17 square (256 x 256 points) with 12 points around it
    var EDGE = 12, SIDE = 256 + EDGE * 2;
    var loadCanopy = function (X, Y) {
        var tx = X >> 7, ty = Y >> 7, key = tx + '/' + ty;
        if (canopyFails.get(key) > 1) { return Promise.resolve(null); }
        return openCanopy(10, tx, ty).then(function (image) {
            var x0 = (X & 127) * 256 - EDGE, y0 = (Y & 127) * 256 - EDGE, a = Math.max(0, x0), b = Math.max(0, y0), c = Math.min(32768, x0 + SIDE), d = Math.min(32768, y0 + SIDE);
            return image.readRasters({ window: [a, b, c, d] }).then(function (r) {
                var out = new Uint8Array(SIDE * SIDE), w = c - a;
                for (var y = b; y < d; y++) { out.set(r[0].subarray((y - b) * w, (y - b + 1) * w), (y - y0) * SIDE + a - x0); }
                return out;
            });
        }).catch(function () { canopyFails.set(key, (canopyFails.get(key) || 0) + 1); return null; }); // no map here (sea, ice) or no connection
    };
    var LEAVES = ['5a6a3c', '65733f', '4d6138', '6f7845', '7a7d4c', '85835a', '586a44', '46583a', '687148', '3f5338'].map(rgb), TURNED = ['8d7546', '8c6444', '7a5146', '634a48', '938050'].map(rgb), NEEDLES = ['34493a', '3b5140', '2f4335', '44583f'].map(rgb);
    var groves = new Map(), groveQueue = [], grovesBusy = 0;
    var buildGrove = function (key, spot, canopy, tile) {
        var X = spot.X, Y = spot.Y, lon = xToLon(X + 0.5, 17), lat = yToLat(Y + 0.5, 17), metre = EARTH * Math.cos(lat) / 131072 / 256, half = metre * 128;
        var mask = null, u0 = (X & 7) / 8, v0 = (Y & 7) / 8, shapes = tile.shapes, i, x, y;
        // building footprints painted black, so no tree grows out of a roof
        if (shapes) {
            var c = document.createElement('canvas'); c.width = c.height = 128;
            var g = c.getContext('2d', { willReadFrequently: true }), k = 128 * 8 * shapes.k;
            g.setTransform(k, 0, 0, k, -u0 * 1024, -v0 * 1024); g.beginPath();
            shapes.features.forEach(function (f) { f.lines.forEach(function (l) { var px = l[0] * shapes.k, py = l[1] * shapes.k; if (px < u0 - 0.05 || px > u0 + 0.175 || py < v0 - 0.05 || py > v0 + 0.175) { return; } g.moveTo(l[0], l[1]); for (var i = 2; i < l.length; i += 2) { g.lineTo(l[i], l[i + 1]); } }); });
            g.fill('evenodd');
            mask = g.getImageData(0, 0, 128, 128).data;
        }
        var found = [];
        if (canopy) {
            // a little smoothing, then every hill top of the canopy is a tree
            var s = new Float32Array(SIDE * SIDE);
            for (y = 1; y < SIDE - 1; y++) { for (x = 1; x < SIDE - 1; x++) { i = y * SIDE + x; if (canopy[i] < 3) { continue; } s[i] = canopy[i] * 0.4 + (canopy[i - 1] + canopy[i + 1] + canopy[i - SIDE] + canopy[i + SIDE]) * 0.11 + (canopy[i - SIDE - 1] + canopy[i - SIDE + 1] + canopy[i + SIDE - 1] + canopy[i + SIDE + 1]) * 0.04 + hash(X * 256 + x, Y * 256 + y) * 0.35; } }
            for (y = EDGE; y < SIDE - EDGE; y++) {
                for (x = EDGE; x < SIDE - EDGE; x++) {
                    i = y * SIDE + x; var h = s[i];
                    if (h < 2.8 || h < s[i - 1] || h < s[i + 1] || h < s[i - SIDE] || h < s[i + SIDE] || h < s[i - SIDE - 1] || h < s[i - SIDE + 1] || h < s[i + SIDE - 1] || h < s[i + SIDE + 1]) { continue; }
                    if (mask && mask[(((y - EDGE) >> 1) * 128 + ((x - EDGE) >> 1)) * 4 + 3] > 120) { continue; }
                    // crown width: walk outwards until the canopy falls away
                    var r = 0;
                    for (var a = 0; a < 8; a++) { var dx = Math.cos(a * PI / 4), dy = Math.sin(a * PI / 4), t = 1; while (t < 10 && s[((y + dy * t + 0.5) | 0) * SIDE + ((x + dx * t + 0.5) | 0)] > h * 0.5) { t++; } r += t; }
                    found.push([x - EDGE, y - EDGE, h, clamp(r / 8 * metre * 1.08, 1.3, 2.2 + h * 0.32)]);
                }
            }
            found.sort(function (a, b) { return b[2] - a[2]; });
            var grid = {}, kept = [];
            found.forEach(function (t) {
                if (kept.length >= 520) { return; }
                var gx = t[0] >> 4, gy = t[1] >> 4;
                for (var y = gy - 1; y <= gy + 1; y++) { for (var x = gx - 1; x <= gx + 1; x++) { var l = grid[x + ',' + y]; if (l && l.some(function (q) { return Math.hypot(q[0] - t[0], q[1] - t[1]) * metre < (q[3] + t[3]) * 0.52; })) { return; } } }
                (grid[gx + ',' + gy] = grid[gx + ',' + gy] || []).push(t); kept.push(t);
            });
            found = kept;
        } else if (tile.woods.length || tile.parks.length) { // no canopy map: scatter trees in mapped woods and parks
            for (y = 8; y < 256; y += 15) {
                for (x = 8; x < 256; x += 15) {
                    var id = (X * 256 + x) * 31 ^ (Y * 256 + y), px = x + 12 * hash(id, 1) - 6, py = y + 12 * hash(id, 2) - 6, u = u0 + px / 2048, v = v0 + py / 2048;
                    if (inside(u, v, tile.blocked) || !(inside(u, v, tile.woods) || (hash(id, 3) < 0.35 && inside(u, v, tile.parks)))) { continue; }
                    var high = 8 + 11 * hash(id, 4); found.push([px, py, high, 1.5 + high * 0.24]);
                }
            }
        }
        spot.built = true;
        if (!found.length) { return; }
        // mix up the order so that far away a part of the list still looks evenly spread
        found.sort(function (a, b) { return hash(a[0] * 7, a[1] * 13) - hash(b[0] * 7, b[1] * 13); });
        var groups = [[], [], []], low = 1e9, top = -1e9, north = Math.abs(lat / RAD);
        found.forEach(function (t) {
            if (gone.tree((X + t[0] / 256) / 131072, (Y + t[1] / 256) / 131072)) { return; }
            var id = (X * 256 + t[0]) * 31 ^ (Y * 256 + t[1]), r1 = hash(id, 11), r2 = hash(id, 23), slim = t[3] / t[2] < 0.24, needle = r1 < (north > 52 ? 0.5 : north < 25 ? 0.02 : slim ? 0.22 : 0.07);
            var set = needle ? NEEDLES : r2 < 0.07 && north > 30 ? TURNED : LEAVES, ground = readHeight(tile.grid, (u0 + t[0] / 2048) * 256, (v0 + t[1] / 2048) * 256), h = t[2] * 1.08 + 0.5;
            groups[needle ? 2 : r1 > 0.55 ? 1 : 0].push((t[0] - 128) * metre, (128 - t[1]) * metre, ground - 0.3, h, needle ? Math.min(t[3], h * 0.24) : t[3], r2 * 6.28, set[(hash(id, 41) * set.length) | 0], r1);
            low = Math.min(low, ground); top = Math.max(top, ground + h);
        });
        if (top < low) { return; } // all of them were cleared away
        spot.grove = city.add(new Grove(groups.map(function (g) { return new Float32Array(g); }), C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromRadians(lon, lat, 0)), low, top));
        scene.requestRender();
    };
    var updateTrees = function (here, above) {
        var shown = above < 5000;
        groves.forEach(function (s) { if (s.grove) { s.grove.show = shown; } });
        if (!shown) { return; }
        var size = EARTH * Math.cos(here.lat) / 131072, fx = lonToX(here.lon, 17), fy = latToY(here.lat, 17), R0 = clamp(950 + above * 0.6, 950, 2000) * (LITE ? 0.55 : MOBILE ? 0.8 : 1) * (pose.pitch < -80 * RAD ? 0.6 : 1), reach = Math.ceil(R0 / size), keep = new Set();
        groveQueue = [];
        for (var Y = Math.floor(fy) - reach; Y <= fy + reach; Y++) {
            for (var X = Math.floor(fx) - reach; X <= fx + reach; X++) {
                var d = Math.hypot(X + 0.5 - fx, Y + 0.5 - fy) * size, key = X + '/' + Y;
                if (d > R0) { continue; }
                keep.add(key);
                var spot = groves.get(key);
                if (!spot) { spot = { X: X, Y: Y }; groves.set(key, spot); }
                spot.d = d; spot.far = 0;
                if (!spot.built && !spot.busy && needTile(X >> 3, Y >> 3)) { groveQueue.push([key, spot]); }
            }
        }
        groveQueue.sort(function (a, b) { return a[1].d - b[1].d; });
        groves.forEach(function (s, key) { if (!keep.has(key) && !s.busy && (++s.far > 4 || groves.size > 420)) { if (s.grove) { city.remove(s.grove); } groves.delete(key); } });
    };
    var plantSome = function () {
        while (grovesBusy < 6 && groveQueue.length) {
            (function (key, spot) {
                grovesBusy++; spot.busy = true;
                loadCanopy(spot.X, spot.Y).then(function (canopy) {
                    var tile = needTile(spot.X >> 3, spot.Y >> 3);
                    if (tile && groves.get(key) === spot) { buildGrove(key, spot, canopy, tile); }
                }).catch(function (error) { console.warn('Open Earth: trees', error); spot.built = true; }).then(function () { grovesBusy--; spot.busy = false; });
            }).apply(null, groveQueue.shift());
        }
    };

    // ---- city tiles (about 2 km wide) are cut into 16 cells, and each cell is drawn on its own ----
    var tiles = new Map(), cells = new Map(), buildQueue = [];
    // ground that was cleared (clear.js): is this building or tree gone? x and y are map numbers from 0 to 1 (web mercator)
    var gone = { building: function () { return false; }, tree: function () { return false; } }, clipRings = [];
    var clipTiles = function (tileset) { // cuts the cleared ground out of 3D Tiles (Google 3D, OSM buildings, your own scans)
        if (!tileset || (!clipRings.length && !tileset.clippingPolygons) || !C.ClippingPolygonCollection.isSupported(scene)) { return; }
        tileset.clippingPolygons = new C.ClippingPolygonCollection({ polygons: clipRings.map(function (p) { return new C.ClippingPolygon({ positions: C.Cartesian3.fromRadiansArray(p) }); }), enabled: clipRings.length > 0 });
    };
    var footprints = function (b) { // the mapped buildings in a piece of ground [x0, y0, x1, y1]: outline, middle and height
        var jobs = [], n = 16384;
        for (var X = Math.floor(b[0] * n); X <= b[2] * n; X++) { for (var Y = Math.floor(b[1] * n); Y <= b[3] * n; Y++) {
            (function (X, Y) { jobs.push(loadBuildings(X, Y).then(function (d) {
                if (!d.building) { return []; }
                var k = 1 / d.building.extent, out = [];
                d.building.features.forEach(function (f) {
                    if (f.type !== 3 || f.props.is_underground) { return; }
                    polygons(f).forEach(function (rings) {
                        var r = rings[0], sx = 0, sy = 0, m = r.length / 2, ring = [];
                        for (var i = 0; i < r.length; i += 2) { sx += r[i]; sy += r[i + 1]; ring.push((X + r[i] * k) / n, (Y + r[i + 1] * k) / n); }
                        sx = sx / m * k; sy = sy / m * k;
                        if (sx < 0 || sy < 0 || sx >= 1 || sy >= 1) { return; } // belongs to the next tile
                        out.push({ ring: ring, x: (X + sx) / n, y: (Y + sy) / n, h: f.props.height || f.props.render_height || 0, name: f.props['@name'] || f.props.name || '', kind: f.props['class'] || f.props.subtype || '' });
                    });
                });
                return out;
            })); })(X, Y);
        } }
        return Promise.all(jobs).then(function (l) { return [].concat.apply([], l); });
    };
    var redrawGround = function (b) { // build the houses and trees of this piece of ground again
        Array.from(cells.entries()).forEach(function (c) { var X = c[1].X / 65536, Y = c[1].Y / 65536, s = 1 / 65536; if (X < b[2] + s && X + 2 * s > b[0] && Y < b[3] + s && Y + 2 * s > b[1]) { dropCell(c[0], c[1]); } });
        groves.forEach(function (g, key) { var s = 1 / 131072; if (g.X * s < b[2] && (g.X + 1) * s > b[0] && g.Y * s < b[3] && (g.Y + 1) * s > b[1]) { if (g.grove) { city.remove(g.grove); } groves.delete(key); } });
        cityWanted = true; viewChanged(); scene.requestRender();
    };
    var polygons = function (feature) { // splits a feature into outer ring + holes
        var out = [], sign = 0;
        feature.lines.forEach(function (ring) {
            if (ring.length < 6) { return; }
            var a = area(ring);
            if (!sign) { sign = a > 0 ? 1 : -1; }
            if (a * sign > 0) { out.push([ring]); } else if (out.length) { out[out.length - 1].push(ring); }
        });
        return out;
    };
    var sortTile = function (x, y, data, grid, osm) {
        var tile = { cells: {}, grid: grid, woods: [], parks: [], blocked: [] }, hasParts = {};
        var part = data.building_part;
        if (part) { part.features.forEach(function (f) { if (f.props.height) { hasParts[f.props.building_id] = true; } }); }
        var add = function (layer, isPart) {
            if (!layer) { return; }
            var k = 1 / layer.extent;
            layer.features.forEach(function (f) {
                var p = f.props;
                if (f.type !== 3 || p.is_underground || (isPart && !p.height) || (!isPart && hasParts[p.id]) || p.hide_3d) { return; }
                polygons(f).forEach(function (rings) {
                    var sx = 0, sy = 0, r = rings[0], n = r.length / 2;
                    for (var i = 0; i < r.length; i += 2) { sx += r[i]; sy += r[i + 1]; }
                    sx = sx / n * k; sy = sy / n * k;
                    if (sx < 0 || sy < 0 || sx >= 1 || sy >= 1) { return; } // belongs to the next tile
                    var key = ((sx * 4) | 0) + ',' + ((sy * 4) | 0);
                    (tile.cells[key] = tile.cells[key] || []).push({ rings: rings, k: k, x: sx, y: sy, p: p, part: isPart });
                });
            });
        };
        add(data.building, false); add(part, true);
        var cover = osm.landcover;
        if (cover) {
            cover.features.forEach(function (f) {
                var wood = f.props['class'] === 'wood', park = /^(park|garden|cemetery|orchard)$/.test(f.props.subclass || '');
                if (wood || park) { (wood ? tile.woods : tile.parks).push({ lines: f.lines, k: 1 / cover.extent }); }
            });
        }
        if (osm.water) { osm.water.features.forEach(function (f) { tile.blocked.push({ lines: f.lines, k: 1 / osm.water.extent }); }); }
        tile.shapes = data.building ? { features: data.building.features, k: 1 / data.building.extent } : null;
        return tile;
    };
    var inside = function (x, y, shapes) {
        for (var s = 0; s < shapes.length; s++) {
            var hit = false, px = x / shapes[s].k, py = y / shapes[s].k, lines = shapes[s].lines;
            for (var l = 0; l < lines.length; l++) {
                var r = lines[l];
                for (var i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
                    if ((r[i + 1] > py) !== (r[j + 1] > py) && px < (r[j] - r[i]) * (py - r[i + 1]) / (r[j + 1] - r[i + 1]) + r[i]) { hit = !hit; }
                }
            }
            if (hit) { return true; }
        }
        return false;
    };
    var needTile = function (x, y) {
        var key = x + '/' + y, t = tiles.get(key);
        if (t) { t.used = performance.now(); return t.data; }
        t = { used: performance.now(), data: null };
        tiles.set(key, t);
        Promise.all([loadBuildings(x, y), loadHeights(14, x, y).catch(function () { return new Float32Array(65536); }), loadOsm(14, x, y).catch(function () { return {}; })]).then(function (got) {
            t.data = sortTile(x, y, got[0], got[1], got[2]);
            cityWanted = true; labelsFor = -1;
        }).catch(function (error) { // try again in a moment
            console.warn('Open Earth: buildings', key, error);
            setTimeout(function () { tiles.delete(key); cityWanted = true; }, 3000);
        });
        return null;
    };

    var buildCell = function (cell) {
        var tile = cell.tile, x0 = cell.x / 4, y0 = cell.y / 4; // position inside the city tile, 0..1 (y goes south)
        var lon = xToLon(cell.X + 0.5, 16), lat = yToLat(cell.Y + 0.5, 16);
        // the same stretch Cesium uses, so buildings line up with the photo
        var sl = Math.sin(lat), w = Math.sqrt(1 - 0.00669437999014 * sl * sl), east = R / w * Math.cos(lat) * 2 * PI / 65536, north = R * 0.99330562 / (w * w * w) * Math.cos(lat) * 2 * PI / 65536;
        var lx = function (u) { return (u - x0 - 0.125) * 4 * east; }, ly = function (v) { return -(v - y0 - 0.125) * 4 * north; };
        var matrix = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromRadians(lon, lat, 0)), ground = function (u, v) { return readHeight(tile.grid, u * 256, v * 256); };
        var m = new Mesh(), list = tile.cells[cell.x + ',' + cell.y] || [];
        list.forEach(function (f, index) {
            if (gone.building(((cell.X >> 2) + f.x) / 16384, ((cell.Y >> 2) + f.y) / 16384)) { return; }
            var scan = GRAY ? null : scans.byId.get(f.p.id), seed = hash((cell.X + f.x * 1e5) | 0, (cell.Y + f.y * 1e5) | 0);
            if (scan && scan.p) {
                if (!cell.level && scan.h < 9) { return; }
                addScanned(m, { scan: scan, unit: scan.unit, x: lx(lonToX(scan.o[0] * RAD, 14) % 1), y: ly(latToY(scan.o[1] * RAD, 14) % 1), seed: seed, p: f.p, level: cell.level }, east / 2);
                return;
            }
            var p = f.p, h = (scan && scan.h) || p.height || p.render_height || (p.num_floors || p.level || 0) * 3.3, min = p.min_height || p.render_min_height || 0;
            var rings = f.rings.map(function (r) {
                var out = [];
                for (var i = 0; i < r.length; i += 2) { out.push(lx(r[i] * f.k), ly(r[i + 1] * f.k)); }
                return tidy(out);
            }).filter(function (r) { return r.length >= 6; });
            if (!rings.length) { return; }
            var A = Math.abs(area(rings[0]));
            if (A < 6 || (!cell.level && A < 350 && h < 12)) { return; }
            if (!h) { h = A < 60 ? 3 : A < 400 ? 5.5 : 7; }
            // stand on the lowest corner so nothing floats on a slope
            var r0 = f.rings[0], g = 1e9;
            for (var i = 0; i < r0.length; i += 2) { g = Math.min(g, ground(r0[i] * f.k, r0[i + 1] * f.k)); }
            addBuilding(m, { rings: rings, h: Math.max(2.2, h - min), min: min, ground: g, seed: seed, part: f.part, p: p, level: cell.level }, east / 2);
        });
        var mesh = m.done();
        if (mesh) { cell.block = city.add(new Block(mesh, matrix)); }
        cell.built = true;
        scene.requestRender();
    };
    var dropCell = function (key, cell) {
        cell.gone = true;
        if (cell.block) { city.remove(cell.block); }
        cells.delete(key);
    };

    // satellite photo for the roofs of one cell: the cell plus a quarter around it
    var photosBusy = 0;
    var photoTile = function (z, x, y) {
        return fetch(fill(PHOTO_URL, z, x, y)).then(function (r) { if (!r.ok) { throw new Error('no photo'); } return r.blob(); }).then(function (b) { return createImageBitmap(b); });
    };
    var loadRoofs = function (cell, zoom) {
        if (GRAY) { cell.photoZoom = zoom; return; } // gray buildings need no roof photos
        photosBusy++;
        cell.photoZoom = zoom;
        var n = Math.pow(2, zoom - 16), size = zoom === 19 ? 2048 : zoom === 18 ? 1024 : 512, px = size / (n * 1.5), canvas = document.createElement('canvas'), jobs = [], missing = 0;
        canvas.width = canvas.height = size;
        var ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        if (cell.canvas) { ctx.drawImage(cell.canvas, 0, 0, size, size); } else { ctx.fillStyle = '#a09b92'; ctx.fillRect(0, 0, size, size); }
        for (var y = Math.floor(-n / 4); y < n * 1.25; y++) {
            for (var x = Math.floor(-n / 4); x < n * 1.25; x++) {
                (function (x, y) {
                    jobs.push(photoTile(zoom, cell.X * n + x, cell.Y * n + y).then(function (image) {
                        ctx.drawImage(image, (x + n / 4) * px, (y + n / 4) * px, px + 0.5, px + 0.5); image.close();
                    }, function () { missing++; }));
                })(x, y);
            }
        }
        Promise.all(jobs).then(function () {
            photosBusy--;
            if (!cell.gone && cell.block && missing < jobs.length) { cell.block.pendingPhoto = canvas; cell.canvas = size <= 512 ? canvas : null; scene.requestRender(); }
            cityWanted = true;
        });
    };

    var cityWanted = false, cityAt = 0;
    var updateCity = function () {
        cityWanted = false;
        shiftTiles();
        var ground = surfaceHeight(pose.lon, pose.lat) || 0, above = pose.h - ground;
        // 3D buildings and trees show in 2D and 3D (their switches are in Layers).
        // Looking straight down (2D) loads a smaller area around the middle, so tablets don't run out of memory.
        var flat = pose.pitch < -80 * RAD, near = above < 9000, reachScale = flat ? 0.55 : 1;
        cells.forEach(function (c) { if (c.block) { c.block.show = near; } });
        if (!near) { return; }
        // what matters is around the point being looked at, but never too far from the camera
        var ahead = clamp(above / Math.tan(Math.max(0.12, -pose.pitch)), 0, 1400 + above * 0.5);
        var here = { lon: pose.lon, lat: pose.lat };
        here.lat += ahead * Math.cos(pose.heading) / R; here.lon += ahead * Math.sin(pose.heading) / R / Math.cos(pose.lat);
        var size = EARTH * Math.cos(here.lat) / 65536, fx = lonToX(here.lon, 16), fy = latToY(here.lat, 16), cxm = lonToX(pose.lon, 16), cym = latToY(pose.lat, 16);
        if (!GRAY) { findScan(pose.lon, pose.lat); }
        updateTrees(here, above);
        if (osmTiles) { cells.forEach(function (cell, key) { dropCell(key, cell); }); return; } // buildings come from 3D Tiles
        var fullR = 1900 * reachScale, bigR = clamp(2400 + above * 0.4, 2400, 4200) * reachScale, reach = Math.ceil(bigR / size), want = [];
        for (var Y = Math.floor(fy) - reach; Y <= fy + reach; Y++) {
            for (var X = Math.floor(fx) - reach; X <= fx + reach; X++) {
                var d = Math.hypot(X + 0.5 - fx, Y + 0.5 - fy) * size, dc = Math.hypot(X + 0.5 - cxm, Y + 0.5 - cym) * size;
                if (d < bigR) { want.push({ X: X, Y: Y, d: Math.min(d, dc + 200), eye: Math.hypot(dc, above) }); }
            }
        }
        want.sort(function (a, b) { return a.d - b.d; });
        var keep = new Set();
        buildQueue = [];
        want.forEach(function (c) {
            var key = c.X + '/' + c.Y, cell = cells.get(key), level = c.eye < 1000 ? 2 : c.d < fullR ? 1 : 0;
            keep.add(key);
            var data = needTile(c.X >> 2, c.Y >> 2);
            if (!data) { return; }
            if (cell && cell.built && level > cell.level) { cell.better = level; buildQueue.push([key, cell]); }
            if (!cell) {
                cell = { X: c.X, Y: c.Y, x: c.X & 3, y: c.Y & 3, tile: data, level: level, built: false, photoZoom: 0 };
                cells.set(key, cell);
            }
            cell.eye = c.eye;
            if (!cell.built) { buildQueue.push([key, cell]); }
        });
        cells.forEach(function (cell, key) { if (!keep.has(key)) { cell.far = (cell.far || 0) + 1; if (cell.far > 3 || cells.size > (LITE ? 80 : MOBILE ? 140 : 260)) { dropCell(key, cell); } } else { cell.far = 0; } });
        if (tiles.size > 40) {
            Array.from(tiles.entries()).filter(function (t) { return t[1].data; }).sort(function (a, b) { return a[1].used - b[1].used; }).slice(0, tiles.size - 40).forEach(function (t) { tiles.delete(t[0]); });
        }
        // roof photos: sharper when closer
        var need = [];
        cells.forEach(function (cell) {
            if (!cell.block || cell.eye === undefined) { return; }
            var zoom = cell.eye < 450 ? 19 : cell.eye < 1500 ? 18 : 17;
            if (cell.photoZoom < 17) { need.push([cell, Math.min(zoom, 18)]); } else if (zoom > cell.photoZoom) { need.push([cell, zoom]); }
        });
        need.sort(function (a, b) { return (a[0].photoZoom ? 1e5 : 0) - (b[0].photoZoom ? 1e5 : 0) + a[0].eye - b[0].eye; });
        while (photosBusy < (scene.globe.tilesLoaded ? 8 : 3) && need.length) { loadRoofs.apply(null, need.shift()); }
    };
    var buildSome = function () {
        var start = performance.now();
        while (buildQueue.length && performance.now() - start < 7) {
            var next = buildQueue.shift(), cell = next[1];
            if (cell.gone) { continue; }
            if (cell.better) { // rebuild with more detail, keep the roof photo
                var old = cell.block;
                cell.level = cell.better; cell.better = 0; cell.block = null;
                buildCell(cell);
                if (old && cell.block) { cell.block.photo = old.photo; cell.block.pendingPhoto = old.pendingPhoto; old.photo = null; } else { cell.photoZoom = 0; }
                if (old) { city.remove(old); }
            } else if (!cell.built) { buildCell(cell); }
            if (!buildQueue.length) { cityWanted = true; }
        }
    };

    // =====================================================================
    //  NAMES AND BORDERS
    // =====================================================================
    var names = null, shown = new Map(), labelsAt = 0, labelsFor = -1, labelRun = 0;
    var signs = new Map();
    // pins like the ones on Google Earth: a coloured round with a small white picture
    var PINS = {
        park: ['#34a853', 'M0-6L4 0H1.5L5 4H1V7H-1V4H-5L-1.5 0H-4Z'], culture: ['#a142f4', 'M-5-3H-2L-1-5H1L2-3H5V4H-5ZM0-2A2.4 2.4 0 1 0 .01-2Z'], food: ['#f29900', 'M-4-6H-3V-1H-2V-6H-1V-1L-2 1V6H-3V1L-4-1ZM2-6C4-5 4-1 3 1V6H2Z'],
        shop: ['#4285f4', 'M-4-2H4L5 6H-5ZM-2-2C-2-6 2-6 2-2H1C1-4.6-1-4.6-1-2Z'], health: ['#ea4335', 'M-1.5-5H1.5V-1.5H5V1.5H1.5V5H-1.5V1.5H-5V-1.5H-1.5Z'], civic: ['#78909c', 'M0-6L6-3V-2H-6V-3ZM-5-1H-3V3H-5ZM-1-1H1V3H-1ZM3-1H5V3H3ZM-6 4H6V6H-6Z'], travel: ['#5c8fd6', 'M-4-5H4V3H3V5H2V3H-2V5H-3V3H-4ZM-3-4V-1H3V-4Z']
    };
    var pinOf = function (c, sub) {
        return /^(park|garden|golf|campsite|cemetery|zoo)$/.test(c) ? 'park' : /^(museum|attraction|art_gallery|castle|theatre|stadium|monument|aquarium|library|cinema)$/.test(c) ? 'culture' : /^(restaurant|fast_food|cafe|bar|beer|ice_cream|bakery)$/.test(c) ? 'food' :
            /^(hospital|pharmacy|doctors|dentist)$/.test(c) ? 'health' : /^(town_hall|police|fire_station|post|college|school|place_of_worship|bank|courthouse|office)$/.test(c) || /courthouse|townhall|government/.test(sub || '') ? 'civic' : /^(railway|airport|ferry_terminal|lodging)$/.test(c) ? 'travel' : /^(shop|grocery|clothing_store|alcohol_shop|music)$/.test(c) ? 'shop' : null;
    };
    var sign = function (text, size, color, pin) { // a name painted on a small canvas, twice the size it is shown at
        var key = text + size + color + (pin || '');
        if (signs.has(key)) { return signs.get(key); }
        var c = document.createElement('canvas'), g = c.getContext('2d'), font = '500 ' + size * 2 + 'px "Segoe UI", Arial, sans-serif', mid = size * 1.5 + 1;
        g.font = font; var lead = pin ? 48 : 0; c.width = Math.ceil(g.measureText(text).width) + 12 + lead; c.height = size * 3;
        g.font = font; g.textBaseline = 'middle'; g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.fillStyle = color;
        g.strokeText(text, 6 + lead, mid); g.fillText(text, 6 + lead, mid);
        if (pin) {
            var m = c.height / 2; g.beginPath(); g.arc(22, m, 16, 0, 2 * PI); g.fillStyle = PINS[pin][0]; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#ffffff'; g.stroke();
            g.translate(22, m); g.scale(1.6, 1.6); g.fillStyle = '#ffffff'; g.fill(new Path2D(PINS[pin][1]), 'evenodd');
        }
        if (signs.size > 600) { signs.clear(); }
        signs.set(key, c);
        return c;
    };
    var nameOf = function (p) { return p.name_en || p['name:en'] || p['name:latin'] || p.name; };
    var KINDS = { // class: from zoom, to zoom, text size, importance
        country: [1, 7, 15, 0], state: [4, 8, 12, 2], province: [4, 8, 12, 2], city: [3, 24, 15, 1], town: [8, 24, 13, 3], village: [11, 24, 12, 4], suburb: [12, 24, 12, 4], neighbourhood: [13, 24, 11, 5], quarter: [13, 24, 11, 5], hamlet: [13, 24, 11, 5]
    };
    // ground height from the detailed grid when it is already here, otherwise from the drawn surface
    var knownGround = function (lon, lat) {
        if (photoreal) { return softGround(lon, lat); }
        var x = lonToX(lon, 14), y = latToY(lat, 14), t = tiles.get(Math.floor(x) + '/' + Math.floor(y));
        return t && t.data ? readHeight(t.data.grid, (x % 1) * 256, (y % 1) * 256) : surfaceHeight(lon, lat);
    };
    var updateLabels = function () {
        var run = ++labelRun, m = middle(), target = pick(m.x, m.y) || pivotAt(m.x, m.y), range = C.Cartesian3.distance(target, camera.positionWC), lat = C.Cartographic.fromCartesian(target).latitude;
        var zoom = Math.log2(EARTH * Math.cos(lat) / (512 * pixelSize(Math.max(50, range)))), z = clamp(Math.floor(zoom), 0, 14), list = new Map();
        for (var i = 0; i <= 5; i++) {
            for (var j = 0; j <= 5; j++) {
                var hit = camera.pickEllipsoid(new C.Cartesian2(box.clientWidth * i / 5, box.clientHeight * j / 5));
                if (!hit || C.Cartesian3.distance(hit, camera.positionWC) > range * 6) { continue; }
                var g = C.Cartographic.fromCartesian(hit), x = Math.floor(lonToX(g.longitude, z)), y = Math.floor(latToY(g.latitude, z));
                list.set(x + '/' + y, [x, y]);
            }
        }
        Promise.all(Array.from(list.values()).map(function (t) { return loadOsm(z, t[0], t[1]).then(function (d) { return [t, d]; }, function (error) { console.warn('Open Earth: names', error); return null; }); })).then(function (got) {
            if (run !== labelRun || !ready) { return; }
            if (got.indexOf(null) >= 0) { setTimeout(function () { labelsFor = -1; }, 3000); }
            var found = [], cam = camera.positionWC, occluder = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, cam);
            var add = function (t, extent, x, y, o) {
                o.lon = xToLon(t[0] + x / extent, z); o.lat = yToLat(t[1] + y / extent, z);
                o.pos = C.Cartesian3.fromRadians(o.lon, o.lat, pose.h < 30000 ? (knownGround(o.lon, o.lat) || 0) + (o.lift && !photoreal ? 9 : 2) : 0);
                var away = C.Cartesian3.distance(o.pos, cam);
                if (!occluder.isPointVisible(o.pos) || away > range * (o.road ? 2.2 : 6)) { return; }
                if (pose.h > 1e6 && dot(o.pos, sub(cam, o.pos)) < 0.25 * length(o.pos) * away) { return; } // too close to the edge of the globe
                var s = scene.cartesianToCanvasCoordinates(o.pos);
                if (!s || s.x < 0 || s.y < 0 || s.x > box.clientWidth || s.y > box.clientHeight) { return; }
                o.x = s.x; o.y = s.y; found.push(o);
            };
            got.forEach(function (e) {
                if (!e) { return; }
                var t = e[0], d = e[1];
                if (d.place) {
                    d.place.features.forEach(function (f) {
                        var k = KINDS[f.props['class']], name = nameOf(f.props);
                        if (!k || !name || zoom < k[0] - 0.5 || zoom > k[1]) { return; }
                        add(t, d.place.extent, f.lines[0][0], f.lines[0][1], { text: name, size: k[2], rank: k[3] * 100 + (f.props.rank || 50), key: 'p' + name });
                    });
                }
                if (d.water_name && zoom < 8) {
                    d.water_name.features.forEach(function (f) {
                        var name = nameOf(f.props);
                        if (!name || !/ocean|sea/.test(f.props['class'])) { return; }
                        var l = f.lines[0], mid = (l.length >> 2) * 2;
                        add(t, d.water_name.extent, l[mid], l[mid + 1], { text: name, size: 12, rank: 150, key: 'w' + name, water: true });
                    });
                }
                if (d.poi && z === 14 && zoom > 15.6) {
                    d.poi.features.forEach(function (f) {
                        var name = nameOf(f.props), pin = pinOf(f.props['class'], f.props.subclass), rank = f.props.rank || 30;
                        if (!name || !pin || name.length > 34 || rank > (zoom - 15.2) * 14) { return; }
                        add(t, d.poi.extent, f.lines[0][0], f.lines[0][1], { text: name, size: 11, rank: 500 + rank + (pin === 'shop' || pin === 'food' ? 40 : 0), key: 'i' + name + f.lines[0][0], pin: pin, lift: true });
                    });
                }
                if (d.housenumber && z === 14 && zoom > 17.9) {
                    d.housenumber.features.forEach(function (f) {
                        if (f.props.housenumber && f.props.housenumber.length < 7) { add(t, d.housenumber.extent, f.lines[0][0], f.lines[0][1], { text: f.props.housenumber, size: 10, rank: 900, key: 'h' + f.props.housenumber + f.lines[0][0] + f.lines[0][1], lift: true }); }
                    });
                }
                if (d.transportation_name && z === 14 && zoom > 14.3) {
                    d.transportation_name.features.forEach(function (f) {
                        var name = nameOf(f.props);
                        if (!name || f.type !== 2 || /ferry|rail|path|track/.test(f.props['class'])) { return; }
                        var k = d.transportation_name.extent, major = /motorway|trunk|primary/.test(f.props['class']) ? 0 : /secondary|tertiary/.test(f.props['class']) ? 20 : 40;
                        f.lines.forEach(function (l) {
                            for (var i = 0; i + 3 < l.length; i += 2) {
                                var dx = l[i + 2] - l[i], dy = l[i + 3] - l[i + 1], len = Math.hypot(dx, dy);
                                if (len < 60) { continue; }
                                add(t, k, l[i] + dx / 2, l[i + 1] + dy / 2, { text: name, road: true, dx: dx / len, dy: dy / len, rank: 600 + major - Math.min(19, len / 60) });
                            }
                        });
                    });
                }
            });
            found.sort(function (a, b) { return a.rank - b.rank; });
            var taken = [], keep = new Set(), roads = {}, total = 0, roadCount = 0;
            found.forEach(function (o) {
                if (total >= 70 || (o.road && roadCount >= 20)) { return; }
                var w = (o.road ? o.text.length * 5.5 : o.text.length * o.size * 0.55) / 2 + (o.pin ? 26 : 14), h = o.road ? 9 : o.size * 0.7 + (o.pin ? 11 : 8);
                if (o.road) {
                    if ((roads[o.text] || []).some(function (p) { return Math.hypot(p.x - o.x, p.y - o.y) < 260; })) { return; }
                    // the name runs along the road, and always reads from left to right
                    var f = frame(o.lon, o.lat), along = mix(f.e, o.dx, f.n, -o.dy), across = dot(along, camera.rightWC), climb = Math.abs(dot(along, camera.upWC)), flip = across < 0;
                    if (flip) { along = mix(along, -1, along, 0); }
                    var slope = Math.atan2(climb, Math.abs(across)), hw = w;
                    o.axis = unit(along); w = hw * Math.cos(slope) + 8; h = hw * Math.sin(slope) + 9;
                    o.key = 'r' + o.text + Math.round(o.lon * 2e6) + ',' + Math.round(o.lat * 2e6) + flip;
                }
                if (taken.some(function (t) { return Math.abs(t.x - o.x) < t.w + w && Math.abs(t.y - o.y) < t.h + h; })) { return; }
                taken.push({ x: o.x, y: o.y, w: w, h: h }); total++;
                if (o.road) { roadCount++; (roads[o.text] = roads[o.text] || []).push(o); }
                keep.add(o.key);
                var have = shown.get(o.key);
                if (have) { have.item.position = o.pos; return; }
                var look = { position: o.pos, image: sign(o.text, o.road ? 11 : o.size, o.water ? '#bfe0ff' : o.pin === 'park' ? '#c9f5cf' : '#ffffff', o.pin), scale: 0.5, disableDepthTestDistance: Infinity };
                if (o.road) { look.alignedAxis = o.axis; look.rotation = PI / 2; }
                var item = names.add(look);
                shown.set(o.key, { item: item });
            });
            shown.forEach(function (s, key) { if (!keep.has(key)) { names.remove(s.item); shown.delete(key); } });
            scene.requestRender();
        });
    };
    // names on the far side of the globe are hidden while it turns
    var hideBehind = function () {
        if (pose.h < 5e5 || !shown.size) { return; }
        var o = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, camera.positionWC);
        shown.forEach(function (s) { s.item.show = o.isPointVisible(s.item.position); });
    };

    // country and state borders, painted on clear tiles that lie over the photo
    var Borders = function () {
        this.tilingScheme = new C.WebMercatorTilingScheme(); this.rectangle = this.tilingScheme.rectangle;
        this.tileWidth = this.tileHeight = 256; this.minimumLevel = 0; this.maximumLevel = 16; this.hasAlphaChannel = true;
        this.errorEvent = new C.Event(); this.credit = undefined; this.proxy = undefined; this.tileDiscardPolicy = undefined;
    };
    Borders.prototype.getTileCredits = function () { return undefined; };
    Borders.prototype.pickFeatures = function () { return undefined; };
    Borders.prototype.requestImage = function (x, y, level) {
        var z = Math.min(level, 10), s = Math.pow(2, level - z), X = Math.floor(x / s), Y = Math.floor(y / s);
        return loadOsm(z, X, Y).then(function (d) {
            var c = document.createElement('canvas'); c.width = c.height = 256;
            if (!d.boundary) { return c; }
            var g = c.getContext('2d'), k = 256 * s / d.boundary.extent, ox = (x - X * s) * 256, oy = (y - Y * s) * 256;
            d.boundary.features.forEach(function (f) {
                var p = f.props;
                if (p.admin_level > 4 || p.maritime) { return; }
                g.beginPath();
                f.lines.forEach(function (l) { for (var i = 0; i < l.length; i += 2) { g[i ? 'lineTo' : 'moveTo'](l[i] * k - ox, l[i + 1] * k - oy); } });
                g.strokeStyle = p.admin_level <= 2 ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.4)'; g.lineWidth = (p.admin_level <= 2 ? 1.5 : 1) * (level < 3 ? 0.4 : 1); g.stroke();
            });
            return c;
        });
    };

    // ---- jobs done between frames ----
    var work = function (now) {
        if (statusWanted && now - statusAt > 60) { statusAt = now; updateStatus(); hideBehind(); }
        if (!photoreal) {
            if ((cityWanted || movedAt > cityAt) && now - cityAt > 350) { cityAt = now; updateCity(); }
            buildSome(); plantSome();
        }
        if (movedAt > labelsFor && now - labelsAt > (now - movedAt > 150 ? 200 : 900)) { labelsFor = movedAt; labelsAt = now; updateLabels(); }
    };

    // =====================================================================
    //  HEIGHT MAP  -  the ground painted by its height: black is the lowest ground on screen, white the highest.
    //  Scan city: made from the same height pictures as the 3D ground, laid between the satellite photo and the borders.
    //  Google 3D: the same height pictures, laid over the city by the graphics chip. Google's own shape can't be used for the ground:
    //  from far away it is so rough that it is off by more than the land's own hills. Close by, roofs and trees are shaded by their own height.
    // =====================================================================
    var heights = { on: false, strength: 0.85, layer: null, old: [], low: 0, high: 0, seen: '', timer: null, run: 0, shader: null, credited: false, maps: null };
    var HeightPaint = function (low, high) {
        this.low = low; this.high = high;
        this.tilingScheme = new C.WebMercatorTilingScheme(); this.rectangle = this.tilingScheme.rectangle;
        this.tileWidth = this.tileHeight = 256; this.minimumLevel = 0; this.maximumLevel = 16; this.hasAlphaChannel = false;
        this.errorEvent = new C.Event(); this.credit = undefined; this.proxy = undefined; this.tileDiscardPolicy = undefined;
    };
    HeightPaint.prototype.getTileCredits = function () { return undefined; };
    HeightPaint.prototype.pickFeatures = function () { return undefined; };
    HeightPaint.prototype.requestImage = function (x, y, level) {
        var low = this.low, scale = 255 / (this.high - this.low), z = Math.min(level, 14), s = Math.pow(2, level - z), X = Math.floor(x / s), Y = Math.floor(y / s);
        return loadHeights(z, X, Y).then(function (grid) {
            var c = document.createElement('canvas');
            c.width = c.height = 256;
            var g = c.getContext('2d'), image = g.createImageData(256, 256), d = new Uint32Array(image.data.buffer), ox = (x / s - X) * 256, oy = (y / s - Y) * 256;
            for (var j = 0, i = 0; j < 256; j++) {
                for (var k = 0; k < 256; k++, i++) {
                    var v = clamp((readHeight(grid, ox + (k + 0.5) / s, oy + (j + 0.5) / s) - low) * scale, 0, 255) | 0;
                    d[i] = 0xff000000 | v << 16 | v << 8 | v;
                }
            }
            g.putImageData(image, 0, 0);
            return c;
        });
    };
    // the lowest and highest ground in view, read from a few small-scale height pictures
    var heightRange = function () {
        var v = view(pose), spots = [], across = 40, down = 30, near = Infinity, need = {};
        for (var j = 0; j < down; j++) {
            for (var i = 0; i < across; i++) {
                var r = new C.Ray(v.pos, ray(v, (i + 0.5) / across * box.clientWidth, (j + 0.5) / down * box.clientHeight));
                var hit = C.IntersectionTests.rayEllipsoid(r, C.Ellipsoid.WGS84);
                if (!hit || hit.start < 0) { continue; }
                var g = C.Cartographic.fromCartesian(C.Ray.getPoint(r, hit.start));
                spots.push({ lon: g.longitude, lat: g.latitude, far: hit.start, middle: Math.abs(i - across / 2) < 2 && Math.abs(j - down / 2) < 2 });
                near = Math.min(near, hit.start);
            }
        }
        // mountains far away on the horizon should not turn the ground in front black
        var mid = spots.filter(function (s) { return s.middle; })[0], reach = Math.min(mid ? mid.far : Infinity, near * 4);
        spots = spots.filter(function (s) { return s.far <= reach * 2.5; });
        var z = clamp(Math.floor(Math.log2(EARTH * Math.cos(pose.lat) / Math.max(reach, 1))), 0, 14), count = Math.pow(2, z);
        spots.forEach(function (s) {
            s.x = clamp(lonToX(s.lon, z), 0, count - 1e-6); s.y = clamp(latToY(s.lat, z), 0, count - 1e-6);
            s.key = Math.floor(s.x) + '/' + Math.floor(s.y); need[s.key] = null;
        });
        return Promise.all(Object.keys(need).map(function (key) {
            var p = key.split('/');
            return loadHeights(z, +p[0], +p[1]).then(function (grid) { need[key] = grid; }, function () { /* no heights here */ });
        })).then(function () {
            var found = [];
            spots.forEach(function (s) { if (need[s.key]) { found.push(readHeight(need[s.key], (s.x % 1) * 256, (s.y % 1) * 256)); } });
            if (!found.length) { return null; }
            found.sort(function (a, b) { return a - b; });
            var low = found[Math.floor(found.length * 0.003)], high = found[Math.ceil(found.length * 0.997) - 1], least = 20;
            if (high - low < least) { var m = (low + high) / 2; low = m - least / 2; high = m + least / 2; } // flat land stays an even gray
            var sum = new C.Cartesian3(); spots.forEach(function (s) { if (s.far < near * 2) { C.Cartesian3.add(sum, C.Cartesian3.fromRadians(s.lon, s.lat), sum); } });
            return { low: low, high: high, near: near, mid: C.Cartographic.fromCartesian(sum) || spots[0] };
        });
    };
    var clearHeights = function () { heights.old.splice(0).forEach(function (l) { scene.imageryLayers.remove(l, true); }); scene.requestRender(); };
    var paintHeights = function (r) {
        heights.low = r.low; heights.high = r.high;
        if (heights.layer) { heights.old.push(heights.layer); }
        while (heights.old.length > 1) { scene.imageryLayers.remove(heights.old.shift(), true); }
        var mine = heights.layer = new C.ImageryLayer(new HeightPaint(r.low, r.high), { alpha: heights.strength }), tries = 0;
        scene.imageryLayers.add(mine, scene.imageryLayers.indexOf(bordersLayer));
        document.dispatchEvent(new CustomEvent('Open_Earth_Heights', { detail: { low: Math.round(r.low), high: Math.round(r.high) } }));
        scene.requestRender();
        // the old shades come off when the new ones have loaded, so nothing blinks
        var wait = function () {
            if (mine !== heights.layer) { return; }
            if (++tries < 3 || (!scene.globe.tilesLoaded && tries < 40)) { scene.requestRender(); setTimeout(wait, 150); return; }
            clearHeights();
        };
        if (heights.old.length) { wait(); }
    };
    // Three height pictures around the view, each covering 4 times as much ground as the one before. u_m: where the ground below the camera is on each, and its scale.
    // Every point is measured from the camera, because a place on Earth is too big a number to be exact in a shader
    var HEIGHT_SHADER = 'float heightOf(sampler2D t, vec3 m, vec2 d, inout float found) { vec2 at = m.xy + d * m.z, e = min(at, 1.0 - at); vec2 c = texture(t, at).rg; float ok = step(0.0, min(e.x, e.y)) * step(0.5, c.g); found = ok; return c.r / max(c.g, 0.01); }\n' +
        'void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {\n vec3 p = fsInput.attributes.positionEC, d = czm_inverseViewRotation * p + u_eyeUp, g = u_ground, q = g + d;\n' +
        ' float a = max(length(g.xy), 1.0), b = max(length(q.xy), 1.0), east = atan(g.x * d.y - g.y * d.x, dot(g.xy, q.xy));\n' +
        ' float t0 = g.z / a / 0.99330562, dt = (d.z * a - g.z * (2.0 * dot(g.xy, d.xy) + dot(d.xy, d.xy)) / (a + b)) / (a * b) / 0.99330562, t1 = t0 + dt, s0 = sqrt(1.0 + t0 * t0), s1 = sqrt(1.0 + t1 * t1);\n' +
        ' float x = (dt + dt * (t0 + t1) / (s0 + s1)) / (t0 + s0), north = abs(x) < 0.01 ? x - x * x / 2.0 + x * x * x / 3.0 : log(1.0 + x); vec2 at = vec2(east, -north);\n' +
        ' float ok, v = heightOf(u_t0, u_m0, at, ok); if (ok < 0.5) { v = heightOf(u_t1, u_m1, at, ok); } if (ok < 0.5) { v = heightOf(u_t2, u_m2, at, ok); }\n' +
        ' float close = 1.0 - smoothstep(1500.0, 4000.0, length(p)), shade = 1.0;\n' +
        ' if (close > 0.0) { float r = u_round + u_eye, s = 2.0 * r * dot(p, czm_viewRotation * u_up) + dot(p, p), h = u_eye + s / (sqrt(r * r + s) + r), span = u_high - u_low;\n' +
        '  float own = clamp((h - u_low) / span, 0.0, 1.0); v = mix(v, max(v, own), close * smoothstep(4.0, 8.0, h - u_low - v * span));\n' +
        '  vec3 n = cross(dFdx(p), dFdy(p)); float l = length(n); if (l > 0.0) { shade = mix(1.0, mix(0.7, 1.0, abs(dot(n / l, czm_viewRotation * u_up))), close); } }\n' + // walls a little darker, so buildings keep their shape
        ' vec3 photo = pow(max(material.diffuse, vec3(0.0)), vec3(1.0 / 2.2)); material.diffuse = pow(mix(photo, vec3(v * shade), u_strength * step(0.5, ok)), vec3(2.2));\n}';
    var shadeEye = function () { // before every picture: where the camera is
        var s = heights.shader, V = C.Cartesian3; if (!s || !photoreal || !heights.maps) { return; }
        var g = camera.positionCartographic, e = Math.sin(g.latitude), k = 1 - 0.00669437999 * e * e, N = 6378137 / Math.sqrt(k), ground = V.fromRadians(g.longitude, g.latitude, 0);
        s.setUniform('u_eye', g.height); s.setUniform('u_up', C.Ellipsoid.WGS84.geodeticSurfaceNormalCartographic(g, new V())); s.setUniform('u_round', Math.sqrt(N * N * (1 - 0.00669437999) / k));
        s.setUniform('u_ground', ground); s.setUniform('u_eyeUp', V.subtract(camera.positionWC, ground, new V()));
        heights.maps.forEach(function (m, i) {
            var n = Math.pow(2, m.z), x = lonToX(g.longitude, m.z) - m.x; x -= Math.round((x - m.size / 2) / n) * n; // the short way around the Earth
            s.setUniform('u_m' + i, new V(x / m.size, (latToY(g.latitude, m.z) - m.y) / m.size, n / (2 * PI) / m.size));
        });
    };
    var heightMaps = function (r) { // which height pictures this view needs
        var wide = Math.max(r.near, 50) * 1.2 * Math.max(1, box.clientWidth / box.clientHeight);
        var top = clamp(Math.floor(Math.log2(EARTH * Math.cos(r.mid.latitude) * 5 / wide)), 2, 14);
        return [0, 2, 4].map(function (less, i) {
            var z = Math.max(top - less, 1), n = Math.pow(2, z), size = Math.min(i ? 4 : 6, n);
            return { z: z, size: size, x: Math.round(lonToX(r.mid.longitude, z) - size / 2), y: clamp(Math.round(latToY(r.mid.latitude, z) - size / 2), 0, n - size) };
        });
    };
    var mapsKey = function (maps) { return maps.map(function (m) { return [m.z, m.x, m.y].join('/'); }).join(); };
    var drawHeights = function (m, r) { // one picture: gray, and whether the height is known
        var n = Math.pow(2, m.z), w = m.size * 256, out = new Uint8Array(w * w * 2), scale = 255 / (r.high - r.low), jobs = [], missing = 0;
        for (var j = 0; j < m.size; j++) { for (var i = 0; i < m.size; i++) { (function (i, j) {
            jobs.push(loadHeights(m.z, ((m.x + i) % n + n) % n, m.y + j).then(function (grid) {
                for (var y = 0, k = 0; y < 256; y++) { for (var x = 0, o = ((j * 256 + y) * w + i * 256) * 2; x < 256; x++, k++, o += 2) { out[o] = clamp((grid[k] - r.low) * scale, 0, 255) + 0.5; out[o + 1] = 255; } }
            }, function () { missing++; }));
        })(i, j); } }
        return Promise.all(jobs).then(function () { return { missing: missing, picture: new C.TextureUniform({ typedArray: out, width: w, height: w, pixelFormat: C.PixelFormat.RG, repeat: false }) }; });
    };
    var shadeGoogle = function (r, maps, run) {
        return Promise.all(maps.map(function (m) { return drawHeights(m, r); })).then(function (drawn) {
            if (run !== heights.run || !heights.on || !photoreal) { return; }
            var s = heights.shader, T = C.UniformType, N = geoidAt(pose.lon, pose.lat), uniforms = {}; // Google's city stands on the ellipsoid, heights count from the sea
            if (!s) {
                ['u_low', 'u_high', 'u_strength', 'u_eye', 'u_round'].forEach(function (k) { uniforms[k] = { type: T.FLOAT, value: 0 }; });
                ['u_up', 'u_ground', 'u_eyeUp', 'u_m0', 'u_m1', 'u_m2'].forEach(function (k) { uniforms[k] = { type: T.VEC3, value: new C.Cartesian3() }; });
                drawn.forEach(function (d, i) { uniforms['u_t' + i] = { type: T.SAMPLER_2D, value: d.picture }; });
                s = heights.shader = new C.CustomShader({ fragmentShaderText: HEIGHT_SHADER, uniforms: uniforms });
                scene.preRender.addEventListener(shadeEye);
            } else { drawn.forEach(function (d, i) { s.setUniform('u_t' + i, d.picture); }); }
            heights.maps = maps; heights.low = r.low; heights.high = r.high;
            s.setUniform('u_low', r.low + N); s.setUniform('u_high', r.high + N); s.setUniform('u_strength', heights.strength); shadeEye();
            if (googleTiles.customShader !== s) { googleTiles.customShader = s; }
            if (!creditsAdded && !heights.credited) { heights.credited = true; credit('Elevation: Mapzen, AWS Terrain Tiles'); }
            document.dispatchEvent(new CustomEvent('Open_Earth_Heights', { detail: { low: Math.round(r.low), high: Math.round(r.high) } })); scene.requestRender();
            if (drawn.some(function (d) { return d.missing; })) { setTimeout(function () { if (run === heights.run) { heights.maps = null; heights.seen = ''; } }, 6000); } // some did not load: try again
        });
    };
    var swapHeights = function () { // the map changed between Scan city and Google 3D
        if (googleTiles && googleTiles.customShader && !(heights.on && photoreal)) { googleTiles.customShader = undefined; }
        if (photoreal && heights.layer) { heights.old.push(heights.layer); heights.layer = null; clearHeights(); }
        heights.seen = ''; heights.run++; if (heights.on) { measureHeights(); }
    };
    var measureHeights = function () { // when the camera has stopped somewhere new
        if (!heights.on || !box.clientWidth || performance.now() - movedAt < 350) { return; }
        var seen = [pose.lon.toFixed(7), pose.lat.toFixed(7), Math.round(pose.h), pose.heading.toFixed(3), pose.pitch.toFixed(3), box.clientWidth, box.clientHeight].join();
        if (seen === heights.seen) { return; }
        heights.seen = seen;
        var run = ++heights.run;
        heightRange().then(function (r) {
            if (run !== heights.run || !heights.on) { return; }
            if (!r) { setTimeout(function () { if (run === heights.run) { heights.seen = ''; } }, 3000); return; } // offline: try again
            var span = Math.max(r.high - r.low, heights.high - heights.low) * 0.08;
            var moved = Math.abs(r.low - heights.low) > span || Math.abs(r.high - heights.high) > span;
            if (!photoreal) { if (!heights.layer || moved) { paintHeights(r); } return; }
            var maps = heightMaps(r); if (!moved) { r.low = heights.low; r.high = heights.high; } // the same shades on new ground
            if (moved || !googleTiles.customShader || !heights.maps || mapsKey(maps) !== mapsKey(heights.maps)) { shadeGoogle(r, maps, run); }
        });
    };
    var showHeights = function (on) {
        if (on === heights.on) { return; }
        heights.on = on; heights.seen = ''; heights.run++;
        clearInterval(heights.timer);
        if (on) {
            heights.timer = setInterval(measureHeights, 250);
            measureHeights();
        } else {
            if (googleTiles) { googleTiles.customShader = undefined; }
            if (heights.layer) { heights.old.push(heights.layer); heights.layer = null; }
            clearHeights();
        }
    };

    // =====================================================================
    //  START
    // =====================================================================
    var loadLibrary = function () {
        if (window.Cesium) { return Promise.resolve(); }
        return new Promise(function (done, failed) {
            window.CESIUM_BASE_URL = CESIUM_URL;
            var css = document.createElement('link');
            css.rel = 'stylesheet'; css.href = CESIUM_URL + 'Widgets/CesiumWidget/CesiumWidget.css';
            document.head.appendChild(css);
            var js = document.createElement('script');
            js.src = CESIUM_URL + 'Cesium.js'; js.onload = done;
            js.onerror = function () { js.remove(); failed(new Error('engine')); };
            document.head.appendChild(js);
        });
    };
    var credit = function (html) { widget.creditDisplay.addStaticCredit(new C.Credit(html, true)); };
    var creditsAdded = false;
    var openData = function () { // free open data
        scene.globe.show = true; city.show = true;
        win.querySelector('.Open_Earth_Credits_Button').hidden = false;
        credits.classList.add('Open_Earth_Credits_Folded');
        if (creditsAdded) { return; }
        creditsAdded = true;
        credit('Imagery &copy; Esri, Maxar, Earthstar Geographics');
        credit('Elevation: Mapzen, AWS Terrain Tiles');
        credit('Buildings: Overture Maps Foundation, Microsoft, Google');
        credit('Trees: Canopy Height Map v2, Meta and World Resources Institute (CC BY 4.0)');
    };
    // Google's city is the one to look at. The scan city is open data: the one to measure, edit and use with AI
    var showGoogle = function (on) {
        photoreal = on ? googleTiles : null;
        if (on && MOBILE) { // the scan city's buildings and trees give their memory back; they are made again when it is shown
            Array.from(cells.entries()).forEach(function (c) { dropCell(c[0], c[1]); });
            buildQueue = [];
            groves.forEach(function (s, key) { if (s.grove) { city.remove(s.grove); } groves.delete(key); });
        }
        if (googleTiles) { googleTiles.show = on; }
        scene.globe.show = !on; city.show = !on;
        if (osmTiles) { osmTiles.show = !on && city.buildings !== false; }
        ownTiles.forEach(function (t) { if (t.tileset) { t.tileset.show = !on; } });
        win.querySelector('.Open_Earth_Credits_Button').hidden = on;
        credits.classList.toggle('Open_Earth_Credits_Folded', !on); // Google's credits have to stay in view
        if (!on) { openData(); }
        cityWanted = true; labelsFor = -1; viewChanged(); swapHeights(); scene.requestRender();
        document.dispatchEvent(new CustomEvent('Open_Earth_View', { detail: { google: on, hasGoogle: !!googleTiles } }));
    };
    var startPhotoreal = function () { // Google's textured 3D tiles
        googleLoading = true;
        var tell = function () { document.dispatchEvent(new CustomEvent('Open_Earth_View', { detail: { google: !!photoreal, hasGoogle: !!googleTiles } })); };
        if (!GOOGLE_MAPS_KEY && CESIUM_ION_TOKEN) { C.Ion.defaultAccessToken = CESIUM_ION_TOKEN; }
        // Cesium's own limits (up to 2.5 GB of city in memory) are made for PCs: a tablet chokes on them
        var options = tileOptions();
        options.enableCollision = true; options.showCreditsOnScreen = true; options.maximumScreenSpaceError = cityDetail();
        if (MOBILE && !LITE) { options.cacheBytes = 256 * 1048576; options.maximumCacheOverflowBytes = 128 * 1048576; }
        var go = GOOGLE_MAPS_KEY ? C.createGooglePhotorealistic3DTileset({ key: GOOGLE_MAPS_KEY, onlyUsingWithGoogleGeocoder: true }, options)
            : C.Cesium3DTileset.fromIonAssetId(2275207, options);
        return go.then(function (tileset) {
            googleTiles = scene.primitives.add(tileset); clipTiles(tileset);
            googleTiles.maximumScreenSpaceError = cityDetail();
            googleLoading = false;
            showGoogle(wantGoogle); // Scan city may have been chosen while it was loading
        }).catch(function (error) { googleLoading = false; tell(); throw error; });
    };
    // =====================================================================
    //  OGC 3D TILES: Cesium OSM Buildings (every building on Earth) and your own scans (drone, lidar)
    // =====================================================================
    // Open Earth's ground is sea-level height (Mapzen); 3D Tiles are placed on the ellipsoid, so they are moved by the geoid height
    var geoid = null;
    var geoidAt = function (lon, lat) { // radians in, metres out
        if (!geoid) { var t = atob(window.OPEN_EARTH_GEOID || ''); if (!t) { return 0; } geoid = new Int8Array(t.length); for (var k = 0; k < t.length; k++) { geoid[k] = t.charCodeAt(k) << 24 >> 24; } }
        var x = clamp(lon / RAD + 180, 0, 359.999), y = clamp(lat / RAD + 90, 0, 179.999), i = x | 0, j = y | 0, fx = x - i, fy = y - j, a = j * 361 + i;
        return (geoid[a] * (1 - fx) + geoid[a + 1] * fx) * (1 - fy) + (geoid[a + 361] * (1 - fx) + geoid[a + 362] * fx) * fy;
    };
    var osmTiles = null, ownTiles = [], tilesShift = null, tilesShiftAt = { lon: 9, lat: 9 };
    var TILES_NAME = 'Open_Earth_3D_Tiles';
    var tileOptions = function () {
        return { maximumScreenSpaceError: LITE ? 24 : MOBILE ? 16 : 12, cacheBytes: (LITE ? 64 : MOBILE ? 160 : 512) * 1048576, maximumCacheOverflowBytes: (LITE ? 32 : MOBILE ? 64 : 256) * 1048576, showCreditsOnScreen: false };
    };
    var shiftTiles = function (force) {
        if (!osmTiles && !ownTiles.length) { return; }
        if (!force && Math.abs(pose.lon - tilesShiftAt.lon) < 0.002 && Math.abs(pose.lat - tilesShiftAt.lat) < 0.002) { return; }
        tilesShiftAt = { lon: pose.lon, lat: pose.lat };
        var up = C.Cartesian3.normalize(C.Cartesian3.fromRadians(pose.lon, pose.lat, 0), new C.Cartesian3());
        tilesShift = C.Matrix4.fromTranslation(C.Cartesian3.multiplyByScalar(up, -geoidAt(pose.lon, pose.lat), new C.Cartesian3()));
        // a fixed afternoon sun for 3D Tiles (the real clock would make them dark at night), from the south-west like the gray buildings
        var east = C.Cartesian3.normalize(C.Cartesian3.cross(C.Cartesian3.UNIT_Z, up, new C.Cartesian3()), new C.Cartesian3()), north = C.Cartesian3.cross(up, east, new C.Cartesian3());
        var toSun = C.Cartesian3.add(C.Cartesian3.multiplyByScalar(up, 0.72, new C.Cartesian3()), C.Cartesian3.add(C.Cartesian3.multiplyByScalar(east, -0.45, new C.Cartesian3()), C.Cartesian3.multiplyByScalar(north, -0.53, new C.Cartesian3()), new C.Cartesian3()), new C.Cartesian3());
        scene.light = new C.DirectionalLight({ direction: C.Cartesian3.normalize(C.Cartesian3.negate(toSun, toSun), toSun), intensity: 2.2 });
        if (osmTiles) { osmTiles.modelMatrix = tilesShift; }
        ownTiles.forEach(function (t) { if (t.tileset) { t.tileset.modelMatrix = tilesShift; } });
    };
    var startOsm = function () {
        if (osmTiles || !CESIUM_ION_TOKEN || !GRAY) { return Promise.resolve(); }
        C.Ion.defaultAccessToken = CESIUM_ION_TOKEN;
        return C.Cesium3DTileset.fromIonAssetId(96188, tileOptions()).then(function (tileset) {
            tileset.style = new C.Cesium3DTileStyle({ color: 'color("#d4d6da")' });
            tileset.show = !photoreal && city.buildings !== false;
            osmTiles = scene.primitives.add(tileset); clipTiles(tileset);
            shiftTiles(true); cityWanted = true; scene.requestRender();
            document.dispatchEvent(new CustomEvent('Open_Earth_View', { detail: { google: !!photoreal, hasGoogle: !!googleTiles } }));
        }, function (error) { console.warn('Open Earth: 3D Tiles buildings', error); showMessage('3D Tiles buildings did not load - check the Cesium ion token. Showing gray map buildings', 7000); });
    };
    var stopOsm = function () { if (osmTiles) { scene.primitives.remove(osmTiles); osmTiles = null; cityWanted = true; scene.requestRender(); } };
    // your own 3D Tiles: a tileset.json link (from Pix4D, RealityCapture, OpenDroneMap...) or a Cesium ion asset number
    var savedTiles = function () { try { return JSON.parse(localStorage.getItem(TILES_NAME) || '[]'); } catch (e) { return []; } };
    var keepTiles = function () { try { localStorage.setItem(TILES_NAME, JSON.stringify(ownTiles.map(function (t) { return { name: t.name, url: t.url }; }))); } catch (e) { /* storage is off */ } };
    var loadOwn = function (t) {
        var go = /^\d+$/.test(t.url) ? C.Cesium3DTileset.fromIonAssetId(+t.url, tileOptions()) : C.Cesium3DTileset.fromUrl(t.url, tileOptions());
        return go.then(function (tileset) {
            t.tileset = scene.primitives.add(tileset); t.failed = false; clipTiles(tileset);
            if (tilesShift) { tileset.modelMatrix = tilesShift; } else { shiftTiles(true); }
            scene.requestRender(); return t;
        }, function (error) { t.failed = true; console.warn('Open Earth: 3D Tiles', t.url, error); throw error; });
    };
    var flyToTiles = function (t) {
        if (!t.tileset) { return; }
        var s = t.tileset.boundingSphere, c = C.Cartographic.fromCartesian(s.center), r = Math.max(s.radius, 60);
        var dLat = r / R, dLon = r / R / Math.cos(c.latitude);
        flyToArea(c.longitude - dLon, c.latitude - dLat, c.longitude + dLon, c.latitude + dLat);
    };
    var startEarth = function () {
        C = window.Cesium;
        C.Ion.defaultAccessToken = CESIUM_ION_TOKEN || '';
        C.RequestScheduler.requestsByServer['server.arcgisonline.com:443'] = 18;
        widget = new C.CesiumWidget(box, {
            baseLayer: new C.ImageryLayer(new C.UrlTemplateImageryProvider({ url: PHOTO_URL, maximumLevel: 20 }), { brightness: 1.1, gamma: 1.15, saturation: 1.1 }),
            terrainProvider: new C.CustomHeightmapTerrainProvider({ width: GRID, height: GRID, tilingScheme: new C.GeographicTilingScheme(), callback: terrainTile }),
            creditContainer: credits, creditViewport: box, requestRenderMode: true, maximumRenderTimeChange: Infinity, scene3DOnly: true, orderIndependentTranslucency: false, msaaSamples: MSAA, showRenderLoopErrors: false
        });
        scene = widget.scene; camera = scene.camera;
        // Cesium's own mouse and touch controls stay off for good: Open Earth has its own. enableInputs alone is not enough, because
        // Cesium turns it back on after every flight (Go there, search). Then both moved the camera, and Cesium's glide kept the Earth spinning.
        var theirs = scene.screenSpaceCameraController;
        ['enableTranslate', 'enableZoom', 'enableRotate', 'enableTilt', 'enableLook', 'enableCollisionDetection'].forEach(function (name) { theirs[name] = false; });
        Object.defineProperty(theirs, 'enableInputs', { get: function () { return false; }, set: function () { /* stays off */ } });
        scene.globe.depthTestAgainstTerrain = true;
        scene.globe.baseColor = C.Color.fromCssColorString('#0b1a2c');
        scene.globe.tileCacheSize = LITE ? 80 : MOBILE ? 150 : 300;
        if (LITE) { widget.resolutionScale = SIZES[0]; scene.globe.maximumScreenSpaceError = 3; }
        // if the graphics chip gives up (out of memory), restart in lite graphics instead of showing a dead picture
        widget.canvas.addEventListener('webglcontextlost', function (e) {
            e.preventDefault();
            graphicsLost = LITE; // even lite graphics could not show this view: the next start opens from space
            try { if (LITE) { localStorage.setItem('Open_Earth_Last_View_Try', 2); } localStorage.setItem('Open_Earth_Graphics', 'lite'); sessionStorage.setItem('Open_Earth_Restarted', '1'); } catch (x) { /* storage is off */ }
            location.reload();
        });
        camera.frustum.near = 0.5;
        if (MOBILE) { scene.sunBloom = false; } // the glow around the sun costs a few extra full-screen passes
        widget.canvas.style.outline = 'none';
        // when the ground has finished loading, names and buildings are put on it again
        scene.globe.tileLoadProgressEvent.addEventListener(function (left) { if (!left) { cityWanted = true; labelsFor = -1; } });
        bordersLayer = scene.imageryLayers.addImageryProvider(new Borders());
        // a small painted world under the photos, so the poles are not empty
        C.TileMapServiceImageryProvider.fromUrl(CESIUM_URL + 'Assets/Textures/NaturalEarthII').then(function (world) { scene.imageryLayers.addImageryProvider(world, 0); scene.requestRender(); }, function () { });
        city = scene.primitives.add(new City());
        names = scene.primitives.add(new C.BillboardCollection({ scene: scene }));
        credit('&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, OpenFreeMap, OpenMapTiles');
        scene.renderError.addEventListener(function (s, error) { showMessage('The 3D Earth stopped: ' + (error && error.message || error)); });
        pose.h = spaceRange() - R;
        restoreView();
        ready = true;
        apply();
        run();
        var first = wantGoogle && (GOOGLE_MAPS_KEY || CESIUM_ION_TOKEN) ? startPhotoreal().then(hideMessage, function () {
            openData(); showMessage('Google 3D did not load. Showing Scan city', 8000);
        }) : Promise.resolve().then(function () { openData(); hideMessage(); });
        first.then(startOsm);
        savedTiles().forEach(function (t) { ownTiles.push(t); loadOwn(t).catch(function () { }); });
        first.then(function () { scene.requestRender(); viewChanged(); whenReady.splice(0).forEach(function (fn) { fn(); }); });
        window.Sozin_Open_Earth = { scene: scene, pose: pose, apply: apply, flyTo: flyTo, cells: cells, tiles: tiles, groves: groves,
            tools: { // for fields.js and clear.js
                scene: scene, box: box, pose: pose, photoTile: photoTile, mapTile: mapTile, say: showMessage, hush: hideMessage,
                above: function () { return pose.h - (surfaceHeight(pose.lon, pose.lat) || 0); }, isGoogle: function () { return !!photoreal; },
                groundUnder: groundUnder, groundHeight: function (lon, lat) { return photoreal ? softGround(lon, lat) : scene.globe.getHeight(new C.Cartographic(lon, lat)); },
                seaHeight: function (lon, lat) { var h = photoreal ? softGround(lon, lat) : scene.globe.getHeight(new C.Cartographic(lon, lat)); return h === undefined ? undefined : photoreal ? h - geoidAt(lon, lat) : h; }, // above the sea, for area-info.js
                // for clear.js
                photo: scene.imageryLayers.get(0), footprints: footprints, redraw: redrawGround, gone: gone,
                cityHeight: function (lon, lat) { try { return photoreal ? photoreal.getHeight(new C.Cartographic(lon, lat), scene) : undefined; } catch (e) { return undefined; } },
                clip: function (rings) { clipRings = rings; [googleTiles, osmTiles].concat(ownTiles.map(function (t) { return t.tileset; })).forEach(clipTiles); scene.requestRender(); }
            } };
        document.dispatchEvent(new CustomEvent('Open_Earth_Ready'));
    };
    var ensureEarth = function (then) {
        if (ready) { if (then) { then(); } return; }
        if (then) { whenReady.push(then); }
        if (starting || !box.clientWidth || !box.clientHeight) { return; }
        starting = true;
        showMessage('Loading Earth...');
        loadLibrary().then(startEarth).catch(function (error) {
            console.error('Open Earth:', error);
            starting = false; ready = false;
            showMessage(error.message === 'engine' ? 'The 3D engine could not be downloaded - check the internet connection' : 'The 3D Earth needs WebGL, which this browser has turned off');
        });
    };
    // the tab is display:none until it is shown, so the Earth starts (and pauses) when the box gets (or loses) its size
    new ResizeObserver(function () {
        var visible = box.clientWidth > 0 && box.clientHeight > 0;
        if (widget) { widget.useDefaultRenderLoop = visible; }
        if (!visible) { keys = {}; return; }
        if (ready) { widget.resize(); scene.requestRender(); viewChanged(); run(); } else { ensureEarth(); }
    }).observe(box);
    listen();

    // =====================================================================
    //  BUTTONS AND SEARCH
    // =====================================================================
    var goToSpace = function () { flyTo(pose.lon, pose.lat, spaceRange() - R, 0, -PI / 2, 2.5, 0); };
    var tiltButton = win.querySelector('.Open_Earth_Tilt_Button');
    var button = function (name, fn) { win.querySelector('.Open_Earth_' + name).addEventListener('click', function () { if (ready) { fn(); } this.blur(); }); };
    button('Zoom_In_Button', function () { var m = middle(); addZoom(0.8, m.x, m.y); });
    button('Zoom_Out_Button', function () { var m = middle(); addZoom(-0.8, m.x, m.y); });
    // compass: first press points north, a second press also looks straight down
    var flat3d = function () { turnSmoothly(null, pose.pitch > -80 * RAD ? -PI / 2 : -35 * RAD, 900); };
    button('Tilt_Button', flat3d);
    button('Compass_Button', function () { var h = C.Math.negativePiToPi(pose.heading); turnSmoothly(0, Math.abs(h) > 0.02 ? null : -PI / 2); });
    button('Help_Button', function () { help.hidden = !help.hidden; });
    button('Credits_Button', function () { credits.classList.toggle('Open_Earth_Credits_Folded'); });
    button('Locate_Button', function () { locate(); });

    // ---- "Google 3D" box: paste a key, or go back to the free data ----
    var keyBox = win.querySelector('.Open_Earth_Key') || document.createElement('div'), keyInput = keyBox.querySelector('input') || document.createElement('input');
    var keyButton = win.querySelector('.Open_Earth_Key_Button');
    keyButton.addEventListener('click', function () { keyBox.hidden = !keyBox.hidden; this.blur(); if (!keyBox.hidden) { keyInput.focus(); } });
    var setKey = function (key) {
        try { if (key) { localStorage.setItem(KEY_NAME, key); } else { localStorage.removeItem(KEY_NAME); } } catch (e) { showMessage('This browser does not allow saving the key', 5000); return; }
        GOOGLE_MAPS_KEY = /^AIza/.test(key) ? key : ''; CESIUM_ION_TOKEN = key && !GOOGLE_MAPS_KEY ? key : '';
        keyBox.hidden = true; keyInput.value = '';
        if (!ready) { return; }
        if (googleTiles) { scene.primitives.remove(googleTiles); googleTiles = photoreal = null; heights.seen = ''; }
        if (!key) { stopOsm(); openData(); cityWanted = true; viewChanged(); showMessage('Showing the free open data', 3000); return; }
        if (!GOOGLE_MAPS_KEY) { stopOsm(); showMessage('Loading 3D Tiles buildings...'); startOsm().then(function () { hideMessage(); viewChanged(); }); return; }
        showMessage('Loading Google 3D...');
        startPhotoreal().then(function () { hideMessage(); viewChanged(); scene.requestRender(); }, function (error) {
            console.warn('Open Earth: Google 3D', error); openData(); cityWanted = true; viewChanged(); showMessage('That key did not work - still showing the free open data', 7000);
        });
    };
    keyInput.addEventListener('keydown', function (e) { if (e.key === 'Enter' && keyInput.value.trim()) { setKey(keyInput.value.trim()); } });
    if (keyBox.querySelector('.Open_Earth_Key_Use')) keyBox.querySelector('.Open_Earth_Key_Use').addEventListener('click', function () { if (keyInput.value.trim()) { setKey(keyInput.value.trim()); } });
    if (keyBox.querySelector('.Open_Earth_Key_Clear')) keyBox.querySelector('.Open_Earth_Key_Clear').addEventListener('click', function () { setKey(''); });

    var dot2 = null;
    var locate = function () {
        if (!navigator.geolocation) { showMessage('Location is not available in this browser', 4000); return; }
        showMessage('Finding your location...');
        var mine = ++trip;
        navigator.geolocation.getCurrentPosition(function (position) {
            hideMessage();
            var moved = mine !== trip; // you moved the Earth while the location was being found: only mark it
            var lon = position.coords.longitude * RAD, lat = position.coords.latitude * RAD;
            groundAt(lon, lat).then(function (g) {
                dot2 = dot2 || scene.primitives.add(new C.PointPrimitiveCollection());
                dot2.removeAll();
                dot2.add({ position: C.Cartesian3.fromRadians(lon, lat, g + 2), pixelSize: 11, color: C.Color.fromCssColorString('#2f80ff'), outlineColor: C.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Infinity });
                if (moved || mine !== trip) { showMessage('Your location is marked. Press the location button again to go there', 4000); return; }
                flyTo(lon, lat, 900, 0, -PI / 2, 4, g);
            });
        }, function () {
            showMessage('Location not available - allow location access for this page', 4000);
        }, { enableHighAccuracy: true, timeout: 10000 });
    };

    // type a place (or "latitude, longitude") and press Enter to fly there
    var flyToArea = function (west, south, east, north) {
        if (east < west) { east += 2 * PI; }
        var lon = (west + east) / 2, lat = (south + north) / 2;
        var tall = (north - south) * R, wide = (east - west) * R * Math.cos(lat) * box.clientHeight / box.clientWidth;
        var range = clamp(Math.max(tall, wide) * 1.15 / (2 * Math.tan(camera.frustum.fovy / 2)), 700, 2e7);
        // cities and smaller places are shown in 3D, countries from above
        flyOver(lon, lat, range, 4.5);
    };
    var flyToSearch = function (text) { // gives back whether the place was found
        var n = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/);
        if (n && Math.abs(+n[1]) <= 90 && Math.abs(+n[2]) <= 180) {
            var spot = ++trip;
            return groundAt(+n[2] * RAD, +n[1] * RAD).then(function (g) { if (spot === trip) { flyTo(+n[2] * RAD, +n[1] * RAD, 1200, 0, -PI / 2, 4.5, g); } return true; });
        }
        showMessage('Searching...');
        var mine = ++trip;
        var none = function () { showMessage('No place found for "' + text + '"', 4000); return false; };
        var failed = function () { showMessage('Search is not available right now', 4000); return false; };
        if (photoreal) { // Google's 3D may only be used together with Google's own search
            var finder = GOOGLE_MAPS_KEY ? new C.GoogleGeocoderService({ key: GOOGLE_MAPS_KEY }) : new C.IonGeocoderService({ scene: scene, accessToken: CESIUM_ION_TOKEN, geocodeProviderType: C.IonGeocodeProviderType.GOOGLE });
            return finder.geocode(text).then(function (list) {
                if (!list || !list.length) { return none(); }
                hideMessage();
                if (mine !== trip) { return true; }
                var to = list[0].destination;
                if (to instanceof C.Rectangle) { flyToArea(to.west, to.south, to.east, to.north); }
                else { var c = C.Cartographic.fromCartesian(to); flyToArea(c.longitude, c.latitude, c.longitude, c.latitude); }
                return true;
            }).catch(failed);
        }
        return fetch('https://photon.komoot.io/api/?limit=5&lang=en&q=' + encodeURIComponent(text)).then(function (r) { return r.json(); }).then(function (result) {
            var hit = result.features && result.features[0];
            if (!hit) { return none(); }
            hideMessage();
            if (mine !== trip) { return true; }
            var e = hit.properties.extent, c = hit.geometry.coordinates; // extent: west, north, east, south
            if (e) { flyToArea(e[0] * RAD, e[3] * RAD, e[2] * RAD, e[1] * RAD); } else { flyToArea(c[0] * RAD, c[1] * RAD, c[0] * RAD, c[1] * RAD); }
            return true;
        }).catch(failed);
    };
    searchInput.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') { return; }
        var text = searchInput.value.trim();
        if (!text) { return; }
        searchInput.blur();
        if (!win.querySelector('.Open_Earth_Tab_World').classList.contains('Open_Earth_Tab_Active')) { win.querySelector('.Open_Earth_Nav_Button[aria-label="World"]').click(); }
        // wait one frame so the tab has a size before the Earth starts
        requestAnimationFrame(function () { ensureEarth(function () { flyToSearch(text); }); });
    });

    // =====================================================================
    //  APP API: what the tablet app's panels, command bar and status bar use
    // =====================================================================
    var when = function (fn) { return function () { var a = arguments; ensureEarth(function () { fn.apply(null, a); }); }; };
    var leaving = false; // lookAt is still finding out how high the ground is
    window.Open_Earth_App = {
        isReady: function () { return ready; },
        search: when(function (text) { flyToSearch(text); }),
        // for the AI (ai-tools.js): search, and say whether the place was found; look at a place from a side; is the camera under way
        find: function (text) { return new Promise(function (done) { ensureEarth(function () { flyToSearch(text).then(done); }); }); },
        lookAt: when(function (lon, lat, range, heading, tilt) {
            var mine = ++trip; leaving = true;
            var to = function (g) { leaving = false; if (mine !== trip) { return; } flyTo(lon * RAD, lat * RAD, range, heading * RAD, -clamp(tilt, 8, 90) * RAD, 3, g); }, soft = photoreal ? softGround(lon * RAD, lat * RAD) : undefined;
            if (soft !== undefined) { to(soft); } else { groundAt(lon * RAD, lat * RAD).then(to); }
        }),
        flying: function () { return leaving || !!flying; },
        locate: when(function () { locate(); }),
        space: when(function () { goToSpace(); }),
        north: when(function () { turnSmoothly(0, null); }),
        down: when(function () { turnSmoothly(null, -PI / 2); }),
        flat3d: when(function () { flat3d(); }),
        zoom: when(function (step) { var m = middle(); addZoom(step, m.x, m.y); }),
        // the camera as plain numbers (degrees, metres) to save a view, and going back to it
        view: function () { return { lon: pose.lon / RAD, lat: pose.lat / RAD, h: pose.h, heading: pose.heading / RAD, pitch: pose.pitch / RAD }; },
        goToView: when(function (v) { Object.assign(pose, { lon: v.lon * RAD, lat: v.lat * RAD, h: v.h, heading: v.heading * RAD, pitch: v.pitch * RAD }); apply(); viewChanged(); }),
        flyToPoint: when(function (lon, lat, range) { goThere(lon * RAD, lat * RAD, range || 1200); }),
        flyToBox: when(function (w, s, e, n) { flyToArea(w * RAD, s * RAD, e * RAD, n * RAD); }),
        // layers: buildings, trees, labels, borders, heights
        layer: function (name, on) {
            if (!ready) { return; }
            if (name === 'buildings') { city.buildings = on; if (osmTiles) { osmTiles.show = on && !photoreal; } }
            if (name === 'trees') { city.trees = on; }
            if (name === 'labels') { names.show = on; }
            if (name === 'borders' && bordersLayer) { bordersLayer.show = on; }
            if (name === 'heights') { showHeights(on); }
            scene.requestRender();
        },
        heightsStrength: function (v) { // 0 to 1: how much of the photo the height map covers
            heights.strength = clamp(v, 0, 1);
            if (heights.shader) { heights.shader.setUniform('u_strength', heights.strength); scene.requestRender(); }
            if (heights.layer) { heights.layer.alpha = heights.strength; heights.old.forEach(function (l) { l.alpha = heights.strength; }); scene.requestRender(); }
        },
        google: function (on) {
            if (!ready) { return; }
            chooseCity(on);
            if (googleTiles) { showGoogle(on); return; }
            if (!on || googleLoading) { document.dispatchEvent(new CustomEvent('Open_Earth_View', { detail: { google: false, hasGoogle: false } })); return; }
            if (on && (GOOGLE_MAPS_KEY || CESIUM_ION_TOKEN)) { showMessage('Loading Google 3D...'); startPhotoreal().then(hideMessage, function () { showMessage('Google 3D did not load with this token', 6000); }); }
        },
        googleComing: function () { return googleLoading && wantGoogle; }, // on its way, not showing yet
        canGoogle: function () { return !!(googleTiles || GOOGLE_MAPS_KEY || CESIUM_ION_TOKEN); },
        tiles3d: function () { return !!osmTiles; },
        // your own 3D Tiles scans
        tilesList: function () { return ownTiles.map(function (t, i) { return { i: i, name: t.name, url: t.url, ready: !!t.tileset, failed: !!t.failed }; }); },
        addTiles: function (url, name) {
            if (!ready || !url) { return Promise.reject(new Error('not ready')); }
            var t = { name: name || (/^\d+$/.test(url) ? 'Cesium ion asset ' + url : decodeURIComponent(url.split('?')[0].replace(/\/(tileset\.json)?$/i, '').split('/').pop() || 'Scan')), url: url };
            return loadOwn(t).then(function () { ownTiles.push(t); keepTiles(); flyToTiles(t); return t; });
        },
        flyToTiles: function (i) { if (ownTiles[i]) { flyToTiles(ownTiles[i]); } },
        removeTiles: function (i) { var t = ownTiles[i]; if (!t) { return; } if (t.tileset) { scene.primitives.remove(t.tileset); } ownTiles.splice(i, 1); keepTiles(); scene.requestRender(); },
        hasGoogle: function () { return !!googleTiles; },
        isGoogle: function () { return !!photoreal; },
        fps: function () { return rate.fps; }, // frames per second while moving, 0 when the Earth stands still
        setKey: function (key) { setKey(key || ''); },
        hasKey: function () { return !!(GOOGLE_MAPS_KEY || CESIUM_ION_TOKEN); },
        // graphics: 'full' or 'lite' (less memory); takes effect after the app restarts
        // building look: 'gray' or 'detailed'; takes effect after the app restarts
        buildings: function (mode) {
            if (mode === undefined) { return GRAY ? 'gray' : 'detailed'; }
            try { localStorage.setItem('Open_Earth_Buildings', mode); } catch (e) { /* storage is off */ }
            location.reload();
        },
        graphics: function (mode) {
            if (mode === undefined) { return LITE ? 'lite' : 'full'; }
            try { localStorage.setItem('Open_Earth_Graphics', mode); } catch (e) { /* storage is off */ }
            location.reload();
        },
        scans: function () { return fetch(SCAN_FOLDER + 'index.json').then(function (r) { return r.json(); }).then(function (j) { return j.scans; }); }
    };
})();
