// Copies Cesium's built files into www/ so the APK does not download the 3D engine at start-up,
// and tells open-earth.js where they are. Run by "npm run sync" and by the GitHub build.
const fs = require('fs'), path = require('path');
const from = path.join(__dirname, '..', 'node_modules', 'cesium', 'Build', 'Cesium');
const to = path.join(__dirname, '..', 'www', 'cesium');
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'www', 'cesium-local.js'), "window.OPEN_EARTH_CESIUM = 'cesium/';\n");
console.log('Cesium copied to www/cesium');
