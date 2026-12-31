// Copies Cesium's built files into www/ so the APK does not download the 3D engine at start-up,
// and tells open-earth.js where they are. Run by "npm run sync" and by the GitHub build.
// The GitHub build also passes the Google 3D key from the repo's secrets, so the app shows
// Google's scanned 3D cities by default. The key only goes into the built app, never into the repo.
const fs = require('fs'), path = require('path');
const from = path.join(__dirname, '..', 'node_modules', 'cesium', 'Build', 'Cesium');
const to = path.join(__dirname, '..', 'www', 'cesium');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
// the runtime of the field tracing model (www/fields-ai.js)
const ortFrom = path.join(__dirname, '..', 'node_modules', 'onnxruntime-web', 'dist'), ortTo = path.join(__dirname, '..', 'www', 'ort');
fs.mkdirSync(ortTo, { recursive: true });
for (const file of ['ort.wasm.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) { fs.copyFileSync(path.join(ortFrom, file), path.join(ortTo, file)); }
const keys = { google: process.env.OPEN_EARTH_GOOGLE_MAPS_KEY || '', ion: process.env.OPEN_EARTH_CESIUM_TOKEN || '' };
let text = "window.OPEN_EARTH_CESIUM = 'cesium/';\n";
if (keys.google || keys.ion) { text += 'window.OPEN_EARTH_KEYS = ' + JSON.stringify(keys) + ';\n'; }
fs.writeFileSync(path.join(__dirname, '..', 'www', 'cesium-local.js'), text);
console.log('Cesium copied to www/cesium' + (keys.google ? ', Google 3D key built in' : keys.ion ? ', Cesium ion token built in' : ', no Google 3D key (open data only)'));
