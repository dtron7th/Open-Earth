# Open Earth

Open Earth for Android tablets: a 3D Earth with real terrain, buildings and trees, made by Sozin - X.
Download: https://sozin-x.com/open-earth.html

## How it is made
- `www/` is the app itself (the same Earth engine that ran on sozin-x.com, with a tablet layout like Devin Desktop).
- `www/fields-ai.js` and `www/models/`: the AI model that traces a field when you tap it. It runs on the tablet itself.
- `www/clear.js`: clears the selected area or its buildings, and puts them back. `www/price.js`: the Estimated price tab. `www/ai.js`: the Pro key and the AI usage window; it uses the Xuan CAD server (`www/ai-config.js`), so both apps share one key and one usage limit.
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
