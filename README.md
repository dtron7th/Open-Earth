# Open Earth

Open Earth for Android tablets: a 3D Earth with real terrain, buildings and trees, made by Sozin - X.
Download: https://sozin-x.com/open-earth.html

## How it is made
- `www/` is the app itself (the same Earth engine that ran on sozin-x.com, with a tablet layout like Devin Desktop).
- `www/fields-ai.js` and `www/models/`: the AI model that traces a field when you tap it. It runs on the tablet itself.
- `www/clear.js`: clears the selected area or its buildings, and puts them back. `www/price.js`: the Estimated price tab. `www/buy.js`: the Buy button, its window and the buy history; a selected area has to be bought before it can be cleared (no real money). `www/costs.js`: what the AI says the clearing costs, and the project report. `www/ai.js`: the Pro key and the AI usage window; it uses the Xuan CAD server (`www/ai-config.js`), where Open Earth Pro ($30 a month, sold on sozin-x.com/open-earth.html) has its own key (EARTH-...) and its own usage limits.
- The AI chat: `www/chat.js` is the chat with Claude, `www/ai-tools.js` runs the tools Claude calls (read the map, fly, build, clear land, price), `www/build.js` makes and keeps the 3D models of what it designs, and `www/real.js` makes them look real: photo materials (`www/materials`), real trees (`www/trees`), 3D models (`www/props`), window reflections and soft shadows.
- `www/project.js`: click a building made with AI, or its bought land, and its window opens: the price of the whole project (the lot, and every material measured in the 3D model), and the blueprint. `www/blueprint.js`: the blueprint window. The lot and the outside walls come from the 3D model; Claude designs the rooms, which are checked and lined up before they are drawn. The lot and every floor have their own numbered tab. Export to Xuan CAD opens the same drawings, each one a group, side by side in Xuan CAD at real size (`XuanCadPlugin.java` here, `OpenDrawingPlugin.java` and `www/js/handoff.js` in the Edge-CAD repo). `www/blueprint-views.js` draws the front, side and back views from the 3D model, with the height of every floor. `www/area-info.js` is the information tab (I): water, soil, terrain, municipality and location, looked up by Claude. The questions to Claude are in these files, not on the server.
- Materials, trees and models are from Poly Haven and ambientCG (CC0, free for any use). The cars are made from "Car Concept" by Eric Chadwick, (c) Darmstadt Graphics Group, CC BY 4.0: keep that credit in the app's Settings. A new material or model needs its file, its line in `real.js` and its name in the server's `earth.js`.
- Claude's instructions and its list of tools are on the server, in the Edge-CAD repo: `server/functions/earth.js`. After a change there, run `Update Xuan AI Server.bat` in the Edge-CAD folder. A new tool needs both `earth.js` and `ai-tools.js`.
- Claude never gets the satellite photo or Google's 3D city, only map data, outlines and what was built.
- `android/` is the Android shell (Capacitor). App id: `com.sozinx.openearth`.
- Every push is built by GitHub Actions (`.github/workflows/open-earth-apk.yml`; the copy in `github-workflow/` is there because the file has to be moved into `.github/workflows/` once, which `Set GitHub Secrets.bat` does):
  - **OpenEarth-apk**: an APK to install straight away for testing.
  - **OpenEarth-play**: the .aab for Google Play. With the `PLAY_SERVICE_ACCOUNT_JSON` secret it is sent to Google Play by itself.
  - A **GitHub release** "Open Earth 1.0.N" with the APK (when the keystore secrets are set).

## Updates
Every start, Open Earth checks for a new version and shows the update window (Later / Update now), like Barn IDE and the Snippet Tool:
- Installed from **Google Play**: Google Play downloads and installs the new version inside the app.
- Installed any other way (an APK from GitHub): it reads this repo's latest release and downloads its APK.
- Settings › Check for updates checks by hand.

To publish an update: change files in `www/`, then commit and push with GitHub Desktop. The commit message becomes the "What's new" text.

## One-time setup
Double-click `Set GitHub Secrets.bat`. It moves the build file into place and sets these secrets from the "Open Earth signing key.txt" file:
- `OPEN_EARTH_KEYSTORE` and `OPEN_EARTH_KEYSTORE_PASSWORD`: the signing key (keep the key file private, never in this repo).
- `PLAY_SERVICE_ACCOUNT_JSON` (optional): Google Play upload access.
- Variable `OPEN_EARTH_PLAY_TRACK`: `alpha` (default), `internal`, `beta` or `production`.

## Try it on a computer
Open `www/index.html` with Live Server.
