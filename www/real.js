/* Open Earth - what makes AI builds look real (build.js uses it): photo materials, window glass that reflects a street, real trees, 3D models and soft shadows.
   Materials, trees and models come from Poly Haven and ambientCG (public domain, CC0); the cars are the "Car Concept" by Eric Chadwick, Darmstadt Graphics Group (CC BY 4.0).
   Files: materials/NAME.webp is the photo, NAME_n.webp its bumps. trees/NAME.webp holds one real tree seen from 49 sides; the map shows the side that fits. props/NAME.glb are 3D models. */
(function () {
    'use strict';
    // size: metres one photo covers. avg: its average color. paint: 1 when the photo is gray, so it can have any color. rough: 0 is a mirror
    var MATERIALS = {
        brick_red: { size: 2.7, avg: [0.37, 0.244, 0.198], rough: 0.8, paint: 0, use: 'wall' },
        brick_brown: { size: 1.2, avg: [0.529, 0.425, 0.337], rough: 0.82, paint: 0, use: 'wall' },
        brick_dark: { size: 1.6, avg: [0.268, 0.207, 0.186], rough: 0.79, paint: 0, use: 'wall' },
        brick_tan: { size: 1.5, avg: [0.588, 0.488, 0.401], rough: 0.7, paint: 0, use: 'wall' },
        brick_painted: { size: 1.4, avg: [0.62, 0.62, 0.62], rough: 0.93, paint: 1, use: 'wall' },
        stone: { size: 2.2, avg: [0.307, 0.275, 0.229], rough: 0.93, paint: 0, use: 'wall' },
        sandstone: { size: 2.5, avg: [0.774, 0.647, 0.501], rough: 0.88, paint: 0, use: 'wall' },
        siding: { size: 2.1, avg: [0.62, 0.62, 0.62], rough: 0.65, paint: 1, use: 'wall' },
        boards: { size: 2.2, avg: [0.62, 0.62, 0.62], rough: 0.52, paint: 1, use: 'wall' },
        wood: { size: 1.8, avg: [0.648, 0.505, 0.337], rough: 0.72, paint: 0, use: 'wall' },
        wood_dark: { size: 1.6, avg: [0.326, 0.289, 0.246], rough: 0.66, paint: 0, use: 'wall' },
        wood_old: { size: 1.3, avg: [0.42, 0.391, 0.351], rough: 0.52, paint: 0, use: 'wall' },
        wood_slats: { size: 1.9, avg: [0.296, 0.239, 0.195], rough: 0.9, paint: 0, use: 'wall' },
        plaster: { size: 3, avg: [0.62, 0.62, 0.62], rough: 0.92, paint: 1, use: 'wall' },
        stucco: { size: 2, avg: [0.62, 0.62, 0.62], rough: 0.67, paint: 1, use: 'wall' },
        concrete: { size: 3.6, avg: [0.631, 0.62, 0.59], rough: 0.74, paint: 1, use: 'wall' },
        panels: { size: 3.6, avg: [0.62, 0.62, 0.62], rough: 0.51, paint: 1, use: 'wall' },
        tiles: { size: 1.6, avg: [0.805, 0.778, 0.713], rough: 0.24, paint: 0, use: 'wall' },
        metal: { size: 3, avg: [0.62, 0.62, 0.62], rough: 0.28, paint: 1, use: 'metal' },
        metal_ribbed: { size: 2.4, avg: [0.62, 0.62, 0.62], rough: 0.45, paint: 1, use: 'metal' },
        louvers: { size: 1.6, avg: [0.62, 0.62, 0.62], rough: 0.63, paint: 1, use: 'metal' },
        shingles: { size: 3.2, avg: [0.341, 0.336, 0.322], rough: 0.86, paint: 0, use: 'roof' },
        slate: { size: 2.6, avg: [0.47, 0.477, 0.47], rough: 0.57, paint: 0, use: 'roof' },
        clay_tiles: { size: 2.2, avg: [0.527, 0.326, 0.214], rough: 0.92, paint: 0, use: 'roof' },
        membrane: { size: 4, avg: [0.62, 0.62, 0.62], rough: 0.54, paint: 1, use: 'roof' },
        asphalt: { size: 4, avg: [0.279, 0.277, 0.26], rough: 0.67, paint: 0, use: 'ground' },
        sidewalk: { size: 2.8, avg: [0.639, 0.616, 0.587], rough: 0.86, paint: 1, use: 'ground' },
        pavers: { size: 1.9, avg: [0.405, 0.369, 0.325], rough: 0.89, paint: 0, use: 'ground' },
        brick_pavers: { size: 2.4, avg: [0.455, 0.25, 0.198], rough: 0.89, paint: 0, use: 'ground' },
        gravel: { size: 2.4, avg: [0.668, 0.652, 0.609], rough: 0.47, paint: 0, use: 'ground' },
        grass: { size: 2.6, avg: [0.355, 0.414, 0.245], rough: 0.7, paint: 0, use: 'ground' },
        sand: { size: 3, avg: [0.509, 0.449, 0.359], rough: 0.96, paint: 0, use: 'ground' },
        soil: { size: 3, avg: [0.388, 0.322, 0.244], rough: 0.94, paint: 0, use: 'ground' },
        deck: { size: 2.2, avg: [0.437, 0.242, 0.131], rough: 0.44, paint: 0, use: 'ground' }
    };
    var PLAIN = { size: 1, avg: [1, 1, 1], rough: 0.8, paint: 1, use: 'plain' }; // road lines
    var WATER = { size: 1, avg: [1, 1, 1], rough: 0.05, paint: 1, use: 'water' };
    // trees: how wide the picture is and how tall the tree in it is, in metres
    var TREES = {broad: {r: 13.86, w: 24.42, h: 19.47}, round: {r: 3.12, w: 4.82, h: 5.03}, slim: {r: 2.67, w: 4.29, h: 4.56}, pine: {r: 7.19, w: 6.06, h: 14.06}, bush: {r: 1.26, w: 1.97, h: 2.34}}, SIDES = 7;
    // models: width, depth (the way it faces), height in metres
    var MODELS = { bench: [2.45, 0.67, 0.87], picnic_table: [2.24, 3.02, 0.75], table_chairs: [0.74, 1.72, 0.86], street_lamp: [0.7, 0.39, 3.87], trash_can: [0.78, 0.55, 0.91], planter: [1.46, 0.66, 0.68], boulder: [1.27, 1.83, 1], potted_plant: [0.91, 0.85, 1.09], fire_pit: [1.45, 1.43, 0.39],
        car_red: [2, 4.36, 1.15], car_white: [2, 4.36, 1.15], car_black: [2, 4.36, 1.15], car_silver: [2, 4.36, 1.15], car_blue: [2, 4.36, 1.15], covered_car: [1.79, 4.38, 1.41] };
    var SUN = [-0.45, -0.53, 0.72]; // where the fixed afternoon sun stands (open-earth.js): east, north, up
    var O = null, C = null, pictures = {}, looks = {}, sprites = {}, one = {};
    var start = function () { O = window.Sozin_Open_Earth.tools; C = window.Cesium; };
    var of = function (name) { return name === 'plain' ? PLAIN : name === 'water' ? WATER : MATERIALS[name]; };

    // ================= pictures on the graphics chip: each one is loaded once, when something first needs it =================
    var dot = function (r, g, b) { var k = [r, g, b].join(); if (!one[k]) { one[k] = new C.Texture({ context: O.scene.context, source: { width: 1, height: 1, arrayBufferView: new Uint8Array([r * 255, g * 255, b * 255, 255]) } }); } return one[k]; };
    var picture = function (url, repeat, done) {
        var p = pictures[url]; if (p) { if (p.tex) { done(p.tex); } else { p.wait.push(done); } return; }
        p = pictures[url] = { wait: [done], tex: null }; var im = new Image();
        im.onload = function () {
            try {
                var W = repeat ? C.TextureWrap.REPEAT : C.TextureWrap.CLAMP_TO_EDGE, t = new C.Texture({ context: O.scene.context, source: im, flipY: false, preMultiplyAlpha: false,
                    sampler: new C.Sampler({ wrapS: W, wrapT: W, minificationFilter: C.TextureMinificationFilter.LINEAR_MIPMAP_LINEAR, magnificationFilter: C.TextureMagnificationFilter.LINEAR, maximumAnisotropy: Math.min(8, C.ContextLimits.maximumTextureFilterAnisotropy || 1) }) });
                t.generateMipmap(C.MipmapHint.NICEST); p.tex = t; p.wait.forEach(function (f) { f(t); }); p.wait = []; O.scene.requestRender();
            } catch (e) { console.warn('Open Earth: picture ' + url, e); }
        };
        im.onerror = function () { delete pictures[url]; console.warn('Open Earth: missing picture ' + url); }; im.src = url;
    };

    // ================= the look of walls, roofs and ground =================
    // pull: surfaces that lie on the ground are drawn a little closer to the eye, in their order, so the ground and each other never show through
    var VS = 'in vec3 position3DHigh;\nin vec3 position3DLow;\nin vec3 normal;\nin vec3 tint;\nin vec3 look;\nin vec3 glass;\nin vec2 st;\nin float batchId;\nout vec3 v_n;\nout vec3 v_eye;\nout vec3 v_tint;\nout vec3 v_look;\nout vec3 v_glass;\nout vec2 v_st;\n' +
        'void main() {\n vec4 p = czm_computePosition(); vec3 e = (czm_modelViewRelativeToEye * p).xyz;\n v_n = normal; v_tint = tint; v_look = look; v_glass = glass; v_st = st; v_eye = p.xyz;\n' +
        ' if (look.z < -0.5) { float l = length(e); e *= 1.0 - min(0.5, look.x * (1.0 + l / 250.0) / max(l, 1.0)); v_look.z = 0.0; }\n gl_Position = czm_projection * vec4(e, 1.0);\n}';
    // everything is worked out in map directions (v_eye points from the eye to the place, in Earth axes)
    var COMMON = 'float band(float f, float a, float b, float w) { return smoothstep(a - w, a + w, f) * (1.0 - smoothstep(b - w, b + w, f)); }\nfloat rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\n' +
        'vec3 street(vec3 r, vec3 up, vec3 east, vec3 north, float blur) { float h = clamp(dot(r, up), -1.0, 1.0); vec2 q = vec2(atan(dot(r, north), dot(r, east)) / 6.2831853 + 0.5, acos(h) / 3.14159265); vec3 c = textureLod(u_street, q, blur).rgb; return c * c; }\n';
    var FS = 'uniform sampler2D u_map;\nuniform sampler2D u_bump;\nuniform sampler2D u_street;\nuniform float u_size;\nuniform float u_rough;\nuniform float u_kind;\nuniform vec3 u_avg;\nin vec3 v_n;\nin vec3 v_eye;\nin vec3 v_tint;\nin vec3 v_look;\nin vec3 v_glass;\nin vec2 v_st;\n' + COMMON +
        'void main() {\n vec3 n = normalize(v_n), eye = normalize(v_eye); if (dot(n, eye) > 0.0) { n = -n; }\n vec3 up = normalize(czm_viewerPositionWC), east = normalize(vec3(-up.y, up.x, 0.0)), north = cross(up, east);\n' +
        ' vec2 uv = vec2(v_st.x, -v_st.y) / u_size; vec3 color = texture(u_map, uv).rgb; float rough = u_rough, glassy = 0.0;\n' +
        ' if (u_kind > 0.5 && u_kind < 1.5) { vec3 big = texture(u_map, uv * 0.137 + 0.31).rgb; color *= mix(1.0, dot(big, vec3(0.34)) / dot(u_avg, vec3(0.34)), 0.55); }\n' + // large patches, so the photo does not visibly repeat
        ' color *= v_tint;\n' +
        // bumps: the directions along the surface come from how the photo lies on it
        ' vec3 a = dFdx(v_eye), b = dFdy(v_eye); vec2 c = dFdx(uv), d = dFdy(uv); vec3 b2 = cross(b, n), a2 = cross(n, a), T = b2 * c.x + a2 * d.x, B = b2 * c.y + a2 * d.y; float inv = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));\n' +
        ' vec3 m = texture(u_bump, uv).xyz * 2.0 - 1.0; if (u_kind > 1.5) { vec2 w = v_st; m = vec3(0.012 * sin(w.x * 2.1 + sin(w.y * 1.3)) + 0.01 * sin(w.y * 4.7 + w.x), 0.012 * sin(w.y * 2.4 + sin(w.x * 1.7)) + 0.01 * sin(w.x * 5.3 - w.y), 1.0); }\n' +
        ' vec3 s = normalize(T * inv * m.x - B * inv * m.y + n * max(m.z, 0.15));\n' +
        ' if (v_look.z > 0.5) {\n' + // windows: look.x counts them along the wall, look.y counts floors, look.z is the style
        '  vec2 f = fract(v_look.xy), w = max(fwidth(v_look.xy), vec2(0.0005)), id = floor(v_look.xy); vec4 r = v_look.z < 1.5 ? vec4(0.24, 0.76, 0.28, 0.78) : v_look.z < 2.5 ? vec4(-1.0, 2.0, 0.34, 0.8) : v_look.z < 3.5 ? vec4(0.02, 0.98, 0.02, 0.97) : vec4(0.05, 0.95, 0.06, 0.82);\n' +
        '  float far = smoothstep(0.35, 0.9, max(w.x, w.y)), hole = mix(band(f.x, r.x, r.y, w.x) * band(f.y, r.z, r.w, w.y), min(1.0, r.y - r.x) * (r.w - r.z), far);\n' +
        '  vec2 g = vec2(r.x < 0.0 ? f.x : (f.x - r.x) / (r.y - r.x), (f.y - r.z) / (r.w - r.z)), gw = w / vec2(min(1.0, r.y - r.x), r.w - r.z), bar = v_look.z < 1.5 ? vec2(0.06, 0.05) : vec2(0.028, 0.035);\n' +
        '  float pane = mix(band(g.x, bar.x, 1.0 - bar.x, gw.x) * band(g.y, bar.y, 1.0 - bar.y, gw.y), 0.86, far); if (v_look.z < 1.5) { pane *= 1.0 - band(g.y, 0.47, 0.53, gw.y) * (1.0 - far); }\n' +
        '  float seed = rnd(id), deep = smoothstep(0.0, 0.16, 1.0 - g.y) * smoothstep(0.0, 0.1, g.x);\n' +
        '  vec3 inside = v_glass * v_glass * mix(v_look.z > 2.5 ? 0.5 + 0.2 * seed : 0.35 + 0.5 * seed, 0.6, far); if (v_look.z < 2.5 && seed > 0.45) { inside = mix(inside, vec3(0.42, 0.40, 0.36) * 0.6, band(g.y, 1.0 - fract(seed * 7.3) * 0.75, 2.0, gw.y) * (1.0 - far)); }\n' + // some blinds are down
        '  vec3 frame = v_look.z < 1.5 ? vec3(0.62) : vec3(0.05, 0.055, 0.06); inside *= mix(1.0, 0.45 + 0.55 * deep, 1.0 - far);\n' +
        '  color = mix(color, mix(frame, sqrt(inside), pane), hole); glassy = hole * pane; s = normalize(mix(s, n + 0.012 * (vec3(rnd(id + 3.0), rnd(id + 5.0), rnd(id + 7.0)) - 0.5), hole)); rough = mix(rough, 0.35, hole);\n }\n' +
        ' color = pow(max(color, 0.0), vec3(2.2)); vec3 sun = normalize(-0.45 * east - 0.53 * north + 0.72 * up); float lit = max(dot(s, sun), 0.0), sky = 0.5 + 0.5 * dot(s, up);\n' +
        ' vec3 light = vec3(1.0, 0.95, 0.86) * lit * 1.25 + mix(vec3(0.20, 0.19, 0.17), vec3(0.46, 0.52, 0.62), sky);\n' +
        ' vec3 h = normalize(sun - eye); float gloss = pow(max(dot(s, h), 0.0), mix(160.0, 8.0, rough)) * (1.0 - rough) * 0.5 * lit, rim = pow(1.0 - max(dot(s, -eye), 0.0), 5.0);\n' +
        ' vec3 back = street(reflect(eye, s), up, east, north, mix(1.0, 6.0, rough)); vec3 o = color * light + gloss * vec3(1.0, 0.95, 0.85) + back * (1.0 - rough) * (0.03 + 0.5 * rim);\n' +
        ' if (glassy > 0.0) { vec3 mirror = street(reflect(eye, s), up, east, north, 0.0); float k = 0.16 + 0.84 * rim; o = mix(o, color * 0.5 + mirror * (0.5 + 0.9 * k), glassy); }\n' +
        ' if (u_kind > 1.5) { o = vec3(0.02, 0.07, 0.085) * v_tint * 2.0 + street(reflect(eye, s), up, east, north, 5.5) * (0.1 + 0.9 * rim) + gloss; }\n' +
        ' out_FragColor = vec4(pow(o, vec3(1.0 / 2.2)), 1.0);\n}';
    var appearance = function (name) { // one for each material, shared by everything made of it
        var a = looks[name]; if (a) { return a; }
        var m = of(name), U = { u_map: dot.apply(null, m.avg), u_bump: dot(0.5, 0.5, 1), u_street: dot(0.6, 0.66, 0.72), u_size: m.size, u_rough: m.rough, u_kind: m.use === 'ground' ? 1 : m.use === 'water' ? 2 : 0, u_avg: new C.Cartesian3(m.avg[0], m.avg[1], m.avg[2]) };
        a = looks[name] = new C.Appearance({ translucent: false, closed: false, vertexShaderSource: VS, fragmentShaderSource: FS, renderState: { depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } } }); a.uniforms = U;
        picture('materials/reflection.webp', true, function (t) { U.u_street = t; });
        if (MATERIALS[name]) { picture('materials/' + name + '.webp', true, function (t) { U.u_map = t; }); picture('materials/' + name + '_n.webp', true, function (t) { U.u_bump = t; }); }
        return a;
    };
    // photo ground painted onto the terrain or Google's city. wide, high: metres its outline covers
    var onGround = function (name, color, wide, high) {
        var m = of(name), c = document.createElement('canvas'); c.width = c.height = 1; var g = c.getContext('2d'); g.fillStyle = 'rgb(' + m.avg.map(function (v) { return Math.round(v * 255); }).join() + ')'; g.fillRect(0, 0, 1, 1);
        var mat = new C.Material({ translucent: false, minificationFilter: C.TextureMinificationFilter.LINEAR, fabric: { uniforms: { image: c, across: new C.Cartesian2(wide / m.size, high / m.size), tint: new C.Color(color[0], color[1], color[2], 1) },
            source: 'czm_material czm_getMaterial(czm_materialInput i) { czm_material m = czm_getDefaultMaterial(i); vec2 uv = vec2(i.st.x, -i.st.y) * across; vec3 c = texture(image, uv).rgb, b = texture(image, uv * 0.137 + 0.31).rgb; m.diffuse = c * tint.rgb * mix(1.0, dot(b, vec3(0.34)) / ' + (m.avg[0] * 0.34 + m.avg[1] * 0.34 + m.avg[2] * 0.34).toFixed(4) + ', 0.55) * 1.12; m.alpha = 1.0; return m; }' } });
        if (MATERIALS[name]) { picture('materials/' + name + '.webp', true, function (t) { mat.uniforms.image = t; }); }
        return new C.MaterialAppearance({ flat: true, translucent: false, material: mat });
    };

    // ================= trees: a picture that always turns its right side to the eye =================
    var TVS = 'in vec3 position3DHigh;\nin vec3 position3DLow;\nin vec2 corner;\nin vec2 size;\nin float batchId;\nout vec2 v_uv;\nout float v_shade;\n' +
        'void main() {\n vec4 p = czm_computePosition(); vec3 up = normalize(czm_viewerPositionWC), east = normalize(vec3(-up.y, up.x, 0.0)), north = cross(up, east), d = -normalize(p.xyz);\n' +
        ' vec3 l = vec3(dot(d, east), dot(d, north), max(dot(d, up), 0.0)); l /= abs(l.x) + abs(l.y) + l.z; float N = ' + (SIDES - 1) + '.0; vec2 f = floor((clamp(vec2(l.x + l.y, l.x - l.y), -1.0, 1.0) * 0.5 + 0.5) * N + 0.5), q = f / N * 2.0 - 1.0;\n' +
        ' vec3 s = vec3((q.x + q.y) * 0.5, (q.x - q.y) * 0.5, 0.0); s.z = max(0.0, 1.0 - abs(s.x) - abs(s.y)); s = normalize(s); vec3 F = s.x * east + s.y * north + s.z * up, R = s.z > 0.999 ? east : normalize(cross(up, F)), Y = cross(F, R);\n' +
        ' p.xyz += (R * corner.x + Y * corner.y) * size.x; v_uv = (f + 0.5 + vec2(corner.x, -corner.y) * 0.5) / (N + 1.0); v_shade = size.y; gl_Position = czm_modelViewProjectionRelativeToEye * p;\n}';
    var TFS = 'uniform sampler2D u_map;\nin vec2 v_uv;\nin float v_shade;\nvoid main() { vec4 c = texture(u_map, v_uv, -0.6); if (c.a < 0.38) { discard; } out_FragColor = vec4(c.rgb * v_shade * vec3(1.06, 1.12, 1.0), 1.0); }';
    var treeLook = function (name) {
        var a = sprites[name]; if (a) { return a; }
        var U = { u_map: one.none || (one.none = new C.Texture({ context: O.scene.context, source: { width: 1, height: 1, arrayBufferView: new Uint8Array(4) } })) };
        a = sprites[name] = new C.Appearance({ translucent: false, closed: false, vertexShaderSource: TVS, fragmentShaderSource: TFS, renderState: { depthTest: { enabled: true }, depthMask: true, cull: { enabled: false } } }); a.uniforms = U;
        picture('trees/' + name + '.webp', false, function (t) { U.u_map = t; }); return a;
    };
    var attr = function (n, values) { return new C.GeometryAttribute({ componentDatatype: values instanceof Float64Array ? C.ComponentDatatype.DOUBLE : C.ComponentDatatype.FLOAT, componentsPerAttribute: n, values: values }); };
    var add = function (attributes, count, look) {
        var P = attributes.position.values, big = attributes.size ? Math.max.apply(null, attributes.size.values) : 0, ball = C.BoundingSphere.fromVertices(P); ball.radius += big * 1.5;
        return O.scene.primitives.add(new C.Primitive({ geometryInstances: new C.GeometryInstance({ geometry: new C.Geometry({ attributes: attributes, indices: C.IndexDatatype.createTypedArray(count, count).map(function (x, i) { return i; }), primitiveType: C.PrimitiveType.TRIANGLES, boundingSphere: ball }) }), appearance: look, asynchronous: false, allowPicking: false, compressVertices: false }));
    };
    var trees = function (name, list) { // list: [{ lon, lat, z: the ground, h: how tall, shade }]
        var T = TREES[name], n = list.length * 6, pos = new Float64Array(n * 3), corner = new Float32Array(n * 2), size = new Float32Array(n * 2), v = new C.Cartesian3(), Q = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
        list.forEach(function (t, i) { C.Cartesian3.fromDegrees(t.lon, t.lat, t.z + t.h * 0.49, undefined, v); for (var k = 0; k < 6; k++) { var j = i * 6 + k; pos[j * 3] = v.x; pos[j * 3 + 1] = v.y; pos[j * 3 + 2] = v.z; corner[j * 2] = Q[k * 2]; corner[j * 2 + 1] = Q[k * 2 + 1]; size[j * 2] = T.r * t.h / T.h; size[j * 2 + 1] = t.shade; } });
        return add({ position: attr(3, pos), corner: attr(2, corner), size: attr(2, size) }, n, treeLook(name));
    };

    // ================= 3D models =================
    // the same fixed afternoon light as on everything else: the real clock would make models dark at night
    var daylight = function (lon, lat) {
        var up = C.Cartesian3.normalize(C.Cartesian3.fromDegrees(lon, lat), new C.Cartesian3()), east = C.Cartesian3.normalize(C.Cartesian3.cross(C.Cartesian3.UNIT_Z, up, new C.Cartesian3()), new C.Cartesian3()), north = C.Cartesian3.cross(up, east, new C.Cartesian3()), d = new C.Cartesian3();
        [[east, SUN[0]], [north, SUN[1]], [up, SUN[2]]].forEach(function (a) { C.Cartesian3.add(d, C.Cartesian3.multiplyByScalar(a[0], -a[1], new C.Cartesian3()), d); });
        O.scene.light = new C.DirectionalLight({ direction: C.Cartesian3.normalize(d, d), intensity: 2.2 });
    };
    var SKY = null;
    var model = function (name, lon, lat, z, turn, scale) { // gives back something that can be removed at once, also while the file is still loading
        var it = { group: new C.PrimitiveCollection() }; O.scene.primitives.add(it.group); daylight(lon, lat);
        SKY = SKY || [[0.95, 1, 1.1], 0, 0, 0, 0, 0, 0, 0, 0].map(function (v) { return v ? new C.Cartesian3(v[0], v[1], v[2]) : new C.Cartesian3(); });
        var m = C.Transforms.headingPitchRollToFixedFrame(C.Cartesian3.fromDegrees(lon, lat, z), new C.HeadingPitchRoll(-turn * Math.PI / 180, 0, 0));
        C.Model.fromGltfAsync({ url: 'props/' + name + '.glb', modelMatrix: m, scale: scale, allowPicking: false, incrementallyLoadTextures: false, distanceDisplayCondition: new C.DistanceDisplayCondition(0, /car/.test(name) ? 2500 : 900) }).then(function (x) {
            if (it.group.isDestroyed()) { x.destroy(); return; } if (x.environmentMapManager) { x.environmentMapManager.enabled = false; } x.imageBasedLighting.sphericalHarmonicCoefficients = SKY; x.lightColor = new C.Cartesian3(3.4, 3.2, 2.9); it.group.add(x); x.readyEvent.addEventListener(function () { O.scene.requestRender(); }); O.scene.requestRender();
        }, function (e) { console.warn('Open Earth: model ' + name, e); });
        return it.group;
    };

    // ================= soft shadows on the ground =================
    var SVS = 'in vec3 position3DHigh;\nin vec3 position3DLow;\nin vec2 st;\nin float batchId;\nout vec2 v_st;\nvoid main() { vec4 p = czm_computePosition(); vec3 e = (czm_modelViewRelativeToEye * p).xyz; float l = length(e); e *= 1.0 - min(0.5, 0.9 * (1.0 + l / 250.0) / max(l, 1.0)); v_st = st; gl_Position = czm_projection * vec4(e, 1.0); }';
    var SFS = 'uniform sampler2D u_map;\nin vec2 v_st;\nvoid main() { out_FragColor = vec4(0.02, 0.03, 0.06, texture(u_map, v_st).a * 0.52); }';
    // shapes: [{ ring: outline in metres, from, to: heights }], place(x, y): the map position [lon, lat, z] of a point in metres
    var shadow = function (shapes, place) {
        var k = [-SUN[0] / SUN[2], -SUN[1] / SUN[2]], b = [1e9, 1e9, -1e9, -1e9], at = function (p, h) { return [p[0] + k[0] * h, p[1] + k[1] * h]; };
        shapes.forEach(function (s) { s.ring.forEach(function (p) { [s.from, s.to].forEach(function (h) { var q = at(p, h); b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[0]), Math.max(b[3], q[1])]; }); }); });
        var edge = 1 + Math.max(b[2] - b[0], b[3] - b[1]) * 0.03; b = [b[0] - edge, b[1] - edge, b[2] + edge, b[3] + edge]; var W = b[2] - b[0], H = b[3] - b[1], dots = Math.min(512, Math.max(48, Math.max(W, H) * 4)) / Math.max(W, H);
        if (!(W < 3000 && H < 3000)) { return null; }
        var c = document.createElement('canvas'), g; c.width = Math.ceil(W * dots); c.height = Math.ceil(H * dots); g = c.getContext('2d'); g.filter = 'blur(' + Math.max(0.8, Math.min(3, 0.35 * dots)).toFixed(1) + 'px)'; g.fillStyle = '#000';
        var X = function (p) { return (p[0] - b[0]) * dots; }, Y = function (p) { return (b[3] - p[1]) * dots; }, fill = function (r) { g.moveTo(X(r[0]), Y(r[0])); for (var i = 1; i < r.length; i++) { g.lineTo(X(r[i]), Y(r[i])); } g.closePath(); }, way = function (r) { var a = 0; for (var i = 0, j = r.length - 1; i < r.length; j = i++) { a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; } return a < 0 ? r.slice().reverse() : r; };
        g.beginPath(); shapes.forEach(function (s) { var lo = s.ring.map(function (p) { return at(p, s.from); }), hi = s.ring.map(function (p) { return at(p, s.to); }); fill(way(lo)); fill(way(hi)); for (var i = 0; i < lo.length; i++) { var j = (i + 1) % lo.length; fill(way([lo[i], lo[j], hi[j], hi[i]])); } }); g.fill('nonzero');
        var t = new C.Texture({ context: O.scene.context, source: c, flipY: false, sampler: new C.Sampler({ minificationFilter: C.TextureMinificationFilter.LINEAR, magnificationFilter: C.TextureMagnificationFilter.LINEAR }) });
        var nx = Math.min(16, Math.max(1, Math.ceil(W / 8))), ny = Math.min(16, Math.max(1, Math.ceil(H / 8))), P = [], n = nx * ny * 6, pos = new Float64Array(n * 3), st = new Float32Array(n * 2), v = new C.Cartesian3(), o = 0;
        for (var j = 0; j <= ny; j++) { for (var i = 0; i <= nx; i++) { var q = place(b[0] + W * i / nx, b[3] - H * j / ny); C.Cartesian3.fromDegrees(q[0], q[1], q[2], undefined, v); P.push([v.x, v.y, v.z, i / nx, j / ny]); } }
        for (j = 0; j < ny; j++) { for (i = 0; i < nx; i++) { var u = j * (nx + 1) + i; [u, u + nx + 1, u + 1, u + 1, u + nx + 1, u + nx + 2].forEach(function (x) { x = P[x]; pos[o * 3] = x[0]; pos[o * 3 + 1] = x[1]; pos[o * 3 + 2] = x[2]; st[o * 2] = x[3]; st[o * 2 + 1] = x[4]; o++; }); } }
        var look = new C.Appearance({ translucent: true, closed: false, vertexShaderSource: SVS, fragmentShaderSource: SFS, renderState: { depthTest: { enabled: true }, depthMask: false, cull: { enabled: false }, blending: C.BlendingState.ALPHA_BLEND } }); look.uniforms = { u_map: t };
        var made = add({ position: attr(3, pos), st: attr(2, st) }, n, look), destroy = made.destroy; made.destroy = function () { t.destroy(); return destroy.call(made); }; return made;
    };

    document.addEventListener('Open_Earth_Ready', start);
    window.Open_Earth_Real = { materials: MATERIALS, of: of, trees: TREES, models: MODELS, appearance: appearance, onGround: onGround, putTrees: trees, putModel: model, putShadow: shadow, add: add };
})();
