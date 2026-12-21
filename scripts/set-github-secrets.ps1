# Open Earth one-time setup, like Barn IDE's "Set GitHub Secrets.bat":
#   1. moves the build file into .github\workflows (Windows tools can't write there for Claude)
#   2. sets the GitHub secrets the build needs, using the GitHub CLI (gh)
# The signing key comes from the "Open Earth signing key.txt" file Claude sent you.
# Your keys go straight from this PC to GitHub; nothing is saved in this repo.
$ErrorActionPreference = 'Continue'
$repo = 'dtron7th/Open-Earth'
$root = Split-Path -Parent $PSScriptRoot
$home_ = [Environment]::GetFolderPath('UserProfile')
$places = @([Environment]::GetFolderPath('Desktop'), (Join-Path $home_ 'Downloads'), [Environment]::GetFolderPath('MyDocuments'))

function Find-Files($pattern) {
    $found = @()
    foreach ($p in $places) {
        if (Test-Path $p) {
            $found += Get-ChildItem -Path $p -Filter $pattern -File -ErrorAction SilentlyContinue
            Get-ChildItem -Path $p -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -notin @('node_modules', '.git') } | ForEach-Object {
                $found += Get-ChildItem -Path $_.FullName -Filter $pattern -File -ErrorAction SilentlyContinue
            }
        }
    }
    return $found | Sort-Object FullName -Unique
}
function Choose($what, $files) {
    $files = @($files | Where-Object { $_ })
    if ($files.Count -eq 1) {
        Write-Host "Found $what`: $($files[0].FullName)"
        $a = Read-Host 'Use this file? (y/n)'
        if ($a -eq 'y') { return $files[0].FullName }
    } elseif ($files.Count -gt 1) {
        Write-Host "Found these $what files:"
        for ($i = 0; $i -lt $files.Count; $i++) { Write-Host ("  {0}. {1}" -f ($i + 1), $files[$i].FullName) }
        $n = Read-Host 'Type the number of the right one (or press Enter to type a path)'
        if ($n -match '^\d+$' -and [int]$n -ge 1 -and [int]$n -le $files.Count) { return $files[[int]$n - 1].FullName }
    } else {
        Write-Host "Couldn't find the $what file on your Desktop, Downloads or Documents." -ForegroundColor Yellow
    }
    $path = (Read-Host "Type or paste the full path of the $what file").Trim('"', ' ')
    if (-not (Test-Path $path)) { throw "No file at $path" }
    return $path
}

try {
    Write-Host ''
    Write-Host 'Open Earth - one-time setup for' $repo -ForegroundColor Cyan
    Write-Host ''

    # 1. Build file
    $from = Join-Path $root 'github-workflow\open-earth-apk.yml'
    $toDir = Join-Path $root '.github\workflows'
    New-Item -ItemType Directory -Force -Path $toDir | Out-Null
    if (Test-Path $from) { Copy-Item -Force $from (Join-Path $toDir 'open-earth-apk.yml') }
    if (Test-Path (Join-Path $toDir 'open-earth-apk.yml')) { Write-Host 'Build file is in .github\workflows' -ForegroundColor Green }
    else { throw 'Could not find github-workflow\open-earth-apk.yml' }

    # 2. GitHub CLI
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
        $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    }
    if (-not (Get-Command gh -ErrorAction SilentlyContinue)) {
        Write-Host 'The GitHub CLI (gh) is not installed.' -ForegroundColor Yellow
        $a = Read-Host 'Install it now with winget? (y/n)'
        if ($a -ne 'y') { throw 'GitHub CLI is needed. Install it from https://cli.github.com and run this again.' }
        winget install --id GitHub.cli -e --accept-source-agreements --accept-package-agreements
        $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    }
    cmd /c "gh auth status >nul 2>nul"
    if ($LASTEXITCODE -ne 0) {
        Write-Host 'Sign in to GitHub in the browser window that opens...' -ForegroundColor Yellow
        gh auth login --web --git-protocol https
        if ($LASTEXITCODE -ne 0) { throw 'GitHub sign-in did not finish.' }
    } else { Write-Host 'Signed in to GitHub.' -ForegroundColor Green }
    cmd /c "gh repo view $repo >nul 2>nul"
    if ($LASTEXITCODE -ne 0) { throw "The repo $repo isn't on GitHub yet. In GitHub Desktop, open Open-Earth and click Publish repository (untick 'Keep this code private' so tablets can download updates), then run this again." }

    # 3. Signing key and password from "Open Earth signing key.txt"
    Write-Host ''
    $have = (gh secret list --repo $repo) -join "`n"
    $doKey = $true
    if ($have -match 'OPEN_EARTH_KEYSTORE_PASSWORD') {
        $a = Read-Host 'The signing key is already on GitHub. Set it again? (y/n)'
        $doKey = ($a -eq 'y')
    }
    if ($doKey) {
    $txt = Choose 'signing key (Open Earth signing key.txt)' (Find-Files 'Open Earth signing key*.txt')
    $lines = Get-Content -Path $txt
    $pw = $null
    for ($i = 0; $i -lt $lines.Count - 1; $i++) { if ($lines[$i] -match '^\s*Secret:\s*$') { $pw = $lines[$i + 1].Trim(); break } }
    $b64 = ($lines | Where-Object { $_.Trim() -match '^[A-Za-z0-9+/=]{200,}$' } | Sort-Object Length -Descending | Select-Object -First 1)
    if (-not $pw -or -not $b64) { throw 'That file does not look like the Open Earth signing key file.' }
    gh secret set OPEN_EARTH_KEYSTORE --repo $repo --body $b64.Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Could not set OPEN_EARTH_KEYSTORE.' }
    Write-Host '  OPEN_EARTH_KEYSTORE set' -ForegroundColor Green
    gh secret set OPEN_EARTH_KEYSTORE_PASSWORD --repo $repo --body $pw
    if ($LASTEXITCODE -ne 0) { throw 'Could not set OPEN_EARTH_KEYSTORE_PASSWORD.' }
    Write-Host '  OPEN_EARTH_KEYSTORE_PASSWORD set' -ForegroundColor Green
    }

    # 4. Google Play upload access (optional, same key file as Barn IDE works if it has access to Open Earth)
    Write-Host ''
    $a = Read-Host 'Add the Google Play upload key (service account JSON) now? (y/n)'
    if ($a -eq 'y') {
        $keys = Find-Files '*.json' | Where-Object { $_.Length -lt 20000 -and (Select-String -Path $_.FullName -Pattern '"service_account"' -Quiet) }
        $json = Choose 'Google Play service account JSON' $keys
        Get-Content -Raw -Path $json | gh secret set PLAY_SERVICE_ACCOUNT_JSON --repo $repo
        if ($LASTEXITCODE -ne 0) { throw 'Could not set PLAY_SERVICE_ACCOUNT_JSON.' }
        Write-Host '  PLAY_SERVICE_ACCOUNT_JSON set' -ForegroundColor Green
    }

    # 5. Cesium ion token: every building on Earth from OGC 3D Tiles (Cesium OSM Buildings)
    Write-Host ''
    Write-Host 'Get a free token at https://ion.cesium.com/tokens (sign up, then copy the Default token).' -ForegroundColor Gray
    $a = Read-Host 'Add the Cesium ion token (3D Tiles buildings for the whole world) now? (y/n)'
    if ($a -eq 'y') {
        Write-Host 'Paste the token when GitHub asks for the secret value (it stays hidden), then press Enter.' -ForegroundColor Yellow
        gh secret set OPEN_EARTH_CESIUM_TOKEN --repo $repo
        if ($LASTEXITCODE -ne 0) { throw 'Could not set OPEN_EARTH_CESIUM_TOKEN.' }
        Write-Host '  OPEN_EARTH_CESIUM_TOKEN set' -ForegroundColor Green
    }

    # 6. Google's scanned 3D cities (optional)
    Write-Host ''
    $a = Read-Host 'Add the Google 3D key (Google Maps key with Map Tiles API, starts with AIza) now? (y/n)'
    if ($a -eq 'y') {
        Write-Host 'Paste the key when GitHub asks for the secret value (it stays hidden), then press Enter.' -ForegroundColor Yellow
        gh secret set OPEN_EARTH_GOOGLE_MAPS_KEY --repo $repo
        if ($LASTEXITCODE -ne 0) { throw 'Could not set OPEN_EARTH_GOOGLE_MAPS_KEY.' }
        Write-Host '  OPEN_EARTH_GOOGLE_MAPS_KEY set' -ForegroundColor Green
    }

    Write-Host ''
    Write-Host 'Done. Secrets on GitHub now:' -ForegroundColor Cyan
    gh secret list --repo $repo
    Write-Host ''
    Write-Host 'Now commit and push with GitHub Desktop to start the first build.'
} catch {
    Write-Host ''
    Write-Host ('Stopped: ' + $_.Exception.Message) -ForegroundColor Red
    Write-Host 'Fix that, then double-click Set GitHub Secrets.bat again. Secrets already set stay set.'
}
