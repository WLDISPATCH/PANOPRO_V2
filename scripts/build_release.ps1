param(
    [switch]$Installer,
    [switch]$SkipZip,
    [switch]$BuildOverlays
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
if ($BuildOverlays) {
    & (Join-Path $PSScriptRoot "build_pano_overlays.ps1")
}
$bundle = Join-Path $projectRoot "pano_namer\static\pano-overlays\pano-overlay.js"
if (-not (Test-Path -LiteralPath $bundle -PathType Leaf)) {
    throw "Pano Overlays bundle missing: $bundle. Rerun with -BuildOverlays."
}

# Resolve Python without depending on any one machine's install path:
# explicit override first, then the py launcher, then python.exe on PATH.
$python = $env:PANO_PRO_PYTHON
if (-not $python -and (Get-Command py -ErrorAction SilentlyContinue)) {
    $python = & py -3.13 -c "import sys; print(sys.executable)"
}
if (-not $python) {
    $installed = Join-Path $env:LOCALAPPDATA "Programs\Python\Python313\python.exe"
    if (Test-Path $installed) { $python = $installed }
    else { $python = (Get-Command python -ErrorAction Stop).Source }
}

Push-Location $projectRoot
try {
    $version = & $python -c "from pano_namer import __version__; print(__version__)"
    if ($LASTEXITCODE -ne 0) { throw "Could not read the PANO PRO version." }
    Write-Host "Building PANO PRO v$version with $python"
    & $python -m PyInstaller --noconfirm "PANO-PRO.spec"
    if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed (exit $LASTEXITCODE)." }
    $distRoot = Join-Path $projectRoot "dist"
    $appDir = Join-Path $distRoot "PANO-PRO"

    if (-not $SkipZip) {
        $zipPath = Join-Path $distRoot ("PANO-PRO-v{0}-windows.zip" -f $version)
        if (Test-Path $zipPath) {
            Remove-Item $zipPath -Force
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::CreateFromDirectory($appDir, $zipPath, [IO.Compression.CompressionLevel]::Fastest, $false)
        Write-Host "Portable zip created:" $zipPath
    }

    if ($Installer) {
        $isccCandidates = @(
            "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
            (Get-Command ISCC -ErrorAction SilentlyContinue).Source,
            "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
            "${env:ProgramFiles}\Inno Setup 6\ISCC.exe"
        ) | Where-Object { $_ -and (Test-Path $_) }

        if (-not $isccCandidates) {
            throw "Inno Setup 6 was not found. Install it or rerun without -Installer."
        }

        $iscc = @($isccCandidates)[0]
        & $iscc "/DAppVersion=$version" "installer\PANO-PRO.iss"
        if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed (exit $LASTEXITCODE)." }
        Write-Host "Installer created in dist\installer"
    }

    Write-Host "Build complete."
}
finally {
    Pop-Location
}
